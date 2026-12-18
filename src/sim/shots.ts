import type { ShotFamily } from '../input/types';
import { COURT, NET, inSinglesCourt, netHeightAt } from './constants';
import type { Side } from './player';
import type { Stroke } from './swing';
import { LaunchSolution, SolveBy, predictFlight, solveForApex, solveForNetClearance, solveShot } from './trajectory';
import type { Vec3 } from './vec3';

/**
 * Резолвер ударів: кнопка (сім'я) + модифікатори + контекст контакту → конкретний удар,
 * потім план (ціль і спосіб розв'язку траєкторії) з урахуванням сили, прицілу та якості.
 */

export type ShotType =
  | 'clear'
  | 'clear-att'
  | 'lift'
  | 'lift-att'
  | 'drop'
  | 'drop-fast'
  | 'slice-drop'
  | 'reverse-slice'
  | 'smash'
  | 'smash-half'
  | 'smash-stick'
  | 'smash-jump'
  | 'drive'
  | 'push'
  | 'block'
  | 'net-shot'
  | 'cross-net'
  | 'net-kill'
  | 'serve-short'
  | 'serve-high'
  | 'serve-flick'
  | 'serve-drive'
  | 'frame';

export const SHOT_NAMES: Record<ShotType, string> = {
  clear: 'Clear',
  'clear-att': 'Attacking clear',
  lift: 'Lift',
  'lift-att': 'Attacking lift',
  drop: 'Drop',
  'drop-fast': 'Fast drop',
  'slice-drop': 'Slice drop',
  'reverse-slice': 'Reverse slice',
  smash: 'Smash',
  'smash-half': 'Half smash',
  'smash-stick': 'Stick smash',
  'smash-jump': 'Jump smash',
  drive: 'Drive',
  push: 'Push',
  block: 'Block',
  'net-shot': 'Net shot',
  'cross-net': 'Cross net',
  'net-kill': 'Net kill',
  'serve-short': 'Short serve',
  'serve-high': 'High serve',
  'serve-flick': 'Flick serve',
  'serve-drive': 'Drive serve',
  frame: 'Frame!',
};

/** Підпис удару для попапу: удар, зіпсований запізненням, — «Smash → Half smash». */
export function shotCaption(shot: ShotType, intended: ShotType = shot): string {
  return intended !== shot && shot !== 'frame' ? `${SHOT_NAMES[intended]} → ${SHOT_NAMES[shot]}` : SHOT_NAMES[shot];
}

/** Мітка запізнення для попапу (порожня, якщо гравець устиг підготуватися). */
export function lateTag(r: number): string {
  return readinessTier(r) === 'ready' ? '' : ' · не встиг';
}

/**
 * База після власного удару (docs/specs/S001-court-positioning.md §3.4), м від сітки: після високого — у центр
 * і трохи глибше, після короткого — ближче до сітки, після смешу — трохи вперед, на блок.
 */
export const BASE_DEPTH: Record<ShotType, number> = {
  clear: 3.8, 'clear-att': 3.8, lift: 3.8, 'lift-att': 3.8, 'serve-high': 3.8, 'serve-flick': 3.8,
  // Не 2.2: так близько до сітки кожен ліфт через голову вирішує розіграш і рівні AI зливаються (заміри E2).
  drop: 2.6, 'drop-fast': 2.6, 'slice-drop': 2.6, 'reverse-slice': 2.6, 'net-shot': 2.6, 'cross-net': 2.6, block: 2.6, 'serve-short': 2.6,
  smash: 3.0, 'smash-half': 3.0, 'smash-stick': 3.0, 'smash-jump': 3.0, 'net-kill': 3.0,
  drive: 3.3, push: 3.3, 'serve-drive': 3.3,
  frame: 3.4,
};

/** Бічний зсув бази в бік, куди полетів волан (частка від x приземлення і межа, м). */
export const BASE_SHIFT = { k: 0.25, max: 0.6 } as const;

