import { LogIn, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { InstallApp } from '../components/InstallApp.jsx';
import { ThemeSwitch } from '../components/ThemeSwitch.jsx';
import { Button, ErrorMessage, Field } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useSession } from '../lib/session.js';
import { useSubmit } from '../lib/useSubmit.js';

/** Login, or on the very first visit the form that creates the admin. */
export default function LoginPage({ needsSetup }) {
  const { start } = useSession();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const { submit, busy, error } = useSubmit(async () => {
    const { user } = await api.post(needsSetup ? '/auth/setup' : '/auth/login',
      needsSetup ? form : { login: form.email, password: form.password });
    start(user);
  });

  return (
    <main className="flex min-h-dvh flex-col items-center px-4 py-6">
      <div className="w-56 sm:self-end"><ThemeSwitch /></div>
      <div className="my-auto w-full max-w-md py-8 sm:rounded-xl sm:border sm:border-line sm:bg-surface sm:p-8">
        <img src="/favicon.svg" alt="" className="size-11" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">
          {needsSetup ? 'Create the admin account' : 'Log in to your tasks'}
        </h1>
        <p className="mt-2 text-muted">
          {needsSetup
            ? 'You are the first one here. As admin you add the rest of the team.'
            : 'Use your CRM email and password, or the login your admin gave you.'}
        </p>
        <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {needsSetup && (
            <Field label="Name" autoComplete="name" required maxLength={80} value={form.name} onChange={set('name')} />
          )}
          <Field label={needsSetup ? 'Email' : 'Email or name'} type={needsSetup ? 'email' : 'text'} autoComplete="username" required value={form.email} onChange={set('email')} />
          <Field label="Password" type="password" required
            autoComplete={needsSetup ? 'new-password' : 'current-password'}
            minLength={needsSetup ? 8 : undefined}
            hint={needsSetup ? 'At least 8 characters.' : undefined}
            value={form.password} onChange={set('password')} />
          <ErrorMessage>{error}</ErrorMessage>
          <Button type="submit" busy={busy} icon={needsSetup ? UserPlus : LogIn} className="h-11 w-full">
            {needsSetup ? 'Create admin account' : 'Log in'}
          </Button>
        </form>
        <div className="mt-3"><InstallApp /></div>
      </div>
    </main>
  );
}
