import { randomBytes } from 'node:crypto';
import { badRequest, forbidden, notFound } from './errors.js';

const PAGE_SIZE = 20;

export function createTaskService({ db, tasks, taskNotes, users, calendarService, pushService }) {
  const isAssignee = (actor, task) => task.assignee.id === actor.id;
  const canManage = (actor, task) => task.creator.id === actor.id || actor.role === 'admin';

  const view = (actor, { googleEventId, ...task }) => ({
    ...task,
    permissions: {
      respond: isAssignee(actor, task),
      sendNote: isAssignee(actor, task) && task.creator.id !== actor.id,
      manage: canManage(actor, task),
      readNotes: isAssignee(actor, task) || canManage(actor, task),
    },
  });

  const inScope = (actor, scope) => ({
    assignedTo: scope === 'mine' ? actor.id : undefined,
    createdBy: scope === 'given' ? actor.id : undefined,
    involving: scope === 'involved' ? actor.id : undefined,
  });

  async function load(id, tx) {
    const task = await tasks.findById(id, tx);
    if (!task) throw notFound('This task no longer exists.');
    return task;
  }

  async function requireActiveUser(id, tx) {
    if (!(await users.findById(id, tx))?.active) throw badRequest('Choose an active person to give this task to.');
  }

  /** Runs a change and queues its calendar update in the same transaction. */
  async function change(work) {
    const result = await db.transaction(work);
    calendarService.kick();
    return result;
  }

  /** Nobody needs a notification about what they did themselves. */
  const notify = (actor, userId, kind) => { if (userId !== actor.id) pushService.notify(userId, kind); };

  return {
    async list(actor, { scope, status, search, page }) {
      const filter = { search, status, ...inScope(actor, scope) };
      const [items, counts] = await Promise.all([
        tasks.list(filter, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
        tasks.countByStatus(filter),
      ]);
      const total = status ? counts[status] : counts.pending + counts.on_progress + counts.completed;
      return {
        items: items.map((t) => view(actor, t)),
        counts,
        page,
        pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      };
    },

    /** Tasks due from `from` up to, not including, `to`. */
    async calendar(actor, { scope, from, to }) {
      const items = await tasks.listByDueDate({ from, to, ...inScope(actor, scope) });
      return items.map((t) => view(actor, t));
    },

    async create(actor, input) {
      const googleEventId = randomBytes(16).toString('hex');
      const id = await change(async (tx) => {
        await requireActiveUser(input.assignedTo, tx);
        const taskId = await tasks.create({ ...input, createdBy: actor.id, googleEventId }, tx);
        await calendarService.enqueue(taskId, tx);
        return taskId;
      });
      notify(actor, input.assignedTo, 'task');
      return view(actor, await load(id));
    },

    async update(actor, id, input) {
      const reassigned = await change(async (tx) => {
        const task = await load(id, tx);
        if (!canManage(actor, task)) throw forbidden('Only the person who gave this task or an admin can edit it.');
        await tasks.update(id, input, tx);
        if (input.assignedTo !== task.assignee.id) {
          await requireActiveUser(input.assignedTo, tx);
          await tasks.reassign(id, input.assignedTo, tx);
        }
        await calendarService.enqueue(id, tx);
        return input.assignedTo !== task.assignee.id;
      });
      if (reassigned) notify(actor, input.assignedTo, 'task');
      return view(actor, await load(id));
    },

    async setStatus(actor, id, status) {
      await change(async (tx) => {
        const task = await load(id, tx);
        if (!isAssignee(actor, task)) throw forbidden('Only the person doing this task can change its status.');
        if (task.status === status) return;
        await tasks.updateStatus(id, status, tx);
        await calendarService.enqueue(id, tx);
      });
      return view(actor, await load(id));
    },

    remove(actor, id) {
      return change(async (tx) => {
        const task = await load(id, tx);
        if (!canManage(actor, task)) throw forbidden('Only the person who gave this task or an admin can delete it.');
        await tasks.remove(id, tx);
        await calendarService.enqueue(id, tx);
      });
    },

    async sendNote(actor, id, body) {
      const task = await load(id);
      if (!isAssignee(actor, task)) throw forbidden('Only the person doing this task can send a note about it.');
      if (task.creator.id === actor.id) {
        throw badRequest('You gave yourself this task, so there is nobody to send a note to.');
      }
      await taskNotes.create({ taskId: id, senderId: actor.id, recipientId: task.creator.id, body });
      notify(actor, task.creator.id, 'note');
    },

    async listNotes(actor, id) {
      const task = await load(id);
      if (!isAssignee(actor, task) && !canManage(actor, task)) throw forbidden();
      return taskNotes.listForTask(id);
    },
  };
}