/** Куди повертатися після власного удару `shot`, що впаде в `landing` (на половині суперника). */
export function baseAfter(shot: ShotType, landing: { x: number } | null, side: Side): { x: number; y: number } {
  const x = landing ? Math.max(-BASE_SHIFT.max, Math.min(BASE_SHIFT.max, landing.x * BASE_SHIFT.k)) : 0;
  return { x, y: side * BASE_DEPTH[shot] };
}

export type Zone = 'front' | 'mid' | 'rear';

export interface ContactContext {
  side: Side;
  family: ShotFamily;
  power: number;
  slice: boolean;
  deception: boolean;
  /** Приціл зі стіка/WASD у момент контакту (координати екрана). */
  aim: { x: number; y: number };
  contact: Vec3;
  /** Центр тіла гравця на підлозі. */
  body: { x: number; y: number };
  airborne: boolean;
  serving: boolean;
  /** 0..1 — якість контакту. */
  quality: number;
  /** 0..1 — тиск удару суперника (швидкість волана, що прилетів). За замовчуванням 0. */
  pressure?: number;
  /** 0..1 — готовність гравця (`readiness` у player.ts). За замовчуванням 1. */
  readiness?: number;
}

/**
 * Плаский від сітки (docs/specs/S001-court-positioning.md §3.5): з висоти сітки — push; глибоко нижче сітки
 * пласко не зіграєш — виходить атакуючий ліфт за спину суперника. Поспіх додає йому розкиду (м).
 */
export const ATTACK_LIFT = {
  /** Нижче цієї висоти контакту Flat у передній зоні — атакуючий ліфт, м. */
  belowZ: 1.2,
  extraSpread: { ready: 0, late: 0.3, rushed: 0.6 },
} as const;

/**
 * Ціна запізнення (docs/specs/S001-court-positioning.md §3.2): готовність ≥ `full` — усе; від `half` — смеш лише
 * половинний; нижче — Сильний зверху стає атакуючим кліаром, а кліар коротшає. Якість — множник за рівнем.
 */
/**
 * Драбина висоти біля сітки (docs/specs/S001-court-positioning.md §3.7): що нижче під верхом сітки
 * контакт, то вище net shot проходить над нею і то далі падає — суперник добиває. Зовсім низько — лише ліфт.
 */
export const NET_LADDER = {
  /** На скільки нижче верху сітки net shot починає «плисти», м. */
  floatFrom: 0.2,
  /** Додатковий запас над сіткою на кожен метр нижче, м. */
  clearancePerM: 0.7,
  /** Додаткова глибина на кожен метр нижче, м. */
  depthPerM: 0.5,
  /** Нижче цієї висоти контакту Soft у передній зоні — ліфт, м. */
  liftOnlyBelow: 0.3,
  /** З якого додаткового запасу над сіткою попап показує «низько», м. */
  tagFrom: 0.3,
} as const;

/** Наскільки контакт нижче точки, з якої net shot починає «плисти», м (0 — не пливе). */
export function netShotDrop(contact: Vec3): number {
  return Math.max(0, netHeightAt(contact.x) - NET_LADDER.floatFrom - contact.z);
}

/** Мітка попапу для net shot, що поплив через низький контакт. */
export function lowTag(shot: ShotType, contact: Vec3): string {
  const floats = (shot === 'net-shot' || shot === 'cross-net') && NET_LADDER.clearancePerM * netShotDrop(contact) >= NET_LADDER.tagFrom;
  return floats ? ' · низько' : '';
}

export const READINESS = {
  full: 0.8,
  half: 0.4,
  /** Множник якості для 'late' і 'rushed'. */
  quality: { ready: 1, late: 0.85, rushed: 0.7 },
  /** Наскільки коротшає кліар у поспіху, м. */
  clearShort: 0.6,
} as const;

export type ReadinessTier = 'ready' | 'late' | 'rushed';

export function readinessTier(r: number): ReadinessTier {
  if (r >= READINESS.full) return 'ready';
  return r >= READINESS.half ? 'late' : 'rushed';
}

