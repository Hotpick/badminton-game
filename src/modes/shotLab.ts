import { Container, Graphics } from 'pixi.js';
import { SIM_DT, inSinglesCourt } from '../sim/constants';
import { SHOT_PRESETS, ShotPreset } from '../sim/shotPresets';
import { ShuttleState, createShuttle, launchShuttle, stepShuttle } from '../sim/shuttle';
import { FlightPrediction, LaunchSolution, predictFlight, solveShot } from '../sim/trajectory';
import { Vec3, lerp, v3 } from '../sim/vec3';
import { createNet } from '../render/court';
import { ShuttleView } from '../render/shuttleView';
import { COLORS, groundCircle, toScreen } from '../render/view';
import { lookAhead } from '../render/cameraRig';
import { Mode, TouchAction, fmt } from './mode';

type Outcome = 'in' | 'out' | 'net';

interface FlightStats {
  speed: number;
  elevationDeg: number;
  error: number;
  flightTime: number;
  apexZ: number;
  netClearance: number | null;
  speedAtNet: number | null;
  speedAtLanding: number | null;
  outcome: Outcome | null;
}


/** Швидкість у точці i за різницею сусідніх семплів (крок SIM_DT). */
function sampleSpeed(samples: Vec3[], i: number): number {
  const a = samples[Math.max(0, i - 1)];
  const b = samples[Math.min(samples.length - 1, i)];
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / SIM_DT;
}

function outcomeOf(p: { landing: Vec3 | null; hitNet: boolean }): Outcome | null {
  if (!p.landing) return null;
  if (p.hitNet) return 'net';
  // Удар з половини P1 має приземлитися на половині P2.
  return p.landing.y < 0 && inSinglesCourt(p.landing.x, p.landing.y) ? 'in' : 'out';
}

const kmh = (mps: number) => mps * 3.6;
const outcomeLabel = (o: Outcome | null) =>
  o === 'in' ? '<span class="ok">В полі</span>' : o === 'out' ? '<span class="bad">Аут</span>' : o === 'net' ? '<span class="warn">Сітка</span>' : '—';

/**
 * Пісочниця етапу 1: вибір еталонного удару, точка удару й ціль мишкою,
 * прогноз траєкторії, живий політ, статистика.
 */
export class ShotLab implements Mode {
  readonly title = 'Лабораторія ударів';
  readonly layer = new Container();
  readonly shuttle: ShuttleState = createShuttle();

  preset: ShotPreset = SHOT_PRESETS[0];
  from: Vec3 = v3();
  target = { x: 0, y: 0 };
  solution: LaunchSolution | null = null;
  prediction: FlightPrediction | null = null;
  stats: FlightStats | null = null;
  liveOutcome: Outcome | null = null;
  showPrediction = true;

  private trail: Vec3[] = [];
  private readonly overlay = new Graphics();
  private readonly world = new Container();
  private readonly net = createNet();
  private readonly shuttleView = new ShuttleView();
  private onChange: () => void = () => {};

