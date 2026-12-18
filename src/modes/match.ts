import { Container, Graphics } from 'pixi.js';
import { playShuttleHit } from '../audio/shuttleHit';
import { AI_LEVELS, AiLevelId, AiPlayer } from '../ai/aiPlayer';
import { GamepadController, MergedController } from '../input/gamepad';
import { KeyboardController } from '../input/keyboard';
import { TouchController } from '../input/touch';
import { touchControlsOn } from '../ui/device';
import { Controller, FlippedController } from '../input/types';
import type { Settings } from '../ui/settings';
import { lookAhead } from '../render/cameraRig';
import { createNet, drawNet, type MatchCourt } from '../render/court';
import { drawArenaEffects } from '../render/arenaEffects';
import { CHARACTER_APPEARANCES } from '../render/characterAppearance';
import { CoachView } from '../render/coachView';
import { PlayerView } from '../render/playerView';
import { ShuttleView } from '../render/shuttleView';
import { previewInterception } from '../render/interception';
import { COLORS, drawSmashLane, groundCircle, groundQuad } from '../render/view';
import { SIM_DT } from '../sim/constants';
import {
  FaultReason,
  MatchState,
  PlayerId,
  ScoringSystem,
  awardPoint,
  idOf,
  judgeRally,
  newMatch,
  other,
  receivingBox,
  serveFromRight,
  serveSpot,
  serviceBox,
  sideOf,
} from '../sim/rules';
import { lateTag, lowTag, shotCaption } from '../sim/shots';
import { lerp, type Vec3 } from '../sim/vec3';
import { World } from '../sim/world';
import { Scoreboard } from '../ui/scoreboard';
import { toast } from '../ui/toast';
import { Mode, TouchAction } from './mode';

export type Opponent = { kind: 'ai'; level: AiLevelId } | { kind: 'gamepad'; index: number };

export interface MatchConfig {
  system: ScoringSystem;
  opponent: Opponent;
  /** Індекс геймпада, який P1 використовує разом із клавіатурою (якщо вільний). */
  p1Pad: number | null;
  settings: Settings;
  court?: MatchCourt;
  /** Якщо задано — P1 теж AI (режим «AI проти AI»). */
  p1Ai?: AiLevelId;
  /** Розіграш завершено (урок 11 навчання веде свій рахунок, S008). */
  onRally?: (winner: PlayerId) => void;
}

type Phase = 'serve' | 'rally' | 'point' | 'over';

const coinToss = (): PlayerId => (Math.random() < 0.5 ? 0 : 1);

const TIMING_LABEL: Record<string, string> = { perfect: 'Perfect', good: 'Good', early: 'Early', late: 'Late', none: '' };

const REASON: Record<FaultReason, string> = {
  in: 'В полі',
  out: 'Аут',
  net: 'Сітка',
  'serve-box': 'Помилка подачі',
  'no-return': 'Без відповіді',
};

/** Матч за правилами BWF: подача, розіграші, рахунок, гейми. */
export class MatchMode implements Mode {
  readonly title = 'Матч';
  readonly layer = new Container();
  readonly world: World;
  readonly match: MatchState;

  private readonly controllers: [Controller, Controller];
  /** Кнопки на екрані для P1 (телефон). */
  private readonly touch: TouchController | null = null;
  private readonly names: [string, string];
  private readonly ground = new Container();
  private readonly worldLayer = new Container();
  private readonly overlay = new Graphics();
  private readonly net = createNet();
  private readonly views: [PlayerView, PlayerView];
  private readonly shuttleView = new ShuttleView();
  private readonly scoreboard: Scoreboard;
  private readonly coach: CoachView | null;
  private readonly arenaEffects: Graphics | null;
  private smashEffect: { point: Vec3; at: number } | null = null;

  private phase: Phase = 'serve';
  private phaseTime = 0;
  private shots = 0;
  private landing: { x: number; y: number; color: number } | null = null;
  private lastRally: { winner: PlayerId; reason: FaultReason; shots: number } | null = null;
  private stats = { rallies: 0, longest: 0, shots: 0 };
  private onChange: () => void = () => {};

