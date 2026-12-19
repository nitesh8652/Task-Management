import { Pencil, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../components/Avatar.jsx';
import { ConfirmDelete } from '../components/ConfirmDelete.jsx';
import { NameTag } from '../components/NameTag.jsx';
import { Button, ErrorMessage, Field, IconButton, Loading, Modal, ModalActions, PageHeader } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { colorOf } from '../lib/colors.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';

function PersonForm({ person, isMe, onClose, onSaved }) {
  const { start } = useSession();
  const [form, setForm] = useState({
    name: person?.name ?? '', email: person?.email ?? '', role: person?.role ?? 'employee',
    active: person?.active ?? true, password: '',
  });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const { submit, busy, error } = useSubmit(async () => {
    const { password, active, ...rest } = form;
    if (person) {
      const saved = await api.patch(`/users/${person.id}`, { ...rest, active, ...(password && { password }) });
      if (isMe) start(saved); // refresh the name in the sidebar
    } else {
      await api.post('/users', { ...rest, password });
    }
    onSaved();
  });
  return (
    <Modal title={person ? `Edit ${person.name}` : 'Add a person'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Name" required maxLength={80} autoComplete="off" value={form.name} onChange={set('name')} />
        <Field label="Email (optional)" type="email" autoComplete="off" value={form.email} onChange={set('email')}
          hint={form.email
            ? 'Used to log in. Calendar invitations also go here, so use their Gmail address.'
            : `Without an email they log in with their name${form.name.trim() ? `: ${form.name.trim()}` : ''}. They get no calendar invitations.`} />
        {!isMe && (
          <>
            <Field label={person ? 'New password' : 'Password'} type="password" autoComplete="new-password" minLength={8}
              required={!person} value={form.password} onChange={set('password')}
              hint={person ? 'Leave empty to keep the current one.' : 'At least 8 characters. They can change it after logging in.'} />
            <Field label="Role" as="select" value={form.role} onChange={set('role')}>
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
            </Field>
          </>
        )}
        {person && !isMe && (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-brand" checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            Can log in and receive tasks
          </label>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={busy}>{person ? 'Save changes' : 'Add person'}</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}

export default function TeamPage() {
  const { user } = useSession();
  const { data, error, reload } = useLoad('/users');
  const [dialog, setDialog] = useState(null); // { person }
  const [deleting, setDeleting] = useState(null); // a person
  return (
    <>
      <PageHeader title="Team">
        <Button icon={UserPlus} onClick={() => setDialog({})}>Add person</Button>
      </PageHeader>
      <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
      {!data && !error && <Loading />}
      {data && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {data.map((person) => (
            <li key={person.id} className="flex items-center gap-3 p-4">
              <Avatar user={person} className={`size-10 ${person.active ? '' : 'opacity-40 grayscale'}`} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold"><NameTag user={person} />{person.id === user.id && ' (me)'}</p>
                <p className="mt-1 truncate text-sm text-muted">{person.email ?? 'No email, logs in with their name'}</p>
                <p className="truncate text-xs text-muted">{colorOf(person).label}</p>
              </div>
              <span className={`text-sm ${person.active ? 'text-muted' : 'text-danger'}`}>
                {!person.active ? 'Deactivated' : person.role === 'admin' ? 'Admin' : 'Employee'}
              </span>
              <IconButton icon={Pencil} label={`Edit ${person.name}`} onClick={() => setDialog({ person })} />
              {person.id === user.id
                ? <span className="size-9 shrink-0" />
                : <IconButton icon={Trash2} label={`Delete ${person.name}`} onClick={() => setDeleting(person)} />}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDelete title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api.delete(`/users/${deleting.id}`); setDeleting(null); reload(); }}>
          They can no longer log in and disappear from the team, and their Google accounts are disconnected. Their tasks stay
          under their name, so give open ones to someone else. This cannot be undone. To pause someone, edit them and turn
          off &quot;Can log in and receive tasks&quot; instead.
        </ConfirmDelete>
      )}
      {dialog && (
        <PersonForm person={dialog.person} isMe={dialog.person?.id === user.id}
          onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      )}
    </>
  );
}
