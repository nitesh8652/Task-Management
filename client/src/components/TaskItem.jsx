import { CalendarClock, CircleCheckBig, LoaderCircle, MessageSquareText, Pencil, Send, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Avatar } from './Avatar.jsx';
import { ErrorMessage, IconButton } from './ui.jsx';

const STATUS = {
  pending: { label: 'Pending', style: 'border-line bg-canvas text-muted' },
  on_progress: { label: 'On progress', style: 'border-transparent bg-tint text-brand-ink' },
  completed: { label: 'Completed', style: 'border-transparent bg-done-tint text-done' },
};

function StatusBadge({ status }) {
  const { label, style } = STATUS[status];
  return <span className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold ${style}`}>{label}</span>;
}

function Person({ label, user, children }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar user={user} />
      <span className="min-w-0 break-words">
        {label} <strong className="font-semibold text-ink">{user.name}</strong>{children}
      </span>
    </span>
  );
}

const CARD = 'rounded-lg border border-line bg-surface p-4 sm:px-5';

export function TaskItem({ task, showAssignee, className = CARD, onChanged, onEdit, onDelete, onSendNote, onReadNotes }) {
  const { submit, busy, error } = useSubmit(async (status) => {
    await api.patch(`/tasks/${task.id}/status`, { status });
    await onChanged();
  });
  const { permissions: can } = task;
  const done = task.status === 'completed';
  const overdue = !done && new Date(task.dueAt) < new Date();
  const action = 'inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-semibold transition-colors disabled:cursor-default';
  const idle = 'border-line hover:border-brand hover:text-brand-ink';

  return (
    <li className={className}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className={`min-w-0 font-semibold break-words ${done ? 'text-muted' : ''}`}>{task.title}</h2>
            <StatusBadge status={task.status} />
          </div>
          {task.description && (
            <p className="mt-1 max-w-3xl text-sm break-words whitespace-pre-line text-muted">{task.description}</p>
          )}
        </div>
        {can.readNotes && (
          <div className="-mt-1.5 -mr-2 flex shrink-0">
            <IconButton icon={MessageSquareText} label="Notes on this task" onClick={() => onReadNotes(task)} />
            {can.manage && <IconButton icon={Pencil} label="Edit task" onClick={() => onEdit(task)} />}
            {can.manage && <IconButton icon={Trash2} label="Delete task" onClick={() => onDelete(task)} />}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-t border-line pt-3 text-sm text-muted">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Person label="Given by" user={task.creator}> on {formatDateTime(task.assignedAt)}</Person>
          {showAssignee && <Person label="For" user={task.assignee} />}
          <span className={`inline-flex items-center gap-1.5 ${overdue ? 'rounded-md bg-danger-tint px-2 py-0.5 font-semibold text-danger' : ''}`}>
            <CalendarClock className="size-4 shrink-0" aria-hidden />
            {done
              ? `Finished ${formatDateTime(task.completedAt)}`
              : `${overdue ? 'Overdue since' : 'Due'} ${formatDateTime(task.dueAt)}`}
          </span>
        </div>
        {can.respond && (
          <div className="flex flex-wrap gap-2 text-ink">
            <button type="button" aria-pressed={task.status === 'on_progress'}
              disabled={busy || task.status === 'on_progress'} onClick={() => submit('on_progress')}
              className={`${action} ${task.status === 'on_progress' ? 'border-brand bg-tint text-brand-ink' : idle}`}>
              <LoaderCircle className="size-4" aria-hidden />On progress
            </button>
            <button type="button" aria-pressed={done} disabled={busy || done} onClick={() => submit('completed')}
              className={`${action} ${done ? 'border-done bg-done-tint text-done' : idle}`}>
              <CircleCheckBig className="size-4" aria-hidden />Completed
            </button>
            {can.sendNote && (
              <button type="button" onClick={() => onSendNote(task)} className={`${action} ${idle}`}>
                <Send className="size-4" aria-hidden />Send note
              </button>
            )}
          </div>
        )}
      </div>
      {error && <div className="mt-3"><ErrorMessage>{error}</ErrorMessage></div>}
    </li>
  );
}
