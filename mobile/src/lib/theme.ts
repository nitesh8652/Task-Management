import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Appearance, useColorScheme } from 'react-native';

// The same values as client/src/index.css.
const light = {
  canvas: '#f5f8ff', surface: '#ffffff', ink: '#0b1c30', muted: '#54698a', line: '#d3dff0', tint: '#eaf1ff',
  brand: '#1f6feb', brandInk: '#1556bf', done: '#0b716c', doneTint: '#dcf5f1',
  danger: '#b92f48', dangerFill: '#c2344d', dangerTint: '#fdecef',
};
export type Colors = typeof light;
const dark: Colors = {
  canvas: '#0b1422', surface: '#121e30', ink: '#e6eefa', muted: '#9db0cb', line: '#293b57', tint: '#1a2d49',
  brand: '#1f6feb', brandInk: '#8ab8ff', done: '#5fd4c8', doneTint: '#12363b',
  danger: '#ff9dab', dangerFill: '#c2344d', dangerTint: '#3c1d2a',
};
export const useIsDark = () => useColorScheme() === 'dark';
export const useColors = () => (useIsDark() ? dark : light);

export const FONT = {
  regular: 'Figtree_400Regular', medium: 'Figtree_500Medium', semibold: 'Figtree_600SemiBold', bold: 'Figtree_700Bold',
};

export type Theme = 'light' | 'dark' | 'system';
const KEY = 'theme';
const listeners = new Set<() => void>();
let theme: Theme = 'system';

function apply(next: Theme) {
  theme = next;
  Appearance.setColorScheme(next === 'system' ? 'unspecified' : next); // also the date picker and keyboard
  listeners.forEach((listener) => listener());
}
export function setTheme(next: Theme) {
  apply(next);
  SecureStore.setItemAsync(KEY, next).catch(() => {}); // else it lasts until the app is closed
}
export async function loadTheme() {
  const saved = await SecureStore.getItemAsync(KEY).catch(() => null);
  if (saved === 'light' || saved === 'dark') apply(saved);
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useTheme = () => useSyncExternalStore(subscribe, () => theme);
