import './style.css';
import { Application, Container, Graphics, TextureSource } from 'pixi.js';
import { athleteRendering } from './render/athleteRendering';
import { CameraRig } from './render/cameraRig';
import { HitDrill } from './modes/hitDrill';
import { Mode } from './modes/mode';
import { ShotLab } from './modes/shotLab';
import { MatchMode } from './modes/match';
import { Tutorial, type TutorialOptions } from './modes/tutorial';
import { isRallyLesson, lessonById } from './modes/lessons';
import { FinalLesson } from './modes/finalLesson';
import { Menu, MenuChoice, connectedPads } from './ui/menu';
import { PauseScreen } from './ui/pauseScreen';
import { createCourt, type MatchCourt } from './render/court';
import { drawWallScore } from './render/hall';
import { createNightCourt, NIGHT_SKY } from './render/nightCourt';
import { CAMERA, COLORS, VIEW_H, VIEW_W, setViewport, toGround } from './render/view';
import { FixedLoop } from './sim/loop';
import { IS_TOUCH, isMobileLayout, landscapeQuery, syncUiClasses, touchControlsOn } from './ui/device';
import { touchPad } from './input/touch';
import { unlockShuttleAudio } from './audio/shuttleHit';

window.addEventListener('pointerup', unlockShuttleAudio, { capture: true });
window.addEventListener('keydown', unlockShuttleAudio, { capture: true });

TextureSource.defaultOptions.scaleMode = 'nearest';

const stage = document.getElementById('stage')!;
const panel = document.getElementById('panel')!;

function desiredViewport(): { w: number; h: number; cy: number } {
  if (!isMobileLayout()) return { w: 400, h: 240, cy: 90 };
  const w = IS_TOUCH ? Math.min(stage.clientWidth, stage.clientHeight) : stage.clientWidth;
  const h = IS_TOUCH ? Math.max(stage.clientWidth, stage.clientHeight) : stage.clientHeight;
  const ratio = w > 0 ? Math.min(2.2, Math.max(1.33, h / w)) : 1.8;
  const viewH = Math.round(240 * ratio);
  return { w: 240, h: viewH, cy: Math.round(viewH * 0.36) };
}

const initVp = desiredViewport();
setViewport(initVp.w, initVp.h, initVp.cy);

const app = new Application();
await app.init({ width: VIEW_W, height: VIEW_H, background: COLORS.sky, antialias: false, resolution: 2 });
stage.appendChild(app.canvas);

// Увесь світ в одному контейнері — камера-риг масштабує його під час високих ударів.
const world = new Container();
app.stage.addChild(world);
const courtLayer = new Container();
world.addChild(courtLayer);
courtLayer.addChild(createCourt());
const wallScore = world.addChild(new Graphics({ label: 'Wall score' }));
const rig = new CameraRig(world);

// ---------- Режими й меню ----------
let mode: Mode | undefined;
let activeCourt: MatchCourt = 'standard';
const loop = new FixedLoop(() => mode!.step());

function rebuildCourt(): void {
  for (const c of courtLayer.removeChildren()) c.destroy({ children: true });
  courtLayer.addChild(activeCourt === 'evening' ? createNightCourt() : createCourt());
}

function refreshWallScore(): void {
  wallScore.visible = activeCourt === 'standard';
  if (!wallScore.visible) return;
  drawWallScore(wallScore, mode instanceof MatchMode ? mode.match : mode instanceof FinalLesson ? mode.matchMode.match : undefined);
}

/**
 * Масштаб pixel art під доступний простір. На широкому екрані — цілий (рівні пікселі);
 * у мобільному інтерфейсі цілий дав би замалий кадр, тож дробовий на всю площу,
 * а рендер — у щільності екрана, щоб нерівність пікселів була ледь помітною.
 */
