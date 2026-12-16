import { Container, Graphics } from 'pixi.js';
import { GamepadController, MergedController } from '../input/gamepad';
import { KeyboardController } from '../input/keyboard';
import { Controller } from '../input/types';
import { createNet } from '../render/court';
import { P1_PALETTE, P2_PALETTE, PlayerView } from '../render/playerView';
import { ShuttleView } from '../render/shuttleView';
import { COLORS, groundCircle, toScreen } from '../render/view';
import { COURT, SIM_DT } from '../sim/constants';
import { Assist, PLAYER, PlayerState, SplitGrade, createPlayer, gradeSplit, inReach, requestSplit, stepPlayer } from '../sim/player';
import { SHOT_PRESETS } from '../sim/shotPresets';
import { ShuttleState, createShuttle, launchShuttle, stepShuttle } from '../sim/shuttle';
import { solveShot } from '../sim/trajectory';
import { lerp, v3 } from '../sim/vec3';
import { lookAhead } from '../render/cameraRig';
import { Mode, fmt } from './mode';

/** Які удари подає «робот» з половини суперника. */
type DrillKind = 'mixed' | 'rear' | 'front' | 'defence';

const DRILLS: Record<DrillKind, { name: string; shots: string[] }> = {
  mixed: { name: 'Змішаний (6 кутів)', shots: ['clear-def', 'clear-att', 'drop-slow', 'drop-fast', 'net', 'lift', 'drive', 'smash'] },
  rear: { name: 'Задня зона', shots: ['clear-def', 'clear-att', 'lift'] },
  front: { name: 'Передня зона', shots: ['drop-slow', 'drop-fast', 'net'] },
  defence: { name: 'Захист від smash', shots: ['smash', 'smash-jump', 'drive'] },
};
const DRILL_ORDER: DrillKind[] = ['mixed', 'rear', 'front', 'defence'];

type Phase = 'rest' | 'windup' | 'flight' | 'result';

type FeedResult = { reached: boolean; split: SplitGrade; shot: string; balance: number | null };

/** Як довго робот «замахується» перед подачею — підказка для таймінгу split-step. */
const WINDUP = 0.55;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** Ціль на половині P1 для удару з певної зони (з запасом від ліній). */
function targetFor(shotId: string): { x: number; y: number } {
  const p = SHOT_PRESETS.find((s) => s.id === shotId)!;
  const w = COURT.singlesHalfWidth - 0.35;
  const side = Math.random() < 0.5 ? -1 : 1;
  const x = side * rand(w * 0.45, w);
  const depth = Math.min(COURT.halfLength - 0.2, Math.max(0.5, p.targetDepth + rand(-0.4, 0.3)));
  return { x, y: depth };
}

/**
 * Тренування футворку: робот подає з половини P2, гравець P1 має дотягнутися ракеткою
 * (волан входить у зону досяжності). Оцінюється split-step і чи встиг.
 */
export class FootworkDrill implements Mode {
  readonly title = 'Тренування футворку';
  readonly layer = new Container();

  private readonly controller: Controller;
  readonly player: PlayerState = createPlayer(1);
  private readonly feeder: PlayerState = createPlayer(-1);
  private readonly shuttle: ShuttleState = createShuttle();

  /** Підлога: тіні, зони, позначки. */
  private readonly ground = new Container();
  /** Об'єкти, відсортовані за глибиною (zIndex = y): гравці, сітка, волан. */
  private readonly world = new Container();
  private readonly overlay = new Graphics();
  private readonly hud = new Graphics();
  private readonly playerView = new PlayerView(P1_PALETTE);
  private readonly feederView = new PlayerView(P2_PALETTE);
  private readonly shuttleView = new ShuttleView();

  drill: DrillKind = 'mixed';
  assist: Assist = { autoReturn: false };
  autoSplit = false;
  /** Пауза між подачами, с. */
  rest = 1.0;

  private phase: Phase = 'rest';
  private phaseTime = 0;
  private time = 0;
  private hitTime = 0;
  private currentShot = '';
  private reachedAt: { t: number; balance: number } | null = null;
  private autoSplitDone = false;
  private landingMark: { x: number; y: number; ok: boolean } | null = null;

  last: FeedResult | null = null;
  readonly totals = { feeds: 0, reached: 0, streak: 0, best: 0, split: { perfect: 0, good: 0, early: 0, late: 0, none: 0 } as Record<SplitGrade, number> };

  private onChange: () => void = () => {};

