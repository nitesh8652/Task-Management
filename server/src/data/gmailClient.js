const THREADS_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/threads';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const HEADERS = ['from', 'to', 'subject', 'list-unsubscribe', 'list-id', 'precedence', 'auto-submitted'];
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

function partOf(payload, type) {
  if (payload?.mimeType === type && payload.body?.data) return Buffer.from(payload.body.data, 'base64url').toString('utf8');
  for (const part of payload?.parts ?? []) {
    const found = partOf(part, type);
    if (found) return found;
  }
  return '';
}

/** What the sender wrote in this mail, without the older mails quoted below it. Long texts keep only both ends. */
export function ownText(payload) {
  const plain = partOf(payload, 'text/plain') || partOf(payload, 'text/html')
    .split(/<(?:div|blockquote)[^>]*(?:gmail_quote|divRplyFwdMsg|type="cite")/i)[0]
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);
  const text = plain.replace(/\r/g, '')
    .split(/^\s*(?:>|On\s[^\n]{5,200}(?:\n[^\n]{0,120})?wrote:|-{2,}\s*(?:Original|Forwarded) message|\*?From:\*?[^\n]+\n+\s*\*?(?:Sent|Date|To):)/mi)[0]
    .trim();
  return text.length > 2500 ? `${text.slice(0, 500)}\n${text.slice(-2000)}` : text;
}

/** Reads conversations from Gmail. It cannot change or send anything. */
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
      const threads = new Map(); // a conversation that moves up while we read may be on two pages
      let pageToken;
      do {
        const page = await get(accessToken, '', { q, maxResults: 500, ...(pageToken && { pageToken }) }); // 500 is Google's maximum
        for (const thread of page.threads ?? []) threads.set(thread.id, thread);
        pageToken = page.nextPageToken;
      } while (pageToken && threads.size < limit);
      return { threads: [...threads.values()].slice(0, limit), more: Boolean(pageToken) };
    },
    /** Whether this mailbox ever sent a mail to the address. */
    async hasWrittenTo(accessToken, email) {
      const page = await get(accessToken, '', { q: `in:sent to:"${email.replaceAll('"', '')}"`, maxResults: 1 });
      return Boolean(page.threads?.length);
    },
    async getThread(accessToken, id) {
      const thread = await get(accessToken, `/${encodeURIComponent(id)}`,
        { format: 'full', fields: 'messages(labelIds,internalDate,snippet,payload)' });
      return (thread.messages ?? []).map((m) => ({
        labels: m.labelIds ?? [],
        at: Number(m.internalDate),
        snippet: m.snippet ?? '',
        text: ownText(m.payload) || (m.snippet ?? ''),
        headers: Object.fromEntries((m.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value])
          .filter(([name]) => HEADERS.includes(name))),
      }));
    },
  };
}
