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
      if (stroke === 'side') return zone === 'front' ? 'push' : 'drive';
      return zone === 'front' ? 'push' : 'lift-att';
    case 'soft':
      if (stroke === 'overhead') {
        if (ctx.slice) return aimsCross(ctx) ? 'slice-drop' : 'reverse-slice';
        return ctx.power > 0.55 ? 'drop-fast' : 'drop';
      }
      if (zone === 'front') return aimsCross(ctx) ? 'cross-net' : 'net-shot';
      return 'block';
    case 'power':
      if (zone === 'front' && aboveNet && stroke !== 'under') return 'net-kill';
      if (stroke === 'overhead') {
        if (ctx.airborne) return 'smash-jump';
        if (ctx.power < 0.25) return 'smash-stick';
        if (ctx.power < 0.6) return 'smash-half';
        return 'smash';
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
  'smash-jump': { depth: [3.2, 5.4], depthByPower: false, solve: (p) => ({ kind: 'speed', mps: lerp(92, 110, p) }), spread: 1.2 },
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

export function planShot(type: ShotType, ctx: ContactContext, rand: () => number = Math.random): ShotPlan {
  const spec = SHOT_SPECS[type];
  const opp = -ctx.side; // знак y половини суперника
  const q = ctx.quality;

  // Глибина: сила (або нейтрально) + приціл уперед/назад.
  const depthAim = -ctx.side * ctx.aim.y; // +1 — глибше (до задньої лінії суперника)
  const base = spec.depthByPower ? ctx.power : 0.5;
  const t = Math.min(1, Math.max(0, base + depthAim * 0.45));
  const depth = lerp(spec.depth[0], spec.depth[1], t);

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
  } else if (Math.abs(ctx.aim.x) >= 0.3) {
    x = Math.sign(ctx.aim.x) * w * Math.min(1, Math.abs(ctx.aim.x) + 0.2);
  } else {
    x = Math.max(-w, Math.min(w, ctx.contact.x * 0.8));
  }
  const aimTarget = { x, y: opp * depth };

  // Розкид: що гірша якість — то далі від цілі; сильні удари трохи менш точні.
  const sigma = spec.spread * (1 - q) * (1 - q) + 0.05 + (type.startsWith('smash') ? ctx.power * 0.1 : 0);
  const target = { x: aimTarget.x + gauss(rand) * sigma, y: aimTarget.y + gauss(rand) * sigma };

  // Якість також псує параметр траєкторії: менший запас над сіткою, нижча швидкість.
  let by = spec.solve(ctx.power);
  const miss = 1 - q;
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
export function pressureFactor(pressure: number, family: ShotFamily): number {
  return 1 - PRESSURE.max * pressure * (1 - PRESSURE.absorb[family]);
}

export function contactQuality(timingFactor: number, posErr: number, balance: number, pressureMul = 1): number {
  return Math.max(0, Math.min(1, timingFactor * (1 - 0.45 * posErr) * (0.6 + 0.4 * balance) * pressureMul));
}

/** Корисне для перевірки сітки в тестах. */
export const NET_HEIGHT = NET.heightCenter;
