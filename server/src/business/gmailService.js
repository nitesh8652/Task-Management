import { GoogleError, isSignInExpired } from '../data/googleAuthClient.js';
import { refusalIn } from './declineDetector.js';
import { AppError, badRequest, conflict } from './errors.js';

const QUERY = 'newer_than:14d -in:chats -category:promotions -category:social -category:updates -category:forums';
const MAX_THREADS = 2000;
// Google allows 6,000 units per person per minute and a conversation costs 40.
const READS_PER_SCAN = 120;
const PARALLEL = 10;
const LOOKUPS_PER_SCAN = 50; // unknown senders for whom we ask Gmail whether we ever wrote to them
const FRESH_MS = 10 * 60_000;
const MIN_SCAN_MS = 60_000;
const HOUR_MS = 3_600_000;
const REPLY_DUE_HOURS = 24; // they wrote and we have not answered
const FOLLOW_UP_DUE_HOURS = 72; // we wrote and they have not answered

const PUBLIC_DOMAIN = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|rediffmail|icloud|proton|protonmail|aol|zoho)\./;
const ROBOT = /^(mailer-daemon|postmaster|notifications?|alerts?|newsletters?|news|marketing|updates?|bounces?)([+._-]|$)|no[._-]?reply|do[._-]?not[._-]?reply/;
// Job portals, Google products and social networks: nobody there waits for an answer.
const SERVICE_DOMAIN = /(^|\.)(naukri|naukrigulf|iimjobs|hirist|foundit|monsterindia|shine|timesjobs|indeed|indeedemail|glassdoor|instahyre|cutshort|internshala|apna|linkedin|google|youtube|facebook|facebookmail|instagram|whatsapp|twitter|x)\.(com|in|co|co\.in|tech)$/;
const CODE_NAME = String.raw`\b(?:otp|one[- ]time (?:password|passcode|pin|code)|(?:verification|security|login|log-in|sign-in|access|authentication) code)\b`;
const CODE_SUBJECT = new RegExp(CODE_NAME, 'i');
// A signature may warn about OTPs, so the preview must also show the code itself.
const CODE_PREVIEW = new RegExp(`${CODE_NAME}.{0,60}\\b\\d{4,8}\\b|\\b\\d{4,8}\\b.{0,40}${CODE_NAME}`, 'i');
// Gmail's own sorting of alerts, receipts, job mails and the like.
const AUTOMATIC_LABELS = ['CATEGORY_UPDATES', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'];
const domainOf = (email) => email.slice(email.lastIndexOf('@') + 1);

const isRobot = (email) => ROBOT.test(email) || SERVICE_DOMAIN.test(domainOf(email));
/** A one-time code (OTP), which nobody has to answer. */
const isCode = ({ headers, snippet }) => CODE_SUBJECT.test(headers.subject ?? '') || CODE_PREVIEW.test(snippet ?? '');

/** '"Rao, A" <a@x.com>, b@y.com' -> [{ name, email }] */
export function parseAddresses(header = '') {
  const found = header.matchAll(/(?:"((?:[^"\\]|\\.)*)"|([^<>,"]*))\s*<([^<>\s]+@[^<>\s]+)>|([^\s<>,;"]+@[^\s<>,;"]+)/g);
  return [...found].map(([, quoted, plain, bracketed, bare]) => ({
    name: (quoted ?? plain ?? '').replace(/\\(.)/g, '$1').trim(), email: (bracketed ?? bare).toLowerCase(),
  }));
}

/** Gmail ignores dots and everything after a plus. */
const sameBox = (email) => {
  const [, name, domain] = /^(.*)@(gmail|googlemail)\.com$/.exec(email) ?? [];
  return domain ? `${name.split('+')[0].replaceAll('.', '')}@gmail.com` : email;
};

/** Who belongs to us, which company an address belongs to, and whom we know. `wroteTo`: addresses we have sent mail to. */
export function createDirectory({ ours, contacts, wroteTo = new Set() }) {
  const emails = new Set(ours.map((e) => sameBox(e.trim().toLowerCase())));
  const domains = new Set([...emails].map(domainOf).filter((d) => !PUBLIC_DOMAIN.test(d)));
  const companies = new Map();
  for (const { emails: field, company } of contacts) {
    for (const { email } of parseAddresses(field)) {
      if (!companies.has(email)) companies.set(email, company);
      const domain = domainOf(email);
      if (!PUBLIC_DOMAIN.test(domain) && !companies.has(domain)) companies.set(domain, company);
    }
  }
  const companyOf = (email) => companies.get(email) ?? companies.get(domainOf(email)) ?? null;
  return {
    isOurs: (email) => emails.has(sameBox(email)) || domains.has(domainOf(email)),
    companyOf,
    isKnown: (email) => Boolean(companyOf(email)) || wroteTo.has(email),
  };
}

