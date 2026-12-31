import { CalendarClock, CircleCheckBig, LoaderCircle, type LucideIcon, MessageSquareText, Pencil, Send } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { colorOf } from '../lib/people';
import { reloadAll } from '../lib/query';
import { useColors } from '../lib/theme';
import type { Person as PersonType, Status, Task } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';
import { Avatar, DeleteButton, ErrorMessage, IconButton, NameTag, Txt } from './ui';

function StatusBadge({ status }: { status: Status }) {
  const c = useColors();
  const { label, color, background, border } = {
    pending: { label: 'Pending', color: c.muted, background: c.canvas, border: c.line },
    on_progress: { label: 'On progress', color: c.brandInk, background: c.tint, border: 'transparent' },
    completed: { label: 'Completed', color: c.done, background: c.doneTint, border: 'transparent' },
  }[status];
  return (
    <View style={{ borderRadius: 6, borderWidth: 1, borderColor: border, backgroundColor: background, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Txt weight="semibold" size={12} color={color}>{label}</Txt>
    </View>
  );
}

function Person({ label, user }: { label: string; user: PersonType }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Avatar user={user} /><Txt color={c.muted}>{label}</Txt><NameTag user={user} lines={1} />
    </View>
  );
}

function Action({ icon: Icon, label, on, done, disabled, onPress }:
  { icon: LucideIcon; label: string; on?: boolean; done?: boolean; disabled?: boolean; onPress: () => void }) {
  const c = useColors();
  const active = done ? c.done : c.brandInk;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on, disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 6, borderWidth: 1, paddingHorizontal: 12,
        borderColor: on || pressed ? active : c.line, backgroundColor: on ? (done ? c.doneTint : c.tint) : undefined })}>
      <Icon size={16} color={on ? active : c.ink} />
      <Txt weight="semibold" color={on ? active : c.ink}>{label}</Txt>
    </Pressable>
  );
}

export type TaskDialog = 'form' | 'send' | 'notes' | 'delete';

/** A task, with its title in the colour of the person who created it. The server says what this person may do. */
export function TaskItem({ task, showAssignee, onOpen }: { task: Task; showAssignee: boolean; onOpen: (dialog: TaskDialog, task: Task) => void }) {
  const c = useColors();
  const { submit, busy, error } = useSubmit(async (status: Status) => {
    await api.patch(`/tasks/${task.id}/status`, { status });
    await reloadAll();
  });
  const { permissions: can } = task;
  const { hex, text } = colorOf(task.creator);
  const done = task.status === 'completed';
  const overdue = !done && new Date(task.dueAt) < new Date();

  return (
    <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface, padding: 8 }}>
      <View style={{ gap: 8, alignItems: 'flex-start', borderRadius: 6, backgroundColor: hex, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Txt weight="semibold" size={16} color={text}>{task.title}</Txt>
        <View style={{ width: '100%', minHeight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <StatusBadge status={task.status} />
          {can.readNotes && (
            <View style={{ flexDirection: 'row', borderRadius: 6, backgroundColor: c.surface }}>
              <IconButton icon={MessageSquareText} label="Notes on this task" onPress={() => onOpen('notes', task)} />
              {can.manage && <IconButton icon={Pencil} label="Edit task" onPress={() => onOpen('form', task)} />}
              {can.manage && <DeleteButton label="Delete task" onPress={() => onOpen('delete', task)} />}
            </View>
          )}
        </View>
      </View>
      <View style={{ gap: 10, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 }}>
        {Boolean(task.description) && <Txt color={c.muted}>{task.description}</Txt>}
        <View style={{ gap: 2 }}>
          <Person label="Given by" user={task.creator} />
          <Txt color={c.muted} style={{ marginLeft: 32 }}>on {formatDateTime(task.assignedAt)}</Txt>
        </View>
        {showAssignee && <Person label="For" user={task.assignee} />}
        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 6,
          ...(overdue && { backgroundColor: c.dangerTint, paddingHorizontal: 8, paddingVertical: 2 }) }}>
          <CalendarClock size={16} color={overdue ? c.danger : c.muted} />
          <Txt weight={overdue ? 'semibold' : 'regular'} color={overdue ? c.danger : c.muted} style={{ flexShrink: 1 }}>
            {done && task.completedAt ? `Finished ${formatDateTime(task.completedAt)}` : `${overdue ? 'Overdue since' : 'Due'} ${formatDateTime(task.dueAt)}`}
          </Txt>
        </View>
        {can.respond && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Action icon={LoaderCircle} label="On progress" on={task.status === 'on_progress'} disabled={busy || task.status === 'on_progress'} onPress={() => submit('on_progress')} />
            <Action icon={CircleCheckBig} label="Completed" on={done} done disabled={busy || done} onPress={() => submit('completed')} />
            {can.sendNote && <Action icon={Send} label="Send note" onPress={() => onOpen('send', task)} />}
          </View>
        )}
        <ErrorMessage>{error}</ErrorMessage>
      </View>
    </View>
  );
}
