import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { atTime, dayKey, formatDay, formatTime, formatWeekday, minutesOf, sideBySide } from '../lib/calendar.js';

const HOUR_PX = 48;
const BLOCK_MINUTES = 30; // tasks have a due time but no length
const SNAP_MINUTES = 30;
const DAY_MINUTES = 24 * 60;
const MAX_IN_MONTH_CELL = 3;
const DEFAULT_DUE_MINUTES = 18 * 60;

export const TASK_COLORS = {
  pending: { label: 'Pending', style: 'border-brand bg-tint text-brand-ink' },
  on_progress: { label: 'On progress', style: 'border-brand bg-brand text-white' },
  completed: { label: 'Completed', style: 'border-done bg-done-tint text-done' },
  overdue: { label: 'Overdue', style: 'border-danger bg-danger-tint text-danger' },
};
const colorOf = (task, now) =>
  TASK_COLORS[task.status !== 'completed' && new Date(task.dueAt) < now ? 'overdue' : task.status];

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * One task in any view. `drag` is a ref holding what is being dragged and where it was grabbed.
 * A div, because Firefox does not let people drag a <button>.
 */
function TaskChip({ task, now, drag, onOpen, className, style, children }) {
  const { label, style: color } = colorOf(task, now);
  const time = formatTime(new Date(task.dueAt));
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={task.permissions.manage}
      aria-label={`${task.title}, ${time}, ${label}, for ${task.assignee.name}`}
      title={`${time} ${task.title}\n${label}, for ${task.assignee.name}`}
      onClick={(e) => { e.stopPropagation(); onOpen(task); }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onOpen(task);
      }}
      onDragStart={(e) => {
        drag.current = { task, grabbedAt: e.clientY - e.currentTarget.getBoundingClientRect().top };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', task.title);
      }}
      onDragEnd={() => { drag.current = null; }}
      style={style}
      className={`cursor-pointer truncate rounded-sm border-l-3 px-1.5 text-xs font-semibold hover:brightness-95 ${color} ${className}`}
    >
      {children(time, task.status === 'completed' ? 'line-through' : '')}
    </div>
  );
}

/** Lets an element accept a dragged task. `toDate` turns the drop into the new due date. */
function dropTarget(drag, onMove, toDate) {
  return {
    onDragOver: (e) => { if (drag.current) e.preventDefault(); },
    onDrop: (e) => {
      if (!drag.current) return;
      e.preventDefault();
      const { task, grabbedAt } = drag.current;
      drag.current = null;
      const due = toDate(e, task, grabbedAt);
      if (due.getTime() !== new Date(task.dueAt).getTime()) onMove(task, due);
    },
  };
}

function DayNumber({ day, today, muted, onClick }) {
  return (
    <button
      type="button"
      aria-label={`Open ${formatDay(day)}`}
      aria-current={today ? 'date' : undefined}
      onClick={(e) => { e.stopPropagation(); onClick(day); }}
      className={`grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums ${
        today ? 'bg-brand text-white' : `${muted ? 'text-muted' : 'text-ink'} hover:bg-tint`}`}
    >
      {day.getDate()}
    </button>
  );
}

