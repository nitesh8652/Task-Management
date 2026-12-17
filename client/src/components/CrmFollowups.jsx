import { CircleCheck, Search } from 'lucide-react';
import { useState } from 'react';
import { formatDate, formatDateTime, formatDays } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';
import { FilterTabs } from './FilterTabs.jsx';
import { Button, Empty, ErrorMessage, inputClass, Loading } from './ui.jsx';

const KINDS = [
  { value: 'active', label: 'Active proposals' },
  { value: 'hold', label: 'On hold' },
  { value: 'call', label: 'Calls' },
  { value: 'mandate', label: 'Mandates ending' },
];
const WHEN = [
  { value: 'missed', label: 'Missed', test: (i) => i.daysLate > 0 },
  { value: 'today', label: 'Due today', test: (i) => i.daysLate === 0 },
  { value: 'week', label: 'Next 7 days', test: (i) => i.daysLate < 0 && i.daysLate >= -7 },
  { value: 'all', label: 'All', test: () => true },
];
const PAGE = 25;
const NO_OWNER = 'No owner';
const ownerOf = (item) => item.owner ?? NO_OWNER;

function timing({ kind, daysLate }) {
  if (kind === 'mandate') return daysLate === 0 ? 'Ends today' : `Ends in ${formatDays(-daysLate)}`;
  if (daysLate > 0) return `${formatDays(daysLate)} late`;
  return daysLate === 0 ? 'Today' : `In ${formatDays(-daysLate)}`;
}

function Item({ item }) {
  const facts = [
    ownerOf(item),
    item.status !== 'On Hold' && item.status,
    item.pendingWith && `Pending with ${item.pendingWith}`,
    item.updatedOn && `${item.kind === 'call' ? 'Last call' : 'Updated'} ${formatDate(item.updatedOn)}`,
  ].filter(Boolean);
  return (
    <li className="flex flex-col gap-2 p-4 sm:flex-row sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className="font-semibold break-words">
          {item.company ?? 'Unknown company'}
          {item.lender && <span className="font-normal text-muted"> with {item.lender}</span>}
        </p>
        <p className="mt-1 text-sm text-muted">{facts.join(' · ')}</p>
        {item.comment?.trim() && (
          <details className="group mt-2 text-sm">
            <summary className="cursor-pointer list-none">
              <span className="line-clamp-2 break-words group-open:hidden">{item.comment}</span>
              <span className="hidden font-semibold text-brand-ink group-open:inline">Show less</span>
            </summary>
            <p className="mt-1 break-words whitespace-pre-line">{item.comment}</p>
          </details>
        )}
      </div>
      <p className="shrink-0 text-sm sm:text-right">
        <span className={`font-semibold tabular-nums ${item.daysLate > 0 ? 'text-danger' : ''}`}>{timing(item)}</span>
        <span className="ml-2 text-muted sm:ml-0 sm:block">{formatDate(item.due)}</span>
      </p>
    </li>
  );
}

/** Planned follow-ups from the CRM. Read only: they are updated in the CRM itself. */
export function CrmFollowups() {
  const { data, error, reload } = useLoad('/followups/crm');
  const [kind, setKind] = useState('active');
  const [when, setWhen] = useState('missed');
  const [owner, setOwner] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const change = (setter) => (value) => { setter(value); setLimit(PAGE); };

  const isMandate = kind === 'mandate'; // these are all still ahead
  const missed = WHEN[0].test;
  const ofKind = (data?.items ?? []).filter((i) => i.kind === kind);
  const owners = [...new Set(ofKind.map(ownerOf))]
    .map((name) => ({ name, missed: ofKind.filter((i) => ownerOf(i) === name && missed(i)).length }))
    .sort((a, b) => b.missed - a.missed || a.name.localeCompare(b.name));
  const activeOwner = owners.some((o) => o.name === owner) ? owner : '';
  const words = search.trim().toLowerCase();
  const matching = ofKind.filter((i) => (!activeOwner || ownerOf(i) === activeOwner)
    && (!words || `${i.company} ${i.lender}`.toLowerCase().includes(words)));
  // Most recently due first: an entry forgotten years ago should not hide yesterday's.
  const shown = matching.filter(isMandate ? () => true : WHEN.find((w) => w.value === when).test)
    .sort((a, b) => Math.abs(a.daysLate) - Math.abs(b.daysLate));

  return (
    <section aria-labelledby="crm-title">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="crm-title" className="text-lg font-semibold">CRM</h2>
        {data?.loadedAt && <p className="text-sm text-muted">Read {formatDateTime(data.loadedAt)}</p>}
      </div>
      {error && <div className="mb-4"><ErrorMessage onRetry={reload}>{error}</ErrorMessage></div>}
      {!data && !error && <Loading />}
      {data && !data.configured && (
        <p className="rounded-md bg-tint px-4 py-3 text-sm">
          The CRM is not connected yet. Add <code>CRM_MCP_URL</code> to <code>.env</code> and restart the server.
        </p>
      )}
      {data?.configured && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <FilterTabs label="Kind of follow-up" value={kind} onChange={change(setKind)}
              options={KINDS.map((k) => ({
                ...k, count: data.items.filter((i) => i.kind === k.value && (k.value === 'mandate' || missed(i))).length,
              }))} />
            {!isMandate && (
              <FilterTabs label="When it is due" value={when} onChange={change(setWhen)}
                options={WHEN.map((w) => ({ ...w, count: matching.filter(w.test).length }))} />
            )}
            <select aria-label="Person" value={activeOwner} onChange={(e) => change(setOwner)(e.target.value)}
              className={`${inputClass} sm:w-60`}>
              <option value="">Everyone</option>
              {owners.map(({ name, missed: count }) => (
                <option key={name} value={name}>{name}{!isMandate && ` (${count} missed)`}</option>
              ))}
            </select>
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input type="search" aria-label="Search companies" placeholder="Search companies" value={search}
                onChange={(e) => change(setSearch)(e.target.value)} className={`${inputClass} pl-9`} />
            </div>
          </div>
          {shown.length === 0 && <Empty icon={CircleCheck} title="Nothing here">No follow-up matches this choice.</Empty>}
          {shown.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {shown.slice(0, limit).map((item) => <Item key={item.id} item={item} />)}
            </ul>
          )}
          {shown.length > limit && (
            <div className="mt-4 flex items-center gap-3 text-sm text-muted">
              <Button variant="quiet" onClick={() => setLimit(limit + PAGE)}>Show more</Button>
              <span className="tabular-nums">{limit} of {shown.length}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
