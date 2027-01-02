import { Building2, Search } from 'lucide-react';
import { useState } from 'react';
import { FilterTabs } from '../components/FilterTabs.jsx';
import { Button, Empty, ErrorMessage, inputClass, Loading, PageHeader } from '../components/ui.jsx';
import { formatDate, formatDays } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';

const PAGE = 25;
const NO_OWNER = 'No owner';
const ownerOf = (company) => company.owner || NO_OWNER;

function timing(daysLate) {
  if (daysLate > 0) return `${formatDays(daysLate)} late`;
  return daysLate === 0 ? 'Today' : `In ${formatDays(-daysLate)}`;
}

function Deal({ deal }) {
  const facts = [deal.status, deal.pendingWith && `Pending with ${deal.pendingWith}`, deal.updatedBy && `Updated by ${deal.updatedBy}`];
  return (
    <li className="py-3">
      <div className="flex flex-wrap justify-between gap-x-6">
        <p className="font-semibold break-words">{deal.with ?? 'Unknown company'}</p>
        <p className="text-muted">
          <span className={`font-semibold tabular-nums ${deal.daysLate > 0 ? 'text-danger' : 'text-ink'}`}>{timing(deal.daysLate)}</span>
          {' · '}{formatDate(deal.due)}
        </p>
      </div>
      <p className="mt-0.5 text-muted">{facts.filter(Boolean).join(' · ')}</p>
      {deal.comment?.trim() && <p className="mt-1 break-words whitespace-pre-line">{deal.comment}</p>}
    </li>
  );
}

function Company({ company, showOwner }) {
  const facts = [
    showOwner && ownerOf(company),
    [company.city, company.state].filter(Boolean).join(', '),
    company.loanTypes,
    company.rating && `Rating ${company.rating}`,
    company.activeStatus,
    company.focusStatus,
    company.spokenOn && `Last discussion ${formatDate(company.spokenOn)}`,
  ].filter(Boolean);
  const late = company.deals.filter((d) => d.daysLate > 0).length;
  return (
    <li className="p-4">
      <p className="font-semibold break-words">{company.name}</p>
      <p className="mt-1 text-sm break-words text-muted">{facts.join(' · ')}</p>
      {company.deals.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="w-fit cursor-pointer font-semibold text-brand-ink">
            {company.deals.length} open {company.deals.length === 1 ? 'deal' : 'deals'}
            {late > 0 && <span className="text-danger">, {late} late</span>}
          </summary>
          <ul className="mt-1 divide-y divide-line">{company.deals.map((deal) => <Deal key={deal.id} deal={deal} />)}</ul>
        </details>
      )}
    </li>
  );
}

/** The borrowers and lenders a person handles in the CRM. Admins can look at everyone's. */
export default function ClientsPage() {
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const { data, error, reload } = useLoad('/clients');
  const [side, setSide] = useState('borrowers');
  const [chosen, setChosen] = useState(null); // null: not chosen yet
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const change = (setter) => (value) => { setter(value); setLimit(PAGE); };

  const all = data ? [...data.borrowers, ...data.lenders] : [];
  const owner = chosen ?? (all.some((c) => c.mine) ? 'mine' : 'all');
  const words = search.trim().toLowerCase();
  const matching = (list) => list.filter((c) => (!isAdmin || owner === 'all' || (owner === 'mine' ? c.mine : `of ${ownerOf(c)}` === owner))
    && (!words || c.name?.toLowerCase().includes(words)));
  const lists = data && { borrowers: matching(data.borrowers), lenders: matching(data.lenders) };
  const shown = lists?.[side] ?? [];
  const owners = [...new Set(all.map(ownerOf))].sort((a, b) => a.localeCompare(b));
  const linked = isAdmin || data?.member;

  return (
    <>
      <PageHeader title={isAdmin ? 'Clients' : 'My clients'} />
      {error && <div className="mb-4"><ErrorMessage onRetry={reload}>{error}</ErrorMessage></div>}
      {!data && !error && <Loading />}
      {data && !data.configured && (
        <p className="rounded-md bg-tint px-4 py-3 text-sm">
          The CRM is not connected yet. Add <code>CRM_MCP_URL</code> to <code>.env</code> and restart the server.
        </p>
      )}
      {data?.configured && !linked && (
        <Empty icon={Building2} title="Your account is not linked to the CRM">
          Log in with your CRM email, or ask an admin to set that email for you under Team.
        </Empty>
      )}
      {data?.configured && linked && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <FilterTabs label="Kind of company" value={side} onChange={change(setSide)} options={[
              { value: 'borrowers', label: 'Borrowers', count: lists.borrowers.length },
              { value: 'lenders', label: 'Lenders', count: lists.lenders.length },
            ]} />
            {isAdmin && (
              <select aria-label="Person" value={owner} onChange={(e) => change(setChosen)(e.target.value)} className={`${inputClass} sm:w-60`}>
                <option value="all">Everyone</option>
                {data.member && <option value="mine">Only mine</option>}
                {owners.map((name) => <option key={name} value={`of ${name}`}>{name}</option>)}
              </select>
            )}
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input type="search" aria-label="Search companies" placeholder="Search companies" value={search}
                onChange={(e) => change(setSearch)(e.target.value)} className={`${inputClass} pl-9`} />
            </div>
          </div>
          {shown.length === 0 && (
            <Empty icon={Building2} title="Nothing here">{words ? 'No company matches this search.' : `The CRM names no ${side} for this person.`}</Empty>
          )}
          {shown.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {shown.slice(0, limit).map((company) => <Company key={company.id} company={company} showOwner={isAdmin} />)}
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
    </>
  );
}
