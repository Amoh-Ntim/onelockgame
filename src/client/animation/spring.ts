/** Damped spring, integrated in fixed sub-steps so it stays stable on slow frames. */
export class Spring {
  value: number;
  target: number;
  velocity = 0;
  readonly stiffness: number;
  readonly damping: number;

  constructor(value: number, stiffness = 170, damping = 22) {
    this.value = value;
    this.target = value;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  step(dt: number): number {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.velocity += (this.stiffness * (this.target - this.value) - this.damping * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
