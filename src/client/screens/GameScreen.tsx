import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaptainDirector } from '../animation/captainDirector.ts';
import { openPost } from '../api/platform.ts';
import { Board } from '../components/Board.tsx';
import type { Draft } from '../components/Lock.tsx';
import { emptyDraft, LockPanel } from '../components/LockPanel.tsx';
import { FIRST_LINE, Onboarding } from '../components/Onboarding.tsx';
import { PossibilityCounter } from '../components/PossibilityCounter.tsx';
import { ResultsCard } from '../components/ResultsCard.tsx';
import { Rules } from '../components/Rules.tsx';
import { Stage, useShow } from '../components/Stage.tsx';
import { Strip } from '../components/Strip.tsx';
import { sameCode } from '../../shared/evaluate.ts';
import { lockName, locksOpen } from '../../shared/result.ts';
import { evidenceFor } from '../../shared/rules.ts';
import type { LockPublicState, LockStatus } from '../../shared/types.ts';
import type { GameState, GameStore } from '../hooks/gameStore.ts';
import { useCountdown } from '../hooks/useCountdown.ts';
import { useGuide } from '../hooks/useGuide.ts';
import { useStore } from '../hooks/useLock.ts';
import { PracticeStore } from '../practice/practiceEngine.ts';

/** Daily chest and Practice Lock share this screen; only the store behind it differs. */
export function GameScreen({ store, onSwitch }: { store: GameStore; onSwitch: () => void }) {
  const state = useStore(store);
  const practice = store.mode === 'practice';
  const director = useMemo(() => new CaptainDirector({ practice }), [practice]);
  const show = useShow(director);
  const { lock, viewer, guesses } = state;

  const [sheet, setSheet] = useState<'rules' | 'results' | null>(null);
  const [draft, setDraft] = useState<Draft>([]);
  const [busy, setBusy] = useState(false);
  const [marked, setMarked] = useState<string | null>(null);
  const [freshAfter, setFreshAfter] = useState(0);
  // Remounts the lock panel when a new lock begins.
  const [round, setRound] = useState(0);
  const opened = useRef<string | null>(null);

  useEffect(() => {
    director.start();
    const off = store.onEvent((e) => director.handle(e));
    return () => {
      off();
      director.stop();
    };
  }, [director, store]);

  const openLock = useCallback(() => {
    const s = store.getState();
    if (!s.lock) return;
    opened.current = s.lock.postId;
    setFreshAfter(s.guesses.at(-1)?.id ?? 0);
    setDraft(emptyDraft(s.lock.difficulty.slots));
    setRound((r) => r + 1);
    director.open(s.lock, s.guesses, { outOfGuesses: !!s.viewer && s.viewer.guessesUsed >= s.viewer.guessesMax });
  }, [director, store]);

  useEffect(() => {
    if (state.phase === 'ready' && lock && opened.current !== lock.postId) openLock();
  }, [state.phase, lock, openLock]);

  // ---- the tour, on request ---------------------------------------------------
  // Remembers the lock's status when it began: if that changes, the show matters more.
  const [tour, setTour] = useState<LockStatus | null>(null);
  const touring = tour !== null && tour === lock?.status;
  const closed = !!lock && lock.status !== 'open';

  const startTour = () => {
    setSheet(null);
    setTour(lock!.status);
    director.teach(FIRST_LINE, 'wag');
  };

  const endTour = () => {
    setTour(null);
    const s = store.getState();
    if (!s.lock) return;
    // A half-made code is kept; one that has been tried in the meantime is not.
    if (evidenceFor(s.lock, s.guesses).some((e) => sameCode(e.guess, draft as number[]))) setDraft(emptyDraft(s.lock.difficulty.slots));
    director.open(s.lock, s.guesses, { outOfGuesses: !!s.viewer && s.viewer.guessesUsed >= s.viewer.guessesMax });
  };

  // ---- first-time hints ---------------------------------------------------------
  const guide = useGuide(state, director, {
    off: practice || touring || opened.current === null,
    filled: draft.filter((s) => s !== null).length,
  });

  // A fresh lock empties whatever was being composed for the last one.
  const tumbler = lock?.tumbler ?? 0;
  useEffect(() => {
    if (lock) setDraft(emptyDraft(lock.difficulty.slots));
  }, [tumbler, lock?.difficulty.slots]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the one end card ---------------------------------------------------------
  // Once when you run out of guesses, or when the day is over: after the captain has had his say.
  const ended = !practice && ((closed && show.finished) || show.farewell);
  const [shownFor, setShownFor] = useState('');
  useEffect(() => {
    const key = `${lock?.postId}:${closed ? 'closed' : 'out'}`;
    if (!ended || shownFor === key) return;
    const t = setTimeout(() => {
      setShownFor(key);
      setSheet('results');
    }, 600);
    return () => clearTimeout(t);
  }, [ended, closed, lock?.postId, shownFor]);

  useEffect(() => {
    if (marked === null) return;
    document.getElementById(marked)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const t = setTimeout(() => setMarked(null), 2600);
    return () => clearTimeout(t);
  }, [marked]);

  const d = lock?.difficulty;
  return (
    <main className={`game ${practice ? 'practice' : ''} ${touring ? 'touring' : ''} ${guide.step ? `guide-${guide.step}` : ''}`}>
      <div className="theatre">
        <Stage director={director}>
          <div className="topbar">
            <h1>{practice ? 'Practice lock' : lock ? `Chest #${lock.number}` : "Captain's Chest"}</h1>
            <span className="topbar-actions">
              {practice && <button type="button" className="chip" onClick={onSwitch}>Today's chest</button>}
              <button type="button" className="chip round" aria-label="How to play" onClick={() => setSheet('rules')}>?</button>
            </span>
          </div>
        </Stage>
      </div>

      {touring ? (
        <Onboarding director={director} onDone={endTour} />
      ) : state.phase === 'error' ? (
        <div className="panel message">
          <p><b>The chest is out of reach.</b> The server didn't answer.</p>
          <button type="button" className="btn" onClick={() => store.retry()}>Try again</button>
        </div>
      ) : !lock || !d ? (
        <div className="panel message"><p>Rowing out to the chest…</p></div>
      ) : (
        <>
          <div className="panel lock-panel">
            <div className="hud">
              <PossibilityCounter value={lock.remaining} label={lock.remaining === 1 ? 'possible code left' : 'possible codes left'} />
              {!practice && <LocksMeter lock={lock} />}
              {!practice && viewer && (
                <span className="pips" role="img" aria-label={`${viewer.guessesMax - viewer.guessesUsed} of ${viewer.guessesMax} guesses left`}>
                  <span className="pips-coins">
                    {Array.from({ length: viewer.guessesMax }, (_, i) => (
                      <Strip key={i} clip="items.coin-spin" className={i < viewer.guessesMax - viewer.guessesUsed ? '' : 'spent'} />
                    ))}
                  </span>
                  <span className="counter-label">your guesses</span>
                </span>
              )}
            </div>
            {closed && !busy ? (
              practice ? (
                <PracticeDone count={lock.guessCount} onAgain={() => { (store as PracticeStore).reset(); openLock(); }} onDaily={onSwitch} />
              ) : (
                <ClosedPanel state={state} ready={show.finished} onResults={() => setSheet('results')} />
              )
            ) : (
              <LockPanel
                key={`${round}-${lock.postId}`}
                store={store}
                state={state}
                director={director}
                draft={draft}
                setDraft={setDraft}
                onMark={setMarked}
                onBusy={setBusy}
                onResults={() => setSheet('results')}
                over={show.farewell}
                onAnswered={guide.finish}
                hint={practice && store instanceof PracticeStore && guesses.length > 0 ? () => store.hint() : null}
              />
            )}
          </div>
          <Board
            lock={lock}
            guesses={guesses}
            me={viewer?.name ?? null}
            marked={marked}
            freshAfter={freshAfter}
            live={state.live}
            practice={practice}
            onReuse={lock.status === 'open' && !busy ? (code) => code.length === d.slots && setDraft([...code]) : null}
          />
        </>
      )}

      {sheet === 'rules' && d && (
        <Rules
          onClose={() => setSheet(null)}
          onReplay={touring || busy || (closed && !show.finished) ? null : startTour}
          onPractice={practice || busy ? null : onSwitch}
          {...d}
        />
      )}
      {sheet === 'results' && lock && (
        <ResultsCard store={store} state={state} onClose={() => setSheet(null)} onPractice={() => { setSheet(null); onSwitch(); }} />
      )}
    </main>
  );
}

const MAX_PADLOCKS = 5;

/** How far through the chest the crew is. Padlocks while they fit, words after that. */
function LocksMeter({ lock }: { lock: LockPublicState }) {
  const { goal } = lock.difficulty;
  const label = lock.status === 'open' ? lockName(lock, lock.tumbler) : locksOpen(lock);
  if (lock.crackedAt === null && goal > 1 && goal <= MAX_PADLOCKS) {
    return (
      <span className={`tumblers of-${goal}`} role="img" aria-label={label}>
        {Array.from({ length: goal }, (_, i) => {
          const open = i < lock.tumbler;
          return <Strip key={`${i}-${open}`} clip="items.unlock" play={open ? 'once' : undefined} ms={760} className={open ? 'done' : i === lock.tumbler ? 'now' : 'later'} />;
        })}
      </span>
    );
  }
  if (goal === 1 && lock.crackedAt === null) return null;
  return (
    <span className="depth" key={lock.tumbler}>
      <b>{label}</b>
      <span className="counter-label">{lock.crackedAt !== null ? 'chest open' : 'to the gold'}</span>
    </span>
  );
}

function ClosedPanel({ state, ready, onResults }: { state: GameState; ready: boolean; onResults: () => void }) {
  const countdown = useCountdown(state.next?.opensAt ?? null, state.skew);
  const lock = state.lock!;
  return (
    <div className="spectate">
      <p>
        {!ready ? (
          <b>Time's up…</b>
        ) : (
          <>
            <b>{lock.status === 'cracked' ? 'The chest was cracked.' : 'The lock held.'}</b> The crew got {locksOpen(lock)}.
          </>
        )}
      </p>
      <div className="try-row">
        {countdown && <p className="notice">New chest in <b>{countdown}</b></p>}
        <button type="button" className="btn ghost" disabled={!ready} onClick={onResults}>Results</button>
        {state.newer && <button type="button" className="btn" onClick={() => openPost(state.newer!)}>Today's chest</button>}
      </div>
    </div>
  );
}

function PracticeDone({ count, onAgain, onDaily }: { count: number; onAgain: () => void; onDaily: () => void }) {
  return (
    <div className="spectate">
      <p><b>Cracked in {count} {count === 1 ? 'guess' : 'guesses'}.</b> The real chest gives you three, and a whole crew to share clues with.</p>
      <div className="try-row">
        <button type="button" className="btn ghost" onClick={onAgain}>Another practice</button>
        <button type="button" className="btn" onClick={onDaily}>Today's chest</button>
      </div>
    </div>
  );
}
