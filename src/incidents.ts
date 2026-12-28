import type { Result } from './check.ts';

export type Track = { fails: number; passes: number; open: boolean };
export type Change = 'opened' | 'resolved' | null;
export const START: Track = { fails: 0, passes: 0, open: false };

// One bad check is often a blip, so it takes several in a row to open or close an incident.
export const TO_OPEN = 3;
export const TO_CLOSE = 2;

export function step(track: Track, state: Result['state']): { track: Track; change: Change } {
  // "unknown" says nothing about the site, so it must not count either way.
  if (state === 'unknown') return { track, change: null };
  const next: Track = state === 'down'
    ? { ...track, fails: track.fails + 1, passes: 0 }
    : { ...track, fails: 0, passes: track.passes + 1 };
  if (!next.open && next.fails >= TO_OPEN) return { track: { ...next, open: true }, change: 'opened' };
  if (next.open && next.passes >= TO_CLOSE) return { track: { ...next, open: false }, change: 'resolved' };
  return { track: next, change: null };
}
