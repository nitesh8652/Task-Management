import { BellRing, Building2, CalendarDays, ChevronsUpDown, ClipboardCheck, Inbox, KeyRound, LayoutList, ListChecks, LogOut, Menu, NotebookPen, Plug, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { colorOf } from '../lib/colors.js';
import { useSession } from '../lib/session.js';
import { Avatar } from './Avatar.jsx';
import { ChangePassword } from './ChangePassword.jsx';
import { InstallApp } from './InstallApp.jsx';
import { NameTag } from './NameTag.jsx';
import { ThemeSwitch } from './ThemeSwitch.jsx';
import { IconButton } from './ui.jsx';

const LINKS = [
  { to: '/', label: 'My tasks', icon: ListChecks },
  { to: '/all', label: 'All tasks', icon: LayoutList },
  { to: '/chores', label: 'Chores', icon: ClipboardCheck },
  { to: '/clients', label: 'Clients', icon: Building2 },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/followups', label: 'Follow-ups', icon: BellRing },
  { to: '/notes', label: 'My notes', icon: NotebookPen },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/connections', label: 'Connections', icon: Plug },
];
const ADMIN_LINKS = [{ to: '/team', label: 'Team', icon: Users }];

function Brand() {
  return (
    <div className="flex items-center gap-2.5 text-lg font-bold">
      <img src="/favicon.svg" alt="" className="size-7" />Tasks
    </div>
  );
}

function UnreadBadge({ unread }) {
  if (!unread) return null;
  return (
    <span className="rounded-full bg-brand px-1.5 text-xs leading-5 font-semibold text-white tabular-nums">
      {unread}<span className="sr-only"> unread</span>
    </span>
  );
}

function Links({ links, unread, onNavigate }) {
  return links.map(({ to, label, icon: Icon }) => (
    <NavLink
      key={to}
      to={to}
      end
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex h-10 shrink-0 items-center gap-3 rounded-md px-3 text-sm font-semibold transition-colors -outline-offset-2 ${
          isActive ? 'bg-tint text-brand-ink' : 'text-muted hover:bg-canvas hover:text-ink'}`}
    >
      <Icon className="size-4.5" aria-hidden />
      <span className="flex-1">{label}</span>
      {to === '/inbox' && <UnreadBadge unread={unread} />}
    </NavLink>
  ));
}

function UserMenu() {
  const { user, logout } = useSession();
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.key === 'Escape' || (e.type === 'pointerdown' && !ref.current.contains(e.target))) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const item = 'flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium hover:bg-tint';
  return (
    <div ref={ref} className="relative">
      {open && (
        <div className="absolute inset-x-0 bottom-full z-20 mb-2 rounded-lg border border-line bg-surface p-1.5 shadow-lg">
          <p className="px-3 py-2 text-xs text-muted">Your colour: {colorOf(user).label}</p>
          <button type="button" className={item} onClick={() => { setOpen(false); setChangingPassword(true); }}>
            <KeyRound className="size-4 text-muted" aria-hidden /> Change password
          </button>
          <button type="button" className={item} onClick={logout}>
            <LogOut className="size-4 text-muted" aria-hidden /> Log out
          </button>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-tint"
      >
        <Avatar user={user} className="size-9" />
        <span className="min-w-0 flex-1">
          <NameTag user={user} className="inline-block max-w-full truncate align-top text-sm" />
          <span className="mt-0.5 block truncate text-xs text-muted">{user.email ?? 'No email'}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden />
      </button>
      {changingPassword && <ChangePassword onClose={() => setChangingPassword(false)} />}
    </div>
  );
}

function SidebarContent({ unread, onNavigate }) {
  const { user } = useSession();
  return (
    <>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
        <Links links={LINKS} unread={unread} onNavigate={onNavigate} />
        {user.role === 'admin' && (
          <>
            <p className="mt-4 border-t border-line px-3 pt-4 pb-1 text-xs font-medium text-muted">Admin</p>
            <Links links={ADMIN_LINKS} onNavigate={onNavigate} />
          </>
        )}
      </nav>
      <div className="space-y-3 p-3">
        <InstallApp />
        <ThemeSwitch />
        <UserMenu />
      </div>
    </>
  );
}

/** Small screens: the same sidebar in a native dialog that slides over the page. */
function Drawer({ unread, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Menu"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-line bg-surface text-ink"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-14 shrink-0 items-center justify-between pr-2 pl-5">
          <Brand />
          <IconButton icon={X} label="Close menu" onClick={onClose} />
        </div>
        <SidebarContent unread={unread} onNavigate={onClose} />
      </div>
    </dialog>
  );
}

export function Sidebar({ unread }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-10 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <div className="px-5 pt-6 pb-4"><Brand /></div>
        <SidebarContent unread={unread} />
      </aside>
      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-line bg-surface px-2 lg:hidden">
        <button type="button" aria-label="Open menu" onClick={() => setDrawerOpen(true)}
          className="flex h-10 items-center gap-1.5 rounded-md px-2.5 text-muted hover:bg-tint hover:text-brand-ink">
          <Menu className="size-5" aria-hidden />
          <UnreadBadge unread={unread} />
        </button>
        <Brand />
      </header>
      {drawerOpen && <Drawer unread={unread} onClose={() => setDrawerOpen(false)} />}
    </>
  );
}
