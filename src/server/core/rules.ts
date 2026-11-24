// What a guess does to a lock. Pure: no Redis, no clock, no Reddit.
import { CandidateSet } from '../../shared/candidates.ts';
import { evaluateGuess } from '../../shared/evaluate.ts';
import { eliminationRatio, reactionTier } from '../../shared/reactions.ts';
import type { Code, Difficulty, GuessRecord, LockPublicState, Player } from '../../shared/types.ts';

export function isCode(value: unknown, d: Difficulty): value is Code {
  return Array.isArray(value) && value.length === d.slots && value.every((s) => Number.isInteger(s) && s >= 0 && s < d.symbols);
}

export type Applied = { lock: LockPublicState; record: GuessRecord };

/** Scores `guess`, narrows `candidates` in place, and returns the lock as it is afterwards. */
export function applyGuess(lock: LockPublicState, code: Code, candidates: CandidateSet, guess: Code, player: Player, at: number): Applied {
  const { slots, tumblers } = lock.difficulty;
  const before = candidates.count;
  // Judged on what was known before this guess.
  const wasted = !candidates.has(guess);
  const feedback = evaluateGuess(code, guess);
  candidates.filter(guess, feedback);
  const after = candidates.count;
  const cracked = feedback.exact === slots;
  const best = lock.keyClue ? eliminationRatio(lock.keyClue.before, lock.keyClue.after) : 0;
  // Strictly better, so a tie stays with the earlier guess.
  const isKeyClue = !cracked && !wasted && eliminationRatio(before, after) > best;
  const record: GuessRecord = {
    id: lock.guessCount + 1,
    tumbler: lock.tumbler,
    guess,
    feedback,
    player,
    at,
    remainingBefore: before,
    remainingAfter: after,
    tier: reactionTier({ before, after, wasted, isKeyClue, cracked }),
    wasted,
    isKeyClue,
  };
  const next: LockPublicState = {
    ...lock,
    remaining: after,
    guessCount: record.id,
    keyClue: isKeyClue ? { guessId: record.id, player, before, after } : lock.keyClue,
  };
  if (cracked) {
    next.revealed = [...lock.revealed, code];
    if (lock.tumbler + 1 < tumblers) {
      next.tumbler = lock.tumbler + 1;
      next.remaining = lock.total;
    } else {
      next.status = 'cracked';
      next.crackedAt = at;
      next.cracker = player;
    }
  }
  return { lock: next, record };
}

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
