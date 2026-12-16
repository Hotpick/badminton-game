import { DRAG_K, GRAVITY, NET, SHUTTLE, SIM_DT, netHeightAt } from './constants';
import { Vec3, clone, copyInto, v3 } from './vec3';

export type ShuttlePhase = 'idle' | 'flight' | 'landed';

export interface ShuttleState {
  pos: Vec3;
  vel: Vec3;
  /** Позиція на попередньому кроці — для інтерполяції в рендері. */
  prevPos: Vec3;
  phase: ShuttlePhase;
  /** Волан зачепив сітку під час цього польоту. */
  hitNet: boolean;
  /** Перетин площини сітки: запас висоти над сіткою (м), від'ємний — у сітку. */
  netClearance: number | null;
  apexZ: number;
  flightTime: number;
  landing: Vec3 | null;
}

export function createShuttle(): ShuttleState {
  return {
    pos: v3(0, 0, 0),
    vel: v3(),
    prevPos: v3(),
    phase: 'idle',
    hitNet: false,
    netClearance: null,
    apexZ: 0,
    flightTime: 0,
    landing: null,
  };
}

/** Запустити волан з точки контакту з початковою швидкістю. */
export function launchShuttle(s: ShuttleState, pos: Vec3, vel: Vec3): void {
  copyInto(s.pos, pos);
  copyInto(s.prevPos, pos);
  copyInto(s.vel, vel);
  s.phase = 'flight';
  s.hitNet = false;
  s.netClearance = null;
  s.apexZ = pos.z;
  s.flightTime = 0;
  s.landing = null;
}

/** Half a gravity step, exact quadratic drag, then the remaining half-step of gravity. */
function integrate(p: Vec3, v: Vec3, h: number): void {
  const gravityKick = 0.5 * GRAVITY * h;
  const vz = v.z - gravityKick;
  const drag = DRAG_K * Math.hypot(v.x, v.y, vz) * h;
  // With gravity split off, the velocity direction stays fixed and speed
  // decays as 1 / (1 + drag). Integrate that decay for position as well.
  const travel = drag > 0 ? h * Math.log1p(drag) / drag : h;
  const decay = 1 / (1 + drag);
  p.x += v.x * travel;
  p.y += v.y * travel;
  p.z += vz * travel;
  v.x *= decay;
  v.y *= decay;
  v.z = vz * decay - gravityKick;
}

/** Один крок симуляції (SIM_DT) з підкроками, сіткою й підлогою. */
export function stepShuttle(s: ShuttleState, dt: number = SIM_DT): void {
  copyInto(s.prevPos, s.pos);
  if (s.phase !== 'flight') return;

  const h = dt / SHUTTLE.substeps;
  for (let i = 0; i < SHUTTLE.substeps; i++) {
    const before = clone(s.pos);
    integrate(s.pos, s.vel, h);
    s.flightTime += h;
    if (s.pos.z > s.apexZ) s.apexZ = s.pos.z;

    // Перетин площини сітки (y = 0).
    if (!s.hitNet && before.y !== 0 && Math.sign(before.y) !== Math.sign(s.pos.y)) {
      const t = before.y / (before.y - s.pos.y);
      const cx = before.x + (s.pos.x - before.x) * t;
      const cz = before.z + (s.pos.z - before.z) * t;
      const clearance = cz - netHeightAt(cx);
      if (s.netClearance === null) s.netClearance = clearance;
      if (clearance < 0 && Math.abs(cx) <= NET.postX) {
        // Волан у сітці: гаситься і падає на бік того, хто бив.
        s.hitNet = true;
        const back = Math.sign(before.y) || 1;
        s.pos.x = cx;
        s.pos.y = back * 0.03;
        s.pos.z = Math.max(cz, 0.01);
        s.vel.x *= 0.05;
        s.vel.y = back * 0.4;
        s.vel.z = Math.min(s.vel.z, 0) * 0.1;
      }
    }

    // Підлога.
    if (s.pos.z <= 0) {
      const t = before.z / (before.z - s.pos.z || 1);
      s.flightTime -= h * (1 - t);
      s.pos.x = before.x + (s.pos.x - before.x) * t;
      s.pos.y = before.y + (s.pos.y - before.y) * t;
      s.pos.z = 0;
      s.vel.x = s.vel.y = s.vel.z = 0;
      s.phase = 'landed';
      s.landing = clone(s.pos);
      return;
    }
  }
}
