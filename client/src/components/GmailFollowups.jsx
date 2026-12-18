import { CircleCheck, MailCheck, RefreshCw, Unplug } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formatDateTime, formatDays, plainText } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { usePolling } from '../lib/usePolling.js';
import { useSubmit } from '../lib/useSubmit.js';
import { FilterTabs } from './FilterTabs.jsx';
import { Button, Empty, ErrorMessage, Loading } from './ui.jsx';

const peopleIn = (items) => new Set(items.map((i) => i.person.email)).size;
const PAGE = 25;

function Mail({ item }) {
  const { name, email, company } = item.person;
  return (
    <li className="flex flex-col gap-2 p-4 sm:flex-row sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className="font-semibold break-words">
          {name || email}
          {company && <span className="font-normal text-muted"> from {company}</span>}
        </p>
        <p className="mt-1 text-sm font-medium break-words">
          <a href={item.link} target="_blank" rel="noreferrer" title="Open in Gmail"
            className="text-brand-ink underline underline-offset-2 hover:no-underline">
            {item.subject}<span className="sr-only"> (opens in Gmail)</span>
          </a>
        </p>
        {item.snippet && <p className="mt-0.5 line-clamp-2 text-sm break-words text-muted">{plainText(item.snippet)}</p>}
      </div>
      <p className="shrink-0 text-sm sm:text-right">
        <span className="font-semibold tabular-nums text-danger">Waiting {formatDays(item.days)}</span>
        <span className="ml-2 text-muted sm:ml-0 sm:block">{item.unread ? 'Not read yet' : formatDateTime(item.at)}</span>
      </p>
    </li>
  );
}

/** Shows who is waiting in the person's own Gmail. Mail opens in Gmail; nothing can be sent or changed here. */
export function GmailFollowups({ signInError }) {
  const { user } = useSession();
  const { data, error, reload } = useLoad('/followups/gmail');
  usePolling(reload, Boolean(data?.scanning));
  const [type, setType] = useState('reply');
  const [limit, setLimit] = useState(PAGE);
  const rescan = useSubmit(async () => {
    await api.get('/followups/gmail?fresh=1');
    await reload();
  });
  const disconnect = useSubmit(async () => {
    await api.post('/google/gmail/disconnect');
    await reload();
  });

  const items = data?.items ?? [];
  const replies = items.filter((i) => i.type === 'reply');
  const followUps = items.filter((i) => i.type === 'follow_up');
  const shown = [...(type === 'reply' ? replies : followUps)].sort((a, b) => a.days - b.days);
  const unchecked = data?.total - data?.checked;

  return (
    <section aria-labelledby="gmail-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="gmail-title" className="text-lg font-semibold">Gmail</h2>
          {data?.connected && (
            <p className="text-sm break-words text-muted">
              {data.email}{data.scannedAt && `, checked ${formatDateTime(data.scannedAt)}`}
            </p>
          )}
        </div>
        {data?.connected && (
          <div className="flex gap-2">
            <Button variant="quiet" icon={RefreshCw} busy={rescan.busy} onClick={() => rescan.submit()}>Check again</Button>
            <Button variant="quiet" icon={Unplug} busy={disconnect.busy} onClick={() => disconnect.submit()}>Disconnect</Button>
          </div>
        )}
      </div>
      <div className="space-y-4">
        <ErrorMessage>{!data?.connected && signInError}</ErrorMessage>
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{data?.error || rescan.error || disconnect.error}</ErrorMessage>
        {!data && !error && <Loading />}
        {data && !data.connected && (
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="max-w-2xl text-sm text-muted">
              Connect your Gmail to see who is waiting for your answer and who has not answered you. The app only reads the
              last 14 days. It cannot send, change or delete mail, and only you see the result here.
              {user.role === 'admin' && ' Connect the team’s shared mailbox: on the Chores page, each person sees the mail in it that is theirs.'}
            </p>
            {data.configured ? (
              <a href="/api/google/gmail/connect"
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover">
                <MailCheck className="size-4" aria-hidden />Connect Gmail
              </a>
            ) : <p className="mt-4 text-sm">Google is not set up on the server yet. SETUP.md explains how.</p>}
          </div>
        )}
        {data?.connected && !data.error && (
          <>
            <FilterTabs label="What is missing" value={type} onChange={(value) => { setType(value); setLimit(PAGE); }}
              options={[
                { value: 'reply', label: 'Missed messages', count: replies.length },
                { value: 'follow_up', label: 'Missed follow-ups', count: followUps.length },
              ]} />
            <p className="text-sm text-muted">
              {type === 'reply'
                ? `${peopleIn(replies)} people wrote to you more than a day ago and have no answer.`
                : `${peopleIn(followUps)} people have not answered your mail for 3 days or more.`}
              {unchecked > 0 && ` ${data.checked} of ${data.total} conversations are checked so far. The rest follows by itself.`}
              {data.more && ` Only the newest ${data.total} conversations are included.`}
            </p>
            {shown.length === 0 && <Empty icon={CircleCheck} title="Nothing missed">No one is waiting in the conversations checked.</Empty>}
            {shown.length > 0 && (
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                {shown.slice(0, limit).map((item) => <Mail key={item.id} item={item} />)}
              </ul>
            )}
            {shown.length > limit && (
              <div className="flex items-center gap-3 text-sm text-muted">
                <Button variant="quiet" onClick={() => setLimit(limit + PAGE)}>Show more</Button>
                <span className="tabular-nums">{limit} of {shown.length}</span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
