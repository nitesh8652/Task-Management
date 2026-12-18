import { Check, CircleCheck, Clock, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChoresSummary } from '../components/ChoresSummary.jsx';
import { FilterTabs } from '../components/FilterTabs.jsx';
import { NameTag } from '../components/NameTag.jsx';
import { Button, Empty, ErrorMessage, Loading, PageHeader } from '../components/ui.jsx';
import { useSession } from '../lib/session.js';
import { formatDate, formatDateTime, formatDays, plainText } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { usePolling } from '../lib/usePolling.js';
import { useSubmit } from '../lib/useSubmit.js';

const PAGE = 10;
const UPDATES = { deal: 'Deal', call: 'Call', discussion: 'Discussion', approval: 'Approval' };
const PERIODS = [{ value: '1', label: 'Today' }, { value: '7', label: 'Last 7 days' }];
const TONES = {
  good: { box: 'bg-done-tint text-done', icon: Check },
  bad: { box: 'bg-danger-tint text-danger', icon: X },
  wait: { box: 'bg-tint text-brand-ink', icon: Clock },
};

function Badge({ tone, children }) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${box}`}>
      <Icon className="size-3.5" aria-hidden />{children}
    </span>
  );
}

/** One line of work. Everything on this page has this shape. */
function Row({ source, title, detail, note, badge, tone, link }) {
  return (
    <li className="flex flex-col items-start gap-1.5 px-4 py-3 sm:flex-row sm:gap-4">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold break-words">
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" title="Open in Gmail"
              className="text-brand-ink underline underline-offset-2 hover:no-underline">
              {title}<span className="sr-only"> (opens in Gmail)</span>
            </a>
          ) : title}
        </p>
        <p className="mt-0.5 text-xs font-semibold text-muted">{source}</p>
        {detail && <p className="mt-0.5 break-words text-muted">{detail}</p>}
        {note && <p className="mt-0.5 line-clamp-2 break-words text-muted">{note}</p>}
      </div>
      <Badge tone={tone}>{badge}</Badge>
    </li>
  );
}

function Section({ title, hint, rows, empty }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <section>
      <h2 className="text-lg font-semibold">{title} <span className="font-medium text-muted tabular-nums">{rows.length}</span></h2>
      <p className="mb-3 text-sm text-muted">{hint}</p>
      {rows.length === 0 && <p className="rounded-lg border border-dashed border-line px-4 py-5 text-sm text-muted">{empty}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {rows.slice(0, limit).map((row) => <Row key={row.key} {...row} />)}
        </ul>
      )}
      {rows.length > limit && (
        <div className="mt-3 flex items-center gap-3 text-sm text-muted">
          <Button variant="quiet" onClick={() => setLimit(limit + 25)}>Show more</Button>
          <span className="tabular-nums">{limit} of {rows.length}</span>
        </div>
      )}
    </section>
  );
}

const senderOf = ({ person }) => `${person.name || person.email}${person.company ? ` from ${person.company}` : ''}`;
const dealOf = (item) => `${item.company ?? 'Unknown company'}${item.lender ? ` with ${item.lender}` : ''}`;
const mailRow = (item, i, rest) => ({ key: `mail-${item.id}-${item.at}-${i}`, source: 'Gmail', title: item.subject, link: item.link, ...rest });
const missedRow = (item, i) => mailRow(item, i, {
  detail: `${senderOf(item)}, ${formatDateTime(item.at)}. ${item.unread ? 'Not opened yet' : 'Seen, but not answered'}.`,
  note: item.snippet && plainText(item.snippet),
  tone: 'bad',
  badge: item.days > 0 ? `Missed, ${formatDays(item.days)}` : 'Not replied',
});
const repliedRow = (item, i) => mailRow(item, i, {
  detail: `To ${senderOf(item)}, ${formatDateTime(item.at)}`, tone: 'good', badge: 'Replied',
});
const chatRow = (item, rest) => ({
  key: `chat-${item.id}-${item.at}`, source: item.isGroup ? 'WhatsApp group' : 'WhatsApp', title: item.title, note: item.text, ...rest,
});
const aboutChat = (item) => [item.company, formatDateTime(item.at)].filter(Boolean).join(' · ');
const crmRow = (item, rest) => ({
  key: `crm-${item.id}`,
  source: 'CRM',
  title: `${item.kind === 'call' ? 'Call' : 'Follow up'}: ${dealOf(item)}`,
  detail: [item.status, item.pendingWith && `Pending with ${item.pendingWith}`, item.due && `Due ${formatDate(item.due)}`].filter(Boolean).join(' · '),
  note: item.comment,
  ...rest,
});
const taskRow = (item, rest) => ({
  key: `task-${item.id}`, source: 'Task in this app', title: `Task: ${item.title}`, detail: `Given by ${item.creator}, due ${formatDateTime(item.dueAt)}`, ...rest,
});

/** Says why there is no mail: a 0 can also mean that nothing was read yet. */
function noMail(gmail, what) {
  if (!gmail.connected) return 'No Gmail is connected.';
  if (gmail.error) return 'Gmail could not be read.';
  if (gmail.scanning) return `Nothing found for this person yet. ${gmail.checked} of ${gmail.total} conversations checked.`;
  return `No ${what} were matched to this person.`;
}

/** The same for WhatsApp. */
function noChats(whatsapp, what) {
  if (!whatsapp.configured) return 'WhatsApp is not connected.';
  if (whatsapp.error) return 'WhatsApp could not be read.';
  return `No ${what} were matched to this person.`;
}

function Person({ person, period, gmail, whatsapp }) {
  const { tasks, crm, emails, chats } = person;
  const today = [
    ...tasks.today.map((t) => taskRow(t, { tone: 'wait', badge: 'Due today' })),
    ...crm.today.map((i) => crmRow(i, { tone: 'wait', badge: 'Due today' })),
    ...emails.followUp.map((item, i) => mailRow(item, i, {
      title: `Remind: ${item.subject}`, detail: `${senderOf(item)} has not answered since ${formatDateTime(item.at)}`,
      tone: 'wait', badge: `Waiting ${formatDays(item.days)}`,
    })),
    ...chats.followUp.map((item) => chatRow(item, {
      title: `Remind: ${item.title}`, detail: `${aboutChat(item)}. No answer to our message.`,
      tone: 'wait', badge: `Waiting ${formatDays(item.days)}`,
    })),
  ];
  const lateTasks = tasks.late.map((t) => taskRow(t, { tone: 'bad', badge: 'Late' }));
  const lateCrm = crm.late.map((i) => crmRow(i, { tone: 'bad', badge: `${formatDays(i.daysLate)} late` }));
  const mandates = crm.mandates.map((i) => crmRow(i, {
    title: `Mandate: ${i.company}`, tone: 'wait', badge: i.daysLate === 0 ? 'Ends today' : `Ends in ${formatDays(-i.daysLate)}`,
  }));
  const doneCrm = crm.updated.map((i) => crmRow(i, {
    title: `${UPDATES[i.kind]}: ${dealOf(i)}`,
    detail: [i.status, `${formatDate(i.updatedOn)}, ${i.updatedTime}`].filter(Boolean).join(' · '), tone: 'good', badge: 'Updated',
  }));
  const doneTasks = [
    ...tasks.completed.map((t) => taskRow(t, { tone: 'good', badge: 'Completed' })),
    ...tasks.added.map((t) => taskRow(t, {
      key: `added-${t.id}`, title: `Added to calendar: ${t.title}`,
      detail: `For ${t.assignee}, due ${formatDateTime(t.dueAt)}`, tone: 'good', badge: 'Added',
    })),
  ];
  return (
    <div className="space-y-8">
      <Section title="To do today" hint="Tasks and CRM follow-ups due today, and people to remind by mail or WhatsApp."
        rows={today}
        empty={`Nothing is planned for today.${gmail.scanning ? ' Reminders by mail can still follow: older mail is being checked.' : ''}`} />
      <Section title="Pending in Gmail" hint="Emails not answered: people we know who wrote to us last. From the last 14 days."
        rows={emails.missed.map(missedRow)} empty={noMail(gmail, 'unanswered emails')} />
      <Section title="Pending in WhatsApp" hint="Chats where the last message is theirs. From the last 14 days."
        rows={chats.missed.map((item) => chatRow(item, {
          detail: aboutChat(item), tone: 'bad', badge: item.days > 0 ? `Missed, ${formatDays(item.days)}` : 'Not replied',
        }))} empty={noChats(whatsapp, 'unanswered chats')} />
      <Section title="Pending in CRM" hint="Follow-ups and calls up to 2 weeks late, newest first."
        rows={lateCrm} empty="Nothing in the CRM is late from the last 2 weeks." />
      {lateTasks.length > 0 && <Section title="Pending tasks" hint="Tasks in this app, up to 2 weeks late." rows={lateTasks} />}
      {mandates.length > 0 && <Section title="Mandates ending in CRM" hint="Within the next 30 days." rows={mandates} />}
      <Section title="Done in Gmail" hint={`${period}. Emails replied.`}
        rows={emails.replied.map(repliedRow)} empty={noMail(gmail, 'replies')} />
      <Section title="Done in WhatsApp" hint={`${period}. Chats replied, with our newest answer.`}
        rows={chats.replied.map((item) => chatRow(item, { detail: aboutChat(item), tone: 'good', badge: 'Replied' }))}
        empty={noChats(whatsapp, 'replied chats')} />
      <Section title="Done in CRM" hint={`${period}. Deals, calls, discussions and approvals updated.`}
        rows={doneCrm} empty="No CRM updates in this period." />
      {doneTasks.length > 0 && <Section title="Done tasks" hint={`${period}. Tasks in this app they completed or added.`} rows={doneTasks} />}
    </div>
  );
}

/** The numbers at the top. `open` marks work that still has to be done. */
const COLUMNS = [
  { label: 'To do today', of: (p) => p.tasks.today.length + p.crm.today.length + p.emails.followUp.length + p.chats.followUp.length, open: true },
  { label: 'Pending in Gmail', of: (p) => p.emails.missed.length, color: 'text-danger', open: true },
  { label: 'Pending in WhatsApp', of: (p) => p.chats.missed.length, color: 'text-danger', open: true },
  { label: 'Pending in CRM', of: (p) => p.crm.late.length, color: 'text-danger', open: true },
  { label: 'Pending tasks', of: (p) => p.tasks.late.length, color: 'text-danger', open: true },
  { label: 'Done in Gmail', of: (p) => p.emails.replied.length, color: 'text-done' },
  { label: 'Done in WhatsApp', of: (p) => p.chats.replied.length, color: 'text-done' },
  { label: 'Done in CRM', of: (p) => p.crm.updated.length, color: 'text-done' },
  { label: 'Done tasks', of: (p) => p.tasks.completed.length + p.tasks.added.length, color: 'text-done' },
];

const hasWork = (person) => COLUMNS.some(({ open, of }) => open && of(person) > 0);

const nameOf = (person) => (person.user ? <NameTag user={person.user}>{person.name}</NameTag> : person.name);

/** The team's names from the CRM, with how much each of them updated there. */
function Team({ people, selected, hrefOf, period }) {
  return (
    <nav aria-label="Team">
      <ul className="flex flex-wrap gap-2">
        {people.map(({ key, name, crm }) => (
          <li key={key}>
            <Link to={hrefOf(key)} aria-current={key === selected ? 'true' : undefined}
              className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors ${
                key === selected ? 'border-brand bg-tint text-brand-ink' : 'border-line bg-surface text-muted hover:text-ink'}`}>
              {name}
              <span className="font-medium tabular-nums">{crm.updated.length}<span className="sr-only"> CRM updates</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted">The number is their CRM updates: {period.toLowerCase()}.</p>
    </nav>
  );
}