  constructor(readonly config: MatchConfig) {
    this.world = new World({ stamina: config.settings.stamina });
    this.match = newMatch(config.system, coinToss());
    const evening = config.court === 'evening';
    const renderer = evening ? 'v2' : undefined;
    this.views = [new PlayerView(CHARACTER_APPEARANCES.blue, renderer), new PlayerView(CHARACTER_APPEARANCES.red, renderer)];
    // Асисти людей — з налаштувань; AI їх вимикає для себе сам (тому створюється після).
    for (const i of [0, 1] as const) Object.assign(this.world.assist[i], config.settings.players[i]);
    let p1: Controller;
    if (config.p1Ai) p1 = new AiPlayer(this.world, 1, AI_LEVELS[config.p1Ai]);
    else {
      const p1Parts: Controller[] = [new KeyboardController()];
      if (config.p1Pad !== null) p1Parts.push(new GamepadController(config.p1Pad));
      if (touchControlsOn(config.settings)) {
        this.touch = new TouchController();
        p1Parts.push(this.touch);
        // Кнопки split-step на екрані немає — тож він завжди автоматичний.
        this.world.assist[0].autoSplit = true;
      }
      p1 = new MergedController(p1Parts);
    }
    let p2: Controller;
    if (config.opponent.kind === 'ai') p2 = new AiPlayer(this.world, -1, AI_LEVELS[config.opponent.level]);
    else {
      const pad = new GamepadController(config.opponent.index);
      p2 = config.settings.p2Relative ? new FlippedController(pad) : pad;
    }
    this.controllers = [p1, p2];
    this.names = config.p1Ai && config.opponent.kind === 'ai'
      ? [`AI ${AI_LEVELS[config.p1Ai].name}`, `AI ${AI_LEVELS[config.opponent.level].name}`]
      : ['P1', config.opponent.kind === 'ai' ? 'AI' : 'P2'];

    this.worldLayer.sortableChildren = true;
    this.layer.addChild(this.ground, this.worldLayer);
    this.ground.addChild(this.overlay, this.views[1].ground, this.views[0].ground, this.shuttleView.shadow);
    this.worldLayer.addChild(this.net, this.views[1].container, this.views[0].container, this.shuttleView.container);
    this.views[0].showReach = false;
    this.views[1].showReach = false;
    this.views[0].showBase = !config.p1Ai;
    this.views[1].showBase = config.opponent.kind === 'gamepad';

    this.coach = config.p1Ai ? null : new CoachView();
    if (this.coach) this.layer.addChild(this.coach.container);
    this.arenaEffects = evening ? this.layer.addChild(new Graphics()) : null;
    this.scoreboard = new Scoreboard(this.names);
    this.setupServe();
    this.announceToss();
  }

