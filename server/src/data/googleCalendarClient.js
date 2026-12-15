const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events';

export class GoogleError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Talks to Google's OAuth and Calendar REST APIs. `fetch` is injectable for tests. */
export function createGoogleCalendarClient({ clientId, clientSecret, redirectUri }, fetch = globalThis.fetch) {
  async function request(url, options) {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { /* non-JSON error page */ }
    if (!res.ok) {
      const message = body.error_description || body.error?.message || body.error || `HTTP ${res.status}`;
      throw new GoogleError(`Google: ${message}`, res.status);
    }
    return body;
  }

  const token = (params) => request(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
  });

  // sendUpdates=all makes Google email the attendee about every change.
  const events = (accessToken, method, path, body) => request(`${EVENTS_URL}${path}?sendUpdates=all`, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });

  return {
    isConfigured: Boolean(clientId && clientSecret && redirectUri),

    authorizationUrl(state) {
      return `${AUTH_URL}?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPES,
        access_type: 'offline',
        prompt: 'consent', // without this Google omits the refresh token on reconnect
        state,
      })}`;
    },

    async exchangeCode(code) {
      const tokens = await token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
      const profile = await request(USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      return { refreshToken: tokens.refresh_token, scope: tokens.scope ?? '', email: profile.email };
    },

    async refreshAccessToken(refreshToken) {
      const tokens = await token({ grant_type: 'refresh_token', refresh_token: refreshToken });
      return { accessToken: tokens.access_token, expiresAt: Date.now() + (tokens.expires_in - 60) * 1000 };
    },

    /** Safe to repeat: the event id is ours, so a retry never creates a duplicate. */
    async upsertEvent(accessToken, eventId, event) {
      try {
        await events(accessToken, 'PATCH', `/${eventId}`, event);
      } catch (err) {
        if (err.status !== 404) throw err;
        await events(accessToken, 'POST', '', { id: eventId, ...event });
      }
    },

    async deleteEvent(accessToken, eventId) {
      try {
        await events(accessToken, 'DELETE', `/${eventId}`);
      } catch (err) {
        if (err.status !== 404 && err.status !== 410) throw err; // already gone
      }
    },
  };
}
