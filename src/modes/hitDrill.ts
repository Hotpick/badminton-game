import { demoInput, timingFeed } from './timingLesson';
import { Container, Graphics } from 'pixi.js';
import { playShuttleHit } from '../audio/shuttleHit';
import { GamepadController, MergedController } from '../input/gamepad';
import { KeyboardController } from '../input/keyboard';
import { TouchController } from '../input/touch';
import { Controller, type PlayerInput } from '../input/types';
import { FEED_MOTION, type Feed } from './drillFeeds';
import { lookAhead } from '../render/cameraRig';
import { createNet, drawNet } from '../render/court';
import { CHARACTER_APPEARANCES } from '../render/characterAppearance';
import { PlayerView } from '../render/playerView';
import { ShuttleView } from '../render/shuttleView';
import { previewInterception } from '../render/interception';
import { COLORS, drawSmashLane, groundCircle, toScreen } from '../render/view';
import { COURT, SIM_DT } from '../sim/constants';
import { serveSpot } from '../sim/rules';
import { PLAYER, SplitGrade, gradeSplit, requestSplit } from '../sim/player';
import { SHOT_NAMES, TimingGrade, lateTag, lowTag, shotCaption, strokeFor } from '../sim/shots';
import { newSwing } from '../sim/swing';
import { SHOT_PRESETS } from '../sim/shotPresets';
import { solveShot } from '../sim/trajectory';
import { lerp, v3 } from '../sim/vec3';
import { ContactEvent, TELL, World } from '../sim/world';
import { toast } from '../ui/toast';
import { Mode, TouchAction, fmt } from './mode';
import type { PlayerSettings } from '../ui/settings';

/** Що подає робот. */
type DrillKind = 'mixed' | 'rear' | 'front' | 'defence' | 'serve';


const DRILLS: Record<DrillKind, { name: string; shots: Feed[] }> = {
  mixed: { name: 'Змішаний', shots: ['clear-def', 'clear-att', 'drop-slow', 'drop-fast', 'net', 'lift', 'drive', 'smash'] },
  rear: { name: 'Задня зона', shots: ['clear-def', 'clear-att', 'lift'] },
  front: { name: 'Передня зона', shots: ['drop-slow', 'drop-fast', 'net'] },
  defence: { name: 'Захист від smash', shots: ['smash', 'smash-jump', 'drive'] },
  serve: { name: 'Подача', shots: [] },
};
const DRILL_ORDER: DrillKind[] = ['mixed', 'rear', 'front', 'defence', 'serve'];

type Phase = 'rest' | 'windup' | 'flight' | 'result';

export type Outcome = 'in' | 'out' | 'net' | 'missed' | 'whiff';

export interface FeedResult {
  feed: string;
  outcome: Outcome;
  split: SplitGrade;
  contact: ContactEvent | null;
  /** Де впав волан. */
  landing: { x: number; y: number };
  /** Удар зроблено з випаду. */
  lunged: boolean;
  /** Удар з обманом (затримка контакту). */
  deceived: boolean;
}

const WINDUP = 0.55;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** Подача робота: у діагональне поле гравця (робот подає з правого поля). */
const isServeFeed = (f: Feed | 'serve'): boolean => f.startsWith('serve-');

function targetFor(shotId: string): { x: number; y: number } {
  const p = SHOT_PRESETS.find((s) => s.id === shotId)!;
  if (shotId === 'serve-short') return { x: rand(0.4, 1.6), y: COURT.shortServiceLine + rand(0.1, 0.4) };
  if (shotId === 'serve-high') return { x: rand(0.5, 1.8), y: COURT.halfLength - rand(0.3, 0.8) };
  const w = COURT.singlesHalfWidth - 0.35;
  const side = Math.random() < 0.5 ? -1 : 1;
  const depth = Math.min(COURT.halfLength - 0.2, Math.max(0.5, p.targetDepth + rand(-0.4, 0.3)));
  return { x: side * rand(w * 0.45, w), y: depth };
}

const TIMING_LABEL: Record<TimingGrade | 'none', { text: string; cls: string }> = {
  perfect: { text: 'Perfect', cls: 'ok' },
  good: { text: 'Good', cls: 'ok' },
  early: { text: 'Early', cls: 'warn' },
  late: { text: 'Late', cls: 'warn' },
  wild: { text: 'Wild', cls: 'bad' },
  none: { text: '—', cls: '' },
};
const OUTCOME_LABEL: Record<Outcome, string> = {
  in: '<span class="ok">В полі</span>',
  out: '<span class="bad">Аут</span>',
  net: '<span class="warn">Сітка</span>',
  missed: '<span class="bad">Не дотягнувся</span>',
  whiff: '<span class="bad">Повз волан</span>',
};

