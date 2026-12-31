import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { CalendarClock, ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { colorOf } from '../lib/people';
import { useLoad } from '../lib/query';
import { useUser } from '../lib/session';
import { useColors } from '../lib/theme';
import type { Person, Task, User } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';
import { Avatar, Button, Dialog, DialogActions, ErrorMessage, Field, Label, NameTag, Txt, useInputStyle } from './ui';

function tomorrowEvening() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  return d;
}

/** Android has separate pickers for the day and the time; the second one opens after the first. */
function pickDateTime(value: Date, onPick: (date: Date) => void) {
  DateTimePickerAndroid.open({
    value, mode: 'date',
    onValueChange: (_, day) => {
      const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), value.getHours(), value.getMinutes());
      onPick(date);
      DateTimePickerAndroid.open({
        value: date, mode: 'time',
        onValueChange: (__, time) =>
          onPick(new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.getHours(), time.getMinutes())),
      });
    },
  });
}

function PersonPicker({ people, value, onChange }: { people: Person[]; value: Person | null; onChange: (person: Person) => void }) {
  const c = useColors();
  const user = useUser();
  const input = useInputStyle();
  const [open, setOpen] = useState(false);
  const label = (p: Person) => `${p.name}${p.id === user.id ? ' (me)' : ''}`;
  return (
    <View>
      <Label>Give to</Label>
      <Pressable accessibilityRole="button" accessibilityLabel={`Give to: ${value ? label(value) : 'choose a person'}`} accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)} style={[input, { flexDirection: 'row', alignItems: 'center' }, value && { backgroundColor: colorOf(value).hex }]}>
        <Txt size={16} color={value ? colorOf(value).text : c.muted} style={{ flex: 1 }}>{value ? label(value) : 'Choose a person'}</Txt>
        <ChevronDown size={18} color={value ? colorOf(value).text : c.muted} />
      </Pressable>
      {open && (
        <View style={{ marginTop: 6, borderWidth: 1, borderColor: c.line, borderRadius: 6, padding: 4 }}>
          {people.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => { onChange(p); setOpen(false); }}
              style={({ pressed }) => ({ minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 6, paddingHorizontal: 8,
                backgroundColor: pressed || p.id === value?.id ? c.tint : undefined })}>
              <Avatar user={p} size={28} /><Txt size={16} style={{ flex: 1 }}>{label(p)}</Txt>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export function TaskForm({ task, onClose, onSaved }: { task?: Task; onClose: () => void; onSaved: (task: Task) => void }) {
  const c = useColors();
  const user = useUser();
  const input = useInputStyle();
  const people = useLoad<User[]>('/users');
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [dueAt, setDueAt] = useState(() => (task ? new Date(task.dueAt) : tomorrowEvening()));
  const [receiver, setReceiver] = useState<Person | null>(task?.assignee ?? null);
  const { submit, busy, error } = useSubmit(async () => {
    const body = { title, description, dueAt: dueAt.toISOString(), assignedTo: receiver!.id };
    onSaved(task ? await api.put<Task>(`/tasks/${task.id}`, body) : await api.post<Task>('/tasks', body));
  });

  // Keep the current receiver selectable even if their account was deactivated.
  const options: Person[] = (people.data ?? []).filter((p) => p.active);
  if (task && !options.some((p) => p.id === task.assignee.id)) options.unshift(task.assignee);
  const creator = task?.creator ?? user;

  return (
    <Dialog title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Txt color={c.muted}>Created by</Txt><NameTag user={creator} lines={1} /></View>
      <Field label="Title" maxLength={160} value={title} onChangeText={setTitle} style={{ backgroundColor: colorOf(creator).hex, color: colorOf(creator).text }} />
      <Field label="Details" multiline maxLength={5000} value={description} onChangeText={setDescription} />
      <PersonPicker people={options} value={receiver} onChange={setReceiver} />
      <View>
        <Label>Due</Label>
        <Pressable accessibilityRole="button" accessibilityLabel={`Due ${formatDateTime(dueAt)}`} onPress={() => pickDateTime(dueAt, setDueAt)}
          style={[input, { flexDirection: 'row', alignItems: 'center' }]}>
          <Txt size={16} style={{ flex: 1 }}>{formatDateTime(dueAt)}</Txt><CalendarClock size={18} color={c.muted} />
        </Pressable>
      </View>
      <ErrorMessage onRetry={!error && people.error ? () => people.refetch() : undefined}>{error ?? people.error?.message}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button busy={busy} disabled={!title.trim() || !receiver} onPress={submit}>{task ? 'Save task' : 'Give task'}</Button>
      </DialogActions>
    </Dialog>
  );
}
