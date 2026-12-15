// Calendar dates in local time. Days are stepped with the Date constructor, not by adding
// 24 hours, so they stay correct when the clocks change.
export const addDays = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
export const atTime = (day, minutes) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
export const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

const pad = (n) => String(n).padStart(2, '0');
/** "2026-12-15": used in the address bar and to group tasks by day. */
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Falls back to today when the text is missing or not a date. */
export function parseDay(key) {
  const match = /^([12]\d{3})-(\d\d)-(\d\d)$/.exec(key ?? '');
  return match ? new Date(Number(match[1]), match[2] - 1, Number(match[3])) : addDays(new Date(), 0);
}

/** 0 = Sunday, 1 = Monday; follows the browser's region where it says. */
const firstWeekday = (() => {
  const locale = new Intl.Locale(navigator.language);
  return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 7) % 7;
})();
const startOfWeek = (d) => addDays(d, -((d.getDay() - firstWeekday + 7) % 7));

/** The days a view shows. A month is padded to whole weeks. */
export function daysOf(view, date) {
  if (view === 'day') return [date];
  const start = startOfWeek(view === 'week' ? date : new Date(date.getFullYear(), date.getMonth(), 1));
  if (view === 'week') return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  const days = [];
  for (let d = start; d < nextMonth || days.length % 7; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The date to show after pressing previous (-1) or next (1). */
export function step(view, date, direction) {
  if (view === 'month') return new Date(date.getFullYear(), date.getMonth() + direction, 1);
  return addDays(date, direction * (view === 'week' ? 7 : 1));
}

const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
export const formatWeekday = (d) => weekday.format(d);
export const formatDay = (d) => fullDay.format(d);
export const formatTime = (d) => time.format(d);
export function formatTitle(view, date) {
  if (view === 'month') return month.format(date);
  if (view === 'day') return fullDay.format(date);
  const days = daysOf('week', date);
  return shortDay.formatRange(days[0], days[6]);
}

/** Places overlapping blocks side by side: adds `column` and `columns` to each { start, end }. */
export function sideBySide(blocks) {
  const placed = [];
  let group = [];
  let groupEnd = 0;
  const closeGroup = () => {
    const columns = Math.max(0, ...group.map((b) => b.column)) + 1;
    placed.push(...group.map((b) => ({ ...b, columns })));
    group = [];
  };
  for (const block of [...blocks].sort((a, b) => a.start - b.start)) {
    if (block.start >= groupEnd) closeGroup();
    const taken = new Set(group.filter((b) => b.end > block.start).map((b) => b.column));
    let column = 0;
    while (taken.has(column)) column++;
    group.push({ ...block, column });
    groupEnd = Math.max(groupEnd, block.end);
  }
  closeGroup();
  return placed;
}
