// What a guess does to a lock. Pure: no Redis, no clock, no Reddit. The server, the simulated
// server and the tests all play by this.
import { CandidateSet } from './candidates.ts';
import { startCodesFor } from './difficulty.ts';
import { evaluateGuess } from './evaluate.ts';
import { eliminationRatio, reactionTier } from './reactions.ts';
import type { Clue, Code, Difficulty, GuessRecord, LockPublicState, Player } from './types.ts';

/** A whole number from 0 up to, not including, n. */
export type Picker = (n: number) => number;

export function isCode(value: unknown, d: Difficulty): value is Code {
  return Array.isArray(value) && value.length === d.slots && value.every((s) => Number.isInteger(s) && s >= 0 && s < d.symbols);
}

export type OpenedTumbler = { code: Code; clues: Clue[]; candidates: CandidateSet };

const randomCode = (d: Difficulty, pick: Picker): Code => Array.from({ length: d.slots }, () => pick(d.symbols));

/** A fresh secret, and parrot clues that bring it within reach. */
export function openTumbler(d: Difficulty, tumbler: number, pick: Picker, code = randomCode(d, pick)): OpenedTumbler {
  const target = startCodesFor(d, tumbler);
  let candidates = new CandidateSet(d);
  const clues: Clue[] = [];
  // Keep clues that narrow things down without giving the game away.
  for (let tries = 0; candidates.count > target * 1.35 && tries < 60; tries++) {
    const guess = randomCode(d, pick);
    const feedback = evaluateGuess(code, guess);
    if (feedback.exact === d.slots) continue;
    const narrowed = new CandidateSet(d, new Uint8Array(candidates.bits));
    narrowed.filter(guess, feedback);
    if (narrowed.count < target * 0.6 || narrowed.count === candidates.count) continue;
    clues.push({ guess, feedback, before: candidates.count, after: narrowed.count });
    candidates = narrowed;
  }
  return { code, clues, candidates };
}

/** The opening guess of a day has nothing to beat, so it cannot be the Key Clue; and it must be earned. */
export const KEY_CLUE_MIN = 0.7;

export type Applied = {
  lock: LockPublicState;
  record: GuessRecord;
  /** Set when the guess opened a lock: the one behind it. */
  opened: OpenedTumbler | null;
};

/** Scores `guess`, narrows `candidates` in place, and returns the lock as it is afterwards. */
export function applyGuess(
  lock: LockPublicState,
  code: Code,
  candidates: CandidateSet,
  guess: Code,
  player: Player,
  at: number,
  nextTumbler: (index: number) => OpenedTumbler,
): Applied {
  const before = candidates.count;
  // Judged on what was known before this guess.
  const wasted = !candidates.has(guess);
  const feedback = evaluateGuess(code, guess);
  candidates.filter(guess, feedback);
  const after = candidates.count;
  const cracked = feedback.exact === lock.difficulty.slots;
  const ratio = eliminationRatio(before, after);
  const best = lock.keyClue ? eliminationRatio(lock.keyClue.before, lock.keyClue.after) : 0;
  // Strictly better, so a tie stays with the earlier guess.
  const isKeyClue = !cracked && !wasted && lock.guessCount > 0 && ratio >= KEY_CLUE_MIN && ratio > best;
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
  if (!cracked) return { lock: next, record, opened: null };

  const opened = nextTumbler(lock.tumbler + 1);
  next.revealed = [...lock.revealed, code];
  next.tumbler = lock.tumbler + 1;
  next.clues = opened.clues;
  next.total = next.remaining = opened.candidates.count;
  if (next.tumbler === lock.difficulty.goal) {
    next.crackedAt = at;
    next.cracker = player;
  }
  return { lock: next, record, opened };
}

// ---- evidence ------------------------------------------------------------------

/** One answered code on the board: a player's guess or a parrot clue. */
export type Evidence = { key: string; label: string; guess: Code; feedback: GuessRecord['feedback'] };

/** Everything known about the lock at `tumbler`, oldest first. */
export function evidenceFor(lock: LockPublicState, guesses: GuessRecord[], tumbler = lock.tumbler, beforeId = Infinity): Evidence[] {
  const clues = tumbler === lock.tumbler ? lock.clues : [];
  return [
    ...clues.map((c, i) => ({ key: `clue-${i + 1}`, label: `Parrot clue ${i + 1}`, guess: c.guess, feedback: c.feedback })),
    ...guesses
      .filter((g) => g.tumbler === tumbler && g.id < beforeId)
      .map((g) => ({ key: `guess-${g.id}`, label: `Guess ${g.id}`, guess: g.guess, feedback: g.feedback })),
  ];
}
