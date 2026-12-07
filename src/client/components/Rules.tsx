import { Pegs, SymbolIcon } from './Sprite.tsx';
import { Sheet } from './Sheet.tsx';

/** A worked example: the code on top, a guess below, and what the lock would say. */
export function Example({ code, guess, exact, close, highlight }: { code: number[]; guess: number[]; exact: number; close: number; highlight: number[] }) {
  return (
    <div className="example">
      <span className="example-label">Code</span>
      <span className="example-code">{code.map((s, i) => <span key={i} className="tile"><SymbolIcon index={s} label /></span>)}</span>
      <span />
      <span className="example-label">Guess</span>
      <span className="example-code">
        {guess.map((s, i) => (
          <span key={i} className={`tile ${highlight.includes(i) ? 'lit' : 'dim'}`} style={{ animationDelay: `${500 + i * 120}ms` }}>
            <SymbolIcon index={s} label />
          </span>
        ))}
      </span>
      <Pegs exact={exact} close={close} slots={code.length} />
    </div>
  );
}

export const EXACT_EXAMPLE = { code: [0, 1, 2, 3], guess: [0, 5, 2, 4], exact: 2, close: 0, highlight: [0, 2] };
export const CLOSE_EXAMPLE = { code: [0, 1, 2, 3], guess: [1, 5, 4, 0], exact: 0, close: 2, highlight: [0, 3] };

type Props = {
  onClose: () => void;
  /** null when the captain is too busy to teach. */
  onReplay: (() => void) | null;
  onPractice: (() => void) | null;
  slots: number;
  symbols: number;
  goal: number;
};

export function Rules({ onClose, onReplay, onPractice, slots, symbols, goal }: Props) {
  return (
    <Sheet label="How to play" onClose={onClose} className="rules">
      <h2>How to play</h2>
      <p>
        One chest for the whole crew. Crack {goal === 1 ? 'its lock' : `its ${goal} locks`} together: you each get 3 guesses a day, and everyone's clues land on one board. Codes are {slots} symbols out of {symbols}; repeats count.
      </p>
      <h3><i className="peg exact" /> Exact</h3>
      <p>Right symbol, right slot.</p>
      <Example {...EXACT_EXAMPLE} />
      <h3><i className="peg close" /> Close</h3>
      <p>Right symbol, wrong slot.</p>
      <Example {...CLOSE_EXAMPLE} />
      <h3>Credit</h3>
      <p><b>Cracker</b> opens the chest. <b>Key Clue</b> is the sharpest guess of the day. <b>Streak</b> grows with one guess a day.</p>
      <div className="rules-more">
        {onReplay && <button type="button" className="btn ghost" onClick={onReplay}>Replay the tour</button>}
        {onPractice && <button type="button" className="btn ghost" onClick={onPractice}>Practice lock</button>}
      </div>
    </Sheet>
  );
}
