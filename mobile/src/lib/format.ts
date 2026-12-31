const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatDateTime = (value: string | Date) => dateTime.format(new Date(value));

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
/** "2026-12-17" or a full timestamp -> date as text, in local time. */
export const formatDate = (value: string) => date.format(new Date(value.length === 10 ? `${value}T00:00` : value));
export const formatDays = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;
