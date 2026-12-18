import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, inputClass } from './ui.jsx';

/** Runs only on request: OpenAI costs money and gets the data; a local model is slow. */
export function FollowupAnalysis() {
  const { data, error, reload } = useLoad('/followups/analysis');
  const [choice, setChoice] = useState(null);
  const run = useSubmit(async () => {
    await api.post('/followups/analysis', { model: model.id });
    await reload();
  });
  const analysis = data?.analysis;
  const models = data?.models ?? [];
  const find = (id) => models.find((m) => m.id === id);
  const model = find(choice) ?? find(analysis?.model.id) ?? models[0];
  return (
    <section aria-labelledby="ai-title" className="rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ai-title" className="text-lg font-semibold">What to do first</h2>
          {analysis && (
            <p className="text-sm text-muted">
              AI analysis of {analysis.usedGmail ? 'the CRM and your Gmail' : 'the CRM'}, {formatDateTime(analysis.createdAt)}, by {analysis.model.name}. It looked at the {analysis.included} nearest entries.
            </p>
          )}
        </div>
        {data?.configured && (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="AI model" value={model.id} disabled={run.busy} onChange={(e) => setChoice(e.target.value)}
              className={`${inputClass} sm:w-72`}>
              {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <Button icon={Sparkles} busy={run.busy} onClick={() => run.submit()}>
              {run.busy ? 'Analysing' : analysis ? 'Analyse again' : 'Analyse with AI'}
            </Button>
          </div>
        )}
      </div>
      <div className="mt-3 space-y-4">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{run.error}</ErrorMessage>
        {data && !data.configured && <p className="text-sm text-muted">Add <code>AI_KEY</code> or <code>AI_LOCAL_URL</code> and <code>AI_LOCAL_MODEL</code> to <code>.env</code> and restart the server.</p>}
        {data?.configured && (!analysis || run.busy || model.id !== analysis.model.id) && (
          <p className="max-w-2xl text-sm text-muted">
            Picks the most urgent follow-ups. This sends CRM follow-ups with their comments and, if Gmail is connected,
            the names, subjects and previews of waiting mail to {model.local
              ? 'the AI server on your own network. It sees fewer entries than OpenAI and can take up to 5 minutes.'
              : 'OpenAI. It can take a minute.'}
          </p>
        )}
        {analysis && (
          <>
            <p className="font-semibold">{analysis.headline}</p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {analysis.insights.map((insight) => <li key={insight}>{insight}</li>)}
            </ul>
            <ol className="divide-y divide-line border-t border-line">
              {analysis.actions.map((action, i) => (
                <li key={`${action.id}-${i}`} className="flex gap-3 py-3 last:pb-0">
                  <span className="w-5 shrink-0 text-right font-semibold text-brand-ink tabular-nums">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="font-semibold break-words">
                      {action.title}
                      {action.detail && (
                        <span className="font-normal text-muted">
                          {action.source === 'crm' ? ' with ' : ' mail: '}
                          {action.link ? (
                            <a href={action.link} target="_blank" rel="noreferrer" title="Open in Gmail"
                              className="text-brand-ink underline underline-offset-2 hover:no-underline">
                              {action.detail}<span className="sr-only"> (opens in Gmail)</span>
                            </a>
                          ) : action.detail}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-sm">{action.nextStep}</p>
                    <p className="mt-0.5 text-sm text-muted">{action.reason}{action.owner && ` (${action.owner})`}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="text-sm text-muted">AI can be wrong. Check the CRM or the mail before you act.</p>
          </>
        )}
      </div>
    </section>
  );
}
