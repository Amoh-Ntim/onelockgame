import symbols from '../assets/generated/symbols.webp';
import { SYMBOLS } from '../../shared/types.ts';
import type { ClipId } from '../animation/clipSource.ts';
import { Strip } from './Strip.tsx';

export const symbolName = (index: number) => SYMBOLS[index] ?? '?';

/** A still symbol. Cheap enough for a long board. */
export function SymbolIcon({ index, className, label }: { index: number; className?: string; label?: boolean }) {
  return (
    <span
      className={`sprite symbol ${className ?? ''}`}
      role={label ? 'img' : undefined}
      aria-label={label ? symbolName(index) : undefined}
      aria-hidden={label ? undefined : true}
      style={{
        aspectRatio: 1,
        backgroundImage: `url(${symbols})`,
        backgroundSize: '400% 200%',
        backgroundPosition: `${(index % 4) * (100 / 3)}% ${Math.floor(index / 4) * 100}%`,
      }}
    />
  );
}

const symbolClip = (index: number): ClipId => {
  const name = symbolName(index);
  return (name === 'parrot' ? 'symbols.parrot-symbol' : `symbols.${name}`) as ClipId;
};

/** A symbol that acts: now and then in the picker, once when it drops into a slot. */
export function LiveSymbol({ index, play, delay }: { index: number; play: 'idle' | 'once'; delay?: number }) {
  return (
    <Strip
      clip={symbolClip(index)}
      play={play}
      ms={play === 'idle' ? 4200 + index * 370 : 620}
      delay={delay ?? (play === 'idle' ? -index * 830 : 220)}
      className="symbol"
    />
  );
}

/** Feedback pegs: solid studs are exact, rings are close. Never tied to a slot. */
export function Pegs({ exact, close, slots }: { exact: number; close: number; slots: number }) {
  return (
    <span className="pegs" role="img" aria-label={`${exact} exact, ${close} close`}>
      {Array.from({ length: slots }, (_, i) => (
        <i key={i} className={i < exact ? 'peg exact' : i < exact + close ? 'peg close' : 'peg'} />
      ))}
    </span>
  );
}
