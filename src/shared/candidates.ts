import { evaluateGuess, sameFeedback } from './evaluate.ts';
import type { Code, Difficulty, Feedback } from './types.ts';

type Size = Pick<Difficulty, 'slots' | 'symbols'>;

/** The set of codes still possible for one tumbler, stored as a bitset (262,144 codes = 32 KB). */
export class CandidateSet {
  readonly size: Size;
  readonly total: number;
  readonly bits: Uint8Array;
  count: number;

  constructor(size: Size, bits?: Uint8Array) {
    this.size = size;
    this.total = size.symbols ** size.slots;
    const bytes = Math.ceil(this.total / 8);
    if (bits) {
      if (bits.length !== bytes) throw new Error(`bitset is ${bits.length} bytes, expected ${bytes}`);
      this.bits = bits;
      this.count = 0;
      for (let i = 0; i < this.total; i++) if (this.hasIndex(i)) this.count++;
    } else {
      this.bits = new Uint8Array(bytes).fill(0xff);
      const spare = bytes * 8 - this.total;
      if (spare) this.bits[bytes - 1]! &= 0xff >> spare;
      this.count = this.total;
    }
  }

  private hasIndex(i: number) {
    return (this.bits[i >> 3]! & (1 << (i & 7))) !== 0;
  }

  indexOf(code: Code): number {
    let i = 0;
    for (const s of code) i = i * this.size.symbols + s;
    return i;
  }

  codeAt(index: number): Code {
    const code = new Array<number>(this.size.slots);
    for (let s = this.size.slots - 1; s >= 0; s--) {
      code[s] = index % this.size.symbols;
      index = Math.floor(index / this.size.symbols);
    }
    return code;
  }

  has(code: Code): boolean {
    return this.hasIndex(this.indexOf(code));
  }

  /** Drops every code that would not have answered `guess` with `feedback`. */
  filter(guess: Code, feedback: Feedback): void {
    for (let i = 0; i < this.total; i++) {
      if (this.hasIndex(i) && !sameFeedback(evaluateGuess(this.codeAt(i), guess), feedback)) {
        this.bits[i >> 3]! &= ~(1 << (i & 7));
        this.count--;
      }
    }
  }

  /** The nth remaining code (0-based), or null if there are fewer. */
  nth(n: number): Code | null {
    for (let i = 0; i < this.total; i++) if (this.hasIndex(i) && n-- === 0) return this.codeAt(i);
    return null;
  }
}
