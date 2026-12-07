import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeHandlers, Transport } from '../src/client/api/transport.ts';
import type { GameEvent } from '../src/client/hooks/gameStore.ts';
import { LockStore } from '../src/client/hooks/useLock.ts';
import { coach, PracticeStore } from '../src/client/practice/practiceEngine.ts';
import { evidenceFor } from '../src/shared/rules.ts';
import type { GuessRecord, InitResponse, LockPublicState, Viewer } from '../src/shared/types.ts';

const viewer: Viewer = { name: 'me', snoovatarUrl: null, guessesUsed: 0, guessesMax: 3, streak: { current: 0, best: 0 }, commented: false };
const baseLock: LockPublicState = {
  postId: 't3_a', number: 1, difficulty: { slots: 4, symbols: 6, goal: 2, startCodes: 12 }, tumbler: 0, clues: [], status: 'open', openedAt: 0,
  closesAt: Date.now() + 1e7, crackedAt: null, total: 1296, remaining: 1296, guessCount: 0, cracker: null, keyClue: null, revealed: [],
};
const rec = (id: number, name = 'crew', extra: Partial<GuessRecord> = {}): GuessRecord => ({
  id, tumbler: 0, guess: [0, 1, 2, id % 6], feedback: { exact: 1, close: 1 }, player: { name, snoovatarUrl: null }, at: id,
  remainingBefore: 1300 - id, remainingAfter: 1299 - id, tier: 'weak', wasted: false, isKeyClue: false, ...extra,
});

function setup() {
  const server = { lock: baseLock, guesses: [] as GuessRecord[], viewer };
  let rt!: RealtimeHandlers;
  const transport = {
    init: vi.fn(async (): Promise<InitResponse> => ({ ...structuredClone(server), serverNow: Date.now(), next: null, channel: 'c', crew: { record: 0, previous: null }, subreddit: null, newer: null })),
    comment: vi.fn(async () => true),
    join: vi.fn(async () => true),
    guess: vi.fn<Transport['guess']>(),
    connect: (_: string, h: RealtimeHandlers) => {
      rt = h;
      h.onConnect();
      return () => {};
    },
  };
  const store = new LockStore(transport);
  const events: GameEvent[] = [];
  store.onEvent((e) => events.push(e));
  const ids = () => store.getState().guesses.map((g) => g.id);
  return { server, transport, store, events, ids, rt: () => rt };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} }));
afterEach(() => vi.unstubAllGlobals());

