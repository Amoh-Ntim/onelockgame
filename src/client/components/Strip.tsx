import type { CSSProperties } from 'react';
import { CLIPS, type ClipId, clipUrl } from '../animation/clipSource.ts';

type Props = {
  clip: ClipId;
  /** Frame to rest on. */
  frame?: number;
  /** loop: round and round. once: plays through and stays on the last frame. idle: rests, then plays. */
  play?: 'loop' | 'once' | 'idle' | undefined;
  /** Length of one run-through. */
  ms?: number;
  delay?: number;
  className?: string | undefined;
  style?: CSSProperties;
  label?: string | undefined;
};

/** A six-frame strip moved along with a stepped transform, so it stays on the compositor. */
export function Strip({ clip, frame = 0, play, ms, delay = 0, className, style, label }: Props) {
  const m = CLIPS[clip];
  const length = ms ?? m.ms.reduce((a, b) => a + b, 0);
  return (
    <span
      className={`strip ${className ?? ''}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ aspectRatio: `${m.w} / ${m.h}`, ...style }}
    >
      <i
        className={play ? `play-${play}` : undefined}
        style={{
          backgroundImage: `url(${clipUrl(clip)})`,
          transform: `translateX(${(-frame * 100) / 6}%)`,
          ...(play && { animationDuration: `${length}ms`, animationDelay: `${delay}ms` }),
        }}
      />
    </span>
  );
}
