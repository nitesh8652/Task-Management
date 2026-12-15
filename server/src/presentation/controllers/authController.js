import { schemas } from '../validation.js';

export function createAuthController({ authService, cookie }) {
  const start = (res, { user, token }, status = 200) => {
    cookie.set(res, token);
    res.status(status).json({ user });
  };
  return {
    status: async (req, res) => res.json({ needsSetup: await authService.needsSetup() }),
    setup: async (req, res) => start(res, await authService.setup(schemas.setup.parse(req.body)), 201),
    login: async (req, res) => start(res, await authService.login(schemas.login.parse(req.body))),
    me: (req, res) => res.json({ user: req.user }),
    changePassword: async (req, res) =>
      start(res, await authService.changePassword(req.user.id, schemas.changePassword.parse(req.body))),
    logout: (req, res) => {
      cookie.clear(res);
      res.status(204).end();
    },
  };
}
