import { useState } from 'react';
import { api } from '../lib/api.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, Field, Modal, ModalActions } from './ui.jsx';

export function ChangePassword({ onClose }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const { submit, busy, error } = useSubmit(async () => {
    await api.post('/auth/password', form);
    onClose();
  });
  return (
    <Modal title="Change password" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Current password" type="password" autoComplete="current-password" required
          value={form.currentPassword} onChange={set('currentPassword')} />
        <Field label="New password" type="password" autoComplete="new-password" required minLength={8}
          hint="At least 8 characters. Your other devices will be logged out."
          value={form.newPassword} onChange={set('newPassword')} />
        <ErrorMessage>{error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={busy}>Change password</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
