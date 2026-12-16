import { Application, TextureSource } from 'pixi.js';
import { createCourt } from './render/court';
import { VIEW_H, VIEW_W, toGround } from './render/view';
import { Sandbox } from './sandbox/sandbox';
import { SHOT_PRESETS } from './sim/shotPresets';
import { FixedLoop } from './sim/loop';

TextureSource.defaultOptions.scaleMode = 'nearest';

const stage = document.getElementById('stage')!;
const panel = document.getElementById('panel')!;

const app = new Application();
await app.init({ width: VIEW_W, height: VIEW_H, background: 0x1b2630, antialias: false, resolution: 1 });
stage.appendChild(app.canvas);

/** Ціле масштабування pixel art під доступний простір. */
function fit(): void {
  const scale = Math.max(1, Math.floor(Math.min(stage.clientWidth / VIEW_W, stage.clientHeight / VIEW_H)));
  app.canvas.style.width = `${VIEW_W * scale}px`;
  app.canvas.style.height = `${VIEW_H * scale}px`;
}
window.addEventListener('resize', fit);
fit();

app.stage.addChild(createCourt());
const sandbox = new Sandbox();
app.stage.addChild(sandbox.layer);

const loop = new FixedLoop(() => sandbox.step());
app.ticker.add((t) => sandbox.render(loop.advance(t.deltaMS / 1000)));

// ---------- Миша: ціль (ЛКМ, можна тягнути), точка удару (Shift+ЛКМ або ПКМ) ----------
function groundAt(e: PointerEvent) {
  const r = app.canvas.getBoundingClientRect();
  return toGround(((e.clientX - r.left) / r.width) * VIEW_W, ((e.clientY - r.top) / r.height) * VIEW_H);
}
let dragging: 'target' | 'from' | null = null;
app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
app.canvas.addEventListener('pointerdown', (e) => {
  dragging = e.button === 2 || e.shiftKey ? 'from' : 'target';
  app.canvas.setPointerCapture(e.pointerId);
  apply(e);
});
app.canvas.addEventListener('pointermove', (e) => dragging && apply(e));
app.canvas.addEventListener('pointerup', () => (dragging = null));
function apply(e: PointerEvent) {
  const p = groundAt(e);
  if (dragging === 'target') sandbox.setTarget(p.x, p.y);
  else if (dragging === 'from') sandbox.setFrom(p.x, p.y);
}

// ---------- Клавіатура ----------
window.addEventListener('keydown', (e) => {
  const preset = SHOT_PRESETS.find((p) => p.key === e.key);
  if (preset) {
    sandbox.selectPreset(preset);
    sandbox.launch();
    return;
  }
  switch (e.key) {
    case ' ':
    case 'Enter':
      e.preventDefault();
      sandbox.launch();
      break;
    case '[':
      sandbox.nudgeContactHeight(-0.1);
      break;
    case ']':
      sandbox.nudgeContactHeight(0.1);
      break;
    case 't':
    case 'T':
      loop.timeScale = loop.timeScale === 1 ? 0.2 : 1;
      renderPanel();
      break;
    case 'p':
    case 'P':
      loop.paused = !loop.paused;
      renderPanel();
      break;
    case '.':
      if (loop.paused) loop.stepOnce();
      break;
    case 'h':
    case 'H':
      sandbox.showPrediction = !sandbox.showPrediction;
      renderPanel();
      break;
  }
});

// ---------- Панель ----------
const kmh = (mps: number) => mps * 3.6;
const f = (n: number | null | undefined, d = 1, unit = '') => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n.toFixed(d)}${unit}`);
const outcomeLabel = (o: string | null) =>
  o === 'in' ? '<span class="ok">В полі</span>' : o === 'out' ? '<span class="bad">Аут</span>' : o === 'net' ? '<span class="warn">Сітка</span>' : '—';

function renderPanel(): void {
  const s = sandbox.stats;
  const unreachable = s && s.error > 0.1;
  panel.innerHTML = `
    <h1>Пісочниця волана</h1>
    <p class="sub">Етап 1 — фізика польоту</p>

    <h2>Удари</h2>
    <div class="shots">
      ${SHOT_PRESETS.map(
        (p) => `<button data-id="${p.id}" class="${p.id === sandbox.preset.id ? 'active' : ''}"><kbd>${p.key}</kbd>${p.name}</button>`,
      ).join('')}
    </div>

    <h2>Прогноз</h2>
    <dl class="stats">
      <dt>Початкова швидкість</dt><dd>${s ? `${f(kmh(s.speed), 0)} км/год` : '—'}</dd>
      <dt>Кут вильоту</dt><dd>${f(s?.elevationDeg, 1, '°')}</dd>
      <dt>Висота контакту</dt><dd>${f(sandbox.from.z, 2, ' м')}</dd>
      <dt>Апекс</dt><dd>${f(s?.apexZ, 2, ' м')}</dd>
      <dt>Час польоту</dt><dd>${f(s?.flightTime, 2, ' с')}</dd>
      <dt>Запас над сіткою</dt><dd>${f(s?.netClearance, 2, ' м')}</dd>
      <dt>Швидкість над сіткою</dt><dd>${s?.speedAtNet ? `${f(kmh(s.speedAtNet), 0)} км/год` : '—'}</dd>
      <dt>Швидкість при падінні</dt><dd>${s?.speedAtLanding ? `${f(kmh(s.speedAtLanding), 0)} км/год` : '—'}</dd>
      <dt>Результат</dt><dd>${outcomeLabel(s?.outcome ?? null)}</dd>
      ${unreachable ? `<dt class="warn">Ціль недосяжна</dt><dd class="warn">±${f(s!.error, 2, ' м')}</dd>` : ''}
    </dl>

    <h2>Останній політ</h2>
    <dl class="stats">
      <dt>Результат</dt><dd>${outcomeLabel(sandbox.liveOutcome)}</dd>
    </dl>

    <h2>Керування</h2>
    <ul class="keys">
      <li><kbd>1</kbd>…<kbd>-</kbd> вибрати удар і запустити</li>
      <li><kbd>Space</kbd> повторити удар</li>
      <li>ЛКМ / тягнути — ціль</li>
      <li>Shift+ЛКМ або ПКМ — точка удару</li>
      <li><kbd>[</kbd> <kbd>]</kbd> висота контакту</li>
      <li><kbd>T</kbd> сповільнення ${loop.timeScale < 1 ? '<span class="warn">(увімк.)</span>' : ''}</li>
      <li><kbd>P</kbd> пауза ${loop.paused ? '<span class="warn">(увімк.)</span>' : ''}, <kbd>.</kbd> крок</li>
      <li><kbd>H</kbd> прогноз траєкторії ${sandbox.showPrediction ? '' : '<span class="warn">(вимк.)</span>'}</li>
    </ul>
  `;
  panel.querySelectorAll<HTMLButtonElement>('.shots button').forEach((b) =>
    b.addEventListener('click', () => {
      sandbox.selectPreset(SHOT_PRESETS.find((p) => p.id === b.dataset.id)!);
      sandbox.launch();
    }),
  );
}

let panelQueued = false;
sandbox.setOnChange(() => {
  if (panelQueued) return;
  panelQueued = true;
  requestAnimationFrame(() => {
    panelQueued = false;
    renderPanel();
  });
});
renderPanel();
