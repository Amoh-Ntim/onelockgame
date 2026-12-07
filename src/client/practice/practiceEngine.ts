import { CandidateSet } from '../../shared/candidates.ts';
import { possibleCodes, PRACTICE_DIFFICULTY } from '../../shared/difficulty.ts';
import { findContradiction, sameCode } from '../../shared/evaluate.ts';
import { applyGuess, type Evidence } from '../../shared/rules.ts';
import type { Code, GuessRecord, GuessResponse, LockPublicState } from '../../shared/types.ts';
import { wait } from '../animation/spring.ts';
import { BaseStore, type GameStore } from '../hooks/gameStore.ts';

const YOU = { name: 'You', snoovatarUrl: null };

/** A private lock that lives entirely in the browser: unlimited guesses, with coaching. */
export class PracticeStore extends BaseStore implements GameStore {
  readonly mode = 'practice';
  private code: Code = [];
  private candidates = new CandidateSet(PRACTICE_DIFFICULTY);
  private held: { lock: LockPublicState; record: GuessRecord } | null = null;

  constructor() {
    super();
    this.reset();
  }

  reset(code?: Code) {
    const d = PRACTICE_DIFFICULTY;
    this.code = code ?? Array.from({ length: d.slots }, () => Math.floor(Math.random() * d.symbols));
    this.candidates = new CandidateSet(d);
    this.held = null;
    const total = possibleCodes(d);
    this.set({
      phase: 'ready',
      guesses: [],
      live: true,
      viewer: { ...YOU, guessesUsed: 0, guessesMax: Infinity, streak: { current: 0, best: 0 }, commented: false },
      lock: {
        postId: 'practice', number: 0, difficulty: d, tumbler: 0, clues: [], status: 'open', openedAt: Date.now(), closesAt: Infinity,
        crackedAt: null, total, remaining: total, guessCount: 0, cracker: null, keyClue: null, revealed: [],
      },
    });
  }

  async submit(guess: Code): Promise<GuessResponse> {
    const { lock, guesses, viewer } = this.state;
    if (!lock || !viewer || lock.status !== 'open') return { ok: false, code: 'LOCK_CLOSED', message: 'This lock is already open.' };
    if (guesses.some((g) => sameCode(g.guess, guess))) return { ok: false, code: 'DUPLICATE', message: 'You already tried that one.' };
    const { lock: after, record } = applyGuess(lock, this.code, this.candidates, guess, YOU, Date.now(), () => ({ code: [], clues: [], candidates: this.candidates }));
    // One lock and done: there is nothing behind this one.
    const next: LockPublicState = after.crackedAt === null ? after : { ...after, tumbler: 0, remaining: 1, total: lock.total, status: 'cracked' };
    this.held = { lock: next, record };
    await wait(250);
    return { ok: true, record, lock: next, viewer };
  }

  release() {
    const held = this.held;
    this.held = null;
    if (held) this.advance(held.lock, [held.record]);
  }

  /** A code that still fits every clue so far. */
  hint(): Code | null {
    const { count } = this.candidates;
    return count ? this.candidates.nth(Math.floor(Math.random() * count)) : null;
  }

  retry() {
    this.reset();
  }

  stop() {}

  async comment() {
    return false;
  }

  async join() {
    return false;
  }
}

/** What the captain says while teaching. Written for someone on their very first lock. */
export function coach(record: GuessRecord, known: Evidence[]): string {
  const { exact, close } = record.feedback;
  const n = record.guess.length;
  if (exact === n) return 'Well, shiver me. You opened it fair and square.';
  if (record.wasted) {
    const c = findContradiction(record.guess, known);
    return c
      ? `That could never open it. ${c.label} scored ${c.feedback.exact} exact, ${c.feedback.close} close, and this code doesn't fit that.`
      : 'That could never open it. Check it against the clues.';
  }
  if (exact + close === 0) return 'Nothing! Lovely clue, though: you can throw out every symbol in that guess.';
  if (exact + close === n) return `All ${n} symbols are right. Now it's only a matter of where they sit.`;
  if (exact === 0) return `${close} of those ${close === 1 ? 'belongs' : 'belong'} in the code, but ${close === 1 ? 'it sits' : 'every one sits'} in the wrong slot.`;
  if (close === 0) return `${exact} in the right slot, and nothing else in the code. Keep ${exact === 1 ? 'one where it is' : 'that many where they are'} and swap the rest.`;
  return `${exact} right where ${exact === 1 ? 'it is' : 'they are'}, ${close} in the wrong slot. I won't say which. That's the game.`;
}
