// One guess, start to finish. Two guesses at the same moment must never corrupt the lock, so
// everything is written in one transaction that fails if the lock changed since it was read.
import { randomUUID } from 'node:crypto';
import { CandidateSet } from '../../shared/candidates.ts';
import { GUESSES_PER_DAY } from '../../shared/difficulty.ts';
import { applyGuess, isCode, openTumbler, type OpenedTumbler, type Picker } from '../../shared/rules.ts';
import type { GuessErrorCode, GuessResponse, LockPublicState, RealtimeMessage } from '../../shared/types.ts';
import { keys } from '../redisKeys.ts';
import type { Db } from './db.ts';
import { closeIfDue, decodeBits, decodeCode, encodeBits, encodeCode, readLock, readStreak, securePick, triedByParrot, type UserRef, viewerOf } from './locks.ts';
import { extendStreak, gameDay } from './rules.ts';

const MESSAGES: Record<GuessErrorCode, string> = {
  LOGGED_OUT: 'Log in to Reddit to make a guess.',
  NO_GUESSES_LEFT: "That's your three for today.",
  DUPLICATE: 'That code is already on the board.',
  MALFORMED: "That isn't a code this lock understands.",
  LOCK_CLOSED: "Time's up. This chest is closed.",
  TUMBLER_MOVED: 'Someone just opened that lock. A new one is waiting.',
  SERVER: 'The lock jammed. Your guess was not used, so try again.',
};

export const refuse = (code: GuessErrorCode): GuessResponse => ({ ok: false, code, message: MESSAGES[code] });

const ATTEMPTS = 12;

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type GuessOutcome = {
  response: GuessResponse;
  broadcast: RealtimeMessage[];
  /** Set if this request found the lock past its time and closed it. */
  closed: LockPublicState | null;
};

const only = (code: GuessErrorCode, closed: LockPublicState | null = null): GuessOutcome => ({
  response: refuse(code),
  broadcast: closed ? [closedMessage(closed)] : [],
  closed,
});

export const closedMessage = (lock: LockPublicState): RealtimeMessage => ({
  type: 'lock_closed',
  status: lock.status === 'cracked' ? 'cracked' : 'held',
  codes: lock.revealed,
});

export async function submitGuess(
  db: Db,
  opts: { postId: string; user: UserRef; body: unknown; now: () => number; backoff?: (attempt: number) => number; pick?: Picker },
): Promise<GuessOutcome> {
  const { postId, user, now, backoff = (n) => 15 + Math.random() * 40 * (n + 1) } = opts;
  const body = (opts.body ?? {}) as { tumbler?: unknown; guess?: unknown };
  const player = { name: user.name, snoovatarUrl: user.snoovatarUrl };
  // Made once even if the save has to be retried: choosing clues takes a moment.
  const ahead = new Map<number, OpenedTumbler>();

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
      const { lock: over, closed } = await closeIfDue(db, lock, at);
      return only('LOCK_CLOSED', closed ? over : null);
    }
    if (lock.status !== 'open') return stop('LOCK_CLOSED');
    const { guess, tumbler } = body;
    if (!isCode(guess, lock.difficulty) || !Number.isInteger(tumbler)) return stop('MALFORMED');
    if (tumbler !== lock.tumbler) return stop('TUMBLER_MOVED');

    const tryField = `${lock.tumbler}:${encodeCode(guess)}`;
    const candidatesKey = keys.candidates(postId, lock.tumbler);
    const [usedRaw, tried, codeRaw, bits, streak, commented] = await Promise.all([
      db.hGet(keys.used(postId), user.id),
      db.hGet(keys.tried(postId), tryField),
      db.hGet(keys.codes(postId), String(lock.tumbler)),
      db.get(candidatesKey),
      readStreak(db, user.id),
      db.hGet(keys.commented(postId), user.id),
    ]);
    const used = Number(usedRaw ?? 0);
    if (used >= GUESSES_PER_DAY) return stop('NO_GUESSES_LEFT');
    if (tried) return stop('DUPLICATE');
    if (!codeRaw) return stop('SERVER');

    const candidates = new CandidateSet(lock.difficulty, bits ? decodeBits(bits) : undefined);
    const { lock: next, record, opened } = applyGuess(lock, decodeCode(codeRaw), candidates, guess, player, at, (index) => {
      const made = ahead.get(index) ?? openTumbler(lock.difficulty, index, opts.pick ?? securePick);
      ahead.set(index, made);
      return made;
    });
    const day = gameDay(lock.openedAt);
    const nextStreak = extendStreak(streak, day);
    const nonce = randomUUID();

    await tx.multi();
    await tx.set(keys.state(postId), JSON.stringify(next));
    await tx.hSet(keys.guesses(postId), { [String(record.id)]: JSON.stringify(record) });
    await tx.hSet(keys.tried(postId), { [tryField]: nonce, ...(opened && triedByParrot(next.tumbler, opened)) });
    await tx.hSet(keys.used(postId), { [user.id]: String(used + 1) });
    await tx.set(candidatesKey, encodeBits(candidates.bits));
    if (opened) {
      await tx.hSet(keys.codes(postId), { [String(next.tumbler)]: encodeCode(opened.code) });
      await tx.set(keys.candidates(postId, next.tumbler), encodeBits(opened.candidates.bits));
    }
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
    if (opened) {
      broadcast.push({
        type: 'tumbler_cracked',
        tumbler: lock.tumbler,
        player,
        code: next.revealed[lock.tumbler]!,
        next: { clues: next.clues, total: next.total },
        crackedAt: lock.crackedAt === null ? next.crackedAt : null,
      });
    }
    return { response: { ok: true, record, lock: next, viewer: viewerOf(user, used + 1, nextStreak, gameDay(at), !!commented) }, broadcast, closed: null };
  }
  return only('SERVER');
}
