// Turns the generated animation sheets (public/assets/one-lock/animations) into the
// strips the client plays. Run with `npm run assets`.
//
// The packaged clips/*.webp are straight grid crops, so played as they are the captain
// slides around inside his cell, neighbouring art leaks in, and every clip has its own
// scale. This re-cuts the same frames from the source sheets and fixes that:
//  - each connected blob goes to the cell that holds its centre of mass (no leaks, no cut-offs)
//  - alpha is re-levelled, which removes the faint halos
//  - frames are registered on something that should not move: boots, chest base, branch
//  - clips of one character are brought to one scale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'public/assets/one-lock/animations');
const OUT = path.join(ROOT, 'src/client/assets/generated/clips');
const META = path.join(ROOT, 'src/client/animation/clips.generated.ts');
fs.mkdirSync(OUT, { recursive: true });

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
const FRAMES = 6;

// ---- cutting ---------------------------------------------------------------

async function cutSheet(file) {
  const { data, info } = await sharp(path.resolve(SRC, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  for (let i = 3; i < data.length; i += 4) data[i] = Math.max(0, Math.min(255, Math.round(((data[i] - 40) / 182) * 255)));
  const label = new Int32Array(W * H);
  const blobs = [null];
  const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (label[s] || !data[s * 4 + 3]) continue;
    const id = blobs.length;
    const b = { id, n: 0, sx: 0, sy: 0, x0: W, y0: H, x1: 0, y1: 0 };
    blobs.push(b);
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop();
      const x = p % W;
      const y = (p / W) | 0;
      b.n++;
      b.sx += x;
      b.sy += y;
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = ny * W + nx;
          if (!label[q] && data[q * 4 + 3]) {
            label[q] = id;
            stack.push(q);
          }
        }
    }
  }
  return { data, W, H, label, blobs };
}

function cutFrame({ data, W, label, blobs }, [cx, cy, cw, ch], id) {
  const mine = blobs.filter((b) => b && b.n >= 14 && b.sx / b.n >= cx && b.sx / b.n < cx + cw && b.sy / b.n >= cy && b.sy / b.n < cy + ch);
  if (!mine.length) throw new Error(`${id}: empty frame`);
  const main = mine.reduce((a, b) => (b.n > a.n ? b : a));
  if (main.x1 - main.x0 > cw * 1.25 || main.y1 - main.y0 > ch * 1.25) console.warn(`  ${id}: art spans two cells`);
  const x0 = Math.min(...mine.map((b) => b.x0));
  const y0 = Math.min(...mine.map((b) => b.y0));
  const w = Math.max(...mine.map((b) => b.x1)) - x0 + 1;
  const h = Math.max(...mine.map((b) => b.y1)) - y0 + 1;
  const ids = new Set(mine.map((b) => b.id));
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y0 + y) * W + x0 + x;
      if (ids.has(label[p])) data.copy(buf, (y * w + x) * 4, p * 4, p * 4 + 4);
    }
  // x/y: where the cut sits inside its cell. main: the body without loose effects.
  return { buf, w, h, x: x0 - cx, y: y0 - cy, main: { x0: main.x0 - x0, y0: main.y0 - y0, x1: main.x1 - x0, y1: main.y1 - y0 } };
}

// ---- registration ----------------------------------------------------------

/** Grey * alpha at cell coordinates, 0 outside the art. */
function sample(f, x, y) {
  const px = x - f.x;
  const py = y - f.y;
  if (px < 0 || py < 0 || px >= f.w || py >= f.h) return -60;
  const i = (py * f.w + px) * 4;
  const a = f.buf[i + 3] / 255;
  return ((f.buf[i] + f.buf[i + 1] + f.buf[i + 2]) / 3) * a - 60 * (1 - a);
}

/** Shift (dx,dy) that best lays `f` over `ref` inside a box of cell coordinates. */
function register(f, ref, box, rx, ry) {
  let best = { cost: Infinity, dx: 0, dy: 0 };
  for (let dy = -ry; dy <= ry; dy++)
    for (let dx = -rx; dx <= rx; dx++) {
      let cost = 0;
      for (let y = box.y0; y < box.y1; y += 2)
        for (let x = box.x0; x < box.x1; x += 2) cost += Math.min(90, Math.abs(sample(ref, x, y) - sample(f, x - dx, y - dy)));
      if (cost < best.cost) best = { cost, dx, dy };
    }
  return best;
}

const bottom = (f) => f.y + f.main.y1;
const mainMid = (f) => f.x + (f.main.x0 + f.main.x1) / 2;