  constructor() {
    this.world.sortableChildren = true;
    this.world.addChild(this.net, this.shuttleView.container);
    this.layer.addChild(this.shuttleView.shadow, this.world, this.overlay);
    this.selectPreset(SHOT_PRESETS[0]);
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  selectPreset(p: ShotPreset): void {
    this.preset = p;
    this.from = v3(0, p.fromDepth, p.contactZ);
    this.target = { x: p.targetX, y: -p.targetDepth };
    this.recompute();
  }

  setTarget(x: number, y: number): void {
    this.target = { x, y };
    this.recompute();
  }

  setFrom(x: number, y: number): void {
    this.from = v3(x, y, this.from.z);
    this.recompute();
  }

  nudgeContactHeight(dz: number): void {
    this.from = v3(this.from.x, this.from.y, Math.min(3.6, Math.max(0.1, this.from.z + dz)));
    this.recompute();
  }

  recompute(): void {
    this.solution = solveShot(this.from, this.target, this.preset.solve);
    this.prediction = this.solution ? predictFlight(this.from, this.solution.vel) : null;
    this.stats = this.computeStats();
    this.onChange();
  }

  private computeStats(): FlightStats | null {
    const sol = this.solution;
    const p = this.prediction;
    if (!sol || !p) return null;
    let speedAtNet: number | null = null;
    for (let i = 1; i < p.samples.length; i++) {
      if (Math.sign(p.samples[i - 1].y) !== Math.sign(p.samples[i].y)) {
        speedAtNet = sampleSpeed(p.samples, i);
        break;
      }
    }
    return {
      speed: sol.speed,
      elevationDeg: (sol.elevationRad * 180) / Math.PI,
      error: sol.error,
      flightTime: p.flightTime,
      apexZ: p.apexZ,
      netClearance: p.netClearance,
      speedAtNet,
      speedAtLanding: p.samples.length > 2 ? sampleSpeed(p.samples, p.samples.length - 2) : null,
      outcome: outcomeOf(p),
    };
  }

  launch(): void {
    if (!this.solution) return;
    launchShuttle(this.shuttle, this.from, this.solution.vel);
    this.trail = [];
    this.liveOutcome = null;
    this.onChange();
  }

  step(): void {
    const was = this.shuttle.phase;
    stepShuttle(this.shuttle);
    if (this.shuttle.phase === 'flight') this.trail.push({ ...this.shuttle.pos });
    if (was === 'flight' && this.shuttle.phase === 'landed') {
      this.liveOutcome = outcomeOf(this.shuttle);
      this.onChange();
    }
  }

  render(alpha: number): void {
    const s = this.shuttle;
    const pos = s.phase === 'flight' ? lerp(s.prevPos, s.pos, alpha) : s.pos;

    this.shuttleView.update(pos, s.vel, s.phase !== 'idle');

    this.drawOverlay();
  }

  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();

    // Прогноз: тінь-траса на підлозі + повітряна траса пунктиром.
    if (this.showPrediction && this.prediction) {
      const sm = this.prediction.samples;
      for (let i = 0; i < sm.length; i += 3) {
        const p = sm[i];
        const gs = toScreen(p.x, p.y, 0);
        g.rect(Math.round(gs.x), Math.round(gs.y), 1, 1).fill({ color: COLORS.shadow, alpha: 0.5 });
      }
      for (let i = 0; i < sm.length; i += 4) {
        const p = sm[i];
        const as = toScreen(p.x, p.y, p.z);
        g.rect(Math.round(as.x), Math.round(as.y), 1, 1).fill({ color: COLORS.predict, alpha: 0.75 });
      }
    }

    // Слід живого польоту.
    for (let i = 0; i < this.trail.length; i += 2) {
      const p = this.trail[i];
      const as = toScreen(p.x, p.y, p.z);
      g.rect(Math.round(as.x), Math.round(as.y), 1, 1).fill({ color: 0xffffff, alpha: 0.25 + (0.5 * i) / this.trail.length });
    }

    // Точка удару (гравець P1): коло на підлозі + «стійка» до висоти контакту.
    const f0 = toScreen(this.from.x, this.from.y, 0);
    const fz = toScreen(this.from.x, this.from.y, this.from.z);
    groundCircle(g, this.from.x, this.from.y, 0.3, 14).stroke({ color: COLORS.launcher, width: 1, pixelLine: true });
    g.rect(Math.round(f0.x), Math.round(fz.y), 1, Math.round(f0.y - fz.y)).fill({ color: COLORS.launcher, alpha: 0.6 });
    g.rect(Math.round(fz.x) - 1, Math.round(fz.y) - 1, 3, 3).fill(COLORS.launcher);

    // Ціль.
    const t = toScreen(this.target.x, this.target.y, 0);
    const tx = Math.round(t.x);
    const ty = Math.round(t.y);
    for (let i = -2; i <= 2; i++) {
      g.rect(tx + i, ty + i, 1, 1).fill(COLORS.target);
      g.rect(tx + i, ty - i, 1, 1).fill(COLORS.target);
    }

    // Місце приземлення живого польоту.
    const land = this.shuttle.landing;
    if (land && this.liveOutcome) {
      const color = this.liveOutcome === 'in' ? COLORS.in : this.liveOutcome === 'net' ? COLORS.netHit : COLORS.out;
      groundCircle(g, land.x, land.y, 0.18, 12).stroke({ color, width: 1, pixelLine: true });
    }
  }

  private dragging: 'target' | 'from' | null = null;

