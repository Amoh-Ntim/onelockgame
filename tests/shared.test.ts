import { describe, expect, it } from 'vitest';
import { CandidateSet } from '../src/shared/candidates.ts';
import { difficultyFor, goalAfter, possibleCodes, sizeForWeekday, startCodesFor } from '../src/shared/difficulty.ts';
import { evaluateGuess, findContradiction } from '../src/shared/evaluate.ts';
import { moodFor, reactionTier, tensionFor } from '../src/shared/reactions.ts';
import { resultText } from '../src/shared/result.ts';
import { isCode, openTumbler } from '../src/shared/rules.ts';
import type { GuessRecord, LockPublicState } from '../src/shared/types.ts';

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
  it('follows the weekly table (Mon..Sun)', () => {
    expect([1, 2, 3, 4, 5, 6, 0].map((d) => possibleCodes(sizeForWeekday(d)))).toEqual([1296, 2401, 7776, 16807, 32768, 117649, 262144]);
    const starts = [1, 2, 3, 4, 5, 6, 0].map((d) => sizeForWeekday(d).startCodes);
    expect(starts).toEqual([...starts].sort((x, y) => x - y));
  });

  it('asks for nearly as much as the crew managed last time', () => {
    expect([null, 0, 1, 2, 3, 5, 10, 100].map(goalAfter)).toEqual([2, 1, 1, 2, 2, 4, 8, 12]);
  });

  it('gives a little less away below the goal', () => {
    const d = difficultyFor(1, 2);
    expect(startCodesFor(d, 0)).toBe(12);
    expect(startCodesFor(d, d.goal - 1)).toBe(12);
    expect(startCodesFor(d, d.goal)).toBe(15);
    expect(startCodesFor(d, 99)).toBe(48);
  });
});

describe.each([1, 2, 3, 4, 5, 6, 0])('a new lock, weekday %i', (day) => {
  it('starts within reach, with clues that are true', () => {
    const d = difficultyFor(day, 3);
    for (let i = 0; i < 6; i++) {
      const t = openTumbler(d, 0, (n) => Math.floor(Math.random() * n));
      expect(isCode(t.code, d)).toBe(true);
      expect(t.candidates.has(t.code)).toBe(true);
      expect(t.candidates.count).toBeGreaterThanOrEqual(d.startCodes * 0.6);
      expect(t.candidates.count).toBeLessThanOrEqual(d.startCodes * 1.35);
      const again = new CandidateSet(d);
      for (const c of t.clues) {
        expect(c.feedback).toEqual(evaluateGuess(t.code, c.guess));
        expect(c.feedback.exact).toBeLessThan(d.slots);
        expect(c.before).toBe(again.count);
        again.filter(c.guess, c.feedback);
        expect(c.after).toBe(again.count);
      }
      expect(again.count).toBe(t.candidates.count);
    }
  });
});

it('lets one careful player open a Monday lock most of the time', () => {
  const d = difficultyFor(1, null);
  const rnd = (n: number) => Math.floor(Math.random() * n);
  let won = 0;
  for (let i = 0; i < 200; i++) {
    const { code, candidates } = openTumbler(d, 0, rnd);
    for (let g = 0; g < 3; g++) {
      const guess = candidates.nth(rnd(candidates.count))!;
      const f = evaluateGuess(code, guess);
      if (f.exact === d.slots) {
        won++;
        break;
      }
      candidates.filter(guess, f);
    }
  }
  expect(won).toBeGreaterThan(160);
});

describe('CandidateSet', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('keeps the true code and only consistent codes, weekday %i', (day) => {
    const d = sizeForWeekday(day);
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
  it('names the first piece of evidence that rules a code out', () => {
    const board = [
      { key: 'clue-1', guess: [0, 0, 1, 1], feedback: { exact: 0, close: 0 } },
      { key: 'guess-1', guess: [2, 3, 4, 5], feedback: { exact: 2, close: 0 } },
    ];
    expect(findContradiction([0, 2, 3, 4], board)?.key).toBe('clue-1');
    expect(findContradiction([5, 4, 3, 2], board)?.key).toBe('guess-1');
    expect(findContradiction([2, 3, 2, 3], board)).toBeNull();
  });
});

describe('resultText', () => {
  const lock = { number: 7, tumbler: 1, difficulty: { goal: 3 }, crackedAt: null, cracker: null, keyClue: null } as unknown as LockPublicState;
  const g = (extra: Partial<GuessRecord>) => ({ player: { name: 'me' }, tier: 'decent', wasted: false, remainingBefore: 20, remainingAfter: 5, guess: [5, 4, 3, 2], ...extra }) as GuessRecord;
  it('says what you did and never a code', () => {
    const text = resultText(lock, [g({}), g({ tier: 'crack' })], 'me');
    expect(text).toBe("Captain's Chest #7: I opened 1 lock. My best guess ruled out 75%. The crew has 1 of 3 locks open.");
    expect(text).not.toMatch(/5.?4.?3.?2/);
  });
  it('copes with a day of nothing useful', () => {
    expect(resultText(lock, [g({ wasted: true })], 'me')).toContain("1 guess at the captain's chest");
  });
});