/**
 * Захист від атаки (смеш, kill): кожна відповідь має свою ціну.
 * - М'який (блок) — найнадійніший, але віддає суперникові сітку.
 * - Плаский — контрдрайв з будь-якої висоти нижче голови: швидкий, перехоплює ініціативу,
 *   але гасить тиск лише при Perfect — інакше сітка чи аут.
 * - Високий (лифт) — скидає тиск, та під тиском виходить коротким: легка здобич для наступного смешу.
 * - Сильний — тиску не гасить зовсім.
 * А смеш із поганого контакту б'є ближче до сітки — ризик сітки для нападника.
 */
export const DEFENCE = {
  /** З якого тиску удар суперника — атака, на яку відповідають у захисті. */
  from: 0.5,
  /** Скільки тиску гасить контрдрайв: Perfect — як блок, інакше — майже нічого. */
  counterAbsorb: { perfect: 0.8, other: 0.1 },
  /** Лифт/кліар під тиском коротшає на liftShort·тиск·(1 − якість), м. */
  liftShort: 3.0,
  /** Смеш з поганого контакту цілить ближче до сітки на smashShort·(1 − якість), м. */
  smashShort: 1.5,
  /** Швидкість вильоту контрдрайву, м/с (якість зменшує до 80%). */
  counterSpeed: 33,
  /** Неточний блок «пливе»: запас над сіткою більшає на blockFloat·(1 − якість), м — суперник добиває. */
  blockFloat: 0.7,
  /**
   * Не-Perfect контрдрайв: кут вильоту зсувається на counterTilt·помилку таймінгу (град/с), до counterTiltMax.
   * Ранній — вище й довше (аут), пізній — нижче (сітка).
   */
  counterTilt: 60,
  counterTiltMax: 6,
} as const;

/** Зсув кута вильоту неточного контрдрайву (рад): додатний — вгору. Perfect — без зсуву. */
export function counterTilt(timingError: number | null, grade: TimingGrade | 'none'): number {
  if (timingError === null || grade === 'perfect') return 0;
  const deg = Math.min(DEFENCE.counterTiltMax, Math.abs(timingError) * DEFENCE.counterTilt);
  return (timingError < 0 ? deg : -deg) * (Math.PI / 180);
}

/** Повернути швидкість на кут `tilt` у вертикальній площині польоту (вгору — додатний). */
export function tiltLaunch(vel: Vec3, tilt: number): Vec3 {
  if (tilt === 0) return vel;
  const h = Math.hypot(vel.x, vel.y);
  const speed = Math.hypot(h, vel.z);
  const a = Math.atan2(vel.z, h) + tilt;
  const k = h > 1e-9 ? (speed * Math.cos(a)) / h : 0;
  return { x: vel.x * k, y: vel.y * k, z: speed * Math.sin(a) };
}

/** Чи це відповідь на атаку (тиск від DEFENCE.from). */
export function defending(ctx: Pick<ContactContext, 'pressure' | 'serving'>): boolean {
  return !ctx.serving && (ctx.pressure ?? 0) >= DEFENCE.from;
}

/** Висота контакту → тип замаху (з урахуванням стрибка). */
export function strokeFor(contactZ: number, bodyZ = 0): Stroke {
  const z = contactZ - bodyZ;
  if (z >= 2.0) return 'overhead';
  if (z >= 0.9) return 'side';
  return 'under';
}

export function zoneOf(y: number): Zone {
  const d = Math.abs(y);
  if (d < 2.3) return 'front';
  if (d > 4.6) return 'rear';
  return 'mid';
}

/** Чи ціль прицілу «через корт» відносно точки контакту. */
function aimsCross(ctx: ContactContext): boolean {
  if (Math.abs(ctx.aim.x) < 0.3) return false;
  if (Math.abs(ctx.contact.x) < 0.4) return false;
  return Math.sign(ctx.aim.x) !== Math.sign(ctx.contact.x);
}

