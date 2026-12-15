import { Trash2 } from 'lucide-react';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, Modal, ModalActions } from './ui.jsx';

export function ConfirmDelete({ title, children, onConfirm, onClose }) {
  const { submit, busy, error } = useSubmit(onConfirm);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm break-words text-muted">{children}</p>
        <ErrorMessage>{error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button variant="danger" icon={Trash2} busy={busy} onClick={() => submit()}>Delete</Button>
        </ModalActions>
      </div>
    </Modal>
  );
}
