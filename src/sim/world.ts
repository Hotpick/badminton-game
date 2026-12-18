import { PlayerInput, type ShotFamily, emptyInput } from '../input/types';
import { SIM_DT, inSinglesCourt } from './constants';
import { Assist, PLAYER, PlayerState, ReachState, STAMINA, Side, bodySnapshot, createPlayer, defaultBase, inReach, readiness, requestSplit, spendStamina, startLunge, startShotRecovery, stepPlayer } from './player';
import type { Box } from './rules';
import {
  ContactContext,
  READINESS,
  ShotPlan,
  ShotType,
  TimingGrade,
  contactQuality,
  incomingPressure,
  pressureFactor,
  aimedX,
  baseAfter,
  DEFENCE,
  counterTilt,
  defending,
  tiltLaunch,
  gradeTiming,
  planShot,
  positionError,
  readinessTier,
  resolveShot,
  solvePlan,
  strokeFor,
} from './shots';
import { ShuttleState, createShuttle, launchShuttle, stepShuttle } from './shuttle';
import { SIDE, SWING, stepSwing, strokeSide } from './swing';
import { predictFlight } from './trajectory';

/**
 * Авто-випад з кнопки удару. Стопа в анімації стає на ~0.25 с випаду, і контакт має бути тоді ж
 * (racket first, `.agents/skills/sports-biomechanics/references/front-court.md`).
 */
export const AUTO_LUNGE = {
  /** Ранній випад стартує, коли до контакту лишилося не більше, с. */
  lead: 0.26,
  /** Раніше цього від старту випаду контакт іде ще в повітрі — беремо лише, якщо пізніше не дістати, с. */
  plant: 0.2,
} as const;
import { Vec3, clone } from './vec3';

/**
 * Ядро розіграшу: два гравці, волан, замахи й контакти. Режими (тренування, матч) керують ним ззовні
 * і читають події. Правила (подача, рахунок) — етап 4.
 */

export interface ContactEvent {
  type: 'contact';
  side: Side;
  shot: ShotType;
  /** Кнопка, якою били (родина удару). Лише для відображення й навчання. */
  family: ShotFamily;
  plan: ShotPlan;
  quality: number;
  timing: TimingGrade | 'none';
  timingError: number | null;
  positionError: number;
  balance: number;
  /** 0..1 — готовність гравця в момент удару (`readiness`). */
  readiness: number;
  /** Який удар вийшов би з повною готовністю. Відмінний від `shot` — удар зіпсувало запізнення. */
  intended: ShotType;
  /** 0..1 — тиск від швидкості волана, що прилетів (смеш — близько 1). */
  pressure: number;
  power: number;
  speed: number;
  contact: Vec3;
  /** Куди волан реально впаде (прогноз одразу після удару). */
  predictedLanding: Vec3 | null;
}

export interface LandEvent {
  type: 'land';
  pos: Vec3;
  hitNet: boolean;
  lastHitter: Side | null;
  /** Влучив у корт суперника того, хто бив. */
  in: boolean;
}

/**
 * Влучання в тіло не рахується: волан пролітає крізь гравця, розіграш вирішує місце приземлення
 * (смеш у тіло, який не відбили, й так падає в полі).
 */
export type WorldEvent = ContactEvent | LandEvent | { type: 'whiff'; side: Side } | { type: 'swing'; side: Side };

export interface PlayerAssist extends Assist {
  /** Відпуск кнопки раніше за ідеальний момент — замах сам чекає на волан. */
  autoTiming: boolean;
  /** Після свого удару — split-step так, щоб приземлитися в момент удару суперника. */
  autoSplit: boolean;
}

/** Скільки триває split-step у повітрі (≈ 2·vz/g). */
const SPLIT_AIR = 0.2;

/** Наскільки назад ідеальний таймінг шукає точку вже пройденого польоту, с (далі за ±0.15 оцінка вже найгірша). */
const IDEAL_LOOKBACK = 0.25;

