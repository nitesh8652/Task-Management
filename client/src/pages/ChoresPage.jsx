import { CircleCheck, DatabaseZap, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChoreRow } from '../components/ChoreRow.jsx';
import { ChoresSummary } from '../components/ChoresSummary.jsx';
import { NameTag } from '../components/NameTag.jsx';
import { Button, Empty, ErrorMessage, Loading, PageHeader } from '../components/ui.jsx';
import { useSession } from '../lib/session.js';
import { formatDate, formatDateTime, formatDays } from '../lib/format.js';
import { useHiddenNames } from '../lib/useHiddenNames.js';
import { useLoad } from '../lib/useLoad.js';
import { usePolling } from '../lib/usePolling.js';
import { useSubmit } from '../lib/useSubmit.js';

const PAGE = 10;

function Section({ title, hint, rows, empty, onChanged }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <section>
      <h2 className="text-lg font-semibold">{title} <span className="font-medium text-muted tabular-nums">{rows.length}</span></h2>
      <p className="mb-3 text-sm text-muted">{hint}</p>
      {rows.length === 0 && <p className="rounded-lg border border-dashed border-line px-4 py-5 text-sm text-muted">{empty}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {rows.slice(0, limit).map(({ key, ...row }) => <ChoreRow key={key} {...row} onChanged={onChanged} />)}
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

const dealOf = (item) => `${item.company ?? 'Unknown company'}${item.lender ? ` with ${item.lender}` : ''}`;
const crmRow = (item, rest) => ({
  key: `crm-${item.id}-${item.due}`,
  item,
  source: 'CRM',
  title: item.kind === 'mandate' ? `Mandate: ${item.company}` : `${item.kind === 'call' ? 'Call' : 'Follow up'}: ${dealOf(item)}`,
  detail: [item.status, item.pendingWith && `Pending with ${item.pendingWith}`, item.due && `Due ${formatDate(item.due)}`].filter(Boolean).join(' · '),
  note: item.comment,
  ...rest,
});
const taskRow = (item, rest) => ({
  key: `task-${item.id}`, item, source: 'Task in this app', title: `Task: ${item.title}`, detail: `Given by ${item.creator}, due ${formatDateTime(item.dueAt)}`, ...rest,
});

const mailRow = (item, rest) => ({
  key: item.key,
  item,
  source: 'Gmail',
  name: item.subject,
  title: (
    <>
      Email: <a href={item.link} target="_blank" rel="noreferrer" title="Open in Gmail"
        className="text-brand-ink underline underline-offset-2 hover:no-underline">{item.subject}</a>
    </>
  ),
  detail: `From ${item.person.name || item.person.email}, ${formatDateTime(item.at)}`,
  ...rest,
});
const ROWS = { crm: crmRow, task: taskRow, mail: mailRow };
const settledRow = (item) => ROWS[item.type](item, { tone: 'whatsapp', badge: 'Settled' });

const doneRow = (item) => (item.kind ? crmRow : taskRow)(item, {
  tone: 'done', badge: 'Completed', note: `Completed by ${item.completedBy}, ${formatDateTime(item.completedAt)}`,
});

function Person({ person, onChanged }) {
  const { tasks, crm, settled, done } = person;
  const openTasks = [
    ...tasks.today.map((t) => taskRow(t, { tone: 'wait', badge: 'Due today' })),
    ...tasks.late.map((t) => taskRow(t, { tone: 'bad', badge: 'Late' })),
  ];
  const openCrm = [
    ...crm.today.map((i) => crmRow(i, { tone: 'wait', badge: 'Due today' })),
    ...crm.late.map((i) => crmRow(i, { tone: 'bad', badge: `${formatDays(i.daysLate)} late` })),
  ];
  const mandates = crm.mandates.map((i) => crmRow(i, {
    tone: 'wait', badge: i.daysLate === 0 ? 'Ends today' : `Ends in ${formatDays(-i.daysLate)}`,
  }));
  return (
    <div className="space-y-8">
      <Section title="Pending in CRM" hint="Follow-ups and calls due today or up to 2 weeks late, newest first."
        rows={openCrm} onChanged={onChanged} empty="Nothing in the CRM is due today or late from the last 2 weeks." />
      {openTasks.length > 0 && <Section title="Pending tasks" hint="Tasks in this app, due today or up to 2 weeks late." rows={openTasks} onChanged={onChanged} />}
      {mandates.length > 0 && <Section title="Mandates ending in CRM" hint="Within the next 30 days." rows={mandates} onChanged={onChanged} />}
      {settled.length > 0 && (
        <Section title="Settled on WhatsApp" rows={settled.map(settledRow)} onChanged={onChanged}
          hint="The AI found these settled in a WhatsApp message, so they are not pending any more. Check the message and put back what is still open." />
      )}
      <Section title="Completed" hint="From the last 45 days, newest first. Completing a CRM entry here does not change the CRM."
        rows={done.map(doneRow)} onChanged={onChanged} empty="Nothing has been marked as completed yet." />
    </div>
  );
}

/** The numbers at the top. */
const COLUMNS = [
  { label: 'Pending in CRM', of: (p) => p.crm.today.length + p.crm.late.length },
  { label: 'Pending tasks', of: (p) => p.tasks.today.length + p.tasks.late.length },
];

/** Unanswered mail counts too: the AI's summary lists it. */
const hasWork = (person) => person.emails.missed.length > 0 || COLUMNS.some(({ of }) => of(person) > 0);

const nameOf = (person) => (person.user ? <NameTag user={person.user}>{person.name}</NameTag> : person.name);

const nameBox = 'inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors';

/** The team's names from the CRM. "Hide members" turns them into switches; hiding only changes this list. */
function Team({ people, selected, hrefOf, hidden, onHide }) {
  const [editing, setEditing] = useState(false);
  const visible = people.filter((p) => !hidden.has(p.name));
  const count = people.length - visible.length;
  const toggle = (name) => onHide(hidden.has(name) ? [...hidden].filter((n) => n !== name) : [...hidden, name]);
  return (
    <nav aria-label="Team">
      <ul className="flex flex-wrap gap-2">
        {(editing ? people : visible).map(({ key, name }) => {
          const isHidden = hidden.has(name);
          const Icon = isHidden ? EyeOff : Eye;
          return (
            <li key={key}>
              {editing ? (
                <button type="button" aria-pressed={isHidden} aria-label={`Hide ${name}`} onClick={() => toggle(name)}
                  className={`${nameBox} border-line bg-surface ${isHidden ? 'text-muted line-through' : 'text-ink'}`}>
                  <Icon className="size-4" aria-hidden />{name}
                </button>
              ) : (
                <Link to={hrefOf(key)} aria-current={key === selected ? 'true' : undefined}
                  className={`${nameBox} ${key === selected ? 'border-brand bg-tint text-brand-ink' : 'border-line bg-surface text-muted hover:text-ink'}`}>
                  {name}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
        {editing ? (
          <>
            <span>Click a name to hide or show it.</span>
            <Button variant="quiet" onClick={() => onHide(people.map((p) => p.name))}>Hide all</Button>
            <Button variant="quiet" onClick={() => onHide([])}>Show all</Button>
            <Button onClick={() => setEditing(false)}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="quiet" icon={EyeOff} onClick={() => setEditing(true)}>Hide members</Button>
            {count > 0 && <span>{count} hidden</span>}
          </>
        )}
      </div>
    </nav>
  );
}

/** What is pending for one person, with the AI's summary first. Admins choose whose; others see their own. */
export default function ChoresPage() {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const [params] = useSearchParams();
  const { data, error, reload, loadFrom } = useLoad('/chores');
  const refresh = useSubmit(reload);
  const refreshCrm = useSubmit(() => loadFrom('/chores?fresh=1'));
  const hrefOf = (person) => `/chores?${new URLSearchParams({ person })}`;
  const people = data?.people ?? [];
  const [hidden, setHidden] = useHiddenNames(user.id);
  const shown = isAdmin ? people.filter((p) => !hidden.has(p.name)) : people;
  // Nobody chosen yet: start with yourself, or with the first person who has open work. It stays when more mail comes in.
  const [start, setStart] = useState(null);
  const own = shown.find((p) => p.user?.id === user.id);
  const first = own && hasWork(own) ? own : shown.find(hasWork) ?? own ?? shown[0] ?? people[0];
  if (first && !start) setStart(first.key);
  const find = (key) => people.find((p) => p.key === key);
  const person = (isAdmin && find(params.get('person'))) || find(start) || first;
  const gmail = data?.gmail;
  usePolling(reload, Boolean(gmail?.scanning));

  return (
    <>
      <PageHeader title="Chores">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="quiet" icon={RefreshCw} busy={refresh.busy} onClick={() => refresh.submit()}>Refresh</Button>
          {data?.crm.configured && (
            <Button variant="quiet" icon={DatabaseZap} busy={refreshCrm.busy} onClick={() => refreshCrm.submit()}>Refresh CRM data</Button>
          )}
        </div>
      </PageHeader>
      <div className="space-y-5">
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        <ErrorMessage>{data?.crm.error}</ErrorMessage>
        <ErrorMessage>{gmail?.error && (isAdmin ? gmail.error : 'The shared Gmail could not be read. Ask an admin to check the connection.')}</ErrorMessage>
        {!data && !error && <Loading />}
        {data?.crm.loadedAt && <p className="text-sm text-muted">CRM read at {formatDateTime(data.crm.loadedAt)}</p>}
        {gmail && !gmail.connected && (
          <p className="rounded-md bg-tint px-4 py-3 text-sm">
            No emails are counted yet. {isAdmin ? (
              <><Link to="/connections" className="font-semibold text-brand-ink underline">Connect the shared Gmail</Link> under Connections.</>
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
        {isAdmin && person && <Team people={people} selected={person.key} hrefOf={hrefOf} hidden={hidden} onHide={setHidden} />}
        {person && (
          <>
            <h2 className="text-lg font-semibold">{nameOf(person)}</h2>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line">
              {COLUMNS.map(({ label, of }) => (
                <div key={label} className="flex flex-col-reverse justify-end bg-surface p-3">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className={`text-xl font-semibold tabular-nums ${of(person) ? 'text-danger' : 'text-muted'}`}>{of(person)}</dd>
                </div>
              ))}
            </dl>
            <ChoresSummary key={`summary-${person.key}`} person={person.key} onWritten={reload} />
            <Person key={person.key} person={person} onChanged={reload} />
          </>
        )}
      </div>
    </>
  );
}
