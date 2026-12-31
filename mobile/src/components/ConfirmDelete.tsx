import { Trash2 } from 'lucide-react-native';
import { useColors } from '../lib/theme';
import { useSubmit } from '../lib/useSubmit';
import { Button, Dialog, DialogActions, ErrorMessage, Txt } from './ui';

export function ConfirmDelete({ title, children, onConfirm, onClose }:
  { title: string; children: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  const c = useColors();
  const { submit, busy, error } = useSubmit(onConfirm);
  return (
    <Dialog title={title} onClose={onClose}>
      <Txt color={c.muted}>{children}</Txt>
      <ErrorMessage>{error}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button variant="danger" icon={Trash2} busy={busy} onPress={submit}>Delete</Button>
      </DialogActions>
    </Dialog>
  );
}
