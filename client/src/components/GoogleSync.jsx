import { CalendarCheck, CalendarPlus, Unplug } from 'lucide-react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, Loading, Modal } from './ui.jsx';

/** Connects the user's own Google Calendar. `signInError` comes back from Google's sign-in. */
export function GoogleSync({ signInError, onClose }) {
  const { user } = useSession();
  const { data, error, reload } = useLoad('/google/status');
  const disconnect = useSubmit(async () => {
    await api.post('/google/disconnect');
    await reload();
  });

  return (
    <Modal title="Google Calendar" onClose={onClose}>
      <div className="space-y-4">
        <ErrorMessage>{signInError}</ErrorMessage>
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        {!data && !error && <Loading />}
        {data && (
          <section>
            <p className="text-sm text-muted">
              Connect your own Google account to see your Google events here and your tasks in Google Calendar.
              Only people who connect the same Google account see its events. If you change the title or time of a task you gave in Google
              Calendar, it changes here too. Tasks you give become events that invite the person doing them, and Google emails them when something changes. Tasks you receive
              arrive as an invitation, or are added directly if the person who gave them has not connected Google.
            </p>
            {!data.configured && user.role !== 'admin' && (
              <p className="mt-5 rounded-md bg-tint px-4 py-3 text-sm">
                Google Calendar is not set up on the server yet. Ask your admin to turn it on.
              </p>
            )}
            {!data.configured && user.role === 'admin' && (
              <p className="mt-5 rounded-md bg-tint px-4 py-3 text-sm">
                The server has no Google credentials yet. Add <code>GOOGLE_CLIENT_ID</code> and{' '}
                <code>GOOGLE_CLIENT_SECRET</code> to <code>.env</code> and restart. SETUP.md explains where to get them.
              </p>
            )}
            {data.configured && !data.connected && (
              <a href="/api/google/connect"
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover">
                <CalendarPlus className="size-4" aria-hidden />Connect Google Calendar
              </a>
            )}
            {data.connected && (
              <div className="mt-5 space-y-4 border-t border-line pt-5">
                <div className="flex flex-wrap items-center gap-3">
                  <CalendarCheck className="size-5 text-done" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words">{data.email}</p>
                    <p className="text-sm text-muted">
                      Connected {formatDateTime(data.connectedAt)}.{' '}
                      {data.pending ? `${data.pending} waiting to sync.` : 'Everything is synced.'}
                    </p>
                  </div>
                  <Button variant="quiet" icon={Unplug} busy={disconnect.busy} onClick={() => disconnect.submit()}>Disconnect</Button>
                </div>
                <p className="text-sm text-muted">If you disconnect, events already in your calendar stay there.</p>
                {data.lastError && (
                  <ErrorMessage onRetry={reload}>
                    Some changes have not reached Google and will be retried. {data.lastError}
                  </ErrorMessage>
                )}
                <ErrorMessage>{disconnect.error}</ErrorMessage>
              </div>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
