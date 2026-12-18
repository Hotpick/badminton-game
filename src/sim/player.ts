import type { PlayerInput } from '../input/types';
import { COURT, GRAVITY, SIM_DT } from './constants';
import type { Vec3 } from './vec3';
import { swingMoveFactor, type Swing } from './swing';

/**
 * Гравець: рух по своїй половині з інерцією, split-step, випад, стрибок.
 * Усі числа — для елітного одиночника; див. PLAYER нижче.
 */

export type Side = 1 | -1; // 1 — P1 (низ екрана, y > 0), −1 — P2 (верх, y < 0)

export type PlayerMode = 'ground' | 'split' | 'jump' | 'lunge' | 'recover';

/** Для анімації: який крок зараз виконується. */
export type Footwork = 'idle' | 'chasse' | 'run' | 'backpedal';

export interface PlayerState {
  side: Side;
  pos: { x: number; y: number };
  prevPos: { x: number; y: number };
  vel: { x: number; y: number };
  /** Підйом тіла над підлогою (стрибок, split-step). */
  z: number;
  prevZ: number;
  vz: number;
  mode: PlayerMode;
  modeTime: number;
  /** Тривалість поточного стану lunge/recover. */
  modeDuration: number;
  lungeDir: { x: number; y: number };
  /** Скільки ще триває «завантажений» перший крок після split-step. */
  loaded: number;
  /** 0..1 — стійкість. Падає від випадів, різкого гальмування, приземлень. Впливатиме на якість удару. */
  balance: number;
  /** 0..1 — накопичена втома. null у режимах без витривалості. */
  fatigue: number | null;
  footwork: Footwork;
  /** Час (с симуляції) останнього приземлення після split-step. */
  lastSplitLand: number | null;
  time: number;
  /** Поточний замах ракеткою (див. swing.ts). Керує ним World. */
  swing: Swing | null;
  /** Скільки секунд гравець уже стоїть (швидкість < READY.slowSpeed). Основа готовності до удару. */
  settled: number;
  /** Скільки ще триває відновлення після власного удару (повільніший розгін), с. */
  shotRecovery: number;
  /**
   * База: куди повертатися між ударами. Залежить від власного останнього удару (`baseAfter` у shots.ts),
   * її ставить World. Нею користуються автоповернення, AI і маркер на корті.
   */
  base: { x: number; y: number };
}

/**
 * Готовність до удару: хто встиг стати під волан, б'є все; хто прибіг в останню мить — слабше
 * (див. READINESS у shots.ts і docs/specs/S001-court-positioning.md).
 */
export const READY = {
  /** Нижче цієї швидкості гравець «стоїть», м/с. */
  slowSpeed: 1.0,
  /**
   * У вікні удару (після відпуску) поріг вищий: стік у цю мить і цілить, і зсуває тіло — це приціл, а не біг.
   * Під час заряду — звичайний поріг: хто ще йде до волана, заряджаючи, — запізнюється.
   */
  swingSpeed: 1.5,
  /** За скільки стояння готовність доходить до 1, с. */
  time: 0.25,
} as const;

/** 0..1 — наскільки гравець устиг підготуватися до удару. */
export function readiness(p: Pick<PlayerState, 'settled'>): number {
  return Math.min(1, p.settled / READY.time);
}

/**
 * Відновлення після власного удару: розгін слабшає на `accel` (гальма — ні).
 * Стрибковий смеш — найдовше (рахується з приземлення), удар зверху — середньо, решта — коротко.
 * Випад має своє відновлення (`lungeRecover`).
 */
export const SHOT_RECOVERY = {
  overhead: 0.25,
  jump: 0.4,
  other: 0.1,
  accel: 0.35,
} as const;

export const STAMINA = {
  lungeCost: 0.16,
  lungeRunUpCost: 0.08,
  jumpCost: 0.08,
  jumpRunUpCost: 0.06,
  jumpSmashCost: 0.14,
  fatigueThreshold: 0.47,
  maxAccelLoss: 0.25,
  recoveryPerSecond: 0.065,
  recoveryMaxSpeed: 2.5,
  fatigueRetainedBetweenPoints: 0.65,
} as const;

