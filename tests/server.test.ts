import { describe, expect, it } from 'vitest';
import { submitGuess } from '../src/server/core/guesses.ts';
import { channelFor, createLock, readGuesses, readInit, readLock, type UserRef } from '../src/server/core/locks.ts';
import { closingTime, DAY, extendStreak, gameDay, HOUR, liveStreak, NO_STREAK } from '../src/server/core/rules.ts';
import { CandidateSet } from '../src/shared/candidates.ts';
import { evaluateGuess } from '../src/shared/evaluate.ts';
import type { Code, Difficulty, GuessResponse } from '../src/shared/types.ts';
import { type Clash, FakeRedis } from './fakeRedis.ts';

const P = 't3_abc';
const T0 = Date.UTC(2026, 10, 25, 12); // noon UTC
const EASY: Difficulty = { slots: 4, symbols: 6, tumblers: 1 };
const user = (n: number | string): UserRef => ({ id: `t2_${n}`, name: `player${n}`, snoovatarUrl: null });

async function setup(opts: { clash?: Clash; difficulty?: Difficulty; codes?: Code[] } = {}) {
  const redis = new FakeRedis(opts.clash);
  const { db } = redis;
  const flat = (opts.codes ?? [[3, 1, 4, 1]]).flat();
  let i = 0;
  await createLock(db, { postId: P, number: 1, difficulty: opts.difficulty ?? EASY, openedAt: T0, closesAt: T0 + DAY, pick: () => flat[i++]! });
  let clock = T0 + HOUR;
  const guess = (u: UserRef, code: unknown, tumbler: unknown = 0) =>
    submitGuess(db, { postId: P, user: u, body: { tumbler, guess: code }, now: () => clock, backoff: () => 0 });
  return { redis, db, guess, at: (t: number) => (clock = t) };
}

const ok = (r: GuessResponse) => {
  if (!r.ok) throw new Error(`refused: ${r.code}`);
  return r;
};
const codeOf = (r: GuessResponse) => (r.ok ? 'OK' : r.code);

/** Everything the saved lock claims must follow from its guesses. */
async function checkConsistent(db: Awaited<ReturnType<typeof setup>>['db'], code: Code) {
  const lock = (await readLock(db, P))!;
  const guesses = await readGuesses(db, P);
  expect(guesses.map((g) => g.id)).toEqual(guesses.map((_, i) => i + 1));
  expect(lock.guessCount).toBe(guesses.length);
  const set = new CandidateSet(lock.difficulty);
  for (const g of guesses) {
    expect(g.feedback).toEqual(evaluateGuess(code, g.guess));
    expect(g.remainingBefore).toBe(set.count);
    set.filter(g.guess, g.feedback);
    expect(g.remainingAfter).toBe(set.count);
  }
  expect(lock.remaining).toBe(set.count);
  expect(set.has(code)).toBe(true);
  return guesses;
}

