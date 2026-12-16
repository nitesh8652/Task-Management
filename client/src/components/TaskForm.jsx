import { useState } from 'react';
import { api } from '../lib/api.js';
import { personStyle } from '../lib/colors.js';
import { toLocalInput } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { NameTag } from './NameTag.jsx';
import { Button, ErrorMessage, Field, Modal, ModalActions } from './ui.jsx';

function tomorrowEvening() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  return d;
}

/** `dueAt` is a time picked in the calendar; such a task starts out as your own. `header` goes above the fields. */
export function TaskForm({ task, dueAt, header, onClose, onSaved }) {
  const { user } = useSession();
  const people = useLoad('/users');
  const [form, setForm] = useState(() => ({
    title: task?.title ?? '',
    description: task?.description ?? '',
    dueAt: toLocalInput(task?.dueAt ?? dueAt ?? tomorrowEvening()),
    assignedTo: String(task?.assignee.id ?? (dueAt ? user.id : '')),
  }));
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const { submit, busy, error } = useSubmit(async () => {
    const body = { ...form, dueAt: new Date(form.dueAt).toISOString(), assignedTo: Number(form.assignedTo) };
    onSaved(task ? await api.put(`/tasks/${task.id}`, body) : await api.post('/tasks', body));
  });

  // Keep the current receiver selectable even if their account was deactivated.
  const options = (people.data ?? []).filter((p) => p.active);
  if (task && !options.some((p) => p.id === task.assignee.id)) options.unshift(task.assignee);
  const creator = task?.creator ?? user;
  const receiver = options.find((p) => String(p.id) === form.assignedTo);

  return (
    <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      {header}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="text-sm text-muted">Created by <NameTag user={creator} /></p>
        <Field label="Title" style={personStyle(creator)} required maxLength={160} value={form.title} onChange={set('title')} />
        <Field label="Details" as="textarea" rows={4} maxLength={5000} value={form.description} onChange={set('description')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Give to" as="select" style={personStyle(receiver)} required value={form.assignedTo} onChange={set('assignedTo')}>
            <option value="" disabled className="bg-surface text-muted">Choose a person</option>
            {options.map((p) => <option key={p.id} value={p.id} style={personStyle(p)}>{p.name}{p.id === user.id ? ' (me)' : ''}</option>)}
          </Field>
          <Field label="Due" type="datetime-local" required value={form.dueAt} onChange={set('dueAt')} />
        </div>
        <ErrorMessage onRetry={people.error ? people.reload : undefined}>{error ?? people.error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={busy}>{task ? 'Save task' : 'Give task'}</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
