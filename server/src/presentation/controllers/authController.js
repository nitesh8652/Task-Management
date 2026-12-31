import { MOBILE_SESSION_DAYS } from '../../business/authService.js';
import { bearerOf } from '../middleware/auth.js';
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
    /** For the phone app. Only here is the token readable; the website keeps it in a cookie that scripts cannot read. */
    mobileLogin: async (req, res) => res.json(await authService.login(schemas.login.parse(req.body), MOBILE_SESSION_DAYS)),
    me: (req, res) => res.json({ user: req.user }),
    changePassword: async (req, res) => {
      const input = schemas.changePassword.parse(req.body);
      if (bearerOf(req)) res.json(await authService.changePassword(req.user.id, input, MOBILE_SESSION_DAYS));
      else start(res, await authService.changePassword(req.user.id, input));
    },
    logout: (req, res) => {
      cookie.clear(res);
      res.status(204).end();
    },
  };
}
