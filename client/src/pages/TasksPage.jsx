import { ChevronLeft, ChevronRight, ClipboardList, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Notice, TaskDialogs } from '../components/TaskDialogs.jsx';
import { TaskItem } from '../components/TaskItem.jsx';
import { Button, Empty, ErrorMessage, inputClass, Loading, PageHeader } from '../components/ui.jsx';
import { useLoad } from '../lib/useLoad.js';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'on_progress', label: 'On progress' },
  { value: 'completed', label: 'Completed' },
];

/** "My tasks" (given to me) and "All tasks" (everyone's) share this page. */
export default function TasksPage({ mine = false }) {
  const [status, setStatus] = useState('');
  const [givenByMe, setGivenByMe] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null); // { type, task }
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (typed.trim() === search) return undefined;
    const timer = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [typed, search]);

  const hideNotice = useCallback(() => setNotice(''), []);

  const query = new URLSearchParams({ scope: mine ? 'mine' : givenByMe ? 'given' : 'all', page });
  if (status) query.set('status', status);
  if (search) query.set('search', search);
  const { data, error, reload } = useLoad(`/tasks?${query}`);

  // Deleting the last task on a page leaves it empty: step back.
  useEffect(() => { if (data && data.page === page && page > data.pages) setPage(data.pages); }, [data, page]);

  const open = (type) => (task) => setDialog({ type, task });
  const close = () => setDialog(null);
  const finish = (message) => { close(); setNotice(message); reload(); };
  const total = data && Object.values(data.counts).reduce((a, b) => a + b, 0);
  const filtered = status || search || givenByMe;

  return (
    <>
      <PageHeader title={mine ? 'My tasks' : 'All tasks'}>
        <Button icon={Plus} onClick={() => open('form')()}>New task</Button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Filter by status" className="flex max-w-full gap-0.5 overflow-x-auto rounded-lg border border-line bg-surface p-1 [scrollbar-width:none]">
          {FILTERS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => { setStatus(value); setPage(1); }}
              className={`h-8 shrink-0 rounded-md px-2 sm:px-3 text-sm font-semibold -outline-offset-2 transition-colors ${
                status === value ? 'bg-tint text-brand-ink' : 'text-muted hover:text-ink'}`}
            >
              {label}
              {data && <span className="ml-1 font-medium sm:ml-1.5 tabular-nums">{value ? data.counts[value] : total}</span>}
            </button>
          ))}
        </div>
        {!mine && (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-brand" checked={givenByMe}
              onChange={(e) => { setGivenByMe(e.target.checked); setPage(1); }} />
            Given by me
          </label>
        )}
        <div className="relative w-full sm:ml-auto sm:w-60">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" aria-label="Search tasks or people" placeholder="Search tasks or people"
            maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClass} pl-9`} />
        </div>
      </div>

      {error && <div className="mb-4"><ErrorMessage onRetry={reload}>{error}</ErrorMessage></div>}
      {!data && !error && <Loading />}
      {data?.items.length === 0 && (
        <Empty icon={ClipboardList}
          title={filtered ? 'No tasks match' : mine ? 'Nothing for you right now' : 'No tasks yet'}>
          {filtered ? 'Try another filter or search.'
            : mine ? 'Tasks that someone gives you appear here.' : 'Create the first one with “New task”.'}
        </Empty>
      )}
      {data?.items.length > 0 && (
        <ul className="space-y-3">
          {data.items.map((task) => (
            <TaskItem key={task.id} task={task} showAssignee={!mine} onChanged={reload}
              onEdit={open('form')} onDelete={open('delete')} onSendNote={open('send')} onReadNotes={open('notes')} />
          ))}
        </ul>
      )}
      {data?.pages > 1 && (
        <nav aria-label="Pages" className="mt-6 flex items-center gap-2 text-sm text-muted">
          <span className="mr-auto tabular-nums">Page {page} of {data.pages}</span>
          <Button variant="quiet" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button variant="quiet" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
            Next<ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}

      <Notice onHide={hideNotice}>{notice}</Notice>
      <TaskDialogs dialog={dialog} onOpen={setDialog} onClose={close} onDone={finish} onChanged={reload} />
    </>
  );
}
