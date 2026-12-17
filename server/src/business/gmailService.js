import { GoogleError } from '../data/googleAuthClient.js';
import { AppError, badRequest, conflict } from './errors.js';

const QUERY = 'newer_than:30d -in:chats -category:promotions -category:social -category:forums';
const MAX_THREADS = 500;
// Google allows 6,000 units per person per minute and a conversation costs 40.
const READS_PER_SCAN = 120;
const PARALLEL = 10;
const FRESH_MS = 10 * 60_000;
const MIN_SCAN_MS = 60_000;
const HOUR_MS = 3_600_000;
const REPLY_DUE_HOURS = 24; // they wrote and we have not answered
const FOLLOW_UP_DUE_HOURS = 72; // we wrote and they have not answered

const PUBLIC_DOMAIN = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|rediffmail|icloud|proton|protonmail|aol|zoho)\./;
const ROBOT = /^(mailer-daemon|postmaster|notifications?|alerts?|newsletters?|news|marketing|updates?|bounces?)([+._-]|$)|no[._-]?reply|do[._-]?not[._-]?reply/;
const domainOf = (email) => email.slice(email.lastIndexOf('@') + 1);

/** '"Rao, A" <a@x.com>, b@y.com' -> [{ name, email }] */
export function parseAddresses(header = '') {
  const found = header.matchAll(/(?:"((?:[^"\\]|\\.)*)"|([^<>,"]*))\s*<([^<>\s]+@[^<>\s]+)>|([^\s<>,;"]+@[^\s<>,;"]+)/g);
  return [...found].map(([, quoted, plain, bracketed, bare]) => ({
    name: (quoted ?? plain ?? '').replace(/\\(.)/g, '$1').trim(), email: (bracketed ?? bare).toLowerCase(),
  }));
}

/** Who belongs to us, and which company an address belongs to. */
export function createDirectory({ ours, contacts }) {
  const emails = new Set(ours.map((e) => e.trim().toLowerCase()));
  const domains = new Set([...emails].map(domainOf).filter((d) => !PUBLIC_DOMAIN.test(d)));
  const companies = new Map();
  for (const { emails: field, company } of contacts) {
    for (const { email } of parseAddresses(field)) {
      if (!companies.has(email)) companies.set(email, company);
      const domain = domainOf(email);
      if (!PUBLIC_DOMAIN.test(domain) && !companies.has(domain)) companies.set(domain, company);
    }
  }
  return {
    isOurs: (email) => emails.has(email) || domains.has(domainOf(email)),
    companyOf: (email) => companies.get(email) ?? companies.get(domainOf(email)) ?? null,
  };
}

