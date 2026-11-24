import { useState } from 'react';
import type { CaptainDirector } from '../animation/captainDirector.ts';
import { CLOSE_EXAMPLE, EXACT_EXAMPLE, Example } from './Rules.tsx';
import { Strip } from './Strip.tsx';

const BEATS = [
  {
    line: "My chest. My code. And you lot have three guesses each to open it.",
    title: 'One chest, one code, everybody guessing',
    body: 'Every guess goes on a shared board. Read what others tried, then make yours count.',
    react: 'wag',
  },
  {
    line: 'Right symbol in the right slot? That is an Exact. I hate those.',
    title: 'Exact: right symbol, right slot',
    body: 'A gold stud for each one.',
    react: 'gulp',
  },
  {
    line: "Right symbol, wrong slot? Close. And I'll never tell you which.",
    title: 'Close: right symbol, wrong slot',
    body: 'A ring for each one. The lock never says which symbols it means.',
    react: 'nod',
  },
] as const;

/** Three beats, taught by the captain himself, then a choice of locks. */
export function Onboarding({ director, onPlay, onPractice }: { director: CaptainDirector; onPlay: () => void; onPractice: () => void }) {
  const [beat, setBeat] = useState(0);
  const b = BEATS[beat]!;
  const last = beat === BEATS.length - 1;

  const go = (i: number) => {
    setBeat(i);
    director.teach(BEATS[i]!.line, BEATS[i]!.react);
  };

  return (
    <section className="onboarding panel" aria-label="How to play">
      <div className="beat" key={beat}>
        <h2>{b.title}</h2>
        {beat === 0 && (
          <div className="beat-locks" aria-hidden="true">
            <Strip clip="items.unlock" />
          </div>
        )}
        {beat === 1 && <Example {...EXACT_EXAMPLE} />}
        {beat === 2 && <Example {...CLOSE_EXAMPLE} />}
        <p>{b.body}</p>
      </div>
      <div className="beat-nav">
        <span className="dots" aria-label={`Step ${beat + 1} of ${BEATS.length}`}>
          {BEATS.map((_, i) => (
            <i key={i} className={i === beat ? 'on' : ''} />
          ))}
        </span>
        {last ? (
          <>
            <button type="button" className="btn ghost" onClick={onPractice}>Practice first</button>
            <button type="button" className="btn" onClick={onPlay}>Play today's lock</button>
          </>
        ) : (
          <>
            <button type="button" className="btn ghost" onClick={onPlay}>Skip</button>
            <button type="button" className="btn" onClick={() => go(beat + 1)}>Next</button>
          </>
        )}
      </div>
    </section>
  );
}

export const FIRST_LINE = BEATS[0].line;
