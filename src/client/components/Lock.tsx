import { LiveSymbol, symbolName } from './Sprite.tsx';

export type Draft = (number | null)[];

/** The slots being filled. Tap a slot to choose where the next symbol goes. */
export function Lock({
  draft,
  active,
  locked,
  snapped,
  onSlot,
}: {
  draft: Draft;
  active: number;
  locked: boolean;
  snapped: boolean;
  onSlot: (i: number) => void;
}) {
  return (
    <div className={`slots n${draft.length} ${snapped ? 'snapped' : ''}`} role="group" aria-label="Your code">
      {draft.map((s, i) => (
        <button
          key={i}
          type="button"
          className={`slot ${s === null ? '' : 'filled'} ${i === active && !locked ? 'active' : ''}`}
          disabled={locked}
          aria-label={`Slot ${i + 1}: ${s === null ? 'empty' : symbolName(s)}${i === active ? ', selected' : ''}`}
          style={{ animationDelay: `${i * 45}ms` }}
          onClick={() => onSlot(i)}
        >
          {s !== null && <LiveSymbol key={s} index={s} play="once" />}
        </button>
      ))}
    </div>
  );
}
