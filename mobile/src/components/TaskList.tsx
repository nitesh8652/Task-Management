import { ChevronLeft, ChevronRight, ClipboardList, Plus, Square, SquareCheckBig } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, TextInput, ToastAndroid, View } from 'react-native';
import { api } from '../lib/api';
import { reloadAll, useLoad } from '../lib/query';
import { useColors } from '../lib/theme';
import type { Status, Task, TaskPage } from '../lib/types';
import { ConfirmDelete } from './ConfirmDelete';
import { TaskForm } from './TaskForm';
import { type TaskDialog, TaskItem } from './TaskItem';
import { SendNote, TaskNotes } from './TaskNotes';
import { Button, Empty, ErrorMessage, Loading, PageHeader, Txt, useInputStyle } from './ui';

const FILTERS: { value: Status | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'on_progress', label: 'On progress' },
  { value: 'completed', label: 'Completed' },
];

/** "My tasks" (given to me) and "All tasks" (everyone's) share this screen. */
export function TaskList({ mine = false }: { mine?: boolean }) {
  const c = useColors();
  const input = useInputStyle();
  const [status, setStatus] = useState<Status | ''>('');
  const [givenByMe, setGivenByMe] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ type: TaskDialog; task?: Task } | null>(null);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    if (typed.trim() === search) return undefined;
    const timer = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [typed, search]);

  const query = [`scope=${mine ? 'mine' : givenByMe ? 'given' : 'all'}`, `page=${page}`,
    status && `status=${status}`, search && `search=${encodeURIComponent(search)}`].filter(Boolean).join('&');
  const { data, error, refetch } = useLoad<TaskPage>(`/tasks?${query}`);

  // Deleting the last task on a page leaves it empty: step back.
  useEffect(() => { if (data && data.page === page && page > data.pages) setPage(data.pages); }, [data, page]);

  const close = () => setDialog(null);
  const finish = (message: string) => {
    close();
    ToastAndroid.show(message, ToastAndroid.SHORT);
    reloadAll();
  };
  const total = data && data.counts.pending + data.counts.on_progress + data.counts.completed;
  const filtered = Boolean(status || search || givenByMe);
  const { type, task } = dialog ?? {};

  return (
    <>
      <FlatList
        data={data?.items ?? []}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => <TaskItem task={item} showAssignee={!mine} onOpen={(next, t) => setDialog({ type: next, task: t })} />}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={pulling} colors={[c.brand]} progressBackgroundColor={c.surface}
          onRefresh={async () => { setPulling(true); await reloadAll(); setPulling(false); }} />}
        ListHeaderComponent={(
          <View style={{ gap: 12 }}>
            <PageHeader title={mine ? 'My tasks' : 'All tasks'}>
              <Button icon={Plus} onPress={() => setDialog({ type: 'form' })}>New task</Button>
            </PageHeader>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              style={{ borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface }} contentContainerStyle={{ padding: 4, gap: 2 }}>
              {FILTERS.map(({ value, label }) => {
                const on = status === value;
                const count = value ? data?.counts[value] : total;
                return (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { setStatus(value); setPage(1); }}
                    style={{ height: 38, justifyContent: 'center', borderRadius: 6, paddingHorizontal: 9, backgroundColor: on ? c.tint : undefined }}>
                    <Txt weight="semibold" color={on ? c.brandInk : c.muted}>{label}{count == null ? '' : ` ${count}`}</Txt>
                  </Pressable>
                );
              })}
            </ScrollView>
            {!mine && (
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: givenByMe }} onPress={() => { setGivenByMe(!givenByMe); setPage(1); }}
                style={{ minHeight: 36, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {givenByMe ? <SquareCheckBig size={18} color={c.brandInk} /> : <Square size={18} color={c.muted} />}
                <Txt weight="medium">Given by me</Txt>
              </Pressable>
            )}
            <TextInput accessibilityLabel="Search tasks or people" placeholder="Search tasks or people" placeholderTextColor={c.muted}
              returnKeyType="search" autoCorrect={false} maxLength={100} value={typed} onChangeText={setTyped} style={input} />
            <ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage>
          </View>
        )}
        ListEmptyComponent={data ? (
          <Empty icon={ClipboardList} title={filtered ? 'No tasks match' : mine ? 'Nothing for you right now' : 'No tasks yet'}>
            {filtered ? 'Try another filter or search.' : mine ? 'Tasks that someone gives you appear here.' : 'Create the first one with “New task”.'}
          </Empty>
        ) : error ? undefined : <Loading />}
        ListFooterComponent={data && data.pages > 1 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <Txt color={c.muted} style={{ flex: 1 }}>Page {page} of {data.pages}</Txt>
            <Button variant="quiet" icon={ChevronLeft} disabled={page <= 1} onPress={() => setPage(page - 1)}>Previous</Button>
            <Button variant="quiet" icon={ChevronRight} disabled={page >= data.pages} onPress={() => setPage(page + 1)}>Next</Button>
          </View>
        ) : undefined}
      />
      {type === 'form' && (
        <TaskForm task={task} onClose={close} onSaved={(saved) => finish(task ? 'Task saved' : `Task given to ${saved.assignee.name}`)} />
      )}
      {type === 'send' && task && <SendNote task={task} onClose={close} onSent={() => finish(`Note sent to ${task.creator.name}`)} />}
      {type === 'notes' && task && <TaskNotes task={task} onClose={close} />}
      {type === 'delete' && task && (
        <ConfirmDelete title="Delete this task?" onClose={close} onConfirm={async () => { await api.delete(`/tasks/${task.id}`); finish('Task deleted'); }}>
          {`“${task.title}” and its notes will be removed for everyone.`}
        </ConfirmDelete>
      )}
    </>
  );
}
