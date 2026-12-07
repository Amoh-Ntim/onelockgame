// What the game does on Reddit itself: comments, flair, joining. Everything here is a nice-to-have;
// none of it may ever fail a guess.
import { reddit, redis } from '@devvit/web/server';
import { locksOpen, resultText } from '../../shared/result.ts';
import type { GuessRecord, LockPublicState, Viewer } from '../../shared/types.ts';
import { keys } from '../redisKeys.ts';
import { readGuesses, readLock, type UserRef } from './locks.ts';

type PostId = `t3_${string}`;

const quietly = async (what: string, run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (err) {
    console.error(`${what} failed`, err);
  }
};

/** True the first time only. */
const once = async (flag: string) => !!(await redis.hSetNX(keys.flags, flag, '1'));

const minutes = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

const n = (x: number) => x.toLocaleString('en-US');

const keyClueLine = (lock: LockPublicState) =>
  lock.keyClue ? `\n\nKey Clue: u/${lock.keyClue.player.name} (${n(lock.keyClue.before)} codes down to ${n(lock.keyClue.after)}).` : '';

export function chestOpenText(lock: LockPublicState): string {
  return (
    `**The chest is open!** u/${lock.cracker?.name ?? 'someone'} turned the last of ${lock.difficulty.goal} ${lock.difficulty.goal === 1 ? 'lock' : 'locks'} ` +
    `after ${lock.guessCount} ${lock.guessCount === 1 ? 'guess' : 'guesses'} from the crew, in ${minutes((lock.crackedAt ?? lock.openedAt) - lock.openedAt)}.${keyClueLine(lock)}` +
    `\n\nThe captain swears there is more below. How deep can we get before noon UTC?`
  );
}

export function dayOverText(lock: LockPublicState): string {
  const open = lock.crackedAt !== null;
  return (
    `**Time's up on chest #${lock.number}.** ${open ? `The crew opened the chest and got ${locksOpen(lock)}` : `The captain kept his gold: ${locksOpen(lock)}`}, ` +
    `in ${lock.guessCount} ${lock.guessCount === 1 ? 'guess' : 'guesses'}.${keyClueLine(lock)}\n\nA new chest is being locked right now.`
  );
}

const comment = (postId: string, text: string) => reddit.submitComment({ id: postId as PostId, text, runAs: 'APP' });

async function flair(username: string, text: string, backgroundColor: string) {
  const subredditName = (await reddit.getCurrentSubreddit()).name;
  await reddit.setUserFlair({ subredditName, username, text, backgroundColor, textColor: 'light' });
}

export const STREAK_FLAIRS = [7, 30, 100, 365];

/** Credit for a guess that was just saved. */
export async function afterGuess(lock: LockPublicState, record: GuessRecord, viewer: Viewer) {
  const name = record.player.name;
  const openedChest = record.tier === 'crack' && lock.crackedAt === record.at && lock.cracker?.name === name;
  const jobs: Promise<void>[] = [];
  if (openedChest) {
    jobs.push(quietly('cracker flair', () => flair(name, `Cracker of chest #${lock.number}`, '#9a2233')));
    if (await once(`opened:${lock.postId}`)) jobs.push(quietly('chest comment', () => comment(lock.postId, chestOpenText(lock))));
  } else if (viewer.guessesUsed === 1 && STREAK_FLAIRS.includes(viewer.streak.current)) {
    jobs.push(quietly('streak flair', () => flair(name, `${viewer.streak.current}-day streak`, '#12474d')));
  }
  await Promise.all(jobs);
}

/** The last word on a lock that has closed. Whoever notices first says it. */
export async function afterClose(lock: LockPublicState) {
  if (!(await once(`closed:${lock.postId}`))) return;
  const key = lock.keyClue?.player.name;
  await Promise.all([
    quietly('closing comment', () => comment(lock.postId, dayOverText(lock))),
    // The Cracker's flair outranks it.
    key && key !== lock.cracker?.name ? quietly('key clue flair', () => flair(key, `Key Clue, chest #${lock.number}`, '#a86b14')) : undefined,
  ]);
}

/** Posts the player's own result, in their name, because they pressed the button. Once per chest. */
export async function postResult(postId: string, user: UserRef): Promise<boolean> {
  const lock = await readLock(redis, postId);
  if (!lock || !(await redis.hGet(keys.used(postId), user.id))) return false;
  if (!(await redis.hSetNX(keys.commented(postId), user.id, '1'))) return true;
  try {
    const guesses = await readGuesses(redis, postId);
    await reddit.submitComment({ id: postId as PostId, text: resultText(lock, guesses, user.name), runAs: 'USER' });
    return true;
  } catch (err) {
    console.error('result comment failed', err);
    await redis.hDel(keys.commented(postId), [user.id]);
    return false;
  }
}

export async function join(): Promise<boolean> {
  try {
    await reddit.subscribeToCurrentSubreddit();
    return true;
  } catch (err) {
    console.error('join failed', err);
    return false;
  }
}
