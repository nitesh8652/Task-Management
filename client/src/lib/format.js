const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatDateTime = (value) => dateTime.format(new Date(value));

/** Google descriptions may contain HTML. Parsing it this way runs no scripts and loads nothing. */
export const plainText = (html) =>
  new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/(p|div|li)>|\n/gi, '\n'), 'text/html').body.textContent.trim();

/** Date -> value for <input type="datetime-local">, in local time. */
export function toLocalInput(value) {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
/** "2026-12-17" or a full timestamp -> date as text, in local time. */
export const formatDate = (value) => date.format(new Date(value.length === 10 ? `${value}T00:00` : value));
export const formatDays = (days) => `${days} ${days === 1 ? 'day' : 'days'}`;
