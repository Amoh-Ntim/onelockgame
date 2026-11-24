// Coins, sparkles, camera shake. All of it is skipped under prefers-reduced-motion.
import { prefersReducedMotion } from '../hooks/useReducedMotion.ts';
import { clipImage, CLIPS, type ClipId, preloadClips } from './clipSource.ts';

type Particle = {
  kind: 'coin' | 'sparkle';
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  phase: number;
  size: number;
  life: number;
  age: number;
};

const GRAVITY = 1500;

export class StageEffects {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private raf = 0;
  private last = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    void preloadClips(['items.coin-spin', 'items.sparkle']);
  }

  /** Coins out of a point (viewport pixels), thrown up and towards the player. */
  coins(x: number, y: number, count = 46, power = 1) {
    this.spawn(count, (i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
      const v = (420 + Math.random() * 620) * power;
      return {
        kind: i % 5 === 0 ? 'sparkle' : 'coin',
        x: x + (Math.random() - 0.5) * 70,
        y: y + (Math.random() - 0.5) * 16,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        size: 16 + Math.random() * 22,
        life: 2.4,
      };
    });
  }

  /** A handful flung straight at the screen: they grow as they come. */
  toss(x: number, y: number) {
    this.spawn(16, () => ({
      kind: 'coin',
      x,
      y,
      vx: 160 + Math.random() * 420,
      vy: -300 - Math.random() * 420,
      size: 30 + Math.random() * 34,
      life: 2,
    }));
  }

  sparkle(x: number, y: number, count = 10) {
    this.spawn(count, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 150;
      return { kind: 'sparkle', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, size: 10 + Math.random() * 16, life: 0.8 };
    });
  }

  shake(el: HTMLElement | null, strength = 6) {
    if (!el || prefersReducedMotion()) return;
    const frames = Array.from({ length: 9 }, (_, i) => {
      const k = strength * (1 - i / 8);
      return { transform: `translate(${((i % 2) * 2 - 1) * k}px, ${(((i >> 1) % 2) * 2 - 1) * k * 0.6}px)` };
    });
    frames[8] = { transform: 'none' };
    el.animate(frames, { duration: 420, easing: 'ease-out' });
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.particles = [];
  }

  private spawn(count: number, make: (i: number) => Omit<Particle, 'spin' | 'phase' | 'age'>) {
    if (prefersReducedMotion()) return;
    for (let i = 0; i < count && this.particles.length < 140; i++)
      this.particles.push({ ...make(i), spin: 9 + Math.random() * 9, phase: Math.random() * 6, age: 0 });
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private frame = (now: number) => {
    const dt = Math.min(0.04, (now - this.last) / 1000);
    this.last = now;
    const { canvas, ctx } = this;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.particles = this.particles.filter((p) => p.age < p.life && p.y < h + 60);
    for (const p of this.particles) {
      p.age += dt;
      p.vy += (p.kind === 'coin' ? GRAVITY : GRAVITY * 0.12) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.age / p.life;
      ctx.globalAlpha = t > 0.8 ? (1 - t) / 0.2 : 1;
      if (p.kind === 'sparkle') this.sprite('items.sparkle', Math.min(5, Math.floor(((t * 2 + p.phase) % 1) * 6)), p.x, p.y, p.size * 2);
      else this.sprite('items.coin-spin', Math.floor(p.age * p.spin + p.phase) % 4, p.x, p.y, p.size);
    }
    ctx.globalAlpha = 1;
    this.raf = this.particles.length ? requestAnimationFrame(this.frame) : 0;
    if (!this.raf) ctx.clearRect(0, 0, w, h);
  };

  /** `size` is the height on screen. */
  private sprite(clip: ClipId, frame: number, x: number, y: number, size: number) {
    const img = clipImage(clip);
    if (!img) return;
    const m = CLIPS[clip];
    const fw = img.naturalWidth / 6;
    const w = size * (m.w / m.h);
    this.ctx.drawImage(img, frame * fw, 0, fw, img.naturalHeight, x - w * (m.ax / m.w), y - size * (m.ay / m.h), w, size);
  }
}
