import { emptyInput, type PlayerInput, type ShotFamily } from '../input/types';
import { AI_LEVELS, AiPlayer } from '../ai/aiPlayer';
import { COURT, SIM_DT, inSinglesCourt, netHeightAt } from '../sim/constants';
import { PLAYER, type PlayerState, type Side, createPlayer, inReach, maxSpeedIn, stepPlayer } from '../sim/player';
import { serveSpot } from '../sim/rules';
import type { ShotPreset } from '../sim/shotPresets';
import { positionError, strokeFor, type ShotType } from '../sim/shots';
import { stepSwing } from '../sim/swing';
import { predictFlight, solveForApex, solveShot, velocityFrom } from '../sim/trajectory';
import { type Vec3, clone, v3 } from '../sim/vec3';
import { World } from '../sim/world';

/**
 * Лабораторія ударів: сценарний розіграш «робот подає → гравець біжить → б'є».
 * Рух іде через справжній stepPlayer (ліміти PLAYER), замах — через stepSwing,
 * а момент і точка контакту задані сценарієм: обід зустрічає волан точно в кадрі контакту.
 * Увесь розіграш рахується наперед кадрами по SIM_DT, тож його можна сповільнювати, ставити на паузу й повторювати.
 */

/** Бік удару: форхенд, «через голову» (над головою зліва, боком) або справжній бекхенд. */
export type LabHand = 'auto' | 'fh' | 'rth' | 'bh';
export type LabScenario = 'shot' | 'body';

export interface LabOptions {
  seed: number;
  preset: ShotPreset;
  hand: LabHand;
  /** Зафіксована точка удару (підлога); null — випадкова в зоні удару. */
  contact: { x: number; y: number } | null;
  /** Зафіксована ціль; null — випадкова в зоні удару. */
  target: { x: number; y: number } | null;
  scenario: LabScenario;
}

export interface LabFrame {
  p1: PlayerState;
  /** AI-суперник (лише сценарій «удар у тіло»). */
  p2: PlayerState | null;
  shuttle: Vec3;
  shuttleVel: Vec3;
  /** Волан у руці подавальника. */
  held: boolean;
}

export type BodyVerdict = 'returned' | 'body' | 'body-then-contact' | 'missed';

export interface LabEvent {
  step: number;
  kind: 'feed' | 'contact' | 'p2-contact' | 'body' | 'land';
  pos?: Vec3;
  shot?: ShotType;
  speed?: number;
}

export interface LabRally {
  opts: LabOptions;
  frames: LabFrame[];
  events: LabEvent[];
  /** Звідки подає робот (null — подача гравця). */
  robot: Vec3 | null;
  contactStep: number;
  contact: Vec3;
  shot: ShotType;
  family: ShotFamily;
  forehand: boolean;
  /** Бекхенд над головою спиною до сітки (а не «через голову»). */
  trueBackhand: boolean;
  target: { x: number; y: number };
  /** Швидкість вильоту після удару, м/с. */
  outSpeed: number;
  /** Подачу робота довелося сповільнити, щоб гравець устиг. */
  feedSlowed: boolean;
  /** Чи волан у зоні досяжності гравця в кадрі контакту (за сим-моделлю). */
  inReach: boolean;
  positionError: number;
  landing: Vec3 | null;
  outcome: 'in' | 'out' | 'net' | null;
  bodyVerdict: BodyVerdict | null;
}

/** Детермінований генератор (mulberry32). */
export function labRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type FinalStep = 'none' | 'jump' | 'lunge';
/** Як робот подає: апекс (свічка) або швидкість (плаский/вниз). */
type FeedKnob = { kind: 'apex'; range: [number, number] } | { kind: 'speed'; range: [number, number] };

interface LabSpec {
  shot: ShotType;
  family: ShotFamily;
  /** Скільки тримати замах (сила = charge / 0.5). */
  charge: number;
  final: FinalStep;
  /** Зона точки удару: глибина від сітки й висота контакту. */
  depth: [number, number];
  height: [number, number];
  /** Робот: глибина від сітки, висота удару. */
  robotDepth: [number, number];
  robotZ: number;
  feed: FeedKnob;
  /** Ціль на половині суперника: глибина від сітки. */
  targetDepth: [number, number];
  serve?: boolean;
  /** Бік удару, незалежно від вибору в лабораторії (бекхенд із задньої лінії). */
  hand?: Exclude<LabHand, 'auto'>;
  /** Точка удару вбік: |x| у цих межах; знак — `side` або випадковий. */
  across?: [number, number];
  /** −1 — ліворуч від гравця P1 (бекхенд), +1 — праворуч. */
  side?: -1 | 1;
  /** Напрямок удару: по діагоналі (крос) або вздовж лінії. */
  dir?: 'cross' | 'straight';
}

