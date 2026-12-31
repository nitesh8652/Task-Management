import { Inbox as InboxIcon } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { Avatar, Empty, ErrorMessage, Loading, NameTag, PageHeader, Txt } from '../components/ui';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { queryClient, useLoad } from '../lib/query';
import { useUser } from '../lib/session';
import { useColors } from '../lib/theme';
import type { TaskNote } from '../lib/types';

/** Notes that people sent about tasks I gave them. */
export default function Inbox() {
  const c = useColors();
  const user = useUser();
  const { data, error, refetch, isRefetching } = useLoad<TaskNote[]>('/inbox');
  const markedUpTo = useRef(0);

  // Opening the screen counts as reading; new notes stay highlighted until they are loaded again.
  useEffect(() => {
    const newest = data?.[0]?.id ?? 0;
    if (newest <= markedUpTo.current || !data?.some((n) => !n.readAt)) return;
    markedUpTo.current = newest;
    api.post('/inbox/read', { upToId: newest })
      .then(() => queryClient.invalidateQueries({ queryKey: ['/inbox/unread'] }), () => { markedUpTo.current = 0; });
  }, [data]);

  return (
    <FlatList
      data={data ?? []}
      keyExtractor={(note) => String(note.id)}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 8 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} colors={[c.brand]} progressBackgroundColor={c.surface} />}
      ListHeaderComponent={<View style={{ gap: 12 }}><PageHeader title="Inbox" /><ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage></View>}
      ListEmptyComponent={data
        ? <Empty icon={InboxIcon} title="No notes yet">When someone sends a note about a task you gave them, it lands here.</Empty>
        : error ? undefined : <Loading />}
      renderItem={({ item: note }) => (
        <View style={{ flexDirection: 'row', gap: 12, padding: 16, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: note.readAt ? c.surface : c.tint }}>
          <Avatar user={note.sender} size={36} />
          <View style={{ flex: 1, alignItems: 'flex-start', gap: 6 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <NameTag user={note.sender} lines={1} /><Txt color={c.muted}>about</Txt><NameTag user={user}>{note.task.title}</NameTag>
            </View>
            <Txt size={16}>{note.body}</Txt>
            <Txt color={c.muted}>{formatDateTime(note.createdAt)}</Txt>
          </View>
          {!note.readAt && (
            <View style={{ alignSelf: 'flex-start', borderRadius: 99, backgroundColor: c.brand, paddingHorizontal: 8, paddingVertical: 1 }}>
              <Txt weight="semibold" size={12} color="#ffffff">New</Txt>
            </View>
          )}
        </View>
      )}
    />
  );
}