/**
 * Читання смешу. За `lead` до контакту замах смешу (Сильний над головою) «видає» напрямок: World.tell.
 * Після цього приціл зафіксовано — без обману волан полетить саме туди; з обманом (затримка контакту)
 * приціл вільний, тож підказка могла бути підробною.
 * Блокова стійка: якщо М'який затиснуто ще до удару суперника, пороги таймінгу блоку на атаку
 * ширші в `stanceWiden` разів (зате під час заряду гравець майже стоїть).
 */
export const TELL = {
  lead: 0.18,
  stanceWiden: 1.7,
} as const;

/** Підказка напрямку смешу (для рендера й AI). */
export interface SmashTell {
  /** Хто б'є. */
  side: Side;
  /** Зафіксований приціл (координати стіка). */
  aim: { x: number; y: number };
  /** Куди по x показує замах (на половині захисника). */
  x: number;
  /** Коли з'явилась і коли очікується контакт (абсолютний час). */
  at: number;
  hitAt: number;
}

export class World {
  readonly players: [PlayerState, PlayerState];
  readonly shuttle: ShuttleState = createShuttle();
  readonly assist: [PlayerAssist, PlayerAssist] = [
    { autoReturn: false, autoTiming: false, autoSplit: false },
    { autoReturn: false, autoTiming: false, autoSplit: false },
  ];
  lastHitter: Side | null = null;
  /**
   * Перед подачею гравці стоять нерухомо у своїх полях подачі (за правилами BWF ноги
   * не рухаються й не торкаються ліній до удару). Рух стіка подавальника лише цілить.
   */
  confine: [Box | null, Box | null] = [null, null];
  /** Чи поточний політ — це подача (для правил). */
  serveInFlight = false;
  /**
   * Траєкторія поточного польоту, порахована один раз при ударі (той самий інтегратор, тож збігається з грою).
   * samples[k] — позиція в момент pathT0 + k·SIM_DT.
   */
  private path: Vec3[] = [];
  private pathT0 = 0;
  /** Чи асист уже зробив split-step у цьому польоті. */
  private splitDone: [boolean, boolean] = [false, false];

  /** Підказки напрямку смешу кожного гравця (див. TELL); скидаються з кожним новим польотом. */
  tell: [SmashTell | null, SmashTell | null] = [null, null];

  constructor({ stamina = false } = {}) {
    this.players = [createPlayer(1, stamina), createPlayer(-1, stamina)];
  }

  private cachePath(from: Vec3, vel: Vec3): void {
    this.tell = [null, null];
    this.path = predictFlight(from, vel).samples;
    this.pathT0 = this.time;
    this.splitDone = [false, false];
    this.trail = [[], []];
    this.players.forEach((p, i) => this.trail[i].push(bodySnapshot(p)));
  }

  /**
   * Де був кожен гравець у кожен крок поточного польоту: trail[i][k] — у момент pathT0 + k·SIM_DT,
   * як samples. Ідеальний таймінг рахується відносно того, де гравець справді стояв, коли волан пролітав.
   */
  private trail: [ReachState[], ReachState[]] = [[], []];

  /**
   * Асист split-step: поки волан летить до суперника, щокроку оцінюємо момент його удару
   * і стрибаємо так, щоб приземлитися саме тоді.
   */
  private autoSplitStep(i: 0 | 1): void {
    const p = this.players[i];
    if (!this.assist[i].autoSplit || this.splitDone[i]) return;
    if (this.shuttle.phase !== 'flight' || this.lastHitter !== p.side) return;
    if (p.swing && p.swing.phase !== 'recover') return;
    const oi = i === 0 ? 1 : 0;
    const opp = this.players[oi];
    const released = opp.swing && opp.swing.swingAt !== null ? this.idealTime[oi] : null;
    const t = released ?? this.estimateReturnTime(opp.side);
    if (t !== null && this.time >= t - SPLIT_AIR && requestSplit(p)) this.splitDone[i] = true;
  }