/** What is done, to do and pending, for one person. Admins choose whose; others see their own. */
export default function ChoresPage() {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const [params, setParams] = useSearchParams();
  const days = params.get('days') === '7' ? '7' : '1';
  const { data, error, reload } = useLoad(`/chores?days=${days}`);
  const refresh = useSubmit(reload);
  const hrefOf = (person) => `/chores?${new URLSearchParams({ days, person })}`;
  const people = data?.people ?? [];
  // Nobody chosen yet: start with yourself, or with the first person who has open work. It stays when more mail comes in.
  const [start, setStart] = useState(null);
  const own = people.find((p) => p.user?.id === user.id);
  const first = own && hasWork(own) ? own : people.find(hasWork) ?? own ?? people[0];
  if (first && !start) setStart(first.key);
  const find = (key) => people.find((p) => p.key === key);
  const person = (isAdmin && find(params.get('person'))) || find(start) || first;
  const period = PERIODS.find((p) => p.value === days).label;
  const gmail = data?.gmail;
  const whatsapp = data?.whatsapp;
  usePolling(reload, Boolean(gmail?.scanning || whatsapp?.configured)); // new chats show up by themselves

  return (
    <>
      <PageHeader title="Chores">
        <div className="flex flex-wrap items-center gap-2">
          <FilterTabs label="Period" value={days} options={PERIODS}
            onChange={(value) => setParams((old) => { old.set('days', value); return old; })} />
          <Button variant="quiet" icon={RefreshCw} busy={refresh.busy} onClick={() => refresh.submit()}>Refresh</Button>
        </div>
      </PageHeader>
      <div className="space-y-5">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{data?.crm.error}</ErrorMessage>
        <ErrorMessage>{gmail?.error && (isAdmin ? gmail.error : 'The shared Gmail could not be read. Ask an admin to check the connection.')}</ErrorMessage>
        <ErrorMessage>{whatsapp?.error}</ErrorMessage>
        {whatsapp?.failed > 0 && (
          <p className="text-sm text-muted">{whatsapp.failed} WhatsApp chats could not be read. They are tried again in a minute.</p>
        )}
        {!data && !error && <Loading />}
        {gmail && !gmail.connected && (
          <p className="rounded-md bg-tint px-4 py-3 text-sm">
            No emails are counted yet. {isAdmin ? (
              <><Link to="/followups" className="font-semibold text-brand-ink underline">Connect the shared Gmail</Link> on the Follow-ups page.</>
            ) : 'An admin has to connect the shared Gmail first.'}
          </p>
        )}
        {gmail?.scanning && (
          <p className="text-sm text-muted">
            {gmail.checked} of {gmail.total} conversations in {gmail.email} are checked so far. The rest follows by itself, and this page updates every minute.
          </p>
        )}
        {data && !person && (
          <Empty icon={CircleCheck} title="Nothing here yet">No tasks, CRM entries or mail were found.</Empty>
        )}
        {isAdmin && person && <Team people={data.people} selected={person.key} hrefOf={hrefOf} period={period} />}
        {person && (
          <>
            <h2 className="text-lg font-semibold">{nameOf(person)}</h2>
            <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-9">
              {COLUMNS.map(({ label, of, color = '' }) => (
                <div key={label} className="flex flex-col-reverse justify-end bg-surface p-3">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className={`text-xl font-semibold tabular-nums ${of(person) ? color : 'text-muted'}`}>{of(person)}</dd>
                </div>
              ))}
            </dl>
            <ChoresSummary key={`${days}-${person.key}`} days={days} person={person.key} />
            <Person key={person.key} person={person} period={period} gmail={gmail} whatsapp={whatsapp} />
          </>
        )}
      </div>
    </>
  );
}
