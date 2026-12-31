import { useState } from 'react';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import type { User } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';
import { Button, Dialog, DialogActions, ErrorMessage, Field } from './ui';

export function ChangePassword({ onClose }: { onClose: () => void }) {
  const { start } = useSession();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    // The old token stops working, so the answer has a new one.
    await start(await api.post<{ user: User; token: string }>('/auth/password', { currentPassword, newPassword }));
    onClose();
  });
  return (
    <Dialog title="Change password" onClose={onClose}>
      <Field label="Current password" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={currentPassword} onChangeText={setCurrent} />
      <Field label="New password" secureTextEntry autoCapitalize="none" autoComplete="new-password" value={newPassword} onChangeText={setNew}
        hint="At least 8 characters. Your other devices will be logged out." />
      <ErrorMessage>{error}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button busy={busy} disabled={!currentPassword || newPassword.length < 8} onPress={submit}>Change password</Button>
      </DialogActions>
    </Dialog>
  );
}
