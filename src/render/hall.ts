import { Graphics } from 'pixi.js';
import { COURT } from '../sim/constants';
import { pxPerMeter, toScreen } from './view';

/**
 * Спортзал навколо корту (статичний, малюється один раз): підлога залу, задня й бокові стіни,
 * трибуни з глядачами, рекламні щити (абстрактні, без брендів), лампи під стелею, суддівська вишка.
 * Усе — у світових координатах, тож при відʼїзді камери (зум до 0.5) зал лишається цілим.
 */

export const HALL = {
  /** Задня стіна (за половиною P2). */
  backY: -11.2,
  /** Бокові стіни. */
  sideX: 13,
  /** Найближча до камери межа підлоги (камера на y = 16). */
  nearY: 14.5,
  height: 15,
  /** Рекламні щити: відстань від задньої лінії і від бокової лінії пар. */
  boardBackY: -9.4,
  boardSideX: 5.6,
  boardH: 0.8,
  /** Бокові щити закінчуються біля задньої лінії P1 — ближчі були б завеликі в кадрі. */
  boardSideEndY: 7.8,
} as const;

const C = {
  floor: 0x1e2a36,
  floorLine: 0x263544,
  wall: 0x232838,
  wallPanel: 0x282e40,
  wallSeam: 0x1b1f2c,
  tierA: 0x1a1d29,
  tierB: 0x202433,
  tierEdge: 0x2d3346,
  lampGlow: 0xfff2d2,
  beam: 0x161a24,
  chair: 0x8c96a3,
  chairDark: 0x5b6470,
};

/** Щити: фон + колір абстрактного знака. */
const BOARDS: [number, number][] = [
  [0x1f5fa8, 0xf6f3ea],
  [0xd94f3d, 0xfff0c2],
  [0x24835f, 0xe8ffd9],
  [0x30335e, 0xffcc4d],
  [0xe8a33b, 0x2a1e12],
  [0x7b3fa0, 0xf3e3ff],
];

const SHIRTS = [0xd94f3d, 0x3d7ad9, 0xf2c14e, 0x5fbf7f, 0xe8e8e8, 0x9a5fd0, 0xf08a4b, 0x2d2d3a, 0x4ac0c0, 0xc0c0c0];
const SKIN = [0xf0c39a, 0xd9a57c, 0xa8744f, 0x7a4f33, 0xf5d3b0];

/** Детермінований генератор, щоб глядачі не «мерехтіли» між запусками. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type P3 = [number, number, number];

function poly(g: Graphics, pts: P3[], color: number, alpha = 1): void {
  g.poly(pts.flatMap(([x, y, z]) => {
    const s = toScreen(x, y, z);
    return [Math.round(s.x * 2) / 2, Math.round(s.y * 2) / 2];
  }), true).fill({ color, alpha });
}

/** Вертикальний прямокутник у площині y = const. */
function wallY(g: Graphics, y: number, x0: number, x1: number, z0: number, z1: number, color: number, alpha = 1): void {
  poly(g, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], color, alpha);
}

/** Вертикальний прямокутник у площині x = const. */
function wallX(g: Graphics, x: number, y0: number, y1: number, z0: number, z1: number, color: number, alpha = 1): void {
  poly(g, [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], color, alpha);
}

function floorQuad(g: Graphics, x0: number, y0: number, x1: number, y1: number, color: number, alpha = 1): void {
  poly(g, [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], color, alpha);
}

/** Трибуна на задній стіні: ряди-сходинки з глядачами. */
function backStands(g: Graphics, r: () => number): void {
  const rows = 9;
  for (let i = 0; i < rows; i++) {
    // Кожен ряд вищий і трохи далі (сходинки).
    const z0 = 1.5 + i * 0.75;
    const y = HALL.backY + 0.02;
    wallY(g, y, -HALL.sideX, HALL.sideX, z0, z0 + 0.75, i % 2 ? C.tierA : C.tierB);
    wallY(g, y, -HALL.sideX, HALL.sideX, z0 + 0.7, z0 + 0.75, C.tierEdge);
    // Глядачі: голова + тулуб, порожні місця трапляються.
    const ppm = pxPerMeter(y, z0);
    const w = Math.max(1, Math.round(ppm * 0.32 * 2) / 2);
    for (let x = -HALL.sideX + 0.3; x < HALL.sideX - 0.3; x += 0.5) {
      if (r() < 0.22) continue;
      const jitter = (r() - 0.5) * 0.12;
      const body = toScreen(x + jitter, y, z0 + 0.12);
      const head = toScreen(x + jitter, y, z0 + 0.58);
      const shirt = SHIRTS[Math.floor(r() * SHIRTS.length)];
      const skin = SKIN[Math.floor(r() * SKIN.length)];
      const bh = Math.max(1, Math.round((body.y - head.y) * 2) / 2 - 0.5);
      g.rect(Math.round(body.x * 2) / 2 - w / 2, Math.round(head.y * 2) / 2 + w * 0.6, w, bh).fill(shirt);
      g.rect(Math.round(head.x * 2) / 2 - w * 0.35, Math.round(head.y * 2) / 2, w * 0.7, w * 0.7).fill(skin);
    }
  }
  // Парапет над щитами.
  wallY(g, HALL.backY + 0.03, -HALL.sideX, HALL.sideX, 1.3, 1.5, C.tierEdge);
}

