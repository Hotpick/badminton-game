import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const poses = {
  idle: { reference: 0, 'breath-rise': 9, 'breath-fall': 61 },
  ready: { stance: 0, 'breath-rise': 9, 'breath-fall': 61 },
  run: { 'first-stride': 27, 'opposite-stride': 39, braking: 73 },
  lunge: { approach: 13, plant: 23, recovery: 41 },
  smash: { preparation: 18, contact: 24, 'follow-through': 34 },
  backhand: { preparation: 18, contact: 24, 'follow-through': 34 },
  serve: { preparation: 18, contact: 24, 'follow-through': 34 },
};
const views = ['front', 'back', 'left', 'right', 'diagonal'];
const viewport = { width: 1280, height: 900 };
const zoom = 4;
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const chromeOnMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function capture(output) {
  const server = await createServer({
    root: projectRoot,
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  let browser;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const executablePath = process.env.WEB_GAME_BROWSER ??
      (!existsSync(chromium.executablePath()) && existsSync(chromeOnMac) ? chromeOnMac : undefined);
    browser = await chromium.launch({
      executablePath,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    try {
      const response = await page.goto(`http://127.0.0.1:${port}/character-lab`);
      if (!response?.ok()) throw new Error(`Character Lab returned HTTP ${response?.status()}`);
      await page.waitForFunction(() => window.characterLab);
      await page.getByRole('radio', { name: `${zoom}x`, exact: true }).check();

      await mkdir(dirname(output), { recursive: true });
      await mkdir(output);
      const canvas = page.getByTestId('character-preview');
      const screenshots = [];
      for (const [animation, frames] of Object.entries(poses)) {
        await page.locator(`input[name="animation"][value="${animation}"]`).check();
        await mkdir(join(output, animation));
        for (const view of views) {
          await page.locator(`input[name="view"][value="${view}"]`).check();
          await mkdir(join(output, animation, view));
          for (const [phase, frame] of Object.entries(frames)) {
            const { state, data, width, height } = await canvas.evaluate((element, requestedFrame) => {
              window.characterLab.seek(requestedFrame);
              return {
                state: window.characterLab.getState(),
                data: element.toDataURL('image/png'),
                width: element.width,
                height: element.height,
              };
            }, frame);
            if (state.frame !== frame || state.animation !== animation || state.view !== view ||
                state.zoom !== zoom || state.playing || state.skeleton || state.joints ||
                !data.startsWith('data:image/png;base64,')) {
              throw new Error(`Unexpected preview for ${animation}/${view}/${phase}: ${JSON.stringify(state)}`);
            }
            const png = Buffer.from(data.slice('data:image/png;base64,'.length), 'base64');
            const file = `${animation}/${view}/f${String(frame).padStart(3, '0')}-${phase}.png`;
            await writeFile(join(output, file), png);
            screenshots.push({
              file, animation, view, phase, frame, fps: state.fps, width, height,
              sha256: createHash('sha256').update(png).digest('hex'),
            });
          }
        }
        console.log(`Captured ${animation} (${Object.keys(frames).length * views.length} PNGs)`);
      }
      if (errors.length) throw new Error('Character Lab reported browser errors');
      await writeFile(join(output, 'manifest.json'), JSON.stringify({
        browser: browser.version(), viewport, zoom, screenshots,
      }, null, 2) + '\n');
      console.log(`Saved ${screenshots.length} PNGs and manifest.json to ${output}`);
    } catch (error) {
      if (errors.length) console.error(errors.join('\n'));
      throw error;
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
}

const args = process.argv.slice(2);
if (args.length > 1 || args[0] === '--help') {
  console.log('Usage: npm run capture:poses -- [new-output-directory]');
  process.exitCode = args.length > 1 ? 1 : 0;
} else {
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  const output = resolve(args[0] ?? join('artifacts', 'character-lab', timestamp));
  try {
    await capture(output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
