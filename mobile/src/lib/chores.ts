import * as SecureStore from 'expo-secure-store';
import { useState } from 'react';
import type { Person } from './types';

/** What the server sends for the Chores page, see server/src/business/choresService.js. */
export type ChoreComment = { id: number; body: string; createdAt: string; author: Person };
type Entry = {
  ref?: string; key?: string; canComplete?: boolean; comments?: ChoreComment[];
  settled?: { quote: string; chat: string; at: string };
};
export type TaskEntry = Entry & { id: number; title: string; dueAt: string; creator: string };
export type CrmEntry = Entry & {
  id: string; kind: string; company: string | null; lender: string | null; status: string | null; pendingWith: string | null;
  due: string | null; daysLate: number; comment?: string;
};
export type MailEntry = Entry & { id: string; subject: string; link: string; at: string; person: { name: string; email: string } };
export type AnyEntry = TaskEntry | CrmEntry | MailEntry;
export type SettledEntry = (TaskEntry & { type: 'task' }) | (CrmEntry & { type: 'crm' }) | (MailEntry & { type: 'mail' });
export type DoneEntry = (TaskEntry | CrmEntry) & { completedAt: string; completedBy: string };
export type ChorePerson = {
  key: string; name: string; user: Person | null;
  tasks: { today: TaskEntry[]; late: TaskEntry[] };
  crm: { today: CrmEntry[]; late: CrmEntry[]; mandates: CrmEntry[] };
  emails: { missed: MailEntry[] };
  settled: SettledEntry[];
  done: DoneEntry[];
};
export type Chores = {
  crm: { configured: boolean; error: string | null; loadedAt: string | number | null };
  gmail: { connected: boolean; error?: string | null; scanning?: boolean; checked?: number; total?: number; email?: string };
  people: ChorePerson[];
};

type Model = { id: string; name: string; local: boolean };
export type Meeting = { id: string; title: string; allDay: boolean; start: string; link: string | null };
export type SummaryMail = {
  id: string; subject: string; link: string; at: string; days: number; wants?: string | null; reply?: string | null;
  sender: { name: string; email: string; company?: string | null };
};
export type ChoresSummaryData = {
  models: Model[];
  summary: {
    headline: string; pending: string; next: string; isOpen: boolean; createdAt: string; model: Model;
    whatsapp?: { state: string; matched: number; settled: number } | null;
    meetings: { state: 'ok' | 'not_connected' | 'unknown' | 'error'; items: Meeting[] };
    emails: SummaryMail[];
  } | null;
  job: { ahead: number | null; whatsapp?: { done: number; total: number | null } } | null;
  failure: string | null;
};

export const pendingInCrm = (p: ChorePerson) => p.crm.today.length + p.crm.late.length;
export const pendingTasks = (p: ChorePerson) => p.tasks.today.length + p.tasks.late.length;
/** Unanswered mail counts too: the AI's summary lists it. */
export const hasWork = (p: ChorePerson) => p.emails.missed.length > 0 || pendingInCrm(p) > 0 || pendingTasks(p) > 0;

function readHidden(key: string) {
  try {
    const names = JSON.parse(SecureStore.getItem(key) ?? '[]');
    return new Set<string>(Array.isArray(names) ? names : []);
  } catch { return new Set<string>(); }
}

/** Names an admin does not want to see, remembered on this phone. Names, because the keys of the CRM's team can change. */
export function useHiddenNames(userId: number) {
  const key = `chores-hidden-${userId}`;
  const [hidden, setHidden] = useState(() => readHidden(key));
  const hide = (names: Iterable<string>) => {
    const next = new Set(names);
    setHidden(next);
    SecureStore.setItemAsync(key, JSON.stringify([...next])).catch(() => {}); // else it lasts until the app is closed
  };
  return [hidden, hide] as const;
}
