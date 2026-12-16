import { CalendarDays, Circle, CircleAlert, CircleCheckBig, LoaderCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addDays, atTime, dayKey, formatDay, formatTime, formatWeekday, formatWhen, minutesOf, sideBySide } from '../lib/calendar.js';
import { personStyle } from '../lib/colors.js';

const HOUR_PX = 48;
const BLOCK_MINUTES = 30; // shortest block; tasks have a due time but no length
const SNAP_MINUTES = 30;
const DAY_MINUTES = 24 * 60;
const MAX_IN_MONTH_CELL = 3;
const DEFAULT_DUE_MINUTES = 18 * 60;

/** The colour of an item says who created it; its icon says what it is. */
export const KINDS = {
  pending: { label: 'Pending', icon: Circle },
  on_progress: { label: 'On progress', icon: LoaderCircle },
  completed: { label: 'Completed', icon: CircleCheckBig },
  overdue: { label: 'Overdue', icon: CircleAlert },
  event: { label: 'Google event', icon: CalendarDays },
};
const kindOf = (task, now) =>
  KINDS[task.status !== 'completed' && new Date(task.dueAt) < now ? 'overdue' : task.status];

/** The words and icon for a task or a Google event. */
function describe({ task, event, start, end, allDay }, now) {
  if (task) {
    const { label, icon } = kindOf(task, now);
    return {
      title: task.title, icon, struck: task.status === 'completed', canMove: task.permissions.manage,
      detail: `${formatTime(start)}, ${label}, for ${task.assignee.name}, created by ${task.creator.name}`,
    };
  }
  return {
    title: event.title, icon: KINDS.event.icon, struck: event.myResponse === 'declined', canMove: event.canEdit,
    detail: `${formatWhen({ start, end, allDay })}, ${KINDS.event.label}${event.creator.name ? `, created by ${event.creator.name}` : ''}`,
  };
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * One task or Google event in any view. `drag` is a ref holding what is being dragged and where it
 * was grabbed; without it the item cannot be moved.
 * A div, because Firefox does not let people drag a <button>.
 */
function ItemChip({ item, now, drag, onOpen, className, style, children }) {
  const { title, detail, struck, canMove, icon: Icon } = describe(item, now);
  const color = personStyle((item.task ?? item.event).creator);
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={Boolean(drag) && canMove}
      aria-label={`${title}, ${detail}`}
      title={`${title}\n${detail}`}
      onClick={(e) => { e.stopPropagation(); onOpen(item); }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onOpen(item);
      }}
      onDragStart={(e) => {
        drag.current = { item, grabbedAt: e.clientY - e.currentTarget.getBoundingClientRect().top };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', title);
      }}
      onDragEnd={() => { if (drag) drag.current = null; }}
      style={{ ...color, ...style }}
      className={`cursor-pointer truncate rounded-sm px-1.5 text-xs font-semibold hover:underline ${color ? '' : 'bg-event-tint text-event'} ${className}`}
    >
      <Icon className="mr-1 inline size-3 align-[-0.125em]" aria-hidden />
      {children(item.allDay ? '' : formatTime(item.start), <span className={struck ? 'line-through' : ''}>{title}</span>)}
    </div>
  );
}

/** Lets an element accept a dragged item. `toDate` turns the drop into its new start. */
function dropTarget(drag, onMove, toDate) {
  return {
    onDragOver: (e) => { if (drag.current) e.preventDefault(); },
    onDrop: (e) => {
      if (!drag.current) return;
      e.preventDefault();
      const { item, grabbedAt } = drag.current;
      drag.current = null;
      const start = toDate(e, item, grabbedAt);
      if (start.getTime() !== item.start.getTime()) onMove(item, start);
    },
  };
}

const isPast = (day, now) => day < addDays(now, 0);

function DayNumber({ day, now, muted, onClick }) {
  const today = dayKey(day) === dayKey(now);
  const past = isPast(day, now);
  return (
    <button
      type="button"
      disabled={past}
      aria-label={`Open ${formatDay(day)}`}
      aria-current={today ? 'date' : undefined}
      onClick={(e) => { e.stopPropagation(); onClick(day); }}
      className={`grid size-7 place-items-center rounded-full text-xs font-semibold tabular-nums ${
        today ? 'bg-brand text-white' : `${muted || past ? 'text-muted' : 'text-ink'} ${past ? 'opacity-60' : 'hover:bg-tint'}`}`}
    >
      {day.getDate()}
    </button>
  );
}

