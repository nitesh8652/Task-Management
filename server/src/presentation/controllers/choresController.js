import { schemas } from '../validation.js';

export function createChoresController({ choresService, choresSummaryService }) {
  return {
    overview: async (req, res) => res.json(await choresService.overview(req.user, schemas.chores.parse(req.query))),
    latestSummary: (req, res) => res.json(choresSummaryService.latest(req.user, schemas.chores.parse(req.query))),
    summarise: async (req, res) => {
      const input = { ...schemas.chores.parse(req.query), ...schemas.analysis.parse(req.body ?? {}) };
      res.json(await choresSummaryService.summarise(req.user, input));
    },
  };
}