describe('a guess', () => {
  it('is scored, saved, counted and broadcast', async () => {
    const t = await setup();
    const { response, broadcast } = await t.guess(user(1), [0, 0, 2, 2]);
    const r = ok(response);
    expect(r.record).toMatchObject({ id: 1, feedback: { exact: 0, close: 0 }, remainingBefore: 1296, remainingAfter: 256, wasted: false, isKeyClue: true });
    expect(r.viewer).toMatchObject({ guessesUsed: 1, guessesMax: 3, streak: { current: 1, best: 1 } });
    expect(broadcast.map((m) => m.type)).toEqual(['guess_added']);
    await checkConsistent(t.db, [3, 1, 4, 1]);
  });

  it('flags a guess that earlier feedback had ruled out', async () => {
    const t = await setup();
    await t.guess(user(1), [0, 0, 2, 2]);
    expect(ok((await t.guess(user(2), [0, 1, 4, 1])).response).record).toMatchObject({ wasted: true, tier: 'wasted', isKeyClue: false });
  });

  it('keeps the Key Clue with the earlier guess on a tie', async () => {
    const t = await setup({ codes: [[5, 5, 5, 5]] });
    ok((await t.guess(user(1), [0, 0, 1, 1])).response); // 1296 -> 256
    const key = (await readLock(t.db, P))!.keyClue!;
    expect(key).toMatchObject({ guessId: 1, before: 1296, after: 256 });
    for (const [n, g] of [[2, [2, 2, 3, 3]], [3, [4, 4, 4, 5]]] as const) ok((await t.guess(user(n), [...g])).response);
    const best = Math.max(...(await readGuesses(t.db, P)).filter((g) => !g.wasted).map((g) => 1 - g.remainingAfter / g.remainingBefore));
    const now = (await readLock(t.db, P))!.keyClue!;
    expect(1 - now.after / now.before).toBe(best);
  });

  it.each([
    ['not a list', 'skull'], ['null', null], ['missing', undefined], ['too short', [1, 2, 3]], ['too long', [1, 2, 3, 4, 5]], ['symbol out of range', [0, 0, 0, 6]],
    ['negative', [0, 0, 0, -1]], ['fraction', [0, 0, 0, 1.5]], ['strings', ['0', '0', '0', '0']], ['NaN', [0, 0, 0, NaN]],
  ])('refuses a malformed code: %s', async (_, code) => {
    const t = await setup();
    expect(codeOf((await t.guess(user(1), code)).response)).toBe('MALFORMED');
    expect(await readGuesses(t.db, P)).toEqual([]);
  });

  it('refuses a body that is not an object', async () => {
    const t = await setup();
    for (const body of [null, 'x', 7, []]) {
      const out = await submitGuess(t.db, { postId: P, user: user(1), body, now: () => T0 + 1 });
      expect(codeOf(out.response)).toBe('MALFORMED');
    }
  });

  it('refuses a fourth guess, a repeat, a stale tumbler and a post without a lock', async () => {
    const t = await setup();
    for (const g of [[0, 0, 0, 0], [0, 0, 0, 1], [0, 0, 0, 2]]) ok((await t.guess(user(1), g)).response);
    expect(codeOf((await t.guess(user(1), [0, 0, 0, 3])).response)).toBe('NO_GUESSES_LEFT');
    expect(codeOf((await t.guess(user(2), [0, 0, 0, 0])).response)).toBe('DUPLICATE');
    expect(codeOf((await t.guess(user(2), [5, 5, 5, 5], 1)).response)).toBe('TUMBLER_MOVED');
    const none = await submitGuess(t.db, { postId: 't3_other', user: user(2), body: { tumbler: 0, guess: [0, 0, 0, 0] }, now: () => T0 });
    expect(codeOf(none.response)).toBe('SERVER');
    // Refusals cost nothing.
    expect((await readInit(t.db, P, user(2), T0 + HOUR))!.init.viewer!.guessesUsed).toBe(0);
  });
});

describe('cracking', () => {
  it('opens tumblers in order, then the chest, then refuses', async () => {
    const t = await setup({ difficulty: { slots: 4, symbols: 6, tumblers: 2 }, codes: [[0, 1, 2, 3], [5, 5, 0, 0]] });
    await t.guess(user(1), [0, 1, 2, 4]);
    const first = await t.guess(user(1), [0, 1, 2, 3]);
    expect(first.broadcast.map((m) => m.type)).toEqual(['guess_added', 'tumbler_cracked']);
    expect(ok(first.response).lock).toMatchObject({ tumbler: 1, status: 'open', remaining: 1296, revealed: [[0, 1, 2, 3]] });
    // The same code may be tried again on the new tumbler.
    ok((await t.guess(user(2), [0, 1, 2, 4], 1)).response);
    const last = await t.guess(user(2), [5, 5, 0, 0], 1);
    expect(last.broadcast.map((m) => m.type)).toEqual(['guess_added', 'chest_cracked']);
    expect(ok(last.response).lock).toMatchObject({ status: 'cracked', cracker: { name: 'player2' }, guessCount: 4, crackedAt: T0 + HOUR });
    expect(codeOf((await t.guess(user(3), [0, 0, 0, 0], 1)).response)).toBe('LOCK_CLOSED');
  });

  it('only one of many simultaneous winners cracks it', async () => {
    const t = await setup();
    const all = await Promise.all(Array.from({ length: 8 }, (_, n) => t.guess(user(n), [3, 1, 4, 1])));
    expect(all.filter((r) => r.response.ok)).toHaveLength(1);
    expect(all.flatMap((r) => r.broadcast).filter((m) => m.type === 'chest_cracked')).toHaveLength(1);
    expect(all.filter((r) => !r.response.ok).every((r) => codeOf(r.response) === 'LOCK_CLOSED')).toBe(true);
  });
});

