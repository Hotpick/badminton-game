import { SIM_DT } from './constants';
import { createShuttle, launchShuttle, stepShuttle } from './shuttle';
import { Vec3, clone, v3 } from './vec3';

export interface FlightPrediction {
  samples: Vec3[];
  landing: Vec3 | null;
  apexZ: number;
  flightTime: number;
  netClearance: number | null;
  hitNet: boolean;
}

const MAX_FLIGHT_S = 12;

/** Прогнати політ наперед тим самим інтегратором, що й гра (детерміновано). */
export function predictFlight(pos: Vec3, vel: Vec3, keepSamples = true): FlightPrediction {
  const s = createShuttle();
  launchShuttle(s, pos, vel);
  const samples: Vec3[] = keepSamples ? [clone(pos)] : [];
  const maxSteps = Math.ceil(MAX_FLIGHT_S / SIM_DT);
  for (let i = 0; i < maxSteps && s.phase === 'flight'; i++) {
    stepShuttle(s);
    if (keepSamples) samples.push(clone(s.pos));
  }
  return {
    samples,
    landing: s.landing,
    apexZ: s.apexZ,
    flightTime: s.flightTime,
    netClearance: s.netClearance,
    hitNet: s.hitNet,
  };
}

/** Початкова швидкість з модуля, кута підйому і горизонтального напрямку. */
export function velocityFrom(speed: number, elevationRad: number, dirX: number, dirY: number): Vec3 {
  const n = Math.hypot(dirX, dirY) || 1;
  const horiz = speed * Math.cos(elevationRad);
  return v3((dirX / n) * horiz, (dirY / n) * horiz, speed * Math.sin(elevationRad));
}

/** Горизонтальна дальність польоту (до підлоги) уздовж напрямку. */
function rangeAlong(from: Vec3, vel: Vec3, dirX: number, dirY: number): number {
  const p = predictFlight(from, vel, false);
  if (!p.landing) return Infinity;
  const n = Math.hypot(dirX, dirY) || 1;
  return ((p.landing.x - from.x) * dirX + (p.landing.y - from.y) * dirY) / n;
}

export interface LaunchSolution {
  vel: Vec3;
  speed: number;
  elevationRad: number;
  /** Наскільки приземлення відхиляється від цілі (м). >0.1 — ціль фізично недосяжна, це найближче можливе. */
  error: number;
}

function finish(from: Vec3, target: { x: number; y: number }, vel: Vec3, speed: number, elevationRad: number): LaunchSolution {
  const p = predictFlight(from, vel, false);
  const error = p.landing ? Math.hypot(p.landing.x - target.x, p.landing.y - target.y) : Infinity;
  return { vel, speed, elevationRad, error };
}

/**
 * Фіксований кут підйому → яка швидкість приземлить волан у ціль.
 * null, якщо ціль недосяжна (опір обмежує дальність).
 */
export function solveSpeedForAngle(
  from: Vec3,
  target: { x: number; y: number },
  elevationRad: number,
  maxSpeed = 140,
): LaunchSolution | null {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.hypot(dx, dy);
  let lo = 0.5;
  let hi = maxSpeed;
  if (rangeAlong(from, velocityFrom(hi, elevationRad, dx, dy), dx, dy) < dist) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const r = rangeAlong(from, velocityFrom(mid, elevationRad, dx, dy), dx, dy);
    if (r < dist) lo = mid;
    else hi = mid;
  }
  const speed = (lo + hi) / 2;
  return finish(from, target, velocityFrom(speed, elevationRad, dx, dy), speed, elevationRad);
}

/**
 * Фіксована швидкість → який кут приземлить волан у ціль.
 * Шукає «низьку» гілку (найпласкішу траєкторію) — для smash і drive.
 */
