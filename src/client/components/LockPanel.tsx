import { useEffect, useRef, useState } from 'react';
import type { CaptainDirector } from '../animation/captainDirector.ts';
import { wait } from '../animation/spring.ts';
import { promptLogin } from '../api/platform.ts';
import type { GameState, GameStore } from '../hooks/gameStore.ts';
import { useCountdown } from '../hooks/useCountdown.ts';
import { prefersReducedMotion } from '../hooks/useReducedMotion.ts';
import { findContradiction, sameCode } from '../../shared/evaluate.ts';
import { ruledOut } from '../../shared/reactions.ts';
import type { GuessRecord } from '../../shared/types.ts';
import { type Draft, Lock } from './Lock.tsx';
import { bestGuess } from './ResultsCard.tsx';
import { SymbolPicker } from './SymbolPicker.tsx';
import { TumblerReveal } from './TumblerReveal.tsx';

const STREAK_MILESTONES = [7, 30, 100, 365];

type Phase = { name: 'compose' } | { name: 'sending' } | { name: 'reveal' | 'result'; record: GuessRecord; shown: number };

export const emptyDraft = (slots: number): Draft => Array.from({ length: slots }, () => null);

type Props = {
  store: GameStore;
  state: GameState;
  director: CaptainDirector;
  draft: Draft;
  setDraft: (d: Draft) => void;
  onMark: (id: number) => void;
  onBusy: (busy: boolean) => void;
  onPractice: () => void;
  hint: (() => number[] | null) | null;
};

