import { memo } from 'react';
import { CLIPS, clipUrl } from '../animation/clipSource.ts';
import { Strip } from './Strip.tsx';

const WAVES = { backgroundImage: `url(${clipUrl('items.waves')})`, ['--ratio' as string]: CLIPS['items.waves'].w / CLIPS['items.waves'].h };

/** Sky, sea and weather. Gets darker and rougher as the captain's tension rises. */
export const Backdrop = memo(function Backdrop({ tension }: { tension: number }) {
  // Rounded, so the many small tension steps do not restyle the scene every time.
  const storm = Math.round(Math.min(1, Math.max(0, (tension - 0.15) / 0.75)) * 20) / 20;
  const rough = storm > 0.7;
  // The storm clip is a progression, fair to thunder. Its last frame is the lightning.
  const cloud = Math.round(storm * 4);
  return (
    <div className="backdrop" aria-hidden="true" style={{ ['--storm' as string]: storm }}>
      <div className="sky sky-calm" />
      <div className="sky sky-storm" />
      <div className="sun" />
      <div className="clouds">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`cloud cloud-${i}`}>
            {[0, 1, 2, 3, 4].map((f) => (
              <Strip key={f} clip="items.storm" frame={f} className={f <= cloud ? 'on' : ''} />
            ))}
            {rough && <Strip clip="items.storm" frame={5} className="bolt" style={{ animationDelay: `${i * 2.6}s` }} />}
          </span>
        ))}
      </div>
      <div className={`gulls ${storm > 0.55 ? 'gone' : ''}`}>
        {[0, 1].map((i) => (
          <span key={i} className={`gull gull-${i}`}>
            <Strip clip="items.gull-flight" play="loop" ms={i ? 720 : 640} />
          </span>
        ))}
      </div>
      <div className="sea">
        <div className="wave wave-back"><i style={WAVES} /></div>
        <div className="wave wave-front"><i style={WAVES} /></div>
      </div>
      {rough && <div className="rain" />}
      {rough && <div className="lightning" />}
      <div className="deck" />
      <div className="lantern">
        <i className="lantern-glow" />
        <Strip clip="items.lantern" frame={2} className={rough ? 'gusty' : 'steady'} />
      </div>
    </div>
  );
});