export function resolveShot(ctx: ContactContext): ShotType {
  if (ctx.quality < 0.3) return 'frame';
  if (ctx.serving) {
    return ({ high: 'serve-high', soft: 'serve-short', power: 'serve-flick', flat: 'serve-drive' } as const)[ctx.family];
  }
  const stroke = strokeFor(ctx.contact.z, ctx.airborne ? 0.3 : 0);
  const zone = zoneOf(ctx.contact.y);
  const aboveNet = ctx.contact.z > netHeightAt(ctx.contact.x) + 0.15;

  switch (ctx.family) {
    case 'high':
      if (stroke === 'under') return 'lift';
      if (stroke === 'side') return zone === 'front' ? 'lift' : 'clear';
      return 'clear';
    case 'flat':
      if (stroke === 'overhead') return 'clear-att';
      if (zone === 'front') return ctx.contact.z < ATTACK_LIFT.belowZ ? 'lift-att' : 'push';
      if (stroke === 'side') return 'drive';
      // Контрдрайв: на атаку плаский удар з будь-якої висоти нижче голови — драйв, а не підйом.
      if (defending(ctx)) return 'drive';
      return 'lift-att';
    case 'soft':
      if (stroke === 'overhead') {
        if (ctx.slice) return aimsCross(ctx) ? 'slice-drop' : 'reverse-slice';
        return ctx.power > 0.55 ? 'drop-fast' : 'drop';
      }
      if (zone === 'front') {
        if (ctx.contact.z < NET_LADDER.liftOnlyBelow) return 'lift';
        return aimsCross(ctx) ? 'cross-net' : 'net-shot';
      }
      return 'block';
    case 'power':
      if (zone === 'front' && aboveNet && stroke !== 'under') return 'net-kill';
      if (stroke === 'overhead') {
        // Не встиг стати під волан — повного смешу немає.
        const tier = readinessTier(ctx.readiness ?? 1);
        if (tier === 'rushed') return 'clear-att';
        if (ctx.power < 0.25 && !ctx.airborne) return 'smash-stick';
        if (tier === 'late' || (ctx.power < 0.6 && !ctx.airborne)) return 'smash-half';
        return ctx.airborne ? 'smash-jump' : 'smash';
      }
      if (stroke === 'side') return 'drive';
      return 'lift-att';
  }
}

/** Характеристики удару: діапазон глибини (від сітки на половині суперника) і спосіб розв'язку. */
interface ShotSpec {
  depth: [number, number];
  /** Як сила впливає на глибину (true — сильніше = глибше). */
  depthByPower: boolean;
  solve: (power: number) => SolveBy;
  /** Наскільки удар чутливий до якості (розкид цілі, м, за якості 0). */
  spread: number;
  /** Примусовий напрямок: cross / straight. */
  forceDir?: 'cross' | 'straight';
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const back = COURT.halfLength;

export const SHOT_SPECS: Record<ShotType, ShotSpec> = {
  clear: { depth: [5.5, back - 0.3], depthByPower: true, solve: () => ({ kind: 'apex', m: 7.8 }), spread: 1.0 },
  'clear-att': { depth: [5.8, back - 0.3], depthByPower: true, solve: (p) => ({ kind: 'apex', m: lerp(4.8, 4.2, p) }), spread: 1.0 },
  lift: { depth: [5.3, back - 0.3], depthByPower: true, solve: () => ({ kind: 'apex', m: 6.0 }), spread: 1.0 },
  'lift-att': { depth: [5.4, back - 0.3], depthByPower: true, solve: () => ({ kind: 'apex', m: 3.7 }), spread: 1.0 },
  drop: { depth: [0.9, 1.9], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.3 }), spread: 0.7 },
  'drop-fast': { depth: [1.9, 2.9], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.12 }), spread: 0.8 },
  'slice-drop': { depth: [1.3, 2.3], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.1 }), spread: 0.8, forceDir: 'cross' },
  'reverse-slice': { depth: [1.3, 2.3], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.1 }), spread: 0.8, forceDir: 'straight' },
  smash: { depth: [3.6, 5.6], depthByPower: false, solve: (p) => ({ kind: 'speed', mps: lerp(78, 95, p) }), spread: 1.1 },
  'smash-half': { depth: [3.2, 4.8], depthByPower: false, solve: () => ({ kind: 'speed', mps: 62 }), spread: 0.9 },
  'smash-stick': { depth: [2.8, 4.2], depthByPower: false, solve: () => ({ kind: 'speed', mps: 64 }), spread: 0.9 },
  'smash-jump': { depth: [3.2, 5.4], depthByPower: false, solve: (p) => ({ kind: 'speed', mps: lerp(94, 122, p) }), spread: 1.2 },
  drive: { depth: [4.0, 5.9], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.15 }), spread: 0.9 },
  push: { depth: [2.3, 3.6], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.12 }), spread: 0.8 },
  block: { depth: [0.6, 1.5], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.08 }), spread: 0.6 },
  'net-shot': { depth: [0.35, 0.9], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.04 }), spread: 0.45 },
  'cross-net': { depth: [0.4, 1.0], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.05 }), spread: 0.5, forceDir: 'cross' },
  'net-kill': { depth: [1.4, 3.4], depthByPower: false, solve: (p) => ({ kind: 'speed', mps: lerp(32, 42, p) }), spread: 0.9 },
  'serve-short': { depth: [COURT.shortServiceLine + 0.1, COURT.shortServiceLine + 0.5], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.08 }), spread: 0.4 },
  'serve-high': { depth: [6.0, back - 0.2], depthByPower: true, solve: () => ({ kind: 'apex', m: 8.5 }), spread: 0.8 },
  'serve-flick': { depth: [5.8, back - 0.3], depthByPower: true, solve: () => ({ kind: 'apex', m: 3.4 }), spread: 0.8 },
  'serve-drive': { depth: [4.5, 6.0], depthByPower: true, solve: () => ({ kind: 'netClearance', m: 0.15 }), spread: 0.8 },
  frame: { depth: [0.5, back + 1], depthByPower: false, solve: () => ({ kind: 'apex', m: 2.5 }), spread: 3 },
};