export function spendStamina(p: PlayerState, cost: number): void {
  if (p.fatigue !== null) p.fatigue = Math.min(1, p.fatigue + cost);
}

export interface Assist {
  /** Повертатися в базову позицію, коли немає вводу. */
  autoReturn: boolean;
}

export const PLAYER = {
  /** Максимальна швидкість уперед (до сітки), м/с. */
  speedForward: 5.0,
  /** Убік (chassé), м/с. */
  speedSide: 4.0,
  /** Назад (chassé назад / cross-step), м/с. */
  speedBack: 3.6,
  accel: 10,
  /** Прискорення першого кроку після вчасного split-step. */
  accelLoaded: 19,
  loadedTime: 0.3,
  brake: 16,
  /** Висота split-step ≈ 5 см → у повітрі ≈ 0.2 с. */
  splitVz: 0.99,
  /** Стрибок ≈ 0.45 м → у повітрі ≈ 0.6 с. */
  jumpVz: 2.95,
  lungeTime: 0.3,
  lungeRecover: 0.4,
  lungeSpeed: 5.5,
  /** Випад гальмує з частки `lungeBrakeAt` тривалості з уповільненням `lungeBrake` (м/с²). */
  lungeBrakeAt: 0.45,
  lungeBrake: 30,
  jumpRecover: 0.15,
  /** Скільки гравець може вийти за лінії корту (м). */
  outOfCourt: 1.0,
  /** Найближче до сітки (м). */
  netGap: 0.25,
  /** Базова позиція: трохи позаду центру своєї половини. */
  baseDepth: 3.6,
  /**
   * Досяжність ракеткою: горизонтально ~1.35 м від центру тіла (плече + рука + ракетка),
   * на будь-якій висоті від низької стійки до плеча; над плечем — купол до ~2.75 м.
   * Нижче lowZ — лише у випаді.
   */
  shoulderZ: 1.45,
  reachH: 1.35,
  reachV: 1.3,
  lowZ: 0.25,
  lungeLowZ: 0.05,
} as const;

export function createPlayer(side: Side, stamina = false): PlayerState {
  const y = side * PLAYER.baseDepth;
  return {
    side,
    pos: { x: 0, y },
    prevPos: { x: 0, y },
    vel: { x: 0, y: 0 },
    z: 0,
    prevZ: 0,
    vz: 0,
    mode: 'ground',
    modeTime: 0,
    modeDuration: 0,
    lungeDir: { x: 0, y: -side },
    loaded: 0,
    balance: 1,
    fatigue: stamina ? 0 : null,
    footwork: 'idle',
    lastSplitLand: null,
    time: 0,
    swing: null,
    settled: READY.time,
    shotRecovery: 0,
    base: defaultBase(side),
  };
}

/** База на початку розіграшу: центр, `baseDepth` від сітки. */
export function defaultBase(side: Side): { x: number; y: number } {
  return { x: 0, y: side * PLAYER.baseDepth };
}

/** Почати відновлення після власного удару. `overhead` — удар зверху (з землі чи в стрибку). */
export function startShotRecovery(p: PlayerState, overhead: boolean): void {
  if (isLunging(p)) return;
  p.shotRecovery = p.mode === 'jump' ? SHOT_RECOVERY.jump : overhead ? SHOT_RECOVERY.overhead : SHOT_RECOVERY.other;
}

function isLunging(p: Pick<PlayerState, 'mode' | 'modeDuration'>): boolean {
  return p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration === PLAYER.lungeRecover);
}

/** Розкласти напрямок на «уперед до сітки» і «вбік» відносно гравця. */
function relative(p: PlayerState, d: { x: number; y: number }) {
  return { fwd: -p.side * d.y, side: d.x };
}

/** Максимальна швидкість у напрямку d (одиничний): еліпс між уперед/назад і вбік. */
export function maxSpeedIn(p: PlayerState, d: { x: number; y: number }): number {
  const r = relative(p, d);
  const vF = r.fwd >= 0 ? PLAYER.speedForward : PLAYER.speedBack;
  const a = r.fwd / vF;
  const b = r.side / PLAYER.speedSide;
  const k = Math.hypot(a, b);
  return k > 1e-9 ? 1 / k : PLAYER.speedSide;
}

