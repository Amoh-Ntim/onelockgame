import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeHandlers, Transport } from '../src/client/api/transport.ts';
import type { GameEvent } from '../src/client/hooks/gameStore.ts';
import { LockStore } from '../src/client/hooks/useLock.ts';
import { coach, PracticeStore } from '../src/client/practice/practiceEngine.ts';
import type { GuessRecord, InitResponse, LockPublicState, Viewer } from '../src/shared/types.ts';

const viewer: Viewer = { name: 'me', snoovatarUrl: null, guessesUsed: 0, guessesMax: 3, streak: { current: 0, best: 0 } };
const baseLock: LockPublicState = {
  postId: 't3_a', number: 1, difficulty: { slots: 4, symbols: 6, tumblers: 2 }, tumbler: 0, status: 'open', openedAt: 0,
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
    init: vi.fn(async (): Promise<InitResponse> => ({ ...structuredClone(server), serverNow: Date.now(), next: null, channel: 'c' })),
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

  it('opens a tumbler once, then the chest', async () => {
    const t = setup();
    t.store.start();
    await settle();
    const p = { name: 'crew', snoovatarUrl: null };
    t.rt().onMessage({ type: 'guess_added', record: rec(1, 'crew', { tier: 'crack' }) });
    t.rt().onMessage({ type: 'tumbler_cracked', tumbler: 0, player: p, code: [0, 0, 0, 0] });
    t.rt().onMessage({ type: 'tumbler_cracked', tumbler: 0, player: p, code: [0, 0, 0, 0] });
    expect(t.store.getState().lock).toMatchObject({ tumbler: 1, remaining: 1296, revealed: [[0, 0, 0, 0]] });
    for (let i = 0; i < 2; i++)
      t.rt().onMessage({ type: 'chest_cracked', cracker: p, keyClue: null, totalGuesses: 1, crackedAt: 9, codes: [[0, 0, 0, 0], [1, 1, 1, 1]] });
    expect(t.events.map((e) => e.type)).toEqual(['guess', 'tumbler', 'cracked']);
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
    expect(coach(wasted!, [first!])).toContain('Guess 1');
    expect(s.hint()).not.toBeNull();
    expect((await go([3, 1, 4, 1]))?.tier).toBe('crack');
    expect(s.getState().lock?.status).toBe('cracked');
    expect((await s.submit([0, 0, 0, 0])).ok).toBe(false);
  });
});