  /**
   * Приблизно коли суперник відіб'є: посередині між входом волана в його зону досяжності
   * і найзручнішою для нього точкою (з його поточної позиції — суперник ще рухатиметься назустріч).
   * Якщо недосяжно — незадовго до приземлення.
   */
  private estimateReturnTime(receiver: Side): number | null {
    const r = this.playerOf(receiver);
    let best: { k: number; err: number } | null = null;
    let first: number | null = null;
    for (let k = 0; k < this.path.length; k++) {
      const p = this.path[k];
      if (p.y * receiver <= 0 || !inReach(r, p)) continue;
      first ??= k;
      const err = positionError(receiver, r.pos, r.z, p);
      if (!best || err < best.err - 1e-9) best = { k, err };
    }
    if (best && first !== null) return this.pathT0 + ((first + best.k) / 2) * SIM_DT;
    return this.path.length ? this.pathT0 + (this.path.length - 12) * SIM_DT : null;
  }

  /** Решта траєкторії поточного польоту: [час, позиція]. Порожньо, якщо волан не летить. */
  futurePath(horizon = Infinity): { t: number; pos: Vec3 }[] {
    if (this.shuttle.phase !== 'flight') return [];
    const k0 = Math.max(0, Math.round((this.time - this.pathT0) / SIM_DT));
    const out: { t: number; pos: Vec3 }[] = [];
    for (let k = k0; k < this.path.length; k++) {
      const t = this.pathT0 + k * SIM_DT;
      if (t > this.time + horizon) break;
      out.push({ t, pos: this.path[k] });
    }
    return out;
  }
  /** Хто подає (гравець тримає волан у руці) — null, якщо волан у грі. */
  server: Side | null = null;
  time = 0;
  events: WorldEvent[] = [];
  rand: () => number = Math.random;

  /** Ідеальний момент контакту для поточного замаху кожного гравця (абсолютний час). */
  private idealTime: [number | null, number | null] = [null, null];
  /** `idealContactTime` на початку кроку, поки гравець заряджає (див. step). */
  private seenIdeal: [number | null, number | null] = [null, null];

  playerOf(side: Side): PlayerState {
    return side === 1 ? this.players[0] : this.players[1];
  }

  /** Запустити волан напряму (робот-подавальник, тести). */
  launch(from: Vec3, vel: Vec3, hitter: Side): void {
    launchShuttle(this.shuttle, from, vel);
    this.cachePath(from, vel);
    this.lastHitter = hitter;
    this.server = null;
    this.serveInFlight = false;
  }

  /** Дати волан гравцю для подачі. */
  giveServe(side: Side): void {
    this.tell = [null, null];
    this.server = side;
    this.shuttle.phase = 'idle';
    this.lastHitter = null;
    for (const p of this.players) {
      p.base = defaultBase(p.side);
      if (p.fatigue !== null) p.fatigue *= STAMINA.fatigueRetainedBetweenPoints;
    }
  }

  /** Де волан, коли гравець тримає його для подачі. */
  serveHoldPoint(side: Side): Vec3 {
    const p = this.playerOf(side);
    return { x: p.pos.x + side * 0.15, y: p.pos.y - side * 0.35, z: 1.0 };
  }

  step(inputs: [PlayerInput | null, PlayerInput | null]): void {
    this.time += SIM_DT;
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const input = inputs[i] ?? emptyInput();
      const box = this.confine[i];
      if (!box) this.autoSplitStep(i as 0 | 1);
      const held = box ? { x: p.pos.x, y: p.pos.y } : null;
      // Ідеал, який було видно, коли гравець вирішував відпустити (до кроку тіла). У випаді тіло за
      // крок ще просувається, і найкраща точка може перескочити з раннього високого волана на пізній
      // низький — тоді вчасний відпуск оцінило б як «рано» на ~0.3 с, і удар ставав рамкою.
      this.seenIdeal[i] = p.swing?.phase === 'charge' && p.swing.swingAt === null ? this.idealContactTime(p) : null;
      // До подачі ноги стоять: ні кроків, ні стрибка/випаду.
      stepPlayer(p, box ? { ...input, move: { x: 0, y: 0 }, explosive: false, explosivePressed: false, lungePressed: false } : input, this.assist[i], SIM_DT, this.shuttle.phase === 'flight');
      if (box && held) {
        const m = 0.3; // з запасом на ширину стопи — не стояти на лінії
        p.pos.x = Math.min(box.xMax - m, Math.max(box.xMin + m, held.x));
        p.pos.y = Math.min(box.yMax - m, Math.max(box.yMin + m, held.y));
        p.prevPos = { ...p.pos };
        p.vel = { x: 0, y: 0 };
        p.z = 0;
        p.prevZ = 0;
        p.mode = 'ground';
      }
      if (this.shuttle.phase === 'flight') this.trail[i].push(bodySnapshot(p));
      this.stepPlayerSwing(i as 0 | 1, input);
      this.updateTell(i as 0 | 1, input);
    }