  private announceToss(): void {
    toast([{ text: 'Жеребкування' }, { text: `Першим подає ${this.names[this.match.server]}`, cls: 'ok' }], 2000);
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  dispose(): void {
    this.scoreboard.dispose();
    for (const view of this.views) view.dispose();
    this.layer.destroy({ children: true });
  }

  usesPad(index: number): boolean {
    return (!this.config.p1Ai && this.config.p1Pad === index) || (this.config.opponent.kind === 'gamepad' && this.config.opponent.index === index);
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTime = 0;
  }

  /** Розставити гравців у поля подачі, дати волан подавальнику. */
  private setupServe(): void {
    const m = this.match;
    const right = serveFromRight(m);
    const server = m.server;
    const receiver = other(server);
    for (const id of [server, receiver] as const) {
      const p = this.world.players[id];
      const spot = serveSpot(sideOf(id), right, id === receiver);
      p.pos = { ...spot };
      p.prevPos = { ...spot };
      p.vel = { x: 0, y: 0 };
      p.z = 0;
      p.prevZ = 0;
      p.mode = 'ground';
      p.swing = null;
      p.balance = 1;
      this.world.confine[id] = serviceBox(sideOf(id), right);
    }
    this.world.giveServe(sideOf(server));
    this.shots = 0;
    this.landing = null;
    this.smashEffect = null;
    this.scoreboard.render(m);
    this.setPhase('serve');
    this.onChange();
  }

  step(): void {
    const stamina = this.config.settings.stamina;
    if (stamina !== (this.world.players[0].fatigue !== null)) {
      for (const player of this.world.players) player.fatigue = stamina ? 0 : null;
    }
    this.phaseTime += SIM_DT;
    this.coach?.step(SIM_DT);
    const inputs: [ReturnType<Controller['poll']>, ReturnType<Controller['poll']>] = [this.controllers[0].poll(), this.controllers[1].poll()];
    if (this.phase === 'point' || this.phase === 'over') {
      // Між розіграшами гравці стоять (гальмують) і не б'ють — потім їх ставлять на подачу.
      for (const i of inputs) {
        i.shotPressed = null;
        i.shot = { high: false, soft: false, power: false, flat: false };
        i.move = { x: 0, y: 0 };
        i.explosive = false;
        i.explosivePressed = false;
        i.lungePressed = false;
      }
    }
    this.world.step(inputs);

    for (const e of this.world.drainEvents()) {
      if (e.type === 'contact') {
        if (!this.world.serveInFlight) playShuttleHit(e.speed, e.shot);
        const id = idOf(e.side);
        this.views[id].strike(this.world.players[id], e.contact, e.shot);
        this.shuttleView.hit(e.shot);
        if (this.arenaEffects && e.shot.startsWith('smash')) {
          this.smashEffect = { point: e.contact, at: this.world.players[0].time };
        }
        this.shots++;
        if (this.phase === 'serve') {
          this.world.confine = [null, null];
          this.setPhase('rally');
        }
        // Підпис удару — для людей (у грі вдвох — з іменем гравця).
        const human = (e.side === 1 && !this.config.p1Ai) || (e.side === -1 && this.config.opponent.kind === 'gamepad');
        if (human) {
          const name = this.config.opponent.kind === 'gamepad' ? `${this.names[idOf(e.side)]}: ` : '';
          const t = TIMING_LABEL[e.timing];
          toast([{ text: name + shotCaption(e.shot, e.intended) }, { text: t + lateTag(e.readiness) + lowTag(e.shot, e.contact), cls: (e.timing === 'perfect' || e.timing === 'good') && !lateTag(e.readiness) && !lowTag(e.shot, e.contact) ? 'ok' : 'warn' }], 800);
          if (e.side === 1) this.touch?.feedback(e.timing === 'perfect', this.config.settings.vibration);
        }
      } else if (this.phase === 'rally' && e.type === 'land') {
        const hitter = this.world.lastHitter === null ? null : idOf(this.world.lastHitter);
        const res = judgeRally(this.match, { kind: 'land', x: e.pos.x, y: e.pos.y, hitNet: e.hitNet, hitter, serve: this.world.serveInFlight });
        const color = res.reason === 'in' ? COLORS.in : res.reason === 'net' ? COLORS.netHit : COLORS.out;
        this.landing = { x: e.pos.x, y: e.pos.y, color };
        this.endRally(res.winner, res.reason);
      }
    }

    if (this.phase === 'point' && this.phaseTime > 1.8) this.setupServe();
    // AI проти AI: після матчу — новий матч сам.
    if (this.phase === 'over' && this.config.p1Ai && this.phaseTime > 6) this.restart();
  }

  private endRally(winner: PlayerId, reason: FaultReason): void {
    // Для подачі «правильне» поле приймача рахується до нарахування очка.
    const notices = awardPoint(this.match, winner);
    this.coach?.react(winner === 0);
    this.lastRally = { winner, reason, shots: this.shots };
    this.views.forEach((view, i) => view.react(this.world.players[i], i === winner));
    this.stats.rallies++;
    this.stats.shots += this.shots;
    this.stats.longest = Math.max(this.stats.longest, this.shots);
    this.scoreboard.render(this.match);

    const who = this.names[winner];
    const score = `${this.match.points[0]} : ${this.match.points[1]}`;
    if (notices.includes('match')) {
      toast([{ text: `Матч — ${who}!`, cls: 'ok' }, { text: this.match.history.map((g) => g.join('–')).join(', ') }], 6000);
      this.setPhase('over');
    } else if (notices.includes('game')) {
      const g = this.match.history[this.match.history.length - 1];
      toast([{ text: `Гейм — ${who}` }, { text: `${g[0]}–${g[1]} · зміна сторін` }], 2200);
      this.setPhase('point');
      this.phaseTime = -1.2;
    } else {
      const extra = notices.includes('switch-ends') ? ' · зміна сторін' : '';
      toast([{ text: `${REASON[reason]} — очко ${who}`, cls: winner === 0 ? 'ok' : 'bad' }, { text: score + extra }], 1600);
      this.setPhase('point');
    }
    this.onChange();
    this.config.onRally?.(winner);
  }

  render(alpha: number): void {
    this.scoreboard.updateStamina(this.world.players[0].fatigue, this.world.players[1].fatigue);
    const s = this.world.shuttle;
    const pos = s.phase === 'flight' ? lerp(s.prevPos, s.pos, alpha) : s.pos;
    const visible = s.phase !== 'idle' || this.world.server !== null;
    let shuttlePos = pos;
    this.views.forEach((view, i) => {
      const p = this.world.players[i];
      const contactShuttle = view.update(p, alpha, visible ? pos : null, this.world.server === p.side, previewInterception(this.world, p.side),
        this.world.server === -p.side);
      if (s.phase === 'flight' && p.side === this.world.lastHitter && contactShuttle) shuttlePos = contactShuttle;
    });
    this.shuttleView.update(shuttlePos, s.vel, visible);

    const g = this.overlay;
    g.clear();
    if (this.phase === 'serve') {
      // Підсвітити поле, куди треба подати.
      const b = receivingBox(this.match);
      groundQuad(g, b.xMin, b.yMin, b.xMax, b.yMax).fill({ color: 0xffd65a, alpha: 0.08 });
    }
    // Читання смешу: замах нападника показує бік — смуга на половині захисника.
    for (const tell of this.world.tell) if (tell) drawSmashLane(g, tell.side, tell.x);
    if (this.landing) groundCircle(g, this.landing.x, this.landing.y, 0.2, 12).stroke({ color: this.landing.color, width: 1, pixelLine: true });
    if (this.arenaEffects) drawArenaEffects(this.arenaEffects, this.world.players[0].time, this.smashEffect);
  }

  onViewportChange(): void {
    this.net.clear();
    drawNet(this.net);
    this.coach?.layout();
  }

  cameraPoints() {
    const s = this.world.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }

  usesTouch(): boolean {
    return this.touch !== null;
  }

  touchActions(): TouchAction[] {
    return this.phase === 'over' ? [{ label: 'Новий матч', run: () => this.restart(), resume: true }] : [];
  }

  onKey(e: KeyboardEvent): boolean {
    if (this.phase === 'over' && (e.code === 'Enter' || e.code === 'KeyN')) {
      this.restart();
      return true;
    }
    return false;
  }

  /** Новий матч з 0:0. */
  restart(): void {
    this.coach?.reset();
    Object.assign(this.match, newMatch(this.config.system, coinToss()));
    for (const player of this.world.players) player.fatigue = this.config.settings.stamina ? 0 : null;
    this.stats = { rallies: 0, longest: 0, shots: 0 };
    this.setupServe();
    this.announceToss();
  }

  panelHtml(): string {
    const m = this.match;
    const l = this.lastRally;
    const serving = this.phase === 'serve' && m.server === 0 && !this.config.p1Ai;
    return `
      <h2>Матч</h2>
      <dl class="stats">
        <dt>Система</dt><dd>${m.system.name}</dd>
        <dt>Корт</dt><dd>${this.config.court === 'evening' ? 'Вечірній' : 'Турнірний'}</dd>
        ${this.config.p1Ai ? `<dt>Знизу</dt><dd>${this.controllers[0].label}</dd>` : ''}
        <dt>${this.config.p1Ai ? 'Зверху' : 'Суперник'}</dt><dd>${this.controllers[1].label}</dd>
        <dt>Гейми</dt><dd>${m.games[0]} : ${m.games[1]}</dd>
        <dt>Рахунок</dt><dd>${m.points[0]} : ${m.points[1]}</dd>
        <dt>Подає</dt><dd>${this.names[m.server]} (${serveFromRight(m) ? 'праве' : 'ліве'} поле)</dd>
      </dl>
      ${this.phase === 'serve' && m.server === 1 && this.config.opponent.kind === 'gamepad' ? '<p class="warn">Подає P2 (геймпад): A — висока, B — коротка, X — flick, Y — drive.</p>' : ''}
      ${serving ? `<p class="warn">Твоя подача: ${this.touch ? 'Високий — висока, М\'який — коротка, Сильний — flick, Плаский — drive' : 'J — висока, K — коротка, L — flick, I — drive'}. Подавай по діагоналі в підсвічене поле.</p>` : ''}
      ${m.winner !== null ? `<p class="ok">Матч завершено — переміг ${this.names[m.winner]}. <kbd>Enter</kbd> — новий матч.</p>` : ''}
      <h2>Останній розіграш</h2>
      <dl class="stats">
        <dt>Очко</dt><dd>${l ? this.names[l.winner] : '—'}</dd>
        <dt>Причина</dt><dd>${l ? REASON[l.reason] : '—'}</dd>
        <dt>Ударів</dt><dd>${l ? l.shots : '—'}</dd>
      </dl>
      <h2>Статистика</h2>
      <dl class="stats">
        <dt>Розіграшів</dt><dd>${this.stats.rallies}</dd>
        <dt>Найдовший</dt><dd>${this.stats.longest} ударів</dd>
        <dt>Середній</dt><dd>${this.stats.rallies ? (this.stats.shots / this.stats.rallies).toFixed(1) : '—'}</dd>
      </dl>
      ${this.config.p1Ai ? '<p class="sub">Глядацький режим: <kbd>T</kbd> — сповільнення, <kbd>Esc</kbd> — пауза, <kbd>M</kbd> — меню. Після матчу новий починається сам.</p>' : ''}
${this.config.p1Ai ? '' : `
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> рух / приціл · <kbd>J</kbd><kbd>K</kbd><kbd>L</kbd><kbd>I</kbd> удари</li>
        <li><kbd>U</kbd> slice · <kbd>O</kbd> обман · <kbd>Space</kbd> split-step · <kbd>Shift</kbd> стрибок · випад — сам з удару</li>
        <li><kbd>M</kbd> меню · <kbd>Esc</kbd> пауза</li>
      </ul>`}`;
  }
}
