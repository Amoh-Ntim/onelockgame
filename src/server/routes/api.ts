import { context, realtime, redis } from '@devvit/web/server';
import { Hono } from 'hono';
import type { RealtimeMessage } from '../../shared/types.ts';
import { refuse, submitGuess } from '../core/guesses.ts';
import { channelFor, readInit, type UserRef } from '../core/locks.ts';

export const api = new Hono();

/** Who is asking, according to Reddit. Never taken from the request body. */
function currentUser(): UserRef | null {
  const { userId, username, snoovatar } = context;
  return userId && username ? { id: userId, name: username, snoovatarUrl: snoovatar ?? null } : null;
}

/** The guess is already saved by now, so a broadcast that fails must not fail the request. */
async function broadcast(postId: string, messages: RealtimeMessage[]) {
  for (const m of messages) {
    try {
      await realtime.send(channelFor(postId), m);
    } catch (err) {
      console.error('realtime send failed', m.type, err);
    }
  }
}

api.get('/init', async (c) => {
  const { postId } = context;
  if (!postId) return c.json({ message: 'Not opened from a post.' }, 400);
  const found = await readInit(redis, postId, currentUser(), Date.now());
  if (!found) return c.json({ message: 'This post has no lock.' }, 404);
  if (found.closed) await broadcast(postId, [{ type: 'lock_held', codes: found.init.lock.revealed }]);
  return c.json(found.init);
});

api.post('/guess', async (c) => {
  const { postId } = context;
  const user = currentUser();
  if (!postId) return c.json(refuse('SERVER'), 400);
  if (!user) return c.json(refuse('LOGGED_OUT'), 401);
  try {
    const body: unknown = await c.req.json().catch(() => null);
    const out = await submitGuess(redis, { postId, user, body, now: Date.now });
    await broadcast(postId, out.broadcast);
    return c.json(out.response);
  } catch (err) {
    console.error('guess failed', err);
    return c.json(refuse('SERVER'), 500);
  }
});
