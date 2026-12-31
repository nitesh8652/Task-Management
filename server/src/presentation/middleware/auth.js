import { forbidden } from '../../business/errors.js';
import { SESSION_DAYS } from '../../business/authService.js';

const COOKIE = 'session';

export function createSessionCookie({ secure }) {
  const options = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  return {
    set: (res, token) => res.cookie(COOKIE, token, { ...options, maxAge: SESSION_DAYS * 86_400_000 }),
    clear: (res) => res.clearCookie(COOKIE, options),
  };
}

/** The phone app sends its token in a header, because it has no cookies. */
export const bearerOf = (req) => /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];

export const requireLogin = (authService) => async (req, res, next) => {
  req.user = await authService.authenticate(bearerOf(req) ?? req.cookies[COOKIE]);
  next();
};

export function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') throw forbidden('Only an admin can do that.');
  next();
}
