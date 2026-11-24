import { useEffect, useRef, useState } from 'react';
import type { InitResponse } from '../../shared/types.ts';
import { tensionFor } from '../../shared/reactions.ts';
import { CaptainActor } from '../animation/captainActor.ts';
import { openGame } from '../api/platform.ts';
import { loadTransport } from '../api/transport.ts';
import { Backdrop } from '../components/Backdrop.tsx';
import { Strip } from '../components/Strip.tsx';
import { useReducedMotion } from '../hooks/useReducedMotion.ts';

const n = (x: number) => x.toLocaleString('en-US');

/** The post as it looks in the feed: the captain in today's mood, today's numbers, one button. */
export function Preview() {
  const [data, setData] = useState<InitResponse | null>(null);
  useEffect(() => {
    let off = false;
    const load = () =>
      loadTransport()
        .then((t) => t.init())
        .then((d) => !off && setData(d))
        .catch(() => {});
    void load();
    // Coming back from the game, show what changed.
    window.addEventListener('focus', load);
    return () => {
      off = true;
      window.removeEventListener('focus', load);
    };
  }, []);

  const lock = data?.lock;
  const tension = !lock ? 0 : lock.status === 'open' ? tensionFor(lock.remaining, lock.total) : lock.status === 'cracked' ? 0.6 : 0;
  const used = data?.viewer ? data.viewer.guessesMax - data.viewer.guessesUsed : null;

  return (
    <main className="preview">
      <div className="preview-scene">
      <Backdrop tension={tension} />
      <PreviewCaptain tension={tension} resting={lock?.status === 'cracked' ? 'beaten' : lock?.status === 'held' ? 'gloating' : 'mood'} />
      <Strip clip="items.chest-open" frame={lock?.status === 'cracked' ? 5 : 0} className="preview-chest" />
      </div>
      <div className="preview-card">
        <h1>One Lock <small>The Captain's Chest</small></h1>
        <p className="preview-stats"><span>
          {!lock ? (
            'Three guesses each. One chest between all of you.'
          ) : lock.status === 'cracked' ? (
            <>Lock #{lock.number} was cracked by <b>u/{lock.cracker?.name ?? 'someone'}</b> in {lock.guessCount} guesses</>
          ) : lock.status === 'held' ? (
            <>Lock #{lock.number} held. The captain won this one.</>
          ) : (
            <>Lock #{lock.number}: <b>{n(lock.remaining)}</b> possible {lock.remaining === 1 ? 'code' : 'codes'} left after <b>{n(lock.guessCount)}</b> {lock.guessCount === 1 ? 'guess' : 'guesses'}</>
          )}
        </span></p>
        <button type="button" className="btn big" onClick={(e) => openGame(e.nativeEvent)}>
          {!lock || lock.status === 'open' ? (used === 0 ? 'Watch the board' : 'Play') : 'See results'}
        </button>
      </div>
    </main>
  );
}

/** Same actor as in the game, without fetching the reactions he will not need in the feed. */
function PreviewCaptain({ tension, resting }: { tension: number; resting: 'mood' | 'beaten' | 'gloating' }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const actor = useRef<CaptainActor | null>(null);
  const [ready, setReady] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    const a = new CaptainActor(canvas.current!, () => setReady(true), { preload: false });
    // The feed has its own still chest, so no acts that bring another.
    a.mayUseChest = () => false;
    actor.current = a;
    return () => a.destroy();
  }, []);
  useEffect(() => {
    actor.current?.setTension(tension);
    actor.current?.setResting(resting);
    actor.current?.setReducedMotion(reduced);
  }, [tension, resting, reduced]);
  return <canvas ref={canvas} className={`captain ${ready ? 'is-ready' : ''}`} aria-hidden="true" />;
}
