import { useEffect, useRef, useState } from 'react';
import { CaptainActor } from '../animation/captainActor.ts';
import type { CaptainDirector } from '../animation/captainDirector.ts';
import { useReducedMotion } from '../hooks/useReducedMotion.ts';

/** Puts the captain on stage and hands him to the director. All acting happens there. */
export function Captain({ director }: { director: CaptainDirector }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const actor = useRef<CaptainActor | null>(null);
  const [ready, setReady] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    const a = new CaptainActor(canvas.current!, () => setReady(true));
    actor.current = a;
    director.bindCaptain(a);
    return () => {
      director.bindCaptain(null);
      a.destroy();
    };
  }, [director]);

  useEffect(() => actor.current?.setReducedMotion(reduced), [reduced]);

  return <canvas ref={canvas} className={`captain ${ready ? 'is-ready' : ''}`} aria-hidden="true" />;
}
