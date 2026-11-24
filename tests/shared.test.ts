import { describe, expect, it } from 'vitest';
import { CandidateSet } from '../src/shared/candidates.ts';
import { difficultyForWeekday, possibleCodes } from '../src/shared/difficulty.ts';
import { evaluateGuess, findContradiction } from '../src/shared/evaluate.ts';
import { moodFor, reactionTier, tensionFor } from '../src/shared/reactions.ts';
import type { GuessRecord } from '../src/shared/types.ts';

describe('evaluateGuess', () => {
  it.each([
    [[0, 1, 2, 3], [0, 1, 2, 3], 4, 0],
    [[0, 1, 2, 3], [3, 2, 1, 0], 0, 4],
    [[0, 1, 2, 3], [4, 4, 5, 5], 0, 0],
    // Repeats: a symbol only counts as many times as the code holds it.
    [[0, 0, 1, 1], [0, 0, 0, 0], 2, 0],
    [[0, 1, 1, 2], [1, 1, 0, 1], 1, 2],
    [[0, 1, 2, 2], [2, 2, 2, 0], 1, 2],
  ])('%j vs %j', (code, guess, exact, close) => {
    expect(evaluateGuess(code, guess)).toEqual({ exact, close });
  });
});

describe('difficulty', () => {
  it('matches the weekly table (Mon..Sun)', () => {
    expect([1, 2, 3, 4, 5, 6, 0].map((d) => possibleCodes(difficultyForWeekday(d)))).toEqual([
      1296, 2401, 7776, 16807, 32768, 117649, 262144,
    ]);
    expect([1, 2, 3, 4, 5, 6, 0].map((d) => difficultyForWeekday(d).tumblers)).toEqual([1, 1, 1, 1, 2, 2, 3]);
  });
});

describe('CandidateSet', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('keeps the true code and only consistent codes, weekday %i', (day) => {
    const d = difficultyForWeekday(day);
    const set = new CandidateSet(d);
    expect(set.count).toBe(possibleCodes(d));
    const code = Array.from({ length: d.slots }, (_, i) => (i * 3 + day) % d.symbols);
    const guess = Array.from({ length: d.slots }, (_, i) => i % d.symbols);
    const fb = evaluateGuess(code, guess);
    set.filter(guess, fb);
    expect(set.has(code)).toBe(true);
    expect(set.count).toBeLessThan(set.total);
    expect(evaluateGuess(set.nth(set.count - 1)!, guess)).toEqual(fb);
    expect(set.nth(set.count)).toBeNull();
    expect(new CandidateSet(d, set.bits).count).toBe(set.count);
  });

  it('round-trips indexes', () => {
    const set = new CandidateSet({ slots: 5, symbols: 7 });
    for (const i of [0, 1, 4321, 16806]) expect(set.indexOf(set.codeAt(i))).toBe(i);
  });
});

describe('reactions', () => {
  const base = { before: 100, wasted: false, isKeyClue: false, cracked: false };
  it('uses the plan thresholds', () => {
    expect(reactionTier({ ...base, after: 71 })).toBe('weak');
    expect(reactionTier({ ...base, after: 70 })).toBe('decent');
    expect(reactionTier({ ...base, after: 30 })).toBe('decent');
    expect(reactionTier({ ...base, after: 29 })).toBe('strong');
    expect(reactionTier({ ...base, after: 29, isKeyClue: true })).toBe('keyClue');
    expect(reactionTier({ ...base, after: 100, wasted: true })).toBe('wasted');
    expect(reactionTier({ ...base, after: 1, cracked: true })).toBe('crack');
  });

  it('maps tension to moods', () => {
    expect(tensionFor(1296, 1296)).toBe(0);
    expect(tensionFor(1, 1296)).toBe(1);
    expect(tensionFor(36, 1296)).toBeCloseTo(0.5);
    expect([0, 0.2, 0.5, 0.75, 0.9, 1].map(moodFor)).toEqual([
      'smug', 'alert', 'nervous', 'sweating', 'panicking', 'panicking',
    ]);
  });
});

describe('findContradiction', () => {
  it('names the guess that ruled a wasted guess out', () => {
    const rec = (id: number, guess: number[], exact: number, close: number) =>
      ({ id, tumbler: 0, guess, feedback: { exact, close } }) as GuessRecord;
    const board = [rec(1, [0, 0, 1, 1], 0, 0), rec(2, [2, 3, 4, 5], 2, 0)];
    expect(findContradiction([0, 2, 3, 4], 0, board)?.id).toBe(1);
    expect(findContradiction([2, 3, 2, 3], 0, board)?.id).toBeUndefined();
    expect(findContradiction([0, 2, 3, 4], 1, board)).toBeNull();
  });
});
