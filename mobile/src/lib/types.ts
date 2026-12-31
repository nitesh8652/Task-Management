export type Person = { id: number; name: string; colorIndex: number };
export type User = Person & { email: string | null; role: 'admin' | 'employee'; active: boolean };
export type Status = 'pending' | 'on_progress' | 'completed';
export type Task = {
  id: number; title: string; description: string; status: Status;
  dueAt: string; assignedAt: string; completedAt: string | null;
  creator: Person; assignee: Person;
  permissions: { respond: boolean; sendNote: boolean; manage: boolean; readNotes: boolean };
};
export type TaskPage = { items: Task[]; counts: Record<Status, number>; page: number; pages: number };
export type TaskNote = {
  id: number; body: string; readAt: string | null; createdAt: string;
  task: { id: number; title: string }; sender: Person;
};
export type PersonalNote = { id: number; title: string; body: string; updatedAt: string };