/** What is missing in a conversation: { type: 'reply' | 'follow_up', ... }, or null when nothing is. */
export function missedIn(thread, directory, now) {
  const messages = thread.messages
    .filter(({ labels }) => !labels.some((l) => ['DRAFT', 'TRASH', 'SPAM'].includes(l)))
    .map((m) => {
      const [from = { name: '', email: '' }] = parseAddresses(m.headers.from);
      const { headers } = m;
      const bulk = headers['list-unsubscribe'] || /bulk|list|junk/i.test(headers.precedence ?? '');
      return {
        ...m, from, sent: m.labels.includes('SENT') || directory.isOurs(from.email),
        // A bounce or out-of-office mail is not an answer. Known contacts may write through a mailing tool.
        automatic: ROBOT.test(from.email) || /^auto-/i.test(headers['auto-submitted'] ?? '')
          || Boolean(bulk && !directory.companyOf(from.email)),
      };
    })
    .filter((m) => m.sent || !m.automatic)
    .sort((a, b) => a.at - b.at);
  const last = messages.at(-1);
  if (!last) return null;
  const hours = (now - last.at) / HOUR_MS;
  if (hours < (last.sent ? FOLLOW_UP_DUE_HOURS : REPLY_DUE_HOURS)) return null;
  const person = last.sent
    ? parseAddresses(last.headers.to).find(({ email }) => !directory.isOurs(email) && !ROBOT.test(email))
    : last.from;
  if (!person?.email) return null; // mail among ourselves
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

function friendly(err) {
  if (!(err instanceof GoogleError)) return err;
  // Not 401: that would sign the person out of this app.
  if (err.status === 401 || err.code === 'invalid_grant') {
    return conflict('Your Gmail connection has expired. Disconnect it and connect again.');
  }
  return new AppError(502, err.message);
}
const isRateLimit = (err) => err.status === 429 || (err.status === 403 && /limit|quota/i.test(err.message));

/** Finds missed replies and follow-ups in a person's own Gmail. Mail is kept in memory only and never changed. */
export function createGmailService({ gmail, client, users, crmService, cipher, now = Date.now }) {
  const mailboxes = new Map(); // user id -> { threads, total, more, scannedAt, running }

  async function read(mailbox, refreshToken) {
    const { accessToken } = await client.refreshAccessToken(cipher.decrypt(refreshToken));
    const { threads: listed, more } = await client.listThreads(accessToken, QUERY, MAX_THREADS);
    const known = mailbox.threads;
    mailbox.threads = new Map();
    const changed = [];
    for (const { id, historyId } of listed) {
      const thread = known.get(id);
      if (thread?.historyId === historyId) mailbox.threads.set(id, thread);
      else changed.push({ id, historyId });
    }
    Object.assign(mailbox, { total: listed.length, more });
    for (let i = 0; i < Math.min(changed.length, READS_PER_SCAN); i += PARALLEL) {
      const batch = changed.slice(i, Math.min(i + PARALLEL, READS_PER_SCAN));
      const results = await Promise.allSettled(batch.map(async ({ id, historyId }) => {
        mailbox.threads.set(id, { id, historyId, messages: await client.getThread(accessToken, id) });
      }));
      const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason)
        .filter((err) => err.status !== 404); // deleted meanwhile
      const failure = failures.find((err) => !isRateLimit(err));
      if (failure) throw failure;
      if (failures.length) break; // the rest follows in the next scan
    }
    mailbox.scannedAt = now();
  }

  /** Scans again when the last scan is too old. Two requests at once share one scan. */
  async function scan(userId, refreshToken, fresh) {
    if (!mailboxes.has(userId)) mailboxes.set(userId, { threads: new Map(), scannedAt: 0 });
    const mailbox = mailboxes.get(userId);
    if (!mailbox.running && now() - mailbox.scannedAt >= (fresh ? MIN_SCAN_MS : FRESH_MS)) {
      mailbox.running = read(mailbox, refreshToken).finally(() => { mailbox.running = null; });
    }
    await mailbox.running;
    return mailbox;
  }

  return {
    authorizationUrl(state) {
      if (!client.isConfigured) throw badRequest('Google is not set up on the server yet.');
      return client.authorizationUrl(state);
    },

    async connect(actor, code) {
      const { refreshToken, scope, email } = await client.exchangeCode(code);
      if (!refreshToken || !scope.includes('gmail.readonly')) {
        throw badRequest('Google did not grant access to read Gmail. Try again and allow it.');
      }
      mailboxes.delete(actor.id);
      await gmail.saveConnection({ userId: actor.id, email, refreshToken: cipher.encrypt(refreshToken) });
    },

    async disconnect(actor) {
      await gmail.deleteConnection(actor.id);
      mailboxes.delete(actor.id);
    },

    async followups(actor, { fresh = false } = {}) {
      const connection = await gmail.getConnection(actor.id);
      if (!connection) return { configured: client.isConfigured, connected: false };
      let mailbox;
      try {
        mailbox = await scan(actor.id, connection.refreshToken, fresh);
      } catch (err) {
        // Still "connected", so the page can offer to disconnect.
        const { message } = friendly(err);
        if (!(err instanceof GoogleError)) throw err;
        return { configured: true, connected: true, email: connection.email, error: message, items: [] };
      }
      const [people, crm] = await Promise.all([users.list({ activeOnly: false }), crmService.directory()]);
      const directory = createDirectory({
        ours: [connection.email, ...people.map((p) => p.email), ...crm.team], contacts: crm.contacts,
      });
      return {
        configured: true,
        connected: true,
        email: connection.email,
        scannedAt: new Date(mailbox.scannedAt).toISOString(),
        checked: mailbox.threads.size,
        total: mailbox.total,
        more: mailbox.more,
        items: [...mailbox.threads.values()].map((t) => missedIn(t, directory, now())).filter(Boolean)
          .sort((a, b) => b.days - a.days || a.at.localeCompare(b.at)),
      };
    },
  };
}