function setMode(p: PlayerState, mode: PlayerMode, duration = 0): void {
  p.mode = mode;
  p.modeTime = 0;
  p.modeDuration = duration;
}

function startSplit(p: PlayerState): void {
  setMode(p, 'split');
  p.vz = PLAYER.splitVz;
}

/** Ручний split-step (або від асиста). Тільки з землі. */
export function requestSplit(p: PlayerState): boolean {
  if (p.mode !== 'ground' && p.mode !== 'recover') return false;
  startSplit(p);
  return true;
}

/** Випад у напрямку `dir` (одиничний вектор). Гравцю — автоматично з кнопки удару; AI і тестам — `lungePressed`. */
export function startLunge(p: PlayerState, dir: { x: number; y: number }): void {
  p.lungeDir = dir;
  const along = p.vel.x * dir.x + p.vel.y * dir.y;
  const runUp = Math.min(1, Math.max(0, along) / PLAYER.speedForward);
  spendStamina(p, STAMINA.lungeCost + STAMINA.lungeRunUpCost * runUp);
  const speed = Math.max(along, 0) * 0.5 + PLAYER.lungeSpeed;
  p.vel = { x: dir.x * speed, y: dir.y * speed };
  p.balance = Math.max(0, p.balance - 0.35);
  // Випад — правильна техніка біля сітки, а не запізнення: готовність повна (ціна — баланс і відновлення).
  p.settled = Math.max(p.settled, READY.time);
  setMode(p, 'lunge', PLAYER.lungeTime);
}

/** Кнопка стрибка (Shift/LT): стрибок на місці або з розбігу (scissor/jump smash). Випад — з кнопки удару. */
function jump(p: PlayerState): void {
  const runUp = Math.min(1, Math.hypot(p.vel.x, p.vel.y) / PLAYER.speedForward);
  spendStamina(p, STAMINA.jumpCost + STAMINA.jumpRunUpCost * runUp);
  p.vz = PLAYER.jumpVz;
  p.vel = { x: p.vel.x * 0.9, y: p.vel.y * 0.9 };
  setMode(p, 'jump');
}

/** Скриптований випад у напрямку стіку (якщо стік не натиснуто — нічого). */
function scriptedLunge(p: PlayerState, input: PlayerInput): void {
  const m = input.move;
  const mag = Math.hypot(m.x, m.y);
  if (mag > 0.5) startLunge(p, { x: m.x / mag, y: m.y / mag });
}

function approach(p: PlayerState, target: { x: number; y: number }, accel: number, brake: number, dt: number, firstStepFactor = 1): void {
  const dvx = target.x - p.vel.x;
  const dvy = target.y - p.vel.y;
  const dv = Math.hypot(dvx, dvy);
  if (dv < 1e-9) return;
  // Розгін — якщо ціль у напрямку поточного руху і швидша; інакше — гальмування/зміна напрямку.
  const speeding = target.x * p.vel.x + target.y * p.vel.y > 0 && Math.hypot(target.x, target.y) >= Math.hypot(p.vel.x, p.vel.y);
  const starting = p.vel.x === 0 && p.vel.y === 0;
  const limit = (speeding ? accel : brake) * (speeding || starting ? firstStepFactor : 1) * dt;
  const k = Math.min(1, limit / dv);
  p.vel.x += dvx * k;
  p.vel.y += dvy * k;
  // Різке гальмування на швидкості трохи збиває баланс.
  if (!speeding && Math.hypot(p.vel.x, p.vel.y) > 3) p.balance = Math.max(0, p.balance - 0.5 * dt);
}

