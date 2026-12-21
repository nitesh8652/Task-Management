import { schemas } from '../validation.js';

export function createChoresController({ choresService, choresSummaryService }) {
  return {
    overview: async (req, res) => res.json(await choresService.overview(req.user, schemas.chores.parse(req.query))),
    comment: async (req, res) => {
      await choresService.comment(req.user, schemas.choreRef.parse(req.params.ref), schemas.choreComment.parse(req.body).body);
      res.status(201).json({ added: true });
    },
    setCompleted: async (req, res) => {
      await choresService.setCompleted(req.user, schemas.choreRef.parse(req.params.ref), schemas.choreCompleted.parse(req.body));
      res.status(204).end();
    },
    keepPending: async (req, res) => {
      await choresService.keepPending(req.user, schemas.choreKey.parse(req.body).key);
      res.status(204).end();
    },
    latestSummary: (req, res) => res.json(choresSummaryService.latest(req.user, schemas.chores.parse(req.query))),
    startSummary: async (req, res) => {
      const input = { ...schemas.chores.parse(req.query), ...schemas.analysis.parse(req.body ?? {}) };
      await choresSummaryService.start(req.user, input);
      res.status(202).json({ started: true });
    },
    stopSummary: (req, res) => {
      choresSummaryService.stop(req.user, schemas.chores.parse(req.query));
      res.status(204).end();
    },
  };
}