export function MonthView({ date, days, tasksByDay, onOpen, onCreate, onMove, onOpenDay }) {
  const now = useNow();
  const drag = useRef(null);
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-line">
      <div className="grid grid-cols-7 border-b border-line bg-surface text-center text-xs font-semibold text-muted">
        {days.slice(0, 7).map((d) => <div key={d.getDay()} className="py-2">{formatWeekday(d)}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-px">
        {days.map((day) => {
          const key = dayKey(day);
          const tasks = tasksByDay.get(key) ?? [];
          const shown = tasks.length > MAX_IN_MONTH_CELL ? tasks.slice(0, MAX_IN_MONTH_CELL - 1) : tasks;
          const outside = day.getMonth() !== date.getMonth();
          return (
            <div
              key={key}
              onClick={() => onCreate(atTime(day, DEFAULT_DUE_MINUTES))}
              {...dropTarget(drag, onMove, (e, task) => atTime(day, minutesOf(new Date(task.dueAt))))}
              className={`min-h-24 min-w-0 cursor-pointer space-y-0.5 p-0.5 pb-1.5 sm:min-h-28 sm:p-1 ${outside ? 'bg-canvas' : 'bg-surface'}`}
            >
              <div className="flex justify-center">
                <DayNumber day={day} today={key === dayKey(now)} muted={outside} onClick={onOpenDay} />
              </div>
              {shown.map((task) => (
                <TaskChip key={task.id} task={task} now={now} drag={drag} onOpen={onOpen} className="py-0.5">
                  {(time, strike) => (
                    <>
                      <span className="mr-1 font-normal tabular-nums max-md:hidden">{time}</span>
                      <span className={strike}>{task.title}</span>
                    </>
                  )}
                </TaskChip>
              ))}
              {tasks.length > shown.length && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onOpenDay(day); }}
                  className="w-full truncate rounded-sm px-1.5 py-0.5 text-left text-xs font-semibold text-muted hover:bg-tint"
                >
                  +{tasks.length - shown.length} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const px = (minutes) => (minutes / 60) * HOUR_PX;

/** The time under the pointer, in minutes since midnight, snapped to the grid. */
function minutesAt(e, offset = 0, round = Math.floor) {
  const y = e.clientY - e.currentTarget.getBoundingClientRect().top - offset;
  const minutes = round(((y / HOUR_PX) * 60) / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.min(Math.max(minutes, 0), DAY_MINUTES - SNAP_MINUTES);
}

/** Week and day: one column per day, with 24 hours down the side. */
export function TimeGridView({ days, tasksByDay, onOpen, onCreate, onMove, onOpenDay }) {
  const now = useNow();
  const drag = useRef(null);
  const scroller = useRef(null);
  useLayoutEffect(() => { scroller.current.scrollTop = 7.5 * HOUR_PX; }, []); // start at the working day

  const columns = { gridTemplateColumns: `4.5rem repeat(${days.length}, minmax(0, 1fr))` };
  return (
    <div ref={scroller} className="relative h-[calc(100dvh-13rem)] min-h-96 overflow-auto rounded-lg border border-line bg-surface">
      <div className={days.length > 1 ? 'min-w-160' : ''}>
        <div className="sticky top-0 z-3 grid border-b border-line bg-surface" style={columns}>
          <div />
          {days.map((day) => (
            <div key={dayKey(day)} className="flex flex-col items-center gap-0.5 border-l border-line py-2 text-xs font-semibold text-muted">
              {formatWeekday(day)}
              <DayNumber day={day} today={dayKey(day) === dayKey(now)} onClick={onOpenDay} />
            </div>
          ))}
        </div>
        <div className="grid" style={columns}>
          <div className="relative" style={{ height: px(DAY_MINUTES) }} aria-hidden>
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-xs text-muted tabular-nums" style={{ top: px((i + 1) * 60) }}>
                {formatTime(atTime(days[0], (i + 1) * 60))}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const key = dayKey(day);
            const blocks = sideBySide((tasksByDay.get(key) ?? []).map((task) => {
              const start = Math.min(minutesOf(new Date(task.dueAt)), DAY_MINUTES - BLOCK_MINUTES);
              return { task, start, end: start + BLOCK_MINUTES };
            }));
            return (
              <div
                key={key}
                data-day={key}
                onClick={(e) => onCreate(atTime(day, minutesAt(e)))}
                {...dropTarget(drag, onMove, (e, task, grabbedAt) => atTime(day, minutesAt(e, grabbedAt, Math.round)))}
                className="relative cursor-pointer border-l border-line"
                style={{
                  height: px(DAY_MINUTES),
                  backgroundImage: 'linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)', // hour lines
                  backgroundSize: `100% ${HOUR_PX}px`,
                }}
              >
                {blocks.map(({ task, start, column, columns: count }) => (
                  <TaskChip
                    key={task.id}
                    task={task}
                    now={now}
                    drag={drag}
                    onOpen={onOpen}
                    className="absolute z-1 leading-5.5"
                    style={{
                      top: px(start) + 1,
                      height: px(BLOCK_MINUTES) - 2,
                      left: `calc(${(column / count) * 100}% + 2px)`,
                      width: `calc(${100 / count}% - 4px)`,
                    }}
                  >
                    {(time, strike) => (
                      <>
                        <span className={strike}>{task.title}</span>
                        <span className="ml-1 font-normal tabular-nums">{time}</span>
                      </>
                    )}
                  </TaskChip>
                ))}
                {key === dayKey(now) && (
                  <div className="pointer-events-none absolute inset-x-0 z-2 border-t-2 border-danger" style={{ top: px(minutesOf(now)) }}>
                    <span className="absolute -top-1.5 -left-1 size-2.5 rounded-full bg-danger" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
