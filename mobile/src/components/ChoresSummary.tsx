import { Sparkles, Square } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { api } from '../lib/api';
import type { ChoresSummaryData, SummaryMail } from '../lib/chores';
import { formatDate, formatDateTime, formatDays } from '../lib/format';
import { queryClient, useLoad } from '../lib/query';
import { useColors } from '../lib/theme';
import { useSubmit } from '../lib/useSubmit';
import { Button, ErrorMessage, ExternalLink, Txt } from './ui';

type Summary = NonNullable<ChoresSummaryData['summary']>;

const NO_MEETINGS = {
  ok: 'None in the next 7 days.',
  not_connected: 'Connect your Google Calendar on the website, under Connections, to see them here.',
  unknown: 'Not known: this person has no account in this app.',
  error: 'Google Calendar could not be read. Try again later.',
};
const MAX_MEETINGS = 10;
const MAILS = 10;
const CHECK_MS = 2000; // while the AI writes or the request waits

/** What the check on WhatsApp found. */
function whatsappText({ state, matched, settled }: NonNullable<Summary['whatsapp']>) {
  if (state === 'error') return 'Could not be checked, so everything is still listed as pending.';
  if (state === 'no_model') return 'Not checked. This needs the AI model on your own network.';
  if (!matched) return 'No newer messages about these entries were found.';
  return `Messages were found for ${matched} ${matched === 1 ? 'entry' : 'entries'}. ${settled ? `${settled} settled there, listed below and no longer pending.` : 'None is settled there.'}`;
}

function Part({ label, color, children }: { label: string; color?: string; children: ReactNode }) {
  return <View style={{ gap: 2 }}><Txt weight="semibold" color={color}>{label}</Txt>{children}</View>;
}

function Meetings({ state, items }: Summary['meetings']) {
  const c = useColors();
  if (!items.length) return <Txt color={c.muted}>{NO_MEETINGS[state]}</Txt>;
  return (
    <View style={{ gap: 6 }}>
      {items.slice(0, MAX_MEETINGS).map(({ id, title, allDay, start, link }) => (
        <View key={id}>
          {link ? <ExternalLink url={link} hint="Opens in Google Calendar">{title}</ExternalLink> : <Txt weight="semibold">{title}</Txt>}
          <Txt color={c.muted}>{allDay ? `${formatDate(start)}, all day` : formatDateTime(start)}</Txt>
        </View>
      ))}
      {items.length > MAX_MEETINGS && <Txt color={c.muted}>and {items.length - MAX_MEETINGS} more</Txt>}
    </View>
  );
}

/** Every unanswered mail with a link, and what the AI makes of it. */
function Mails({ items }: { items: SummaryMail[] }) {
  const c = useColors();
  const [limit, setLimit] = useState(MAILS);
  if (!items.length) return <Txt color={c.muted}>No unanswered emails were found.</Txt>;
  return (
    <View style={{ gap: 12 }}>
      {items.slice(0, limit).map(({ id, sender, subject, link, at, days, wants, reply }) => (
        <View key={id} style={{ gap: 4, borderTopWidth: 1, borderColor: c.line, paddingTop: 12 }}>
          <ExternalLink url={link} hint="Opens in Gmail">{subject}</ExternalLink>
          <Txt color={c.muted}>
            {sender.name || sender.email}{sender.company ? ` from ${sender.company}` : ''}, {formatDateTime(at)}
            {days > 0 && <Txt weight="semibold" color={c.danger}> · waiting {formatDays(days)}</Txt>}
          </Txt>
          {Boolean(wants) && <Txt>{wants}</Txt>}
          {Boolean(reply) && <Txt><Txt weight="semibold" color={c.brandInk}>Reply: </Txt>{reply}</Txt>}
        </View>
      ))}
      {items.length > limit && <Button variant="quiet" onPress={() => setLimit(items.length)}>{`Show all ${items.length} emails`}</Button>}
    </View>
  );
}

