import { schemas } from '../validation.js';

export function createNoteController({ noteService }) {
  const id = (req) => schemas.id.parse(req.params.id);
  return {
    inbox: async (req, res) => res.json(await noteService.inbox(req.user)),
    unreadCount: async (req, res) => res.json({ unread: await noteService.unreadCount(req.user) }),
    markInboxRead: async (req, res) => {
      await noteService.markInboxRead(req.user, schemas.markRead.parse(req.body).upToId);
      res.status(204).end();
    },
    list: async (req, res) => res.json(await noteService.list(req.user)),
    create: async (req, res) =>
      res.status(201).json(await noteService.create(req.user, schemas.personalNote.parse(req.body))),
    update: async (req, res) =>
      res.json(await noteService.update(req.user, id(req), schemas.personalNote.parse(req.body))),
    remove: async (req, res) => {
      await noteService.remove(req.user, id(req));
      res.status(204).end();
    },
  };
}