/**
 * Тренування ударів: робот (P2) подає, гравець P1 повертає волан.
 * Оцінюється удар: тип, таймінг, якість, швидкість, куди впав. Робот не відповідає — для розіграшів є матч проти AI.
 */
export class HitDrill implements Mode {
  readonly title = 'Тренування ударів';
  readonly layer = new Container();

  private readonly controller: Controller;
  /** Кнопки на екрані (телефон); null — клавіатура/геймпад. */
  private readonly touch: TouchController | null;
  readonly world = new World();

  private readonly ground = new Container();
  private readonly worldLayer = new Container();
  private readonly overlay = new Graphics();
  private readonly hud = new Graphics();
  private readonly net = createNet();
  private readonly playerView = new PlayerView(CHARACTER_APPEARANCES.blue);
  private readonly robotView = new PlayerView(CHARACTER_APPEARANCES.red);
  private readonly shuttleView = new ShuttleView();

  private readonly vibration: boolean;
  drill: DrillKind = 'mixed';
  autoSplit = false;
  rest = 1.0;

  private phase: Phase = 'rest';
  private phaseTime = 0;
  /** Розв'язок подачі робота: рахуємо на початку замаху, щоб смеш міг «видати» напрямок заздалегідь. */
  private feedSol: ReturnType<typeof solveShot> | null = null;
  private feedTarget: { x: number; y: number } | null = null;
  private hitTime = 0;
  private currentFeed: Feed | 'serve' = 'serve';
  private autoSplitDone = false;
  private contact: ContactEvent | null = null;
  private whiffed = false;
  private landingMark: { x: number; y: number; color: number } | null = null;

  /**
   * Подачі замість вправи (`drill`): навчання задає свої. null — робот не подає (урок руху),
   * 'serve' — подає гравець, undefined — як у вправі.
   */
  feeds: Feed[] | 'serve' | null | undefined = undefined;

  /** Подає гравець (вправа «Подача» чи крок уроку). */
  private get serving(): boolean {
    return this.feeds === 'serve' || (this.feeds === undefined && this.drill === 'serve');
  }
  /** Після кожної подачі: що вийшло (навчання рахує спроби). */
  onResult: (r: FeedResult) => void = () => {};
  /** Хто грає за гравця замість людини (показ у навчанні); null — людина. */
  autopilot: Controller | null = null;
  /** Що гравець «натискав» на останньому кроці (показ підсвічує ці кнопки). */
  lastInput: PlayerInput | null = null;
  private lunged = false;
  private deceived = false;
  /** Додаткова розмітка на підлозі (позначки уроку). */
  extraOverlay: (g: Graphics) => void = () => {};

  last: FeedResult | null = null;
  readonly totals = { feeds: 0, returnedIn: 0, streak: 0, best: 0, perfect: 0, qualitySum: 0, contacts: 0 };

  private onChange: () => void = () => {};