/** Нормальний розподіл (Box–Muller). */
function gauss(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface ShotPlan {
  type: ShotType;
  /** Куди гравець цілився (до розкиду). */
  aimTarget: { x: number; y: number };
  /** Куди реально полетить (з розкидом від якості). */
  target: { x: number; y: number };
  by: SolveBy;
}

/** Куди (x) полетить удар без примусового напрямку: приціл убік — до лінії, без прицілу — уздовж лінії. */
export function aimedX(aimX: number, contactX: number): number {
  const w = COURT.singlesHalfWidth - 0.35;
  if (Math.abs(aimX) >= 0.3) return Math.sign(aimX) * w * Math.min(1, Math.abs(aimX) + 0.2);
  return Math.max(-w, Math.min(w, contactX * 0.8));
}

/** Високі відповіді, що під тиском коротшають (див. DEFENCE). */
const HIGH_REPLIES = new Set<ShotType>(['lift', 'lift-att', 'clear', 'clear-att']);

export function planShot(type: ShotType, ctx: ContactContext, rand: () => number = Math.random): ShotPlan {
  const spec = SHOT_SPECS[type];
  const opp = -ctx.side; // знак y половини суперника
  const q = ctx.quality;

  // Глибина: сила (або нейтрально) + приціл уперед/назад.
  const depthAim = -ctx.side * ctx.aim.y; // +1 — глибше (до задньої лінії суперника)
  const base = spec.depthByPower ? ctx.power : 0.5;
  const t = Math.min(1, Math.max(0, base + depthAim * 0.45));
  let depth = lerp(spec.depth[0], spec.depth[1], t);
  // Лифт чи кліар під тиском — коротший; смеш з поганого контакту — ближче до сітки.
  if (HIGH_REPLIES.has(type)) depth -= DEFENCE.liftShort * (ctx.pressure ?? 0) * (1 - ctx.quality);
  if (type.startsWith('smash')) depth -= DEFENCE.smashShort * (1 - ctx.quality);
  // Кліар у поспіху (не встиг стати за волан) — коротший.
  if ((type === 'clear' || type === 'clear-att') && readinessTier(ctx.readiness ?? 1) === 'rushed') depth -= READINESS.clearShort;
  // Net shot з-під сітки пливе: падає далі (а нижче — ще й вище над сіткою, див. by).
  const netDrop = type === 'net-shot' || type === 'cross-net' ? netShotDrop(ctx.contact) : 0;
  depth += NET_LADDER.depthPerM * netDrop;
  depth = Math.max(spec.depth[0] - 2, depth);

  // Напрямок: приціл убік; без прицілу — уздовж лінії від точки контакту.
  const w = COURT.singlesHalfWidth - 0.35;
  let x: number;
  if (ctx.serving) {
    // Подача — завжди по діагоналі: центр поля прийому, приціл зсуває до центральної чи бокової лінії.
    const diag = Math.abs(ctx.contact.x) > 0.05 ? -Math.sign(ctx.contact.x) : -ctx.side;
    const mag = Math.min(w, Math.max(0.3, 1.2 + diag * ctx.aim.x * 0.9));
    x = diag * mag;
  } else if (spec.forceDir) {
    const from = Math.abs(ctx.contact.x) > 0.3 ? Math.sign(ctx.contact.x) : ctx.side;
    x = (spec.forceDir === 'cross' ? -from : from) * w * 0.8;
  } else {
    x = aimedX(ctx.aim.x, ctx.contact.x);
  }
  const aimTarget = { x, y: opp * depth };

  // Розкид: що гірша якість — то далі від цілі; сильні удари трохи менш точні.
  const sigma = spec.spread * (1 - q) * (1 - q) + 0.05 + (type.startsWith('smash') ? ctx.power * 0.1 : 0)
    + (type === 'lift-att' ? ATTACK_LIFT.extraSpread[readinessTier(ctx.readiness ?? 1)] : 0);
  const target = { x: aimTarget.x + gauss(rand) * sigma, y: aimTarget.y + gauss(rand) * sigma };

  let by = spec.solve(ctx.power);
  // Контрдрайв на атаку — плаский удар з фіксованою швидкістю, а не дуга над сіткою.
  if (type === 'drive' && defending(ctx)) by = { kind: 'speed', mps: DEFENCE.counterSpeed };
  const miss = 1 - q;
  if (netDrop > 0 && by.kind === 'netClearance') by = { kind: 'netClearance', m: by.m + NET_LADDER.clearancePerM * netDrop };
  // Блок на атаку з поганого контакту «пливе» над сіткою — суперник добиває.
  if (type === 'block' && defending(ctx) && by.kind === 'netClearance') by = { kind: 'netClearance', m: by.m + DEFENCE.blockFloat * miss };
  // Якість також псує параметр траєкторії: менший запас над сіткою, нижча швидкість.
  if (by.kind === 'netClearance') by = { kind: 'netClearance', m: by.m - miss * rand() * 0.35 };
  else if (by.kind === 'speed') by = { kind: 'speed', mps: by.mps * (0.8 + 0.2 * q) };
  else if (by.kind === 'apex') by = { kind: 'apex', m: Math.max(ctx.contact.z + 0.3, by.m * (0.85 + 0.15 * q)) };

  return { type, aimTarget, target, by };
}

/** Розв'язати траєкторію плану. Якщо не вийшло (ціль недосяжна) — запасний варіант: свічка в центр. */
export function solvePlan(plan: ShotPlan, contact: Vec3, side: Side): LaunchSolution {
  const s = solveShot(contact, plan.target, plan.by);
  if (s) {
    if (plan.by.kind === 'speed' && s.error > 0.05 && inSinglesCourt(plan.target.x, plan.target.y)) {
      const landing = predictFlight(contact, s.vel, false).landing;
      if (landing && !inSinglesCourt(landing.x, landing.y)) {
        // A fixed-speed smash can skip from the net straight past an in-bounds
        // target. Ease off only when that solution would send the shuttle out.
        const shorter = solveForNetClearance(contact, plan.target, 0.025);
        if (shorter && shorter.speed < s.speed && shorter.error < 0.01) return shorter;
      }
    }
    return s;
  }
  const fallback = { x: 0, y: -side * 4 };
  return solveForApex(contact, fallback, Math.max(contact.z + 1, 4)) ?? { vel: { x: 0, y: -side * 10, z: 10 }, speed: 14, elevationRad: Math.PI / 4, error: 99 };
}

// --------------------------- Якість контакту ---------------------------

export type TimingGrade = 'perfect' | 'good' | 'early' | 'late' | 'wild';

export function gradeTiming(errorS: number): { grade: TimingGrade; factor: number } {
  const a = Math.abs(errorS);
  if (a <= 0.035) return { grade: 'perfect', factor: 1 };
  if (a <= 0.08) return { grade: 'good', factor: 0.85 };
  if (a <= 0.15) return { grade: errorS < 0 ? 'early' : 'late', factor: 0.65 };
  return { grade: errorS < 0 ? 'early' : 'late', factor: 0.45 };
}

/**
 * Наскільки точка контакту незручна для тіла (0 — ідеально, 1 — на краю досяжності / за спиною).
 * Над головою ідеально ближче до тіла, збоку — на витягнутій руці.
 */
/** Нижче цієї висоти контакту (над стопами) — штраф позиції, м. */
const LOW_COMFORT = 0.6;

export function positionError(side: Side, body: { x: number; y: number }, bodyZ: number, contact: Vec3): number {
  const dx = contact.x - body.x;
  const dy = contact.y - body.y;
  const d = Math.hypot(dx, dy);
  const ideal = contact.z - bodyZ >= 1.9 ? 0.4 : 0.75;
  let err = Math.min(1, Math.abs(d - ideal) / 0.7);
  // За спиною (далі від сітки, ніж тіло) — незручно.
  const forward = -side * dy;
  if (forward < -0.25) err = Math.min(1, err + 0.4);
  // Низько (нижче колін) — незручно: брати волан якомога раніше й вище.
  const h = contact.z - bodyZ;
  if (h < LOW_COMFORT) err = Math.min(1, err + (0.35 * (LOW_COMFORT - h)) / LOW_COMFORT);
  return err;
}

/**
 * Тиск удару суперника: швидкий волан (смеш, kill) лишає менше часу на замах.
 * М'який блок гасить швидкість, плаский — частково, високий підйом і контрсмеш — майже ні.
 */
export const PRESSURE = {
  /** Швидкість волана в момент контакту, з якої починається тиск, м/с (кліар приходить ≈6.4). */
  from: 6.5,
  /** Швидкість повного тиску, м/с (повний смеш приходить ≈13). */
  full: 13.5,
  /** Найбільша втрата якості при повному тиску й удар без поглинання. */
  max: 0.4,
  absorb: { soft: 0.75, flat: 0.45, high: 0.2, power: 0 } satisfies Record<ShotFamily, number>,
};

/** 0..1 — тиск від швидкості волана, що прилетів. */
export function incomingPressure(speed: number): number {
  return Math.max(0, Math.min(1, (speed - PRESSURE.from) / (PRESSURE.full - PRESSURE.from)));
}

/** Множник якості за тиском для обраного сімейства удару. */
/**
 * Множник якості за тиском для обраного сімейства удару. Якщо відомий таймінг і це захист
 * (тиск від DEFENCE.from), плаский контрдрайв гасить тиск лише при Perfect.
 */
export function pressureFactor(pressure: number, family: ShotFamily, timing?: TimingGrade | 'none'): number {
  let absorb: number = PRESSURE.absorb[family];
  if (family === 'flat' && timing !== undefined && pressure >= DEFENCE.from)
    absorb = timing === 'perfect' ? DEFENCE.counterAbsorb.perfect : DEFENCE.counterAbsorb.other;
  return 1 - PRESSURE.max * pressure * (1 - absorb);
}

export function contactQuality(timingFactor: number, posErr: number, balance: number, pressureMul = 1): number {
  return Math.max(0, Math.min(1, timingFactor * (1 - 0.45 * posErr) * (0.6 + 0.4 * balance) * pressureMul));
}

/** Корисне для перевірки сітки в тестах. */
export const NET_HEIGHT = NET.heightCenter;