  constructor() {
    const parts: Controller[] = [new KeyboardController()];
    parts.push(new GamepadController(0));
    this.controller = new MergedController(parts);

    this.world.sortableChildren = true;
    this.layer.addChild(this.ground, this.world, this.hud);
    this.ground.addChild(this.overlay, this.feederView.ground, this.playerView.ground, this.shuttleView.shadow);
    this.world.addChild(createNet(), this.feederView.container, this.playerView.container, this.shuttleView.container);
    this.feederView.showReach = false;
    this.feeder.pos = { x: 0, y: -4.5 };
    this.feeder.prevPos = { ...this.feeder.pos };
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTime = 0;
  }

  step(): void {
    this.time += SIM_DT;
    this.phaseTime += SIM_DT;

    const input = this.controller.poll();
    stepPlayer(this.player, input, this.assist);

    switch (this.phase) {
      case 'rest':
        if (this.phaseTime >= this.rest) this.prepareFeed();
        break;
      case 'windup':
        if (this.autoSplit && !this.autoSplitDone && this.phaseTime >= WINDUP - 0.2) {
          this.autoSplitDone = requestSplit(this.player);
        }
        if (this.phaseTime >= WINDUP) this.feed();
        break;
      case 'flight':
        stepShuttle(this.shuttle);
        if (!this.reachedAt && this.shuttle.phase === 'flight' && inReach(this.player, this.shuttle.pos)) {
          this.reachedAt = { t: this.time, balance: this.player.balance };
          // На етапі 2 удару ще немає — волан «зловлено», політ закінчується.
          this.shuttle.phase = 'idle';
          this.finishFeed(true);
        } else if (this.shuttle.phase === 'landed') {
          this.finishFeed(false);
        }
        break;
      case 'result':
        if (this.phaseTime >= 0.4) this.setPhase('rest');
        break;
    }
  }

  /** Робот стає у позицію і замахується. */
  private prepareFeed(): void {
    const shots = DRILLS[this.drill].shots;
    this.currentShot = shots[Math.floor(Math.random() * shots.length)];
    const p = SHOT_PRESETS.find((s) => s.id === this.currentShot)!;
    this.feeder.pos = { x: rand(-1.2, 1.2), y: -p.fromDepth };
    this.feeder.prevPos = { ...this.feeder.pos };
    this.autoSplitDone = false;
    this.landingMark = null;
    this.setPhase('windup');
  }

  private feed(): void {
    const p = SHOT_PRESETS.find((s) => s.id === this.currentShot)!;
    const from = v3(this.feeder.pos.x, this.feeder.pos.y, p.contactZ);
    let sol = null;
    for (let i = 0; i < 6 && (!sol || sol.error > 0.3); i++) sol = solveShot(from, targetFor(this.currentShot), p.solve);
    if (!sol) {
      this.setPhase('rest');
      return;
    }
    launchShuttle(this.shuttle, from, sol.vel);
    this.hitTime = this.time;
    this.reachedAt = null;
    this.setPhase('flight');
  }

  private finishFeed(reached: boolean): void {
    const split = gradeSplit(this.player.lastSplitLand, this.hitTime);
    const shot = SHOT_PRESETS.find((s) => s.id === this.currentShot)!.name;
    this.last = { reached, split, shot, balance: this.reachedAt?.balance ?? null };
    const t = this.totals;
    t.feeds++;
    t.split[split]++;
    if (reached) {
      t.reached++;
      t.streak++;
      t.best = Math.max(t.best, t.streak);
    } else t.streak = 0;
    const lp = reached ? this.shuttle.pos : this.shuttle.landing ?? this.shuttle.pos;
    this.landingMark = { x: lp.x, y: lp.y, ok: reached };
    this.setPhase('result');
    this.onChange();
  }

  render(alpha: number): void {
    this.playerView.update(this.player, alpha);
    this.feederView.update(this.feeder, alpha);

    const s = this.shuttle;
    const pos = s.phase === 'flight' ? lerp(s.prevPos, s.pos, alpha) : s.pos;
    this.shuttleView.update(pos, s.vel, s.phase === 'flight' || s.phase === 'landed');

    this.drawOverlay();
  }

  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    this.hud.clear();
    // Базова позиція.
    const base = toScreen(0, PLAYER.baseDepth);
    g.rect(Math.round(base.x) - 1, Math.round(base.y), 3, 1).fill({ color: 0xffffff, alpha: 0.35 });
    g.rect(Math.round(base.x), Math.round(base.y) - 1, 1, 3).fill({ color: 0xffffff, alpha: 0.35 });

