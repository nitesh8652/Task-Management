const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const MAX_MESSAGES = 100; // Expo accepts no more in one request

/** Sends notifications through Expo, which hands them to Google. Both can read the text, so keep it neutral. */
export function createPushClient(fetch = globalThis.fetch) {
  return {
    /** Returns one { token, error } per message; error is null when Expo accepted it. */
    async send(tokens, message) {
      const results = [];
      for (let i = 0; i < tokens.length; i += MAX_MESSAGES) {
        const part = tokens.slice(i, i + MAX_MESSAGES);
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(part.map((to) => ({ to, ...message }))),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`Expo HTTP ${res.status}`);
        const { data } = await res.json();
        results.push(...part.map((token, n) => ({
          token, error: data[n].status === 'ok' ? null : data[n].details?.error ?? 'unknown error',
        })));
      }
      return results;
    },
  };
}
