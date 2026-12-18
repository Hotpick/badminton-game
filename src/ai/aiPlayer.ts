import { Controller, PlayerInput, ShotFamily, emptyInput } from '../input/types';
import { COURT, SIM_DT, inSinglesCourt, netHeightAt } from '../sim/constants';
import { PlayerState, Side, inReach, maxSpeedIn } from '../sim/player';
import { ATTACK_LIFT, DEFENCE, incomingPressure, netShotDrop, positionError, strokeFor, zoneOf } from '../sim/shots';
import { SWING } from '../sim/swing';
import type { Vec3 } from '../sim/vec3';
import type { World } from '../sim/world';

/**
 * AI-суперник. Грає тими самими «кнопками», що й людина (Controller), без асистів:
 * сам вирішує, куди бігти, коли зробити split-step, коли відпустити замах і куди бити.
 * Помилки — природні: запізніла реакція, неточне прочитання траєкторії, розкид таймінгу.
 */

export type AiLevelId = 'easy' | 'medium' | 'hard';

export interface AiLevel {
  id: AiLevelId;
  name: string;
  /** Затримка, перш ніж AI «прочитає» удар суперника, с. */
  reaction: number;
  /** Розкид моменту відпуску замаху (σ), с. */
  timingSigma: number;
  /** Похибка оцінки точки перехоплення на старті (σ), м; зменшується, поки волан наближається. */
  readError: number;
  /** Частка максимальної швидкості руху. */
  speed: number;
  /** Ймовірність зробити split-step і його розкид (σ), с. */
  splitChance: number;
  splitSigma: number;
  /** 0..1 — наскільки удар обирається тактично (решта — випадково). */
  tactics: number;
  /** Наскільки близько до ліній цілиться (0..1). */
  aimToLines: number;
  /** Не бити волан, що летить в аут далі за цю відстань від лінії, м (Infinity — б'є все). */
  lineMargin: number;
  /** Схильність до атаки (смеші, добивання). */
  aggression: number;
  /** Ймовірності стрибка на смеш, slice та обману. */
  jumpSmash: number;
  slice: number;
  deception: number;
  /**
   * Кара за позицію (docs/specs/S001-court-positioning.md §3.5): вага плаского удару за спину суперника,
   * що стоїть попереду своєї бази (атакуючий кліар, атакуючий ліфт, драйв).
   */
  punish: number;
  /** Ймовірність зіграти «проти ходу» — у кут, протилежний тому, куди суперник біжить. */
  wrongFoot: number;
  /** Дисципліна повернення: скільки чекає після свого удару, перш ніж іти на базу (с), і похибка бази (σ, м). */
  returnDelay: number;
  returnError: number;
}

export const AI_LEVELS: Record<AiLevelId, AiLevel> = {
  easy: { id: 'easy', name: 'Легкий', reaction: 0.3, timingSigma: 0.065, readError: 0.45, speed: 0.78, splitChance: 0.2, splitSigma: 0.12, tactics: 0.35, aimToLines: 0.45, lineMargin: 0.6, aggression: 0.3, jumpSmash: 0, slice: 0, deception: 0, punish: 0.15, wrongFoot: 0, returnDelay: 0.35, returnError: 0.5 },
  medium: { id: 'medium', name: 'Середній', reaction: 0.22, timingSigma: 0.04, readError: 0.25, speed: 0.9, splitChance: 0.6, splitSigma: 0.07, tactics: 0.65, aimToLines: 0.65, lineMargin: 0.3, aggression: 0.6, jumpSmash: 0.1, slice: 0.1, deception: 0.05, punish: 0.6, wrongFoot: 0, returnDelay: 0.1, returnError: 0.2 },
  hard: { id: 'hard', name: 'Важкий', reaction: 0.15, timingSigma: 0.022, readError: 0.1, speed: 1, splitChance: 0.95, splitSigma: 0.035, tactics: 0.9, aimToLines: 0.8, lineMargin: 0.12, aggression: 1, jumpSmash: 0.3, slice: 0.3, deception: 0.15, punish: 0.9, wrongFoot: 0.6, returnDelay: 0, returnError: 0 },
};