/** Opens a conversation in Gmail. authuser picks the connected account when the browser is signed in to several. */
const gmailLink = (email, threadId) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#all/${encodeURIComponent(threadId)}`;

/**
 * The mails of a conversation without robots, oldest first. `sent` marks those from us.
 * `ignored` marks mail nobody has to answer: mailing lists, what Gmail sorts away, and mail we only got as a copy.
 * It stays in the list, because after it our own mail is no longer the last one.
 */
function realMessages(thread, directory) {
  return thread.messages
    .filter(({ labels }) => !labels.some((l) => ['DRAFT', 'TRASH', 'SPAM'].includes(l)))
    .map((m) => {
      const [from = { name: '', email: '' }] = parseAddresses(m.headers.from);
      const { headers } = m;
      const bulk = headers['list-unsubscribe'] || headers['list-id'] || /bulk|list|junk/i.test(headers.precedence ?? '');
      const sorted = m.labels.some((l) => AUTOMATIC_LABELS.includes(l));
      const addressed = parseAddresses(headers.to).some(({ email }) => directory.isOurs(email));
      return {
        ...m, from, sent: m.labels.includes('SENT') || directory.isOurs(from.email),
        // A bounce or out-of-office mail is not an answer.
        automatic: isRobot(from.email) || isCode(m) || /^auto-/i.test(headers['auto-submitted'] ?? ''),
        ignored: Boolean(bulk || sorted || !addressed),
      };
    })
    .filter((m) => m.sent || !m.automatic)
    .sort((a, b) => a.at - b.at);
}

/** Who wrote last and waits for us, if we do not know them. */
function strangerIn(thread, directory) {
  const last = realMessages(thread, directory).at(-1);
  return last && !last.sent && !last.ignored && last.from.email && !directory.isKnown(last.from.email) ? last.from.email : null;
}

const textOf = (message) => message.text || message.snippet;
const verdictKey = (thread, message) => `${thread.id}|${message.at}`;

/**
 * Whether the deal was refused, so nobody will answer any more: in the newest mail from them, or in ours after it.
 * Our thanks for a refusal do not reopen it, a new mail from them does. refused: what the AI found, by verdictKey.
 */
function isRefused(thread, messages, refused) {
  const theirs = messages.findLastIndex((m) => !m.sent);
  return messages.slice(Math.max(theirs, 0)).some((m) => refusalIn(textOf(m)))
    || (theirs >= 0 && refused.get(verdictKey(thread, messages[theirs])) === true);
}