export function stepPlayer(p: PlayerState, input: PlayerInput, assist: Assist, dt: number = SIM_DT, recoverStamina = true): void {
  p.prevPos = { ...p.pos };
  p.prevZ = p.z;
  p.time += dt;
  p.modeTime += dt;
  p.loaded = Math.max(0, p.loaded - dt);

  const onGround = p.mode === 'ground' || p.mode === 'recover';
  if (onGround && input.splitPressed) startSplit(p);
  else if (onGround && input.lungePressed) scriptedLunge(p, input);
  else if (onGround && input.explosivePressed) jump(p);

  const m = input.move;
  const mag = Math.min(1, Math.hypot(m.x, m.y));

  switch (p.mode) {
    case 'ground':
    case 'recover': {
      let target = { x: 0, y: 0 };
      if (mag > 0.05) {
        const d = { x: m.x / mag, y: m.y / mag };
        const v = maxSpeedIn(p, d) * mag * swingMoveFactor(p.swing);
        target = { x: d.x * v, y: d.y * v };
      } else if (assist.autoReturn && p.mode === 'ground') {
        const bx = p.base.x - p.pos.x;
        const by = p.base.y - p.pos.y;
        const dist = Math.hypot(bx, by);
        if (dist > 0.15) {
          const d = { x: bx / dist, y: by / dist };
          const v = Math.min(maxSpeedIn(p, d) * 0.6, dist * 3);
          target = { x: d.x * v, y: d.y * v };
        }
      }
      const afterShot = p.shotRecovery > 0 ? SHOT_RECOVERY.accel : 1;
      p.shotRecovery = Math.max(0, p.shotRecovery - dt);
      const recovering = p.mode === 'recover' ? 0.35 : 1;
      const slow = Math.min(recovering, afterShot) * swingMoveFactor(p.swing);
      const accel = (p.loaded > 0 ? PLAYER.accelLoaded : PLAYER.accel) * slow;
      const fatigue = p.mode === 'recover' ? p.fatigue ?? 0 : 0;
      const firstStepLoss = STAMINA.maxAccelLoss * Math.max(0, fatigue - STAMINA.fatigueThreshold) / (1 - STAMINA.fatigueThreshold);
      // Заряд гальмує розгін, але не гальма: гравець, що заряджає, стає, а не ковзає.
      approach(p, target, accel, PLAYER.brake * recovering, dt, 1 - firstStepLoss);
      if (p.mode === 'recover' && p.modeTime >= p.modeDuration) setMode(p, 'ground');
      break;
    }
    case 'split':
    case 'jump': {
      // У повітрі напрямок не змінити — лише легке тертя для split-step.
      if (p.mode === 'split') {
        p.vel.x *= 1 - 2 * dt;
        p.vel.y *= 1 - 2 * dt;
      }
      p.vz -= GRAVITY * dt;
      p.z += p.vz * dt;
      if (p.z <= 0) {
        p.z = 0;
        p.vz = 0;
        if (p.mode === 'split') {
          p.loaded = PLAYER.loadedTime;
          p.lastSplitLand = p.time;
          setMode(p, 'ground');
        } else {
          const hard = Math.hypot(p.vel.x, p.vel.y) > 2.5;
          p.balance = Math.max(0, p.balance - (hard ? 0.3 : 0.15));
          setMode(p, 'recover', PLAYER.jumpRecover);
        }
      }
      break;
    }
    case 'lunge': {
      // Випад: вибух, потім «упор» ногою — швидке гальмування до кінця фази.
      const t = p.modeTime / p.modeDuration;
      if (t > PLAYER.lungeBrakeAt) approach(p, { x: 0, y: 0 }, 0, PLAYER.lungeBrake, dt);
      if (p.modeTime >= p.modeDuration) {
        p.vel = { x: 0, y: 0 };
        setMode(p, 'recover', PLAYER.lungeRecover);
      }
      break;
    }
  }

  p.pos.x += p.vel.x * dt;
  p.pos.y += p.vel.y * dt;
  confine(p);

  // Баланс відновлюється, коли гравець стоїть на ногах.
  if (p.mode === 'ground') p.balance = Math.min(1, p.balance + 0.9 * dt);
  // Готовність росте, поки гравець стоїть; біг її скидає. У повітрі (split, стрибок) — заморожена.
  if (p.mode === 'ground' || p.mode === 'recover') {
    const aiming = p.swing?.phase === 'swing';
    p.settled = Math.hypot(p.vel.x, p.vel.y) < (aiming ? READY.swingSpeed : READY.slowSpeed) ? p.settled + dt : 0;
  }
  if (recoverStamina && p.fatigue !== null && p.mode === 'ground' && Math.hypot(p.vel.x, p.vel.y) <= STAMINA.recoveryMaxSpeed) {
    p.fatigue = Math.max(0, p.fatigue - STAMINA.recoveryPerSecond * dt);
  }

  p.footwork = classify(p);
}

