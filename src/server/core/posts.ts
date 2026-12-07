import { realtime, reddit, redis } from '@devvit/web/server';
import { difficultyFor } from '../../shared/difficulty.ts';
import { keys } from '../redisKeys.ts';
import { afterClose } from './community.ts';
import { closedMessage } from './guesses.ts';
import { channelFor, closeIfDue, createLock, readCrew, readLock } from './locks.ts';
import { closingTime, gameDay } from './rules.ts';

const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Submits a post and puts a fresh lock behind it. */
export async function postNewLock(now = Date.now()) {
  const crew = await readCrew(redis);
  const difficulty = difficultyFor(new Date(now).getUTCDay(), crew.previous?.depth ?? null);
  const number = await redis.incrBy(keys.lockCount, 1);
  const locks = difficulty.goal === 1 ? 'one lock' : `${difficulty.goal} locks`;
  const post = await reddit.submitCustomPost({
    title: `Captain's Chest #${number} (${dateOf(now)}): ${locks} between us and the gold`,
    entry: 'default',
    textFallback: { text: 'The captain has locked his chest again, and we crack it together. Open this post on new Reddit or in the app to play.' },
  });
  await createLock(redis, { postId: post.id, number, difficulty, openedAt: now, closesAt: closingTime(now) });
  await redis.set(keys.currentLock, post.id);
  return post;
}

/**
 * Makes sure there is a chest to play: closes one whose time is up and posts the next. Run often
 * and from several places; it does nothing when there is nothing to do, so a missed or repeated
 * run is harmless.
 */
export async function ensureLock(now = Date.now(), reason = `day:${gameDay(now)}`): Promise<boolean> {
  const current = await redis.get(keys.currentLock);
  const found = current ? await readLock(redis, current) : null;
  if (found) {
    const { lock, closed } = await closeIfDue(redis, found, now);
    if (closed) {
      await realtime.send(channelFor(lock.postId), closedMessage(lock)).catch((err: unknown) => console.error('realtime send failed', err));
    }
    if (lock.status === 'open') return false;
    await afterClose(lock);
  }
  if (!(await redis.hSetNX(keys.flags, reason, '1'))) return false;
  try {
    await postNewLock(now);
    return true;
  } catch (err) {
    // Leave it to the next run.
    await redis.hDel(keys.flags, [reason]);
    throw err;
  }
}
