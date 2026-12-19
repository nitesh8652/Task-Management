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
    if (same && !same.user) Object.assign(same, { key: `user-${id}`, user: account, aliases: [clean(name)], emails: [...new Set([...same.emails, email])].filter(Boolean) });
    else people.push({ key: `user-${id}`, name, aliases: [], emails: [email].filter(Boolean), user: account });
  }
  return people;
}

/** Each person's open work, from this app's tasks, the CRM and the Gmail an admin connected. */
export function createChoresService({ tasks, users, crmService, gmailService, now = Date.now }) {
  return {
    /** Admins get the CRM's team, others only themselves. fresh: read the CRM again now. */
    async overview(actor, { fresh = false } = {}) {
      const today = indiaDay.format(now());
      const startOfToday = Date.parse(`${today}T00:00:00+05:30`);

      let crmError = null;
      const [accounts, { members }, crm, work] = await Promise.all([
        users.list({ activeOnly: true }), crmService.directory({ fresh }),
        crmService.followups({ fresh }).catch((err) => {
          if (!(err instanceof AppError)) throw err;
          crmError = err.message;
          return { configured: true, items: [] };
        }),
        tasks.listOpen(),
      ]);
      const people = mergePeople(members, accounts);
      const keyOf = (owner) => matchName(people, owner)?.key;
      const mail = await gmailService.chores(actor, people);

      const entry = ({ key, name, user }) => ({
        key, name, user,
        tasks: { today: [], late: [] },
        crm: { today: [], late: [], mandates: [] },
        emails: { missed: [] },
      });
      const entries = new Map([...people, { key: NOBODY, name: 'No one named', user: null }].map((p) => [p.key, entry(p)]));
      const ofUser = new Map(people.filter((p) => p.user).map((p) => [p.user.id, p.key]));
      const ofOwner = (owner) => entries.get(keyOf(owner) ?? NOBODY);
      const ofNames = (names) => (names.length ? names : [NOBODY]).map((key) => entries.get(key));

      for (const task of work) {
        const { id, title, status, dueAt, creator, assignee } = task;
        const item = { id, title, status, dueAt, creator: creator.name };
        const doer = entries.get(ofUser.get(assignee.id)); // missing for deactivated people
        const due = new Date(dueAt).getTime();
        if (due < now()) {
          if (due >= startOfToday - MAX_DAYS_LATE * DAY_MS) doer?.tasks.late.push(item);
        } else if (due < startOfToday + DAY_MS) doer?.tasks.today.push(item);
      }

      // Nearest date first: yesterday's delay matters more than one from years ago.
      for (const item of [...crm.items].sort((a, b) => Math.abs(a.daysLate) - Math.abs(b.daysLate))) {
        const { crm: list } = ofOwner(item.owner);
        const short = { ...item, comment: item.comment?.trim().slice(-300) };
        if (item.kind === 'mandate') list.mandates.push(short);
        else if (item.kind !== 'hold' && item.daysLate === 0) list.today.push(short);
        else if (item.kind !== 'hold' && item.daysLate > 0 && item.daysLate <= MAX_DAYS_LATE) list.late.push(short);
      }
      // Mail of ours that nobody answered is on the Follow-ups page only.
      for (const { names, ...item } of mail.open) {
        if (item.type === 'reply') ofNames(names).forEach((p) => p.emails.missed.push(item));
      }

      const isEmpty = (p) => [p.tasks, p.crm, p.emails].every((group) => Object.values(group).every((list) => !list.length));
      // Without the CRM there is no team list, so everyone with an account is shown instead.
      const inTeam = new Set(people.filter((p) => p.inCrm || !members.length).map((p) => p.key));
      const { open, ...gmail } = mail;
      return {
        today,
        crm: { configured: crm.configured, error: crmError, loadedAt: crm.loadedAt ?? null },
        gmail,
        people: [...entries.values()].filter((p) => (actor.role === 'admin'
          ? inTeam.has(p.key) || (p.key === NOBODY && !isEmpty(p)) : p.user?.id === actor.id))
          .sort((a, b) => (a.key === NOBODY) - (b.key === NOBODY) || a.name.localeCompare(b.name)),
      };
    },
  };
}
