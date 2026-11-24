import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaptainDirector } from '../animation/captainDirector.ts';
import { memory } from '../api/platform.ts';
import { Board } from '../components/Board.tsx';
import type { Draft } from '../components/Lock.tsx';
import { emptyDraft, LockPanel } from '../components/LockPanel.tsx';
import { FIRST_LINE, Onboarding } from '../components/Onboarding.tsx';
import { PossibilityCounter } from '../components/PossibilityCounter.tsx';
import { ResultsCard } from '../components/ResultsCard.tsx';
import { Rules } from '../components/Rules.tsx';
import { Stage, useShow } from '../components/Stage.tsx';
import { Strip } from '../components/Strip.tsx';
import type { GameStore } from '../hooks/gameStore.ts';
import { useCountdown } from '../hooks/useCountdown.ts';
import { useStore } from '../hooks/useLock.ts';
import { PracticeStore } from '../practice/practiceEngine.ts';

/** Daily lock and Practice Lock share this screen; only the store behind it differs. */
export function GameScreen({ store, onSwitch }: { store: GameStore; onSwitch: () => void }) {
  const state = useStore(store);
  const practice = store.mode === 'practice';
  const director = useMemo(() => new CaptainDirector({ practice }), [practice]);
  const show = useShow(director);
  const { lock, viewer, guesses } = state;

  const [intro, setIntro] = useState(() => !practice && memory.get('onboarded') === null);
  const [sheet, setSheet] = useState<'rules' | 'results' | null>(null);
  const [draft, setDraft] = useState<Draft>([]);
  const [busy, setBusy] = useState(false);
  const [marked, setMarked] = useState<number | null>(null);
  const [freshAfter, setFreshAfter] = useState(0);
  // Remounts the lock panel when a new lock or tumbler begins.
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

  // Someone who already has a streak does not need the tour.
  const seasoned = (viewer?.streak.best ?? 0) > 0;
  const touring = intro && !seasoned && lock?.status === 'open';

  useEffect(() => {
    if (state.phase !== 'ready' || !lock || opened.current === lock.postId) return;
    openLock();
    if (touring) director.teach(FIRST_LINE, 'wag');
  }, [state.phase, lock, openLock, touring, director]);

  // A fresh tumbler empties whatever was being composed for the last one.
  const tumbler = lock?.tumbler ?? 0;
  useEffect(() => {
    if (lock) setDraft(emptyDraft(lock.difficulty.slots));
  }, [tumbler, lock?.difficulty.slots]); // eslint-disable-line react-hooks/exhaustive-deps

  // The results arrive when the captain has finished his scene.
  const closed = !!lock && lock.status !== 'open';
  useEffect(() => {
    if (!practice && closed && show.finished) {
      const t = setTimeout(() => setSheet('results'), 700);
      return () => clearTimeout(t);
    }
  }, [practice, closed, show.finished]);

  useEffect(() => {
    if (marked === null) return;
    document.getElementById(`guess-${marked}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const t = setTimeout(() => setMarked(null), 2600);
    return () => clearTimeout(t);
  }, [marked]);

  const endIntro = () => {
    memory.set('onboarded', '1');
    setIntro(false);
    openLock();
  };

  const d = lock?.difficulty;
  return (
    <main className={`game ${practice ? 'practice' : ''} ${touring ? 'touring' : ''}`}>
      <div className="theatre">
        <Stage director={director}>
          <div className="topbar">
            <h1>{practice ? 'Practice lock' : lock ? `Lock #${lock.number}` : 'One Lock'}</h1>
            <span className="topbar-actions">
              <button type="button" className="chip" onClick={onSwitch}>{practice ? "Today's lock" : 'Practice'}</button>
              <button type="button" className="chip round" aria-label="How to play" onClick={() => setSheet('rules')}>?</button>
            </span>
          </div>
        </Stage>
      </div>

      {touring ? (
        <Onboarding
          director={director}
          onPlay={endIntro}
          onPractice={() => {
            memory.set('onboarded', '1');
            onSwitch();
          }}
        />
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
              {d.tumblers > 1 && (
                <span className="tumblers" role="img" aria-label={`Tumbler ${Math.min(lock.tumbler + 1, d.tumblers)} of ${d.tumblers}`}>
                  {Array.from({ length: d.tumblers }, (_, i) => {
                    const open = lock.status === 'cracked' || i < lock.tumbler;
                    return <Strip key={`${i}-${open}`} clip="items.unlock" frame={0} play={open ? 'once' : undefined} ms={760} className={open ? 'done' : i === lock.tumbler ? 'now' : 'later'} />;
                  })}
                </span>
              )}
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
                onPractice={onSwitch}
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
            onReuse={lock.status === 'open' && !busy ? (r) => r.guess.length === d.slots && setDraft([...r.guess]) : null}
          />
        </>
      )}

      {sheet === 'rules' && d && <Rules onClose={() => setSheet(null)} {...d} />}
      {sheet === 'results' && lock && (
        <ResultsCard state={state} onClose={() => setSheet(null)} onPractice={() => { setSheet(null); onSwitch(); }} />
      )}
    </main>
  );
}

function ClosedPanel({ state, ready, onResults }: { state: ReturnType<GameStore['getState']>; ready: boolean; onResults: () => void }) {
  const countdown = useCountdown(state.next?.opensAt ?? null, state.skew);
  const cracked = state.lock!.status === 'cracked';
  return (
    <div className="spectate">
      <p>
        {!ready ? (
          <b>{cracked ? 'The last pin drops…' : "Time's up…"}</b>
        ) : (
          <>
            <b>{cracked ? 'The chest is open!' : 'The lock held.'}</b>{' '}
            {cracked ? `It took ${state.lock!.guessCount} guesses.` : 'The captain keeps his gold tonight.'}
          </>
        )}
      </p>
      <div className="try-row">
        {countdown && <p className="notice">Next chest in <b>{countdown}</b></p>}
        <button type="button" className="btn" disabled={!ready} onClick={onResults}>See results</button>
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
        <button type="button" className="btn" onClick={onDaily}>Today's lock</button>
      </div>
    </div>
  );
}