  onPointer(kind: 'down' | 'move' | 'up', g: { x: number; y: number }, e: PointerEvent): void {
    if (kind === 'down') this.dragging = e.button === 2 || e.shiftKey ? 'from' : 'target';
    if (kind === 'up') {
      this.dragging = null;
      return;
    }
    if (this.dragging === 'target') this.setTarget(g.x, g.y);
    else if (this.dragging === 'from') this.setFrom(g.x, g.y);
  }

  touchActions(): TouchAction[] {
    return [
      { label: `Повторити: ${this.preset.name}`, run: () => this.launch(), resume: true },
      { label: `Прогноз траєкторії: ${this.showPrediction ? 'увімк.' : 'вимк.'}`, run: () => void this.onKey({ code: 'KeyH' } as KeyboardEvent) },
    ];
  }

  onKey(e: KeyboardEvent): boolean {
    const preset = SHOT_PRESETS.find((p) => p.key === e.key);
    if (preset) {
      this.selectPreset(preset);
      this.launch();
      return true;
    }
    switch (e.code) {
      case 'Space':
      case 'Enter':
        this.launch();
        return true;
      case 'BracketLeft':
        this.nudgeContactHeight(-0.1);
        return true;
      case 'BracketRight':
        this.nudgeContactHeight(0.1);
        return true;
      case 'KeyH':
        this.showPrediction = !this.showPrediction;
        this.onChange();
        return true;
    }
    return false;
  }

  panelHtml(): string {
    const s = this.stats;
    const unreachable = s && s.error > 0.1;
    return `
      <h2>Удари</h2>
      <div class="shots">
        ${SHOT_PRESETS.map(
          (p) => `<button data-id="${p.id}" class="${p.id === this.preset.id ? 'active' : ''}"><kbd>${p.key}</kbd>${p.name}</button>`,
        ).join('')}
      </div>
      <h2>Прогноз</h2>
      <dl class="stats">
        <dt>Початкова швидкість</dt><dd>${s ? `${fmt(kmh(s.speed), 0)} км/год` : '—'}</dd>
        <dt>Кут вильоту</dt><dd>${fmt(s?.elevationDeg, 1, '°')}</dd>
        <dt>Висота контакту</dt><dd>${fmt(this.from.z, 2, ' м')}</dd>
        <dt>Апекс</dt><dd>${fmt(s?.apexZ, 2, ' м')}</dd>
        <dt>Час польоту</dt><dd>${fmt(s?.flightTime, 2, ' с')}</dd>
        <dt>Запас над сіткою</dt><dd>${fmt(s?.netClearance, 2, ' м')}</dd>
        <dt>Швидкість над сіткою</dt><dd>${s?.speedAtNet ? `${fmt(kmh(s.speedAtNet), 0)} км/год` : '—'}</dd>
        <dt>Швидкість при падінні</dt><dd>${s?.speedAtLanding ? `${fmt(kmh(s.speedAtLanding), 0)} км/год` : '—'}</dd>
        <dt>Результат</dt><dd>${outcomeLabel(s?.outcome ?? null)}</dd>
        ${unreachable ? `<dt class="warn">Ціль недосяжна</dt><dd class="warn">±${fmt(s!.error, 2, ' м')}</dd>` : ''}
        <dt>Останній політ</dt><dd>${outcomeLabel(this.liveOutcome)}</dd>
      </dl>
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>1</kbd>…<kbd>-</kbd> вибрати удар і запустити</li>
        <li><kbd>Space</kbd> повторити удар</li>
        <li>ЛКМ / тягнути — ціль</li>
        <li>Shift+ЛКМ або ПКМ — точка удару</li>
        <li><kbd>[</kbd> <kbd>]</kbd> висота контакту</li>
        <li><kbd>H</kbd> прогноз траєкторії ${this.showPrediction ? '' : '<span class="warn">(вимк.)</span>'}</li>
      </ul>`;
  }

  bindPanel(panel: HTMLElement): void {
    panel.querySelectorAll<HTMLButtonElement>('.shots button').forEach((b) =>
      b.addEventListener('click', () => {
        this.selectPreset(SHOT_PRESETS.find((p) => p.id === b.dataset.id)!);
        this.launch();
      }),
    );
  }

  cameraPoints() {
    const s = this.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }
}