/** Compose a guess, send it, watch the pins answer. */
export function LockPanel({ store, state, director, draft, setDraft, onMark, onBusy, onPractice, hint }: Props) {
  const lock = state.lock!;
  const { viewer, guesses } = state;
  const { slots, symbols } = lock.difficulty;
  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<Phase>({ name: 'compose' });
  const [notice, setNotice] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const left = viewer ? Math.max(0, viewer.guessesMax - viewer.guessesUsed) : 0;
  const full = draft.every((s) => s !== null);
  const duplicate = full && guesses.find((g) => g.tumbler === lock.tumbler && sameCode(g.guess, draft as number[]));
  const composing = phase.name === 'compose';

  const pick = (s: number) => {
    if (!composing) return;
    director.focus('picker');
    setNotice('');
    const next = [...draft];
    next[active] = s;
    setDraft(next);
    const empty = next.indexOf(null);
    const after = next.findIndex((v, i) => i > active && v === null);
    setActive(after >= 0 ? after : empty >= 0 ? empty : Math.min(active + 1, slots - 1));
  };

  const back = () => {
    if (!composing) return;
    // Clear the selected slot, or step back to the last filled one.
    let i = active;
    if (draft[i] === null) {
      i = draft.findLastIndex((v, j) => j < active && v !== null);
      if (i < 0) i = draft.findLastIndex((v) => v !== null);
      if (i < 0) return;
    }
    const next = [...draft];
    next[i] = null;
    setDraft(next);
    setActive(i);
  };

  const compose = () => {
    setPhase({ name: 'compose' });
    setDraft(emptyDraft(slots));
    setActive(0);
    setNotice('');
  };

  const submit = async () => {
    if (!composing || !full || duplicate) return;
    const guess = draft as number[];
    setPhase({ name: 'sending' });
    onBusy(true);
    director.focus('chest');
    const res = await store.submit(guess);
    if (!alive.current) return store.release();
    if (!res.ok) {
      store.release();
      onBusy(false);
      setPhase({ name: 'compose' });
      setNotice(res.message);
      if (res.code === 'TUMBLER_MOVED') setDraft(emptyDraft(slots));
      return;
    }
    const { record } = res;
    const pins = record.feedback.exact + record.feedback.close;
    const beat = prefersReducedMotion() ? 60 : 270;
    setPhase({ name: 'reveal', record, shown: 0 });
    await wait(beat * 1.6);
    for (let i = 1; i <= pins; i++) {
      if (alive.current) setPhase({ name: 'reveal', record, shown: i });
      await wait(beat);
    }
    if (!pins) await wait(beat * 1.5);
    store.release();
    onBusy(false);
    if (!alive.current) return;
    setPhase({ name: 'result', record, shown: pins });
    const { viewer: v } = res;
    if (store.mode === 'daily' && res.lock.status === 'open') {
      if (v.guessesUsed === 1 && STREAK_MILESTONES.includes(v.streak.current)) director.streak(v.streak.current);
      if (v.guessesUsed >= v.guessesMax) director.outOfGuesses();
    }
  };

  // Physical keyboards: 1-8 pick, Backspace clears, Enter tries the lock.
  const keys = useRef({ pick, back, submit, compose, phase });
  keys.current = { pick, back, submit, compose, phase };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const k = keys.current;
      const n = Number(e.key);
      if (n >= 1 && n <= symbols) k.pick(n - 1);
      else if (e.key === 'Backspace') k.back();
      // Enter on a focused button already means that button.
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) void k.submit();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [symbols]);

  // ---- nothing left to guess --------------------------------------------------
  if (composing && lock.status === 'open' && viewer && left === 0)
    return <Spectate state={state} onPractice={onPractice} onMark={onMark} />;

  const record = phase.name === 'reveal' || phase.name === 'result' ? phase.record : null;
  const shownCode: Draft = record ? record.guess : draft;

  return (
    <>
      <div className="code-row">
        <Lock
          draft={shownCode}
          active={active}
          locked={!composing}
          snapped={phase.name === 'sending' || phase.name === 'reveal'}
          onSlot={(i) => {
            director.focus('picker');
            // Tapping the selected slot again empties it.
            if (i === active && draft[i] !== null) {
              const next = [...draft];
              next[i] = null;
              setDraft(next);
            }
            setActive(i);
          }}
        />
        {composing && (
          <button type="button" className="erase" aria-label="Erase" disabled={draft.every((s) => s === null)} onClick={back}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5h11v14H9l-6-7zM12 9.5l5 5M17 9.5l-5 5" />
            </svg>
          </button>
        )}
      </div>

      {record ? (
        <div className="outcome">
          <TumblerReveal feedback={record.feedback} slots={slots} shown={phase.name === 'reveal' ? phase.shown : slots} opened={phase.name === 'result' && record.tier === 'crack'} />
          <div className="outcome-text" role="status" key={phase.name}>
            {phase.name === 'result' && <Outcome record={record} guesses={guesses} slots={slots} onMark={onMark} />}
          </div>
          {phase.name === 'result' && lock.status === 'open' && (
            <button type="button" className="btn" onClick={compose} autoFocus>
              {store.mode === 'practice' ? 'Guess again' : left > 0 ? `Guess again (${left} left)` : 'Watch the crew'}
            </button>
          )}
        </div>
      ) : (
        <>
          <SymbolPicker symbols={symbols} disabled={!composing} onPick={pick} />
          <div className="try-row">
            <p className="notice" role="status">
              {notice || (duplicate ? `${duplicate.player.name === viewer?.name ? 'You' : duplicate.player.name} already tried that (guess ${duplicate.id}).` : '')}
            </p>
            {hint && (
              <button
                type="button"
                className="btn ghost"
                disabled={!composing}
                onClick={() => {
                  const code = hint();
                  if (code) setDraft(code);
                  setNotice('This code fits every clue so far.');
                }}
              >
                Show me one
              </button>
            )}
            {viewer ? (
              <button type="button" className="btn" disabled={!full || !!duplicate || !composing} onClick={() => void submit()}>
                {phase.name === 'sending' ? 'Turning…' : 'Try the lock'}
              </button>
            ) : (
              <button type="button" className="btn" onClick={promptLogin}>
                Log in to guess
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}

function Outcome({ record, guesses, slots, onMark }: { record: GuessRecord; guesses: GuessRecord[]; slots: number; onMark: (id: number) => void }) {
  const { exact, close } = record.feedback;
  if (exact === slots) return <p><b>It opens!</b></p>;
  const answer = exact + close === 0 ? 'Nothing at all.' : `${exact} exact, ${close} close.`;
  if (record.wasted) {
    const c = findContradiction(record.guess, record.tumbler, guesses.filter((g) => g.id < record.id));
    return (
      <p>
        <b>{answer}</b>{' '}
        {c ? (
          <>
            This couldn't be the code. <button type="button" className="link" onClick={() => onMark(c.id)}>Guess {c.id}</button> had ruled it out.
          </>
        ) : (
          'Earlier guesses had already ruled it out.'
        )}
        {record.remainingAfter < record.remainingBefore && ` Still, it cut ${ruledOut(record.remainingBefore, record.remainingAfter)} of what was left.`}
      </p>
    );
  }
  const share = ruledOut(record.remainingBefore, record.remainingAfter);
  return (
    <p>
      <b>{answer}</b> {record.isKeyClue ? 'Best clue of the day: it' : 'It'} ruled out {share} of what was left.
    </p>
  );
}

function Spectate({ state, onPractice, onMark }: { state: GameState; onPractice: () => void; onMark: (id: number) => void }) {
  const { next, skew, viewer, guesses } = state;
  const countdown = useCountdown(next?.opensAt ?? null, skew);
  const best = bestGuess(guesses, viewer!.name);
  return (
    <div className="spectate">
      <p>
        <b>That's your three for today.</b> The board is still live, so stay and watch the captain squirm.
      </p>
      {best && (
        <p className="spectate-best">
          Your best: <button type="button" className="link" onClick={() => onMark(best.id)}>guess {best.id}</button> ruled out{' '}
          {ruledOut(best.remainingBefore, best.remainingAfter)}.
        </p>
      )}
      <div className="try-row">
        {countdown && <p className="notice">Next lock in <b>{countdown}</b></p>}
        <button type="button" className="btn" onClick={onPractice}>Practice lock</button>
      </div>
    </div>
  );
}
