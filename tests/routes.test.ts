import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeMessage } from '../src/shared/types.ts';
import { FakeRedis } from './fakeRedis.ts';

const world = vi.hoisted(() => ({
  context: {} as Record<string, string | undefined>,
  redis: {} as Record<string, unknown>,
  send: null as unknown as (channel: string, msg: unknown) => Promise<void>,
  submit: null as unknown as (o: unknown) => Promise<{ id: string; url: string }>,
  comment: null as unknown as (o: any) => Promise<unknown>,
  flair: null as unknown as (o: any) => Promise<unknown>,
  subscribe: null as unknown as () => Promise<void>,
}));

vi.mock('@devvit/web/server', () => ({
  context: world.context,
  redis: new Proxy({}, { get: (_, k: string) => world.redis[k] }),
  realtime: { send: (c: string, m: unknown) => world.send(c, m) },
  reddit: {
    submitCustomPost: (o: unknown) => world.submit(o),
    submitComment: (o: unknown) => world.comment(o),
    setUserFlair: (o: unknown) => world.flair(o),
    subscribeToCurrentSubreddit: () => world.subscribe(),
    getCurrentSubreddit: async () => ({ name: 'OneLockGame' }),
  },
}));

const { api } = await import('../src/server/routes/api.ts');
const { internal } = await import('../src/server/routes/internal.ts');

let redis: FakeRedis;
let sent: { channel: string; msg: RealtimeMessage }[];
let posts: { title: string }[];
let comments: { id: string; text: string; runAs: string }[];
let flairs: { username: string; text: string }[];

