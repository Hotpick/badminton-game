import { COURT } from './constants';
import type { Side } from './player';

/**
 * Правила BWF для одиночки (чисті функції, без рендеру).
 * 3×15 (з 4.01.2027): гейм до 15, з 14:14 — перевага 2, кап 21. Опція 3×21: до 21, кап 30.
 * Сторони: на екрані P1 завжди знизу (+y); зміна сторін лише оголошується.
 */

export interface ScoringSystem {
  id: '3x15' | '3x21';
  name: string;
  target: number;
  cap: number;
  /** У вирішальному геймі сторони змінюються, коли хтось набирає стільки очок. */
  deciderSwitchAt: number;
}

export const SCORING: Record<ScoringSystem['id'], ScoringSystem> = {
  '3x15': { id: '3x15', name: '3×15 (BWF 2027)', target: 15, cap: 21, deciderSwitchAt: 8 },
  '3x21': { id: '3x21', name: '3×21 (класика)', target: 21, cap: 30, deciderSwitchAt: 11 },
};

export const GAMES_TO_WIN = 2;

export type PlayerId = 0 | 1; // 0 — P1 (низ, side 1), 1 — P2 (верх, side −1)
export const sideOf = (p: PlayerId): Side => (p === 0 ? 1 : -1);
export const idOf = (s: Side): PlayerId => (s === 1 ? 0 : 1);
export const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);

export interface MatchState {
  system: ScoringSystem;
  points: [number, number];
  games: [number, number];
  /** Результати завершених геймів. */
  history: [number, number][];
  server: PlayerId;
  /** Номер гейму з 0. */
  game: number;
  /** Чи вже змінили сторони посеред вирішального гейму. */
  deciderSwitched: boolean;
  winner: PlayerId | null;
}

export function newMatch(system: ScoringSystem, firstServer: PlayerId = 0): MatchState {
  return { system, points: [0, 0], games: [0, 0], history: [], server: firstServer, game: 0, deciderSwitched: false, winner: null };
}

/** Чи гейм завершено при такому рахунку. */
export function gameWinner(points: [number, number], sys: ScoringSystem): PlayerId | null {
  for (const p of [0, 1] as const) {
    const me = points[p];
    const op = points[other(p)];
    if (me >= sys.cap) return p;
    if (me >= sys.target && me - op >= 2) return p;
  }
  return null;
}

export type PointNotice = 'point' | 'game' | 'match' | 'switch-ends';

/**
 * Нарахувати очко переможцю розіграшу. Він же подає далі (rally point scoring).
 * Повертає, що оголосити.
 */
export function awardPoint(m: MatchState, winner: PlayerId): PointNotice[] {
  if (m.winner !== null) return [];
  const notices: PointNotice[] = ['point'];
  m.points[winner]++;
  m.server = winner;

  const gw = gameWinner(m.points, m.system);
  if (gw !== null) {
    m.games[gw]++;
    m.history.push([m.points[0], m.points[1]]);
    notices.push('game');
    if (m.games[gw] >= GAMES_TO_WIN) {
      m.winner = gw;
      notices.push('match');
      return notices;
    }
    // Новий гейм: подає переможець попереднього; сторони змінюються.
    m.points = [0, 0];
    m.game++;
    m.server = gw;
    m.deciderSwitched = false;
    notices.push('switch-ends');
    return notices;
  }

  const decider = m.game === GAMES_TO_WIN * 2 - 2;
  if (decider && !m.deciderSwitched && Math.max(...m.points) === m.system.deciderSwitchAt) {
    m.deciderSwitched = true;
    notices.push('switch-ends');
  }
  return notices;
}

/** Подача з правого поля при парному рахунку подавальника, з лівого — при непарному. */
export function serveFromRight(m: MatchState): boolean {
  return m.points[m.server] % 2 === 0;
}

/**
 * Поле подачі у світових координатах для гравця на боці `side`.
 * «Праве» — з погляду гравця, що дивиться на сітку: у P1 (дивиться в −y) праворуч +x, у P2 — −x.
 */
export interface Box {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export function serviceBox(side: Side, right: boolean): Box {
  const xs = side * (right ? 1 : -1); // знак x цього поля
  const w = COURT.singlesHalfWidth;
  const near = COURT.shortServiceLine;
  const far = COURT.halfLength; // в одиночці подача — до задньої лінії
  const [xMin, xMax] = xs > 0 ? [0, w] : [-w, 0];
  const [yMin, yMax] = side > 0 ? [near, far] : [-far, -near];
  return { xMin, xMax, yMin, yMax };
}

export function inBox(b: Box, x: number, y: number): boolean {
  return x >= b.xMin && x <= b.xMax && y >= b.yMin && y <= b.yMax;
}

/** Поле, у яке має впасти подача: діагональне поле приймача (те саме «праве/ліве» з його погляду). */
export function receivingBox(m: MatchState): Box {
  return serviceBox(sideOf(other(m.server)), serveFromRight(m));
}

/**
 * Де гравцеві стати перед подачею (одиночка).
 * Подавальник — ≈1 м за лінією короткої подачі, біля центральної лінії.
 * Приймач — майже в центрі свого поля (≈2 м за лінією, ≈1 м від центру), щоб дістати і коротку, і високу.
 */
export function serveSpot(side: Side, right: boolean, receiver: boolean): { x: number; y: number } {
  const b = serviceBox(side, right);
  const sign = Math.sign(b.xMin + b.xMax);
  const depth = receiver ? COURT.shortServiceLine + 2.0 : COURT.shortServiceLine + 1.0;
  return { x: sign * (receiver ? 1.0 : 0.45), y: side * depth };
}

// ---------------------------------------------------------------------------------------------
// Підсумок розіграшу
// ---------------------------------------------------------------------------------------------

export type RallyEnd =
  | { kind: 'land'; x: number; y: number; hitNet: boolean; hitter: PlayerId | null; serve: boolean }
  | { kind: 'body'; hitBy: PlayerId; hitter: PlayerId };

export type FaultReason = 'in' | 'out' | 'net' | 'body' | 'serve-box' | 'no-return';

export interface RallyResult {
  winner: PlayerId;
  reason: FaultReason;
}

/** Хто виграв розіграш і чому. `m` потрібен для перевірки поля подачі. */
export function judgeRally(m: MatchState, end: RallyEnd): RallyResult {
  if (end.kind === 'body') return { winner: end.hitter, reason: 'body' };
  const { x, y, hitNet, hitter, serve } = end;
  if (hitter === null) return { winner: other(m.server), reason: 'no-return' };
  const opp = other(hitter);
  const oppSide = sideOf(opp);
  if (hitNet || y * oppSide <= 0) return { winner: opp, reason: 'net' };
  if (serve) {
    return inBox(receivingBox(m), x, y) ? { winner: hitter, reason: 'in' } : { winner: opp, reason: 'serve-box' };
  }
  const inCourt = Math.abs(x) <= COURT.singlesHalfWidth && Math.abs(y) <= COURT.halfLength;
  return inCourt ? { winner: hitter, reason: 'in' } : { winner: opp, reason: 'out' };
}
