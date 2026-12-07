// How a day went, in words. Spoiler-free: never says what a code was. The server posts exactly the
// text the player was shown.
import { eliminationRatio, ruledOut } from './reactions.ts';
import type { GuessRecord, LockPublicState } from './types.ts';

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export const locksOpen = (lock: LockPublicState) =>
  lock.crackedAt !== null ? many(lock.tumbler, 'lock') + ' deep' : `${lock.tumbler} of ${many(lock.difficulty.goal, 'lock')} open`;

/** What to call one lock of the day. */
export const lockName = (lock: LockPublicState, tumbler: number) =>
  tumbler < lock.difficulty.goal ? `Lock ${tumbler + 1} of ${lock.difficulty.goal}` : `Deep lock ${tumbler - lock.difficulty.goal + 1}`;

export function bestGuess(guesses: GuessRecord[], me: string | null): GuessRecord | null {
  let best: GuessRecord | null = null;
  for (const g of guesses) {
    if (g.player.name !== me || g.wasted || g.tier === 'crack') continue;
    if (!best || eliminationRatio(g.remainingBefore, g.remainingAfter) > eliminationRatio(best.remainingBefore, best.remainingAfter)) best = g;
  }
  return best;
}

export function resultText(lock: LockPublicState, guesses: GuessRecord[], me: string): string {
  const mine = guesses.filter((g) => g.player.name === me);
  const opened = mine.filter((g) => g.tier === 'crack').length;
  const best = bestGuess(guesses, me);
  const parts: string[] = [];
  if (lock.cracker?.name === me) parts.push('I opened the chest!');
  else if (opened) parts.push(`I opened ${many(opened, 'lock')}.`);
  if (lock.keyClue?.player.name === me) parts.push('Key Clue of the day so far.');
  if (best) parts.push(`My best guess ruled out ${ruledOut(best.remainingBefore, best.remainingAfter)}.`);
  if (!parts.length) parts.push(`${many(mine.length, 'guess', 'guesses')} at the captain's chest.`);
  return `Captain's Chest #${lock.number}: ${parts.join(' ')} The crew has ${lock.crackedAt !== null ? `the chest open, ${locksOpen(lock)}` : locksOpen(lock)}.`;
}
