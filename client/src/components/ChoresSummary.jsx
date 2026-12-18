import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, inputClass } from './ui.jsx';

/** One person's numbers in words, written by AI on request. */
export function ChoresSummary({ days, person }) {
  const path = `/chores/summary?${new URLSearchParams({ days, person })}`;
  const { data, error, reload } = useLoad(path);
  const [choice, setChoice] = useState(null);
  const models = data?.models ?? [];
  const summary = data?.summary;
  const find = (id) => models.find((m) => m.id === id);
  const model = find(choice) ?? find(summary?.model.id) ?? models[0];
  const run = useSubmit(async () => {
    await api.post(path, { model: model.id });
    await reload();
  });
  if (data && !model) return null; // no AI is set up

  return (
    <section aria-labelledby="summary-title" className="rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="summary-title" className="text-lg font-semibold">What is pending and what is not</h2>
          {summary && <p className="text-sm text-muted">Written by {summary.model.name}, {formatDateTime(summary.createdAt)}</p>}
        </div>
        {model && (
          <div className="flex flex-wrap items-center gap-2">
            {models.length > 1 && (
              <select aria-label="AI model" value={model.id} disabled={run.busy} onChange={(e) => setChoice(e.target.value)}
                className={`${inputClass} sm:w-72`}>
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <Button icon={Sparkles} busy={run.busy} onClick={() => run.submit()}>
              {run.busy ? 'Writing' : summary ? 'Write again' : 'Write summary'}
            </Button>
          </div>
        )}
      </div>
      <div className="mt-3 space-y-4">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{run.error}</ErrorMessage>
        {model && (!summary || run.busy || model.id !== summary.model.id) && (
          <p className="max-w-2xl text-sm text-muted">
            {model.local
              ? 'The AI server on your own network puts these numbers into words. It can take a few minutes.'
              : 'This sends the numbers, company names, mail subjects and names of WhatsApp chats to OpenAI. It can take a minute.'}
          </p>
        )}
        {summary && (
          <>
            <p className="font-semibold">{summary.headline}</p>
            <ul className="divide-y divide-line border-t border-line">
              {summary.people.map((p) => (
                <li key={p.key} className="py-4 last:pb-0">
                  <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[7rem_1fr]">
                    <dt className={`font-semibold ${p.isOpen ? 'text-danger' : 'text-muted'}`}>Pending</dt>
                    <dd className="break-words">{p.pending}</dd>
                    <dt className="font-semibold text-done">Not pending</dt>
                    <dd className="break-words">{p.done}</dd>
                    <dt className="font-semibold text-brand-ink">Do first</dt>
                    <dd className="break-words">{p.next}</dd>
                  </dl>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">AI can be wrong. The numbers above are the correct ones.</p>
          </>
        )}
      </div>
    </section>
  );
}
