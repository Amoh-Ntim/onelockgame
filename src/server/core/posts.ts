import { reddit, redis } from '@devvit/web/server';
import { difficultyForWeekday } from '../../shared/difficulty.ts';
import { keys } from '../redisKeys.ts';
import { createLock, readLock } from './locks.ts';
import { closingTime } from './rules.ts';

/** Submits a post and puts a fresh lock behind it. */
export async function postNewLock(now = Date.now()) {
  const difficulty = difficultyForWeekday(new Date(now).getUTCDay());
  const number = await redis.incrBy(keys.lockCount, 1);
  const post = await reddit.submitCustomPost({
    title: `Lock #${number}: can you crack the Captain's Chest?`,
    entry: 'default',
    textFallback: { text: "The captain has locked his chest again. Open this post on new Reddit or in the app to guess the code." },
  });
  await createLock(redis, { postId: post.id, number, difficulty, openedAt: now, closesAt: closingTime(now) });
  await redis.set(keys.currentLock, post.id);
  return post;
}

/** First lock for a new subreddit. Safe to call twice: installs can be announced more than once. */
export async function postFirstLock(now = Date.now()) {
  const flag = `install:${new Date(now).toISOString().slice(0, 10)}`;
  if (!(await redis.hSetNX(keys.flags, flag, '1'))) return;
  try {
    const current = await redis.get(keys.currentLock);
    const lock = current ? await readLock(redis, current) : null;
    if (lock?.status === 'open' && now < lock.closesAt) return;
    await postNewLock(now);
  } catch (err) {
    await redis.hDel(keys.flags, [flag]);
    throw err;
  }
}
