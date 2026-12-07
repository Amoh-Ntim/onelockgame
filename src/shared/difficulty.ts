import type { Difficulty } from './types.ts';

/**
 * Indexed by UTC weekday, 0 = Sunday. Harder days mean longer codes and vaguer parrot clues.
 * Simulated: a careful player alone opens a lock within three guesses about 95% of the time on a
 * Monday and 80% on a Sunday; a careless one 60% and 40%.
 */
const BY_WEEKDAY: readonly Omit<Difficulty, 'goal'>[] = [
  { slots: 6, symbols: 8, startCodes: 40 },
  { slots: 4, symbols: 6, startCodes: 12 },
  { slots: 4, symbols: 7, startCodes: 14 },
  { slots: 5, symbols: 6, startCodes: 16 },
  { slots: 5, symbols: 7, startCodes: 20 },
  { slots: 5, symbols: 8, startCodes: 24 },
  { slots: 6, symbols: 7, startCodes: 30 },
];

export const GUESSES_PER_DAY = 3;

/** The very first chest of a new subreddit, when there is no turnout to go by. */
const FIRST_GOAL = 2;
const MAX_GOAL = 12;

/**
 * The captain learns: today's chest has nearly as many locks as the crew managed last time, so it
 * is within reach of a handful of players and still a day's work for a crowd.
 */
export function goalAfter(previousDepth: number | null): number {
  if (previousDepth === null) return FIRST_GOAL;
  return Math.min(MAX_GOAL, Math.max(1, Math.round(previousDepth * 0.8)));
}

export const sizeForWeekday = (utcDay: number) => BY_WEEKDAY[((utcDay % 7) + 7) % 7]!;

export const difficultyFor = (utcDay: number, previousDepth: number | null): Difficulty => ({
  ...sizeForWeekday(utcDay),
  goal: goalAfter(previousDepth),
});

/** Practice starts from nothing, so there is something to learn from. */
export const PRACTICE_DIFFICULTY: Difficulty = { slots: 4, symbols: 6, goal: 1, startCodes: 6 ** 4 };

export const possibleCodes = (d: Pick<Difficulty, 'slots' | 'symbols'>) => d.symbols ** d.slots;

/** Locks past the goal give a little less away each time. */
export function startCodesFor(d: Difficulty, tumbler: number): number {
  const beyond = Math.max(0, tumbler - d.goal + 1);
  return Math.round(d.startCodes * Math.min(4, 1.25 ** beyond));
}
