import { Fragment, memo, useState } from 'react';
import { lockName } from '../../shared/result.ts';
import type { Clue, Code, GuessRecord, LockPublicState } from '../../shared/types.ts';
import { ruledOut } from '../../shared/reactions.ts';
import { Strip } from './Strip.tsx';
import { Pegs, SymbolIcon, symbolName } from './Sprite.tsx';

const PAGE = 60;

function Avatar({ name, url }: { name: string; url: string | null }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="avatar" aria-hidden="true">
      {url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const Row = memo(function Row({
  r,
  mine,
  key_,
  fresh,
  marked,
  slots,
  onReuse,
}: {
  r: GuessRecord;
  mine: boolean;
  key_: boolean;
  fresh: boolean;
  marked: boolean;
  slots: number;
  onReuse: ((code: Code) => void) | null;
}) {
  return (
    <li id={`guess-${r.id}`} className={`row ${key_ ? 'key' : ''} ${mine ? 'mine' : ''} ${fresh ? 'fresh' : ''} ${marked ? 'marked' : ''}`}>
      <span className="row-no">{r.id}</span>
      <Avatar name={r.player.name} url={r.player.snoovatarUrl} />
      <span className="row-who">
        <span className="row-name">{mine ? 'You' : r.player.name}</span>
        {key_ && <span className="tag tag-key">Key Clue</span>}
        {r.wasted && <span className="tag">Wasted</span>}
        {r.tier === 'crack' && <span className="tag tag-key">Opened it</span>}
      </span>
      <Pegs exact={r.feedback.exact} close={r.feedback.close} slots={slots} />
      <button
        type="button"
        className="row-code"
        disabled={!onReuse}
        aria-label={`${r.guess.map(symbolName).join(', ')}. Copy to your code.`}
        onClick={() => onReuse?.(r.guess)}
      >
        {r.guess.map((s, i) => (
          <SymbolIcon key={i} index={s} />
        ))}
      </button>
      <span className="row-cut">
        {r.tier === 'crack' ? (
          <b>Cracked</b>
        ) : (
          <>
            {r.remainingAfter.toLocaleString('en-US')} left <b>−{ruledOut(r.remainingBefore, r.remainingAfter)}</b>
          </>
        )}
      </span>
    </li>
  );
});

const ClueRow = memo(function ClueRow({ c, n, marked, slots, onReuse }: { c: Clue; n: number; marked: boolean; slots: number; onReuse: ((code: Code) => void) | null }) {
  return (
    <li id={`clue-${n}`} className={`row clue ${marked ? 'marked' : ''}`}>
      <span className="avatar avatar-parrot" aria-hidden="true">
        <Strip clip="parrot.perched" />
      </span>
      <button type="button" className="row-code" disabled={!onReuse} aria-label={`Parrot clue ${n}: ${c.guess.map(symbolName).join(', ')}. Copy to your code.`} onClick={() => onReuse?.(c.guess)}>
        {c.guess.map((s, i) => (
          <SymbolIcon key={i} index={s} />
        ))}
      </button>
      <Pegs exact={c.feedback.exact} close={c.feedback.close} slots={slots} />
      <span className="clue-no"><i>Clue </i>{n}</span>
    </li>
  );
});

/** Every guess anyone has made today, newest first, above the parrot's clues for this lock. */
export function Board({
  lock,
  guesses,
  me,
  marked,
  freshAfter,
  live,
  practice,
  onReuse,
}: {
  lock: LockPublicState;
  guesses: GuessRecord[];
  me: string | null;
  marked: string | null;
  freshAfter: number;
  live: boolean;
  practice: boolean;
  onReuse: ((code: Code) => void) | null;
}) {
  const [limit, setLimit] = useState(PAGE);
  const newest = guesses.slice().reverse();
  const markedId = Number(marked?.match(/^guess-(\d+)$/)?.[1] ?? 0);
  const shown = newest.slice(0, Math.max(limit, markedId ? newest.length - markedId + 1 : 0));
  const { slots, goal } = lock.difficulty;
  // Once a day has more than one lock, say which lock each stretch of the log belongs to.
  const named = !practice && (goal > 1 || lock.tumbler > 0);
  const current = shown.filter((r) => r.tumbler === lock.tumbler);
  const earlier = shown.slice(current.length);
  const row = (r: GuessRecord) => (
    <Row
      key={r.id}
      r={r}
      mine={r.player.name === me}
      key_={!practice && lock.keyClue?.guessId === r.id}
      fresh={r.id > freshAfter}
      marked={marked === `guess-${r.id}`}
      slots={slots}
      onReuse={onReuse}
    />
  );
  return (
    <section className="board" aria-label="Shared board">
      <header className="board-head">
        <h2>{practice ? 'Your guesses' : "Captain's log"}</h2>
        {!practice && lock.status === 'open' && (
          <span className={`live ${live ? 'on' : ''}`}>{live ? 'Live' : 'Reconnecting'}</span>
        )}
        <span className="legend">
          <i className="peg exact" /> exact <i className="peg close" /> close
        </span>
      </header>
      {guesses.length === 0 && lock.clues.length === 0 ? (
        <p className="board-empty">Pick four symbols and try the lock. Any first guess is a good guess.</p>
      ) : (
        <ol className="rows">
          {lock.status === 'open' && (
            <>
              {named && <li className="divider">{lockName(lock, lock.tumbler)}</li>}
              {current.map(row)}
              {lock.clues
                .map((c, i) => <ClueRow key={`c${lock.tumbler}-${i}`} c={c} n={i + 1} marked={marked === `clue-${i + 1}`} slots={slots} onReuse={onReuse} />)
                .reverse()}
            </>
          )}
          {(lock.status === 'open' ? earlier : shown).map((r, i, list) => (
            <Fragment key={r.id}>
              {named && list[i - 1]?.tumbler !== r.tumbler && <li className="divider">{lockName(lock, r.tumbler)}</li>}
              {row(r)}
            </Fragment>
          ))}
        </ol>
      )}
      {shown.length < newest.length && (
        <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>
          Show {Math.min(PAGE, newest.length - shown.length)} older guesses
        </button>
      )}
    </section>
  );
}
