import { memo, useState } from 'react';
import type { GuessRecord, LockPublicState } from '../../shared/types.ts';
import { ruledOut } from '../../shared/reactions.ts';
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
  onReuse: ((r: GuessRecord) => void) | null;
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
        onClick={() => onReuse?.(r)}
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

/** Every guess anyone has made today, newest first. */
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
  marked: number | null;
  freshAfter: number;
  live: boolean;
  practice: boolean;
  onReuse: ((r: GuessRecord) => void) | null;
}) {
  const [limit, setLimit] = useState(PAGE);
  const newest = guesses.slice().reverse();
  const shown = newest.slice(0, Math.max(limit, marked ? newest.length - marked + 1 : 0));
  const { slots, tumblers } = lock.difficulty;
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
      {guesses.length === 0 ? (
        <p className="board-empty">
          {practice ? 'Pick four symbols and try the lock. Any first guess is a good guess.' : 'A clean page. Make the first guess and give the crew something to work with.'}
        </p>
      ) : (
        <ol className="rows" reversed>
          {shown.map((r, i) => {
            const prev = shown[i - 1];
            const divider = tumblers > 1 && (!prev || prev.tumbler !== r.tumbler);
            return [
              divider && (
                <li key={`t${r.tumbler}`} className="divider">
                  Tumbler {r.tumbler + 1} of {tumblers}
                </li>
              ),
              <Row
                key={r.id}
                r={r}
                mine={r.player.name === me}
                key_={!practice && lock.keyClue?.guessId === r.id}
                fresh={r.id > freshAfter}
                marked={marked === r.id}
                slots={slots}
                onReuse={onReuse}
              />,
            ];
          })}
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
