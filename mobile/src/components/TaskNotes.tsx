import { Send } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/query';
import { useColors } from '../lib/theme';
import type { Task, TaskNote } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';
import { Avatar, Button, Dialog, DialogActions, ErrorMessage, Field, Loading, NameTag, Txt } from './ui';

export function SendNote({ task, onClose, onSent }: { task: Task; onClose: () => void; onSent: () => void }) {
  const [body, setBody] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    await api.post(`/tasks/${task.id}/notes`, { body });
    onSent();
  });
  return (
    <Dialog title={`Send a note to ${task.creator.name}`} onClose={onClose}>
      <Field label={`About “${task.title}”`} multiline autoFocus maxLength={2000} value={body} onChangeText={setBody} />
      <ErrorMessage>{error}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button icon={Send} busy={busy} disabled={!body.trim()} onPress={submit}>Send note</Button>
      </DialogActions>
    </Dialog>
  );
}

export function TaskNotes({ task, onClose }: { task: Task; onClose: () => void }) {
  const c = useColors();
  const { data, error, refetch } = useLoad<TaskNote[]>(`/tasks/${task.id}/notes`);
  return (
    <Dialog title={`Notes on “${task.title}”`} onClose={onClose}>
      <ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage>
      {!data && !error && <Loading />}
      {data?.length === 0 && <Txt color={c.muted}>No notes have been sent about this task.</Txt>}
      {data?.map((note) => (
        <View key={note.id} style={{ flexDirection: 'row', gap: 12 }}>
          <Avatar user={note.sender} size={32} />
          <View style={{ flex: 1, alignItems: 'flex-start', gap: 2 }}>
            <NameTag user={note.sender} lines={1} />
            <Txt size={13} color={c.muted}>{formatDateTime(note.createdAt)}</Txt>
            <Txt>{note.body}</Txt>
          </View>
        </View>
      ))}
    </Dialog>
  );
}