/** Рішення про удар. aim — у світових координатах: x — убік, y > 0 — глибше (до задньої лінії суперника). */
interface ShotChoice {
  family: ShotFamily;
  power: number;
  aimX: number;
  depth: number;
  slice: boolean;
  deception: boolean;
  jump: boolean;
  /** Куди «показує» замах смешу (World.tell): з обманом — підробний бік, інакше — справжній приціл. */
  showX: number;
}

interface Plan {
  /** Запланована точка контакту і час. */
  contact: Vec3;
  hitAt: number;
  stand: { x: number; y: number };
  /** Похибка прочитання (зменшується з часом). */
  readErr: { x: number; y: number };
  readT0: number;
  choice: ShotChoice | null;
  /** Зсув моменту відпуску від ідеального (додатний — раніше). */
  releaseOffset: number;
  leave: boolean;
  /** Брати випадом із `stand` (точка старту випаду), а не підходити впритул. */
  lunge: boolean;
}

/**
 * Волан нижче верху сітки в передній зоні беруть випадом, а не підбігаючи впритул: гравець зупиняється
 * за `launch` м від точки контакту і робить випад за `lead` с до удару. Випад несе тіло ≈ 1.1 м,
 * тож у момент контакту воно ≈ 0.8 м від волана (ідеал `positionError` — 0.75 м) і ≈ 1 м від сітки.
 */
/** За скільки до контакту AI обирає удар: досить пізно, щоб бачити, чи суперник повернувся на базу, і раніше за найдовший набір сили, с. */
const CHOOSE_LEAD = SWING.chargeFull + 0.15;

/**
 * Наскільки суперник не на позиції в момент нашого удару: 0 — на базі або глибше, 1 — далеко попереду
 * неї (чи взагалі біля сітки). Позицію прогнозуємо на `lead` с уперед з поточної швидкості (не далі 0.5 с).
 */
export function outOfPosition(opp: Pick<PlayerState, 'pos' | 'vel' | 'base'>, lead: number): number {
  const t = Math.min(Math.max(lead, 0), 0.5);
  const depth = Math.abs(opp.pos.y + opp.vel.y * t);
  if (depth < 2.4) return 1;
  const ahead = Math.abs(opp.base.y) - depth;
  return Math.max(0, Math.min(1, (ahead - 0.4) / 0.8));
}

export const AI_LUNGE = {
  lead: 0.22,
  launch: 2.0,
  /** Не вище цього (м) — інакше крок до сітки й удар зверху (добивання, push). */
  maxZ: 1.55,
  /** Передня зона: ближче до сітки, ніж лінія короткої подачі (1.98 м). */
  maxY: 2.0,
  /** Найближча до сітки точка, куди AI йде стати (м); ракетка дістає ще ~1.35 м уперед. */
  netStand: 0.7,
} as const;