describe('LockStore', () => {
  it('appends live guesses once each, however often they arrive', async () => {
    const t = setup();
    t.store.start();
    await settle();
    t.rt().onMessage({ type: 'guess_added', record: rec(1) });
    t.rt().onMessage({ type: 'guess_added', record: rec(1) });
    t.rt().onMessage({ type: 'guess_added', record: rec(2, 'crew', { isKeyClue: true, tier: 'keyClue' }) });
    expect(t.ids()).toEqual([1, 2]);
    expect(t.store.getState().lock).toMatchObject({ remaining: 1297, guessCount: 2, keyClue: { guessId: 2 } });
    expect(t.events.map((e) => e.type)).toEqual(['guess', 'guess']);
    t.store.stop();
  });

  it('refetches when a message was missed', async () => {
    const t = setup();
    t.store.start();
    await settle();
    t.rt().onMessage({ type: 'guess_added', record: rec(1) });
    t.server.guesses = [rec(1), rec(2), rec(3)];
    t.server.lock = { ...baseLock, guessCount: 3, remaining: 1296 };
    t.rt().onMessage({ type: 'guess_added', record: rec(3) });
    await settle();
    expect(t.ids()).toEqual([1, 2, 3]);
    t.store.stop();
  });

  it('keeps the world still during a reveal, then plays everything in order', async () => {
    const t = setup();
    t.store.start();
    await settle();
    const mine = rec(2, 'me');
    t.transport.guess.mockResolvedValue({ ok: true, record: mine, lock: { ...baseLock, guessCount: 2, remaining: 1297 }, viewer: { ...viewer, guessesUsed: 1 } });
    await t.store.submit(mine.guess);
    for (const r of [rec(1), mine, rec(3)]) t.rt().onMessage({ type: 'guess_added', record: r });
    expect(t.ids()).toEqual([]);
    expect(t.store.getState().viewer?.guessesUsed).toBe(0);
    t.store.release();
    expect(t.ids()).toEqual([1, 2, 3]);
    expect(t.store.getState().viewer?.guessesUsed).toBe(1);
    expect(t.events.map((e) => e.type === 'guess' && e.mine)).toEqual([false, true, false]);
    t.store.stop();
  });

  it('opens a lock once, then the chest, and keeps going', async () => {
    const t = setup();
    t.store.start();
    await settle();
    const p = { name: 'crew', snoovatarUrl: null };
    const clue = { guess: [1, 1, 1, 1], feedback: { exact: 1, close: 0 }, before: 1296, after: 14 };
    const crack = (tumbler: number, crackedAt: number | null) =>
      t.rt().onMessage({ type: 'tumbler_cracked', tumbler, player: p, code: [0, 0, 0, tumbler], next: { clues: [clue], total: 14 }, crackedAt });
    t.rt().onMessage({ type: 'guess_added', record: rec(1, 'crew', { tier: 'crack' }) });
    crack(0, null);
    crack(0, null);
    expect(t.store.getState().lock).toMatchObject({ tumbler: 1, remaining: 14, total: 14, clues: [clue], revealed: [[0, 0, 0, 0]], crackedAt: null });
    t.rt().onMessage({ type: 'guess_added', record: rec(2, 'crew', { tier: 'crack', tumbler: 1 }) });
    crack(1, 99);
    expect(t.store.getState().lock).toMatchObject({ tumbler: 2, status: 'open', crackedAt: 99, cracker: { name: 'crew' } });
    t.rt().onMessage({ type: 'guess_added', record: rec(3, 'crew', { tier: 'crack', tumbler: 2 }) });
    crack(2, null);
    expect(t.events.map((e) => e.type)).toEqual(['guess', 'tumbler', 'guess', 'cracked', 'guess', 'tumbler']);
    expect(t.store.getState().lock?.crackedAt).toBe(99);
    for (let i = 0; i < 2; i++) t.rt().onMessage({ type: 'lock_closed', status: 'cracked', codes: [[0, 0, 0, 0]] });
    expect(t.events.map((e) => e.type).slice(6)).toEqual(['closed']);
    expect(t.store.getState().lock?.status).toBe('cracked');
    t.store.stop();
  });

  it('judges a winning guess against the lock it opened', async () => {
    const t = setup();
    t.server.lock = { ...baseLock, total: 15, remaining: 3 };
    t.store.start();
    await settle();
    const mine = rec(1, 'me', { tier: 'crack', remainingAfter: 1 });
    t.transport.guess.mockResolvedValue({ ok: true, record: mine, lock: { ...baseLock, guessCount: 1, tumbler: 1, total: 12, remaining: 12 }, viewer });
    await t.store.submit(mine.guess);
    t.store.release();
    expect(t.events[0]).toMatchObject({ type: 'guess', total: 15, remaining: 1 });
    expect(t.events[1]).toMatchObject({ type: 'tumbler', mine: true });
    t.store.stop();
  });

  it('remembers that the result was posted, and not when it failed', async () => {
    const t = setup();
    t.store.start();
    await settle();
    t.transport.comment.mockResolvedValueOnce(false);
    expect(await t.store.comment()).toBe(false);
    expect(t.store.getState().viewer?.commented).toBe(false);
    expect(await t.store.comment()).toBe(true);
    expect(t.store.getState().viewer?.commented).toBe(true);
    t.store.stop();
  });

  it('shows an error when the first load fails, and recovers on retry', async () => {
    const t = setup();
    t.transport.init.mockRejectedValueOnce(new Error('down'));
    t.store.start();
    await settle();
    expect(t.store.getState().phase).toBe('error');
    t.store.retry();
    await settle();
    expect(t.store.getState().phase).toBe('ready');
    t.store.stop();
  });

  it('lets go of the board when a guess is refused', async () => {
    const t = setup();
    t.store.start();
    await settle();
    t.transport.guess.mockResolvedValue({ ok: false, code: 'DUPLICATE', message: 'taken' });
    await t.store.submit([0, 0, 0, 0]);
    t.store.release();
    t.rt().onMessage({ type: 'guess_added', record: rec(1) });
    expect(t.ids()).toEqual([1]);
    t.store.stop();
  });
});

describe('PracticeStore', () => {
  it('never loses the real code, flags wasted guesses, and opens', async () => {
    const s = new PracticeStore();
    s.reset([3, 1, 4, 1]);
    const go = async (g: number[]) => {
      const r = await s.submit(g);
      s.release();
      return r.ok ? r.record : null;
    };
    const first = await go([0, 0, 2, 2]);
    expect(first).toMatchObject({ feedback: { exact: 0, close: 0 }, wasted: false });
    const wasted = await go([0, 1, 4, 1]);
    expect(wasted?.wasted).toBe(true);
    expect(coach(wasted!, evidenceFor(s.getState().lock!, [first!]))).toContain('Guess 1');
    expect(s.hint()).not.toBeNull();
    expect((await go([3, 1, 4, 1]))?.tier).toBe('crack');
    expect(s.getState().lock?.status).toBe('cracked');
    expect((await s.submit([0, 0, 0, 0])).ok).toBe(false);
  });
});
