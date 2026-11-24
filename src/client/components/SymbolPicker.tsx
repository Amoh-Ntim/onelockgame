import { LiveSymbol, symbolName } from './Sprite.tsx';

export function SymbolPicker({ symbols, disabled, onPick }: { symbols: number; disabled: boolean; onPick: (s: number) => void }) {
  return (
    <div className={`picker n${symbols}`} role="group" aria-label="Symbols">
      {Array.from({ length: symbols }, (_, i) => (
        <button key={i} type="button" className="pick" disabled={disabled} aria-label={symbolName(i)} onClick={() => onPick(i)}>
          <LiveSymbol index={i} play="idle" />
        </button>
      ))}
    </div>
  );
}
