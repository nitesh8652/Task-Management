import { Sparkles, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { formatDate, formatDateTime, formatDays } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { usePolling } from '../lib/usePolling.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, inputClass } from './ui.jsx';

const NO_MEETINGS = {
  ok: 'None in the next 7 days.',
  not_connected: 'Connect your Google Calendar under Connections to see them here.',
  unknown: 'Not known: this person has no account in this app.',
  error: 'Google Calendar could not be read. Try again later.',
};

/** What the check on WhatsApp found. */
function whatsappText({ state, matched, settled }) {
  if (state === 'error') return 'Could not be checked, so everything is still listed as pending.';
  if (state === 'no_model') return 'Not checked. This needs the AI model on your own network.';
  if (!matched) return 'No newer messages about these entries were found.';
  return `Messages were found for ${matched} ${matched === 1 ? 'entry' : 'entries'}. ${settled ? `${settled} settled there, listed below and no longer pending.` : 'None is settled there.'}`;
}

const MAX_MEETINGS = 10;
const MAILS = 10;
const CHECK_MS = 2000; // while the AI writes or the request waits

function Meetings({ state, items }) {
  if (!items.length) return <span className="text-muted">{NO_MEETINGS[state]}</span>;
  return (
    <ul className="space-y-1">
      {items.slice(0, MAX_MEETINGS).map(({ id, title, allDay, start, link }) => (
        <li key={id}>
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" title="Open in Google Calendar"
              className="font-semibold text-brand-ink underline underline-offset-2 hover:no-underline">{title}</a>
          ) : <span className="font-semibold">{title}</span>}
          <span className="text-muted">, {allDay ? `${formatDate(start)}, all day` : formatDateTime(start)}</span>
        </li>
      ))}
      {items.length > MAX_MEETINGS && <li className="text-muted">and {items.length - MAX_MEETINGS} more</li>}
    </ul>
  );
}

const WORD_MS = 25;
const ROW_MS = 120;
const wordsIn = (text) => text.split(/\s+/).length;
const after = (ms) => ({ className: 'ai-flow', style: { animationDelay: `${ms}ms` } });

/** Text that appears word by word. from: when it starts, in ms, or null to show it at once. */
function Flow({ text, from }) {
  if (from === null) return text;
  return text.split(/(\s+)/).map((part, i) => (i % 2 ? part : <span key={i} {...after(from + (i / 2) * WORD_MS)}>{part}</span>));
}

const LINES = ['w-11/12', 'w-full', 'w-4/5', 'w-2/3'];

/** Placeholder in the shape of the summary while the AI writes. */
function Skeleton() {
  const line = (width, i, height = 'h-3.5') => (
    <div key={i} className={`ai-line rounded-full ${height} ${width}`} style={{ animationDelay: `${i * 120}ms` }} />
  );
  return (
    <div role="status" className="space-y-6 py-1">
      <span className="sr-only">The AI is writing the summary.</span>
      {line('w-3/4', 0, 'h-5')}
      <div className="space-y-3">{LINES.map((width, i) => line(width, i + 1))}</div>
      {[5, 8].map((start) => (
        <div key={start} className="space-y-3 border-t border-line pt-5">
          {['w-2/5', 'w-1/4', 'w-5/6'].map((width, i) => line(width, start + i))}
        </div>
      ))}
    </div>
  );
}

/** Every unanswered mail with a link, and what the AI makes of it. */
function Mails({ items, from }) {
  const [limit, setLimit] = useState(MAILS);
  if (!items.length) return <p className="text-sm text-muted">No unanswered emails were found.</p>;
  return (
    <>
      <ol className="divide-y divide-line border-y border-line text-sm">
        {items.slice(0, limit).map(({ id, sender, subject, link, at, days, wants, reply }, i) => (
          <li key={id} className={`space-y-1 py-3 ${from === null ? '' : 'ai-flow'}`}
            style={from === null ? undefined : { animationDelay: `${from + Math.min(i, MAILS) * ROW_MS}ms` }}>
            <p className="font-semibold break-words">
              <a href={link} target="_blank" rel="noreferrer" title="Open in Gmail"
                className="text-brand-ink underline underline-offset-2 hover:no-underline">
                {subject}<span className="sr-only"> (opens in Gmail)</span>
              </a>
            </p>
            <p className="break-words text-muted">
              {sender.name || sender.email}{sender.company && ` from ${sender.company}`}, {formatDateTime(at)}
              {days > 0 && <span className="font-semibold text-danger"> · waiting {formatDays(days)}</span>}
            </p>
            {wants && <p className="break-words">{wants}</p>}
            {reply && <p className="break-words"><span className="font-semibold text-brand-ink">Reply: </span>{reply}</p>}
          </li>
        ))}
      </ol>
      {items.length > limit && (
        <Button variant="quiet" onClick={() => setLimit(items.length)}>Show all {items.length} emails</Button>
      )}
    </>
  );
}