const OVERHEAD_FEED: Pick<LabSpec, 'robotDepth' | 'robotZ' | 'feed'> = { robotDepth: [1.0, 2.2], robotZ: 0.55, feed: { kind: 'apex', range: [5, 8] } };

export const LAB_SPECS: Record<string, LabSpec> = {
  'clear-def': { shot: 'clear', family: 'high', charge: 0.4, final: 'none', depth: [4.8, 6.1], height: [2.3, 2.55], ...OVERHEAD_FEED, targetDepth: [5.7, 6.4] },
  'clear-att': { shot: 'clear-att', family: 'flat', charge: 0.35, final: 'none', depth: [4.6, 5.9], height: [2.3, 2.55], ...OVERHEAD_FEED, targetDepth: [5.5, 6.3] },
  'drop-slow': { shot: 'drop', family: 'soft', charge: 0.2, final: 'none', depth: [4.6, 6.0], height: [2.3, 2.55], ...OVERHEAD_FEED, targetDepth: [0.7, 1.7] },
  'drop-fast': { shot: 'drop-fast', family: 'soft', charge: 0.35, final: 'none', depth: [4.6, 6.0], height: [2.3, 2.55], ...OVERHEAD_FEED, targetDepth: [1.8, 2.8] },
  smash: { shot: 'smash', family: 'power', charge: 0.5, final: 'none', depth: [3.8, 5.4], height: [2.35, 2.55], ...OVERHEAD_FEED, targetDepth: [3.4, 5.4] },
  'smash-jump': {
    shot: 'smash-jump', family: 'power', charge: 0.5, final: 'jump', depth: [3.4, 4.8], height: [2.85, 3.0],
    robotDepth: [1.2, 2.2], robotZ: 0.55, feed: { kind: 'apex', range: [4.5, 6.5] }, targetDepth: [3.2, 5.0],
  },
  drive: {
    shot: 'drive', family: 'flat', charge: 0.2, final: 'none', depth: [2.8, 4.2], height: [1.15, 1.6],
    robotDepth: [3.0, 4.2], robotZ: 1.3, feed: { kind: 'speed', range: [18, 30] }, targetDepth: [3.6, 5.6],
  },
  lift: {
    shot: 'lift', family: 'high', charge: 0.3, final: 'lunge', depth: [0.9, 1.7], height: [0.35, 0.7],
    robotDepth: [4.8, 5.8], robotZ: 2.4, feed: { kind: 'speed', range: [16, 22] }, targetDepth: [5.6, 6.4],
  },
  net: {
    shot: 'net-shot', family: 'soft', charge: 0.12, final: 'lunge', depth: [0.7, 1.3], height: [0.6, 1.1],
    robotDepth: [0.9, 1.5], robotZ: 0.8, feed: { kind: 'speed', range: [6, 9] }, targetDepth: [0.35, 1.0],
  },
  'serve-short': {
    shot: 'serve-short', family: 'soft', charge: 0.15, final: 'none', depth: [0, 0], height: [0, 0],
    robotDepth: [0, 0], robotZ: 0, feed: { kind: 'apex', range: [0, 0] }, targetDepth: [COURT.shortServiceLine + 0.1, COURT.shortServiceLine + 0.5], serve: true,
  },
  'serve-high': {
    shot: 'serve-high', family: 'high', charge: 0.45, final: 'none', depth: [0, 0], height: [0, 0],
    robotDepth: [0, 0], robotZ: 0, feed: { kind: 'apex', range: [0, 0] }, targetDepth: [6.0, 6.5], serve: true,
  },
  // Крос-дроп, slice і reverse slice — із бокових зон, щоб було видно напрямок.
  'drop-cross': {
    shot: 'drop', family: 'soft', charge: 0.2, final: 'none', depth: [4.6, 6.0], height: [2.3, 2.55], ...OVERHEAD_FEED,
    targetDepth: [0.8, 1.8], across: [0.9, 2.0], dir: 'cross',
  },
  'slice-drop': {
    shot: 'slice-drop', family: 'soft', charge: 0.3, final: 'none', depth: [4.6, 6.0], height: [2.3, 2.55], ...OVERHEAD_FEED,
    targetDepth: [1.3, 2.3], across: [0.9, 2.0], dir: 'cross',
  },
  'reverse-slice': {
    shot: 'reverse-slice', family: 'soft', charge: 0.3, final: 'none', depth: [4.6, 6.0], height: [2.3, 2.55], ...OVERHEAD_FEED,
    targetDepth: [1.3, 2.3], across: [0.9, 2.0], dir: 'straight',
  },
  'smash-half': { shot: 'smash-half', family: 'power', charge: 0.25, final: 'none', depth: [3.8, 5.4], height: [2.35, 2.55], ...OVERHEAD_FEED, targetDepth: [4.6, 5.6] },
  'smash-stick': { shot: 'smash-stick', family: 'power', charge: 0.1, final: 'none', depth: [3.6, 4.8], height: [2.3, 2.5], ...OVERHEAD_FEED, targetDepth: [4.6, 5.4] },
  // Бекхенд із заднього лівого кута: спиною до сітки (trueBackhand).
  'bh-clear': {
    shot: 'clear', family: 'high', charge: 0.4, final: 'none', depth: [4.9, 6.0], height: [2.25, 2.45], ...OVERHEAD_FEED,
    targetDepth: [5.0, 6.2], hand: 'bh', across: [0.8, 2.0], side: -1,
  },
  'bh-drop': {
    shot: 'drop', family: 'soft', charge: 0.2, final: 'none', depth: [4.9, 6.0], height: [2.25, 2.45], ...OVERHEAD_FEED,
    targetDepth: [0.8, 1.8], hand: 'bh', across: [0.8, 2.0], side: -1,
  },
  push: {
    shot: 'push', family: 'flat', charge: 0.15, final: 'none', depth: [1.6, 2.2], height: [1.0, 1.4],
    robotDepth: [1.2, 2.0], robotZ: 1.0, feed: { kind: 'speed', range: [9, 13] }, targetDepth: [2.4, 3.6],
  },
  // Блок: робот смешить, гравець підставляє ракетку збоку.
  block: {
    shot: 'block', family: 'soft', charge: 0.1, final: 'none', depth: [3.2, 4.0], height: [0.8, 1.2],
    robotDepth: [3.8, 4.8], robotZ: 2.6, feed: { kind: 'speed', range: [24, 32] }, targetDepth: [0.6, 1.5], across: [0.3, 1.2],
  },
  'cross-net': {
    shot: 'cross-net', family: 'soft', charge: 0.12, final: 'lunge', depth: [0.7, 1.3], height: [0.6, 1.1],
    robotDepth: [0.9, 1.5], robotZ: 0.8, feed: { kind: 'speed', range: [6, 9] }, targetDepth: [0.4, 1.0], across: [0.8, 2.0], dir: 'cross',
  },
  // Kill: робот лишив волан над сіткою.
  'net-kill': {
    shot: 'net-kill', family: 'power', charge: 0.3, final: 'none', depth: [0.7, 1.0], height: [2.05, 2.3],
    robotDepth: [1.0, 1.8], robotZ: 0.5, feed: { kind: 'apex', range: [2.6, 3.2] }, targetDepth: [3.0, 4.2],
  },
  'lift-att': {
    shot: 'lift-att', family: 'power', charge: 0.3, final: 'lunge', depth: [0.9, 1.7], height: [0.35, 0.7],
    robotDepth: [4.8, 5.8], robotZ: 2.4, feed: { kind: 'speed', range: [16, 22] }, targetDepth: [5.6, 6.4],
  },
  'serve-flick': {
    shot: 'serve-flick', family: 'power', charge: 0.3, final: 'none', depth: [0, 0], height: [0, 0],
    robotDepth: [0, 0], robotZ: 0, feed: { kind: 'apex', range: [0, 0] }, targetDepth: [5.8, 6.4], serve: true,
  },
  'serve-drive': {
    shot: 'serve-drive', family: 'flat', charge: 0.25, final: 'none', depth: [0, 0], height: [0, 0],
    robotDepth: [0, 0], robotZ: 0, feed: { kind: 'apex', range: [0, 0] }, targetDepth: [4.6, 5.8], serve: true,
  },
};

