import { Container, Graphics } from 'pixi.js';
import { SIM_DT, inSinglesCourt } from '../sim/constants';
import { SHOT_GROUPS, SHOT_PRESETS, ShotPreset } from '../sim/shotPresets';
import { ShuttleState, createShuttle, launchShuttle, stepShuttle } from '../sim/shuttle';
import { FlightPrediction, LaunchSolution, predictFlight, solveShot } from '../sim/trajectory';
import { Vec3, lerp, v3 } from '../sim/vec3';
import { createNet, drawNet } from '../render/court';
import { ShuttleView } from '../render/shuttleView';
import { COLORS, groundCircle, toScreen } from '../render/view';
import { lookAhead } from '../render/cameraRig';
import { Mode, TouchAction, fmt } from './mode';
import { type LabHand, type LabRally, type LabScenario, buildLabRally, labHandFor } from './labRally';
import { ARM_AND_RACKET, LabPlayback, shoulderToContact } from './labPlayback';
import { SHOT_NAMES } from '../sim/shots';
import { toast } from '../ui/toast';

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

const SPEEDS = [1, 0.5, 0.25, 0.1];
const HAND_LABEL: Record<LabHand, string> = { auto: 'авто', fh: 'forehand', rth: 'через голову', bh: 'backhand' };
const VERDICT: Record<string, string> = {
  returned: '<span class="ok">AI відбив</span>',
  body: '<span class="warn">Влучання в тіло</span>',
  'body-then-contact': '<span class="bad">БАГ: тіло, а потім відбив</span>',
  missed: '<span class="warn">AI не дістав</span>',
};

