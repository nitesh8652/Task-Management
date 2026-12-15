import { NotebookPen, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDelete } from '../components/ConfirmDelete.jsx';
import { Button, Empty, ErrorMessage, Field, IconButton, Loading, Modal, ModalActions, PageHeader } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';

function NoteForm({ note, onClose, onSaved }) {
  const [form, setForm] = useState({ title: note?.title ?? '', body: note?.body ?? '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const { submit, busy, error } = useSubmit(async () => {
    if (note) await api.put(`/notes/${note.id}`, form);
    else await api.post('/notes', form);
    onSaved();
  });
  return (
    <Modal title={note ? 'Edit note' : 'New note'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Title" required maxLength={160} value={form.title} onChange={set('title')} />
        <Field label="Note" as="textarea" rows={8} maxLength={10000} value={form.body} onChange={set('body')} />
        <ErrorMessage>{error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={busy}>Save note</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}

export default function NotesPage() {
  const { data, error, reload } = useLoad('/notes');
  const [dialog, setDialog] = useState(null); // { type, note }
  const close = () => setDialog(null);
  const finish = () => { close(); reload(); };

  return (
    <>
      <PageHeader title="My notes">
        <Button icon={Plus} onClick={() => setDialog({ type: 'form' })}>New note</Button>
      </PageHeader>
      <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <Empty icon={NotebookPen} title="Nothing written down yet">Keep anything you want to remember. Only you can see these.</Empty>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((note) => (
          <li key={note.id} className="relative flex min-h-40 flex-col rounded-lg border border-line bg-surface p-5 transition-colors hover:border-brand/50">
            <h2 className="pr-8 font-semibold break-words">
              {/* The button covers the whole card */}
              <button type="button" className="text-left after:absolute after:inset-0 after:rounded-lg"
                onClick={() => setDialog({ type: 'form', note })}>{note.title}</button>
            </h2>
            <p className="mt-2 line-clamp-6 text-sm break-words whitespace-pre-line text-muted">{note.body}</p>
            <p className="mt-auto pt-4 text-xs text-muted">{formatDateTime(note.updatedAt)}</p>
            <div className="absolute top-3 right-3">
              <IconButton icon={Trash2} label={`Delete note ${note.title}`} onClick={() => setDialog({ type: 'delete', note })} />
            </div>
          </li>
        ))}
      </ul>
      {dialog?.type === 'form' && <NoteForm note={dialog.note} onClose={close} onSaved={finish} />}
      {dialog?.type === 'delete' && (
        <ConfirmDelete title="Delete this note?" onClose={close}
          onConfirm={async () => { await api.delete(`/notes/${dialog.note.id}`); finish(); }}>
          “{dialog.note.title}” will be gone for good.
        </ConfirmDelete>
      )}
    </>
  );
}
