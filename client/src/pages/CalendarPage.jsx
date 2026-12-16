import { CalendarPlus, ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KINDS, MonthView, TimeGridView } from '../components/CalendarViews.jsx';
import { EventDialogs, KindSwitch, timeOf } from '../components/EventDialogs.jsx';
import { GoogleSync } from '../components/GoogleSync.jsx';
import { NameTag } from '../components/NameTag.jsx';
import { Notice, TaskDialogs } from '../components/TaskDialogs.jsx';
import { Button, ErrorMessage, IconButton, inputClass, Loading } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { addDays, dayKey, daysOf, formatTitle, groupByDay, parseDay, step, toItems } from '../lib/calendar.js';
import { formatDateTime } from '../lib/format.js';
import { useLoad } from '../lib/useLoad.js';

const VIEWS = { month: 'Month', week: 'Week', day: 'Day' };
const REFRESH_MS = 60_000; // picks up changes made in Google Calendar

function Category({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-4 accent-brand" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export default function CalendarPage() {
  // The view and date live in the address, so reload and the back button work.
  const [params, setParams] = useSearchParams();
  const view = Object.hasOwn(VIEWS, params.get('view')) ? params.get('view') : 'month';
  // The calendar starts today: earlier days stay empty, and an earlier date in the address means today.
  const todayKey = dayKey(new Date());
  const today = useMemo(() => parseDay(todayKey), [todayKey]);
  const dateKey = dayKey(new Date(Math.max(parseDay(params.get('date')), today)));
  const show = (nextView, nextDate) => setParams({ view: nextView, date: dayKey(nextDate) });

  const [scope, setScope] = useState('involved');
  const [creators, setCreators] = useState('all'); // whose events to show: 'all', 'me' or 'none'
  const [dialog, setDialog] = useState(null); // see TaskDialogs and EventDialogs
  const [notice, setNotice] = useState('');
  const [moving, setMoving] = useState(null); // { id, start }: shown at its new time while saving
  const [moveError, setMoveError] = useState(null);
  const backFromGoogle = params.has('connected') || params.has('error');
  const [syncOpen, setSyncOpen] = useState(backFromGoogle);

  const date = useMemo(() => parseDay(dateKey), [dateKey]);
  const days = useMemo(() => daysOf(view, date), [view, date]);
  const isFirst = (view === 'month' ? new Date(date.getFullYear(), date.getMonth(), 1) : days[0]) <= today;
  const from = new Date(Math.max(days[0], today));
  const range = new URLSearchParams({ from: from.toISOString(), to: addDays(days.at(-1), 1).toISOString() });
  const { data, error, reload: reloadTasks } = useLoad(`/tasks/calendar?scope=${scope}&${range}`);
  const google = useLoad(`/google/events?${range}`);
  const reloadEvents = google.reload;
  const reload = useCallback(() => Promise.all([reloadTasks(), reloadEvents()]), [reloadTasks, reloadEvents]);

  // Someone changed a task's event in Google: the server has updated the task, so show it.
  useEffect(() => { if (google.data?.tasksChanged) reloadTasks(); }, [google.data, reloadTasks]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) reload(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [reload]);

  const itemsByDay = useMemo(() => {
    const events = (google.data?.events ?? []).filter((e) => creators === 'all' || (creators === 'me' && e.creator.isMe));
    const items = toItems(data ?? [], events).map((item) => (item.id === moving?.id
      ? { ...item, start: moving.start, end: new Date(moving.start.getTime() + (item.end - item.start)) } : item));
    return groupByDay(items, days.filter((day) => day >= today));
  }, [data, google.data, creators, moving, days, today]);

  // Everyone whose tasks or events are on screen.
  const people = useMemo(() => {
    const all = [...itemsByDay.values()].flat().map(({ task, event }) => (task ?? event).creator)
      .filter((c) => c.colorIndex != null);
    return [...new Map(all.map((c) => [c.colorIndex, c])).values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [itemsByDay]);

  const hideNotice = useCallback(() => setNotice(''), []);
  const close = () => setDialog(null);
  const finish = (message) => { close(); setNotice(message); reload(); };

  async function move(item, start) {
    const { task, event } = item;
    const time = event && timeOf(item, start);
    // Moving an event emails its guests, so let the person check it first.
    if (event?.guests.some((g) => !g.self)) {
      setDialog({ type: 'event-form', event: { ...event, ...time } });
      return;
    }
    setMoving({ id: item.id, start });
    setMoveError(null);
    try {
      if (event) {
        await api.patch(`/google/events/${encodeURIComponent(event.id)}`, { time });
      } else {
        const { title, description, assignee } = task;
        await api.put(`/tasks/${task.id}`, { title, description, dueAt: start.toISOString(), assignedTo: assignee.id });
      }
      setNotice(`Moved to ${item.allDay ? formatTitle('day', start) : formatDateTime(start)}`);
    } catch (err) {
      setMoveError(`“${(task ?? event).title}” was not moved. ${err.message}`);
    }
    await reload();
    setMoving(null);
  }

  // An open task shows its newest state, for example right after its status changed.
  const newest = dialog?.type === 'view' && data?.find((t) => t.id === dialog.task.id);
  const connected = google.data?.connected;
  const newEvent = () => (connected ? setDialog({ type: 'event-form' }) : setSyncOpen(true));
  const kindSwitch = connected && (
    <KindSwitch value={dialog?.type} onChange={(type) => setDialog({ type, dueAt: dialog.dueAt })} />
  );
  const grid = {
    days,
    itemsByDay,
    onOpen: ({ task, event }) => setDialog(task ? { type: 'view', task } : { type: 'event', event }),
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
          <IconButton icon={ChevronLeft} label={`Previous ${view}`} disabled={isFirst} className="disabled:opacity-40" onClick={() => show(view, step(view, date, -1))} />
          <IconButton icon={ChevronRight} label={`Next ${view}`} onClick={() => show(view, step(view, date, 1))} />
        </div>
        <div className="ml-auto flex gap-2 sm:order-2">
          <Button variant="quiet" icon={CalendarPlus} onClick={newEvent}>New event</Button>
          <Button icon={Plus} onClick={() => setDialog({ type: 'form' })}>New task</Button>
        </div>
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
            <option value="involved">Mine and given</option>
            <option value="mine">My tasks</option>
            <option value="given">Given by me</option>
            <option value="all">All tasks</option>
          </select>
        </div>
        <Button variant="quiet" icon={RefreshCw} className="sm:ml-auto" onClick={() => setSyncOpen(true)}>Google sync</Button>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        {connected && (
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <legend className="float-left mr-4 font-semibold">Categories</legend>
            {/* "All" includes your own, so turning it off leaves yours. */}
            <Category label="Events created by you" checked={creators !== 'none'}
              onChange={(on) => setCreators(on ? 'me' : 'none')} />
            <Category label="Events created by all" checked={creators === 'all'}
              onChange={(on) => setCreators(on ? 'all' : 'me')} />
          </fieldset>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
          {people.length > 0 && (
            <ul aria-label="Colour of the person who created it" className="flex flex-wrap items-center gap-1.5">
              <li>Created by</li>
              {people.map((p) => <li key={p.colorIndex}><NameTag user={p} /></li>)}
            </ul>
          )}
          <ul aria-label="Icons" className="flex flex-wrap gap-x-3 gap-y-1">
            {Object.values(KINDS).filter((kind) => connected || kind !== KINDS.event).map(({ label, icon: Icon }) => (
              <li key={label} className="flex items-center gap-1"><Icon className="size-3" aria-hidden />{label}</li>
            ))}
          </ul>
        </div>
      </div>

      {(error || google.error || moveError) && (
        <div className="mb-4 space-y-2">
          <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
          <ErrorMessage onRetry={reloadEvents}>
            {google.error && `Your Google events could not be loaded. ${google.error}`}
          </ErrorMessage>
          <ErrorMessage>{moveError}</ErrorMessage>
        </div>
      )}
      {!data && !error && <Loading />}
      {data && (view === 'month' ? <MonthView date={date} {...grid} /> : <TimeGridView {...grid} />)}

      <Notice onHide={hideNotice}>{notice}</Notice>
      {dialog?.type.startsWith('event') ? (
        <EventDialogs dialog={dialog} formHeader={kindSwitch} onOpen={setDialog} onClose={close}
          onDone={finish} onChanged={reloadEvents} />
      ) : (
        <TaskDialogs dialog={newest ? { ...dialog, task: newest } : dialog} formHeader={kindSwitch}
          onOpen={setDialog} onClose={close} onDone={finish} onChanged={reload} />
      )}
      {syncOpen && (
        <GoogleSync
          signInError={params.get('error')}
          onClose={() => { setSyncOpen(false); reloadEvents(); if (backFromGoogle) show(view, date); }}
        />
      )}
    </>
  );
}