/** What is missing in a conversation: { type: 'reply' | 'follow_up', ... }, or null when nothing is. */
export function missedIn(thread, directory, now, { replyDueHours = REPLY_DUE_HOURS, refused = new Map() } = {}) {
  const messages = realMessages(thread, directory);
  const last = messages.at(-1);
  if (!last) return null;
  // Cold mail from strangers is left out.
  if (!last.sent && (last.ignored || !directory.isKnown(last.from.email))) return null;
  const hours = (now - last.at) / HOUR_MS;
  if (hours < (last.sent ? FOLLOW_UP_DUE_HOURS : replyDueHours)) return null;
  const person = last.sent
    ? parseAddresses(last.headers.to).find(({ email }) => !directory.isOurs(email) && !isRobot(email))
    : last.from;
  if (!person?.email) return null; // mail among ourselves
  if (isRefused(thread, messages, refused)) return null;
  return {
    id: thread.id,
    type: last.sent ? 'follow_up' : 'reply',
    person: { ...person, company: directory.companyOf(person.email) },
    subject: last.headers.subject || '(No subject)',
    snippet: last.snippet,
    at: new Date(last.at).toISOString(),
    days: Math.floor(hours / 24),
    unread: !last.sent && last.labels.includes('UNREAD'),
  };
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds whose mail it is. people: [{ key, name, emails }].
 * Ours: who signed it ("Regards, Diya"). Theirs: who is greeted ("Dear Diya"). Otherwise the address decides.
 */
export function createNameFinder(people, sharedEmail) {
  const first = (name) => name.trim().split(/\s+/)[0].toLowerCase();
  const matchers = people.filter(({ name }) => first(name).length > 2).map(({ key, name }) => {
    const alone = people.filter((p) => first(p.name) === first(name)).length === 1;
    // Two people with the same first name are only told apart by their full names.
    const called = escaped(alone ? first(name) : name.trim()).replace(/\s+/g, '\\s+');
    return {
      key,
      greeted: new RegExp(`(?:\\b(?:dear|hi|hii|hello|hey|respected|good\\s+(?:morning|afternoon|evening))\\b|@)[^\\n]{0,40}?\\b${called}\\b`, 'i'),
      signed: new RegExp(`\\b(?:regards|sincerely|thanks|thank\\s+you|cheers)\\b[\\s\\S]{0,40}?\\b${called}\\b`, 'i'),
    };
  });
  const byEmail = (emails) => people.filter((p) => p.emails.some((e) => e !== sharedEmail && emails.includes(e))).map((p) => p.key);
  return (message) => {
    const text = message.text ?? message.snippet ?? '';
    const named = matchers.filter((m) => (message.sent ? m.signed.test(text.slice(-2000)) : m.greeted.test(text.slice(0, 250))))
      .map((m) => m.key);
    if (named.length) return named;
    return byEmail(message.sent ? [message.from.email] : parseAddresses(message.headers.to).map((a) => a.email));
  };
}

/** One conversation for the chores page: what is still open and whose it is, or null. */
export function choresIn(thread, directory, findNames, { now, refused }) {
  const messages = realMessages(thread, directory);
  const names = messages.map(findNames);
  const open = missedIn(thread, directory, now, { replyDueHours: 0, refused });
  return open && { ...open, names: names.findLast((n) => n.length) ?? [] };
}

function friendly(err) {
  if (!(err instanceof GoogleError)) return err;
  // Not 401: that would sign the person out of this app.
  if (isSignInExpired(err)) {
    return conflict('Your Gmail connection has expired. Sign in again under Connections.');
  }
  return new AppError(502, err.message);
}
const isRateLimit = (err) => err.status === 429 || (err.status === 403 && /limit|quota/i.test(err.message));

/** Runs something later without keeping the server alive for it. Returns how to cancel it. */
function runLater(run, ms) {
  const timer = setTimeout(run, ms);
  timer.unref();
  return () => clearTimeout(timer);
}

/** Finds missed replies and follow-ups in a person's own Gmail. Mail is kept in memory only and never changed. */
export function createGmailService({ gmail, client, users, crmService, cipher, judgeRefusal = null, now = Date.now, later = runLater, log = console }) {
  // user id -> { threads, total, more, limited, unread, unasked, scannedAt, running, cancel, wroteTo, lookedUp, refused, judging }
  // limited: Google's limit stopped the last scan; unread: conversations still to read; unasked: senders still to look up; cancel: stops the planned next scan
  // refused: verdictKey -> whether the AI found a refusal in that mail
  const mailboxes = new Map();

  function forget(userId) {
    mailboxes.get(userId)?.cancel?.();
    mailboxes.delete(userId);
  }

  /** Fills mailbox.wroteTo: from the conversations, and for other senders by asking Gmail once per address. */
  async function learnContacts(mailbox, accessToken, directory) {
    const threads = [...mailbox.threads.values()];
    for (const m of threads.flatMap((t) => realMessages(t, directory)).filter((message) => message.sent)) {
      for (const { email } of parseAddresses(m.headers.to)) mailbox.wroteTo.add(email);
    }
    const unknown = [...new Set(threads.map((t) => strangerIn(t, directory)))]
      .filter((email) => email && !mailbox.lookedUp.has(email));
    const strangers = mailbox.limited ? [] : unknown.slice(0, LOOKUPS_PER_SCAN);
    for (let i = 0; i < strangers.length; i += PARALLEL) {
      const results = await Promise.allSettled(strangers.slice(i, i + PARALLEL).map(async (email) => {
        if (await client.hasWrittenTo(accessToken, email)) mailbox.wroteTo.add(email);
        mailbox.lookedUp.add(email);
      }));
      const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
      const failure = failures.find((err) => !isRateLimit(err));
      if (failure) throw failure;
      if (failures.length) break; // the rest follows in the next scan
    }
    mailbox.unasked = unknown.filter((email) => !mailbox.lookedUp.has(email)).length;
  }

  async function read(mailbox, refreshToken, directory) {
    const { accessToken } = await client.refreshAccessToken(cipher.decrypt(refreshToken));
    const { threads: listed, more } = await client.listThreads(accessToken, QUERY, MAX_THREADS);
    const known = mailbox.threads;
    mailbox.threads = new Map();
    const changed = [];
    for (const { id, historyId } of listed) {
      const thread = known.get(id);
      if (thread) mailbox.threads.set(id, thread); // an older copy stays until the new one is read
      if (thread?.historyId !== historyId) changed.push({ id, historyId });
    }
    Object.assign(mailbox, { total: listed.length, more, unread: changed.length, limited: false });
    for (let i = 0; i < Math.min(changed.length, READS_PER_SCAN); i += PARALLEL) {
      const batch = changed.slice(i, Math.min(i + PARALLEL, READS_PER_SCAN));
      const results = await Promise.allSettled(batch.map(async ({ id, historyId }) => {
        try {
          mailbox.threads.set(id, { id, historyId, messages: await client.getThread(accessToken, id) });
        } catch (err) {
          if (err.status !== 404) throw err;
          mailbox.threads.delete(id); // deleted meanwhile
        }
        mailbox.unread -= 1;
      }));
      const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
      const failure = failures.find((err) => !isRateLimit(err));
      if (failure) throw failure;
      mailbox.limited = failures.length > 0;
      if (mailbox.limited) break; // the rest follows in the next scan
    }
    await learnContacts(mailbox, accessToken, directory);
    mailbox.scannedAt = now();
  }

  /** Lets the AI read open mail that the phrases say nothing about: the newest first, each mail once, in the background. */
  async function judgeOpen(userId, mailbox, directory) {
    if (!judgeRefusal || mailbox.judging) return;
    mailbox.judging = true;
    const { refused } = mailbox;
    const waiting = [...mailbox.threads.values()].flatMap((thread) => {
      const theirs = realMessages(thread, directory).findLast((m) => !m.sent);
      const key = theirs && verdictKey(thread, theirs);
      return theirs && !refused.has(key) && missedIn(thread, directory, now(), { replyDueHours: 0, refused }) ? [{ key, mail: theirs }] : [];
    }).sort((a, b) => b.mail.at - a.mail.at);
    let failures = 0;
    for (const { key, mail } of waiting) {
      if (mailboxes.get(userId) !== mailbox || failures === 2) break; // disconnected, or the AI is down: the next scan tries again
      try {
        refused.set(key, await judgeRefusal({ subject: mail.headers.subject ?? '', text: textOf(mail) ?? '' }));
        failures = 0;
      } catch (err) {
        failures += 1;
        log.error(`Looking for refusals with AI failed: ${err.message}`);
      }
    }
    mailbox.judging = false;
  }

  const isComplete = (mailbox) => !mailbox.limited && mailbox.unread === 0 && mailbox.unasked === 0;

  /** One scan. Google's limit rarely allows everything at once, so the rest follows by itself, a minute later. */
  function start(userId, mailbox, refreshToken, directory) {
    mailbox.cancel?.();
    mailbox.cancel = null;
    mailbox.running = read(mailbox, refreshToken, directory).catch((err) => {
      if (!isRateLimit(err)) throw err;
      Object.assign(mailbox, { limited: true, scannedAt: now() }); // keep what was read and go on in a minute
    }).then(() => {
      judgeOpen(userId, mailbox, directory);
      if (isComplete(mailbox) || mailboxes.get(userId) !== mailbox) return; // done, or disconnected meanwhile
      mailbox.cancel = later(() => {
        if (mailbox.running) return;
        start(userId, mailbox, refreshToken, directory).catch((err) => {
          log.error(`Reading Gmail in the background failed: ${err.message}`);
          mailbox.scannedAt = 0; // the next visit tries again and shows the error
        });
      }, MIN_SCAN_MS);
    }).finally(() => { mailbox.running = null; });
    return mailbox.running;
  }

  /** Scans again when the last scan is too old. Two requests at once share one scan. */
  async function scan(userId, mailbox, refreshToken, directory, fresh) {
    if (mailbox.running) {
      // Show what is there already, unless it is the first scan or someone asked for the newest state.
      if (!mailbox.scannedAt || fresh) await mailbox.running;
    } else if (now() - mailbox.scannedAt >= (fresh ? MIN_SCAN_MS : FRESH_MS)) {
      await start(userId, mailbox, refreshToken, directory);
    }
  }

  /** The connection's state and, when it works, its conversations. */
  async function open(userId, connection, fresh) {
    if (!connection) return { configured: client.isConfigured, connected: false };
    if (!mailboxes.has(userId)) mailboxes.set(userId, {
      threads: new Map(), total: 0, unread: 0, unasked: 0, scannedAt: 0, wroteTo: new Set(), lookedUp: new Set(), refused: new Map(),
    });
    const mailbox = mailboxes.get(userId);
    const [people, crm] = await Promise.all([users.list({ activeOnly: false }), crmService.directory()]);
    const directory = createDirectory({
      ours: [connection.email, ...people.map((p) => p.email).filter(Boolean), ...crm.team], contacts: crm.contacts, wroteTo: mailbox.wroteTo,
    });
    try {
      await scan(userId, mailbox, connection.refreshToken, directory, fresh);
    } catch (err) {
      // Still "connected", so the page can offer to disconnect.
      const { message } = friendly(err);
      if (!(err instanceof GoogleError)) throw err;
      return { configured: true, connected: true, email: connection.email, error: message, threads: null, items: [] };
    }
    return {
      configured: true,
      connected: true,
      email: connection.email,
      scannedAt: new Date(mailbox.scannedAt).toISOString(),
      checked: mailbox.total - mailbox.unread,
      total: mailbox.total,
      more: mailbox.more,
      scanning: !isComplete(mailbox),
      directory,
      refused: mailbox.refused,
      threads: [...mailbox.threads.values()],
    };
  }

  return {
    scope: client.scope,

    async connect(actor, { refreshToken, scope, email }) {
      if (!refreshToken || !scope.includes('gmail.readonly')) {
        throw badRequest('Google did not grant access to read Gmail. Try again and allow it.');
      }
      // The same mailbox again, after the sign-in expired: what was read is still right.
      if ((await gmail.getConnection(actor.id))?.email !== email) forget(actor.id);
      else if (mailboxes.has(actor.id)) mailboxes.get(actor.id).scannedAt = 0;
      await gmail.saveConnection({ userId: actor.id, email, refreshToken: cipher.encrypt(refreshToken) });
    },

    async disconnect(actor) {
      await gmail.deleteConnection(actor.id);
      forget(actor.id);
    },

    /** teamMailbox: whether Chores shows mail from a mailbox somebody else connected. */
    async status(actor) {
      const [connection, shared] = await Promise.all([gmail.getConnection(actor.id), gmail.getSharedConnection()]);
      return {
        connected: Boolean(connection),
        email: connection?.email,
        connectedAt: connection?.connectedAt,
        expired: Boolean(connection)
          && await client.refreshAccessToken(cipher.decrypt(connection.refreshToken)).then(() => false, isSignInExpired),
        teamMailbox: Boolean(shared) && shared.userId !== actor.id,
      };
    },

    async followups(actor, { fresh = false } = {}) {
      const { threads, directory, refused, ...state } = await open(actor.id, await gmail.getConnection(actor.id), fresh);
      return {
        ...state,
        ...(threads && {
          items: threads.map((t) => missedIn(t, directory, now(), { refused })).filter(Boolean)
            .map((item) => ({ ...item, link: gmailLink(state.email, item.id) }))
            .sort((a, b) => b.days - a.days || a.at.localeCompare(b.at)),
        }),
      };
    },

    /** Open mail of the team's mailbox (an admin's own comes first), each with the keys of the people it belongs to. */
    async chores(actor, people) {
      const own = actor.role === 'admin' ? await gmail.getConnection(actor.id) : undefined;
      const connection = own ?? await gmail.getSharedConnection();
      const { threads, directory, refused, ...state } = await open(own ? actor.id : connection?.userId, connection, false);
      if (!threads) return { ...state, open: [] };
      const findNames = createNameFinder(people, state.email.toLowerCase());
      const found = threads.map((t) => choresIn(t, directory, findNames, { now: now(), refused }));
      const linked = (item) => ({ ...item, link: gmailLink(state.email, item.id) });
      return {
        ...state,
        open: found.filter(Boolean).map(linked).sort((a, b) => b.at.localeCompare(a.at)),
      };
    },
  };
}