/**
 * Пісочниця етапу 1: вибір еталонного удару, точка удару й ціль мишкою,
 * прогноз траєкторії, живий політ, статистика.
 * З гравцем: робот подає, гравець біжить і б'є — сценарний розіграш для перевірки анімації (labRally.ts).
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

  /** Режим з гравцем: розіграш «подача робота → біг → удар». */
  playerOn = true;
  scenario: LabScenario = 'shot';
  hand: LabHand = 'auto';
  /** Ручні фіксації (null — випадково). */
  fixedContact: { x: number; y: number } | null = null;
  fixedTarget: { x: number; y: number } | null = null;
  seed = 1;
  private nextSeed = Math.floor(Math.random() * 1e6);
  private playback: LabPlayback | null = null;
  private shoulderGap: number | null = null;
  private labSpeed = 1;
  private labAutoStop = true;

  private trail: Vec3[] = [];
  private readonly overlay = new Graphics();
  private readonly groundLayer = new Container();
  private readonly world = new Container();
  private readonly net = createNet();
  private readonly shuttleView = new ShuttleView();
  private onChange: () => void = () => {};

  constructor() {
    this.world.sortableChildren = true;
    this.world.addChild(this.net, this.shuttleView.container);
    this.layer.addChild(this.groundLayer, this.shuttleView.shadow, this.world, this.overlay);
    this.selectPreset(SHOT_PRESETS[0]);
    if (this.playerOn) this.play();
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  selectPreset(p: ShotPreset): void {
    this.preset = p;
    this.from = v3(p.fromX ?? 0, p.fromDepth, p.contactZ);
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

  /** Новий розіграш з гравцем: `same` — той самий seed (повтор для сповільненого перегляду). */
  play(same = false): void {
    if (!same) this.seed = this.nextSeed++;
    let rally: LabRally;
    try {
      rally = buildLabRally({
        seed: this.seed, preset: this.preset, hand: this.hand, contact: this.fixedContact, target: this.fixedTarget, scenario: this.scenario,
      });
    } catch (e) {
      toast([{ text: 'Не вдалося побудувати розіграш', cls: 'bad' }, { text: (e as Error).message }], 2000);
      return;
    }
    this.playback?.detach();
    const pb = new LabPlayback(rally, this.shuttleView);
    pb.speed = this.labSpeed;
    pb.autoStop = this.labAutoStop;
    pb.attach(this.groundLayer, this.world);
    pb.setOnEvent(() => this.onChange());
    this.playback = pb;
    this.shoulderGap = shoulderToContact(rally);
    this.trail = [];
    this.liveOutcome = null;
    this.onChange();
  }

  private stopPlayback(): void {
    this.playback?.detach();
    this.playback = null;
  }

  setPlayerOn(on: boolean): void {
    this.playerOn = on;
    if (on) this.play();
    else this.stopPlayback();
    this.onChange();
  }

  launch(): void {
    if (this.playerOn) {
      this.play();
      return;
    }
    if (!this.solution) return;
    launchShuttle(this.shuttle, this.from, this.solution.vel);
    this.trail = [];
    this.liveOutcome = null;
    this.onChange();
  }

  step(): void {
    if (this.playback) {
      this.playback.step();
      return;
    }
    const was = this.shuttle.phase;
    stepShuttle(this.shuttle);
    if (this.shuttle.phase === 'flight') this.trail.push({ ...this.shuttle.pos });
    if (was === 'flight' && this.shuttle.phase === 'landed') {
      this.liveOutcome = outcomeOf(this.shuttle);
      this.onChange();
    }
  }

  render(alpha: number): void {
    if (this.playback) {
      this.playback.render(alpha);
      this.drawFixations();
      return;
    }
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

  /** Зафіксовані мишкою точка удару й ціль (у режимі з гравцем). */
  private drawFixations(): void {
    const g = this.overlay;
    g.clear();
    if (this.fixedContact) {
      groundCircle(g, this.fixedContact.x, this.fixedContact.y, 0.3, 14).stroke({ color: COLORS.launcher, width: 1, pixelLine: true });
    }
    if (this.fixedTarget) {
      groundCircle(g, this.fixedTarget.x, this.fixedTarget.y, 0.22, 12).stroke({ color: COLORS.target, width: 1, pixelLine: true });
    }
  }

  private dragging: 'target' | 'from' | null = null;

  onPointer(kind: 'down' | 'move' | 'up', g: { x: number; y: number }, e: PointerEvent): void {
    if (kind === 'down') this.dragging = e.button === 2 || e.shiftKey ? 'from' : 'target';
    if (kind === 'up') {
      this.dragging = null;
      return;
    }
    if (this.playerOn) {
      // Точка удару — на своїй половині, ціль — на половині суперника.
      if (this.dragging === 'target' && g.y < 0) this.fixedTarget = { x: g.x, y: g.y };
      else if (this.dragging === 'from' && g.y > 0) this.fixedContact = { x: g.x, y: g.y };
      if (kind === 'down') this.onChange();
      return;
    }
    if (this.dragging === 'target') this.setTarget(g.x, g.y);
    else if (this.dragging === 'from') this.setFrom(g.x, g.y);
  }

  touchActions(): TouchAction[] {
    if (this.playerOn)
      return [
        { label: `Новий розіграш: ${this.preset.name}`, run: () => this.play(), resume: true },
        { label: 'Той самий ще раз', run: () => this.play(true), resume: true },
        { label: `Сповільнення: ${this.labSpeed}×`, run: () => this.cycleSpeed() },
        { label: `Сценарій: ${this.scenario === 'body' ? 'удар у тіло AI' : 'удар'}`, run: () => this.toggleScenario() },
      ];
    return [
      { label: `Повторити: ${this.preset.name}`, run: () => this.launch(), resume: true },
      { label: `Прогноз траєкторії: ${this.showPrediction ? 'увімк.' : 'вимк.'}`, run: () => void this.onKey({ code: 'KeyH' } as KeyboardEvent) },
    ];
  }

  private cycleSpeed(): void {
    this.labSpeed = SPEEDS[(SPEEDS.indexOf(this.labSpeed) + 1) % SPEEDS.length];
    if (this.playback) this.playback.speed = this.labSpeed;
    this.onChange();
  }

  private toggleScenario(): void {
    this.scenario = this.scenario === 'body' ? 'shot' : 'body';
    if (this.playerOn) this.play();
    this.onChange();
  }

  private togglePause(): void {
    const pb = this.playback;
    if (!pb) return;
    if (pb.done) this.play(true);
    else pb.paused = !pb.paused;
    this.onChange();
  }

  private stepFrame(): void {
    const pb = this.playback;
    if (!pb) return;
    pb.paused = true;
    pb.stepFrame();
    this.onChange();
  }

  private playerKey(e: KeyboardEvent): boolean {
    switch (e.code) {
      case 'KeyG':
        this.setPlayerOn(!this.playerOn);
        return true;
    }
    if (!this.playerOn) return false;
    switch (e.code) {
      case 'KeyR':
        this.play(true);
        return true;
      case 'KeyX':
        this.togglePause();
        return true;
      case 'KeyC':
        this.stepFrame();
        return true;
      case 'KeyZ':
        this.cycleSpeed();
        return true;
      case 'KeyA':
        this.labAutoStop = !this.labAutoStop;
        if (this.playback) this.playback.autoStop = this.labAutoStop;
        this.onChange();
        return true;
      case 'KeyF':
        this.hand = this.hand === 'auto' ? 'fh' : this.hand === 'fh' ? 'rth' : this.hand === 'rth' ? 'bh' : 'auto';
        this.onChange();
        return true;
      case 'KeyB':
        this.toggleScenario();
        return true;
      case 'KeyU':
        this.fixedContact = null;
        this.fixedTarget = null;
        this.onChange();
        return true;
    }
    return false;
  }

  onKey(e: KeyboardEvent): boolean {
    if (this.playerKey(e)) return true;
    const preset = SHOT_PRESETS.find((p) => p.key === e.key.toLowerCase());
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

  private playerPanelHtml(): string {
    const pb = this.playback;
    const r = pb?.rally;
    const st = pb?.status();
    const on = (b: boolean) => (b ? 'увімк.' : 'вимк.');
    const btn = (act: string, label: string, active = false) => `<button data-act="${act}" class="${active ? 'active' : ''}">${label}</button>`;
    const gap = this.shoulderGap;
    const kmh = (v: number) => `${Math.round(v * 3.6)} км/год`;
    const feedSpeed = r?.robot ? r.frames[r.events.find((e) => e.kind === 'feed')!.step + 1]?.shuttleVel : null;
    return `
      <h2>Гравець</h2>
      <div class="shots lab">
        ${btn('new', '▶ Новий <kbd>Space</kbd>')}
        ${btn('same', '↻ Той самий <kbd>R</kbd>')}
        ${btn('pause', `${pb?.paused || pb?.done ? '▶' : '⏸'} <kbd>X</kbd>`)}
        ${btn('frame', '⏭ кадр <kbd>C</kbd>')}
        ${btn('speed', `${this.labSpeed}× <kbd>Z</kbd>`, this.labSpeed < 1)}
        ${btn('stop', `автостоп у контакті: ${on(this.labAutoStop)} <kbd>A</kbd>`, this.labAutoStop)}
        ${btn('hand', `бік: ${HAND_LABEL[labHandFor({ preset: this.preset, hand: this.hand })]}${labHandFor({ preset: this.preset, hand: this.hand }) !== this.hand ? ' (удар)' : ''} <kbd>F</kbd>`, this.hand !== 'auto')}
        ${btn('scenario', `сценарій: ${this.scenario === 'body' ? 'удар у тіло AI' : 'удар'} <kbd>B</kbd>`, this.scenario === 'body')}
        ${btn('unlock', `🎲 скинути фіксації <kbd>U</kbd>`, !!(this.fixedContact || this.fixedTarget))}
        ${btn('player', `гравець: ${on(this.playerOn)} <kbd>G</kbd>`, this.playerOn)}
      </div>
      <dl class="stats">
        <dt>Seed</dt><dd>${r ? r.opts.seed : '—'}</dd>
        <dt>Удар</dt><dd>${r ? `${SHOT_NAMES[r.shot]} · ${r.forehand ? 'forehand' : r.contact.z >= 2 && !r.trueBackhand ? 'через голову' : 'backhand'}` : '—'}</dd>
        <dt>Подача робота</dt><dd>${feedSpeed ? kmh(Math.hypot(feedSpeed.x, feedSpeed.y, feedSpeed.z)) : '—'}${r?.feedSlowed ? ' <span class="warn">(сповільнена)</span>' : ''}</dd>
        <dt>Висота контакту</dt><dd>${fmt(r?.contact.z, 2, ' м')}</dd>
        <dt>Плече→волан</dt><dd class="${gap !== null && gap > ARM_AND_RACKET + 0.02 ? 'bad' : ''}">${fmt(gap, 2, ' м')} / ${ARM_AND_RACKET.toFixed(2)}</dd>
        <dt>Позиція тіла</dt><dd>${r ? `${Math.round((1 - r.positionError) * 100)}%${r.inReach ? '' : ' <span class="bad">поза досяжністю</span>'}` : '—'}</dd>
        <dt>Час</dt><dd>${st ? `${st.time.toFixed(3)} с · до контакту ${st.toContact.toFixed(3)} с` : '—'}</dd>
        <dt>Замах</dt><dd>${st?.swing ?? '—'}</dd>
        <dt>Ноги</dt><dd>${st?.mode ?? '—'}</dd>
        <dt>Виліт</dt><dd>${r ? kmh(r.outSpeed) : '—'}</dd>
        <dt>Результат</dt><dd>${r?.opts.scenario === 'body' ? (r.bodyVerdict && pb!.frame >= Math.max(...r.events.map((e) => e.step)) ? VERDICT[r.bodyVerdict] : '…') : outcomeLabel(r?.outcome ?? null)}</dd>
      </dl>`;
  }

  panelHtml(): string {
    if (this.playerOn) return this.playerPanelHtml() + this.shotsHtml() + this.playerKeysHtml();
    const s = this.stats;
    const unreachable = s && s.error > 0.1;
    return `
      ${this.shotsHtml()}
      <p><button data-act="player">гравець: вимк. <kbd>G</kbd></button></p>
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
        <li><kbd>1</kbd>…<kbd>=</kbd>, літери біля ударів — вибрати удар і запустити</li>
        <li><kbd>Space</kbd> повторити удар</li>
        <li>ЛКМ / тягнути — ціль</li>
        <li>Shift+ЛКМ або ПКМ — точка удару</li>
        <li><kbd>[</kbd> <kbd>]</kbd> висота контакту</li>
        <li><kbd>H</kbd> прогноз траєкторії ${this.showPrediction ? '' : '<span class="warn">(вимк.)</span>'}</li>
      </ul>`;
  }

  private shotsHtml(): string {
    return `
      <h2>Удари</h2>
      ${SHOT_GROUPS.map(
        (g) => `<h3 class="shot-group">${g}</h3>
      <div class="shots">
        ${SHOT_PRESETS.filter((p) => p.group === g)
          .map((p) => `<button data-id="${p.id}" class="${p.id === this.preset.id ? 'active' : ''}"><kbd>${p.key.toUpperCase()}</kbd>${p.name}</button>`)
          .join('')}
      </div>`,
      ).join('')}`;
  }

  private playerKeysHtml(): string {
    return `
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>1</kbd>…<kbd>=</kbd>, літери біля ударів — вибрати удар і розіграти</li>
        <li>ЛКМ на половині суперника — зафіксувати ціль</li>
        <li>Shift+ЛКМ або ПКМ на своїй половині — зафіксувати точку удару</li>
        <li><kbd>X</kbd> пауза · <kbd>C</kbd> кадр уперед · <kbd>Z</kbd> швидкість</li>
      </ul>`;
  }

  bindPanel(panel: HTMLElement): void {
    const acts: Record<string, () => void> = {
      new: () => this.play(),
      same: () => this.play(true),
      pause: () => this.togglePause(),
      frame: () => this.stepFrame(),
      speed: () => this.cycleSpeed(),
      stop: () => void this.playerKey({ code: 'KeyA' } as KeyboardEvent),
      hand: () => void this.playerKey({ code: 'KeyF' } as KeyboardEvent),
      scenario: () => this.toggleScenario(),
      unlock: () => void this.playerKey({ code: 'KeyU' } as KeyboardEvent),
      player: () => this.setPlayerOn(!this.playerOn),
    };
    panel.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((b) =>
      b.addEventListener('click', () => acts[b.dataset.act!]?.()),
    );
    panel.querySelectorAll<HTMLButtonElement>('.shots button[data-id]').forEach((b) =>
      b.addEventListener('click', () => {
        this.selectPreset(SHOT_PRESETS.find((p) => p.id === b.dataset.id)!);
        this.launch();
      }),
    );
  }

  onViewportChange(): void {
    this.net.clear();
    drawNet(this.net);
  }

  cameraPoints() {
    if (this.playback) return this.playback.cameraPoints();
    const s = this.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }
}
