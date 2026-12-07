import type { Code, Feedback } from './types.ts';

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
 * The first piece of evidence that rules `guess` out, if any. If `guess` were the code, every
 * answered code would have scored exactly what it scored.
 */
export function findContradiction<E extends { guess: Code; feedback: Feedback }>(guess: Code, evidence: readonly E[]): E | null {
  return evidence.find((e) => !sameFeedback(evaluateGuess(guess, e.guess), e.feedback)) ?? null;
}
