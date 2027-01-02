import { AppError, badRequest, notFound } from './errors.js';

const DAY_MS = 86_400_000;
const MAX_DAYS_LATE = 14; // anything later is treated as abandoned and left out
const DONE_DAYS = 45; // how long completed work shows; longer than a CRM entry can stay on the page, so none comes back as pending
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

/** Names an entry in our own tables. A deal keeps its name when the CRM puts it on hold. */
const refOf = ({ id }) => id.replace(/^(active|hold)-/, 'deal-');
/** Names an entry in its present state, for the check on WhatsApp: a new comment or date in the CRM makes it a new one. */
function pointKey(type, item) {
  if (type === 'mail') return `mail-${item.id}|${item.at}`;
  return `${item.ref}|${type === 'crm' ? `${item.due}|${item.updatedOn ?? ''}` : new Date(item.dueAt).toISOString()}`;
}
const completionKey = ({ ref, due }) => `${ref}|${due}`;

/** Everyone in the CRM's team and in this app. The same person in both becomes one entry. */
export function mergePeople(members, users) {
  const people = [];
  for (const { name, email } of members) {
    if (clean(name)) people.push({ key: `crm-${people.length}`, inCrm: true, name, aliases: [], emails: [clean(email)].filter(Boolean), user: null });
  }
  const fromCrm = [...people];
  const byEmail = (user) => fromCrm.find((p) => p.emails.includes(clean(user.email)));
  // Emails first: an account that only has a similar name must not take the place of the real one.
  for (const user of [...users.filter(byEmail), ...users.filter((u) => !byEmail(u))]) {
    const email = clean(user.email);
    const same = byEmail(user) ?? matchName(fromCrm, user.name);
    const { id, name, avatarSeed, colorIndex } = user;
    const account = { id, name, avatarSeed, colorIndex };
    if (same && !same.user) Object.assign(same, { key: `user-${id}`, user: account, aliases: [clean(name)], emails: [...new Set([...same.emails, email])].filter(Boolean) });
    else people.push({ key: `user-${id}`, name, aliases: [], emails: [email].filter(Boolean), user: account });
  }
  return people;
}

