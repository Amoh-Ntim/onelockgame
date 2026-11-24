import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeMessage } from '../src/shared/types.ts';
import { FakeRedis } from './fakeRedis.ts';

const world = vi.hoisted(() => ({
  context: {} as Record<string, string | undefined>,
  redis: {} as Record<string, unknown>,
  send: null as unknown as (channel: string, msg: unknown) => Promise<void>,
  submit: null as unknown as (o: unknown) => Promise<{ id: string; url: string }>,
}));

vi.mock('@devvit/web/server', () => ({
  context: world.context,
  redis: new Proxy({}, { get: (_, k: string) => world.redis[k] }),
  realtime: { send: (c: string, m: unknown) => world.send(c, m) },
  reddit: { submitCustomPost: (o: unknown) => world.submit(o) },
}));

const { api } = await import('../src/server/routes/api.ts');
const { internal } = await import('../src/server/routes/internal.ts');

let redis: FakeRedis;
let sent: { channel: string; msg: RealtimeMessage }[];
let posts: { title: string }[];

beforeEach(() => {
  redis = new FakeRedis();
  world.redis = redis.db as unknown as Record<string, unknown>;
  sent = [];
  posts = [];
  world.send = async (channel, msg) => void sent.push({ channel, msg: msg as RealtimeMessage });
  world.submit = async (o) => {
    posts.push(o as { title: string });
    return { id: `t3_p${posts.length}`, url: `https://reddit.com/p${posts.length}` };
  };
  for (const k of Object.keys(world.context)) delete world.context[k];
  Object.assign(world.context, { postId: 't3_p1', userId: 't2_me', username: 'me', snoovatar: 'https://i.redd.it/me.png' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const json = async (r: Response) => ({ status: r.status, body: (await r.json()) as any });
const init = async () => json(await api.request('/init'));
const guess = async (body: unknown) => json(await api.request('/guess', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const newLock = async () => json(await internal.request('/menu/new-lock', { method: 'POST' }));
const install = async () => json(await internal.request('/triggers/app-install', { method: 'POST' }));

describe('a new subreddit', () => {
  it('gets exactly one lock, even if the install is announced three times at once', async () => {
    await Promise.all([install(), install(), install()]);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.title).toContain('Lock #1');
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
    expect((await init()).body).toMatchObject({ viewer: { name: 'me', snoovatarUrl: 'https://i.redd.it/me.png', guessesUsed: 0 }, channel: 'lock_t3_p1', next: null });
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
    const { status, body } = await guess({ tumbler: 0, guess: Array(slots).fill(0) });
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, record: { id: 1, player: { name: 'me' } } });
    expect(sent[0]).toMatchObject({ channel: 'lock_t3_p1', msg: { type: 'guess_added', record: { id: 1 } } });
    expect((await init()).body).toMatchObject({ lock: { guessCount: 1 }, viewer: { guessesUsed: 1, streak: { current: 1 } } });
  });

  it('ignores any identity in the body', async () => {
    await newLock();
    const { slots } = (await init()).body.lock.difficulty;
    const { body } = await guess({ tumbler: 0, guess: Array(slots).fill(1), userId: 't2_other', username: 'other', player: { name: 'other' } });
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
    expect((await guess({ tumbler: 0, guess: Array(slots).fill(2) })).body.ok).toBe(true);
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