  /** `touch` — грати кнопками на екрані (split-step тоді завжди автоматичний). */
  constructor(settings?: PlayerSettings, touch: { vibration: boolean } | null = null) {
    this.touch = touch ? new TouchController() : null;
    this.vibration = touch?.vibration ?? false;
    const parts: Controller[] = [new KeyboardController(), new GamepadController(0)];
    if (this.touch) parts.push(this.touch);
    this.controller = new MergedController(parts);
    if (settings) {
      this.world.assist[0].autoTiming = settings.autoTiming;
      this.world.assist[0].autoReturn = settings.autoReturn;
      this.autoSplit = settings.autoSplit;
    }
    if (this.touch) this.autoSplit = true;
    this.worldLayer.sortableChildren = true;
    this.layer.addChild(this.ground, this.worldLayer, this.hud);
    this.ground.addChild(this.overlay, this.robotView.ground, this.playerView.ground, this.shuttleView.shadow);
    this.worldLayer.addChild(this.net, this.robotView.container, this.playerView.container, this.shuttleView.container);
    this.robotView.showReach = false;
    this.playerView.showBase = true;
    this.robotView.showPower = false;
    const robot = this.world.players[1];
    robot.pos = { x: 0, y: -4.5 };
    robot.prevPos = { ...robot.pos };
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  private get assist() {
    return this.world.assist[0];
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTime = 0;
  }

  timingLesson = false;
  demo = false;
  private feedSide = -1;

  get approachSpot() {
    return (this.phase === 'windup' || this.phase === 'flight') && !this.contact
      ? timingFeed(this.feedSide).spot : null;
  }

  get timeLeft(): number | null {
    if (this.phase !== 'flight' || this.contact || this.whiffed) return null;
    const ideal = this.world.idealSwingTime(this.world.players[0]);
    // Відпуск обробиться на наступному такті.
    return ideal === null ? null : ideal - this.world.time - SIM_DT;
  }

  step(): void {
    this.phaseTime += SIM_DT;
    const player = this.world.players[0];
    // Людину опитуємо завжди, навіть коли грає показ: інакше натиск під час показу «вистрілить» пізніше.
    const human = this.controller.poll();
    const input = this.demo
      ? demoInput(player, this.approachSpot ?? player.base, this.timeLeft)
      : this.autopilot
        ? this.autopilotInput()
        : human;
    this.lastInput = input;
    this.world.step([input, null]);

    for (const e of this.world.drainEvents()) {
      if (e.type === 'contact') this.shuttleView.hit(e.shot);
      if (e.type === 'contact' && e.side === 1) {
        if (!this.world.serveInFlight) playShuttleHit(e.speed, e.shot);
        this.playerView.strike(this.world.players[0], e.contact, e.shot);
        this.contact = e;
        this.lunged = this.world.players[0].mode === 'lunge';
        this.deceived = !!this.world.players[0].swing?.deception;
        const t = TIMING_LABEL[e.timing];
        toast([{ text: shotCaption(e.shot, e.intended) }, { text: `${t.text}${lateTag(e.readiness)}${lowTag(e.shot, e.contact)} · ${this.timingLesson ? 'якість ' : ''}${Math.round(e.quality * 100)}% · ${Math.round(e.speed * 3.6)} км/год`, cls: lateTag(e.readiness) || lowTag(e.shot, e.contact) ? 'warn' : t.cls }]);
        this.touch?.feedback(e.timing === 'perfect', this.vibration);
        if (this.serving) this.setPhase('flight');
      } else if (e.type === 'whiff' && e.side === 1 && !this.contact) {
        this.whiffed = true;
      } else if (e.type === 'land' && this.phase === 'flight') {
        this.finish(e.lastHitter === 1 ? (e.hitNet ? 'net' : e.in ? 'in' : 'out') : this.whiffed ? 'whiff' : 'missed', e.pos);
      }
    }

    switch (this.phase) {
      case 'rest':
        if (this.demo && Math.hypot(player.pos.x - player.base.x, player.pos.y - player.base.y) > 0.05) break;
        if (this.phaseTime >= this.rest && this.feeds !== null) this.prepare();
        break;
      case 'windup':
        if (this.autoSplit && !this.autoSplitDone && this.phaseTime >= WINDUP - 0.2) {
          this.autoSplitDone = requestSplit(this.world.players[0]);
        }
        if (this.phaseTime >= WINDUP) this.feed();
        break;
      case 'result':
        if (this.phaseTime >= 0.5) this.setPhase('rest');
        break;
    }
  }

  private prepare(): void {
    this.contact = null;
    this.whiffed = false;
    this.landingMark = null;
    this.autoSplitDone = false;
    if (this.serving) {
      // Гравець подає з правого поля подачі (парний рахунок).
      const me = this.world.players[0];
      me.pos = { x: 0.5, y: COURT.shortServiceLine + 0.6 };
      me.prevPos = { ...me.pos };
      me.vel = { x: 0, y: 0 };
      this.world.giveServe(1);
      this.currentFeed = 'serve';
      this.setPhase('windup');
      this.phaseTime = -1e9; // чекає, доки гравець подасть
      return;
    }
    if (this.feeds === null) return;
    const shots = (this.feeds as Feed[] | undefined) ?? DRILLS[this.drill].shots;
    this.currentFeed = shots[Math.floor(Math.random() * shots.length)];
    const p = SHOT_PRESETS.find((s) => s.id === this.currentFeed)!;
    const robot = this.world.players[1];
    if (this.timingLesson) this.feedSide *= -1;
    robot.pos = { x: this.timingLesson ? timingFeed(this.feedSide).target.x : rand(-1.2, 1.2), y: -p.fromDepth };
    if (isServeFeed(this.currentFeed)) {
      // Подача робота: обидва стають на свої місця, як у матчі при парному рахунку.
      robot.pos = serveSpot(-1, true, false);
      const me = this.world.players[0];
      me.pos = serveSpot(1, true, true);
      me.prevPos = { ...me.pos };
      me.vel = { x: 0, y: 0 };
    }
    robot.prevPos = { ...robot.pos };
    const from = v3(robot.pos.x, robot.pos.y, p.contactZ);
    this.feedSol = null;
    for (let i = 0; i < 6 && (!this.feedSol || this.feedSol.error > 0.3); i++) {
      this.feedTarget = this.timingLesson ? timingFeed(this.feedSide).target : targetFor(this.currentFeed);
      this.feedSol = solveShot(from, this.feedTarget, p.solve);
    }
    this.setPhase('windup');
  }

  /** Смеш робота: напрямок видно за `TELL.lead` до удару й до кінця розіграшу — як у матчі. */
  private get smashTellX(): number | null {
    if (FEED_MOTION[this.currentFeed as Feed]?.[1] !== 'power' || !this.feedTarget) return null;
    const shown = (this.phase === 'windup' && this.phaseTime >= WINDUP - TELL.lead) || this.phase === 'flight';
    return shown ? this.feedTarget.x : null;
  }

  private feed(): void {
    if (this.currentFeed === 'serve') return;
    const p = SHOT_PRESETS.find((s) => s.id === this.currentFeed)!;
    const robot = this.world.players[1];
    const from = v3(robot.pos.x, robot.pos.y, p.contactZ);
    const sol = this.feedSol;
    if (!sol) {
      this.setPhase('rest');
      return;
    }
    this.robotView.strike(robot, from, FEED_MOTION[this.currentFeed][0]);
    this.world.launch(from, sol.vel, -1);
    this.hitTime = this.world.time;
    this.setPhase('flight');
  }

  private finish(outcome: Outcome, pos: { x: number; y: number }): void {
    const split = this.serving ? 'none' : gradeSplit(this.world.players[0].lastSplitLand, this.hitTime);
    this.last = { feed: this.currentFeed, outcome, split, contact: this.contact, landing: { x: pos.x, y: pos.y }, lunged: !!this.contact && this.lunged, deceived: !!this.contact && this.deceived };
    const t = this.totals;
    t.feeds++;
    if (this.contact) {
      t.contacts++;
      t.qualitySum += this.contact.quality;
      if (this.contact.timing === 'perfect') t.perfect++;
    }
    if (outcome === 'in') {
      t.returnedIn++;
      t.streak++;
      t.best = Math.max(t.best, t.streak);
    } else t.streak = 0;
    if (!this.contact) toast([{ text: outcome === 'whiff' ? 'Повз волан' : 'Не дотягнувся', cls: 'bad' }], 900);
    else if (outcome !== 'in') toast([{ text: outcome === 'net' ? 'Сітка' : 'Аут', cls: 'bad' }], 900);
    const color = outcome === 'in' ? COLORS.in : outcome === 'net' ? COLORS.netHit : COLORS.out;
    this.landingMark = { x: pos.x, y: pos.y, color };
    this.setPhase('result');
    this.onResult(this.last);
    this.onChange();
  }

  /** Хід автопілота. З авто split-step стрибок робить таймер вправи (під удар робота), а не автопілот. */
  private autopilotInput(): PlayerInput {
    const input = this.autopilot!.poll();
    if (this.autoSplit) input.splitPressed = false;
    return input;
  }

  /** Почати з чистого аркуша: прибрати волан і зачекати паузу перед наступною подачею. */
  restart(): void {
    this.world.server = null;
    this.world.shuttle.phase = 'idle';
    this.landingMark = null;
    this.setPhase('rest');
  }

  // Робот запускає волан напряму, тому анімуємо його замах на копії стану.
  private feederPose() {
    const robot = this.world.players[1];
    if (this.currentFeed === 'serve' || (this.phase !== 'windup' && this.phase !== 'flight')) return robot;
    const t = this.phase === 'windup' ? this.phaseTime - WINDUP : this.phaseTime;
    const preset = SHOT_PRESETS.find(s => s.id === this.currentFeed);
    if (!preset || t > 0.3) return robot;
    const display = { ...robot };
    if (preset.id === 'smash-jump' && t >= -0.3) {
      display.mode = 'jump';
      display.modeTime = t + 0.3;
      display.prevZ = display.z = Math.max(0, 0.45 - 5 * t * t);
      display.vz = -10 * t;
    }
    if (t < 0) {
      const swing = newSwing(FEED_MOTION[this.currentFeed][1]);
      swing.swingAt = robot.time - t;
      swing.t = Math.max(0, t + 0.32);
      swing.power = swing.t / 0.32;
      swing.stroke = strokeFor(preset.contactZ);
      display.swing = swing;
    }
    return display;
  }

  render(alpha: number): void {
    const s = this.world.shuttle;
    const pos = s.phase === 'flight' ? lerp(s.prevPos, s.pos, alpha) : s.pos;
    const visible = s.phase !== 'idle' || this.world.server !== null;
    const playerShuttle = this.playerView.update(this.world.players[0], alpha, visible ? pos : null, this.world.server === 1, previewInterception(this.world, 1), this.world.server === -1);
    const robotShuttle = this.robotView.update(this.feederPose(), alpha, visible ? pos : null, false);
    const contactShuttle = this.world.lastHitter === 1 ? playerShuttle : robotShuttle;
    this.shuttleView.update(s.phase === 'flight' ? contactShuttle ?? pos : pos, s.vel, visible);
    this.drawOverlay();
  }

  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    this.hud.clear();
    const base = toScreen(0, PLAYER.baseDepth);
    g.rect(Math.round(base.x) - 1, Math.round(base.y), 3, 1).fill({ color: 0xffffff, alpha: 0.35 });
    g.rect(Math.round(base.x), Math.round(base.y) - 1, 1, 3).fill({ color: 0xffffff, alpha: 0.35 });

    if (this.phase === 'windup' && !this.serving) {
      const r = this.world.players[1];
      const f = toScreen(r.pos.x, r.pos.y, 2.2);
      const w = Math.round((this.phaseTime / WINDUP) * 12);
      this.hud.rect(Math.round(f.x) - 6, Math.round(f.y), 12, 2).fill({ color: 0x000000, alpha: 0.5 });
      this.hud.rect(Math.round(f.x) - 6, Math.round(f.y), w, 2).fill(COLORS.predict);
    }
    const tellX = this.smashTellX;
    if (tellX !== null) drawSmashLane(g, -1, tellX);
    this.extraOverlay(g);
    if (this.landingMark) {
      groundCircle(g, this.landingMark.x, this.landingMark.y, 0.18, 12).stroke({ color: this.landingMark.color, width: 1, pixelLine: true });
    }
  }

