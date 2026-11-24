// Where the strips live, and a small cache so each is fetched and decoded once.
import { CLIPS, type ClipId } from './clips.generated.ts';

const urls = import.meta.glob<string>('../assets/generated/clips/*.webp', { eager: true, query: '?url', import: 'default' });

export const clipUrl = (id: ClipId): string => urls[`../assets/generated/clips/${id}.webp`]!;

const ready = new Map<ClipId, HTMLImageElement>();
const pending = new Map<ClipId, Promise<void>>();

/** The decoded strip, or null while it is still on its way. */
export const clipImage = (id: ClipId): HTMLImageElement | null => ready.get(id) ?? null;

export function loadClip(id: ClipId): Promise<void> {
  if (ready.has(id)) return Promise.resolve();
  let p = pending.get(id);
  if (!p) {
    const img = new Image();
    img.src = clipUrl(id);
    p = img
      .decode()
      .then(() => void ready.set(id, img))
      .catch(() => {
        // Forget the failure, so the next time it is needed it is tried again.
        pending.delete(id);
      });
    pending.set(id, p);
  }
  return p;
}

/** Fetches clips two at a time, in order, staying out of the way of whatever is on screen. */
export async function preloadClips(ids: readonly ClipId[]) {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await loadClip(id);
  };
  await Promise.all([worker(), worker()]);
}

export { CLIPS, type ClipId };
