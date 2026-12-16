import { useEffect } from 'react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { ConfirmDelete } from './ConfirmDelete.jsx';
import { SendNote } from './SendNote.jsx';
import { TaskForm } from './TaskForm.jsx';
import { TaskItem } from './TaskItem.jsx';
import { TaskNotes } from './TaskNotes.jsx';
import { Modal } from './ui.jsx';

/**
 * The pop-ups for working on a task, shared by the task list and the calendar.
 * dialog: null or { type: 'view' | 'form' | 'send' | 'notes' | 'delete', task, dueAt }
 * formHeader: shown above the fields of a new task.
 */
export function TaskDialogs({ dialog, formHeader, onOpen, onClose, onDone, onChanged }) {
  if (!dialog) return null;
  const { type, task, dueAt } = dialog;
  const open = (next) => (t) => onOpen({ type: next, task: t });

  if (type === 'view') {
    return (
      <Modal title={`Due ${formatDateTime(task.dueAt)}`} onClose={onClose}>
        <ul>
          <TaskItem task={task} showAssignee className="" onChanged={onChanged} onEdit={open('form')}
            onDelete={open('delete')} onSendNote={open('send')} onReadNotes={open('notes')} />
        </ul>
      </Modal>
    );
  }
  if (type === 'form') {
    return (
      <TaskForm task={task} dueAt={dueAt} header={!task && formHeader} onClose={onClose}
        onSaved={(saved) => onDone(task ? 'Task saved' : `Task given to ${saved.assignee.name}`)} />
    );
  }
  if (type === 'send') {
    return <SendNote task={task} onClose={onClose} onSent={() => onDone(`Note sent to ${task.creator.name}`)} />;
  }
  if (type === 'notes') return <TaskNotes task={task} onClose={onClose} />;
  return (
    <ConfirmDelete title="Delete this task?" onClose={onClose}
      onConfirm={async () => { await api.delete(`/tasks/${task.id}`); onDone('Task deleted'); }}>
      “{task.title}” and its notes will be removed for everyone.
    </ConfirmDelete>
  );
}

/** Short confirmation at the bottom of the screen; disappears by itself. */
export function Notice({ children, onHide }) {
  useEffect(() => {
    if (!children) return undefined;
    const timer = setTimeout(onHide, 4000);
    return () => clearTimeout(timer);
  }, [children, onHide]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-4">
      {children && <p className="rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-surface shadow-lg">{children}</p>}
    </div>
  );
}
