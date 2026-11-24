// Plays sprite strips on a canvas: a list of cues (which frame, for how long) with an optional
// drift. Drawings are cut, never dissolved, as in hand-drawn animation. Frames keep their own
// anchor, so a character never jumps when one clip hands over to another.
import { clipImage, CLIPS, type ClipId, loadClip } from './clipSource.ts';
import { smoothstep } from './spring.ts';

export type Cue = {
  clip: ClipId;
  frame: number;
  ms: number;
  /** Where the sprite has drifted to by the end of this cue, in clip units. */
  to?: readonly [x: number, y: number];
};

/** The part of the world the canvas shows, in clip units. The anchor is the point clips stand on. */
export type View = { w: number; h: number; ax: number; ay: number };

/** Continuous life on top of the drawings. Scales are about the anchor. */
export type Pose = { scaleX: number; scaleY: number; lift: number };

const STILL: Pose = { scaleX: 1, scaleY: 1, lift: 0 };

/** A cue whose art has not arrived holds the last drawing this long, then is skipped. */
const PATIENCE = 1500;

/** A clip's cues. `order` picks and repeats frames; times come from the clip unless given. */
export function cues(clip: ClipId, order: readonly (number | readonly [frame: number, ms: number])[] = [0, 1, 2, 3, 4, 5]): Cue[] {
  return order.map((o) => {
    const frame = typeof o === 'number' ? o : o[0];
    return { clip, frame, ms: typeof o === 'number' ? CLIPS[clip].ms[frame]! : o[1] };
  });
}

export class ClipPlayer {
  /** Asked every frame while something is moving. */
  pose: ((seconds: number) => Pose) | null = null;
  /** Called when a cue starts. */
  onCue: ((cue: Cue) => void) | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly view: View;
  private readonly observer: IntersectionObserver;
  private queue: Cue[] = [];
  private done: ((finished: boolean) => void) | null = null;
  private now: Cue | null = null;
  /** Time left on the current cue; may dip below zero while waiting for the next. */
  private left = 0;
  private waited = 0;
  private from: readonly [number, number] = [0, 0];
  private at: readonly [number, number] = [0, 0];
  private time = 0;
  private last = 0;
  private raf = 0;
  private dirty = true;
  private onScreen = true;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, view: View) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.view = view;
    document.addEventListener('visibilitychange', this.wake);
    this.observer = new IntersectionObserver(([e]) => {
      this.onScreen = e?.isIntersecting ?? true;
      this.dirty = true;
      this.wake();
    });
    this.observer.observe(canvas);
  }

  /** Replaces whatever is playing. Resolves true at the end, false if cut short. */
  play(list: readonly Cue[]): Promise<boolean> {
    this.finish(false);
    this.queue = [...list];
    for (const id of new Set(list.map((c) => c.clip))) void loadClip(id);
    this.waited = 0;
    this.left = 0;
    this.wake();
    return new Promise((resolve) => {
      this.done = resolve;
    });
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    document.removeEventListener('visibilitychange', this.wake);
    this.finish(false);
  }

  private finish(finished: boolean) {
    const done = this.done;
    this.done = null;
    done?.(finished);
  }

  private wake = () => {
    if (this.destroyed || this.raf || document.hidden || !this.onScreen) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (t: number) => {
    this.raf = 0;
    if (this.destroyed || document.hidden || !this.onScreen) return;
    const dt = Math.min(80, Math.max(0, t - this.last));
    this.last = t;
    this.step(dt);
    if (this.dirty || this.pose) this.draw();
    this.dirty = false;
    this.raf = requestAnimationFrame(this.frame);
  };

  private step(dt: number) {
    this.time += dt / 1000;
    this.left -= dt;
    const cue = this.now;
    if (cue?.to) {
      const k = smoothstep(1 - this.left / cue.ms);
      this.at = [this.from[0] + (cue.to[0] - this.from[0]) * k, this.from[1] + (cue.to[1] - this.from[1]) * k];
      this.dirty = true;
    }
    if (this.left > 0) return;
    const next = this.queue[0];
    if (!next) {
      this.left = 0;
      this.finish(true);
      return;
    }
    if (!clipImage(next.clip)) {
      this.left = 0;
      this.waited += dt;
      if (this.waited > PATIENCE) {
        this.queue = this.queue.filter((c) => c.clip !== next.clip);
        this.waited = 0;
      }
      return;
    }
    this.waited = 0;
    this.queue.shift();
    // Carry the overshoot, so a slow device keeps the right tempo.
    this.left = next.ms + Math.max(this.left, -40);
    this.show(next);
  }

  private show(cue: Cue) {
    this.from = this.at;
    if (!cue.to && (this.at[0] || this.at[1])) this.at = this.from = [0, 0];
    this.dirty = true;
    this.now = cue;
    this.onCue?.(cue);
  }

  private draw() {
    const { canvas, ctx, view } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // offsetWidth, because the canvas may sit inside something that is being rotated or scaled.
    const w = Math.round(canvas.offsetWidth * dpr);
    const h = Math.round(canvas.offsetHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const s = w / view.w;
    const p = this.pose?.(this.time) ?? STILL;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(s * p.scaleX, 0, 0, s * p.scaleY, (view.ax + this.at[0]) * s, (view.ay + this.at[1] - p.lift) * s);
    const { now } = this;
    const img = now && clipImage(now.clip);
    if (!now || !img) return;
    const m = CLIPS[now.clip];
    const fw = img.naturalWidth / 6;
    ctx.drawImage(img, now.frame * fw, 0, fw, img.naturalHeight, -m.ax, -m.ay, m.w, m.h);
  }
}
