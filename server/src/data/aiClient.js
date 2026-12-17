const ENDPOINT = 'https://api.openai.com/v1/responses';

/** Asks an OpenAI model for an answer that follows a JSON schema. */
export function createAiClient({ key, model }, fetch = globalThis.fetch) {
  return {
    isConfigured: Boolean(key),
    async ask({ instructions, input, schema }) {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          instructions,
          input: JSON.stringify(input),
          text: { format: { type: 'json_schema', name: 'answer', strict: true, schema } },
          store: false, // OpenAI does not keep the request for later retrieval
        }),
        signal: AbortSignal.timeout(120_000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${body.error?.code ?? body.error?.type ?? 'unknown error'}`);
      const text = (body.output ?? []).flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
      if (body.status !== 'completed' || !text) throw new Error(`OpenAI gave no answer (${body.status})`);
      return JSON.parse(text);
    },
  };
}