  onViewportChange(): void {
    this.net.clear();
    drawNet(this.net);
  }

  cameraPoints() {
    const s = this.world.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }

  usesTouch(): boolean {
    return this.touch !== null;
  }

  touchActions(): TouchAction[] {
    const on = (b: boolean) => (b ? 'увімк.' : 'вимк.');
    const press = (code: string) => () => void this.onKey({ code } as KeyboardEvent);
    return [
      { label: `Вправа: ${DRILLS[this.drill].name} →`, run: press('KeyF') },
      { label: `Асист таймінгу: ${on(this.assist.autoTiming)}`, run: press('KeyB') },
      { label: `Авто-повернення: ${on(this.assist.autoReturn)}`, run: press('KeyR') },
      ...(this.touch ? [] : [{ label: `Авто split-step: ${on(this.autoSplit)}`, run: press('KeyY') }]),
      { label: `Зона досяжності: ${on(this.playerView.showReach)}`, run: press('KeyV') },
    ];
  }

  onKey(e: KeyboardEvent): boolean {
    switch (e.code) {
      case 'KeyF': {
        const i = DRILL_ORDER.indexOf(this.drill);
        this.drill = DRILL_ORDER[(i + 1) % DRILL_ORDER.length];
        this.restart();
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
      case 'KeyB':
        this.assist.autoTiming = !this.assist.autoTiming;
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
    const c = l?.contact;
    const on = (b: boolean) => (b ? '<span class="ok">увімк.</span>' : '<span class="sub">вимк.</span>');
    const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
    const splitLabel: Record<SplitGrade, string> = {
      perfect: '<span class="ok">Perfect</span>',
      good: '<span class="ok">Good</span>',
      early: '<span class="warn">Early</span>',
      late: '<span class="warn">Late</span>',
      none: '—',
    };
    const feedName = l ? (l.feed === 'serve' ? '—' : SHOT_PRESETS.find((s) => s.id === l.feed)?.name ?? '—') : '—';
    return `
      <h2>Вправа</h2>
      <dl class="stats">
        <dt>Тип <kbd>F</kbd></dt><dd>${DRILLS[this.drill].name}</dd>
        <dt>Пауза <kbd>−</kbd><kbd>+</kbd></dt><dd>${fmt(this.rest, 1, ' с')}</dd>
        <dt>Асист таймінгу <kbd>B</kbd></dt><dd>${on(this.assist.autoTiming)}</dd>
        <dt>Авто-повернення <kbd>R</kbd></dt><dd>${on(this.assist.autoReturn)}</dd>
        <dt>Авто split-step <kbd>Y</kbd></dt><dd>${on(this.autoSplit)}</dd>
      </dl>
      <h2>Останній удар</h2>
      <dl class="stats">
        <dt>Подача робота</dt><dd>${feedName}</dd>
        <dt>Твій удар</dt><dd>${c ? SHOT_NAMES[c.shot] : '—'}</dd>
        <dt>Таймінг</dt><dd>${c ? `<span class="${TIMING_LABEL[c.timing].cls}">${TIMING_LABEL[c.timing].text}</span>${c.timingError !== null ? ` (${c.timingError > 0 ? '+' : ''}${Math.round(c.timingError * 1000)} мс)` : ''}` : '—'}</dd>
        <dt>Якість</dt><dd>${c ? `${Math.round(c.quality * 100)}%` : '—'}</dd>
        <dt>Позиція тіла</dt><dd>${c ? `${Math.round((1 - c.positionError) * 100)}%` : '—'}</dd>
        <dt>Баланс</dt><dd>${c ? `${Math.round(c.balance * 100)}%` : '—'}</dd>
        <dt>Готовність</dt><dd>${c ? `<span class="${lateTag(c.readiness) ? 'warn' : 'ok'}">${Math.round(c.readiness * 100)}%</span>` : '—'}</dd>
        <dt>Сила</dt><dd>${c ? `${Math.round(c.power * 100)}%` : '—'}</dd>
        <dt>Швидкість</dt><dd>${c ? `${Math.round(c.speed * 3.6)} км/год` : '—'}</dd>
        <dt>Split-step</dt><dd>${l ? splitLabel[l.split] : '—'}</dd>
        <dt>Результат</dt><dd>${l ? OUTCOME_LABEL[l.outcome] : '—'}</dd>
      </dl>
      <h2>Сесія</h2>
      <dl class="stats">
        <dt>Повернув у корт</dt><dd>${t.returnedIn} / ${t.feeds} (${pct(t.returnedIn, t.feeds)})</dd>
        <dt>Серія / рекорд</dt><dd>${t.streak} / ${t.best}</dd>
        <dt>Perfect таймінг</dt><dd>${t.perfect} / ${t.contacts}</dd>
        <dt>Середня якість</dt><dd>${t.contacts ? `${Math.round((t.qualitySum / t.contacts) * 100)}%` : '—'}</dd>
      </dl>
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> рух; у момент удару — приціл (вліво/вправо, глибше/коротше)</li>
        <li><kbd>J</kbd> Високий: clear, lift, висока подача</li>
        <li><kbd>K</kbd> М'який: drop, net shot, block, коротка подача</li>
        <li><kbd>L</kbd> Сильний: smash, kill, drive, flick</li>
        <li><kbd>I</kbd> Плаский: attacking clear, drive, push</li>
        <li>Утримуй — сила, відпусти — удар. Відпускай, коли волан підлітає до ракетки</li>
        <li><kbd>U</kbd> slice (з drop над головою) · <kbd>O</kbd> обман (затримка удару)</li>
        <li><kbd>Space</kbd> split-step · <kbd>Shift</kbd> стрибок (jump smash) · випад робить кнопка удару сама</li>
        <li><kbd>V</kbd> зона досяжності</li>
      </ul>
      <p class="sub">Геймпад: A/B/X/Y — удари, LB slice, RB обман, RT split-step, LT стрибок.</p>`;
  }
}
