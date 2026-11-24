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

export function Rules({ onClose, slots, symbols, tumblers }: { onClose: () => void; slots: number; symbols: number; tumblers: number }) {
  return (
    <Sheet label="How to play" onClose={onClose} className="rules">
      <h2>How to play</h2>
      <p>
        Everyone shares one chest. You each get 3 guesses a day, and every guess lands on the same board. Today: {slots} slots, {symbols} symbols, repeats allowed
        {tumblers > 1 && `, ${tumblers} tumblers in a row`}.
      </p>
      <h3><i className="peg exact" /> Exact</h3>
      <p>Right symbol, right slot.</p>
      <Example {...EXACT_EXAMPLE} />
      <h3><i className="peg close" /> Close</h3>
      <p>Right symbol, wrong slot.</p>
      <Example {...CLOSE_EXAMPLE} />
      <p>The lock never says which slots. Use the whole board to work it out.</p>
      <h3>Credit</h3>
      <p><b>Cracker</b>: opens the last tumbler. <b>Key Clue</b>: the guess that rules out the largest share of what was left. <b>Streak</b>: one guess a day keeps it going.</p>
      <p><b>Wasted</b>: earlier clues had already ruled the guess out. No penalty, but the captain laughs.</p>
    </Sheet>
  );
}