const SIDE: Side = 1;
/** Робот б'є через стільки секунд після старту (гравець стоїть на базі). */
const FEED_AT = 0.5;
/** Подача гравця — через стільки секунд. */
const SERVE_AT = 0.9;
/** Release за стільки кроків до контакту: контакт на 2-му кроці вікна (як з асистом таймінгу). */
const RELEASE_STEPS = 3;
const SPLIT_AIR = 0.2;
const JUMP_LEAD = 0.29;
const LUNGE_LEAD = 0.2;
/** На скільки далі за точку тіла в контакті біжить гравець у справжньому бекхенді, м. */
const TRUE_BACKHAND_THROUGH = 0.8;
/** Найвища точка контакту справжнього бекхенду на відході, м (вище корпус на ходу не дотягує). */
const TRUE_BACKHAND_TOP = 2.32;

const lerpR = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();

/** Де має стояти тіло відносно точки контакту (м): праворуч і вперед від гравця. */
function bodyOffset(spec: LabSpec, forehand: boolean, contactZ: number, trueBackhand: boolean): { right: number; fwd: number } {
  const hand = forehand ? 1 : -1;
  if (spec.final === 'lunge') return { right: 0.25 * hand, fwd: 0.7 };
  // Справжній бекхенд: волан далеко ліворуч, біля правого плеча гравця, що стоїть спиною до сітки.
  if (contactZ >= 2.0) return forehand ? { right: 0.22, fwd: 0.32 } : trueBackhand ? { right: -0.5, fwd: 0.1 } : { right: -0.3, fwd: 0.25 };
  return { right: 0.5 * hand, fwd: 0.55 };
}

