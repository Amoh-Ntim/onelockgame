import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import type { CaptainDirector } from '../animation/captainDirector.ts';
import { StageEffects } from '../animation/effects.ts';
import { Backdrop } from './Backdrop.tsx';
import { Captain } from './Captain.tsx';
import { Chest } from './Chest.tsx';
import { Parrot } from './Parrot.tsx';
import { Strip } from './Strip.tsx';

export function useShow(director: CaptainDirector) {
  return useSyncExternalStore(director.subscribe, director.getShow);
}

/** The theatre: weather, captain, chest, parrot, and whatever they are saying. */
export function Stage({ director, children }: { director: CaptainDirector; children?: ReactNode }) {
  const show = useShow(director);
  const stage = useRef<HTMLDivElement>(null);
  const fx = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const effects = new StageEffects(fx.current!);
    director.bindStage(stage.current, effects);
    return () => {
      director.bindStage(null, null);
      effects.destroy();
    };
  }, [director]);

  return (
    <>
      <div className="stage" ref={stage}>
        <Backdrop tension={show.tension} />
        <Captain director={director} />
        <Chest state={show.chest} hidden={show.chestAway} />
        <Parrot pose={show.parrot} />
        {show.medal && <Strip clip="items.medal-drop" play="loop" ms={900} className="medal" />}
        {show.squawk && (
          <div className="squawk" key={show.squawk} aria-hidden="true">
            {show.squawk}
            <b>Squawk!</b>
          </div>
        )}
        {show.flag && (
          <div className="flag">
            <Strip clip="items.banner-unfurl" play="once" ms={620} />
            <span>{show.flag}</span>
          </div>
        )}
        {children}
      </div>
      <p className="speech" aria-live="polite">
        <span key={show.line}>{show.line}</span>
      </p>
      <canvas className="fx" ref={fx} aria-hidden="true" />
    </>
  );
}