function gauss(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Найзручніша точка траєкторії для гравця з поточної позиції (так рахує ідеальний таймінг World). */
export function bestContact(world: World, p: PlayerState): { t: number; pos: Vec3 } | null {
  let best: { t: number; pos: Vec3; err: number } | null = null;
  for (const c of world.futurePath()) {
    if (c.pos.y * p.side <= 0 || !inReach(p, c.pos)) continue;
    const err = positionError(p.side, p.pos, p.z, c.pos);
    if (!best || err < best.err - 1e-9) best = { ...c, err };
  }
  return best;
}

export class AiPlayer implements Controller {
  readonly label: string;
  private plan: Plan | null = null;
  private replanIn = 0;
  private holding: ShotFamily | null = null;
  private serveWait = 0;
  private serveDelay = 1;
  private splitAt: number | null = null;
  private splitDone = false;
  private lastLaunch = -1;
  /**
   * Показ у навчанні (S008): яку кнопку натиснути і чи стрибати на смеш. null — звичайна гра;
   * тоді вибір і послідовність випадкових чисел ті самі, що без цього поля.
   */
  force: { family?: ShotFamily; jump?: boolean; slice?: boolean; deceive?: boolean } | null = null;

  constructor(
    private readonly world: World,
    private readonly side: Side,
    readonly level: AiLevel = AI_LEVELS.medium,
    private readonly rand: () => number = Math.random,
  ) {
    this.label = `AI · ${level.name}`;
    const i = side === 1 ? 0 : 1;
    // AI грає без асистів.
    Object.assign(world.assist[i], { autoTiming: false, autoReturn: false, autoSplit: false });
  }

  /** База — спільна з людиною: її ставить World після власного удару (`baseAfter`). */
  private get base(): { x: number; y: number } {
    const b = this.me.base;
    return { x: b.x + this.baseError.x, y: b.y + this.baseError.y };
  }
  /** Похибка бази після свого удару (`returnError`): слабший AI стає «приблизно туди». */
  private baseError = { x: 0, y: 0 };

  private get me(): PlayerState {
    return this.world.playerOf(this.side);
  }

  private get opp(): PlayerState {
    return this.world.playerOf(-this.side as Side);
  }

  poll(): PlayerInput {
    const w = this.world;
    const input = emptyInput();
    const me = this.me;

    // Новий політ волана — скинути рішення.
    const launchKey = w.shuttle.phase === 'flight' ? Math.round((w.time - w.shuttle.flightTime) * 1000) : -1;
    if (launchKey !== this.lastLaunch) {
      this.lastLaunch = launchKey;
      this.plan = null;
      this.splitAt = null;
      this.splitDone = false;
      if (w.shuttle.phase === 'flight' && w.lastHitter === this.side) {
        const e = this.level.returnError;
        this.baseError = { x: gauss(this.rand) * e, y: gauss(this.rand) * e * 0.6 };
      }
    }

    if (w.server === this.side) return this.serve(input);
    this.serveWait = 0;

    const s = w.shuttle;
    const incoming = s.phase === 'flight' && w.lastHitter !== null && w.lastHitter !== this.side && w.server === null;

    if (!incoming) {
      this.releaseIfHolding();
      if (s.phase === 'flight' && w.lastHitter === this.side) this.splitStep(input);
      // Читання смешу: замах суперника показує бік — тактичний AI зсувається туди ще до удару
      // (і помиляється, якщо показ був обманом).
      const tell = w.tell[this.side === 1 ? 1 : 0];
      const lean = tell ? Math.max(-0.7, Math.min(0.7, tell.x * 0.35 * this.level.tactics)) : 0;
      // Дисципліна: слабший AI ще мить милується своїм ударом, перш ніж повертатися.
      const own = s.phase === 'flight' && w.lastHitter === this.side;
      if (own && !tell && s.flightTime < this.level.returnDelay) return input;
      this.moveTo(input, { x: this.base.x + lean, y: this.base.y }, tell ? 1 : 0.85);
      return input;
    }

    // Реакція: перші мить AI ще не «прочитав» удар — тримає позицію.
    if (s.flightTime < this.level.reaction) return input;

    // Під час замаху план не змінюємо — лише доводимо удар.
    const committed = !!me.swing && me.swing.phase !== 'recover' && !!this.plan;
    if (!committed && (!this.plan || --this.replanIn <= 0)) {
      this.makePlan();
      this.replanIn = 6;
    }
    const plan = this.plan;
    if (!plan || plan.leave) {
      this.releaseIfHolding();
      this.moveTo(input, this.base, 0.6);
      return input;
    }

    const now = w.time;
    const left = plan.hitAt - now;
    const dist = Math.hypot(plan.stand.x - me.pos.x, plan.stand.y - me.pos.y);

    // Удар: вибір — незадовго до набору сили (щоб бачити, чи суперник уже повернувся на базу),
    // натиск заздалегідь (набір сили), відпуск — у розрахований момент.
    if (!plan.choice && left <= CHOOSE_LEAD) plan.choice = this.chooseShot(plan.contact, this.incomingSpeed(plan.hitAt), left);
    const c = plan.choice;
    const chargeTime = c ? Math.max(0.08, c.power * SWING.chargeFull) : 0;
    // Заряд прив'язує до місця: заряджати, лише коли вже під воланом; запізнився — слабший удар.
    const set = dist < 0.45 || left <= 0.14;
    if (c && !this.holding && !me.swing && left <= chargeTime + 0.04 && set) {
      this.holding = c.family;
      input.shotPressed = c.family;
    }

    // Запланований випад біля сітки: стартуємо за AI_LUNGE.lead до контакту в бік волана.
    if (plan.lunge && me.mode === 'ground' && left <= AI_LUNGE.lead && left > 0.06 && !inReach(me, plan.contact)) {
      const dx = plan.contact.x - me.pos.x;
      const dy = plan.contact.y - me.pos.y;
      const d = Math.max(Math.hypot(dx, dy), 1e-6);
      input.lungePressed = true;
      input.move = { x: dx / d, y: dy / d };
    } else if (plan.lunge && me.mode !== 'ground') {
      // У випаді рух не керується; після нього — не бігти далі до сітки.
    } else if (me.mode === 'ground' && !plan.lunge && dist > 0.55 && dist < 1.6 && left < 0.32 && left > 0.1 && plan.contact.z < 1.7) {
      input.lungePressed = true;
      const d = Math.max(dist, 1e-6);
      input.move = { x: (plan.stand.x - me.pos.x) / d, y: (plan.stand.y - me.pos.y) / d };
    } else if (c?.jump && me.mode === 'ground' && dist < 0.35 && left < 0.34 && left > 0.26) {
      input.explosivePressed = true;
      input.explosive = true;
    } else {
      this.moveTo(input, plan.stand, 1);
    }

    if (!c) return input;
    if (this.holding && me.swing?.phase === 'charge' && me.swing.swingAt === null) {
      // Той самий ідеальний момент, за яким World оцінює таймінг (з урахуванням уже пройденого шляху).
      const delay = c.deception ? SWING.deceptionDelay : 0;
      // Біля сітки у випаді чи за застарілого плану `plan.hitAt` буває раніший за цей момент —
      // тоді відпуск виходив на ~0.25 с зарано, і удар ставав рамкою.
      const ideal = w.idealContactTime(me) ?? plan.hitAt;
      const lateBail = now > ideal + 0.12;
      // Відпуск, поданий зараз, World зареєструє на наступному кроці.
      if (now + SIM_DT >= ideal - delay - plan.releaseOffset || lateBail) {
        this.holding = null; // відпуск
      }
    }
    if (this.holding) input.shot[this.holding] = true;
    // Обман World читає в момент відпуску, тож тримаємо його весь замах (не лише у вікні контакту).
    input.deception = c.deception;
    input.aimIntent = { x: c.showX, y: this.aimVector(c).y };

    // Приціл і модифікатори — лише у вікні контакту (World читає їх у момент удару),
    // інакше «стік прицілу» потягнув би гравця вбік від волана.
    if (me.swing && me.swing.phase === 'swing') {
      input.move = this.aimVector(c);
      input.slice = c.slice;
    }
    // Показ у навчанні: slice тримаємо весь замах (як обман), щоб World точно прочитав його в момент контакту.
    if (this.force?.slice) input.slice = c.slice;
    return input;
  }

  private releaseIfHolding(): void {
    this.holding = null;
  }

  /** Подача: пауза, вибір подачі, короткий набір сили і відпуск. */
  private serve(input: PlayerInput): PlayerInput {
    const me = this.me;
    this.serveWait += SIM_DT;
    if (this.serveWait < SIM_DT * 1.5) this.serveDelay = 0.8 + this.rand() * 0.7;
    if (!this.holding && !me.swing && this.serveWait > this.serveDelay) {
      const r = this.rand();
      const hard = this.level.tactics;
      const fam: ShotFamily = this.force?.family ?? (r < 0.62 ? 'soft' : r < 0.62 + 0.38 * (1 - 0.3 * hard) ? 'high' : 'power');
      this.holding = fam;
      input.shotPressed = fam;
      this.plan = null;
      this.serveChoice = { family: fam, power: fam === 'soft' ? 0.15 + this.rand() * 0.3 : 0.8, aimX: (this.rand() * 2 - 1) * 0.6, depth: 0, slice: false, deception: false, jump: false, showX: 0 };
    }
    if (this.holding && me.swing?.phase === 'charge') {
      const c = this.serveChoice!;
      if (me.swing.power >= c.power) this.holding = null;
    }
    if (this.holding) input.shot[this.holding] = true;
    if (me.swing && this.serveChoice) input.move = { x: this.serveChoice.aimX, y: 0 };
    return input;
  }
  private serveChoice: ShotChoice | null = null;

  /** Split-step: приземлитися в момент удару суперника. */
  private splitStep(input: PlayerInput): void {
    const me = this.me;
    if (this.splitDone || me.mode !== 'ground' || (me.swing && me.swing.phase !== 'recover')) return;
    if (this.splitAt === null) {
      if (this.rand() > this.level.splitChance) {
        this.splitDone = true;
        return;
      }
      const est = bestContact(this.world, this.opp);
      const path = this.world.futurePath();
      const t = est ? est.t : path.length ? path[path.length - 1].t - 0.1 : null;
      if (t === null) return;
      this.splitAt = t - 0.2 + gauss(this.rand) * this.level.splitSigma;
    }
    if (this.world.time >= this.splitAt) {
      input.splitPressed = true;
      this.splitDone = true;
    }
  }

  /** Обрати точку перехоплення: найраніша досяжна на зручній висоті (сильніші — вище, для атаки). */
  private makePlan(): void {
    const w = this.world;
    const me = this.me;
    const path = w.futurePath();
    if (!path.length) {
      this.plan = null;
      return;
    }
    const now = w.time;
    const prev = this.plan;
    const land = path[path.length - 1].pos;

    // Аут? Сильний AI пропускає, слабкий — частіше б'є все.
    const margin = this.outMargin(land);
    const leave = margin > this.level.lineMargin;

    const readErr = prev?.readErr ?? { x: gauss(this.rand) * this.level.readError, y: gauss(this.rand) * this.level.readError };
    const readT0 = prev?.readT0 ?? now;
    const total = Math.max(0.2, path[path.length - 1].t - readT0);

    const rs = this.side; // ракетка з боку +x для P1, −x для P2
    // Вища точка — атакувальніший удар. Навіть обережний AI намагається брати високий волан над головою
    // (≥ 2.0 м — інакше смеш неможливий), агресивний — ще вище.
    const prefZ = 2.15 + 0.4 * this.level.aggression;
    type Cand = { score: number; contact: Vec3; t: number; stand: { x: number; y: number }; lunge: boolean };
    let best: Cand | null = null;
    let lastResort: Cand | null = null;
    for (let k = 0; k < path.length; k += 2) {
      const { t, pos: p } = path[k];
      if (p.y * this.side < 0.05 || p.z < 0.12 || p.z > 2.85) continue;
      const left = t - now;
      if (left < 0.05) continue;
      const overhead = p.z >= 2.0;
      const d = overhead ? 0.4 : 0.75;
      // Форхенд чи бекхенд: з боку ракетки, якщо волан не надто далеко в інший бік.
      const hand = overhead || (p.x - me.pos.x) * rs > -0.5 ? rs : -rs;
      // Стати збоку від точки контакту і трохи позаду неї.
      let stand = { x: p.x - hand * d * 0.8, y: p.y + this.side * d * 0.6 };
      // Низький волан біля сітки — точка старту випаду на лінії «волан → гравець» (з нахилом назад).
      const lunge = p.z < AI_LUNGE.maxZ && p.y * this.side < AI_LUNGE.maxY && !inReach(me, p);
      if (lunge) {
        let ux = me.pos.x - p.x;
        let uy = (me.pos.y - p.y) * this.side;
        const n = Math.max(Math.hypot(ux, uy), 1e-6);
        ux /= n;
        uy = Math.max(uy / n, 0.45);
        const m = Math.hypot(ux, uy);
        const back = Math.min(AI_LUNGE.launch, n);
        // Уже ближче, ніж точка старту, — лишитися на місці й випадати звідси.
        stand = n <= AI_LUNGE.launch ? { x: me.pos.x, y: me.pos.y } : { x: p.x + (ux / m) * back, y: p.y + this.side * (uy / m) * back };
      }
      // До сітки впритул не підходять: тіло ≥ AI_LUNGE.netStand від неї — дотягуємось рукою (або у випаді).
      if (stand.y * this.side < AI_LUNGE.netStand) stand.y = this.side * AI_LUNGE.netStand;
      // Похибка прочитання: зменшується, коли волан ближче.
      const fade = Math.max(0, Math.min(1, left / total));
      stand.x += readErr.x * fade;
      stand.y += readErr.y * fade;
      const dx = stand.x - me.pos.x;
      const dy = stand.y - me.pos.y;
      const dist = Math.hypot(dx, dy);
      const vmax = dist > 1e-6 ? maxSpeedIn(me, { x: dx / dist, y: dy / dist }) * this.level.speed : 1;
      // Уже на місці — встигаємо; інакше час бігу + розгін/гальмування.
      let need = dist < 0.2 ? 0 : dist / vmax + 0.18;
      // Випад стартує за AI_LUNGE.lead до контакту; добігти до точки старту можна й трохи пізніше — тоді
      // випад довший (бонус швидкості розбігу).
      if (lunge) need += AI_LUNGE.lead - 0.2;
      // Волан і так пролетить у зоні досяжності — можна відбити з місця (захист від смешу в тіло).
      const fromHere = inReach(me, p);
      if (fromHere && need > left) {
        need = 0;
        stand.x = me.pos.x;
        stand.y = me.pos.y;
      }
      const cand: Cand = { score: fromHere && left < 0.35 ? 0.3 : 0, contact: p, t, stand, lunge };
      // Випад додає ~1 м досяжності для низьких воланів (запланований уже врахований у точці старту).
      const lungeBonus = p.z < 1.7 && !lunge ? 0.25 : 0;
      if (need > left + lungeBonus || (p.z < 0.3 && dist > 0.4 && left > 0.5)) {
        lastResort = cand;
        continue;
      }
      // Чим ближче до бажаної висоти і чим раніше — тим краще.
      cand.score += -Math.abs(p.z - prefZ) - 0.35 * left;
      if (!best || cand.score > best.score) best = cand;
    }
    const pick = best ?? lastResort;
    if (!pick) {
      this.plan = null;
      return;
    }
    const sameTarget = prev && Math.abs(prev.hitAt - pick.t) < 0.25;
    this.plan = {
      contact: pick.contact,
      hitAt: pick.t,
      stand: pick.stand,
      readErr,
      readT0,
      choice: sameTarget ? prev!.choice : null,
      releaseOffset: prev?.releaseOffset ?? -gauss(this.rand) * this.level.timingSigma + 0.005,
      leave,
      lunge: pick.lunge,
    };
  }

  /** Наскільки далеко за лінією (м); ≤ 0 — у полі. */
  private outMargin(land: Vec3): number {
    if (land.y * this.side <= 0) return -1;
    if (inSinglesCourt(land.x, land.y)) return -1;
    const dx = Math.max(0, Math.abs(land.x) - COURT.singlesHalfWidth);
    const dy = Math.max(0, Math.abs(land.y) - COURT.halfLength);
    return Math.max(dx, dy);
  }

  /** Тактичний вибір удару за висотою/зоною контакту і позицією суперника. */
  /** Швидкість волана в момент t за прогнозом польоту, м/с. */
  private incomingSpeed(t: number): number {
    const path = this.world.futurePath();
    for (let k = 1; k < path.length; k++) {
      if (path[k].t < t) continue;
      const a = path[k - 1];
      const b = path[k];
      const dt = b.t - a.t;
      return dt > 0 ? Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y, b.pos.z - a.pos.z) / dt : 0;
    }
    return 0;
  }

  private chooseShot(contact: Vec3, incoming = 0, lead = CHOOSE_LEAD): ShotChoice {
    const L = this.level;
    const opp = this.opp.pos;
    const out = outOfPosition(this.opp, lead);
    const oppDepth = Math.abs(opp.y);
    const oppDeep = oppDepth > 4.2;
    const oppFront = oppDepth < 2.8;
    const stroke = strokeFor(contact.z, 0);
    const zone = zoneOf(contact.y);
    const aboveNet = contact.z > netHeightAt(contact.x) + 0.15;
    const r = this.rand;

    // Куди: подалі від суперника; якщо він по центру — у випадковий бік.
    const awayX = Math.abs(opp.x) > 0.4 ? -Math.sign(opp.x) : r() < 0.5 ? -1 : 1;
    const tactical = r() < L.tactics;
    const sx = tactical ? awayX : r() < 0.5 ? -1 : 1;
    let aimX = sx * (0.35 + 0.65 * L.aimToLines) * (tactical ? 1 : r());
    // Проти ходу: суперник біжить убік — у протилежний кут.
    const runX = this.opp.vel.x;
    if (Math.abs(runX) > 1 && r() < L.wrongFoot) aimX = -Math.sign(runX) * (0.35 + 0.65 * L.aimToLines);

    type Opt = [ShotFamily, number];
    let opts: Opt[];
    const A = L.aggression;
    if (stroke === 'overhead') {
      if (zone === 'front' && aboveNet) opts = [['power', 0.8], ['soft', 0.2]];
      else if (zone === 'rear')
        // Над головою — передусім атака: смеш чи дроп, кліар — щоб відтіснити суперника біля сітки.
        opts = oppFront
          ? [['high', 0.45], ['soft', 0.15], ['power', 0.35 * A + 0.15]]
          : oppDeep
            ? [['soft', 0.45], ['power', 0.55 * A + 0.15], ['high', 0.15]]
            : [['high', 0.3], ['soft', 0.3], ['power', 0.5 * A + 0.15], ['flat', 0.1]];
      else opts = [['power', 0.6 * A + 0.3], ['soft', 0.3], ['high', 0.15]];
    } else if (stroke === 'side') {
      if (zone === 'front') opts = aboveNet ? [['power', 0.6 * A + 0.1], ['soft', 0.4], ['flat', 0.2]] : [['soft', 0.5], ['flat', 0.3], ['high', 0.2]];
      else if (zone === 'mid') opts = [['flat', 0.4], ['soft', 0.3], ['high', 0.3]];
      else opts = [['high', 0.6], ['flat', 0.4]];
    } else {
      if (zone === 'front') opts = oppDeep ? [['soft', 0.7], ['high', 0.3]] : oppFront ? [['high', 0.8], ['soft', 0.2]] : [['soft', 0.5], ['high', 0.5]];
      else opts = [['high', 0.75], ['soft', 0.25]];
    }
    // Драбина висоти: з-під сітки net shot пливе — тактичний AI частіше піднімає (S001 §3.7).
    if (tactical && zone === 'front' && stroke !== 'overhead') {
      const low = Math.min(1, netShotDrop(contact) / 0.8);
      opts = opts.map(([f, w]) => [f, f === 'soft' ? w * (1 - 0.7 * low) : w] as Opt);
    }
    // Кара за позицію: суперник попереду своєї бази — плаский за спину (атакуючий кліар чи ліфт, драйв).
    // Не з-над сітки (там добивання) і не з висоти push біля сітки.
    const flatGoesDeep = !(zone === 'front' && (stroke === 'overhead' ? aboveNet : contact.z >= ATTACK_LIFT.belowZ));
    // Лише в тактичному виборі: у випадковому всі опції важать однаково, і доданий удар не залежав би від `punish`.
    if (tactical && out > 0 && flatGoesDeep) opts.push(['flat', 1.2 * L.punish * out]);
    // Під тиском (смеш, kill): блок — надійно; контрдрайв (плаский) — ризик, що окупається лише при Perfect,
    // тож його частіше обирає точніший і агресивніший AI; лифт уже є серед базових варіантів.
    const pressure = incomingPressure(incoming);
    if (pressure > 0.3 && !(stroke === 'overhead' && zone === 'front')) opts.push(['soft', 1.6 * pressure]);
    if (pressure >= DEFENCE.from && stroke !== 'overhead' && zone !== 'front') opts.push(['flat', 1.2 * pressure * A]);
    if (!tactical) opts = opts.map(([f]) => [f, 1] as Opt);
    const sum = opts.reduce((a, [, w]) => a + w, 0);
    let x = r() * sum;
    let family = opts[0][0];
    for (const [f, w] of opts) {
      if ((x -= w) <= 0) {
        family = f;
        break;
      }
    }
    if (this.force?.family) family = this.force.family;

    let power = 0.8;
    let depth = 0;
    if (family === 'high') {
      power = 0.75 + 0.25 * r();
      depth = 0.6;
    } else if (family === 'soft') {
      // Повільний чи швидкий дроп: проти суперника, що стоїть глибоко, — повільний.
      power = stroke === 'overhead' ? (oppDeep ? 0.25 : 0.7) : 0.2 + 0.2 * r();
      depth = -0.4;
    } else if (family === 'power') {
      power = stroke === 'overhead' ? 0.7 + 0.3 * A : 0.8;
      depth = 0;
    } else {
      power = 0.7;
      // Кара за позицію — якомога глибше.
      depth = out > 0.3 && flatGoesDeep ? 0.6 : 0.3;
    }
    const overheadDrop = family === 'soft' && stroke === 'overhead';
    const smash = family === 'power' && stroke === 'overhead';
    // Обман: дроп із затримкою або смеш, чий замах показує інший бік (читання смешу, World.tell).
    const deception = this.forced('deceive', (family === 'soft' || smash) && r() < L.deception);
    const fakeX = Math.abs(aimX) >= 0.3 ? -aimX : r() < 0.5 ? -0.8 : 0.8;
    return {
      family,
      power,
      aimX,
      depth,
      slice: this.forced('slice', overheadDrop && r() < L.slice),
      deception,
      showX: smash && deception ? fakeX : aimX,
      jump: this.forced('jump', family === 'power' && stroke === 'overhead' && contact.z >= 2.3 && zone !== 'rear' && r() < L.jumpSmash),
    };
  }

  /** Показ у навчанні може примусити прапорець; власний вибір усе одно рахуємо — щоб не зсунути випадкові числа. */
  private forced(key: 'jump' | 'slice' | 'deceive', chosen: boolean): boolean {
    return this.force?.[key] ?? chosen;
  }

  /** Приціл у координатах стіка (екран): x — світовий x, y — до/від камери. */
  private aimVector(c: ShotChoice): { x: number; y: number } {
    return { x: c.aimX, y: -this.side * c.depth };
  }

  /** Рух до точки з плавним гальмуванням. */
  private moveTo(input: PlayerInput, target: { x: number; y: number }, urgency: number): void {
    const me = this.me;
    const dx = target.x - me.pos.x;
    const dy = target.y - me.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.06) return;
    const dir = { x: dx / dist, y: dy / dist };
    const vmax = maxSpeedIn(me, dir);
    // Швидкість, з якою ще встигнемо загальмувати (brake 16 м/с²), з запасом.
    const vStop = Math.sqrt(2 * 12 * dist);
    const mag = Math.min(this.level.speed * urgency, vStop / vmax);
    input.move = { x: dir.x * mag, y: dir.y * mag };
  }
}
