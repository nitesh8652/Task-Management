import { notFound } from './errors.js';

export function createNoteService({ personalNotes, taskNotes }) {
  const missing = () => notFound('This note no longer exists.');
  return {
    inbox: (actor) => taskNotes.listForRecipient(actor.id),
    unreadCount: (actor) => taskNotes.countUnread(actor.id),
    markInboxRead: (actor, upToId) => taskNotes.markRead(actor.id, upToId),

    list: (actor) => personalNotes.list(actor.id),
    create: async (actor, input) => personalNotes.find(actor.id, await personalNotes.create(actor.id, input)),
    async update(actor, id, input) {
      await personalNotes.update(actor.id, id, input);
      const note = await personalNotes.find(actor.id, id);
      if (!note) throw missing();
      return note;
    },
    async remove(actor, id) {
      if (!(await personalNotes.remove(actor.id, id))) throw missing();
    },
  };
}