    if (this.server !== null) {
      const hold = this.serveHoldPoint(this.server);
      this.shuttle.pos = hold;
      this.shuttle.prevPos = clone(hold);
    } else {
      const was = this.shuttle.phase;
      stepShuttle(this.shuttle);
      if (was === 'flight' && this.shuttle.phase === 'landed') this.emitLanding();
    }

    for (let i = 0; i < 2; i++) this.tryContact(i as 0 | 1, inputs[i] ?? emptyInput());
  }

  private stepPlayerSwing(i: 0 | 1, input: PlayerInput): void {
    const p = this.players[i];
    const before = p.swing;
    const phaseBefore = p.swing?.phase;
    const r = stepSwing(p.swing, input, this.time);
    p.swing = r.swing;
    const lead = SWING.windowEnd + (p.swing?.deception ? SWING.deceptionDelay : 0) + SIM_DT;
    // Запасний пізній випад: замах уже почався, а ранній не спрацював (короткий тап).
    if (phaseBefore === 'charge' && p.swing?.phase === 'swing') this.autoLunge(i, lead, lead);
    // Ранній: під час заряду, щоб стопа стала в момент контакту.
    else if (p.swing?.phase === 'charge') this.autoLunge(i, AUTO_LUNGE.lead, AUTO_LUNGE.lead + lead);
    if (r.event === 'start' && p.swing) {
      this.events.push({ type: 'swing', side: p.side });
    }
    if (p.swing?.phase === 'charge' || (phaseBefore === 'charge' && p.swing?.phase === 'swing')) this.updateStroke(i);
    if (r.event === 'release' && p.swing) {
      this.idealTime[i] = this.seenIdeal[i] ?? this.idealContactTime(p);
      const ideal = this.idealTime[i];
      // Асист таймінгу: якщо відпустив зарано — замах чекає до ідеального моменту.
      if (this.assist[i].autoTiming && ideal !== null && ideal - 0.02 > this.time) p.swing.swingAt = ideal - 0.02;
    }
    if (r.event === 'whiff' && before) this.events.push({ type: 'whiff', side: p.side });
  }

  /**
   * Авто-випад: волан стоячи не дістати, а випадом — дістати. Тоді кнопка удару сама робить випад
   * до волана (як «running shot» в іграх і «racket first» у спорті: рука вже витягнута, стопа стає
   * в момент удару). Стартує, коли до контакту лишилося не більше `lead`; ціна — баланс і відновлення.
   */
  private autoLunge(i: 0 | 1, lead: number, horizon: number): void {
    const p = this.players[i];
    if (p.mode !== 'ground' && p.mode !== 'recover') return;
    const plan = this.lungePlan(i, horizon);
    if (plan?.dir && plan.t - this.time <= lead) startLunge(p, plan.dir);
  }

  /**
   * Коли (і в якому напрямку) випад дістане волан у межах `horizon`. Для гравця, що вже у випаді,
   * `dir` — null, а `t` — коли цей випад дістане. Null, якщо стоячи і так дістати або випад не допоможе.
   */
  private lungePlan(i: 0 | 1, horizon: number): { dir: { x: number; y: number } | null; t: number } | null {
    const p = this.players[i];
    if (!p.swing || this.server !== null || this.confine[i]) return null;
    if (this.shuttle.phase !== 'flight' || this.lastHitter === p.side) return null;
    const lunging = p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration === PLAYER.lungeRecover);
    if (!lunging && p.mode !== 'ground' && p.mode !== 'recover') return null;
    const win = this.futurePath(horizon).filter((c) => c.pos.y * p.side > 0);
    if (!win.length) return null;
    if (lunging) {
      const t = this.ghostReach(i, null, win);
      return t === null ? null : { dir: null, t };
    }
    if (win.some((c) => inReach(p, c.pos))) return null;
    // Напрямки — на точки вікна, вищі першими (брати волан якомога вище).
    const targets = [...win].sort((a, b) => b.pos.z - a.pos.z);
    for (let k = 0; k < targets.length; k += 3) {
      const dx = targets[k].pos.x - p.pos.x;
      const dy = targets[k].pos.y - p.pos.y;
      const d = Math.hypot(dx, dy);
      if (d < 1e-6 || -p.side * dy < -0.3 * d) continue; // назад не випадають
      const dir = { x: dx / d, y: dy / d };
      const t = this.ghostReach(i, dir, win);
      if (t !== null) return { dir, t };
    }
    return null;
  }

  /** Прогнати копію гравця (з новим випадом у `dir` або як є) і знайти, коли волан у досяжності. */
  private ghostReach(i: 0 | 1, dir: { x: number; y: number } | null, win: { t: number; pos: Vec3 }[]): number | null {
    const ghost = structuredClone(this.players[i]);
    ghost.swing = null;
    if (dir) startLunge(ghost, dir);
    // Новий випад: контакт до опори стопи — лише якщо пізніше вже не дістати.
    const plant = dir ? this.time + AUTO_LUNGE.plant : -Infinity;
    let first: number | null = null;
    let t = this.time;
    for (const c of win) {
      while (t < c.t - 1e-9) {
        stepPlayer(ghost, emptyInput(), this.assist[i]);
        t += SIM_DT;
      }
      if (!inReach(ghost, c.pos)) continue;
      first ??= c.t;
      if (c.t >= plant) return c.t;
    }
    return first;
  }

  /** Тип замаху з прогнозу: на якій висоті волан пройде через зону досяжності. */
  private updateStroke(i: 0 | 1): void {
    const p = this.players[i];
    const sw = p.swing;
    if (!sw) return;
    if (this.server === p.side) {
      sw.stroke = 'under';
      sw.forehand = true;
      return;
    }
    const ideal = this.best(p);
    if (ideal) {
      // S009: замах над головою чи знизу вже обрано (тип і сторона), коли кнопку відпущено або до
      // найзручнішої точки лишилось SIDE.lockBefore. Якщо контакт вийде збоку, бік вирішить він (tryContact).
      // Фіксація разова: інакше крок убік зсуває найзручнішу точку пізніше і знову «відкриває» вибір.
      if (sw.sided && sw.stroke !== 'side' && (sw.swingAt !== null || ideal.t - this.time <= SIDE.lockBefore)) sw.sideLocked = true;
      if (sw.sideLocked) return;
      sw.stroke = strokeFor(ideal.pos.z, p.z);
      // У випаді бік обрано на його старті: тіло їде до волана, і точка контакту «перетікає»
      // зі «збоку» в «знизу» чи через центр — ракетка не перескакує на інший бік посеред випаду.
      if (!(sw.sided && p.mode === 'lunge')) sw.forehand = strokeSide(sw.stroke, (ideal.pos.x - p.pos.x) * p.side, sw.forehand);
      sw.sided = true;
    }
  }

  /** Точки майбутнього польоту в зоні досяжності гравця (якщо він стоятиме на місці). */
  private reachablePath(p: PlayerState): { t: number; pos: Vec3 }[] {
    if (this.lastHitter === p.side) return [];
    return this.futurePath().filter((c) => c.pos.y * p.side > 0 && inReach(p, c.pos));
  }

  private best(p: PlayerState): { t: number; pos: Vec3 } | null {
    let best: { t: number; pos: Vec3; err: number } | null = null;
    for (const c of this.reachablePath(p)) {
      const err = positionError(p.side, p.pos, p.z, c.pos);
      if (!best || err < best.err - 1e-9) best = { ...c, err };
    }
    return best;
  }

  private idealContactPoint(p: PlayerState): Vec3 | null {
    return this.best(p)?.pos ?? null;
  }

  /**
   * Ідеальний момент для оцінки таймінгу: найзручніша точка всього польоту, включно з уже пройденою, —
   * для пройденої частини відносно того, де гравець тоді був, для майбутньої — звідки він зараз.
   * Якщо рахувати лише майбутнє, пізній відпуск завжди «Perfect»: найкраща точка, що лишилась, і є «зараз».
   * Назад дивимось лише на IDEAL_LOOKBACK: волан, що давно пролетів повз (над гравцем біля сітки), — не той удар.
   * Цим самим моментом AI вирішує, коли відпустити кнопку.
   */
  /**
   * Ідеальний момент, за яким World оцінить таймінг відпуску, зробленого зараз: стоячи — `idealSwingTime`;
   * стоячи не дістати — там, де дістане (вже почалий чи ще запланований) випад. Цим самим моментом
   * AI вирішує, коли відпустити кнопку.
   */
  idealContactTime(p: PlayerState): number | null {
    const i = this.players.indexOf(p) as 0 | 1;
    const lead = SWING.windowEnd + (p.swing?.deception ? SWING.deceptionDelay : 0) + SIM_DT;
    return this.idealSwingTime(p) ?? this.lungePlan(i, AUTO_LUNGE.lead + lead)?.t ?? null;
  }

  idealSwingTime(p: PlayerState): number | null {
    if (this.shuttle.phase !== 'flight' || this.lastHitter === p.side) return null;
    const trail = this.trail[p.side === 1 ? 0 : 1];
    const kNow = Math.round((this.time - this.pathT0) / SIM_DT);
    let best: { t: number; err: number } | null = null;
    for (let k = Math.max(0, kNow - Math.round(IDEAL_LOOKBACK / SIM_DT)); k < this.path.length; k++) {
      const pos = this.path[k];
      if (pos.y * p.side <= 0) continue;
      const body = k < trail.length ? trail[k] : p;
      if (!inReach(body, pos)) continue;
      const err = positionError(p.side, body.pos, body.z, pos);
      if (!best || err < best.err - 1e-9) best = { t: this.pathT0 + k * SIM_DT, err };
    }
    return best?.t ?? null;
  }

  private tryContact(i: 0 | 1, input: PlayerInput): void {
    const p = this.players[i];
    const sw = p.swing;
    if (!sw || sw.phase !== 'swing' || sw.contacted) return;
    const delay = sw.deception ? 0.08 : 0;
    if (sw.t < delay || sw.t > 0.16 + delay) return;

    let contact: Vec3;
    const serving = this.server === p.side;
    if (serving) {
      contact = this.serveHoldPoint(p.side);
    } else {
      const s = this.shuttle;
      if (s.phase !== 'flight' || this.lastHitter === p.side) return;
      if (s.pos.y * p.side <= 0) return; // ще не перелетів сітку
      if (!inReach(p, s.pos)) return;
      contact = clone(s.pos);
      if (strokeFor(contact.z, p.z) === 'side') {
        sw.stroke = 'side';
        // Бік удару збоку вирішує фактичний контакт; у мертвій зоні біля центру — підготовлений.
        sw.forehand = strokeSide('side', (contact.x - p.pos.x) * p.side, sw.forehand);
      }
    }

    sw.contacted = true;
    const ideal = this.idealTime[i];
    // Таймінг — від моменту відпуску (мах почався; з обманом — плюс затримка), а не від контакту:
    // ранній мах ловить волан пізніше у вікні, але ракетка вже на виході — це Early.
    const windowOpen = (sw.swingAt ?? this.time - sw.t) + delay;
    const timingError = serving ? 0 : ideal === null ? null : windowOpen - ideal;
    const v = this.shuttle.vel;
    const pressure = serving ? 0 : incomingPressure(Math.hypot(v.x, v.y, v.z));
    // Блокова стійка: М'який затиснуто ще до удару суперника — на атаку вікно таймінгу ширше.
    const stance = sw.family === 'soft' && sw.startedAt <= this.pathT0 && pressure >= DEFENCE.from;
    const graded = timingError === null ? null : stance ? timingError / TELL.stanceWiden : timingError;
    const tg = graded === null ? { grade: 'none' as const, factor: 0.7 } : gradeTiming(graded);
    const posErr = serving ? 0 : positionError(p.side, p.pos, p.z, contact);
    // Готовність: хто прибіг в останню мить, б'є слабше (подача — завжди готовий).
    const ready = serving ? 1 : readiness(p);
    const quality = contactQuality(tg.factor, posErr, p.balance, pressureFactor(pressure, sw.family, tg.grade)) * READINESS.quality[readinessTier(ready)];

    const ctx: ContactContext = {
      side: p.side,
      family: sw.family,
      power: sw.power,
      slice: input.slice,
      deception: sw.deception,
      // Після підказки смешу приціл зафіксовано; з обманом — вільний (підказка могла бути підробною).
      aim: this.tell[i] && !sw.deception ? this.tell[i].aim : input.move,
      contact,
      body: p.pos,
      airborne: p.mode === 'jump',
      serving,
      quality,
      pressure,
      readiness: ready,
    };
    const shot = resolveShot(ctx);
    if (shot === 'smash-jump') spendStamina(p, STAMINA.jumpSmashCost);
    const intended = ready >= READINESS.full ? shot : resolveShot({ ...ctx, readiness: 1 });
    const plan = planShot(shot, ctx, this.rand);
    const sol = solvePlan(plan, contact, p.side);
    // Неточний контрдрайв: ранній летить вище й довше, пізній — нижче, у сітку.
    if (shot === 'drive' && defending(ctx)) sol.vel = tiltLaunch(sol.vel, counterTilt(timingError, tg.grade));
    this.server = null;
    this.serveInFlight = serving;
    launchShuttle(this.shuttle, contact, sol.vel);
    this.cachePath(contact, sol.vel);
    this.lastHitter = p.side;
    startShotRecovery(p, strokeFor(contact.z, p.mode === 'jump' ? 0.3 : 0) === 'overhead');
    const pred = { landing: this.path.length ? this.path[this.path.length - 1] : null };
    p.base = baseAfter(shot, pred.landing, p.side);
    this.events.push({
      type: 'contact',
      side: p.side,
      shot,
      family: sw.family,
      plan,
      quality,
      timing: tg.grade,
      timingError,
      positionError: posErr,
      balance: p.balance,
      readiness: ready,
      intended,
      pressure,
      power: sw.power,
      speed: sol.speed,
      contact,
      predictedLanding: pred.landing,
    });
  }

  /** Зафіксувати підказку смешу, коли до контакту лишилось TELL.lead. */
  private updateTell(i: 0 | 1, input: PlayerInput): void {
    const p = this.players[i];
    const sw = p.swing;
    if (this.tell[i] || !sw || sw.family !== 'power' || sw.contacted || sw.phase === 'recover') return;
    if (this.server !== null || this.shuttle.phase !== 'flight' || this.lastHitter === p.side) return;
    if (sw.stroke !== 'overhead') return;
    const ideal = this.idealSwingTime(p);
    if (ideal === null || ideal - this.time > TELL.lead) return;
    const point = this.idealContactPoint(p) ?? this.shuttle.pos;
    const aim = { ...(input.aimIntent ?? input.move) };
    this.tell[i] = { side: p.side, aim, x: aimedX(aim.x, point.x), at: this.time, hitAt: ideal };
  }

  private emitLanding(): void {
    const s = this.shuttle;
    const pos = s.landing ?? s.pos;
    const hitter = this.lastHitter;
    const inOpp = hitter !== null && !s.hitNet && pos.y * hitter < 0 && inSinglesCourt(pos.x, pos.y);
    this.events.push({ type: 'land', pos: clone(pos), hitNet: s.hitNet, lastHitter: hitter, in: inOpp });
  }

  drainEvents(): WorldEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
