import { useEffect, useRef } from 'react';
import { ClipPlayer, type Cue, cues } from '../animation/clipPlayer.ts';
import { preloadClips } from '../animation/clipSource.ts';
import { prefersReducedMotion } from '../hooks/useReducedMotion.ts';

/** charge: a glint in the lock. slam: springs open and is slammed shut. open: the finale. */
export type ChestState = 'closed' | 'charge' | 'slam' | 'open' | 'opened';

const CUES: Record<ChestState, Cue[]> = {
  closed: cues('items.chest-charge', [[0, 1000]]),
  charge: cues('items.chest-charge', [[1, 110], [2, 130], [3, 320], [4, 140], [5, 200]]),
  slam: cues('items.chest-open', [[1, 160], [2, 90], [3, 260]]).concat(cues('items.chest-slam', [[2, 90], [3, 70], [4, 240], [5, 300]])),
  open: cues('items.chest-open', [[1, 520], [2, 110], [3, 110], [4, 130], [5, 600]]),
  opened: cues('items.chest-open', [[5, 1000]]),
};

const REDUCED: Partial<Record<ChestState, Cue[]>> = { charge: CUES.closed, slam: CUES.closed, open: CUES.opened };

export function Chest({ state, hidden }: { state: ChestState; hidden: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ClipPlayer | null>(null);

  useEffect(() => {
    player.current = new ClipPlayer(canvas.current!, { w: 270, h: 258, ax: 135, ay: 252 });
    void preloadClips(['items.chest-charge', 'items.chest-open', 'items.chest-slam']);
    return () => player.current?.destroy();
  }, []);

  useEffect(() => {
    void player.current?.play((prefersReducedMotion() && REDUCED[state]) || CUES[state]);
  }, [state]);

  return (
    <div className={`chest chest-${state} ${hidden ? 'away' : ''}`} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
