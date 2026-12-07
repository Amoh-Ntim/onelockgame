// Creating, reading and closing locks.
import { randomInt } from 'node:crypto';
import { GUESSES_PER_DAY, sizeForWeekday } from '../../shared/difficulty.ts';
import { openTumbler, type OpenedTumbler, type Picker } from '../../shared/rules.ts';
import type { Code, CrewHistory, Difficulty, GuessRecord, InitResponse, LockPublicState, Viewer } from '../../shared/types.ts';
import { keys } from '../redisKeys.ts';
import type { Db } from './db.ts';
import { gameDay, liveStreak, NO_STREAK, type Streak } from './rules.ts';

export type UserRef = { id: string; name: string; snoovatarUrl: string | null };

export const securePick: Picker = (n) => randomInt(n);

/** Realtime channel names allow letters, digits and underscores only. */
export const channelFor = (postId: string) => `lock_${postId.replace(/\W/g, '_')}`;

export const encodeCode = (code: Code) => code.join('');
export const decodeCode = (s: string): Code => [...s].map(Number);
export const encodeBits = (bits: Uint8Array) => Buffer.from(bits).toString('base64');
export const decodeBits = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

/** Fields that stop players repeating a code the parrot already gave away. */
export const triedByParrot = (tumbler: number, t: OpenedTumbler) => Object.fromEntries(t.clues.map((c) => [`${tumbler}:${encodeCode(c.guess)}`, 'parrot']));

export async function createLock(
  db: Db,
  opts: { postId: string; number: number; difficulty: Difficulty; openedAt: number; closesAt: number; pick?: Picker; code?: Code },
): Promise<LockPublicState> {
  const { postId, number, difficulty, openedAt, closesAt, pick = securePick } = opts;
  const first = openTumbler(difficulty, 0, pick, opts.code);
  const lock: LockPublicState = {
    postId, number, difficulty, tumbler: 0, clues: first.clues, status: 'open', openedAt, closesAt, crackedAt: null,
    total: first.candidates.count, remaining: first.candidates.count, guessCount: 0, cracker: null, keyClue: null, revealed: [],
  };
  await db.hSet(keys.codes(postId), { 0: encodeCode(first.code) });
  await db.set(keys.candidates(postId, 0), encodeBits(first.candidates.bits));
  const tried = triedByParrot(0, first);
  if (Object.keys(tried).length) await db.hSet(keys.tried(postId), tried);
  // Last, because a lock exists once its state does.
  await db.set(keys.state(postId), JSON.stringify(lock));
  return lock;
}

export async function readLock(db: Db, postId: string): Promise<LockPublicState | null> {
  const raw = await db.get(keys.state(postId));
  return raw ? (JSON.parse(raw) as LockPublicState) : null;
}

export async function readCrew(db: Db): Promise<CrewHistory> {
  const raw = await db.get(keys.crew);
  return raw ? (JSON.parse(raw) as CrewHistory) : { record: 0, previous: null };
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
    const last = await db.hGet(keys.codes(lock.postId), String(fresh.tumbler));
    const crew = await readCrew(db);
    const over: LockPublicState = {
      ...fresh,
      status: fresh.crackedAt !== null ? 'cracked' : 'held',
      revealed: last ? [...fresh.revealed, decodeCode(last)] : fresh.revealed,
    };
    const history: CrewHistory = { record: Math.max(crew.record, over.tumbler), previous: { number: over.number, depth: over.tumbler } };
    await tx.multi();
    await tx.set(key, JSON.stringify(over));
    await tx.set(keys.crew, JSON.stringify(history));
    try {
      if ((await tx.exec())?.length) return { lock: over, closed: true };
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

export const viewerOf = (user: UserRef, used: number, streak: Streak, today: number, commented: boolean): Viewer => ({
  name: user.name,
  snoovatarUrl: user.snoovatarUrl,
  guessesUsed: used,
  guessesMax: GUESSES_PER_DAY,
  streak: liveStreak(streak, today),
  commented,
});

export async function readInit(
  db: Db,
  postId: string,
  user: UserRef | null,
  now: number,
  subreddit: string | null = null,
): Promise<{ init: InitResponse; closed: boolean } | null> {
  // State first, then guesses: a guess landing in between shows up on the board, and is trimmed
  // below, so the two always agree.
  const found = await readLock(db, postId);
  if (!found) return null;
  const { lock, closed } = await closeIfDue(db, found, now);
  const [all, used, streak, commented, crew, current] = await Promise.all([
    readGuesses(db, postId),
    user ? db.hGet(keys.used(postId), user.id) : undefined,
    user ? readStreak(db, user.id) : NO_STREAK,
    user ? db.hGet(keys.commented(postId), user.id) : undefined,
    readCrew(db),
    db.get(keys.currentLock),
  ]);
  const { slots, symbols } = sizeForWeekday(new Date(lock.closesAt).getUTCDay());
  return {
    closed,
    init: {
      lock,
      guesses: all.filter((g) => g.id <= lock.guessCount),
      viewer: user ? viewerOf(user, Number(used ?? 0), streak, gameDay(now), !!commented) : null,
      serverNow: now,
      // Past its time, the next chest is already out (or about to be): no countdown to show.
      next: lock.closesAt > now ? { opensAt: lock.closesAt, slots, symbols } : null,
      channel: channelFor(postId),
      crew,
      subreddit,
      newer: lock.status !== 'open' && current && current !== postId ? current : null,
    },
  };
}
