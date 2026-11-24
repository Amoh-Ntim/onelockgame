import type { Code, Feedback, GuessRecord } from './types.ts';

const MAX_SYMBOLS = 8;

/** The lock's answer to a guess. Repeats count once per matching symbol. */
export function evaluateGuess(code: ArrayLike<number>, guess: ArrayLike<number>): Feedback {
  const inCode = new Uint8Array(MAX_SYMBOLS);
  const inGuess = new Uint8Array(MAX_SYMBOLS);
  let exact = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    const g = guess[i]!;
    if (c === g) exact++;
    else {
      inCode[c]!++;
      inGuess[g]!++;
    }
  }
  let close = 0;
  for (let s = 0; s < MAX_SYMBOLS; s++) close += Math.min(inCode[s]!, inGuess[s]!);
  return { exact, close };
}

export const sameFeedback = (a: Feedback, b: Feedback) => a.exact === b.exact && a.close === b.close;

export const sameCode = (a: Code, b: Code) => a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * The earliest guess on the same tumbler that already ruled this one out, if any.
 * If `guess` were the code, every earlier guess would have scored exactly what it scored.
 */
export function findContradiction(guess: Code, tumbler: number, earlier: GuessRecord[]): GuessRecord | null {
  for (const r of earlier) {
    if (r.tumbler === tumbler && !sameFeedback(evaluateGuess(guess, r.guess), r.feedback)) return r;
  }
  return null;
}