/** Межі, в яких `confine` тримає гравця на його половині (м). */
export function playerBounds(side: Side): { maxX: number; minY: number; maxY: number } {
  const far = COURT.halfLength + PLAYER.outOfCourt;
  return {
    maxX: COURT.doublesHalfWidth + PLAYER.outOfCourt,
    minY: side === 1 ? PLAYER.netGap : -far,
    maxY: side === 1 ? far : -PLAYER.netGap,
  };
}

/** Не пускати через сітку і далеко за межі корту. */
function confine(p: PlayerState): void {
  const { maxX, minY, maxY } = playerBounds(p.side);
  const clampAxis = (v: number, lo: number, hi: number, axis: 'x' | 'y') => {
    if (v < lo || v > hi) p.vel[axis] = 0;
    return Math.min(hi, Math.max(lo, v));
  };
  p.pos.x = clampAxis(p.pos.x, -maxX, maxX, 'x');
  p.pos.y = clampAxis(p.pos.y, minY, maxY, 'y');
}

function classify(p: PlayerState): Footwork {
  const speed = Math.hypot(p.vel.x, p.vel.y);
  if (speed < 0.3) return 'idle';
  const r = relative(p, { x: p.vel.x / speed, y: p.vel.y / speed });
  if (Math.abs(r.side) > Math.abs(r.fwd)) return 'chasse';
  return r.fwd > 0 ? 'run' : 'backpedal';
}

/** Еліпсоїд досяжності ракеткою: центр (плече) і радіуси. Випад зсуває центр уперед і вниз. */
/** Те, від чого залежить досяжність: позиція, підйом і випад. */
export type ReachState = Pick<PlayerState, 'pos' | 'z' | 'mode' | 'modeTime' | 'modeDuration' | 'lungeDir'>;

export function bodySnapshot(p: PlayerState): ReachState {
  return { pos: { ...p.pos }, z: p.z, mode: p.mode, modeTime: p.modeTime, modeDuration: p.modeDuration, lungeDir: p.lungeDir };
}

export function reachVolume(p: ReachState): { cx: number; cy: number; cz: number; rh: number; rv: number } {
  let cx = p.pos.x;
  let cy = p.pos.y;
  let cz = PLAYER.shoulderZ + p.z;
  let rh: number = PLAYER.reachH;
  if (p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration === PLAYER.lungeRecover)) {
    const t = p.mode === 'lunge' ? Math.min(1, p.modeTime / (p.modeDuration * 0.5)) : 1 - p.modeTime / p.modeDuration;
    cx += p.lungeDir.x * 0.55 * t;
    cy += p.lungeDir.y * 0.55 * t;
    cz -= 0.45 * t;
    rh += 0.15 * t;
  }
  return { cx, cy, cz, rh, rv: PLAYER.reachV };
}

export function inReach(p: ReachState, point: Vec3): boolean {
  const r = reachVolume(p);
  const lunging = p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration === PLAYER.lungeRecover);
  const low = (lunging ? PLAYER.lungeLowZ : PLAYER.lowZ) + p.z;
  if (point.z < low) return false;
  const h = Math.hypot(point.x - r.cx, point.y - r.cy) / r.rh;
  // Нижче плеча — циліндр (гравець присідає), вище — купол.
  if (point.z <= r.cz) return h <= 1;
  const v = (point.z - r.cz) / r.rv;
  return h * h + v * v <= 1;
}

/** Оцінка split-step відносно моменту удару суперника. */
export type SplitGrade = 'perfect' | 'good' | 'early' | 'late' | 'none';

export function gradeSplit(landTime: number | null, opponentHitTime: number): SplitGrade {
  if (landTime === null) return 'none';
  const d = landTime - opponentHitTime;
  if (d < -0.6 || d > 0.4) return 'none';
  if (Math.abs(d) <= 0.07) return 'perfect';
  if (Math.abs(d) <= 0.16) return 'good';
  return d < 0 ? 'early' : 'late';
}