interface FeedSolution {
  vel: Vec3;
  samples: Vec3[];
  /** Крок польоту, на якому волан у точці контакту. */
  k: number;
}

/**
 * Подача робота, що проходить через (C.x, C.y) на висоті C.z (на низхідній частині для свічок).
 * Бісекція за довжиною польоту (апекс) або кутом вильоту (швидкість).
 */
function solveFeed(robot: Vec3, c: Vec3, knob: FeedKnob, value: number): FeedSolution | null {
  const dx = c.x - robot.x;
  const dy = c.y - robot.y;
  const D = Math.hypot(dx, dy);
  const ux = dx / D;
  const uy = dy / D;
  const evalAt = (u: number): { f: number; sol: FeedSolution } | null => {
    let vel: Vec3;
    if (knob.kind === 'apex') {
      // u — наскільки далі за точку удару впала б свічка з апексом `value`.
      const s = solveForApex(robot, { x: robot.x + ux * (D + u), y: robot.y + uy * (D + u) }, value);
      if (!s) return null;
      vel = s.vel;
    } else {
      vel = velocityFrom(value, u, ux, uy);
    }
    const samples = predictFlight(robot, vel).samples;
    for (let k = 1; k < samples.length; k++) {
      const s = samples[k];
      const h = (s.x - robot.x) * ux + (s.y - robot.y) * uy;
      if (h >= D) return { f: s.z - c.z, sol: { vel, samples, k } };
    }
    return { f: -10, sol: { vel, samples, k: samples.length - 1 } };
  };
  // Сітка: подача мусить її перелетіти.
  const clearsNet = (sol: FeedSolution) => {
    const s = sol.samples;
    for (let k = 1; k <= sol.k; k++) if (Math.sign(s[k - 1].y) !== Math.sign(s[k].y) && s[k].z < netHeightAt(s[k].x) + 0.04) return false;
    return true;
  };
  // Скан параметра: кожна зміна знаку f — кандидат (нижня й верхня гілки), бісекція, перший придатний.
  const [from, to, n] = knob.kind === 'apex' ? [0.05, 8, 16] : [(-40 * Math.PI) / 180, (80 * Math.PI) / 180, 120];
  const us = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  // Лениво: свічка (апекс) дорога, а перша зміна знаку зазвичай і є відповіддю.
  const fs: (ReturnType<typeof evalAt> | undefined)[] = [];
  const fAt = (i: number) => (fs[i] === undefined ? (fs[i] = evalAt(us[i])) : fs[i]);
  for (let i = 1; i <= n; i++) {
    const a = fAt(i - 1);
    const b = fAt(i);
    if (!a || !b || (a.f > 0) === (b.f > 0)) continue;
    let lo = us[i - 1];
    let hi = us[i];
    const rising = b.f > 0;
    let best: { f: number; sol: FeedSolution } | null = null;
    for (let j = 0; j < 22; j++) {
      const mid = (lo + hi) / 2;
      const r = evalAt(mid);
      if (!r) break;
      if (!best || Math.abs(r.f) < Math.abs(best.f)) best = r;
      if ((r.f > 0) === rising) hi = mid;
      else lo = mid;
    }
    if (best && Math.abs(best.f) <= 0.05 && clearsNet(best.sol)) return best.sol;
  }
  return null;
}

interface Plan {
  contactStep: number;
  contact: Vec3;
  family: ShotFamily;
  charge: number;
  final: FinalStep;
  forehand: boolean;
  /** Куди бігти (до останнього кроку). */
  goal: { x: number; y: number };
  stroke: ReturnType<typeof strokeFor>;
  serving: boolean;
  splitAt: number | null;
  startPos: { x: number; y: number };
  /**
   * Пробіг за точку (м, напрям від старту до цілі): гравець набігає на волан, а не чекає на місці.
   * Справжній бекхенд у задньому куті б'ють на відході — запізнившись.
   */
  through: number;
  /** Коли рушати з бази, с (null — одразу після split-step). */
  moveAt: number | null;
}

