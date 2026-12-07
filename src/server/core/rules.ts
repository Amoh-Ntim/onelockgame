// Days and streaks. The rules of the lock itself are in shared/rules.ts.

// ---- the clock ---------------------------------------------------------------

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** New locks open at 12:00 UTC. */
export const RESET_HOUR_UTC = 12;

/**
 * Days run from reset to reset, not midnight to midnight, so a lock and everyone who guesses on it
 * share one day. The five minutes forgive a reset job that fires slightly early.
 */
export const gameDay = (at: number) => Math.floor((at - RESET_HOUR_UTC * HOUR + 5 * 60_000) / DAY);

/** When a lock opened at `now` closes: the next reset, or the one after if that is very soon. */
export function closingTime(now: number): number {
  const reset = Math.floor(now / DAY) * DAY + RESET_HOUR_UTC * HOUR;
  const at = reset > now ? reset : reset + DAY;
  return at - now < 2 * HOUR ? at + DAY : at;
}

// ---- streaks -----------------------------------------------------------------

export type Streak = { current: number; best: number; lastDay: number };
export const NO_STREAK: Streak = { current: 0, best: 0, lastDay: -1 };

/** Taking part counts, winning does not. Playing an older lock changes nothing. */
export function extendStreak(s: Streak, day: number): Streak {
  if (day <= s.lastDay) return s;
  const current = day === s.lastDay + 1 ? s.current + 1 : 1;
  return { current, best: Math.max(s.best, current), lastDay: day };
}

/** The streak as it stands on `day`: gone if a whole day was missed. */
export const liveStreak = (s: Streak, day: number) => ({ current: s.lastDay >= day - 1 ? s.current : 0, best: s.best });
