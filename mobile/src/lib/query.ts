import { focusManager, keepPreviousData, QueryClient, useQuery } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { api } from './api';

// Coming back to the app loads everything on screen again; in the background nothing is loaded.
AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

/** Loads a GET path. Keeps showing the last answer while the next one loads. every: ms between loads, or false, chosen from the last answer. */
export const useLoad = <T>(path: string, every: number | false | ((data?: T) => number | false) = false) =>
  useQuery({
    queryKey: [path], queryFn: () => api.get<T>(path), placeholderData: keepPreviousData,
    refetchInterval: typeof every === 'function' ? (query) => every(query.state.data as T | undefined) : every,
  });

/** After a change: load again what is on screen, and the rest when it is shown. */
export const reloadAll = () => queryClient.invalidateQueries();
