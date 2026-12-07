import { useEffect, useRef, useState } from 'react';
import type { InitResponse } from '../../shared/types.ts';
import { tensionFor } from '../../shared/reactions.ts';
import { locksOpen } from '../../shared/result.ts';
import { useCountdown } from '../hooks/useCountdown.ts';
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
  const loadedAt = useRef(0);
  useEffect(() => {
    let off = false;
    const load = () =>
      loadTransport()
        .then((t) => t.init())
        .then((d) => {
          loadedAt.current = Date.now();
          if (!off) setData(d);
        })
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
  const left = data?.viewer ? data.viewer.guessesMax - data.viewer.guessesUsed : null;
  const countdown = useCountdown(data?.next?.opensAt ?? null, data ? data.serverNow - loadedAt.current : 0);
  const date = new Date(lock?.openedAt ?? Date.now()).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const streak = data?.viewer?.streak.current ?? 0;

  const stats: [value: string, label: string][] = !lock
    ? []
    : [
        lock.crackedAt !== null ? [n(lock.tumbler), 'locks deep'] : [`${n(lock.tumbler)}/${n(lock.difficulty.goal)}`, 'locks open'],
        [n(lock.guessCount), lock.guessCount === 1 ? 'guess' : 'guesses'],
        ...(streak > 0 ? [[n(streak), 'day streak'] as [string, string]] : data!.crew.record > 0 ? [[n(data!.crew.record), 'crew record'] as [string, string]] : []),
      ];

  return (
    <main className="preview">
      <div className="preview-scene">
        <Backdrop tension={tension} />
        <PreviewCaptain tension={tension} resting={lock?.status === 'cracked' ? 'beaten' : lock?.status === 'held' ? 'gloating' : 'mood'} />
        <Strip clip="items.chest-open" frame={lock && lock.crackedAt !== null ? 5 : 0} className="preview-chest" />
      </div>
      <div className="preview-card">
        <h1>Captain's Chest</h1>
        <p className="preview-date">{lock ? `Chest #${lock.number}, ${date}` : date}</p>
        <p className="preview-pitch">
          {lock && lock.status !== 'open'
            ? lock.status === 'cracked'
              ? `Cracked by u/${lock.cracker?.name ?? 'someone'}. The crew got ${locksOpen(lock)}.`
              : `The captain kept his gold: ${locksOpen(lock)}.`
            : 'One chest, and the whole subreddit cracks it together. Three guesses each, every clue shared.'}
        </p>
        {stats.length > 0 && (
          <dl className="preview-stats">
            {stats.map(([value, label]) => (
              <div key={label}>
                <dd>{value}</dd>
                <dt>{label}</dt>
              </div>
            ))}
          </dl>
        )}
        <button type="button" className="btn big" onClick={(e) => openGame(e.nativeEvent)}>
          {lock && lock.status !== 'open' ? 'See how it went' : left === 0 ? 'Watch the board' : 'Play'}
        </button>
        <p className="preview-foot">
          {countdown && <span>New chest in {countdown}</span>}
          <span>by u/AmohNtim</span>
        </p>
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
