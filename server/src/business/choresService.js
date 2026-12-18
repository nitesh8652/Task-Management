import { AppError } from './errors.js';

const DAY_MS = 86_400_000;
const MAX_DAYS_LATE = 14; // anything later is treated as abandoned and left out
const NOBODY = 'none';
const indiaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
const clean = (text) => (text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const firstOf = (name) => clean(name).split(' ')[0];

/** "Diya" and "Diya Limbachiya" are one person, unless several people are called Diya. */
function matchName(people, name) {
  const wanted = clean(name);
  if (!wanted) return undefined;
  const full = people.find((p) => clean(p.name) === wanted || p.aliases.includes(wanted));
  if (full) return full;
  const similar = people.filter((p) => firstOf(p.name) === firstOf(wanted)
    && (!wanted.includes(' ') || !clean(p.name).includes(' ')));
  return similar.length === 1 ? similar[0] : undefined;
}

/** Everyone in the CRM's team and in this app. The same person in both becomes one entry. */
export function mergePeople(members, users) {
  const people = [];
  for (const { name, email } of members) {
    if (clean(name)) people.push({ key: `crm-${people.length}`, inCrm: true, name, aliases: [], emails: [clean(email)].filter(Boolean), user: null });
  }
  const fromCrm = [...people];
  for (const user of users) {
    const email = clean(user.email);
    const same = fromCrm.find((p) => p.emails.includes(email)) ?? matchName(fromCrm, user.name);
    const { id, name, avatarSeed, colorIndex } = user;
    const account = { id, name, avatarSeed, colorIndex };
    if (same && !same.user) Object.assign(same, { key: `user-${id}`, user: account, aliases: [clean(name)], emails: [...new Set([...same.emails, email])] });
    else people.push({ key: `user-${id}`, name, aliases: [], emails: [email], user: account });
  }
  return people;
}

/** Each person's day, from this app's tasks, the CRM, the Gmail an admin connected and the team's WhatsApp. */
export function createChoresService({ tasks, users, crmService, gmailService, whatsappService, now = Date.now }) {
  return {
    /** Admins get the CRM's team, others only themselves. days: 1 for today, 7 for the last 7 days. What is open does not depend on it. */
    async overview(actor, { days }) {
      const today = indiaDay.format(now());
      const startOfToday = Date.parse(`${today}T00:00:00+05:30`);
      const since = startOfToday - (days - 1) * DAY_MS;
      const sinceDay = indiaDay.format(since);

      let crmError = null;
      const readCrm = (promise, empty) => promise.catch((err) => {
        if (!(err instanceof AppError)) throw err;
        crmError = err.message;
        return empty;
      });
      const [accounts, { members, companies, phones }, crm, updates, work] = await Promise.all([
        users.list({ activeOnly: true }), crmService.directory(),
        readCrm(crmService.followups(), { configured: true, items: [] }),
        readCrm(crmService.recentUpdates(), []),
        tasks.listActivity(new Date(since)),
      ]);
      const people = mergePeople(members, accounts);
      const keyOf = (owner) => matchName(people, owner)?.key;
      const [mail, chat] = await Promise.all([
        gmailService.chores(actor, people, since),
        whatsappService.chores({ people, companies, phones, keyOf }, since),
      ]);

      const entry = ({ key, name, user }) => ({
        key, name, user,
        tasks: { added: [], completed: [], today: [], late: [] },
        crm: { updated: [], today: [], late: [], mandates: [] },
        emails: { replied: [], missed: [], followUp: [] },
        chats: { replied: [], missed: [], followUp: [] },
      });
      const entries = new Map([...people, { key: NOBODY, name: 'No one named', user: null }].map((p) => [p.key, entry(p)]));
      const ofUser = new Map(people.filter((p) => p.user).map((p) => [p.user.id, p.key]));
      const ofOwner = (owner) => entries.get(keyOf(owner) ?? NOBODY);
      const ofNames = (names) => (names.length ? names : [NOBODY]).map((key) => entries.get(key));

      for (const task of work) {
        const { id, title, status, dueAt, assignedAt, completedAt, creator, assignee } = task;
        const item = { id, title, status, dueAt, completedAt, creator: creator.name, assignee: assignee.name };
        const giver = entries.get(ofUser.get(creator.id)); // missing for deactivated people
        const doer = entries.get(ofUser.get(assignee.id));
        if (new Date(assignedAt) >= since) giver?.tasks.added.push(item);
        if (status === 'completed') {
          if (completedAt && new Date(completedAt) >= since) doer?.tasks.completed.push(item);
        } else if (new Date(dueAt) < now()) {
          if (new Date(dueAt) >= startOfToday - MAX_DAYS_LATE * DAY_MS) doer?.tasks.late.push(item);
        } else if (new Date(dueAt) < startOfToday + DAY_MS) doer?.tasks.today.push(item);
      }

      // Nearest date first: yesterday's delay matters more than one from years ago.
      for (const item of [...crm.items].sort((a, b) => Math.abs(a.daysLate) - Math.abs(b.daysLate))) {
        const { crm: list } = ofOwner(item.owner);
        const short = { ...item, comment: item.comment?.trim().slice(-300) };
        if (item.kind === 'mandate') list.mandates.push(short);
        else if (item.kind !== 'hold' && item.daysLate === 0) list.today.push(short);
        else if (item.kind !== 'hold' && item.daysLate > 0 && item.daysLate <= MAX_DAYS_LATE) list.late.push(short);
      }
      const savedAt = (item) => `${item.updatedOn} ${item.updatedTime}`;
      for (const item of [...updates].sort((a, b) => savedAt(b).localeCompare(savedAt(a)))) {
        if (item.updatedOn >= sinceDay) ofOwner(item.owner).crm.updated.push(item);
      }

      for (const [source, group] of [[mail, 'emails'], [chat, 'chats']]) {
        for (const { names, ...item } of source.replies) ofNames(names).forEach((p) => p[group].replied.push(item));
        for (const { names, ...item } of source.open) {
          ofNames(names).forEach((p) => p[group][item.type === 'reply' ? 'missed' : 'followUp'].push(item));
        }
      }

      const isEmpty = (p) => [p.tasks, p.crm, p.emails, p.chats].every((group) => Object.values(group).every((list) => !list.length));
      // Without the CRM there is no team list, so everyone with an account is shown instead.
      const inTeam = new Set(people.filter((p) => p.inCrm || !members.length).map((p) => p.key));
      const stateOf = ({ replies, open, ...state }) => state;
      return {
        today,
        crm: { configured: crm.configured, error: crmError },
        gmail: stateOf(mail),
        whatsapp: stateOf(chat),
        people: [...entries.values()].filter((p) => (actor.role === 'admin'
          ? inTeam.has(p.key) || (p.key === NOBODY && !isEmpty(p)) : p.user?.id === actor.id))
          .sort((a, b) => (a.key === NOBODY) - (b.key === NOBODY) || a.name.localeCompare(b.name)),
      };
    },
  };
}
