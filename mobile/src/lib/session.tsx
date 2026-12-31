import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, setSignedOutHandler, setToken } from './api';
import { unregisterPhone } from './push';
import { queryClient } from './query';
import type { User } from './types';

const KEY = 'session';
type Login = { user: User; token: string };
type State = { user: User | null | undefined; token: string | null; error: string | null };
type Session = State & { retry: () => void; start: (login: Login) => Promise<void>; logout: () => Promise<void> };

const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;
/** Only below the login. */
export const useUser = () => useSession().user!;

/** user: undefined = still checking, null = logged out */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ user: undefined, token: null, error: null });

  const forget = useCallback(async () => {
    setToken(null);
    setState({ user: null, token: null, error: null });
    queryClient.clear(); // the next person on this phone must not see this one's data
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
  }, []);

  const start = useCallback(async ({ user, token }: Login) => {
    await SecureStore.setItemAsync(KEY, token);
    setToken(token);
    setState({ user, token, error: null });
  }, []);

  const check = useCallback(async () => {
    setState({ user: undefined, token: null, error: null });
    const token = await SecureStore.getItemAsync(KEY).catch(() => null);
    if (!token) { await forget(); return; }
    setToken(token);
    try {
      const { user } = await api.get<{ user: User }>('/auth/me');
      setState({ user, token, error: null });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await forget();
      else setState({ user: undefined, token: null, error: (err as Error).message });
    }
  }, [forget]);

  useEffect(() => {
    setSignedOutHandler(forget);
    check();
  }, [check, forget]);

  const session = useMemo(() => ({
    ...state,
    retry: check,
    start,
    logout: async () => { await unregisterPhone(); await forget(); },
  }), [state, check, start, forget]);
  return <SessionContext value={session}>{children}</SessionContext>;
}
