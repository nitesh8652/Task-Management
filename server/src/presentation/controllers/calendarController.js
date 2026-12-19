import { randomBytes } from 'node:crypto';
import { AppError } from '../../business/errors.js';
import { schemas } from '../validation.js';

const STATE_COOKIE = 'google_state';

export function createCalendarController({ googleConnections, eventService, appUrl, secureCookies }) {
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/api/google' };
  const back = (res, params) => res.redirect(`${appUrl}/connections?${new URLSearchParams(params)}`);
  const eventId = (req) => schemas.eventId.parse(req.params.id);
  return {
    listEvents: async (req, res) => res.json(await eventService.list(req.user, schemas.dateRange.parse(req.query))),
    createEvent: async (req, res) =>
      res.status(201).json(await eventService.create(req.user, schemas.event.parse(req.body))),
    updateEvent: async (req, res) =>
      res.json(await eventService.update(req.user, eventId(req), schemas.eventChanges.parse(req.body))),
    respond: async (req, res) =>
      res.json(await eventService.respond(req.user, eventId(req), schemas.eventResponse.parse(req.body).response)),
    removeEvent: async (req, res) => {
      await eventService.remove(req.user, eventId(req));
      res.status(204).end();
    },

    connections: async (req, res) => res.json(await googleConnections.status(req.user)),

    /** Sends the user to Google's consent page. */
    connect: (req, res) => {
      const target = schemas.googleTarget.parse(req.params.target);
      // The user id stops a sign-in started by one person from finishing in another's account.
      const state = `${req.user.id}.${target}.${randomBytes(24).toString('hex')}`;
      const url = googleConnections.authorizationUrl(target, state);
      res.cookie(STATE_COOKIE, state, { ...cookieOptions, maxAge: 10 * 60_000 });
      res.redirect(url);
    },

    /** Google sends the user back here. The state check blocks forged callbacks. */
    callback: async (req, res) => {
      const expected = req.cookies[STATE_COOKIE];
      res.clearCookie(STATE_COOKIE, cookieOptions);
      const { state, code, error } = req.query;
      if (error) return back(res, { error: 'Google was not connected because access was declined.' });
      if (!expected || state !== expected || !expected.startsWith(`${req.user.id}.`) || typeof code !== 'string') {
        return back(res, { error: 'The Google sign-in expired. Please try again.' });
      }
      try {
        await googleConnections.connect(req.user, expected.split('.')[1], code);
      } catch (err) {
        console.error(err);
        return back(res, {
          error: err instanceof AppError ? err.message : 'Google could not be connected. Please try again.',
        });
      }
      return back(res, { connected: '1' });
    },

    disconnect: async (req, res) => {
      await googleConnections.disconnect(req.user, schemas.googleService.parse(req.params.target));
      res.status(204).end();
    },
  };
}