function fit(): void {
  const mobile = isMobileLayout();
  document.documentElement.classList.toggle('mobile', mobile);
  const next = desiredViewport();
  const changed = next.w !== VIEW_W || next.h !== VIEW_H || next.cy !== CAMERA.cy;
  if (changed) {
    setViewport(next.w, next.h, next.cy);
    rebuildCourt();
    mode?.onViewportChange?.();
    refreshWallScore();
  }
  const raw = Math.min(stage.clientWidth / VIEW_W, stage.clientHeight / VIEW_H);
  const scale = mobile ? Math.max(0.5, raw) : Math.max(1, Math.floor(raw));
  const res = mobile ? Math.min(4, Math.max(2, Math.ceil(scale * devicePixelRatio))) : 2;
  if (changed || app.renderer.resolution !== res) app.renderer.resize(VIEW_W, VIEW_H, res);
  athleteRendering.resolution = res;
  app.canvas.style.width = `${Math.round(VIEW_W * scale)}px`;
  app.canvas.style.height = `${Math.round(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fit);
// iOS віддає нові розміри не одразу після повороту.
window.addEventListener('orientationchange', () => setTimeout(fit, 250));
fit();

function setMode(next: Mode): void {
  if (mode) {
    world.removeChild(mode.layer);
    mode.dispose?.();
  }
  mode = next;
  const court = next instanceof MatchMode ? next.config.court ?? 'standard' : 'standard';
  if (activeCourt !== court) {
    activeCourt = court;
    app.renderer.background.color = court === 'evening' ? NIGHT_SKY : COLORS.sky;
    rebuildCourt();
  }
  world.addChild(mode.layer);
  mode.setOnChange(() => {
    refreshWallScore();
    queuePanel();
  });
  refreshWallScore();
  mode.onTimeScale?.(loop.timeScale);
  renderPanel();
}

function newDrill(): HitDrill {
  return new HitDrill(menu.settings.players[0], touchControlsOn(menu.settings) ? menu.settings : null);
}

function fromMenu(c: MenuChoice): void {
  const settings = menu.settings;
  const court = settings.matchCourt;
  switch (c.kind) {
    case 'match-ai':
      setMode(new MatchMode({ system: c.system, opponent: { kind: 'ai', level: c.level }, p1Pad: connectedPads()[0] ?? null, settings, court }));
      break;
    case 'ai-vs-ai':
      setMode(new MatchMode({ system: c.system, opponent: { kind: 'ai', level: c.p2 }, p1Pad: null, settings, court, p1Ai: c.p1 }));
      break;
    case 'match-2p': {
      // P2 — останній підключений геймпад; P1 — клавіатура (+ перший геймпад, якщо їх два).
      const p2 = c.pads[c.pads.length - 1];
      setMode(new MatchMode({ system: c.system, opponent: { kind: 'gamepad', index: p2 }, p1Pad: c.pads.length > 1 ? c.pads[0] : null, settings, court }));
      break;
    }
    case 'hit-drill':
      setMode(newDrill());
      break;
    case 'shot-lab':
      setMode(new ShotLab());
      break;
    case 'lesson':
      setMode(newTutorial(c.lesson, c.practice));
      break;
  }
  setPaused(false);
}

function newTutorial(id: number, practice: boolean): Mode {
  const lesson = lessonById(id)!;
  const opts: TutorialOptions = {
    lesson,
    practice,
    touch: touchControlsOn(menu.settings) ? menu.settings : null,
    progress: menu.progress,
    onFinish: (l) => {
      pause.hide();
      menu.showLessonDone(l.id);
    },
    onExitToList: () => {
      pause.hide();
      menu.showTutorial(true);
    },
  };
  // Урок 11 — справжні розіграші проти AI, решта — подачі робота.
  return isRallyLesson(lesson) ? new FinalLesson({ ...opts, settings: menu.settings, p1Pad: connectedPads()[0] ?? null }) : new Tutorial(opts);
}

const menu = new Menu(fromMenu, () => setPaused(false));
athleteRendering.renderer = menu.settings.renderer;

function setPaused(on: boolean, reason = 'Гру зупинено'): void {
  loop.paused = on;
  if (on && !menu.open) pause.show(reason);
  else pause.hide();
  renderPanel();
}

function toggleMenu(): void {
  if (menu.open) menu.hide();
  else {
    pause.hide();
    menu.show(true);
  }
}

const pause = new PauseScreen({
  togglePause: () => {
    if (!menu.open) setPaused(!loop.paused);
  },
  openMenu: toggleMenu,
  actions: () => mode?.touchActions?.() ?? [],
  actionsEverywhere: () => !!mode?.pauseActionsEverywhere,
  padLost: (i) => {
    if (!menu.open && mode?.usesPad?.(i)) setPaused(true, `Геймпад ${i + 1} відключився — підключи його й натисни Start`);
  },
});

// ---------- Телефон ----------
const pauseBtn = document.createElement('button');
pauseBtn.id = 'pause-btn';
pauseBtn.setAttribute('aria-label', 'Пауза');
pauseBtn.textContent = '❚❚';
pauseBtn.addEventListener('click', () => setPaused(true));
stage.appendChild(pauseBtn);

const rotate = document.createElement('div');
rotate.id = 'rotate';
rotate.innerHTML = '<div><div class="phone"></div><p>Поверни телефон вертикально</p></div>';
document.body.appendChild(rotate);
// Поворот у горизонталь посеред розіграшу — пауза, щоб не програти очко наосліп.
landscapeQuery.addEventListener('change', (e) => {
  if (IS_TOUCH && e.matches && !menu.open && !loop.paused) setPaused(true);
});

let padShown = false;
/** Кнопки на екрані видно лише під час гри; ховаючи — відпускаємо все, щоб нічого не «залипло». */
function syncTouchPad(show: boolean): void {
  if (!IS_TOUCH || show === padShown) return;
  padShown = show;
  if (!show) touchPad().clear();
  document.documentElement.classList.toggle('touch-controls', show);
}

app.ticker.add((t) => {
  const dt = t.deltaMS / 1000;
  pause.poll();
  syncUiClasses({ menu: menu.open, paused: loop.paused });
  syncTouchPad(!!mode?.usesTouch?.() && touchControlsOn(menu.settings) && !loop.paused && !menu.open && !landscapeQuery.matches);
  const frozen = loop.paused || menu.open;
  mode?.render(menu.open ? 0 : loop.advance(dt));
  rig.update(mode?.cameraPoints?.() ?? [], frozen ? 0 : dt * loop.timeScale);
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
  mode?.onPointer?.('down', groundAt(e), e);
});
app.canvas.addEventListener('pointermove', (e) => mode?.onPointer?.('move', groundAt(e), e));
app.canvas.addEventListener('pointerup', (e) => mode?.onPointer?.('up', groundAt(e), e));

// ---------- Клавіатура: глобальні, потім режим ----------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyM') {
    toggleMenu();
    return;
  }
  if (menu.onKey(e)) return;
  switch (e.code) {
    case 'KeyT':
      loop.timeScale = loop.timeScale === 1 ? 0.2 : 1;
      mode?.onTimeScale?.(loop.timeScale);
      renderPanel();
      return;
    case 'KeyP':
    case 'Escape':
      setPaused(!loop.paused);
      return;
    case 'Period':
      if (loop.paused) loop.stepOnce();
      return;
  }
  if (mode?.onKey?.(e)) renderPanel();
});

// ---------- Панель ----------
function renderPanel(): void {
  if (!mode) return;
  panel.innerHTML = `
    <h1>${mode.title}</h1>
    <p class="sub"><kbd>M</kbd> меню · <kbd>T</kbd> сповільнення${loop.timeScale < 1 ? ' <span class="warn">увімк.</span>' : ''} · <kbd>P</kbd>/<kbd>Esc</kbd>/Start пауза${loop.paused ? ' <span class="warn">увімк.</span>' : ''}</p>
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

setMode(newDrill());
if (!menu.showFirstRun()) menu.show();
if (IS_TOUCH) {
  // Без цього iOS прокручує/масштабує сторінку від дотиків до корту.
  app.canvas.style.touchAction = 'none';
  setTimeout(fit, 0);
}

// Лише для розробки: доступ до поточного режиму з консолі браузера.
if (import.meta.env.DEV) (window as unknown as { __mode: () => Mode | undefined }).__mode = () => mode;
