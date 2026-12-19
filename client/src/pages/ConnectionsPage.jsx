import { CalendarDays, CircleCheck, Mail, Plug, Unplug } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button, ErrorMessage, Loading, PageHeader } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';

const linkClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold whitespace-nowrap transition-colors';
const LINKS = {
  primary: `${linkClass} bg-brand text-white hover:bg-brand-hover`,
  quiet: `${linkClass} border border-line bg-surface hover:bg-tint`,
};

/** Leaves the app for Google's sign-in, so it is a normal link. target: 'both', 'calendar' or 'gmail'. */
const ConnectLink = ({ target, variant = 'quiet', children }) => (
  <a href={`/api/google/connect/${target}`} className={LINKS[variant]}><Plug className="size-4" aria-hidden />{children}</a>
);

function Connection({ target, name, icon: Icon, state, reload, children }) {
  const disconnect = useSubmit(async () => {
    await api.post(`/google/disconnect/${target}`);
    await reload();
  });
  const { connected, expired } = state;
  return (
    <li className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Icon className="size-5 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{name}</h2>
          <p className={`text-sm break-words ${expired ? 'text-danger' : 'text-muted'}`}>
            {!connected && 'Not connected'}
            {connected && (expired ? `${state.email}: the sign-in has expired` : `${state.email}, connected ${formatDateTime(state.connectedAt)}`)}
          </p>
        </div>
        {connected && !expired && <CircleCheck className="size-5 text-done" aria-label="Connected" />}
        <ConnectLink target={target}>{!connected ? `Only ${name}` : expired ? 'Sign in again' : 'Change account'}</ConnectLink>
        {connected && <Button variant="quiet" icon={Unplug} busy={disconnect.busy} onClick={() => disconnect.submit()}>Disconnect</Button>}
      </div>
      <div className="mt-3 max-w-2xl space-y-2 text-sm text-muted">{children}</div>
      <ErrorMessage>{disconnect.error}</ErrorMessage>
    </li>
  );
}

/** The one place where a person connects Google. Calendar, Chores and Follow-ups use what is connected here. */
export default function ConnectionsPage() {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const [params] = useSearchParams();
  const { data, error, reload } = useLoad('/google/connections');
  const works = (state) => state.connected && !state.expired;
  const done = data && works(data.calendar) && works(data.gmail);
  return (
    <>
      <PageHeader title="Connections" />
      <div className="space-y-5">
        <ErrorMessage>{params.get('error')}</ErrorMessage>
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        {!data && !error && <Loading />}
        {data && !data.configured && (
          <p className="rounded-md bg-tint px-4 py-3 text-sm">
            {isAdmin ? (
              <>The server has no Google credentials yet. Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>.env</code> and restart. SETUP.md explains how.</>
            ) : 'Google is not set up on the server yet. Ask your admin to turn it on.'}
          </p>
        )}
        {data?.configured && (
          <>
            {!done && (
              <div className="rounded-lg border border-line bg-surface p-5">
                <p className="mb-4 max-w-2xl text-sm text-muted">
                  Sign in to Google once for your calendar and your mail. On Google’s page, tick every box it shows.
                </p>
                <ConnectLink target="both" variant="primary">Connect Calendar and Gmail</ConnectLink>
              </div>
            )}
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              <Connection target="calendar" name="Google Calendar" icon={CalendarDays} state={data.calendar} reload={reload}>
                <p>
                  Shows your Google events here and your tasks in Google Calendar. Only people who connect the same account see
                  its events. Tasks you give invite the person doing them, and Google emails them about changes. If you
                  disconnect, events already in your calendar stay there.
                </p>
                {data.calendar.pending > 0 && <p>{data.calendar.pending} changes are waiting to sync.</p>}
                {data.calendar.lastError && !data.calendar.expired && (
                  <ErrorMessage onRetry={reload}>Some changes have not reached Google and will be retried. {data.calendar.lastError}</ErrorMessage>
                )}
              </Connection>
              <Connection target="gmail" name="Gmail" icon={Mail} state={data.gmail} reload={reload}>
                <p>Used by Follow-ups and Chores to find unanswered mail. The app only reads; it cannot send, change or delete mail.</p>
                {isAdmin && <p>Connect the team’s shared mailbox: on the Chores page, each person sees the mail in it that is theirs.</p>}
                {data.gmail.teamMailbox && !data.gmail.connected && (
                  <p>Chores already uses the team’s mailbox that an admin connected. You only need to connect Gmail to see your own mail under Follow-ups.</p>
                )}
              </Connection>
            </ul>
          </>
        )}
      </div>
    </>
  );
}
