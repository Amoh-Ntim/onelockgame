import type { Difficulty } from './types.ts';

/** Indexed by UTC weekday, 0 = Sunday. */
const BY_WEEKDAY: readonly Difficulty[] = [
  { slots: 6, symbols: 8, tumblers: 3 },
  { slots: 4, symbols: 6, tumblers: 1 },
  { slots: 4, symbols: 7, tumblers: 1 },
  { slots: 5, symbols: 6, tumblers: 1 },
  { slots: 5, symbols: 7, tumblers: 1 },
  { slots: 5, symbols: 8, tumblers: 2 },
  { slots: 6, symbols: 7, tumblers: 2 },
];

export const GUESSES_PER_DAY = 3;

export const PRACTICE_DIFFICULTY: Difficulty = { slots: 4, symbols: 6, tumblers: 1 };

export function difficultyForWeekday(utcDay: number): Difficulty {
  return BY_WEEKDAY[((utcDay % 7) + 7) % 7]!;
}

export const possibleCodes = (d: Pick<Difficulty, 'slots' | 'symbols'>) => d.symbols ** d.slots;
