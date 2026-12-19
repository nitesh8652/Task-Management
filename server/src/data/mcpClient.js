/**
 * Calls the tools of a read-only MCP server, with one JSON-RPC request per call.
 * The URL contains the access key, so it never goes into messages or logs. `name` is used in messages instead.
 */
export function createMcpClient({ url, name }, fetch = globalThis.fetch) {
  return {
    isConfigured: Boolean(url),

    /** The text a tool answers with. */
    async call(tool, args) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${name} answered HTTP ${res.status}`);
      // The answer is either plain JSON or a one-message event stream.
      const data = text.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('');
      const { result, error } = JSON.parse(data || text);
      const content = result?.content?.[0]?.text;
      if (error || result?.isError || !content) throw new Error(`${name} request failed: ${error?.message ?? content ?? 'no answer'}`);
      return content;
    },
  };
}
