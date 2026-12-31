import { CircleCheck, DatabaseZap } from 'lucide-react-native';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { ChoreRow, type ChoreRowProps } from '../components/ChoreRow';
import { ChoresSummary } from '../components/ChoresSummary';
import { ChoresTeam } from '../components/ChoresTeam';
import { Button, Empty, ErrorMessage, Loading, NameTag, PageHeader, Txt } from '../components/ui';
import { api } from '../lib/api';
import {
  type ChorePerson, type Chores, type CrmEntry, type DoneEntry, hasWork, type MailEntry, pendingInCrm, pendingTasks,
  type SettledEntry, type TaskEntry, useHiddenNames,
} from '../lib/chores';
import { formatDate, formatDateTime, formatDays } from '../lib/format';
import { queryClient, reloadAll, useLoad } from '../lib/query';
import { useUser } from '../lib/session';
import { useColors } from '../lib/theme';
import { useSubmit } from '../lib/useSubmit';

const PAGE = 10;
const SCAN_CHECK_MS = 60_000; // while the server still reads the shared Gmail

type Row = ChoreRowProps & { id: string };
type Look = Pick<ChoreRowProps, 'badge' | 'tone'> & { note?: string };

const dealOf = (item: CrmEntry) => `${item.company ?? 'Unknown company'}${item.lender ? ` with ${item.lender}` : ''}`;
const crmRow = (item: CrmEntry, look: Look): Row => ({
  id: `crm-${item.id}-${item.due}`,
  item,
  source: 'CRM',
  title: item.kind === 'mandate' ? `Mandate: ${item.company}` : `${item.kind === 'call' ? 'Call' : 'Follow up'}: ${dealOf(item)}`,
  detail: [item.status, item.pendingWith && `Pending with ${item.pendingWith}`, item.due && `Due ${formatDate(item.due)}`].filter(Boolean).join(' · '),
  note: item.comment,
  ...look,
});
const taskRow = (item: TaskEntry, look: Look): Row => ({
  id: `task-${item.id}`, item, source: 'Task in this app', title: `Task: ${item.title}`, detail: `Given by ${item.creator}, due ${formatDateTime(item.dueAt)}`, ...look,
});
const mailRow = (item: MailEntry, look: Look): Row => ({
  id: `mail-${item.id}`, item, source: 'Gmail', title: `Email: ${item.subject}`, link: item.link,
  detail: `From ${item.person.name || item.person.email}, ${formatDateTime(item.at)}`, ...look,
});
function settledRow(item: SettledEntry) {
  const look: Look = { tone: 'whatsapp', badge: 'Settled' };
  if (item.type === 'crm') return crmRow(item, look);
  return item.type === 'task' ? taskRow(item, look) : mailRow(item, look);
}
function doneRow(item: DoneEntry) {
  const look: Look = { tone: 'done', badge: 'Completed', note: `Completed by ${item.completedBy}, ${formatDateTime(item.completedAt)}` };
  return 'kind' in item ? crmRow(item, look) : taskRow(item, look);
}

function Section({ title, hint, rows, empty }: { title: string; hint: string; rows: Row[]; empty?: string }) {
  const c = useColors();
  const [limit, setLimit] = useState(PAGE);
  return (
    <View style={{ gap: 10 }}>
      <View>
        <Txt accessibilityRole="header" weight="semibold" size={18}>{title} <Txt weight="medium" size={18} color={c.muted}>{rows.length}</Txt></Txt>
        <Txt color={c.muted}>{hint}</Txt>
      </View>
      {/* The keys keep the dashed border from staying when the first entry arrives. */}
      {rows.length === 0 ? (
        <View key="empty" style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, borderRadius: 8, padding: 16 }}><Txt color={c.muted}>{empty}</Txt></View>
      ) : (
        <View key="rows" style={{ borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface }}>
          {rows.slice(0, limit).map(({ id, ...row }, i) => (
            <View key={id} style={i > 0 && { borderTopWidth: 1, borderColor: c.line }}><ChoreRow {...row} /></View>
          ))}
        </View>
      )}
      {rows.length > limit && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Button variant="quiet" onPress={() => setLimit(limit + 25)}>Show more</Button><Txt color={c.muted}>{limit} of {rows.length}</Txt>
        </View>
      )}
    </View>
  );
}

