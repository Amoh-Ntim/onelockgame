import { CandidateSet } from '../../shared/candidates.ts';
import { possibleCodes, PRACTICE_DIFFICULTY } from '../../shared/difficulty.ts';
import { evaluateGuess, findContradiction, sameCode } from '../../shared/evaluate.ts';
import { eliminationRatio, reactionTier } from '../../shared/reactions.ts';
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
      viewer: { ...YOU, guessesUsed: 0, guessesMax: Infinity, streak: { current: 0, best: 0 } },
      lock: {
        postId: 'practice', number: 0, difficulty: d, tumbler: 0, status: 'open', openedAt: Date.now(), closesAt: Infinity,
        crackedAt: null, total, remaining: total, guessCount: 0, cracker: null, keyClue: null, revealed: [],
      },
    });
  }

  async submit(guess: Code): Promise<GuessResponse> {
    const { lock, guesses, viewer } = this.state;
    if (!lock || !viewer || lock.status !== 'open') return { ok: false, code: 'LOCK_CLOSED', message: 'This lock is already open.' };
    if (guesses.some((g) => sameCode(g.guess, guess))) return { ok: false, code: 'DUPLICATE', message: 'You already tried that one.' };
    const before = this.candidates.count;
    const wasted = !this.candidates.has(guess);
    const feedback = evaluateGuess(this.code, guess);
    this.candidates.filter(guess, feedback);
    const after = this.candidates.count;
    const cracked = feedback.exact === lock.difficulty.slots;
    const best = lock.keyClue ? eliminationRatio(lock.keyClue.before, lock.keyClue.after) : 0;
    // The first guess always starts from zero, so it is not worth a spit-take.
    const isKeyClue = !cracked && !wasted && guesses.length > 0 && eliminationRatio(before, after) > best;
    const record: GuessRecord = {
      id: guesses.length + 1, tumbler: 0, guess, feedback, player: YOU, at: Date.now(),
      remainingBefore: before, remainingAfter: after, wasted, isKeyClue,
      tier: reactionTier({ before, after, wasted, isKeyClue, cracked }),
    };
    const next: LockPublicState = {
      ...lock, remaining: after, guessCount: record.id,
      keyClue: isKeyClue || (!lock.keyClue && !wasted && !cracked) ? { guessId: record.id, player: YOU, before, after } : lock.keyClue,
      ...(cracked ? { status: 'cracked' as const, crackedAt: Date.now(), cracker: YOU, revealed: [this.code] } : {}),
    };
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
}

/** What the captain says while teaching. Written for someone on their very first lock. */
export function coach(record: GuessRecord, earlier: GuessRecord[]): string {
  const { exact, close } = record.feedback;
  const n = record.guess.length;
  if (exact === n) return 'Well, shiver me. You opened it fair and square.';
  if (record.wasted) {
    const c = findContradiction(record.guess, 0, earlier);
    return c
      ? `That could never open it. Guess ${c.id} scored ${c.feedback.exact} exact, ${c.feedback.close} close, and this code doesn't fit that.`
      : 'That could never open it. Check it against your earlier clues.';
  }
  if (exact + close === 0) return 'Nothing! Lovely clue, though: you can throw out every symbol in that guess.';
  if (exact + close === n) return `All ${n} symbols are right. Now it's only a matter of where they sit.`;
  if (exact === 0) return `${close} of those belong in the code, but every one sits in the wrong slot. Move them.`;
  if (close === 0) return `${exact} in the right slot, and nothing else in the code. Keep ${exact === 1 ? 'one where it is' : 'that many where they are'} and swap the rest.`;
  return `${exact} right where ${exact === 1 ? 'it is' : 'they are'}, ${close} in the wrong slot. I won't say which. That's the game.`;
}
