// Records every Character Lab clip frame by frame: slow-motion GIFs, keyframe PNGs and 3D motion metrics.
// Usage: npm run record:motion -- <new-output-directory>
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createServer } from 'vite';
import { encodeGif } from './gif-encoder.mjs';
import { motionMetrics } from './motion-metrics.mjs';

const stroke = { preparation: 16, acceleration: 22, contact: 24, 'follow-through': 30, recovery: 46 };
export const RECORDINGS = {
  idle: { views: ['diagonal'], keys: { rest: 0, inhale: 9, exhale: 61 } },
  ready: { views: ['diagonal', 'right'], keys: { stance: 0, inhale: 9, exhale: 61 } },
  'split-step': { views: ['front', 'right'], keys: { ready: 8, unweight: 14, airborne: 18, landing: 25, push: 30, drive: 42, braking: 56, recovery: 84 } },
  run: { views: ['diagonal', 'right'], keys: { 'first-step': 8, stride: 27, 'opposite-stride': 39, braking: 66, settle: 80 } },
  footwork: { views: ['front', 'diagonal'], keys: { start: 6, chasse: 24, plant: 44, 'change-direction': 50, crossover: 66, braking: 100, recovery: 124 } },
  retreat: { views: ['front', 'diagonal'], keys: { start: 6, 'side-on': 22, chasse: 30, crossover: 44, uncross: 52, braking: 60, recovery: 80 } },
  lunge: { views: ['right', 'diagonal'], keys: { approach: 13, plant: 23, deepest: 28, recovery: 41, settle: 55 } },
  'forward-lunge': { views: ['right', 'diagonal'], keys: { approach: 13, plant: 23, deepest: 28, recovery: 41, settle: 55 } },
  'side-lunge': { views: ['front', 'diagonal'], keys: { approach: 13, plant: 23, deepest: 28, recovery: 41, settle: 55 } },
  clear: { views: ['right', 'diagonal'], keys: stroke, contact: 24 },
  smash: { views: ['right', 'diagonal'], keys: stroke, contact: 24 },
  'jump-smash': { views: ['right', 'diagonal'], keys: { loading: 7, takeoff: 11, airborne: 18, contact: 24, 'follow-through': 30, landing: 45, recovery: 62 }, contact: 24 },
  backhand: { views: ['back', 'diagonal'], keys: stroke, contact: 24 },
  serve: { views: ['right', 'diagonal'], keys: { setup: 4, preparation: 16, contact: 24, 'follow-through': 30, recovery: 46 }, contact: 24 },
  'net-shot': { views: ['right', 'diagonal'], keys: { approach: 12, plant: 21, contact: 24, 'follow-through': 30, recovery: 56 }, contact: 24 },
};
/** GIF frame delay in 1/100 s. Clips are 60 fps, so 3 cs plays at ≈0.55× speed. */
export const GIF_DELAY = 3;
const viewport = { width: 1280, height: 900 };
const zoom = 2;
// Device-pixel crop around the feet. The Lab renders at resolution 2 and follows the player.
const crop = { left: 230, top: 390, width: 460, height: 480 };
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const chromeOnMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const decode = (url) => PNG.sync.read(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));

async function grab(page, frames, scale) {
  return page.evaluate(({ frames, crop, zoom, scale }) => {
    const source = document.querySelector('[data-testid="character-preview"]');
    const out = document.createElement('canvas');
    out.width = crop.width * scale;
    out.height = crop.height * scale;
    const g = out.getContext('2d');
    g.imageSmoothingEnabled = scale < 1;
    const cx = 2 * Math.round(source.width / 4);
    const cy = 2 * Math.round(source.height / 4 + 25 * zoom);
    return frames.map((frame) => {
      window.characterLab.seek(frame);
      g.fillStyle = '#18272b';
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(source, cx - crop.left, cy - crop.top, crop.width, crop.height, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    });
  }, { frames, crop, zoom, scale });
}

async function record(output) {
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const executablePath = process.env.WEB_GAME_BROWSER ??
      (!existsSync(chromium.executablePath()) && existsSync(chromeOnMac) ? chromeOnMac : undefined);
    browser = await chromium.launch({ executablePath, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    page.setDefaultTimeout(30_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    const response = await page.goto(`http://127.0.0.1:${port}/character-lab`);
    if (!response?.ok()) throw new Error(`Character Lab returned HTTP ${response?.status()}`);
    await page.waitForFunction(() => window.characterLab);
    await page.getByRole('radio', { name: `${zoom}x`, exact: true }).check();
    await mkdir(output, { recursive: false });

    const manifest = { browser: browser.version(), viewport, zoom, gifDelay: GIF_DELAY, clips: {} };
    for (const [animation, spec] of Object.entries(RECORDINGS)) {
      await page.locator(`input[name="animation"][value="${animation}"]`).check();
      const { lastFrame } = await page.evaluate(() => window.characterLab.getState());
      const data = await page.evaluate((name) => window.characterLab.clip(name), animation);
      const metrics = motionMetrics(data, spec.contact ?? null);
      await mkdir(join(output, animation));
      manifest.clips[animation] = { frames: lastFrame + 1, keys: spec.keys, views: spec.views, metrics };
      for (const view of spec.views) {
        await page.locator(`input[name="view"][value="${view}"]`).check();
        const all = Array.from({ length: lastFrame + 1 }, (_, i) => i);
        const frames = (await grab(page, all, 0.5)).map(decode);
        await writeFile(join(output, animation, `${view}.gif`), encodeGif(frames, GIF_DELAY));
        const keys = Object.entries(spec.keys);
        const stills = await grab(page, keys.map(([, f]) => f), 1);
        await mkdir(join(output, animation, view));
        await Promise.all(stills.map((url, i) => writeFile(
          join(output, animation, view, `f${String(keys[i][1]).padStart(3, '0')}-${keys[i][0]}.png`),
          Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))));
      }
      console.log(`Recorded ${animation} (${lastFrame + 1} frames × ${spec.views.length} views)`);
    }
    if (errors.length) throw new Error(`Character Lab reported browser errors:\n${errors.join('\n')}`);
    await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    console.log(`Saved recordings to ${output}`);
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.length !== 1) {
    console.log('Usage: npm run record:motion -- <new-output-directory>');
    process.exitCode = 1;
  } else {
    try {
      await record(resolve(args[0]));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
