import { schemas } from '../validation.js';

export function createTaskController({ taskService }) {
  const id = (req) => schemas.id.parse(req.params.id);
  return {
    list: async (req, res) => res.json(await taskService.list(req.user, schemas.listTasks.parse(req.query))),
    calendar: async (req, res) => res.json(await taskService.calendar(req.user, schemas.calendar.parse(req.query))),
    create: async (req, res) => res.status(201).json(await taskService.create(req.user, schemas.task.parse(req.body))),
    update: async (req, res) => res.json(await taskService.update(req.user, id(req), schemas.task.parse(req.body))),
    setStatus: async (req, res) =>
      res.json(await taskService.setStatus(req.user, id(req), schemas.taskStatus.parse(req.body).status)),
    remove: async (req, res) => {
      await taskService.remove(req.user, id(req));
      res.status(204).end();
    },
    listNotes: async (req, res) => res.json(await taskService.listNotes(req.user, id(req))),
    sendNote: async (req, res) => {
      await taskService.sendNote(req.user, id(req), schemas.taskNote.parse(req.body).body);
      res.status(201).json({ sent: true });
    },
  };
}
