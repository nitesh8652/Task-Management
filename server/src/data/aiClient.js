const ENDPOINT = 'https://api.openai.com/v1/responses';

const ANSWER_TOKENS = 1000; // room a local model keeps for its answer, unless the caller needs more
const BYTES_PER_TOKEN = 3; // cautious: English text has about 4

/** The models that are set up, the default first. Each answers with JSON that follows a schema. */
export function createAiModels({ key, model, local, defaultModel }, fetch = globalThis.fetch) {
  return [
    key && createOpenAiModel({ key, model }, fetch),
    local?.url && local.model && createLocalModel(local, fetch),
  ].filter(Boolean).sort((a, b) => (b.id === defaultModel) - (a.id === defaultModel));
}

function createOpenAiModel({ key, model }, fetch) {
  return {
    id: 'openai',
    name: `OpenAI ${model}`,
    local: false,
    maxBytes: () => Infinity,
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

/** A model behind an OpenAI-compatible address, such as Ollama on our own network. */
function createLocalModel({ url, key, model, contextTokens }, fetch) {
  return {
    id: 'local',
    name: `${model.split('/').pop().split(':')[0]} (local)`,
    local: true,
    // Ollama silently cuts off what does not fit, instructions first. Callers must stay below this.
    maxBytes: (answerTokens = ANSWER_TOKENS) => (contextTokens - answerTokens) * BYTES_PER_TOKEN,
    async ask({ instructions, input, schema, answerTokens = ANSWER_TOKENS }) {
      const res = await fetch(`${url.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: instructions }, { role: 'user', content: JSON.stringify(input) }],
          response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
          reasoning_effort: 'none', // thinking would use up the small context
          max_tokens: answerTokens,
        }),
        signal: AbortSignal.timeout(280_000), // slow without a graphics card; fetch itself gives up after 300 s
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Local AI HTTP ${res.status}`);
      const [choice] = body.choices ?? [];
      if (choice?.finish_reason !== 'stop' || !choice.message?.content) {
        throw new Error(`The local AI gave no complete answer (${choice?.finish_reason})`);
      }
      return JSON.parse(choice.message.content);
    },
  };
}
