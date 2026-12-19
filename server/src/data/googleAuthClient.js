const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export class GoogleError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status; // 0 when Google could not be reached
    this.code = code;
  }
}

/** Google no longer accepts the saved sign-in: it expired, or the person withdrew it. */
export const isSignInExpired = (err) => err instanceof GoogleError && (err.status === 401 || err.code === 'invalid_grant');

/** Google sign-in and requests, shared by Calendar and Gmail. `fetch` is injectable for tests. */
export function createGoogleAuthClient({ clientId, clientSecret, redirectUri }, fetch = globalThis.fetch) {
  async function request(url, options) {
    let res;
    let text;
    try {
      res = await fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
      text = await res.text();
    } catch {
      throw new GoogleError('Google could not be reached.', 0);
    }
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { /* non-JSON error page */ }
    if (!res.ok) {
      const message = body.error_description || body.error?.message || body.error || `HTTP ${res.status}`;
      throw new GoogleError(`Google: ${message}`, res.status, typeof body.error === 'string' ? body.error : undefined);
    }
    return body;
  }

  const token = (params) => request(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
  });

  return {
    isConfigured: Boolean(clientId && clientSecret && redirectUri),
    request,

    authorizationUrl(state, scope) {
      return `${AUTH_URL}?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: `openid email ${scope}`,
        access_type: 'offline',
        // Lets people choose another account. Without "consent" Google omits the refresh token on reconnect.
        prompt: 'select_account consent',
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
  };
}
