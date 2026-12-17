const THREADS_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/threads';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const HEADERS = ['From', 'To', 'Subject', 'List-Unsubscribe', 'Precedence', 'Auto-Submitted'];

/** Reads conversation headers and previews from Gmail. It cannot change or send anything. */
export function createGmailClient(auth) {
  const get = (accessToken, path, query) => auth.request(`${THREADS_URL}${path}?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return {
    isConfigured: auth.isConfigured,
    // The person may want another account here than for their calendar.
    authorizationUrl: (state) => auth.authorizationUrl(state, SCOPE, 'select_account consent'),
    exchangeCode: auth.exchangeCode,
    refreshAccessToken: auth.refreshAccessToken,

    /** Newest conversations first: { threads: [{ id, historyId }], more }. historyId changes with every new message. */
    async listThreads(accessToken, q, limit) {
      const page = await get(accessToken, '', { q, maxResults: limit });
      return { threads: page.threads ?? [], more: Boolean(page.nextPageToken) };
    },
    async getThread(accessToken, id) {
      const thread = await get(accessToken, `/${encodeURIComponent(id)}`,
        [['format', 'metadata'], ...HEADERS.map((h) => ['metadataHeaders', h])]);
      return (thread.messages ?? []).map((m) => ({
        labels: m.labelIds ?? [],
        at: Number(m.internalDate),
        snippet: m.snippet ?? '',
        headers: Object.fromEntries((m.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value])),
      }));
    },
  };
}
