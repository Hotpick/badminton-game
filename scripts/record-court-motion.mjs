// Records Shot Lab rallies in the real game at native scale, twice: with the athlete rig from a git
// revision ("before") and with the working tree ("after"). Same seed, frames and camera for both.
// Usage: npm run record:court -- <new-output-directory> [git-ref, default HEAD]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createServer } from 'vite';
import { encodeGif } from './gif-encoder.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
/** The athlete rig and its painter (the painter reads rig-only fields such as the racket normal). */
const RIG = ['src/render/athletePose.ts', 'src/render/paintAthlete.ts'];
const PRESETS = ['clear-def', 'smash', 'smash-jump', 'net', 'lift', 'serve-short'];
const SEED = 10;
/** Sim steps (120 Hz) before and after contact. Every second step is kept, so the GIF is 60 fps sampled. */
const WINDOW = { before: 72, after: 64 };
const GIF_DELAY = 4;
const viewport = { width: 1200, height: 900 };
const chromeOnMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function capture(browser, rigSource, crops) {
  const server = await createServer({
    root: projectRoot,
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [{
      name: 'phase-5-rig-version',
      enforce: 'pre',
      load(id) { return rigSource?.get(id) ?? null; },
      transform(code, id) {
        if (id === resolve(projectRoot, 'src/main.ts')) return code + '\nObject.assign(window, { phase5App: app });';
      },
    }],
  });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const clips = {};
  try {
    await server.listen();
    await page.addInitScript(() => { Math.random = () => 0.0000091; });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`);
    await page.getByText('Лабораторія ударів', { exact: true }).click();
    await page.waitForFunction(() => window.phase5App && window.__mode()?.playback);
    for (const preset of PRESETS) {
      const info = await page.evaluate(async ({ preset, seed }) => {
        const app = window.phase5App;
        const mode = window.__mode();
        app.stop();
        const { SHOT_PRESETS } = await import('/src/sim/shotPresets.ts');
        mode.preset = SHOT_PRESETS.find((p) => p.id === preset);
        mode.scenario = 'shot';
        mode.seed = seed;
        mode.play(true);
        const { playback } = mode;
        playback.paused = true;
        playback.autoStop = false;
        const world = mode.world.parent.parent;
        world.scale.set(1);
        world.position.set(0);
        return { contact: playback.rally.contactStep, frames: playback.rally.frames.length, shot: playback.rally.shot };
      }, { preset, seed: SEED });
      const first = Math.max(0, info.contact - WINDOW.before);
      const last = Math.min(info.frames - 1, info.contact + WINDOW.after);
      const shots = await page.evaluate(({ first, last, crop }) => {
        const app = window.phase5App;
        const mode = window.__mode();
        const { playback } = mode;
        const canvas = app.canvas;
        const res = app.renderer.resolution;
        const frames = [];
        let box = null;
        while (playback.frame < last) {
          playback.stepFrame();
          if (playback.frame < first || (playback.frame - first) % 2) continue;
          mode.render(0);
          app.render();
          const b = playback.p1View.body.getBounds();
          box = box ? { x0: Math.min(box.x0, b.minX), y0: Math.min(box.y0, b.minY), x1: Math.max(box.x1, b.maxX), y1: Math.max(box.y1, b.maxY) }
            : { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY };
          frames.push({ frame: playback.frame, image: canvas.toDataURL('image/png') });
        }
        return { frames, box, res, width: canvas.width, height: canvas.height };
      }, { first, last });
      // Crop from the first (before) pass, padded, reused for the after pass.
      const crop = crops[preset] ?? (() => {
        const pad = 14;
        const x = Math.max(0, Math.floor((shots.box.x0 - pad) * shots.res));
        const y = Math.max(0, Math.floor((shots.box.y0 - pad) * shots.res));
        const w = Math.min(shots.width - x, Math.ceil((shots.box.x1 - shots.box.x0 + 2 * pad) * shots.res));
        const h = Math.min(shots.height - y, Math.ceil((shots.box.y1 - shots.box.y0 + 2 * pad) * shots.res));
        return { x, y, w: w - (w % 2), h: h - (h % 2) };
      })();
      crops[preset] = crop;
      const decoded = shots.frames.map(({ image }) => {
        const png = PNG.sync.read(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
        const out = new PNG({ width: crop.w, height: crop.h });
        PNG.bitblt(png, out, crop.x, crop.y, crop.w, crop.h, 0, 0);
        return out;
      });
      clips[preset] = { ...info, first, last, crop, frames: decoded, frameNumbers: shots.frames.map((f) => f.frame) };
    }
    if (errors.length) throw new Error(errors.join('\n'));
    return clips;
  } finally {
    await page.close();
    await server.close();
  }
}

/** Side-by-side frames with a 6 px divider: before on the left, after on the right. */
function sideBySide(a, b) {
  const gap = 6;
  const out = new PNG({ width: a.width + gap + b.width, height: Math.max(a.height, b.height) });
  out.data.fill(255);
  for (let i = 0; i < out.data.length; i += 4) out.data.set([12, 18, 20, 255], i);
  PNG.bitblt(a, out, 0, 0, a.width, a.height, 0, 0);
  PNG.bitblt(b, out, 0, 0, b.width, b.height, a.width + gap, 0);
  return out;
}

async function main(output, ref) {
  const executablePath = process.env.WEB_GAME_BROWSER ??
    (!existsSync(chromium.executablePath()) && existsSync(chromeOnMac) ? chromeOnMac : undefined);
  const browser = await chromium.launch({ executablePath, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const baseline = new Map(RIG.map((path) =>
      [resolve(projectRoot, path), execFileSync('git', ['show', `${ref}:${path}`], { cwd: projectRoot, encoding: 'utf8' })]));
    const crops = {};
    const before = await capture(browser, baseline, crops);
    const after = await capture(browser, null, crops);
    await mkdir(output, { recursive: false });
    const manifest = { browser: browser.version(), viewport, seed: SEED, baseline: ref, gifDelay: GIF_DELAY, clips: {} };
    for (const preset of PRESETS) {
      const [b, a] = [before[preset], after[preset]];
      if (b.contact !== a.contact || b.shot !== a.shot || b.frameNumbers.join() !== a.frameNumbers.join()) {
        throw new Error(`Gameplay differs between versions for ${preset}`);
      }
      const pairs = b.frames.map((frame, i) => sideBySide(frame, a.frames[i]));
      await writeFile(join(output, `${preset}-before-vs-after.gif`), encodeGif(pairs, GIF_DELAY));
      const contactIndex = b.frameNumbers.findIndex((f) => f >= b.contact);
      for (const [label, offset] of [['preparation', -16], ['contact', 0], ['follow-through', 6], ['recovery', 20]]) {
        const i = Math.max(0, Math.min(pairs.length - 1, contactIndex + offset));
        await writeFile(join(output, `${preset}-${label}.png`), PNG.sync.write(pairs[i]));
      }
      manifest.clips[preset] = { shot: b.shot, contactStep: b.contact, firstStep: b.first, lastStep: b.last, crop: b.crop, frames: pairs.length };
      console.log(`Recorded ${preset} (${pairs.length} frames)`);
    }
    await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  } finally {
    await browser.close();
  }
}

const [output, ref = 'HEAD'] = process.argv.slice(2);
if (!output) {
  console.log('Usage: npm run record:court -- <new-output-directory> [git-ref]');
  process.exitCode = 1;
} else {
  try {
    await main(resolve(output), ref);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