function PersonChores({ person }: { person: ChorePerson }) {
  const { tasks, crm, settled, done } = person;
  const openCrm = [
    ...crm.today.map((i) => crmRow(i, { tone: 'wait', badge: 'Due today' })),
    ...crm.late.map((i) => crmRow(i, { tone: 'bad', badge: `${formatDays(i.daysLate)} late` })),
  ];
  const openTasks = [
    ...tasks.today.map((t) => taskRow(t, { tone: 'wait', badge: 'Due today' })),
    ...tasks.late.map((t) => taskRow(t, { tone: 'bad', badge: 'Late' })),
  ];
  const mandates = crm.mandates.map((i) => crmRow(i, { tone: 'wait', badge: i.daysLate === 0 ? 'Ends today' : `Ends in ${formatDays(-i.daysLate)}` }));
  return (
    <View style={{ gap: 28 }}>
      <Section title="Pending in CRM" hint="Follow-ups and calls due today or up to 2 weeks late, newest first."
        rows={openCrm} empty="Nothing in the CRM is due today or late from the last 2 weeks." />
      {openTasks.length > 0 && <Section title="Pending tasks" hint="Tasks in this app, due today or up to 2 weeks late." rows={openTasks} />}
      {mandates.length > 0 && <Section title="Mandates ending in CRM" hint="Within the next 30 days." rows={mandates} />}
      {settled.length > 0 && (
        <Section title="Settled on WhatsApp" rows={settled.map(settledRow)}
          hint="The AI found these settled in a WhatsApp message, so they are not pending any more. Check the message and put back what is still open." />
      )}
      <Section title="Completed" hint="From the last 45 days, newest first. Completing a CRM entry here does not change the CRM."
        rows={done.map(doneRow)} empty="Nothing has been marked as completed yet." />
    </View>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  const c = useColors();
  return (
    <View accessible style={{ flex: 1, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface, padding: 12 }}>
      <Txt weight="semibold" size={20} color={value ? c.danger : c.muted}>{value}</Txt><Txt size={12} color={c.muted}>{label}</Txt>
    </View>
  );
}

/** What is pending for one person, with the AI's summary first. Admins choose whose; others see their own. */
export default function ChoresScreen() {
  const c = useColors();
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const { data, error, refetch } = useLoad<Chores>('/chores', (latest) => (latest?.gmail.scanning ? SCAN_CHECK_MS : false));
  const [pulling, setPulling] = useState(false);
  const refreshCrm = useSubmit(async () => {
    queryClient.setQueryData(['/chores'], await api.get<Chores>('/chores?fresh=1'));
  });
  const [hidden, setHidden] = useHiddenNames(user.id);
  const [chosen, setChosen] = useState<string | null>(null);

  const people = data?.people ?? [];
  const shown = isAdmin ? people.filter((p) => !hidden.has(p.name)) : people;
  // Nobody chosen yet: start with yourself, or with the first person who has open work. It stays when more mail comes in.
  const own = shown.find((p) => p.user?.id === user.id);
  const first = own && hasWork(own) ? own : shown.find(hasWork) ?? own ?? shown[0] ?? people[0];
  if (first && !chosen) setChosen(first.key);
  const person = people.find((p) => p.key === chosen) ?? first;
  const gmail = data?.gmail;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      refreshControl={<RefreshControl refreshing={pulling} colors={[c.brand]} progressBackgroundColor={c.surface}
        onRefresh={async () => { setPulling(true); await reloadAll(); setPulling(false); }} />}>
      <PageHeader title="Chores">
        {data?.crm.configured && <Button variant="quiet" icon={DatabaseZap} busy={refreshCrm.busy} onPress={refreshCrm.submit}>Refresh CRM</Button>}
      </PageHeader>
      <ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage>
      <ErrorMessage>{refreshCrm.error ?? data?.crm.error}</ErrorMessage>
      <ErrorMessage>{gmail?.error && (isAdmin ? gmail.error : 'The shared Gmail could not be read. Ask an admin to check the connection.')}</ErrorMessage>
      {!data && !error && <Loading />}
      {data?.crm.loadedAt != null && <Txt color={c.muted}>CRM read at {formatDateTime(new Date(data.crm.loadedAt))}</Txt>}
      {gmail && !gmail.connected && (
        <View style={{ borderRadius: 6, backgroundColor: c.tint, padding: 12 }}>
          <Txt>No emails are counted yet. {isAdmin ? 'Connect the shared Gmail on the website, under Connections.' : 'An admin has to connect the shared Gmail first.'}</Txt>
        </View>
      )}
      {gmail?.scanning && (
        <Txt color={c.muted}>{gmail.checked} of {gmail.total} conversations in {gmail.email} are checked so far. The rest follows by itself.</Txt>
      )}
      {data && !person && <Empty icon={CircleCheck} title="Nothing here yet">No tasks, CRM entries or mail were found.</Empty>}
      {isAdmin && person && <ChoresTeam people={people} selected={person.key} onSelect={setChosen} hidden={hidden} onHide={setHidden} />}
      {person && (
        <>
          <View style={{ flexDirection: 'row' }}>
            {person.user ? <NameTag user={person.user}>{person.name}</NameTag> : <Txt weight="semibold" size={18}>{person.name}</Txt>}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Count label="Pending in CRM" value={pendingInCrm(person)} /><Count label="Pending tasks" value={pendingTasks(person)} />
          </View>
          <ChoresSummary key={`summary-${person.key}`} person={person.key} />
          <PersonChores key={person.key} person={person} />
        </>
      )}
    </ScrollView>
  );
}
