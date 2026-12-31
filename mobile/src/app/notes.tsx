import { NotebookPen, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { Button, DeleteButton, Dialog, DialogActions, Empty, ErrorMessage, Field, Loading, PageHeader, Txt } from '../components/ui';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/query';
import { useColors } from '../lib/theme';
import type { PersonalNote } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';

function NoteForm({ note, onClose, onSaved }: { note?: PersonalNote; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const { submit, busy, error } = useSubmit(async () => {
    if (note) await api.put(`/notes/${note.id}`, { title, body });
    else await api.post('/notes', { title, body });
    onSaved();
  });
  return (
    <Dialog title={note ? 'Edit note' : 'New note'} onClose={onClose}>
      <Field label="Title" maxLength={160} value={title} onChangeText={setTitle} />
      <Field label="Note" multiline maxLength={10_000} value={body} onChangeText={setBody} />
      <ErrorMessage>{error}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button busy={busy} disabled={!title.trim()} onPress={submit}>Save note</Button>
      </DialogActions>
    </Dialog>
  );
}

export default function Notes() {
  const c = useColors();
  const { data, error, refetch, isRefetching } = useLoad<PersonalNote[]>('/notes');
  const [dialog, setDialog] = useState<{ type: 'form' | 'delete'; note?: PersonalNote } | null>(null);
  const close = () => setDialog(null);
  const finish = () => { close(); refetch(); };
  const { type, note: chosen } = dialog ?? {};
  return (
    <>
      <FlatList
        data={data ?? []}
        keyExtractor={(note) => String(note.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} colors={[c.brand]} progressBackgroundColor={c.surface} />}
        ListHeaderComponent={(
          <View style={{ gap: 12 }}>
            <PageHeader title="My notes"><Button icon={Plus} onPress={() => setDialog({ type: 'form' })}>New note</Button></PageHeader>
            <ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage>
          </View>
        )}
        ListEmptyComponent={data
          ? <Empty icon={NotebookPen} title="Nothing written down yet">Keep anything you want to remember. Only you can see these.</Empty>
          : error ? undefined : <Loading />}
        renderItem={({ item: note }) => (
          <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface }}>
            <Pressable accessibilityRole="button" accessibilityHint="Edit this note" onPress={() => setDialog({ type: 'form', note })} style={{ flex: 1, padding: 16, gap: 8 }}>
              <Txt weight="semibold" size={16}>{note.title}</Txt>
              {Boolean(note.body) && <Txt color={c.muted} numberOfLines={6}>{note.body}</Txt>}
              <Txt size={12} color={c.muted}>{formatDateTime(note.updatedAt)}</Txt>
            </Pressable>
            <View style={{ padding: 8 }}><DeleteButton label={`Delete note ${note.title}`} onPress={() => setDialog({ type: 'delete', note })} /></View>
          </View>
        )}
      />
      {type === 'form' && <NoteForm note={chosen} onClose={close} onSaved={finish} />}
      {type === 'delete' && chosen && (
        <ConfirmDelete title="Delete this note?" onClose={close} onConfirm={async () => { await api.delete(`/notes/${chosen.id}`); finish(); }}>
          {`“${chosen.title}” will be gone for good.`}
        </ConfirmDelete>
      )}
    </>
  );
}
