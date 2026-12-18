import { schemas } from '../validation.js';

export function createFollowupController({ crmService, gmailService, analysisService }) {
  return {
    crm: async (req, res) => res.json(await crmService.followups()),
    gmail: async (req, res) => res.json(await gmailService.followups(req.user, { fresh: req.query.fresh === '1' })),
    latestAnalysis: (req, res) => res.json(analysisService.latest(req.user)),
    analyse: async (req, res) => res.json(await analysisService.analyse(req.user, schemas.analysis.parse(req.body ?? {}))),
  };
}
