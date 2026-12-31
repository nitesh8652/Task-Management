const SERVER = (process.env.EXPO_PUBLIC_SERVER_URL ?? '').replace(/\/+$/, '');
const TIMEOUT_MS = 20_000;
const CHORES_TIMEOUT_MS = 60_000; // the server reads the CRM, Gmail and the calendar first

let token: string | null = null;
let onSignedOut = () => {};
export const setToken = (next: string | null) => { token = next; };
export const setSignedOutHandler = (handler: () => void) => { onSignedOut = handler; };

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!SERVER) throw new ApiError('This app was built without the address of the server (EXPO_PUBLIC_SERVER_URL).');
  const sentWith = token;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), path.startsWith('/chores') ? CHORES_TIMEOUT_MS : TIMEOUT_MS);
  let res: Response;
  let data;
  try {
    res = await fetch(`${SERVER}/api${path}`, {
      method,
      credentials: 'omit', // the token is the login; cookies would only get in its way
      headers: {
        ...(sentWith ? { Authorization: `Bearer ${sentWith}` } : null),
        ...(body ? { 'Content-Type': 'application/json' } : null),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: abort.signal,
    });
    data = await res.text().then((text) => { try { return JSON.parse(text); } catch { return null; } });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // An answer to an older login must not end the current one.
    if (res.status === 401 && !path.startsWith('/auth/') && sentWith === token) onSignedOut();
    throw new ApiError(data?.error ?? 'The server is not responding. Please try again.', res.status);
  }
  return data;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T = null>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T = null>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T = null>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T = null>(path: string, body?: unknown) => request<T>('DELETE', path, body),
};
