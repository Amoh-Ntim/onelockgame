// One guess, start to finish. Two guesses at the same moment must never corrupt the lock, so
// everything is written in one transaction that fails if the lock changed since it was read.
import { randomUUID } from 'node:crypto';
import { CandidateSet } from '../../shared/candidates.ts';
import { GUESSES_PER_DAY } from '../../shared/difficulty.ts';
import type { GuessErrorCode, GuessResponse, RealtimeMessage } from '../../shared/types.ts';
import { keys } from '../redisKeys.ts';
import type { Db } from './db.ts';
import { closeIfDue, decodeCode, encodeCode, readLock, readStreak, type UserRef, viewerOf } from './locks.ts';
import { applyGuess, extendStreak, gameDay, isCode } from './rules.ts';

const MESSAGES: Record<GuessErrorCode, string> = {
  LOGGED_OUT: 'Log in to Reddit to make a guess.',
  NO_GUESSES_LEFT: "That's your three for today.",
  DUPLICATE: 'Someone already tried that code.',
  MALFORMED: "That isn't a code this lock understands.",
  LOCK_CLOSED: 'This lock is already closed.',
  TUMBLER_MOVED: 'Someone just opened that tumbler. A new one is waiting.',
  SERVER: 'The lock jammed. Your guess was not used, so try again.',
};

export const refuse = (code: GuessErrorCode): GuessResponse => ({ ok: false, code, message: MESSAGES[code] });

const ATTEMPTS = 12;

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type GuessOutcome = { response: GuessResponse; broadcast: RealtimeMessage[] };

const only = (code: GuessErrorCode, broadcast: RealtimeMessage[] = []): GuessOutcome => ({ response: refuse(code), broadcast });

export async function submitGuess(
  db: Db,
  opts: { postId: string; user: UserRef; body: unknown; now: () => number; backoff?: (attempt: number) => number },
): Promise<GuessOutcome> {
  const { postId, user, now, backoff = (n) => 15 + Math.random() * 40 * (n + 1) } = opts;
  const body = (opts.body ?? {}) as { tumbler?: unknown; guess?: unknown };
  const player = { name: user.name, snoovatarUrl: user.snoovatarUrl };

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt) await pause(backoff(attempt));
    const tx = await db.watch(keys.state(postId));
    const stop = async (code: GuessErrorCode) => {
      await tx.unwatch();
      return only(code);
    };

    const lock = await readLock(db, postId);
    if (!lock) return stop('SERVER');
    const at = now();
    if (lock.status === 'open' && at >= lock.closesAt) {
      await tx.unwatch();
      const { lock: held, closed } = await closeIfDue(db, lock, at);
      return only('LOCK_CLOSED', closed ? [{ type: 'lock_held', codes: held.revealed }] : []);
    }
    if (lock.status !== 'open') return stop('LOCK_CLOSED');
    const { guess, tumbler } = body;
    if (!isCode(guess, lock.difficulty) || !Number.isInteger(tumbler)) return stop('MALFORMED');
    if (tumbler !== lock.tumbler) return stop('TUMBLER_MOVED');

    const tryField = `${lock.tumbler}:${encodeCode(guess)}`;
    const candidatesKey = keys.candidates(postId, lock.tumbler);
    const [usedRaw, tried, codeRaw, bits, streak] = await Promise.all([
      db.hGet(keys.used(postId), user.id),
      db.hGet(keys.tried(postId), tryField),
      db.hGet(keys.codes(postId), String(lock.tumbler)),
      db.get(candidatesKey),
      readStreak(db, user.id),
    ]);
    const used = Number(usedRaw ?? 0);
    if (used >= GUESSES_PER_DAY) return stop('NO_GUESSES_LEFT');
    if (tried) return stop('DUPLICATE');
    if (!codeRaw) return stop('SERVER');

    const candidates = new CandidateSet(lock.difficulty, bits ? new Uint8Array(Buffer.from(bits, 'base64')) : undefined);
    const { lock: next, record } = applyGuess(lock, decodeCode(codeRaw), candidates, guess, player, at);
    const day = gameDay(lock.openedAt);
    const nextStreak = extendStreak(streak, day);
    const nonce = randomUUID();

    await tx.multi();
    await tx.set(keys.state(postId), JSON.stringify(next));
    await tx.hSet(keys.guesses(postId), { [String(record.id)]: JSON.stringify(record) });
    await tx.hSet(keys.tried(postId), { [tryField]: nonce });
    await tx.hSet(keys.used(postId), { [user.id]: String(used + 1) });
    await tx.set(candidatesKey, Buffer.from(candidates.bits).toString('base64'));
    if (nextStreak !== streak) await tx.set(keys.streak(user.id), JSON.stringify(nextStreak));

    let saved = false;
    try {
      saved = !!(await tx.exec())?.length;
    } catch {
      // A clash, or a reply that got lost. Only Redis knows which.
    }
    if (!saved) saved = (await db.hGet(keys.tried(postId), tryField)) === nonce;
    if (!saved) continue;

    const broadcast: RealtimeMessage[] = [{ type: 'guess_added', record }];
    if (next.tumbler > lock.tumbler) broadcast.push({ type: 'tumbler_cracked', tumbler: lock.tumbler, player, code: next.revealed[lock.tumbler]! });
    if (next.status === 'cracked') {
      broadcast.push({ type: 'chest_cracked', cracker: player, keyClue: next.keyClue, totalGuesses: next.guessCount, crackedAt: at, codes: next.revealed });
    }
    return { response: { ok: true, record, lock: next, viewer: viewerOf(user, used + 1, nextStreak, gameDay(at)) }, broadcast };
  }
  return only('SERVER');
}