/** One person's open work in words, written by AI on request. Give it a key per person. */
export function ChoresSummary({ person }: { person: string }) {
  const c = useColors();
  const path = `/chores/summary?person=${encodeURIComponent(person)}`;
  const { data, error, refetch } = useLoad<ChoresSummaryData>(path, (latest) => (latest?.job ? CHECK_MS : false));
  const [choice, setChoice] = useState<string | null>(null);
  const models = data?.models ?? [];
  const summary = data?.summary;
  const job = data?.job;
  const find = (id?: string | null) => models.find((m) => m.id === id);
  const model = find(choice) ?? find(summary?.model.id) ?? models[0];
  const run = useSubmit(async () => {
    await api.post(path, { model: model!.id });
    await refetch();
  });
  const stop = useSubmit(async () => {
    await api.delete(path);
    await refetch();
  });
  const busy = run.busy || Boolean(job);

  // The check on WhatsApp may have taken entries off the lists below.
  const writtenAt = data && (summary?.createdAt ?? null);
  const shown = useRef(writtenAt);
  useEffect(() => {
    if (writtenAt === undefined) return;
    if (shown.current !== undefined && shown.current !== writtenAt) queryClient.invalidateQueries({ queryKey: ['/chores'] });
    shown.current = writtenAt;
  }, [writtenAt]);

  if (data && !model) return null; // no AI is set up
  return (
    <View style={{ gap: 12, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.surface, padding: 16 }}>
      <View>
        <Txt accessibilityRole="header" weight="semibold" size={18}>What is pending</Txt>
        {summary && !busy && <Txt color={c.muted}>Written by {summary.model.name}, {formatDateTime(summary.createdAt)}</Txt>}
      </View>
      {model && models.length > 1 && (
        <View accessibilityRole="radiogroup" accessibilityLabel="AI model" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {models.map(({ id, name }) => {
            const on = id === model.id;
            return (
              <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} onPress={() => setChoice(id)}
                style={{ minHeight: 40, justifyContent: 'center', borderWidth: 1, borderRadius: 6, paddingHorizontal: 12, opacity: busy ? 0.6 : 1,
                  borderColor: on ? c.brand : c.line, backgroundColor: on ? c.tint : c.surface }}>
                <Txt weight="semibold" color={on ? c.brandInk : c.muted}>{name}</Txt>
              </Pressable>
            );
          })}
        </View>
      )}
      {model && (busy
        ? <Button variant="danger" icon={Square} busy={stop.busy} onPress={stop.submit}>Stop</Button>
        : <Button icon={Sparkles} onPress={run.submit}>{summary ? 'Write again' : 'Write summary'}</Button>)}
      <ErrorMessage onRetry={refetch}>{error?.message}</ErrorMessage>
      <ErrorMessage>{stop.error ?? run.error ?? (busy ? null : data?.failure)}</ErrorMessage>
      {model && (!summary || busy || model.id !== summary.model.id) && (
        <Txt color={c.muted}>
          {model.local
            ? 'The AI server on your own network reads the list and the beginning of each email. It can take a few minutes.'
            : 'This sends this person’s name, CRM follow-ups with comments, task titles, and the sender, subject and beginning of each email to OpenAI. It can take a minute.'}
        </Txt>
      )}
      {busy && (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 6, backgroundColor: c.tint, padding: 12 }}>
          <ActivityIndicator size="small" color={c.brandInk} />
          <Txt style={{ flex: 1 }}>
            {typeof job?.ahead === 'number'
              ? job.ahead > 0
                ? `In the queue. ${job.ahead} ${job.ahead === 1 ? 'request is' : 'requests are'} before yours, and yours starts by itself.`
                : 'In the queue. Yours is next and starts by itself.'
              : job?.whatsapp
                ? job.whatsapp.total === null ? 'Reading WhatsApp' : `Checking WhatsApp: ${job.whatsapp.done + 1} of ${job.whatsapp.total}`
                : 'The AI is writing the summary.'}
          </Txt>
        </View>
      )}
      {summary && !busy && (
        <>
          <Txt weight="semibold" size={15}>{summary.headline}</Txt>
          <Part label="Pending" color={summary.isOpen ? c.danger : c.muted}><Txt>{summary.pending}</Txt></Part>
          <Part label="Do first" color={c.brandInk}><Txt>{summary.next}</Txt></Part>
          {summary.whatsapp && <Part label="WhatsApp"><Txt>{whatsappText(summary.whatsapp)}</Txt></Part>}
          <Part label="Meetings"><Meetings {...summary.meetings} /></Part>
          <Txt weight="semibold" size={16}>Unanswered emails {summary.emails.length}</Txt>
          <Mails key={summary.createdAt} items={summary.emails} />
          <Txt color={c.muted}>AI can be wrong. Open the email before you answer.</Txt>
        </>
      )}
    </View>
  );
}