/** Автопілот: вхід гравця на кроці `step`. */
function autopilot(p: PlayerState, plan: Plan, step: number): PlayerInput {
  const input = emptyInput();
  const t = step * SIM_DT;
  const T = plan.contactStep * SIM_DT;
  if (plan.splitAt !== null && Math.abs(t - plan.splitAt) < SIM_DT / 2) input.splitPressed = true;
  const contacted = step > plan.contactStep;
  const moving = !plan.serving && plan.splitAt !== null && t >= (plan.moveAt ?? plan.splitAt + SPLIT_AIR) && !contacted;
  const finalAt = plan.final === 'jump' ? T - JUMP_LEAD : plan.final === 'lunge' ? T - LUNGE_LEAD : Infinity;
  if (moving && t < finalAt) {
    const ax = plan.goal.x - plan.startPos.x;
    const ay = plan.goal.y - plan.startPos.y;
    const an = Math.hypot(ax, ay) || 1;
    const dx = plan.goal.x + (ax / an) * plan.through - p.pos.x;
    const dy = plan.goal.y + (ay / an) * plan.through - p.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.02) {
      const d = { x: dx / dist, y: dy / dist };
      const vmax = maxSpeedIn(p, d);
      const v = Math.min(vmax, Math.sqrt(2 * 0.6 * PLAYER.brake * dist));
      input.move = { x: (d.x * v) / vmax, y: (d.y * v) / vmax };
    }
  }
  if (!contacted && Math.abs(t - finalAt) < SIM_DT / 2) {
    if (plan.final === 'jump') input.explosivePressed = true;
    // Лабораторія ставить рух без World, тож авто-випад тут скриптований — з тим самим випередженням.
    if (plan.final === 'lunge') {
      input.lungePressed = true;
      const dx = plan.contact.x - p.pos.x;
      const dy = plan.contact.y - p.pos.y;
      const n = Math.hypot(dx, dy) || 1;
      input.move = { x: dx / n, y: dy / n };
    } else input.move = { x: 0, y: 0 };
  }
  // Замах: тиснемо за `charge` до контакту, відпускаємо за RELEASE_STEPS кроків до нього.
  const pressStep = plan.contactStep - Math.round(plan.charge / SIM_DT);
  const releaseStep = plan.contactStep - RELEASE_STEPS;
  if (step === pressStep) input.shotPressed = plan.family;
  if (step >= pressStep && step < releaseStep) input.shot[plan.family] = true;
  return input;
}

/** Прогнати гравця за планом. Повертає кадри до `steps`. */
function runPlayer(plan: Plan, steps: number): PlayerState[] {
  const p = createPlayer(SIDE);
  p.pos = { ...plan.startPos };
  p.prevPos = { ...plan.startPos };
  const frames: PlayerState[] = [structuredClone(p)];
  const assist = { autoReturn: false };
  for (let i = 1; i <= steps; i++) {
    assist.autoReturn = i > plan.contactStep + 12;
    const input = autopilot(p, plan, i);
    stepPlayer(p, input, assist);
    const r = stepSwing(p.swing, input, p.time);
    p.swing = r.swing;
    if (p.swing) {
      p.swing.stroke = plan.stroke;
      p.swing.forehand = plan.forehand;
      if (i === plan.contactStep) p.swing.contacted = true;
    }
    frames.push(structuredClone(p));
  }
  return frames;
}

/** Підігнати точку, куди бігти, щоб у кадрі контакту тіло стояло там, де треба. */
function fitGoal(plan: Plan, desired: { x: number; y: number }): { frames: PlayerState[]; err: number } {
  plan.goal = { ...desired };
  let frames: PlayerState[] = [];
  let err = Infinity;
  for (let it = 0; it < 6; it++) {
    frames = runPlayer(plan, plan.contactStep);
    const at = frames[plan.contactStep];
    const ex = desired.x - at.pos.x;
    const ey = desired.y - at.pos.y;
    err = Math.hypot(ex, ey);
    plan.stroke = strokeFor(plan.contact.z, at.z);
    if (err < 0.03) break;
    plan.goal = { x: plan.goal.x + ex, y: plan.goal.y + ey };
  }
  return { frames, err };
}

/**
 * Справжній бекхенд: гравець запізнюється — рушає з бази якомога пізніше, щоб іще встигнути.
 * У контакті він набігає на волан назад, і модель розвертає його спиною до сітки.
 */