beforeEach(() => {
  redis = new FakeRedis();
  world.redis = redis.db as unknown as Record<string, unknown>;
  sent = [];
  posts = [];
  comments = [];
  flairs = [];
  world.comment = async (o) => void comments.push(o);
  world.flair = async (o) => void flairs.push(o);
  world.subscribe = async () => {};
  world.send = async (channel, msg) => void sent.push({ channel, msg: msg as RealtimeMessage });
  world.submit = async (o) => {
    posts.push(o as { title: string });
    return { id: `t3_p${posts.length}`, url: `https://reddit.com/p${posts.length}` };
  };
  for (const k of Object.keys(world.context)) delete world.context[k];
  Object.assign(world.context, { subredditName: 'OneLockGame', postId: 't3_p1', userId: 't2_me', username: 'me', snoovatar: 'https://i.redd.it/me.png' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const json = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
const init = async () => json(await api.request('/init'));
const guess = async (body: unknown) => json(await api.request('/guess', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const newLock = async () => json(await internal.request('/menu/new-lock', { method: 'POST' }));
/** A code the parrot is not likely to have given away: checked against the board. */
const anyCode = (slots: number, n: number) => Array.from({ length: slots }, (_, i) => (i * 2 + n) % 6);
const secret = async () => {
  const state = JSON.parse(redis.strings.get('lock:t3_p1:state')!);
  return { tumbler: state.tumbler as number, guess: [...redis.hashes.get('lock:t3_p1:codes')!.get(String(state.tumbler))!].map(Number) };
};
const tick = async () => json(await internal.request('/scheduler/daily', { method: 'POST' }));
const install = async () => json(await internal.request('/triggers/app-install', { method: 'POST' }));

describe('a new subreddit', () => {
  it('gets exactly one lock, even if the install is announced three times at once', async () => {
    await Promise.all([install(), install(), install()]);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.title).toContain('Chest #1');
    expect((await init()).body.lock).toMatchObject({ number: 1, status: 'open', guessCount: 0 });
  });

  it('tries again after a failed install', async () => {
    const submit = world.submit;
    world.submit = async () => {
      throw new Error('reddit is down');
    };
    expect((await install()).status).toBe(500);
    world.submit = submit;
    expect((await install()).status).toBe(200);
    expect(posts).toHaveLength(1);
  });

  it('lets a moderator add a chest from the menu', async () => {
    expect((await newLock()).body).toMatchObject({ navigateTo: 'https://reddit.com/p1' });
    world.submit = async () => {
      throw new Error('no');
    };
    expect((await newLock()).body.showToast).toMatch(/couldn't/i);
  });
});

describe('/api/init', () => {
  it('says who you are, as Reddit sees it', async () => {
    await newLock();
    expect((await init()).body).toMatchObject({ viewer: { name: 'me', snoovatarUrl: 'https://i.redd.it/me.png', guessesUsed: 0 }, channel: 'lock_t3_p1', subreddit: 'OneLockGame', newer: null });
    delete world.context.userId;
    expect((await init()).body.viewer).toBeNull();
  });

  it('answers clearly when there is no lock, or no post', async () => {
    expect((await init()).status).toBe(404);
    delete world.context.postId;
    expect((await init()).status).toBe(400);
  });
});

describe('/api/guess', () => {
  it('works, and tells everyone', async () => {
    await newLock();
    const { slots } = (await init()).body.lock.difficulty;
    const { status, body } = await guess({ tumbler: 0, guess: anyCode(slots, 0) });
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, record: { id: 1, player: { name: 'me' } } });
    expect(sent[0]).toMatchObject({ channel: 'lock_t3_p1', msg: { type: 'guess_added', record: { id: 1 } } });
    expect((await init()).body).toMatchObject({ lock: { guessCount: 1 }, viewer: { guessesUsed: 1, streak: { current: 1 } } });
  });

  it('ignores any identity in the body', async () => {
    await newLock();
    const { slots } = (await init()).body.lock.difficulty;
    const { body } = await guess({ tumbler: 0, guess: anyCode(slots, 1), userId: 't2_other', username: 'other', player: { name: 'other' } });
    expect(body.record.player.name).toBe('me');
  });

  it('needs a login', async () => {
    await newLock();
    delete world.context.username;
    expect(await guess({ tumbler: 0, guess: [0, 0, 0, 0] })).toMatchObject({ status: 401, body: { ok: false, code: 'LOGGED_OUT' } });
  });

  it('keeps the guess when the broadcast fails', async () => {
    await newLock();
    world.send = async () => {
      throw new Error('realtime down');
    };
    const { slots } = (await init()).body.lock.difficulty;
    expect((await guess({ tumbler: 0, guess: anyCode(slots, 2) })).body.ok).toBe(true);
    expect((await init()).body.lock.guessCount).toBe(1);
  });

  it('survives rubbish', async () => {
    await newLock();
    for (const body of ['', '{', 'null', '[]', '{"guess":{"length":4}}']) expect((await guess(body)).body).toMatchObject({ ok: false, code: 'MALFORMED' });
  });

  it('reports a Redis outage as a refusal, not a crash', async () => {
    await newLock();
    world.redis = { watch: async () => { throw new Error('redis down'); } };
    expect(await guess({ tumbler: 0, guess: [0, 0, 0, 0] })).toMatchObject({ status: 500, body: { ok: false, code: 'SERVER' } });
  });
});

describe('the daily chest', () => {
  const noon = Date.UTC(2026, 10, 25, 12);
  const at = (ms: number) => vi.setSystemTime(ms);
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('posts itself, once a day, however often the scheduler runs', async () => {
    at(noon + 60_000);
    await tick();
    expect(posts).toHaveLength(1);
    for (const h of [0.2, 5, 12, 20, 23.9]) {
      at(noon + h * 3_600_000);
      await Promise.all([tick(), tick()]);
    }
    expect(posts).toHaveLength(1);
    at(noon + 24 * 3_600_000 + 60_000);
    await Promise.all([tick(), tick(), tick()]);
    expect(posts).toHaveLength(2);
    expect(posts[1]!.title).toContain('Thu, Nov 26');
    // Yesterday's is closed, said so once, and points here.
    expect(JSON.parse(redis.strings.get('lock:t3_p1:state')!).status).toBe('held');
    expect(comments.filter((c) => c.id === 't3_p1')).toHaveLength(1);
    expect((await init()).body).toMatchObject({ newer: 't3_p2', next: null });
  });

  it('makes up for a run that failed', async () => {
    at(noon + 60_000);
    const submit = world.submit;
    world.submit = async () => {
      throw new Error('reddit is down');
    };
    expect((await tick()).status).toBe(500);
    world.submit = submit;
    expect((await tick()).status).toBe(200);
    expect(posts).toHaveLength(1);
  });

  it('adapts the number of locks to how deep the crew got', async () => {
    at(noon + 60_000);
    await tick();
    expect((await init()).body.lock.difficulty.goal).toBe(2);
    for (let i = 0; i < 5; i++) {
      world.context.userId = `t2_${i}`;
      world.context.username = `player${i}`;
      expect((await guess(await secret())).body.ok).toBe(true);
    }
    at(noon + 24 * 3_600_000 + 60_000);
    await tick();
    world.context.postId = 't3_p2';
    const { body } = await init();
    expect(body.lock.difficulty.goal).toBe(4);
    expect(body.crew).toEqual({ record: 5, previous: { number: 1, depth: 5 } });
  });
});

describe('on Reddit', () => {
  const openChest = async () => {
    await newLock();
    for (;;) {
      const r = (await guess(await secret())).body;
      if (r.lock.crackedAt !== null) return r;
    }
  };

  it('announces the chest once, and crowns the Cracker', async () => {
    await openChest();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ id: 't3_p1', runAs: 'APP' });
    expect(comments[0]!.text).toContain('u/me');
    expect(flairs).toMatchObject([{ username: 'me', text: 'Cracker of chest #1' }]);
    // A deeper lock is not another chest.
    expect((await guess(await secret())).body.ok).toBe(true);
    expect(comments).toHaveLength(1);
    expect(flairs).toHaveLength(1);
  });

  it('never loses a guess because a comment or flair failed', async () => {
    world.comment = async () => {
      throw new Error('no');
    };
    world.flair = world.comment;
    expect((await openChest()).ok).toBe(true);
    expect((await init()).body.lock.crackedAt).not.toBeNull();
  });

  it("posts a player's own result once, in their name, without spoilers", async () => {
    await newLock();
    expect((await json(await api.request('/comment', { method: 'POST' }))).body.ok).toBe(false); // has not played
    const s = await secret();
    await guess(s);
    const n = comments.length;
    for (let i = 0; i < 2; i++) expect((await json(await api.request('/comment', { method: 'POST' }))).body.ok).toBe(true);
    const mine = comments.slice(n);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ runAs: 'USER' });
    expect(mine[0]!.text.replace(/\D/g, '')).not.toContain(s.guess.join(''));
    expect((await init()).body.viewer.commented).toBe(true);
  });

  it('lets them try again if Reddit refused the comment', async () => {
    await newLock();
    await guess(await secret());
    const comment = world.comment;
    world.comment = async () => {
      throw new Error('no');
    };
    expect((await json(await api.request('/comment', { method: 'POST' }))).body.ok).toBe(false);
    world.comment = comment;
    expect((await json(await api.request('/comment', { method: 'POST' }))).body.ok).toBe(true);
  });

  it('joins for logged-in players only, and admits failure', async () => {
    expect((await json(await api.request('/join', { method: 'POST' }))).body.ok).toBe(true);
    world.subscribe = async () => {
      throw new Error('no');
    };
    expect((await json(await api.request('/join', { method: 'POST' }))).body.ok).toBe(false);
    delete world.context.userId;
    expect((await api.request('/join', { method: 'POST' })).status).toBe(401);
  });
});
