import { useEffect, useRef } from 'react';
import { ClipPlayer, type Cue, cues } from '../animation/clipPlayer.ts';
import { type ClipId, preloadClips } from '../animation/clipSource.ts';
import { prefersReducedMotion } from '../hooks/useReducedMotion.ts';

export type ParrotPose = 'perched' | 'squawk' | 'cackle' | 'side-eye' | 'startled' | 'preening' | 'falling' | 'medal-flight';

const at = (list: Cue[], ...to: (readonly [number, number])[]): Cue[] => list.map((c, i) => (to[i] ? { ...c, to: to[i] } : c));

const LAND = cues('parrot.landing', [[0, 160], [1, 150], [2, 180], [3, 200], [4, 220], [5, 260]]);

/** Each pose is a little scene; the director says how long it lasts. */
const SCENES: Record<ParrotPose, () => Cue[]> = {
  perched: () => cues('parrot.perched', [[0, 1200 + Math.random() * 2200], [1, 420], [2, 100], [3, 110], [4, 130], [5, 700]]),
  squawk: () => cues('parrot.squawk', [[1, 110], [2, 170], [3, 240], [4, 120], [2, 160], [3, 260], [4, 140], [5, 200]]),
  cackle: () => cues('parrot.cackle', [[0, 160], [1, 130], [2, 170], [3, 150], [2, 150], [3, 150], [2, 170], [4, 160], [5, 260]]),
  'side-eye': () => cues('parrot.side-eye', [[0, 200], [1, 240], [2, 200], [3, 900], [4, 320], [5, 240]]),
  startled: () => cues('parrot.startled', [[1, 150], [2, 150], [3, 260], [2, 130], [3, 320], [4, 220], [5, 260]]),
  preening: () => cues('parrot.preening', [[0, 220], [1, 240], [2, 220], [3, 220], [2, 220], [3, 240], [4, 420], [5, 300]]),
  // Off the perch, down past the chest, a few frantic beats, and back as if nothing happened.
  falling: () => [
    ...at(cues('parrot.falling', [[0, 120], [1, 240], [2, 170], [3, 190], [4, 220], [5, 260]]), [0, 0], [0, 6], [12, 90], [6, 190], [-30, 170], [-6, 20]),
    ...at(LAND, [0, 0]),
  ],
  'medal-flight': () => [
    ...at(cues('parrot.medal-flight', [[0, 150], [1, 130], [2, 170], [3, 140], [4, 150], [5, 130], [2, 170], [3, 140], [4, 150], [1, 140]]),
      [-10, -20], [30, -6], [80, 30], [130, 26], [150, 0], [120, 20], [70, 40], [40, 14], [12, -14], [0, -6]),
    ...at(LAND, [0, 0]),
  ],
};

const STILL: Record<ParrotPose, [ClipId, number]> = {
  perched: ['parrot.perched', 0],
  squawk: ['parrot.squawk', 3],
  cackle: ['parrot.cackle', 2],
  'side-eye': ['parrot.side-eye', 3],
  startled: ['parrot.startled', 3],
  preening: ['parrot.preening', 2],
  falling: ['parrot.startled', 3],
  'medal-flight': ['parrot.medal-flight', 0],
};

/** The view leaves room below the branch for a fall. The canvas is mirrored, so he faces the captain. */
const VIEW = { w: 480, h: 520, ax: 200, ay: 222 };

export function Parrot({ pose }: { pose: ParrotPose }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ClipPlayer | null>(null);

  useEffect(() => {
    player.current = new ClipPlayer(canvas.current!, VIEW);
    void preloadClips(['parrot.perched', 'parrot.squawk', 'parrot.side-eye', 'parrot.startled', 'parrot.cackle', 'parrot.falling', 'parrot.landing', 'parrot.preening', 'parrot.medal-flight']);
    return () => player.current?.destroy();
  }, []);

  useEffect(() => {
    let on = true;
    const p = player.current!;
    const run = (next: ParrotPose) => {
      const [clip, frame] = STILL[next];
      void p.play(prefersReducedMotion() ? [{ clip, frame, ms: 60_000 }] : SCENES[next]()).then((finished) => {
        // A scene that ends early waits on the perch for its cue.
        if (on && finished) run('perched');
      });
    };
    run(pose);
    return () => {
      on = false;
    };
  }, [pose]);

  return (
    <div className="perch" aria-hidden="true">
      <svg viewBox="0 0 100 120" className="perch-rope" preserveAspectRatio="none">
        <path d="M22 0V116M78 0V116" />
        <path className="bar" d="M16 116H84" />
      </svg>
      <canvas ref={canvas} />
    </div>
  );
}