function startLate(plan: Plan, desired: { x: number; y: number }, fit: { frames: PlayerState[]; err: number }): { frames: PlayerState[]; err: number } {
  let lo = (plan.splitAt ?? 0) + SPLIT_AIR;
  let hi = plan.contactStep * SIM_DT - 0.3;
  let best = { goal: { ...plan.goal }, moveAt: plan.moveAt, fit };
  for (let i = 0; i < 7 && hi > lo; i++) {
    const mid = (lo + hi) / 2;
    plan.moveAt = mid;
    const f = fitGoal(plan, desired);
    if (f.err < 0.03) {
      best = { goal: { ...plan.goal }, moveAt: mid, fit: f };
      lo = mid;
    } else hi = mid;
  }
  plan.goal = best.goal;
  plan.moveAt = best.moveAt;
  return best.fit;
}

function pickTarget(spec: LabSpec, r: () => number, opts: LabOptions, rightCourt: boolean, contactX: number): { x: number; y: number } {
  if (opts.target) return opts.target;
  const depth = lerpR(r, spec.targetDepth);
  if (spec.dir) {
    // Крос — на протилежний бік від точки удару, по лінії — на той самий.
    const from = Math.abs(contactX) > 0.3 ? Math.sign(contactX) : 1;
    const sign = spec.dir === 'cross' ? -from : from;
    return { x: sign * lerpR(r, [1.0, COURT.singlesHalfWidth - 0.35]), y: -depth };
  }
  if (spec.serve) {
    // Подача з правого поля — по діагоналі в праве поле суперника (x < 0 для P2).
    const sign = rightCourt ? -1 : 1;
    return { x: sign * lerpR(r, [0.35, COURT.singlesHalfWidth - 0.25]), y: -depth };
  }
  const w = COURT.singlesHalfWidth - 0.3;
  const across = r() < 0.2 ? lerpR(r, [-0.4, 0.4]) : (r() < 0.5 ? -1 : 1) * lerpR(r, [0.6, w]);
  return { x: across, y: -depth };
}

/** Бік удару з урахуванням сценарію, що його фіксує (бекхенд із задньої лінії). */
export function labHandFor(opts: Pick<LabOptions, 'preset' | 'hand'>): LabHand {
  return LAB_SPECS[opts.preset.id].hand ?? opts.hand;
}

function contactX(spec: LabSpec, r: () => number): number {
  if (!spec.across) return (r() * 2 - 1) * (COURT.singlesHalfWidth - 0.5);
  const sign = spec.side ?? (r() < 0.5 ? -1 : 1);
  return sign * lerpR(r, spec.across);
}

