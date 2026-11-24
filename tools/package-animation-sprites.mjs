// Package imagegen artwork without repainting it or changing its alpha channel.
// Run: node tools/package-animation-sprites.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve('public/assets/one-lock/animations');
const specs = JSON.parse(await fs.readFile(path.join(root, 'prompts.json'), 'utf8'));
await fs.mkdir(path.join(root, 'clips'), { recursive: true });
const manifest = { version: 1, generator: 'built-in image_gen', frameCount: 0, clips: [], sheets: [] };
const loops = new Set(['smug', 'alert', 'nervous', 'sweating', 'panicking', 'blink', 'perched', 'squawk', 'side-eye', 'preening', 'medal-flight', 'cackle', 'jig', 'drum-fingers', 'skull', 'anchor', 'compass', 'cutlass', 'parrot-symbol', 'gem', 'doubloon', 'map', 'chest-charge', 'coin-spin', 'waves', 'lantern', 'gull-flight']);
const holdLast = new Set(['defeat', 'gasp', 'hug-chest', 'sit-chest', 'chest-open', 'chest-slam', 'unlock', 'pin-click', 'banner-unfurl', 'storm']);
const timings = {
  laugh: [150, 120, 200, 160, 180, 250], wag: [140, 140, 150, 150, 150, 250],
  spit: [180, 240, 160, 120, 220, 300], defeat: [200, 180, 180, 180, 220, 500],
  tip: [150, 150, 220, 300, 160, 250], toss: [180, 180, 100, 100, 160, 250],
  smug: [1300, 500, 100, 180, 600, 900], blink: [1800, 90, 100, 90, 600, 600],
  perched: [1100, 450, 100, 100, 180, 600],
  'chest-open': [160, 180, 100, 100, 120, 450], 'chest-slam': [180, 100, 80, 80, 100, 350],
  'pin-click': [100, 70, 70, 70, 100, 250], 'banner-unfurl': [100, 90, 90, 90, 120, 350],
  'coin-spin': [90, 90, 90, 90, 90, 90], 'gull-flight': [120, 100, 100, 120, 100, 100],
  waves: [220, 220, 220, 220, 220, 220], storm: [350, 350, 350, 350, 350, 350],
};

for (const spec of specs) {
  const file = ['captain-idles', 'ambient-actions'].includes(spec.id) ? `${spec.id}-cutout.png` : `${spec.id}.png`;
  const source = path.join(root, file);
  const meta = await sharp(source).metadata();
  const W = meta.width, H = meta.height;
  if (!meta.hasAlpha) throw new Error(`${file}: missing alpha`);
  manifest.sheets.push({ id: spec.id, file, width: W, height: H, columns: 6, rows: spec.rows });
  for (let row = 0; row < spec.clips.length; row++) {
    const name = spec.clips[row];
    const group = spec.id.startsWith('captain') ? 'captain' : spec.id.startsWith('parrot') ? 'parrot' : spec.id.startsWith('symbols') ? 'symbols' : 'items';
    const id = `${group}.${name}`;
    const sourceRects = [];
    const cells = [];
    const w = 320, h = spec.id === 'weather-actions' ? 280 : 320;
    for (let col = 0; col < 6; col++) {
      const left = Math.round(col * W / 6), right = Math.round((col + 1) * W / 6);
      let top = Math.round(row * H / spec.rows), bottom = Math.round((row + 1) * H / spec.rows);
      // Weather source has extra empty vertical canvas; retain its full cloud region.
      if (spec.id === 'weather-actions') { top = 200; bottom = 500; }
      const rect = { left, top, width: right - left, height: bottom - top };
      sourceRects.push([left, top, rect.width, rect.height]);
      const input = await sharp(source).extract(rect).resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      cells.push({ input, left: col * w, top: 0 });
    }
    const output = `clips/${id}.webp`;
    await sharp({ create: { width: w * 6, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(cells).webp({ quality: 90, alphaQuality: 100, effort: 0 }).toFile(path.join(root, output));
    const loop = loops.has(name);
    const compositeChest = ['pat-chest', 'hug-chest', 'sit-chest', 'drum-fingers'].includes(name);
    const durationsMs = timings[name] ?? (group === 'symbols' ? [400, 180, 180, 180, 180, 500] : [180, 160, 160, 180, 180, 280]);
    manifest.clips.push({ id, name, group, file: output, source: file, sourceRects, columns: 6, rows: 1, frameWidth: w, frameHeight: h, frames: [0, 1, 2, 3, 4, 5], durationsMs, loop, finish: loop ? 'loop' : holdLast.has(name) ? 'hold-last' : 'return-to-idle', reducedMotionFrame: holdLast.has(name) ? 5 : name === 'sparkle' ? 3 : 0, compositeChest });
    manifest.frameCount += 6;
  }
}
await fs.writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
await fs.writeFile(path.join(root, 'manifest.js'), `window.ONE_LOCK_ANIMATIONS = ${JSON.stringify(manifest)};\n`);
console.log(`Packaged ${manifest.clips.length} clips / ${manifest.frameCount} frames from ${manifest.sheets.length} sheets.`);
