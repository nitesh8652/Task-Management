import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { Avatar } from './Avatar.jsx';
import { NameTag } from './NameTag.jsx';
import { ErrorMessage, Loading, Modal } from './ui.jsx';

export function TaskNotes({ task, onClose }) {
  const { data, error, reload } = useLoad(`/tasks/${task.id}/notes`);
  return (
    <Modal title={`Notes on “${task.title}”`} onClose={onClose}>
      <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="pb-4 text-sm text-muted">No notes have been sent about this task.</p>}
      <ul className="space-y-5">
        {data?.map((note) => (
          <li key={note.id} className="flex gap-3">
            <Avatar user={note.sender} className="size-8" />
            <div className="min-w-0">
              <p className="text-sm text-muted">
                <NameTag user={note.sender} />, {formatDateTime(note.createdAt)}
              </p>
              <p className="mt-1 text-sm break-words whitespace-pre-line">{note.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
