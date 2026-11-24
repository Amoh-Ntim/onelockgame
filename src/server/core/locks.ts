// Creating, reading and closing locks.
import { randomInt } from 'node:crypto';
import { possibleCodes } from '../../shared/difficulty.ts';
import type { Code, Difficulty, GuessRecord, InitResponse, LockPublicState, Viewer } from '../../shared/types.ts';
import { GUESSES_PER_DAY } from '../../shared/difficulty.ts';
import { keys } from '../redisKeys.ts';
import type { Db } from './db.ts';
import { gameDay, liveStreak, NO_STREAK, type Streak } from './rules.ts';

export type UserRef = { id: string; name: string; snoovatarUrl: string | null };

/** Realtime channel names allow letters, digits and underscores only. */
export const channelFor = (postId: string) => `lock_${postId.replace(/\W/g, '_')}`;

export const encodeCode = (code: Code) => code.join('');
export const decodeCode = (s: string): Code => [...s].map(Number);

export async function createLock(
  db: Db,
  opts: { postId: string; number: number; difficulty: Difficulty; openedAt: number; closesAt: number; pick?: (n: number) => number },
): Promise<LockPublicState> {
  const { postId, number, difficulty, openedAt, closesAt, pick = (n) => randomInt(n) } = opts;
  const total = possibleCodes(difficulty);
  const codes: Record<string, string> = {};
  for (let t = 0; t < difficulty.tumblers; t++) codes[t] = encodeCode(Array.from({ length: difficulty.slots }, () => pick(difficulty.symbols)));
  const lock: LockPublicState = {
    postId, number, difficulty, tumbler: 0, status: 'open', openedAt, closesAt, crackedAt: null,
    total, remaining: total, guessCount: 0, cracker: null, keyClue: null, revealed: [],
  };
  await db.hSet(keys.codes(postId), codes);
  // Last, because a lock exists once its state does.
  await db.set(keys.state(postId), JSON.stringify(lock));
  return lock;
}

export async function readLock(db: Db, postId: string): Promise<LockPublicState | null> {
  const raw = await db.get(keys.state(postId));
  return raw ? (JSON.parse(raw) as LockPublicState) : null;
}

export async function readCodes(db: Db, postId: string): Promise<Code[]> {
  const all = await db.hGetAll(keys.codes(postId));
  return Object.keys(all)
    .sort((a, b) => Number(a) - Number(b))
    .map((t) => decodeCode(all[t]!));
}

/**
 * Closes a lock whose time is up. Runs on reads too, so a late reset job can never leave a lock
 * open past its time. Returns the lock as it now is, and whether this call is what closed it.
 */
export async function closeIfDue(db: Db, lock: LockPublicState, now: number): Promise<{ lock: LockPublicState; closed: boolean }> {
  if (lock.status !== 'open' || now < lock.closesAt) return { lock, closed: false };
  const key = keys.state(lock.postId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const tx = await db.watch(key);
    const fresh = await readLock(db, lock.postId);
    if (!fresh || fresh.status !== 'open') {
      await tx.unwatch();
      return { lock: fresh ?? lock, closed: false };
    }
    const held: LockPublicState = { ...fresh, status: 'held', revealed: await readCodes(db, lock.postId) };
    await tx.multi();
    await tx.set(key, JSON.stringify(held));
    try {
      if ((await tx.exec())?.length) return { lock: held, closed: true };
    } catch {
      // Someone else wrote first; look again.
    }
  }
  return { lock: (await readLock(db, lock.postId)) ?? lock, closed: false };
}

export async function readGuesses(db: Db, postId: string): Promise<GuessRecord[]> {
  const all = await db.hGetAll(keys.guesses(postId));
  return Object.values(all)
    .map((s) => JSON.parse(s) as GuessRecord)
    .sort((a, b) => a.id - b.id);
}

export async function readStreak(db: Db, userId: string): Promise<Streak> {
  const raw = await db.get(keys.streak(userId));
  return raw ? (JSON.parse(raw) as Streak) : NO_STREAK;
}

export const viewerOf = (user: UserRef, used: number, streak: Streak, today: number): Viewer => ({
  name: user.name,
  snoovatarUrl: user.snoovatarUrl,
  guessesUsed: used,
  guessesMax: GUESSES_PER_DAY,
  streak: liveStreak(streak, today),
});

export async function readInit(db: Db, postId: string, user: UserRef | null, now: number): Promise<{ init: InitResponse; closed: boolean } | null> {
  // State first, then guesses: a guess landing in between shows up on the board, and is trimmed
  // below, so the two always agree.
  const found = await readLock(db, postId);
  if (!found) return null;
  const { lock, closed } = await closeIfDue(db, found, now);
  const [all, used, streak] = await Promise.all([
    readGuesses(db, postId),
    user ? db.hGet(keys.used(postId), user.id) : undefined,
    user ? readStreak(db, user.id) : NO_STREAK,
  ]);
  return {
    closed,
    init: {
      lock,
      guesses: all.filter((g) => g.id <= lock.guessCount),
      viewer: user ? viewerOf(user, Number(used ?? 0), streak, gameDay(now)) : null,
      serverNow: now,
      // Nothing posts the next lock yet, so nothing is promised.
      next: null,
      channel: channelFor(postId),
    },
  };
}
