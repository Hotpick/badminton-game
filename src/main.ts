import { Application, Container, TextureSource } from 'pixi.js';
import { CameraRig } from './render/cameraRig';
import { HitDrill } from './modes/hitDrill';
import { Mode } from './modes/mode';
import { ShotLab } from './modes/shotLab';
import { createCourt } from './render/court';
import { COLORS, VIEW_H, VIEW_W, toGround } from './render/view';
import { FixedLoop } from './sim/loop';

TextureSource.defaultOptions.scaleMode = 'nearest';

const stage = document.getElementById('stage')!;
const panel = document.getElementById('panel')!;

const app = new Application();
await app.init({ width: VIEW_W, height: VIEW_H, background: COLORS.sky, antialias: false, resolution: 1 });
stage.appendChild(app.canvas);

/** Ціле масштабування pixel art під доступний простір. */
function fit(): void {
  const scale = Math.max(1, Math.floor(Math.min(stage.clientWidth / VIEW_W, stage.clientHeight / VIEW_H)));
  app.canvas.style.width = `${VIEW_W * scale}px`;
  app.canvas.style.height = `${VIEW_H * scale}px`;
}
window.addEventListener('resize', fit);
fit();

// Увесь світ в одному контейнері — камера-риг масштабує його під час високих ударів.
const world = new Container();
app.stage.addChild(world);
world.addChild(createCourt());
const rig = new CameraRig(world);

// ---------- Режими ----------
const modes: (() => Mode)[] = [() => new HitDrill(), () => new ShotLab()];
let modeIndex = 0;
let mode: Mode;
const loop = new FixedLoop(() => mode.step());

function switchMode(i: number): void {
  if (mode) world.removeChild(mode.layer);
  modeIndex = i;
  mode = modes[i]();
  world.addChild(mode.layer);
  mode.setOnChange(queuePanel);
  renderPanel();
}

app.ticker.add((t) => {
  const dt = t.deltaMS / 1000;
  mode.render(loop.advance(dt));
  rig.update(mode.cameraPoints?.() ?? [], loop.paused ? 0 : dt * loop.timeScale);
});

// ---------- Миша ----------
function groundAt(e: PointerEvent) {
  const r = app.canvas.getBoundingClientRect();
  const s = rig.unproject(((e.clientX - r.left) / r.width) * VIEW_W, ((e.clientY - r.top) / r.height) * VIEW_H);
  return toGround(s.x, s.y);
}
app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
app.canvas.addEventListener('pointerdown', (e) => {
  app.canvas.setPointerCapture(e.pointerId);
  mode.onPointer?.('down', groundAt(e), e);
});
app.canvas.addEventListener('pointermove', (e) => mode.onPointer?.('move', groundAt(e), e));
app.canvas.addEventListener('pointerup', (e) => mode.onPointer?.('up', groundAt(e), e));

// ---------- Клавіатура: глобальні, потім режим ----------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  switch (e.code) {
    case 'Tab':
      switchMode((modeIndex + 1) % modes.length);
      return;
    case 'KeyT':
      loop.timeScale = loop.timeScale === 1 ? 0.2 : 1;
      renderPanel();
      return;
    case 'KeyP':
    case 'Escape':
      loop.paused = !loop.paused;
      renderPanel();
      return;
    case 'Period':
      if (loop.paused) loop.stepOnce();
      return;
  }
  if (mode.onKey?.(e)) renderPanel();
});

// ---------- Панель ----------
function renderPanel(): void {
  panel.innerHTML = `
    <h1>${mode.title}</h1>
    <p class="sub"><kbd>Tab</kbd> інший режим · <kbd>T</kbd> сповільнення${loop.timeScale < 1 ? ' <span class="warn">увімк.</span>' : ''} · <kbd>P</kbd>/<kbd>Esc</kbd> пауза${loop.paused ? ' <span class="warn">увімк.</span>' : ''}</p>
    ${mode.panelHtml()}
  `;
  mode.bindPanel?.(panel);
}

let panelQueued = false;
function queuePanel(): void {
  if (panelQueued) return;
  panelQueued = true;
  requestAnimationFrame(() => {
    panelQueued = false;
    renderPanel();
  });
}

switchMode(0);

// Лише для розробки: доступ до поточного режиму з консолі браузера.
if (import.meta.env.DEV) (window as unknown as { __mode: () => Mode }).__mode = () => mode;
