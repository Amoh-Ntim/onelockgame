import type { ReactionTier } from './types.ts';

/** Share of the remaining codes a guess ruled out. */
export function eliminationRatio(before: number, after: number): number {
  return before <= 0 ? 0 : 1 - after / before;
}

/** "72%", but never claims 100% while codes remain. */
export function ruledOut(before: number, after: number): string {
  const pct = eliminationRatio(before, after) * 100;
  if (after > 0 && pct > 99) return '99%';
  return `${Math.round(pct)}%`;
}

export function reactionTier(input: {
  before: number;
  after: number;
  wasted: boolean;
  isKeyClue: boolean;
  cracked: boolean;
}): ReactionTier {
  if (input.cracked) return 'crack';
  if (input.wasted) return 'wasted';
  if (input.isKeyClue) return 'keyClue';
  const ratio = eliminationRatio(input.before, input.after);
  if (ratio < 0.3) return 'weak';
  if (ratio <= 0.7) return 'decent';
  return 'strong';
}

/** 0 = nothing known, 1 = one code left. Drives the captain's mood and the weather. */
export function tensionFor(remaining: number, total: number): number {
  if (total <= 1 || remaining <= 1) return remaining <= 1 ? 1 : 0;
  return Math.min(1, Math.max(0, 1 - Math.log(remaining) / Math.log(total)));
}

export type Mood = 'smug' | 'alert' | 'nervous' | 'sweating' | 'panicking';

export const MOODS: readonly { mood: Mood; from: number }[] = [
  { mood: 'smug', from: 0 },
  { mood: 'alert', from: 0.2 },
  { mood: 'nervous', from: 0.5 },
  { mood: 'sweating', from: 0.75 },
  { mood: 'panicking', from: 0.9 },
];

export function moodFor(tension: number): Mood {
  let mood: Mood = 'smug';
  for (const m of MOODS) if (tension >= m.from) mood = m.mood;
  return mood;
}
