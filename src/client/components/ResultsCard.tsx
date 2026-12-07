import { useState } from 'react';
import banner from '../assets/generated/banner.webp';
import { ruledOut } from '../../shared/reactions.ts';
import { bestGuess, locksOpen, resultText } from '../../shared/result.ts';
import { openPost, openSubreddit, share } from '../api/platform.ts';
import type { GameState, GameStore } from '../hooks/gameStore.ts';
import { useCountdown } from '../hooks/useCountdown.ts';
import { Sheet } from './Sheet.tsx';
import { Pegs, SymbolIcon } from './Sprite.tsx';
import { Strip } from './Strip.tsx';

type Busy = '' | 'comment' | 'join';

/** The one end card: out of guesses, chest cracked, or lock held. */
export function ResultsCard({ store, state, onClose, onPractice }: { store: GameStore; state: GameState; onClose: () => void; onPractice: () => void }) {
  const lock = state.lock!;
  const { viewer, next, skew, guesses, crew, subreddit, newer } = state;
  const me = viewer?.name ?? null;
  const countdown = useCountdown(next?.opensAt ?? null, skew);
  const [busy, setBusy] = useState<Busy>('');
  const [failed, setFailed] = useState('');
  const [joined, setJoined] = useState(false);
  const [shared, setShared] = useState('');

  const open = lock.status === 'open';
  const chestOpen = lock.crackedAt !== null;
  const mine = guesses.filter((g) => g.player.name === me);
  const best = bestGuess(guesses, me);
  const openedByMe = mine.filter((g) => g.tier === 'crack').length;
  const youCracked = chestOpen && me !== null && lock.cracker?.name === me;
  const text = me && mine.length > 0 ? resultText(lock, guesses, me) : '';

  const ribbon = !open ? (chestOpen ? 'Chest cracked' : 'The lock held') : youCracked ? 'You cracked it' : openedByMe ? (openedByMe === 1 ? 'Lock opened' : 'Locks opened') : 'Well guessed';
  const lead = youCracked
    ? `You turned the last lock of chest #${lock.number}.`
    : openedByMe
      ? `You opened ${openedByMe === 1 ? 'a lock' : `${openedByMe} locks`} for the crew.`
      : !open && chestOpen
        ? `u/${lock.cracker?.name ?? 'someone'} turned the last lock of chest #${lock.number}.`
        : !open
          ? 'Captain Ironlock keeps his gold.'
          : 'Every clue you leave helps the next player.';

  const doComment = async () => {
    setBusy('comment');
    setFailed('');
    if (!(await store.comment())) setFailed("Reddit didn't take the comment. Try again in a moment.");
    setBusy('');
  };
  const doJoin = async () => {
    setBusy('join');
    if (await store.join()) setJoined(true);
    else if (subreddit) openSubreddit(subreddit);
    setBusy('');
  };

  return (
    <Sheet label="Results" onClose={onClose} className="results">
      <div className="ribbon" style={{ backgroundImage: `url(${banner})` }}>
        <span>{ribbon}</span>
      </div>
      <p className="results-lead">{lead}</p>

      {mine.length > 0 && (
        <ul className="my-guesses" aria-label="Your guesses">
          {mine.map((g) => (
            <li key={g.id}>
              <span className="my-code">{g.guess.map((s, i) => <SymbolIcon key={i} index={s} label />)}</span>
              <Pegs exact={g.feedback.exact} close={g.feedback.close} slots={lock.difficulty.slots} />
              <span className="my-cut">{g.tier === 'crack' ? 'Opened' : `−${ruledOut(g.remainingBefore, g.remainingAfter)}`}</span>
            </li>
          ))}
        </ul>
      )}

      {!open && lock.revealed.length > 0 && (
        <p className="held-code">
          The lock that held: {lock.revealed.at(-1)!.map((s, i) => <span key={i} className="tile"><SymbolIcon index={s} label /></span>)}
        </p>
      )}

      <dl className="stats">
        <div>
          <dt>{chestOpen ? 'locks deep' : `of ${lock.difficulty.goal} locks open`}</dt>
          <dd>{lock.tumbler}</dd>
        </div>
        {best && (
          <div>
            <dt>your best cut</dt>
            <dd>{ruledOut(best.remainingBefore, best.remainingAfter)}</dd>
          </div>
        )}
        {viewer && (
          <div>
            <dt>day streak</dt>
            <dd>{viewer.streak.current}</dd>
          </div>
        )}
        {!viewer && crew.record > 0 && (
          <div>
            <dt>crew record</dt>
            <dd>{crew.record}</dd>
          </div>
        )}
      </dl>

      {lock.keyClue && (
        <p className="credit">
          <Strip clip="items.medal-drop" />
          <span>
            <b>Key Clue{open ? ' so far' : ''}:</b> {lock.keyClue.player.name === me ? 'yours' : `u/${lock.keyClue.player.name}`}, {lock.keyClue.before.toLocaleString('en-US')} codes down to {lock.keyClue.after.toLocaleString('en-US')}
          </span>
        </p>
      )}

      {newer ? (
        <button type="button" className="btn big" onClick={() => openPost(newer)}>Play today's chest</button>
      ) : viewer?.commented ? (
        <p className="posted">Posted. The crew is waiting in the comments.</p>
      ) : viewer && mine.length > 0 ? (
        <>
          <p className="preview-comment">{text}</p>
          <button type="button" className="btn" disabled={busy !== ''} onClick={() => void doComment()}>
            {busy === 'comment' ? 'Posting…' : 'Post as my comment'}
          </button>
          {failed && <p className="failed" role="alert">{failed}</p>}
        </>
      ) : null}

      <div className="results-more">
        {subreddit && viewer && (
          <button type="button" className="text-btn" disabled={busy !== '' || joined} onClick={() => void doJoin()}>
            {joined ? `Joined r/${subreddit}` : `Join r/${subreddit}`}
          </button>
        )}
        {text && (
          <button
            type="button"
            className="text-btn"
            onClick={async () => {
              const r = await share(text);
              setShared(r === 'copied' ? 'Copied' : r === 'failed' ? "Couldn't share" : 'Shared');
            }}
          >
            {shared || 'Share'}
          </button>
        )}
        <button type="button" className="text-btn" onClick={onPractice}>Practice</button>
      </div>
      {countdown && <p className="next-up">New chest in <b>{countdown}</b>. Tomorrow's codes: {next!.slots} symbols out of {next!.symbols}.</p>}
      {!open && !newer && <p className="next-up">The crew got {locksOpen(lock)}.</p>}
    </Sheet>
  );
}