function bandMid(f, from, to, test) {
  let lo = Infinity;
  let hi = -Infinity;
  const h = f.main.y1 - f.main.y0;
  for (let y = Math.floor(f.main.y0 + h * from); y <= f.main.y0 + h * to; y++)
    for (let x = f.main.x0; x <= f.main.x1; x++) {
      const i = (y * f.w + x) * 4;
      if (f.buf[i + 3] > 128 && (!test || test(f.buf[i], f.buf[i + 1], f.buf[i + 2]))) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
  return hi < lo ? null : { mid: f.x + (lo + hi) / 2, w: hi - lo + 1 };
}

/** Bottoms meet, then the lowest slice (boots, chest base) is matched against frame 0. */
function plant(frames, slice, reach) {
  const ref = frames[0];
  const h = ref.main.y1 - ref.main.y0;
  const base = bottom(ref);
  return frames.map((f, i) => {
    if (!i) return { dx: 0, dy: 0 };
    const dy0 = base - bottom(f);
    const moved = { ...f, y: f.y + dy0 };
    const box = { x0: ref.x + ref.main.x0 - 30, x1: ref.x + ref.main.x1 + 30, y0: Math.round(base - h * slice), y1: base + 4 };
    const r = register(moved, ref, box, reach, 2);
    return { dx: r.dx, dy: dy0 + r.dy };
  });
}

function overlay(frames, reach, slice = [0, 1]) {
  const ref = frames[0];
  const box = { x0: ref.x - 10, x1: ref.x + ref.w + 10, y0: Math.round(ref.y + ref.h * slice[0]) - 6, y1: Math.round(ref.y + ref.h * slice[1]) + 6 };
  return frames.map((f, i) => {
    if (!i) return { dx: 0, dy: 0 };
    const r = register(f, ref, box, reach, reach);
    return { dx: r.dx, dy: r.dy };
  });
}

const centred = (frames, yToo = true) => {
  const c = (f) => [mainMid(f), f.y + (f.main.y0 + f.main.y1) / 2];
  const [x, y] = c(frames[0]);
  return frames.map((f) => ({ dx: x - c(f)[0], dy: yToo ? y - c(f)[1] : 0 }));
};

const BROWN = (r, g, b) => r > 70 && r < 150 && g > 40 && g < 95 && b > 20 && b < 70 && r > g + 18;

// ---- per-clip recipes --------------------------------------------------------

/** Every captain clip is scaled so he stands this tall, in clip units. */
const CAPTAIN_HEIGHT = 300;
/** Clips that do not start upright say how tall he would be, as a share of the frame's own height. */
/** Each parrot sheet drew him at its own size. */
const PARROT_SCALE = {
  perched: 0.73, squawk: 0.73, 'side-eye': 0.73,
  startled: 0.82, preening: 0.82, falling: 0.82,
  cackle: 0.81, landing: 0.81, 'medal-flight': 0.76,
};
const UPRIGHT = { 'captain.drum-fingers': 1.2 };

function recipe(id, frames) {
  const [group, name] = id.split('.');
  const f0 = frames[0];
  const h0 = f0.main.y1 - f0.main.y0 + 1;
  if (group === 'captain') {
    // Where he stands with a chest, f0's biggest blob may be either; his height is the taller one.
    const scale = CAPTAIN_HEIGHT / (h0 * (UPRIGHT[id] ?? 1));
    const composite = ['pat-chest', 'hug-chest', 'sit-chest', 'drum-fingers'].includes(name);
    const shifts = plant(frames, composite ? 0.3 : 0.13, composite ? 70 : 64);
    // He climbs on to a chest the sheet re-centres half way; keep the chest where it stood.
    if (name === 'sit-chest') [0, 15, 34, 71, 82, 76].forEach((dx, i) => (shifts[i].dx = dx));
    const boots = bandMid(f0, 0.955, 1);
    return { shifts, scale, ax: boots.mid, ay: bottom(f0), px: 1.2 };
  }
  if (group === 'parrot') {
    const scale = PARROT_SCALE[name];
    // Everything rests on the branch, which is the lowest thing in the frame when it is there.
    const floor = (f) => f.y + f.h - 1;
    const branch = frames.map((f) => bandMid({ ...f, main: { x0: 0, y0: 0, x1: f.w - 1, y1: f.h - 1 } }, 0.89, 0.97, BROWN));
    if (name === 'medal-flight') {
      // Wings beat, body stays: line up the hats.
      return { shifts: frames.map((f) => ({ dx: f0.x + f0.w / 2 - (f.x + f.w / 2), dy: 0 })), scale, ax: f0.x + f0.w / 2, ay: floor(f0), px: 1 };
    }
    let last = { dx: 0, dy: 0 };
    const shifts = frames.map((f, i) => {
      const gone = name === 'falling' && i > 1;
      if (i && !gone) {
        const dy = floor(f0) - floor(f);
        const h = f0.h;
        const moved = { ...f, y: f.y + dy };
        const box = { x0: f0.x, x1: f0.x + f0.w, y0: Math.round(floor(f0) - h * 0.1), y1: floor(f0) + 2 };
        last = { dx: register(moved, f0, box, 40, 2).dx, dy };
      }
      return last;
    });
    return { shifts, scale, ax: branch[0].mid, ay: floor(f0), px: 1 };
  }
  if (group === 'symbols') {
    const spin = name === 'doubloon';
    const shifts = spin ? centred(frames) : name === 'anchor' ? overlay(frames, 8, [0, 0.35]) : overlay(frames, 16);
    return { shifts, scale: 1, ax: mainMid(f0), ay: f0.y + (f0.main.y0 + f0.main.y1) / 2, px: 0.66, square: 230 };
  }
  const mid = { ax: mainMid(f0), ay: f0.y + (f0.main.y0 + f0.main.y1) / 2, scale: 1 };
  switch (name) {
    case 'chest-open':
    case 'chest-slam':
    case 'chest-charge': {
      // All three clips hold the same closed chest somewhere; that drawing sets scale and anchor.
      const shifts = plant(frames, 0.36, 16);
      const i = name === 'chest-slam' ? 5 : 0;
      const shut = frames[i];
      const width = shut.main.x1 - shut.main.x0 + 1;
      return { shifts, scale: 260 / width, ax: mainMid(shut) + shifts[i].dx, ay: bottom(shut) + shifts[i].dy, px: 1.25 };
    }
    case 'unlock':
      return { shifts: plant(frames, 0.5, 40), scale: 1, ax: bandMid(f0, 0.6, 0.9).mid, ay: bottom(f0), px: 0.6 };
    case 'pin-click':
      return { shifts: plant(frames, 0.25, 30), scale: 1, ax: mainMid(f0), ay: bottom(f0), px: 0.5 };
    case 'coin-spin':
    case 'sparkle':
      return { ...mid, shifts: centred(frames), px: 0.55 };
    case 'medal-drop':
      return { ...mid, shifts: centred(frames, false), px: 0.6 };
    case 'banner-unfurl':
      return { ...mid, shifts: centred(frames), px: 1.2 };
    case 'lantern':
      return { ...mid, shifts: overlay(frames, 12), px: 0.6 };
    case 'gull-flight':
      return { ...mid, shifts: overlay(frames, 40, [0.35, 0.9]), px: 0.5 };
    case 'storm':
      return { ...mid, shifts: centred(frames), px: 0.9 };
    default:
      return { ...mid, shifts: centred(frames), px: 1 };
  }
}

// ---- packing -----------------------------------------------------------------

const sheets = new Map();
const meta = {};
let total = 0;
const report = [];

/** Drawn with a chest of another design, or in a style that jars with the rest. */
const LEFT_OUT = new Set(['captain.pat-chest', 'captain.hug-chest', 'captain.sit-chest', 'captain.drum-fingers', 'captain.blink']);

for (const clip of manifest.clips) {
  if (LEFT_OUT.has(clip.id)) continue;
  if (!sheets.has(clip.source)) sheets.set(clip.source, await cutSheet(clip.source));
  const sheet = sheets.get(clip.source);
  const frames = clip.sourceRects.map((r) => cutFrame(sheet, r, clip.id));
  if (clip.id === 'items.waves') {
    await waves(frames);
    continue;
  }
  const { shifts, scale, ax, ay, px, square } = recipe(clip.id, frames);
  report.push(`${clip.id.padEnd(24)} scale ${scale.toFixed(3)}  dx ${shifts.map((s) => Math.round(s.dx)).join(',')}  dy ${shifts.map((s) => Math.round(s.dy)).join(',')}`);

  // Everything below is in clip units (native pixels * scale), relative to the anchor.
  const boxes = frames.map((f, i) => ({ x: (f.x + shifts[i].dx - ax) * scale, y: (f.y + shifts[i].dy - ay) * scale, w: f.w * scale, h: f.h * scale }));
  let x0 = Math.min(...boxes.map((b) => b.x)) - 2;
  let y0 = Math.min(...boxes.map((b) => b.y)) - 2;
  let x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 2;
  let y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 2;
  if (square) {
    // Symbols share one square cell so they can stand in for the still icons.
    const s = Math.max(square, x1 - x0, y1 - y0);
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    [x0, x1, y0, y1] = [mx - s / 2, mx + s / 2, my - s / 2, my + s / 2];
  }
  const cw = Math.ceil((x1 - x0) * px);
  const ch = Math.ceil((y1 - y0) * px);
  const layers = [];
  for (let i = 0; i < FRAMES; i++) {
    const b = boxes[i];
    const w = Math.round(b.w * px);
    const h = Math.round(b.h * px);
    let img = sharp(frames[i].buf, { raw: { width: frames[i].w, height: frames[i].h, channels: 4 } }).resize(w, h, { kernel: 'lanczos3', fit: 'fill' });
    if (px * scale > 1) img = img.sharpen({ sigma: 0.8, m1: 0.4, m2: 1.6 });
    layers.push({ input: await img.png().toBuffer(), left: i * cw + Math.max(0, Math.round((b.x - x0) * px)), top: Math.max(0, Math.round((b.y - y0) * px)) });
  }
  const file = path.join(OUT, `${clip.id}.webp`);
  await sharp({ create: { width: cw * FRAMES, height: ch, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .webp({ quality: 74, alphaQuality: 80, effort: 6, smartSubsample: true })
    .toFile(file);
  total += fs.statSync(file).size;
  const r = (n) => Math.round(n * 10) / 10;
  meta[clip.id] = { w: r(cw / px), h: r(ch / px), ax: r(-x0), ay: r(-y0), ms: clip.durationsMs, chest: clip.compositeChest || undefined };
}

/** Still symbol icons for the board and slots: frame 0 of each symbol clip, same framing. */
async function stillSymbols() {
  const order = ['skull', 'anchor', 'compass', 'cutlass', 'parrot-symbol', 'gem', 'doubloon', 'map'];
  const size = 168;
  const layers = [];
  for (const [i, name] of order.entries()) {
    const file = path.join(OUT, `symbols.${name}.webp`);
    const { width, height } = await sharp(file).metadata();
    const input = await sharp(file).extract({ left: 0, top: 0, width: Math.floor(width / FRAMES), height }).resize(size, size, { fit: 'fill' }).png().toBuffer();
    layers.push({ input, left: (i % 4) * size, top: Math.floor(i / 4) * size });
  }
  await sharp({ create: { width: size * 4, height: size * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(path.join(OUT, '../symbols.webp'));
}

/** The results ribbon, from the still art pack (sharper than the last unfurl frame). */
async function ribbon() {
  const src = path.join(ROOT, 'public/assets/one-lock/ambient-lock.png');
  const cut = cutFrame(await cutSheet(src), [985, 724, 463, 362], 'ribbon');
  await sharp(cut.buf, { raw: { width: cut.w, height: cut.h, channels: 4 } })
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(path.join(OUT, '../banner.webp'));
}

/** Each wave frame plus its mirror image tiles seamlessly; the six tiles are stacked vertically. */
async function waves(frames) {
  const w = Math.min(...frames.map((f) => f.w)) - 16;
  const base = Math.max(...frames.map((f) => f.y + f.main.y1));
  // Clear rows above and below each tile, so neighbours never bleed in when it is scaled.
  const pad = 3;
  const h = base - Math.min(...frames.map((f) => f.y)) - 4 + pad * 2;
  const layers = [];
  for (let i = 0; i < FRAMES; i++) {
    const f = frames[i];
    const left = Math.round((f.w - w) / 2);
    const fh = Math.min(h - pad * 2, f.main.y1 - 4);
    const half = await sharp(f.buf, { raw: { width: f.w, height: f.h, channels: 4 } }).extract({ left, top: 0, width: w, height: fh }).png().toBuffer();
    const flip = await sharp(half).flop().png().toBuffer();
    layers.push({ input: half, left: 0, top: (i + 1) * h - pad - fh }, { input: flip, left: w, top: (i + 1) * h - pad - fh });
  }
  const file = path.join(OUT, 'items.waves.webp');
  await sharp({ create: { width: w * 2, height: h * FRAMES, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(file);
  total += fs.statSync(file).size;
  meta['items.waves'] = { w: w * 2, h, ax: 0, ay: 0, ms: [200, 180, 180, 220, 200, 200] };
}

await stillSymbols();
await ribbon();

fs.writeFileSync(
  META,
  `// Written by tools/build-clips.mjs. Do not edit.
// w/h: one frame, ax/ay: its anchor (feet, branch or centre), all in clip units. ms: frame times.
export type ClipMeta = { w: number; h: number; ax: number; ay: number; ms: readonly number[]; chest?: boolean };

export const CLIPS = {
${Object.entries(meta)
  .map(([id, m]) => `  '${id}': { w: ${m.w}, h: ${m.h}, ax: ${m.ax}, ay: ${m.ay}, ms: [${m.ms.join(', ')}]${m.chest ? ', chest: true' : ''} },`)
  .join('\n')}
} as const satisfies Record<string, ClipMeta>;

export type ClipId = keyof typeof CLIPS;
`,
);
console.log(report.join('\n'));
console.log(`${Object.keys(meta).length} clips, ${(total / 1024).toFixed(0)} KB`);