export function solveAngleForSpeed(
  from: Vec3,
  target: { x: number; y: number },
  speed: number,
): LaunchSolution | null {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.hypot(dx, dy);
  const deg = Math.PI / 180;
  // Дальність зростає з кутом до кута максимальної дальності — шукаємо його сканом.
  let bestA = -80 * deg;
  let bestR = -Infinity;
  for (let a = -80; a <= 80; a += 2) {
    const r = rangeAlong(from, velocityFrom(speed, a * deg, dx, dy), dx, dy);
    if (r > bestR) {
      bestR = r;
      bestA = a * deg;
    }
  }
  if (bestR < dist) return null;
  let lo = -80 * deg;
  let hi = bestA;
  if (rangeAlong(from, velocityFrom(speed, lo, dx, dy), dx, dy) > dist) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const r = rangeAlong(from, velocityFrom(speed, mid, dx, dy), dx, dy);
    if (r < dist) lo = mid;
    else hi = mid;
  }
  // Удар у сітку дає «коротку» дальність, тож бісекція зупиняється на межі, де волан ледь проходить над сіткою.
  const a = hi;
  return finish(from, target, velocityFrom(speed, a, dx, dy), speed, a);
}

/**
 * Загальний солвер «за кутом»: для кожного кута швидкість підбирається так, щоб волан упав у ціль,
 * а кут шукається бісекцією, щоб метрика (запас над сіткою або апекс) дорівнювала бажаній.
 * Обидві метрики зростають з кутом вильоту.
 */
function solveByMetric(
  from: Vec3,
  target: { x: number; y: number },
  desired: number,
  metric: (p: FlightPrediction) => number,
): LaunchSolution | null {
  const deg = Math.PI / 180;
  const at = (a: number) => {
    const sol = solveSpeedForAngle(from, target, a);
    if (!sol || sol.error > 0.05) return null;
    return { sol, m: metric(predictFlight(from, sol.vel, false)) };
  };
  // Знаходимо найнижчий кут, де ціль досяжна без сітки.
  let lo = -40 * deg;
  let loRes = at(lo);
  while (!loRes && lo < 85 * deg) {
    lo += 2 * deg;
    loRes = at(lo);
  }
  if (!loRes) return null;
  // Найвищий кут, де ціль ще досяжна (на крутих кутах опір повітря «з'їдає» дальність).
  let hi = 85 * deg;
  let hiRes = at(hi);
  while (!hiRes && hi > lo) {
    hi -= 2 * deg;
    hiRes = at(hi);
  }
  if (!hiRes) return null;
  if (desired <= loRes.m) return loRes.sol;
  if (desired >= hiRes.m) return hiRes.sol;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const r = at(mid);
    if (!r || r.m < desired) {
      lo = mid;
      if (r) loRes = r;
    } else {
      hi = mid;
      hiRes = r;
    }
  }
  return hiRes.sol;
}

/** Волан пройде над сіткою із заданим запасом (м) і впаде в ціль. Для drop, net shot, short serve, drive. */
export function solveForNetClearance(from: Vec3, target: { x: number; y: number }, clearance: number): LaunchSolution | null {
  return solveByMetric(from, target, clearance, (p) => p.netClearance ?? -Infinity);
}

/** Волан злетить на задану висоту (м) і впаде в ціль. Для clear, lift, high serve. */
export function solveForApex(from: Vec3, target: { x: number; y: number }, apexZ: number): LaunchSolution | null {
  return solveByMetric(from, target, apexZ, (p) => p.apexZ);
}

export type SolveBy =
  | { kind: 'angle'; deg: number }
  | { kind: 'speed'; mps: number }
  | { kind: 'netClearance'; m: number }
  | { kind: 'apex'; m: number };

export function solveShot(from: Vec3, target: { x: number; y: number }, by: SolveBy): LaunchSolution | null {
  switch (by.kind) {
    case 'angle':
      return solveSpeedForAngle(from, target, (by.deg * Math.PI) / 180);
    case 'speed':
      return solveAngleForSpeed(from, target, by.mps);
    case 'netClearance':
      return solveForNetClearance(from, target, by.m);
    case 'apex':
      return solveForApex(from, target, by.m);
  }
}
