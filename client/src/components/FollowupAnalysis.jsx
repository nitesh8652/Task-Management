import { Sparkles } from 'lucide-react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage } from './ui.jsx';

/** Runs only on request: every analysis costs money and sends data to OpenAI. */
export function FollowupAnalysis() {
  const { data, error, reload } = useLoad('/followups/analysis');
  const run = useSubmit(async () => {
    await api.post('/followups/analysis');
    await reload();
  });
  const analysis = data?.analysis;
  return (
    <section aria-labelledby="ai-title" className="rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ai-title" className="text-lg font-semibold">What to do first</h2>
          {analysis && (
            <p className="text-sm text-muted">
              AI analysis of {analysis.usedGmail ? 'the CRM and your Gmail' : 'the CRM'}, {formatDateTime(analysis.createdAt)}
            </p>
          )}
        </div>
        {data?.configured && (
          <Button icon={Sparkles} busy={run.busy} onClick={() => run.submit()}>
            {run.busy ? 'Analysing' : analysis ? 'Analyse again' : 'Analyse with AI'}
          </Button>
        )}
      </div>
      <div className="mt-3 space-y-4">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{run.error}</ErrorMessage>
        {data && !data.configured && <p className="text-sm text-muted">Add <code>AI_KEY</code> to <code>.env</code> and restart the server.</p>}
        {data?.configured && !analysis && (
          <p className="max-w-2xl text-sm text-muted">
            Picks the most urgent follow-ups. This sends CRM follow-ups with their comments and, if Gmail is connected,
            the names, subjects and previews of waiting mail to OpenAI. It can take a minute.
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
                      {action.detail && <span className="font-normal text-muted"> {action.source === 'crm' ? 'with ' : 'mail: '}{action.detail}</span>}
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