/** Рекламний щит з абстрактним знаком (смуги + коло/ромб), без тексту й брендів. */
function board(g: Graphics, corners: (u: number, v: number) => P3, idx: number): void {
  const [bg, fg] = BOARDS[idx % BOARDS.length];
  const q = (u0: number, v0: number, u1: number, v1: number, color: number, alpha = 1) =>
    poly(g, [corners(u0, v0), corners(u1, v0), corners(u1, v1), corners(u0, v1)], color, alpha);
  q(0, 0, 1, 1, 0x0d1016);
  q(0.01, 0.06, 0.99, 0.94, bg);
  // Відблиск світла згори.
  q(0.01, 0.78, 0.99, 0.94, 0xffffff, 0.12);
  // Знак: ромб + дві смуги «напису».
  const m = idx % 3;
  const cx = 0.2;
  poly(g, [corners(cx - 0.07, 0.5), corners(cx, 0.82), corners(cx + 0.07, 0.5), corners(cx, 0.18)], fg);
  if (m !== 1) q(0.33, 0.55, 0.85, 0.7, fg);
  q(0.33, 0.3, m === 2 ? 0.7 : 0.62, 0.42, fg, 0.8);
}

/** Суддівська вишка біля сітки (зліва від корту). */
function umpireChair(g: Graphics): void {
  const x = -COURT.doublesHalfWidth - 0.9;
  const legs: [number, number][] = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]];
  for (const [dx, dy] of legs) {
    const a = toScreen(x + dx, dy, 0);
    const b = toScreen(x + dx * 0.6, dy * 0.6, 1.45);
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: C.chairDark, width: 1 });
  }
  // Сидіння, спинка, суддя-силует.
  poly(g, [[x - 0.2, -0.2, 1.45], [x + 0.2, -0.2, 1.45], [x + 0.2, 0.2, 1.45], [x - 0.2, 0.2, 1.45]], C.chair);
  wallX(g, x - 0.2, -0.2, 0.2, 1.45, 2.05, C.chairDark);
  wallX(g, x - 0.05, -0.12, 0.12, 1.5, 2.15, 0x2d3346);
  const head = toScreen(x - 0.05, 0, 2.3);
  const r = Math.max(1, pxPerMeter(0, 2.3) * 0.1);
  g.circle(head.x, head.y, r).fill(SKIN[1]);
}

export function createHall(): Graphics {
  const g = new Graphics();
  const r = rng(7);
  const { backY, sideX, nearY, height } = HALL;

  // Підлога залу з дошками.
  floorQuad(g, -sideX, backY, sideX, nearY, C.floor);
  for (let x = -sideX; x < sideX; x += 1.2) floorQuad(g, x, backY, x + 0.04, nearY, C.floorLine);

  // Бокові стіни (видно при відʼїзді камери), з панелями.
  for (const s of [-1, 1]) {
    const x = s * sideX;
    wallX(g, x, backY, nearY, 0, height, C.wall);
    for (let y = backY; y < nearY; y += 2.4) wallX(g, x, y, y + 0.08, 0, height, C.wallSeam);
    wallX(g, x, backY, nearY, 0, 0.35, C.wallSeam);
  }

  // Задня стіна: панелі, трибуна, балки.
  wallY(g, backY, -sideX, sideX, 0, height, C.wall);
  for (let x = -sideX; x < sideX; x += 2.6) wallY(g, backY + 0.01, x + 0.1, x + 2.5, 8.5, height - 0.4, C.wallPanel);
  backStands(g, r);
  for (let z = 9.2; z < height; z += 2.8) wallY(g, backY + 0.02, -sideX, sideX, z, z + 0.18, C.beam);

  // Світло ламп: м'яка пляма на підлозі навколо корту (самі лампи вище кадру).
  for (const [w, a] of [[7.5, 0.035], [5.5, 0.04], [4, 0.045]] as const) floorQuad(g, -w, -w * 1.45, w, w * 1.45, C.lampGlow, a);

  // Рекламні щити: задні (уздовж), бокові (вздовж корту).
  const bw = 3.2;
  let k = 0;
  for (let x = -sideX + 0.4; x + bw <= sideX - 0.4; x += bw + 0.15, k++) {
    const x0 = x;
    const y = HALL.boardBackY;
    board(g, (u, v) => [x0 + u * bw, y, v * HALL.boardH], k);
  }
  for (const s of [-1, 1]) {
    for (let y = HALL.boardBackY + 0.6; y + bw <= HALL.boardSideEndY; y += bw + 0.2, k++) {
      const y0 = y;
      const x = s * HALL.boardSideX;
      // Щит повернутий до корту; u іде від далекого кінця до ближнього.
      board(g, (u, v) => [x, y0 + u * bw, v * HALL.boardH], k);
    }
  }

  umpireChair(g);
  return g;
}
