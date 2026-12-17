import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { PNG } from 'pngjs';

const defaultDirectory = 'artifacts/character-lab';
const usage = 'Usage: npm run compare:poses -- [before-directory after-directory [report.html]]';

async function listPngs(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return new Set(entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.png')
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/')));
}

function comparePixels(before, after) {
  const width = Math.max(before?.width ?? 0, after?.width ?? 0);
  const height = Math.max(before?.height ?? 0, after?.height ?? 0);
  const diff = new PNG({ width, height });
  let changed = 0;
  let compared = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inBefore = before && x < before.width && y < before.height;
      const inAfter = after && x < after.width && y < after.height;
      if (!inBefore && !inAfter) continue;
      compared++;

      const oldIndex = inBefore ? (y * before.width + x) * 4 : -1;
      const newIndex = inAfter ? (y * after.width + x) * 4 : -1;
      const outIndex = (y * width + x) * 4;
      if (!inBefore || !inAfter ||
          before.data[oldIndex] !== after.data[newIndex] ||
          before.data[oldIndex + 1] !== after.data[newIndex + 1] ||
          before.data[oldIndex + 2] !== after.data[newIndex + 2] ||
          before.data[oldIndex + 3] !== after.data[newIndex + 3]) {
        changed++;
        diff.data.set([255, 56, 149, 255], outIndex);
      } else {
        for (let channel = 0; channel < 3; channel++) {
          diff.data[outIndex + channel] = Math.round(after.data[newIndex + channel] * 0.4);
        }
        diff.data[outIndex + 3] = after.data[newIndex + 3];
      }
    }
  }
  return { diff, changed, compared };
}

const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function imagePanel(label, png, image, frame) {
  const visual = png ? `<button class="inspect" type="button" aria-label="View ${label} at full size">
    <img alt="${label}" loading="lazy" decoding="async" src="data:image/png;base64,${png.toString('base64')}"
      width="${image.width}" height="${image.height}" style="width:${100 * image.width / frame.width}%">
  </button>` : '<span class="missing">No snapshot</span>';
  return `<figure><figcaption>${label}</figcaption>
    <div class="frame" style="aspect-ratio:${frame.width}/${frame.height}">${visual}</div>
  </figure>`;
}

function report(rows, total) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Character Lab · Pose comparison</title>
  <style>
    :root { color-scheme: dark; font: 16px/1.5 system-ui, sans-serif; background: #10191c; color: #e8eee8; }
    * { box-sizing: border-box; }
    body { max-width: 1540px; margin: auto; padding: 32px clamp(14px, 4vw, 56px); }
    h1 { margin: 0; font-size: clamp(26px, 4vw, 44px); letter-spacing: -.04em; }
    p { margin: 5px 0; color: #b7c8c2; }
    main { display: grid; gap: 20px; margin-top: 26px; }
    article { padding: clamp(10px, 2vw, 20px); border: 1px solid #35474b; border-radius: 9px; background: #162124; }
    h2 { margin: 0; font: 600 15px/1.45 ui-monospace, monospace; overflow-wrap: anywhere; }
    .panels { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: clamp(4px, 1vw, 14px); margin-top: 12px; }
    figure { margin: 0; }
    figcaption { margin-bottom: 4px; font-size: 13px; font-weight: 650; }
    figure:last-child figcaption { color: #ff91c4; }
    .frame { background: #10191c; border: 1px solid #35474b; }
    .inspect { background: none; border: 0; padding: 0; cursor: zoom-in; display: block; width: 100%; text-align: left; }
    img { display: block; height: auto; image-rendering: pixelated; }
    .missing { display: grid; place-items: center; height: 100%; padding: 4px; text-align: center; color: #b7c8c2; font-size: 13px; }
    button:focus-visible { outline: 2px solid #c9ef9a; outline-offset: 3px; }
    dialog { max-width: 94vw; max-height: 92vh; padding: 0; color: inherit; background: #162124; border: 1px solid #35474b; }
    dialog::backdrop { background: #000b; }
    dialog form { position: sticky; top: 0; text-align: right; padding: 8px; background: #162124; }
    dialog button { padding: 6px 12px; font: inherit; }
  </style>
</head>
<body>
  <header>
    <h1>Character Lab · Pose comparison</h1>
    <p>${rows.length} of ${total} ${total === 1 ? 'pose' : 'poses'} changed${rows.length ? ' · Pink pixels show differences.' : '.'}</p>
  </header>
  <main>${rows.join('\n')}</main>
  ${rows.length ? `<dialog aria-label="Full-size snapshot">
    <form method="dialog"><button>Close</button></form>
    <img alt="">
  </dialog>
  <script>
    const dialog = document.querySelector('dialog');
    const fullSize = dialog.querySelector('img');
    document.querySelector('main').addEventListener('click', (event) => {
      const source = event.target.closest('.inspect')?.querySelector('img');
      if (!source) return;
      fullSize.src = source.src;
      fullSize.alt = source.alt;
      dialog.showModal();
    });
  </script>` : ''}
</body>
</html>\n`;
}

async function compareFolders(before, after, output) {
  const [beforeFiles, afterFiles] = await Promise.all([listPngs(before), listPngs(after)]);
  const files = [...new Set([...beforeFiles, ...afterFiles])].sort();
  if (!files.length) throw new Error('No PNG snapshots found in either directory.');

  const rows = [];
  for (const file of files) {
    const [oldPng, newPng] = await Promise.all([
      beforeFiles.has(file) ? readFile(join(before, file)) : null,
      afterFiles.has(file) ? readFile(join(after, file)) : null,
    ]);
    if (oldPng && newPng && oldPng.equals(newPng)) continue;

    const oldImage = oldPng && PNG.sync.read(oldPng);
    const newImage = newPng && PNG.sync.read(newPng);
    const { diff, changed, compared } = comparePixels(oldImage, newImage);
    if (!changed) continue;

    const status = !oldPng ? 'Added · ' : !newPng ? 'Removed · ' : '';
    const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 4 })
      .format(changed / compared);
    rows.push(`<article>
      <h2>${escapeHtml(file)}</h2>
      <p>${status}${changed.toLocaleString('en')} / ${compared.toLocaleString('en')} pixels changed (${percent})</p>
      <div class="panels">
        ${imagePanel('Before', oldPng, oldImage, diff)}
        ${imagePanel('After', newPng, newImage, diff)}
        ${imagePanel('Pixel diff', PNG.sync.write(diff), diff, diff)}
      </div>
    </article>`);
  }

  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, report(rows, files.length));
  console.log(`${rows.length} / ${files.length} changed · ${output}`);
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (args.length === 1 || args.length > 3) {
  console.error(usage);
  process.exitCode = 1;
} else {
  const before = resolve(args[0] ?? join(defaultDirectory, 'before'));
  const after = resolve(args[1] ?? join(defaultDirectory, 'after'));
  const output = resolve(args[2] ?? join(dirname(after), 'report.html'));
  try {
    if (extname(output).toLowerCase() !== '.html') throw new Error('The report filename must end in .html.');
    await compareFolders(before, after, output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
