import { AppError, badRequest } from './errors.js';

/**
 * Connects a person's Google account: one sign-in for Calendar and Gmail, or one for each when they use two accounts.
 * services: { calendar, gmail }, each with `scope`, `connect(actor, grant)`, `disconnect(actor)` and `status(actor)`.
 */
export function createGoogleConnectionService({ auth, services }) {
  const chosen = (target) => (target === 'both' ? Object.values(services) : [services[target]]);

  return {
    authorizationUrl(target, state) {
      if (!auth.isConfigured) throw badRequest('Google is not set up on the server yet.');
      return auth.authorizationUrl(state, chosen(target).map((s) => s.scope).join(' '));
    },

    /** Saves everything the person allowed, and then reports what they did not. */
    async connect(actor, target, code) {
      const grant = await auth.exchangeCode(code);
      const problems = [];
      for (const service of chosen(target)) {
        try {
          await service.connect(actor, grant);
        } catch (err) {
          if (!(err instanceof AppError)) throw err;
          problems.push(err.message);
        }
      }
      if (problems.length) throw badRequest(problems.join(' '));
    },

    disconnect: (actor, target) => services[target].disconnect(actor),

    async status(actor) {
      const [calendar, gmail] = await Promise.all([services.calendar.status(actor), services.gmail.status(actor)]);
      return { configured: auth.isConfigured, calendar, gmail };
    },
  };
}