/** Згенерувати розіграш. Детермінований для однакових `opts`. */
export function buildLabRally(opts: LabOptions): LabRally {
  const spec = LAB_SPECS[opts.preset.id];
  const r = labRandom(opts.seed * 7919 + 17);
  const hand = labHandFor(opts);
  const forehand = hand === 'fh' ? true : hand === 'bh' || hand === 'rth' ? false : r() < 0.5;
  // В «авто» бекхенд над головою чергується: непарний seed — справжній бекхенд, парний — через голову.
  // Лише з землі над головою в задній зоні (від 4.6 м); інакше — через голову.
  const backhandWanted = !forehand && (hand === 'bh' || (hand === 'auto' && opts.seed % 2 === 1));
  let feedSlowed = false;

  let plan: Plan;
  let trueBackhand = false;
  let robot: Vec3 | null = null;
  let feed: FeedSolution | null = null;
  let feedStep = 0;
  let fit: { frames: PlayerState[]; err: number };
  const rightCourt = true;

  if (spec.serve) {
    const start = serveSpot(SIDE, rightCourt, false);
    const contactStep = Math.round(SERVE_AT / SIM_DT);
    // Як World.serveHoldPoint: волан у лівій руці трохи попереду.
    const contact = v3(start.x + SIDE * 0.15, start.y - SIDE * 0.35, 1.0);
    plan = {
      contactStep, contact, family: spec.family, charge: spec.charge, final: 'none', forehand: true, goal: start,
      stroke: 'under', serving: true, splitAt: null, startPos: start, through: 0, moveAt: null,
    };
    fit = { frames: runPlayer(plan, contactStep), err: 0 };
  } else {
    const hz = lerpR(r, spec.height);
    const cxy = opts.contact ?? { x: contactX(spec, r), y: SIDE * lerpR(r, spec.depth) };
    // Справжній бекхенд — у лівому задньому куті (ліворуч для P1 — −x): випадкову точку дзеркалимо туди.
    if (!opts.contact && backhandWanted && hz >= 2.0 && Math.abs(cxy.y) >= 4.6) cxy.x = -SIDE * Math.abs(cxy.x);
    trueBackhand = backhandWanted && spec.final === 'none' && hz >= 2.0 && Math.abs(cxy.y) >= 4.6 && cxy.x * SIDE < 0;
    // Запізнився — волан уже опустився: справжній бекхенд б'ють нижче, ніж форхенд над головою.
    const contactAim = v3(cxy.x, cxy.y, trueBackhand ? Math.min(hz, TRUE_BACKHAND_TOP) : hz);
    robot = v3((r() * 2 - 1) * 1.5, -SIDE * lerpR(r, spec.robotDepth), spec.robotZ);
    const v0 = lerpR(r, spec.feed.range);
    // Спершу випадкове значення, далі — повільніші подачі (гравець не встигає), і лише потім швидші
    // (подача не розв'язується: волан не дотягує до точки удару).
    const apex = spec.feed.kind === 'apex';
    const slower = Array.from({ length: 8 }, (_, i) => (apex ? Math.min(10, v0 + 0.6 * (i + 1)) : v0 * Math.pow(0.9, i + 1)));
    const faster = Array.from({ length: 6 }, (_, i) => (apex ? Math.max(2.5, v0 - 0.5 * (i + 1)) : v0 * Math.pow(1.1, i + 1)));
    feedStep = Math.round(FEED_AT / SIM_DT);
    let found = false;
    let fallback: { feed: FeedSolution; plan: Plan; fit: typeof fit; slowed: boolean } | null = null;
    plan = null as unknown as Plan;
    fit = { frames: [], err: Infinity };
    for (const [i, knobValue] of [v0, ...slower, ...faster].entries()) {
      const f = solveFeed(robot, contactAim, spec.feed, knobValue);
      if (!f) continue;
      const contact = clone(f.samples[f.k]);
      const contactStep = feedStep + f.k;
      const off = bodyOffset(spec, forehand, contact.z, trueBackhand);
      // Праворуч для P1 — +x, уперед (до сітки) — −y.
      const desired = { x: contact.x - SIDE * off.right, y: contact.y + SIDE * off.fwd };
      const pl: Plan = {
        contactStep, contact, family: spec.family, charge: spec.charge, final: spec.final, forehand,
        goal: desired, stroke: strokeFor(contact.z), serving: false, splitAt: FEED_AT - SPLIT_AIR,
        startPos: { x: 0, y: SIDE * PLAYER.baseDepth },
        through: trueBackhand ? TRUE_BACKHAND_THROUGH : 0, moveAt: null,
      };
      let ft = fitGoal(pl, desired);
      if (trueBackhand && ft.err < 0.03) ft = startLate(pl, desired, ft);
      // Устиг: тіло на місці (±12 см), а за 0.15 с до контакту вже майже прибіг.
      const early = ft.frames[Math.max(0, contactStep - Math.round(0.15 / SIM_DT))];
      const late = pl.final === 'none' && pl.through === 0 ? Math.hypot(pl.goal.x - early.pos.x, pl.goal.y - early.pos.y) : 0;
      const slowed = i > 0 && i <= slower.length;
      if (!fallback || ft.err < fallback.fit.err) fallback = { feed: f, plan: pl, fit: ft, slowed };
      if (ft.err < 0.12 && late < 0.2) {
        feed = f;
        plan = pl;
        fit = ft;
        feedSlowed = slowed;
        found = true;
        break;
      }
    }
    if (!found && fallback) ({ feed, plan, fit } = fallback), (feedSlowed = fallback.slowed);
    if (!feed || !plan) throw new Error(`lab: no feed for ${opts.preset.id} seed ${opts.seed}`);
  }

  const contactStep = plan.contactStep;
  const contact = plan.contact;
  const atContact = fit.frames[contactStep];

  // Вихідний удар.
  let target = pickTarget(spec, r, opts, rightCourt, contact.x);
  if (opts.scenario === 'body') target = { x: 0, y: -SIDE * PLAYER.baseDepth - 1.0 };
  let out = solveShot(contact, target, opts.preset.solve);
  for (let i = 0; i < 6 && !opts.target && opts.scenario !== 'body' && (!out || out.error > 0.3); i++) {
    target = pickTarget(spec, r, opts, rightCourt, contact.x);
    out = solveShot(contact, target, opts.preset.solve);
  }
  if (!out) throw new Error(`lab: no outgoing solution for ${opts.preset.id}`);

  // Після контакту: гравець повертається на базу, волан летить.
  const tail = Math.round(2.4 / SIM_DT);
  const total = contactStep + tail;
  const p1 = runPlayer(plan, total);
  const events: LabEvent[] = [];
  if (robot) events.push({ step: feedStep, kind: 'feed', pos: clone(robot) });
  events.push({ step: contactStep, kind: 'contact', pos: clone(contact) });

  const frames: LabFrame[] = [];
  let p2Frames: (PlayerState | null)[] = [];
  let outPath: { pos: Vec3; vel: Vec3 }[] = [];
  let bodyVerdict: BodyVerdict | null = null;

  if (opts.scenario === 'body') {
    // Справжній World з AI-суперником: перевіряємо подію «тіло» проти відбиття.
    const w = new World();
    w.rand = labRandom(opts.seed * 31 + 5);
    const ai = new AiPlayer(w, -1, AI_LEVELS.hard, labRandom(opts.seed * 13 + 2));
    w.players[0].pos = { x: 0, y: 20 }; // P1 поза кортом World — його рух малює сценарій
    w.players[0].prevPos = { ...w.players[0].pos };
    w.launch(contact, out.vel, 1);
    const idle = structuredClone(w.players[1]);
    p2Frames = Array.from({ length: contactStep + 1 }, () => idle);
    outPath = [{ pos: clone(contact), vel: clone(out.vel) }];
    let body = false;
    for (let i = contactStep + 1; i <= total; i++) {
      w.step([null, ai.poll()]);
      for (const e of w.drainEvents()) {
        if (e.type === 'body') {
          body = true;
          bodyVerdict ??= 'body';
          events.push({ step: i, kind: 'body', pos: clone(e.pos) });
        } else if (e.type === 'contact' && e.side === -1) {
          bodyVerdict = body ? 'body-then-contact' : (bodyVerdict ?? 'returned');
          events.push({ step: i, kind: 'p2-contact', pos: clone(e.contact), shot: e.shot, speed: e.speed });
        } else if (e.type === 'land') {
          bodyVerdict ??= 'missed';
          events.push({ step: i, kind: 'land', pos: clone(e.pos) });
        }
      }
      p2Frames.push(structuredClone(w.players[1]));
      outPath.push({ pos: clone(w.shuttle.pos), vel: clone(w.shuttle.vel) });
    }
  } else {
    const pred = predictFlight(contact, out.vel).samples;
    for (let k = 0; k <= tail; k++) {
      const a = pred[Math.min(k, pred.length - 1)];
      const b = pred[Math.min(k + 1, pred.length - 1)];
      outPath.push({ pos: a, vel: v3((b.x - a.x) / SIM_DT, (b.y - a.y) / SIM_DT, (b.z - a.z) / SIM_DT) });
    }
    if (pred.length - 1 <= tail) events.push({ step: contactStep + pred.length - 1, kind: 'land', pos: clone(pred[pred.length - 1]) });
  }

  const outPred = predictFlight(contact, out.vel);
  for (let i = 0; i <= total; i++) {
    let shuttle: Vec3;
    let vel = v3();
    let held = false;
    if (i >= contactStep) {
      const o = outPath[Math.min(i - contactStep, outPath.length - 1)];
      shuttle = o.pos;
      vel = o.vel;
    } else if (robot && feed && i >= feedStep) {
      const k = i - feedStep;
      shuttle = feed.samples[k];
      const n = feed.samples[Math.min(k + 1, feed.samples.length - 1)];
      vel = v3((n.x - shuttle.x) / SIM_DT, (n.y - shuttle.y) / SIM_DT, (n.z - shuttle.z) / SIM_DT);
    } else if (robot) {
      shuttle = clone(robot);
    } else {
      const p = p1[i];
      shuttle = v3(p.pos.x + SIDE * 0.15, p.pos.y - SIDE * 0.35, 1.0);
      held = true;
    }
    frames.push({ p1: p1[i], p2: opts.scenario === 'body' ? p2Frames[i] ?? null : null, shuttle, shuttleVel: vel, held });
  }

  const landing = opts.scenario === 'body' ? null : outPred.landing;
  const outcome = landing ? (outPred.hitNet ? 'net' : landing.y * SIDE < 0 && inSinglesCourt(landing.x, landing.y) ? 'in' : 'out') : null;

  return {
    opts,
    frames,
    events,
    robot,
    contactStep,
    contact,
    shot: spec.shot,
    family: spec.family,
    forehand: plan.forehand,
    trueBackhand: trueBackhand && !plan.serving,
    target,
    outSpeed: out.speed,
    feedSlowed,
    inReach: plan.serving || inReach(atContact, contact),
    positionError: plan.serving ? 0 : positionError(SIDE, atContact.pos, atContact.z, contact),
    landing,
    outcome,
    bodyVerdict,
  };
}