describe.each<Clash>(['throw', 'empty'])('guesses at the same moment (a clash answers: %s)', (clash) => {
  it('never corrupts the lock', async () => {
    const t = await setup({ clash });
    const codes = Array.from({ length: 10 }, (_, n) => [n % 6, (n + 1) % 6, 5, n % 5]);
    const res = await Promise.all(codes.map((c, n) => t.guess(user(n), c)));
    expect(res.every((r) => r.response.ok)).toBe(true);
    expect(t.redis.clashes).toBeGreaterThan(0);
    expect(await checkConsistent(t.db, [3, 1, 4, 1])).toHaveLength(10);
  });

  it('never lets one player go over three', async () => {
    const t = await setup({ clash });
    const res = await Promise.all(Array.from({ length: 6 }, (_, n) => t.guess(user(1), [n % 6, 0, 0, 0])));
    expect(res.filter((r) => r.response.ok)).toHaveLength(3);
    expect(res.filter((r) => codeOf(r.response) === 'NO_GUESSES_LEFT')).toHaveLength(3);
    await checkConsistent(t.db, [3, 1, 4, 1]);
  });

  it('accepts a given code from one player only', async () => {
    const t = await setup({ clash });
    const res = await Promise.all(Array.from({ length: 5 }, (_, n) => t.guess(user(n), [0, 0, 1, 1])));
    expect(res.filter((r) => r.response.ok)).toHaveLength(1);
    expect(await readGuesses(t.db, P)).toHaveLength(1);
  });
});

describe('a shaky connection', () => {
  it('does not count a guess twice when it was saved but the reply was lost', async () => {
    const t = await setup();
    t.redis.loseNextReply = true;
    expect(ok((await t.guess(user(1), [0, 0, 1, 1])).response).viewer.guessesUsed).toBe(1);
    expect(await readGuesses(t.db, P)).toHaveLength(1);
  });

  it('retries a failed save, and costs nothing if it never works', async () => {
    const t = await setup();
    t.redis.failNext = 2;
    ok((await t.guess(user(1), [0, 0, 1, 1])).response);
    t.redis.failNext = 99;
    expect(codeOf((await t.guess(user(2), [2, 2, 3, 3])).response)).toBe('SERVER');
    expect((await readInit(t.db, P, user(2), T0 + HOUR))!.init.viewer!.guessesUsed).toBe(0);
    expect(await readGuesses(t.db, P)).toHaveLength(1);
  });
});