/** One person's open work in words, written by AI on request. */
export function ChoresSummary({ person, onWritten }) {
  const path = `/chores/summary?${new URLSearchParams({ person })}`;
  const { data, error, reload } = useLoad(path);
  const [choice, setChoice] = useState(null);
  const [before, setBefore] = useState(); // when the summary shown at the last click was written, or null
  const models = data?.models ?? [];
  const summary = data?.summary;
  const find = (id) => models.find((m) => m.id === id);
  const model = find(choice) ?? find(summary?.model.id) ?? models[0];
  const run = useSubmit(async () => {
    setBefore(summary?.createdAt ?? null);
    await api.post(path, { model: model.id });
    await reload();
  });
  const stop = useSubmit(async () => {
    await api.delete(path);
    await reload();
  });
  const job = data?.job;
  const busy = run.busy || Boolean(job);
  const isWaiting = typeof job?.ahead === 'number';
  const isNew = before !== undefined && Boolean(summary) && summary.createdAt !== before; // written just now, so it flows in
  usePolling(reload, busy, CHECK_MS);
  // The check on WhatsApp may have taken entries off the lists below.
  const writtenAt = isNew ? summary.createdAt : null;
  useEffect(() => { if (writtenAt) onWritten(); }, [writtenAt, onWritten]);
  if (data && !model) return null; // no AI is set up
  // Each part starts when the one before it is written.
  const starts = [];
  if (summary) [summary.headline, summary.pending, summary.next].reduce((at, text) => { starts.push(at); return at + wordsIn(text) * WORD_MS; }, 0);
  const startOf = (i) => (isNew ? starts[i] : null);
  const rest = isNew && summary ? starts[2] + wordsIn(summary.next) * WORD_MS : null;
  const late = rest === null ? {} : after(rest);

  return (
    <section aria-labelledby="summary-title" className="rounded-lg border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="summary-title" className="text-lg font-semibold">What is pending</h2>
          {summary && !busy && <p className="text-sm text-muted">Written by {summary.model.name}, {formatDateTime(summary.createdAt)}</p>}
        </div>
        {model && (
          <div className="flex flex-wrap items-center gap-2">
            {models.length > 1 && (
              <select aria-label="AI model" value={model.id} disabled={busy} onChange={(e) => setChoice(e.target.value)}
                className={`${inputClass} sm:w-72`}>
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            {busy ? (
              <Button variant="danger" icon={Square} busy={stop.busy} onClick={() => stop.submit()}>Stop</Button>
            ) : (
              <Button icon={Sparkles} onClick={() => run.submit()}>{summary ? 'Write again' : 'Write summary'}</Button>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 space-y-4">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{stop.error || run.error || (!busy && data?.failure)}</ErrorMessage>
        {model && (!summary || busy || model.id !== summary.model.id) && (
          <p className="max-w-2xl text-sm text-muted">
            {model.local
              ? 'The AI server on your own network reads the list and the beginning of each email. It can take a few minutes.'
              : 'This sends this person’s name, CRM follow-ups with comments, task titles, and the sender, subject and beginning of each email to OpenAI. It can take a minute.'}
          </p>
        )}
        {isWaiting && (
          <p role="status" className="rounded-md bg-tint px-4 py-3 text-sm">
            <span className="font-semibold">In the queue. </span>
            {job.ahead > 0
              ? `The AI writes for one person at a time. ${job.ahead} ${job.ahead === 1 ? 'request is' : 'requests are'} before yours, and yours starts by itself.`
              : 'Yours is next and starts by itself.'}
          </p>
        )}
        {job?.whatsapp && (
          <p role="status" className="text-sm font-semibold text-brand-ink">
            {job.whatsapp.total === null ? 'Reading WhatsApp' : `Checking WhatsApp: ${job.whatsapp.done + 1} of ${job.whatsapp.total}`}
          </p>
        )}
        {busy && !isWaiting && <Skeleton />}
        {summary && !busy && (
          <>
            <p className="font-semibold"><Flow text={summary.headline} from={startOf(0)} /></p>
            <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[7rem_1fr]">
              <dt className={`font-semibold ${summary.isOpen ? 'text-danger' : 'text-muted'}`}>Pending</dt>
              <dd className="break-words"><Flow text={summary.pending} from={startOf(1)} /></dd>
              <dt className="font-semibold text-brand-ink">Do first</dt>
              <dd className="break-words"><Flow text={summary.next} from={startOf(2)} /></dd>
              {summary.whatsapp && (
                <>
                  <dt className="font-semibold">WhatsApp</dt>
                  <dd className="break-words"><span {...late}>{whatsappText(summary.whatsapp)}</span></dd>
                </>
              )}
              <dt className="font-semibold">Meetings</dt>
              <dd className="break-words"><div {...late}><Meetings {...summary.meetings} /></div></dd>
            </dl>
            <h3 className="font-semibold">Unanswered emails <span className="font-medium text-muted tabular-nums">{summary.emails.length}</span></h3>
            <Mails items={summary.emails} from={rest} />
            <p className="text-sm text-muted">AI can be wrong. Open the email before you answer.</p>
          </>
        )}
      </div>
    </section>
  );
}
