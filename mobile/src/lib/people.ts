import { colorOf as sharedColorOf } from '../../../client/src/lib/colors.js';
import type { Person } from './types';

export const colorOf = (person: Person): { label: string; hex: string; text: string } => sharedColorOf(person);

/** First letters of the first and last name: "Nitesh Salian" becomes NS, "Tannu" becomes T. */
export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/);
  return [words[0], ...words.slice(1).slice(-1)].map((word) => [...word][0] ?? '').join('').toUpperCase();
}
