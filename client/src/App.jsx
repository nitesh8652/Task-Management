import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Sidebar } from './components/Sidebar.jsx';
import { ErrorMessage, Loading } from './components/ui.jsx';
import { api, setSignedOutHandler } from './lib/api.js';
import { SessionContext } from './lib/session.js';
import { useLoad } from './lib/useLoad.js';
import CalendarPage from './pages/CalendarPage.jsx';
import ClientsPage from './pages/ClientsPage.jsx';
import ChoresPage from './pages/ChoresPage.jsx';
import ConnectionsPage from './pages/ConnectionsPage.jsx';
import FollowupsPage from './pages/FollowupsPage.jsx';
import InboxPage from './pages/InboxPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotesPage from './pages/NotesPage.jsx';
import TasksPage from './pages/TasksPage.jsx';
import TeamPage from './pages/TeamPage.jsx';

const INBOX_CHECK_MS = 30_000;

function SignedIn({ user }) {
  const { data, reload } = useLoad('/inbox/unread');
  const { pathname } = useLocation();
  useEffect(() => { reload(); }, [pathname, reload]);
  useEffect(() => {
    const timer = setInterval(() => document.hidden || reload(), INBOX_CHECK_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <>
      <Sidebar unread={data?.unread ?? 0} />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
          <Routes>
            <Route path="/" element={<TasksPage key="mine" mine />} />
            <Route path="/all" element={<TasksPage key="all" />} />
            <Route path="/inbox" element={<InboxPage onRead={reload} />} />
            <Route path="/followups" element={<FollowupsPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/chores" element={<ChoresPage />} />
            {user.role === 'admin' && <Route path="/team" element={<TeamPage />} />}
            <Route path="/connections" element={<ConnectionsPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </>
  );
}

export default function App() {
  // user: undefined = still checking, null = logged out
  const [state, setState] = useState({ user: undefined, needsSetup: false, error: null });

  const check = useCallback(async () => {
    setState({ user: undefined, needsSetup: false, error: null });
    try {
      const { needsSetup } = await api.get('/auth/status');
      const me = needsSetup ? null : await api.get('/auth/me').catch(() => null);
      setState({ user: me?.user ?? null, needsSetup, error: null });
    } catch (err) {
      setState({ user: undefined, needsSetup: false, error: err.message });
    }
  }, []);

  useEffect(() => {
    setSignedOutHandler(() => setState((s) => ({ ...s, user: null })));
    check();
  }, [check]);

  const session = useMemo(() => ({
    user: state.user,
    start: (user) => setState({ user, needsSetup: false, error: null }),
    logout: async () => {
      await api.post('/auth/logout').catch(() => {});
      setState((s) => ({ ...s, user: null }));
    },
  }), [state.user]);

  if (state.error) {
    return <div className="mx-auto max-w-md px-4 py-24"><ErrorMessage onRetry={check}>{state.error}</ErrorMessage></div>;
  }
  if (state.user === undefined) return <Loading />;
  return (
    <SessionContext value={session}>
      {state.user ? <SignedIn user={state.user} /> : <LoginPage needsSetup={state.needsSetup} />}
    </SessionContext>
  );
}
