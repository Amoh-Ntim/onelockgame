import type { Feedback } from '../../shared/types.ts';
import { Strip } from './Strip.tsx';

/**
 * The lock's answer, one pin at a time: exact pins click all the way up, close pins stick half way.
 * The rack is deliberately apart from the slots, because the answer never says which slot.
 */
export function TumblerReveal({ feedback, slots, shown, opened }: { feedback: Feedback | null; slots: number; shown: number; opened: boolean }) {
  return (
    <div className="rack-row" aria-hidden="true">
      <span className={`rack-lock ${opened ? 'opened' : ''}`}>
        <Strip key={String(opened)} clip="items.unlock" play={opened ? 'once' : undefined} ms={760} />
      </span>
      <span className="rack">
        {Array.from({ length: slots }, (_, i) => {
          const kind = !feedback || i >= shown ? '' : i < feedback.exact ? 'exact' : i < feedback.exact + feedback.close ? 'close' : '';
          return (
            <span key={i} className={`pin ${kind}`}>
              <Strip key={kind} clip="items.pin-click" frame={kind === 'close' ? 2 : 0} play={kind === 'exact' ? 'once' : undefined} ms={420} />
            </span>
          );
        })}
      </span>
    </div>
  );
}
