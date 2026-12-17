// Captures the Character Lab renderer comparison (Original | Current | V2 | Target) as PNG sheets.
// Usage: node scripts/capture-renderer-compare.mjs [output-dir] [views=back,diagonal] [frame=60]
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] ?? join(projectRoot, 'artifacts/character-lab/renderer-v2'));
const views = (process.argv[3] ?? 'back,diagonal').split(',');
const frame = Number(process.argv[4] ?? 60);
const densities = ['game', '2x game', 'lab 4x'];
const chromeOnMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await server.listen();
  const { port } = server.httpServer.address();
  const executablePath = process.env.WEB_GAME_BROWSER ??
    (!existsSync(chromium.executablePath()) && existsSync(chromeOnMac) ? chromeOnMac : undefined);
  browser = await chromium.launch({ executablePath, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${port}/character-lab`);
  await page.waitForFunction(() => window.characterLab);
  await page.locator('input[name="mode"][value="compare"]').check();
  await mkdir(output, { recursive: true });
  for (const density of densities) {
    await page.locator(`input[name="density"][value="${density}"]`).check();
    for (const view of views) {
      await page.locator(`input[name="view"][value="${view}"]`).check();
      const sheet = await page.evaluate(async (requested) => {
        window.characterLab.seek(requested);
        await new Promise((r) => setTimeout(r, 300));
        const canvases = Object.entries(window.characterLab.compareCanvases());
        const { width, height } = canvases[0][1];
        const scale = Math.max(1, Math.round(560 / height));
        const sheet = document.createElement('canvas');
        const label = 26;
        sheet.width = canvases.length * width * scale + (canvases.length - 1) * 4;
        sheet.height = height * scale + label;
        const ctx = sheet.getContext('2d');
        ctx.fillStyle = '#10191c';
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        ctx.imageSmoothingEnabled = false;
        ctx.font = '14px system-ui, sans-serif';
        canvases.forEach(([name, canvas], i) => {
          const x = i * (width * scale + 4);
          ctx.drawImage(canvas, x, label, width * scale, height * scale);
          ctx.fillStyle = '#e8eee8';
          ctx.fillText(name, x + 8, 18);
        });
        return { data: sheet.toDataURL('image/png') };
      }, frame);
      const file = join(output, `${density.replace(/\s+/g, '-')}-${view}-f${frame}.png`);
      await writeFile(file, Buffer.from(sheet.data.split(',')[1], 'base64'));
      console.log(file);
    }
  }
  console.log('V2 median frame time incl. GPU:', JSON.stringify(await page.evaluate(() => window.characterLab.benchmarkV2())));
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser?.close();
  await server.close();
}
