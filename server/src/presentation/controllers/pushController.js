import { schemas } from '../validation.js';

export function createPushController({ pushService }) {
  const token = (req) => schemas.pushDevice.parse(req.body).token;
  return {
    register: async (req, res) => {
      await pushService.register(req.user, token(req));
      res.status(204).end();
    },
    unregister: async (req, res) => {
      await pushService.unregister(req.user, token(req));
      res.status(204).end();
    },
  };
}
