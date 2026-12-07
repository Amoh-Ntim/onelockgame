import { context, realtime, redis } from '@devvit/web/server';
import { Hono } from 'hono';
import type { ActionResponse, RealtimeMessage } from '../../shared/types.ts';
import { afterClose, afterGuess, join, postResult } from '../core/community.ts';
import { closedMessage, refuse, submitGuess } from '../core/guesses.ts';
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
  const { postId, subredditName } = context;
  if (!postId) return c.json({ message: 'Not opened from a post.' }, 400);
  const found = await readInit(redis, postId, currentUser(), Date.now(), subredditName ?? null);
  if (!found) return c.json({ message: 'This post has no lock.' }, 404);
  if (found.closed) {
    await broadcast(postId, [closedMessage(found.init.lock)]);
    await afterClose(found.init.lock).catch((err: unknown) => console.error('after close failed', err));
  }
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
    const { response } = out;
    // Saved and announced; nothing below may turn a good guess into an error.
    try {
      if (response.ok) await afterGuess(response.lock, response.record, response.viewer);
      if (out.closed) await afterClose(out.closed);
    } catch (err) {
      console.error('after guess failed', err);
    }
    return c.json(out.response);
  } catch (err) {
    console.error('guess failed', err);
    return c.json(refuse('SERVER'), 500);
  }
});

api.post('/comment', async (c) => {
  const { postId } = context;
  const user = currentUser();
  if (!postId || !user) return c.json<ActionResponse>({ ok: false }, 401);
  return c.json<ActionResponse>({ ok: await postResult(postId, user) });
});

api.post('/join', async (c) => {
  if (!currentUser()) return c.json<ActionResponse>({ ok: false }, 401);
  return c.json<ActionResponse>({ ok: await join() });
});
