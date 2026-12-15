import { Send } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, Field, Modal, ModalActions } from './ui.jsx';

export function SendNote({ task, onClose, onSent }) {
  const [body, setBody] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    await api.post(`/tasks/${task.id}/notes`, { body });
    onSent();
  });
  return (
    <Modal title={`Send a note to ${task.creator.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label={`About “${task.title}”`} as="textarea" rows={5} required maxLength={2000}
          value={body} onChange={(e) => setBody(e.target.value)} />
        <ErrorMessage>{error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" icon={Send} busy={busy}>Send note</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
