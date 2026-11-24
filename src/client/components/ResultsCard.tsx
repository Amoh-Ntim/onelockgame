import { useState } from 'react';
import banner from '../assets/generated/banner.webp';
import type { GuessRecord, LockPublicState } from '../../shared/types.ts';
import { eliminationRatio, ruledOut } from '../../shared/reactions.ts';
import { share } from '../api/platform.ts';
import type { GameState } from '../hooks/gameStore.ts';
import { formatDuration, useCountdown } from '../hooks/useCountdown.ts';
import { Sheet } from './Sheet.tsx';
import { SymbolIcon } from './Sprite.tsx';
import { Strip } from './Strip.tsx';

export function bestGuess(guesses: GuessRecord[], me: string | null): GuessRecord | null {
  let best: GuessRecord | null = null;
  for (const g of guesses) {
    if (g.player.name !== me || g.wasted) continue;
    if (!best || eliminationRatio(g.remainingBefore, g.remainingAfter) > eliminationRatio(best.remainingBefore, best.remainingAfter)) best = g;
  }
  return best;
}

/** Spoiler-free: says how it went, never what the code was. */
export function shareText(lock: LockPublicState, best: GuessRecord | null): string {
  const lines =
    lock.status === 'cracked'
      ? [
          `One Lock #${lock.number}: cracked in ${lock.guessCount} guesses (${formatDuration((lock.crackedAt ?? lock.openedAt) - lock.openedAt)})`,
          lock.cracker && `Cracker: u/${lock.cracker.name}`,
          lock.keyClue && `Key Clue: u/${lock.keyClue.player.name} (${lock.keyClue.before.toLocaleString('en-US')} to ${lock.keyClue.after.toLocaleString('en-US')})`,
        ]
      : [`One Lock #${lock.number}: the captain held on against ${lock.guessCount} guesses. ${lock.remaining.toLocaleString('en-US')} codes were left.`];
  if (best) lines.push(`My best guess ruled out ${ruledOut(best.remainingBefore, best.remainingAfter)}.`);
  return lines.filter(Boolean).join('\n');
}

export function ResultsCard({ state, onClose, onPractice }: { state: GameState; onClose: () => void; onPractice: () => void }) {
  const lock = state.lock!;
  const { viewer, next, skew, guesses } = state;
  const countdown = useCountdown(next?.opensAt ?? null, skew);
  const [shared, setShared] = useState('');
  const best = bestGuess(guesses, viewer?.name ?? null);
  const cracked = lock.status === 'cracked';
  const youDidIt = cracked && viewer !== null && lock.cracker?.name === viewer.name;

  return (
    <Sheet label="Results" onClose={onClose} className="results">
      <div className="ribbon" style={{ backgroundImage: `url(${banner})` }}>
        <span>{cracked ? 'Chest cracked' : 'The lock held'}</span>
      </div>
      <p className="results-lead">
        {cracked ? (
          <>
            {youDidIt ? 'You made' : <><b>u/{lock.cracker?.name ?? 'someone'}</b> made</>} the guess that opened lock #{lock.number}.
          </>
        ) : (
          <>
            Captain Ironlock keeps his gold. {lock.remaining.toLocaleString('en-US')} {lock.remaining === 1 ? 'code was' : 'codes were'} still possible.
          </>
        )}
      </p>

      {lock.revealed.length > 0 && (
        <div className="reveal-codes">
          {lock.revealed.map((code, t) => (
            <div key={t} className="reveal-code" aria-label={`Code ${t + 1}`}>
              {code.map((s, i) => (
                <span key={i} className="tile" style={{ animationDelay: `${200 + (t * code.length + i) * 90}ms` }}>
                  <SymbolIcon index={s} label />
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      <dl className="stats">
        <div>
          <dt>Guesses</dt>
          <dd>{lock.guessCount}</dd>
        </div>
        {cracked && lock.crackedAt && (
          <div>
            <dt>Time</dt>
            <dd>{formatDuration(lock.crackedAt - lock.openedAt)}</dd>
          </div>
        )}
        {viewer && (
          <div>
            <dt>Your streak</dt>
            <dd>{viewer.streak.current} {viewer.streak.current === 1 ? 'day' : 'days'}</dd>
          </div>
        )}
      </dl>

      <ul className="credits">
        {lock.keyClue && (
          <li>
            <Strip clip="items.medal-drop" />
            <span>
              <b>Key Clue</b> u/{lock.keyClue.player.name} took it from {lock.keyClue.before.toLocaleString('en-US')} to {lock.keyClue.after.toLocaleString('en-US')} with guess {lock.keyClue.guessId}
            </span>
          </li>
        )}
        {best && (
          <li>
            <Strip clip="items.coin-spin" />
            <span>
              <b>Your best guess</b> ruled out {ruledOut(best.remainingBefore, best.remainingAfter)} of what was left
            </span>
          </li>
        )}
      </ul>

      <div className="results-actions">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            const r = await share(shareText(lock, best));
            setShared(r === 'copied' ? 'Copied' : r === 'failed' ? "Couldn't share" : 'Shared');
          }}
        >
          {shared || 'Share result'}
        </button>
        <button type="button" className="btn ghost" onClick={onPractice}>
          Practice lock
        </button>
      </div>
      {next && countdown && (
        <p className="next-up">
          Next chest in <b>{countdown}</b>: {next.difficulty.slots} slots, {next.difficulty.symbols} symbols
          {next.difficulty.tumblers > 1 && `, ${next.difficulty.tumblers} tumblers`}
        </p>
      )}
    </Sheet>
  );
}