/** Each person's open work, from this app's tasks, the CRM and the Gmail an admin connected. */
export function createChoresService({ tasks, users, chores, taskService, crmService, gmailService, whatsappService, now = Date.now }) {
  /** Finds an entry this person may see. due: which follow-up of a CRM entry, because its date can change meanwhile. */
  async function find(actor, ref, { completed, due } = {}) {
    const { people, crm } = await service.overview(actor, { withMail: false });
    const item = people.flatMap(({ tasks: t, crm: c, settled, done }) => [
      ...(completed === true ? [] : [...t.today, ...t.late, ...c.today, ...c.late, ...c.mandates, ...settled.filter((i) => i.ref)]),
      ...(completed === false ? [] : done),
    ]).find((i) => i.ref === ref && (!due || !i.kind || i.due === due));
    if (item) return item;
    if (crm.error) throw new AppError(502, crm.error);
    throw notFound('This entry has changed or is no longer here. Refresh the page.');
  }

  const service = {
    /** Admins get the CRM's team, others only themselves. fresh: read the CRM again now. withMail: false skips Gmail. */
    async overview(actor, { fresh = false, withMail = true } = {}) {
      const today = indiaDay.format(now());
      const startOfToday = Date.parse(`${today}T00:00:00+05:30`);

      let crmError = null;
      const doneSince = new Date(now() - DONE_DAYS * DAY_MS);
      const [accounts, { members }, crm, work, doneTasks, completions] = await Promise.all([
        users.list({ activeOnly: true }), crmService.directory({ fresh }),
        crmService.followups({ fresh }).catch((err) => {
          if (!(err instanceof AppError)) throw err;
          crmError = err.message;
          return { configured: true, items: [] };
        }),
        tasks.listOpen(), tasks.listCompletedSince(doneSince), chores.listCompletions(doneSince),
      ]);
      const people = mergePeople(members, accounts);
      const keyOf = (owner) => matchName(people, owner)?.key;
      const mail = withMail ? await gmailService.chores(actor, people) : { open: [] };

      const entry = ({ key, name, user }) => ({
        key, name, user,
        tasks: { today: [], late: [] },
        crm: { today: [], late: [], mandates: [] },
        emails: { missed: [] },
        settled: [], // on WhatsApp, so not pending any more
        done: [],
      });
      const entries = new Map([...people, { key: NOBODY, name: 'No one named', user: null }].map((p) => [p.key, entry(p)]));
      const ofUser = new Map(people.filter((p) => p.user).map((p) => [p.user.id, p.key]));
      const ofOwner = (owner) => entries.get(keyOf(owner) ?? NOBODY);
      const ofNames = (names) => (names.length ? names : [NOBODY]).map((key) => entries.get(key));

      // Only the person doing a task may change its status, as everywhere in the app.
      const taskItem = ({ id, title, status, dueAt, assignedAt, creator, assignee }) => ({
        id, ref: `task-${id}`, title, status, dueAt, assignedAt, creator: creator.name, canComplete: assignee.id === actor.id,
      });
      /** Adds an entry to a pending list, or to those settled on WhatsApp. */
      const add = (type, person, list, item) => {
        const key = pointKey(type, item);
        const evidence = whatsappService.settledBy(key);
        if (evidence) person.settled.push({ ...item, type, key, settled: evidence });
        else list.push({ ...item, key });
      };
      for (const task of work) {
        const { dueAt, assignee } = task;
        const item = taskItem(task);
        const doer = entries.get(ofUser.get(assignee.id)); // missing for deactivated people
        if (!doer) continue;
        const due = new Date(dueAt).getTime();
        if (due < now()) {
          if (due >= startOfToday - MAX_DAYS_LATE * DAY_MS) add('task', doer, doer.tasks.late, item);
        } else if (due < startOfToday + DAY_MS) add('task', doer, doer.tasks.today, item);
      }

      for (const task of doneTasks) {
        entries.get(ofUser.get(task.assignee.id))?.done.push({ ...taskItem(task), completedAt: task.completedAt, completedBy: task.assignee.name });
      }
      for (const { item, ...completion } of completions) ofOwner(item.owner).done.push({ ...item, ...completion, canComplete: true });
      const completed = new Set(completions.map(completionKey));

      // Nearest date first: yesterday's delay matters more than one from years ago.
      for (const item of [...crm.items].sort((a, b) => Math.abs(a.daysLate) - Math.abs(b.daysLate))) {
        const owner = ofOwner(item.owner);
        const { crm: list } = owner;
        const short = { ...item, ref: refOf(item), comment: item.comment?.trim().slice(-300), canComplete: true };
        if (completed.has(completionKey(short))) continue;
        if (item.kind === 'mandate') list.mandates.push(short);
        else if (item.kind !== 'hold' && item.daysLate === 0) add('crm', owner, list.today, short);
        else if (item.kind !== 'hold' && item.daysLate > 0 && item.daysLate <= MAX_DAYS_LATE) add('crm', owner, list.late, short);
      }
      // Mail of ours that nobody answered is on the Follow-ups page only.
      for (const { names, ...item } of mail.open) {
        if (item.type === 'reply') ofNames(names).forEach((p) => add('mail', p, p.emails.missed, item));
      }

      const isEmpty = (p) => !p.done.length && !p.settled.length && [p.tasks, p.crm, p.emails].every((group) => Object.values(group).every((list) => !list.length));
      // Without the CRM there is no team list, so everyone with an account is shown instead.
      const inTeam = new Set(people.filter((p) => p.inCrm || !members.length).map((p) => p.key));
      const { open, ...gmail } = mail;
      const visible = [...entries.values()].filter((p) => (actor.role === 'admin'
        ? inTeam.has(p.key) || (p.key === NOBODY && !isEmpty(p)) : p.user?.id === actor.id))
        .sort((a, b) => (a.key === NOBODY) - (b.key === NOBODY) || a.name.localeCompare(b.name));

      const items = visible.flatMap((p) => [...Object.values(p.tasks).flat(), ...Object.values(p.crm).flat(), ...p.settled.filter((i) => i.ref), ...p.done]);
      const comments = Map.groupBy(await chores.listComments([...new Set(items.map((i) => i.ref))]), (c) => c.ref);
      for (const item of items) item.comments = (comments.get(item.ref) ?? []).map(({ ref, ...comment }) => comment);
      for (const p of visible) p.done.sort((a, b) => b.completedAt - a.completedAt);
      return {
        today,
        crm: { configured: crm.configured, error: crmError, loadedAt: crm.loadedAt ?? null },
        gmail,
        people: visible,
      };
    },

    /** Puts an entry back that WhatsApp seemed to settle. */
    async keepPending(actor, key) {
      const { people } = await service.overview(actor);
      if (!people.some((p) => p.settled.some((i) => i.key === key))) throw notFound('This entry has changed or is no longer here. Refresh the page.');
      whatsappService.keepPending(key);
    },

    async comment(actor, ref, body) {
      await find(actor, ref);
      await chores.addComment({ ref, authorId: actor.id, body });
    },

    /** A task changes its status. A CRM entry is only marked here, because the CRM is never changed. */
    async setCompleted(actor, ref, { completed, due }) {
      if (ref.startsWith('task-')) {
        await taskService.setStatus(actor, Number(ref.slice('task-'.length)), completed ? 'completed' : 'on_progress');
        return;
      }
      if (!due) throw badRequest('Refresh the page and try again.');
      const { id, kind, company, lender, owner, status, pendingWith } = await find(actor, ref, { completed: !completed, due });
      if (completed) await chores.complete({ ref, due, item: { id, kind, company, lender, owner, status, pendingWith }, userId: actor.id });
      else await chores.reopen({ ref, due });
    },
  };
  return service;
}
