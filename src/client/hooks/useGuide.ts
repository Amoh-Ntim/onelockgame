import { useEffect, useRef, useState } from 'react';
import type { CaptainDirector } from '../animation/captainDirector.ts';
import { memory } from '../api/platform.ts';
import type { GameState } from './gameStore.ts';

export type GuideStep = 'look' | 'fill' | 'try' | null;

/**
 * Teaches a first-time player while they play: one line from the captain at each moment it is
 * useful, and a nudge towards what to touch. No screens to get through.
 */
export function useGuide(state: GameState, director: CaptainDirector, opts: { off: boolean; filled: number }): { step: GuideStep; finish: () => void } {
  const [done, setDone] = useState(() => memory.get('onboarded') !== null);
  const said = useRef<GuideStep>(null);
  const { lock, viewer } = state;
  const newcomer = !done && !opts.off && lock?.status === 'open' && viewer !== null && viewer.streak.best === 0 && viewer.guessesUsed === 0;
  const slots = lock?.difficulty.slots ?? 0;
  const step: GuideStep = !newcomer ? null : opts.filled === 0 ? 'look' : opts.filled < slots ? 'fill' : 'try';

  useEffect(() => {
    if (!step || said.current === step || (step === 'look' && said.current)) return;
    said.current = step;
    if (step === 'look') director.guide(`My own parrot sold me out! Use its clues below: pick ${slots} symbols that could be my code.`, 'wag');
    else if (step === 'fill') director.guide('Gold stud: right symbol, right slot. White ring: right symbol, wrong slot.');
    else director.guide('Go on, then. Try the lock. You have three guesses.');
  }, [step, slots, director]);

  return {
    step,
    finish: () => {
      memory.set('onboarded', '1');
      setDone(true);
    },
  };
}