/** Days before today stay empty and cannot be used. */
export function MonthView({ date, days, itemsByDay, onOpen, onCreate, onMove, onOpenDay }) {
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
          const items = itemsByDay.get(key) ?? [];
          const shown = items.length > MAX_IN_MONTH_CELL ? items.slice(0, MAX_IN_MONTH_CELL - 1) : items;
          const outside = day.getMonth() !== date.getMonth();
          const past = isPast(day, now);
          return (
            <div
              key={key}
              {...(!past && {
                onClick: () => onCreate(atTime(day, DEFAULT_DUE_MINUTES)),
                ...dropTarget(drag, onMove, (e, item) => atTime(day, minutesOf(item.start))),
              })}
              className={`min-h-24 min-w-0 space-y-0.5 p-0.5 pb-1.5 sm:min-h-28 sm:p-1 ${past ? '' : 'cursor-pointer'} ${
                outside || past ? 'bg-canvas' : 'bg-surface'}`}
            >
              <div className="flex justify-center">
                <DayNumber day={day} now={now} muted={outside} onClick={onOpenDay} />
              </div>
              {shown.map((item) => {
                const startsHere = dayKey(item.start) === key;
                return (
                  <ItemChip key={item.id} item={item} now={now} drag={startsHere ? drag : undefined} onOpen={onOpen} className="py-0.5">
                    {(time, title) => (
                      <>
                        {time && startsHere && <span className="mr-1 font-normal tabular-nums max-md:hidden">{time}</span>}
                        {title}
                      </>
                    )}
                  </ItemChip>
                );
              })}
              {items.length > shown.length && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onOpenDay(day); }}
                  className="w-full truncate rounded-sm px-1.5 py-0.5 text-left text-xs font-semibold text-muted hover:bg-tint"
                >
                  +{items.length - shown.length} more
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

/** The part of an item that falls on this day, in minutes since midnight. */
function blockOn(day, item) {
  const start = item.start < day ? 0 : Math.min(minutesOf(item.start), DAY_MINUTES - BLOCK_MINUTES);
  const end = item.end >= addDays(day, 1) ? DAY_MINUTES : minutesOf(item.end);
  return { item, start, end: Math.max(end, start + BLOCK_MINUTES) };
}

/** Week and day: one column per day, with 24 hours down the side and all-day events on top. */
export function TimeGridView({ days, itemsByDay, onOpen, onCreate, onMove, onOpenDay }) {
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
              <DayNumber day={day} now={now} onClick={onOpenDay} />
              <div className="w-full space-y-0.5 px-0.5">
                {(itemsByDay.get(dayKey(day)) ?? []).filter((item) => item.allDay).map((item) => (
                  <ItemChip key={item.id} item={item} now={now} onOpen={onOpen} className="py-0.5 text-left">
                    {(time, title) => title}
                  </ItemChip>
                ))}
              </div>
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
            const past = isPast(day, now);
            const blocks = sideBySide((itemsByDay.get(key) ?? []).filter((item) => !item.allDay)
              .map((item) => blockOn(day, item)));
            return (
              <div
                key={key}
                data-day={key}
                {...(!past && {
                  onClick: (e) => onCreate(atTime(day, minutesAt(e))),
                  ...dropTarget(drag, onMove, (e, item, grabbedAt) => atTime(day, minutesAt(e, grabbedAt, Math.round))),
                })}
                className={`relative border-l border-line ${past ? 'bg-canvas' : 'cursor-pointer'}`}
                style={{
                  height: px(DAY_MINUTES),
                  backgroundImage: 'linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)', // hour lines
                  backgroundSize: `100% ${HOUR_PX}px`,
                }}
              >
                {blocks.map(({ item, start, end, column, columns: count }) => (
                  <ItemChip
                    key={item.id}
                    item={item}
                    now={now}
                    drag={item.start >= day ? drag : undefined}
                    onOpen={onOpen}
                    className="absolute z-1 leading-5.5"
                    style={{
                      top: px(start) + 1,
                      height: px(end - start) - 2,
                      left: `calc(${(column / count) * 100}% + 2px)`,
                      width: `calc(${100 / count}% - 4px)`,
                    }}
                  >
                    {(time, title) => <>{title}<span className="ml-1 font-normal tabular-nums">{time}</span></>}
                  </ItemChip>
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
