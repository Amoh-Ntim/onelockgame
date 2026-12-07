import { locksOpen } from '../../shared/result.ts';
import type { GameState } from '../hooks/gameStore.ts';
import { useCountdown } from '../hooks/useCountdown.ts';

/** Out of guesses: the board stays live underneath. */
export function Spectate({ state, onResults }: { state: GameState; onResults: () => void }) {
  const countdown = useCountdown(state.next?.opensAt ?? null, state.skew);
  return (
    <div className="spectate">
      <p>
        <b>That's your three for today.</b> The crew has {locksOpen(state.lock!)}, and the board is still live.
      </p>
      <div className="try-row">
        {countdown && <p className="notice">New chest in <b>{countdown}</b></p>}
        <button type="button" className="btn" onClick={onResults}>Your results</button>
      </div>
    </div>
  );
}
