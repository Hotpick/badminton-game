// Builds the motion comparison report from two `record:motion` runs (and an optional `record:court` run):
// side-by-side slow-motion GIFs, keyframe strips and a table of 3D motion metrics.
// Usage: npm run compare:motion -- <before-dir> <after-dir> <report.html> [court-dir]
import { readFileSync, existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { decompressFrames, parseGIF } from 'gifuct-js';
import { PNG } from 'pngjs';
import { encodeGif } from './gif-encoder.mjs';

const ROWS = [
  ['pelvisMin', 'Lowest pelvis (cm)'], ['pelvisRange', 'Pelvis travel (cm)'], ['kneeMeanStanding', 'Mean knee angle (°)'],
  ['kneeMin', 'Deepest knee angle (°)'], ['leanMax', 'Max trunk lean (°)'], ['separationMax', 'Max shoulder–hip separation (°)'],
  ['elbowLiftMax', 'Elbow above shoulder before contact (cm)'], ['footSlideMaxMm', 'Grounded foot slide, worst frame (mm)'],
  ['racketPeak', 'Racket head peak (m/s)'], ['racketPeakFrame', 'Peak frame'], ['racketAtContact', 'Racket head at contact (m/s)'],
  ['racketLengthAtContact', 'Hand→rim at contact (m, racket 0.538)'],
  ['racketPeakOffset', 'Racket peak frame − contact frame'], ['racketDropIntoContact', 'Racket slowdown into contact (m/s, ≤ 0 is good)'],
  ['racketAfterContact', 'Racket head one frame after contact (m/s)'], ['prepArcCm', 'Racket preparation distance from contact (cm)'],
  ['leadHeelSkidMm', 'Lead heel skid after touchdown (mm)'], ['crossoverFrames', 'Frames with crossed feet'],
  ['legGapMinCm', 'Closest leg bone axes (cm)'], ['takeoffDipCm', 'Pelvis dip around takeoff (cm)'],
];
const TITLE = process.env.MOTION_REPORT_TITLE ?? 'Phase 6 · Final animation review';

function readGif(file) {
  const buffer = readFileSync(file);
  const frames = decompressFrames(parseGIF(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length)), true);
  return frames.map((f) => ({ width: f.dims.width, height: f.dims.height, data: f.patch }));
}

function pair(a, b) {
  const gap = 4;
  const width = a.width + gap + b.width;
  const height = Math.max(a.height, b.height);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([12, 18, 20, 255], i);
  for (const [frame, x0] of [[a, 0], [b, a.width + gap]]) {
    for (let y = 0; y < frame.height; y++) {
      data.set(frame.data.subarray(y * frame.width * 4, (y + 1) * frame.width * 4), (y * width + x0) * 4);
    }
  }
  return { width, height, data };
}