    // Замах робота: смужка, що заповнюється до моменту удару.
    if (this.phase === 'windup') {
      const f = toScreen(this.feeder.pos.x, this.feeder.pos.y, 2.2);
      const w = Math.round((this.phaseTime / WINDUP) * 12);
      this.hud.rect(Math.round(f.x) - 6, Math.round(f.y), 12, 2).fill({ color: 0x000000, alpha: 0.5 });
      this.hud.rect(Math.round(f.x) - 6, Math.round(f.y), w, 2).fill(COLORS.predict);
    }

    if (this.landingMark) {
      groundCircle(g, this.landingMark.x, this.landingMark.y, 0.18, 12).stroke({ color: this.landingMark.ok ? COLORS.in : COLORS.out, width: 1, pixelLine: true });
    }
  }

  onKey(e: KeyboardEvent): boolean {
    switch (e.code) {
      case 'KeyF': {
        const i = DRILL_ORDER.indexOf(this.drill);
        this.drill = DRILL_ORDER[(i + 1) % DRILL_ORDER.length];
        this.onChange();
        return true;
      }
      case 'KeyR':
        this.assist.autoReturn = !this.assist.autoReturn;
        this.onChange();
        return true;
      case 'KeyY':
        this.autoSplit = !this.autoSplit;
        this.onChange();
        return true;
      case 'Equal':
      case 'NumpadAdd':
        this.rest = Math.max(0.3, this.rest - 0.2);
        this.onChange();
        return true;
      case 'Minus':
      case 'NumpadSubtract':
        this.rest = Math.min(3, this.rest + 0.2);
        this.onChange();
        return true;
      case 'KeyV':
        this.playerView.showReach = !this.playerView.showReach;
        return true;
    }
    return false;
  }

  panelHtml(): string {
    const t = this.totals;
    const l = this.last;
    const splitLabel: Record<SplitGrade, string> = {
      perfect: '<span class="ok">Perfect</span>',
      good: '<span class="ok">Good</span>',
      early: '<span class="warn">Early</span>',
      late: '<span class="warn">Late</span>',
      none: '<span class="bad">Немає</span>',
    };
    const pct = t.feeds ? Math.round((t.reached / t.feeds) * 100) : 0;
    const on = (b: boolean) => (b ? '<span class="ok">увімк.</span>' : '<span class="sub">вимк.</span>');
    return `
      <h2>Вправа</h2>
      <dl class="stats">
        <dt>Тип <kbd>F</kbd></dt><dd>${DRILLS[this.drill].name}</dd>
        <dt>Пауза між подачами <kbd>−</kbd><kbd>+</kbd></dt><dd>${fmt(this.rest, 1, ' с')}</dd>
        <dt>Авто-повернення <kbd>R</kbd></dt><dd>${on(this.assist.autoReturn)}</dd>
        <dt>Авто split-step <kbd>Y</kbd></dt><dd>${on(this.autoSplit)}</dd>
      </dl>
      <h2>Остання подача</h2>
      <dl class="stats">
        <dt>Удар робота</dt><dd>${l?.shot ?? '—'}</dd>
        <dt>Результат</dt><dd>${l ? (l.reached ? '<span class="ok">Дотягнувся</span>' : '<span class="bad">Не встиг</span>') : '—'}</dd>
        <dt>Split-step</dt><dd>${l ? splitLabel[l.split] : '—'}</dd>
        <dt>Баланс у момент контакту</dt><dd>${l?.balance != null ? `${Math.round(l.balance * 100)}%` : '—'}</dd>
      </dl>
      <h2>Сесія</h2>
      <dl class="stats">
        <dt>Дотягнувся</dt><dd>${t.reached} / ${t.feeds} (${pct}%)</dd>
        <dt>Серія / рекорд</dt><dd>${t.streak} / ${t.best}</dd>
        <dt>Split Perfect / Good</dt><dd>${t.split.perfect} / ${t.split.good}</dd>
        <dt>Split Early / Late / Немає</dt><dd>${t.split.early} / ${t.split.late} / ${t.split.none}</dd>
      </dl>
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> рух (або лівий стік)</li>
        <li><kbd>Space</kbd> split-step (RT) — приземлись у момент удару робота</li>
        <li><kbd>Shift</kbd> (LT): з рухом уперед/убік — випад, інакше — стрибок</li>
        <li><kbd>V</kbd> показати/сховати зону досяжності</li>
      </ul>
      <p class="sub">Жовта смужка над роботом — замах. Жовта риска під гравцем — «завантажений» перший крок після split-step.</p>`;
  }

  cameraPoints() {
    const s = this.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }
}
