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

/**
 * Корінь монотонної функції на відрізку [a, b] (f(a) < 0 < f(b)) методом Іллінойса
 * (модифікований regula falsi): зазвичай 5–8 обчислень замість 30–40 у бісекції.
 */
function illinois(f: (x: number) => number, a: number, b: number, fa: number, fb: number, tol: number, maxIter = 30): number {
  let side = 0;
  let x = a;
  for (let i = 0; i < maxIter; i++) {
    x = (a * fb - b * fa) / (fb - fa);
    if (!Number.isFinite(x) || x <= Math.min(a, b) || x >= Math.max(a, b)) x = (a + b) / 2;
    const fx = f(x);
    if (Math.abs(fx) < tol) return x;
    if (fx * fb > 0) {
      b = x;
      fb = fx;
      if (side === -1) fa /= 2;
      side = -1;
    } else {
      a = x;
      fa = fx;
      if (side === 1) fb /= 2;
      side = 1;
    }
  }
  return x;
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
  const f = (v: number) => rangeAlong(from, velocityFrom(v, elevationRad, dx, dy), dx, dy) - dist;
  const lo = 0.5;
  const hi = maxSpeed;
  const fhi = f(hi);
  if (fhi < 0) return null;
  const flo = f(lo);
  // Допуск 5 мм по дальності — більш ніж достатньо.
  const speed = flo >= 0 ? lo : illinois(f, lo, hi, flo, fhi, 0.005, 40);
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
  for (let a = -80; a <= 80; a += 4) {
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
  for (let i = 0; i < 40 && hi - lo > 1e-5; i++) {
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
  // Знаходимо найнижчий кут, де ціль досяжна без сітки (грубий скан, далі уточнення коренем).
  // Скан знизу починаємо трохи нижче кута на край сітки — нижчі кути однаково б'ють у сітку.
  const toNet = Math.abs(from.y) > 0.05 && Math.sign(from.y) !== Math.sign(target.y) ? Math.abs(from.y) : Infinity;
  const netAngle = Number.isFinite(toNet) ? Math.atan2(1.55 - from.z, toNet) : -40 * deg;
  let lo = Math.max(-40 * deg, netAngle - 8 * deg);
  let loRes = at(lo);
  let below: number | undefined;
  while (!loRes && lo < 85 * deg) {
    below = lo;
    lo += 6 * deg;
    loRes = at(lo);
  }
  if (!loRes) return null;
  // A coarse scan can skip the requested low trajectory just above the net.
  // Refine the feasible bound before accepting an overshoot.
  if (below !== undefined && desired >= 0 && loRes.m - desired > 0.01) {
    let lower = below;
    for (let i = 0; i < 10 && loRes.m > desired; i++) {
      const mid = (lower + lo) / 2;
      const result = at(mid);
      if (result) {
        lo = mid;
        loRes = result;
      } else {
        lower = mid;
      }
    }
  }
  // Найвищий кут, де ціль ще досяжна (на крутих кутах опір повітря «з'їдає» дальність).
  let hi = 85 * deg;
  let hiRes = at(hi);
  while (!hiRes && hi > lo) {
    hi -= 6 * deg;
    hiRes = at(hi);
  }
  if (!hiRes) return null;
  if (desired <= loRes.m) return loRes.sol;
  if (desired >= hiRes.m) return hiRes.sol;
  // Метрика зростає з кутом. Недосяжні кути (null) трактуємо як «замало» (вони біля сітки).
  let best = hiRes;
  const cache = new Map<number, ReturnType<typeof at>>();
  const g = (a: number) => {
    const r = at(a);
    cache.set(a, r);
    if (!r) return -1;
    if (r.m >= desired && (best.m < desired || r.m < best.m)) best = r;
    return r.m - desired;
  };
  // Допуск 1 см по метриці (запас над сіткою / апекс).
  const root = illinois(g, lo, hi, loRes.m - desired, hiRes.m - desired, 0.01, 30);
  const r = cache.get(root) ?? at(root);
  return r && Math.abs(r.m - desired) < 0.05 ? r.sol : best.sol;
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