describe('closing time', () => {
  it('a guess after the deadline is refused and closes the lock', async () => {
    const t = await setup();
    t.at(T0 + DAY);
    const late = await t.guess(user(1), [3, 1, 4, 1]);
    expect(codeOf(late.response)).toBe('LOCK_CLOSED');
    expect(late.broadcast).toEqual([{ type: 'lock_held', codes: [[3, 1, 4, 1]] }]);
    expect((await readLock(t.db, P))!.status).toBe('held');
  });

  it('just looking closes it too, and announces it once', async () => {
    const t = await setup();
    const looks = await Promise.all([1, 2, 3].map((n) => readInit(t.db, P, user(n), T0 + DAY + 5)));
    expect(looks.filter((l) => l!.closed)).toHaveLength(1);
    expect(looks.every((l) => l!.init.lock.status === 'held' && l!.init.lock.revealed.length === 1)).toBe(true);
  });

  it('never closes a cracked lock', async () => {
    const t = await setup();
    await t.guess(user(1), [3, 1, 4, 1]);
    expect((await readInit(t.db, P, null, T0 + 2 * DAY))!.init.lock.status).toBe('cracked');
  });

  it('works out the next reset', () => {
    expect(closingTime(T0)).toBe(T0 + DAY);
    expect(closingTime(T0 - 5 * HOUR)).toBe(T0);
    expect(closingTime(T0 - HOUR)).toBe(T0 + DAY);
  });
});

describe('the secret', () => {
  it('is in nothing the client can see while a tumbler is shut', async () => {
    // Digits that appear nowhere else as a run.
    const t = await setup({ difficulty: { slots: 6, symbols: 8, tumblers: 2 }, codes: [[7, 1, 6, 2, 5, 3], [4, 4, 7, 0, 7, 1]] });
    const g = await t.guess(user(1), [0, 1, 2, 3, 4, 5]);
    const open = await t.guess(user(1), [7, 1, 6, 2, 5, 3]);
    const init = await readInit(t.db, P, user(1), T0 + HOUR);
    const look = (x: unknown) => JSON.stringify(x).replace(/[^0-9]/g, '');
    expect(look(g)).not.toContain('716253');
    for (const seen of [open, init]) expect(look(seen)).not.toContain('447071');
  });
});

describe('streaks', () => {
  const day = gameDay(T0);
  it('count days running from reset to reset', () => {
    // Guessing at 02:00 UTC belongs to the lock that opened the noon before.
    expect(gameDay(T0 + 14 * HOUR)).toBe(day);
    expect(gameDay(T0 + DAY)).toBe(day + 1);
    expect(gameDay(T0 - 60_000)).toBe(day);
  });

  it('grow on consecutive days, restart after a gap, ignore older locks', () => {
    const one = extendStreak(NO_STREAK, 10);
    const two = extendStreak(one, 11);
    expect(two).toEqual({ current: 2, best: 2, lastDay: 11 });
    expect(extendStreak(two, 11)).toBe(two);
    expect(extendStreak(two, 5)).toBe(two);
    expect(extendStreak(two, 13)).toEqual({ current: 1, best: 2, lastDay: 13 });
    expect(liveStreak(two, 12)).toEqual({ current: 2, best: 2 });
    expect(liveStreak(two, 13)).toEqual({ current: 0, best: 2 });
  });

  it('still stand the morning after, while the lock is open', async () => {
    const t = await setup();
    await t.guess(user(1), [0, 0, 0, 0]);
    expect((await readInit(t.db, P, user(1), T0 + 23 * HOUR))!.init.viewer!.streak.current).toBe(1);
  });
});

it('uses a channel name realtime accepts', () => expect(channelFor('t3_1abc')).toBe('lock_t3_1abc'));

it('logged-out visitors can watch', async () => {
  const t = await setup();
  await t.guess(user(1), [0, 0, 0, 0]);
  const { init } = (await readInit(t.db, P, null, T0 + HOUR))!;
  expect(init.viewer).toBeNull();
  expect(init.guesses).toHaveLength(1);
});

it('handles the biggest lock quickly', async () => {
  const t = await setup({ difficulty: { slots: 6, symbols: 8, tumblers: 1 }, codes: [[7, 1, 6, 2, 5, 3]] });
  const t0 = performance.now();
  ok((await t.guess(user(1), [0, 1, 2, 3, 4, 5])).response);
  const ms = performance.now() - t0;
  console.info(`262,144 codes: ${ms.toFixed(0)} ms`);
  expect(ms).toBeLessThan(2000);
});
