import { Inbox } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Avatar } from '../components/Avatar.jsx';
import { NameTag } from '../components/NameTag.jsx';
import { Empty, ErrorMessage, Loading, PageHeader } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';

/** Notes that people sent about tasks I gave them. */
export default function InboxPage({ onRead }) {
  const { user } = useSession();
  const { data, error, reload } = useLoad('/inbox');
  const markedUpTo = useRef(0);

  // Opening the page counts as reading; new notes stay highlighted until the next visit.
  useEffect(() => {
    const newest = data?.[0]?.id ?? 0;
    if (newest <= markedUpTo.current || !data.some((n) => !n.readAt)) return;
    markedUpTo.current = newest;
    api.post('/inbox/read', { upToId: newest }).then(onRead, () => {});
  }, [data, onRead]);

  return (
    <>
      <PageHeader title="Inbox" />
      <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <Empty icon={Inbox} title="No notes yet">When someone sends a note about a task you gave them, it lands here.</Empty>
      )}
      {data?.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {data.map((note) => (
            <li key={note.id} className={`flex gap-3 p-4 sm:p-5 ${note.readAt ? '' : 'bg-tint'}`}>
              <Avatar user={note.sender} className="size-9" />
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words text-muted">
                  <NameTag user={note.sender} /> about{' '}
                  <NameTag user={user}>{note.task.title}</NameTag>
                </p>
                <p className="mt-1.5 break-words whitespace-pre-line">{note.body}</p>
                <p className="mt-2 text-sm text-muted">{formatDateTime(note.createdAt)}</p>
              </div>
              {!note.readAt && <span className="h-fit rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">New</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