const fmt = (v) => (v === null || v === undefined ? '—' : String(v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function main(beforeDir, afterDir, report, courtDir) {
  const before = JSON.parse(readFileSync(join(beforeDir, 'manifest.json')));
  const after = JSON.parse(readFileSync(join(afterDir, 'manifest.json')));
  const base = dirname(report);
  const pairs = join(base, 'pairs');
  await mkdir(pairs, { recursive: true });
  const link = (file) => esc(relative(base, file));
  const sections = [];
  for (const [clip, spec] of Object.entries(after.clips)) {
    const old = before.clips[clip];
    if (!old) continue;
    const views = [];
    for (const view of spec.views) {
      const a = readGif(join(beforeDir, clip, `${view}.gif`));
      const b = readGif(join(afterDir, clip, `${view}.gif`));
      const file = join(pairs, `${clip}-${view}.gif`);
      await writeFile(file, encodeGif(a.map((f, i) => pair(f, b[Math.min(i, b.length - 1)])), after.gifDelay));
      const keys = Object.entries(spec.keys).map(([name, frame]) => {
        const png = `f${String(frame).padStart(3, '0')}-${name}.png`;
        return `<figure><img src="${link(join(beforeDir, clip, view, png))}" alt="${esc(`${clip} ${name} before`)}">`
          + `<img src="${link(join(afterDir, clip, view, png))}" alt="${esc(`${clip} ${name} after`)}">`
          + `<figcaption>${esc(name)} · f${frame}</figcaption></figure>`;
      }).join('');
      views.push(`<h3>${esc(view)}</h3><img class="gif" src="${link(file)}" alt="${esc(`${clip} ${view} before and after`)}">`
        + `<div class="keys">${keys}</div>`);
    }
    const rows = ROWS.filter(([key]) => old.metrics[key] !== null && old.metrics[key] !== undefined)
      .map(([key, label]) => {
        const [x, y] = [old.metrics[key], spec.metrics[key]];
        return `<tr${x !== y ? ' class="changed"' : ''}><th>${esc(label)}</th><td>${fmt(x)}</td><td>${fmt(y)}</td></tr>`;
      }).join('');
    sections.push(`<section id="${esc(clip)}"><h2>${esc(clip)}</h2><p class="meta">${spec.frames} frames at 60 fps · GIF ≈${(1 / (after.gifDelay / 100) / 60).toFixed(2)}× speed · left: before, right: after</p>`
      + `${views.join('')}<table><thead><tr><th>Metric</th><th>Before</th><th>After</th></tr></thead><tbody>${rows}</tbody></table></section>`);
  }
  let court = '';
  if (courtDir && existsSync(join(courtDir, 'manifest.json'))) {
    const m = JSON.parse(readFileSync(join(courtDir, 'manifest.json')));
    const files = await readdir(courtDir);
    court = `<section id="court"><h2>Gameplay · Shot Lab seed ${m.seed}</h2><p class="meta">Native gameplay scale, same rally and frames for both rigs. Left: rig from ${esc(m.baseline)}, right: working tree. Every second 120 Hz step, GIF ≈${(1 / (m.gifDelay / 100) / 60).toFixed(2)}× speed.</p>`
      + Object.entries(m.clips).map(([preset, c]) => `<h3>${esc(preset)} → ${esc(c.shot)}</h3><img class="gif court" src="${link(join(courtDir, `${preset}-before-vs-after.gif`))}" alt="${esc(preset)}">`
        + `<div class="keys">${['preparation', 'contact', 'follow-through', 'recovery'].filter((k) => files.includes(`${preset}-${k}.png`))
          .map((k) => `<figure><img class="court" src="${link(join(courtDir, `${preset}-${k}.png`))}" alt="${esc(`${preset} ${k}`)}"><figcaption>${k}</figcaption></figure>`).join('')}</div>`).join('')
      + '</section>';
  }
  const nav = Object.keys(after.clips).map((c) => `<a href="#${esc(c)}">${esc(c)}</a>`).join('') + (court ? '<a href="#court">gameplay</a>' : '');
  await writeFile(report, `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(TITLE)}</title>
<style>
body{margin:0;background:#101a1c;color:#d9e6e1;font:14px/1.45 system-ui,sans-serif}
header{position:sticky;top:0;background:#101a1cee;padding:12px 24px;border-bottom:1px solid #2a3b3d;z-index:1}
h1{margin:0 0 6px;font-size:18px}nav a{color:#9fd8c6;margin-right:12px;text-decoration:none}
section{padding:12px 24px 28px;border-bottom:1px solid #22302f}h2{margin:12px 0 2px}h3{margin:14px 0 6px;font-size:14px;color:#9fb8b0}
.meta{color:#8aa29b;margin:0 0 6px}.gif{image-rendering:pixelated;width:min(100%,760px);display:block}
.gif.court,img.court{width:auto;height:340px;image-rendering:pixelated}
.keys{display:flex;flex-wrap:wrap;gap:8px}.keys figure{margin:0;display:flex;flex-direction:column;align-items:center}
.keys figure img{width:150px;image-rendering:pixelated;background:#18272b}.keys figure img.court{width:auto;height:170px}
figcaption{font-size:12px;color:#8aa29b}table{border-collapse:collapse;margin-top:12px}
th,td{padding:3px 10px;border-bottom:1px solid #22302f;text-align:left}td{font-variant-numeric:tabular-nums}
tr.changed td:last-child{color:#ffd28a}
</style>
<header><h1>${esc(TITLE)}</h1><nav>${nav}</nav></header>
${sections.join('\n')}
${court}
</html>
`);
  console.log(`Wrote ${report}`);
}

const [beforeDir, afterDir, report, courtDir] = process.argv.slice(2);
if (!beforeDir || !afterDir || !report) {
  console.log('Usage: npm run compare:motion -- <before-dir> <after-dir> <report.html> [court-dir]');
  process.exitCode = 1;
} else {
  try {
    await main(resolve(beforeDir), resolve(afterDir), resolve(report), courtDir && resolve(courtDir));
  } catch (error) {
    console.error(error.stack);
    process.exitCode = 1;
  }
}
