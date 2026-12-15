import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MonthView, TASK_COLORS, TimeGridView } from '../components/CalendarViews.jsx';
import { GoogleSync } from '../components/GoogleSync.jsx';
import { Notice, TaskDialogs } from '../components/TaskDialogs.jsx';
import { Button, ErrorMessage, IconButton, inputClass, Loading } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { addDays, dayKey, daysOf, formatTitle, parseDay, step } from '../lib/calendar.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';

const VIEWS = { month: 'Month', week: 'Week', day: 'Day' };

export default function CalendarPage() {
  // The view and date live in the address, so reload and the back button work.
  const [params, setParams] = useSearchParams();
  const view = Object.hasOwn(VIEWS, params.get('view')) ? params.get('view') : 'month';
  const dateKey = dayKey(parseDay(params.get('date')));
  const show = (nextView, nextDate) => setParams({ view: nextView, date: dayKey(nextDate) });

  const [scope, setScope] = useState('mine');
  const [dialog, setDialog] = useState(null); // see TaskDialogs
  const [notice, setNotice] = useState('');
  const [moving, setMoving] = useState(null); // { id, dueAt }: shown at its new time while saving
  const [moveError, setMoveError] = useState(null);
  const backFromGoogle = params.has('connected') || params.has('error');
  const [syncOpen, setSyncOpen] = useState(backFromGoogle);

  const date = useMemo(() => parseDay(dateKey), [dateKey]);
  const days = useMemo(() => daysOf(view, date), [view, date]);
  const query = new URLSearchParams({
    scope, from: days[0].toISOString(), to: addDays(days.at(-1), 1).toISOString(),
  });
  const { data, error, reload } = useLoad(`/tasks/calendar?${query}`);

  const tasksByDay = useMemo(() => {
    const map = new Map();
    const tasks = (data ?? []).map((t) => (t.id === moving?.id ? { ...t, dueAt: moving.dueAt } : t));
    for (const task of tasks.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))) {
      const key = dayKey(new Date(task.dueAt));
      map.set(key, [...(map.get(key) ?? []), task]);
    }
    return map;
  }, [data, moving]);

  const hideNotice = useCallback(() => setNotice(''), []);
  const close = () => setDialog(null);
  const finish = (message) => { close(); setNotice(message); reload(); };

  async function move(task, due) {
    const dueAt = due.toISOString();
    setMoving({ id: task.id, dueAt });
    setMoveError(null);
    try {
      const { title, description, assignee } = task;
      await api.put(`/tasks/${task.id}`, { title, description, dueAt, assignedTo: assignee.id });
      setNotice(`Moved to ${formatDateTime(due)}`);
    } catch (err) {
      setMoveError(`“${task.title}” was not moved. ${err.message}`);
    }
    await reload();
    setMoving(null);
  }

  // An open task shows its newest state, for example right after its status changed.
  const newest = dialog?.type === 'view' && data?.find((t) => t.id === dialog.task.id);
  const grid = {
    days,
    tasksByDay,
    onOpen: (task) => setDialog({ type: 'view', task }),
    onCreate: (dueAt) => setDialog({ type: 'form', dueAt }),
    onMove: move,
    onOpenDay: (day) => show('day', day),
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 aria-live="polite" className="text-xl font-semibold tracking-tight max-sm:w-full sm:order-1 sm:text-2xl">
          {formatTitle(view, date)}
        </h1>
        <Button variant="quiet" onClick={() => show(view, new Date())}>Today</Button>
        <div className="flex">
          <IconButton icon={ChevronLeft} label={`Previous ${view}`} onClick={() => show(view, step(view, date, -1))} />
          <IconButton icon={ChevronRight} label={`Next ${view}`} onClick={() => show(view, step(view, date, 1))} />
        </div>
        <Button icon={Plus} className="ml-auto sm:order-2" onClick={() => setDialog({ type: 'form' })}>New task</Button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Calendar view" className="flex gap-0.5 rounded-lg border border-line bg-surface p-1">
          {Object.entries(VIEWS).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => show(value, date)}
              className={`h-8 rounded-md px-3 text-sm font-semibold transition-colors ${
                view === value ? 'bg-tint text-brand-ink' : 'text-muted hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div>
          <select aria-label="Which tasks to show" value={scope} onChange={(e) => setScope(e.target.value)} className={inputClass}>
            <option value="mine">My tasks</option>
            <option value="given">Given by me</option>
            <option value="all">All tasks</option>
          </select>
        </div>
        <ul aria-label="Colours" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted max-sm:order-last">
          {Object.values(TASK_COLORS).map(({ label, style }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className={`size-3 rounded-sm border ${style}`} aria-hidden />{label}
            </li>
          ))}
        </ul>
        <Button variant="quiet" icon={RefreshCw} className="sm:ml-auto" onClick={() => setSyncOpen(true)}>Google sync</Button>
      </div>

      {(error || moveError) && (
        <div className="mb-4 space-y-2">
          <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
          <ErrorMessage>{moveError}</ErrorMessage>
        </div>
      )}
      {!data && !error && <Loading />}
      {data && (view === 'month' ? <MonthView date={date} {...grid} /> : <TimeGridView {...grid} />)}

      <Notice onHide={hideNotice}>{notice}</Notice>
      <TaskDialogs dialog={newest ? { ...dialog, task: newest } : dialog} onOpen={setDialog} onClose={close}
        onDone={finish} onChanged={reload} />
      {syncOpen && (
        <GoogleSync
          signInError={params.get('error')}
          onClose={() => { setSyncOpen(false); if (backFromGoogle) show(view, date); }}
        />
      )}
    </>
  );
}
