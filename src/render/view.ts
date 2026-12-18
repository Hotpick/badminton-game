import type { Graphics } from 'pixi.js';

/**
 * Перспективна камера за спиною P1 (як у трансляції): стоїть за задньою лінією половини P1,
 * піднята й нахилена вниз, дивиться через сітку. Внутрішня роздільність низька (pixel art),
 * ціле масштабування на екрані.
 *
 * Світ: x — поперек корту, y — уздовж (+y до камери, половина P1), z — висота.
 * Екранна вісь x збігається зі світовою x (див. docs/DESIGN.md → «Камера»).
 */

export let VIEW_W = 400;
export let VIEW_H = 240;

export const CAMERA = {
  /** Положення камери: за задньою лінією P1 (6.7 м від сітки). */
  y: 16,
  z: 11,
  /** Куди дивиться центр кадру (на підлозі). */
  lookY: -0.5,
  /** Фокусна відстань у пікселях внутрішньої роздільності. */
  focal: 380,
  /** Де на екрані центр кадру. */
  cx: VIEW_W / 2,
  cy: 90,
};

/** Налаштовує внутрішню роздільність і центр кадру (наприклад, вертикальний режим на телефоні). */
export function setViewport(width: number, height: number, cy: number): void {
  VIEW_W = width;
  VIEW_H = height;
  CAMERA.cx = width / 2;
  CAMERA.cy = cy;
}

const pitch = Math.atan2(CAMERA.z, CAMERA.y - CAMERA.lookY);
const cosP = Math.cos(pitch);
const sinP = Math.sin(pitch);
// forward = (0, -cos, -sin), up = (0, -sin, cos), right = (1, 0, 0)

export interface Screen {
  x: number;
  y: number;
}

/** Глибина точки вздовж осі камери (м). */
export function depthOf(y: number, z: number): number {
  return -(y - CAMERA.y) * cosP - (z - CAMERA.z) * sinP;
}

/** Світ (м) → екран (внутрішні пікселі). */
export function toScreen(x: number, y: number, z = 0, out: Screen = { x: 0, y: 0 }): Screen {
  const ry = y - CAMERA.y;
  const rz = z - CAMERA.z;
  const depth = Math.max(0.1, -ry * cosP - rz * sinP);
  const up = -ry * sinP + rz * cosP;
  out.x = CAMERA.cx + (CAMERA.focal * x) / depth;
  out.y = CAMERA.cy - (CAMERA.focal * up) / depth;
  return out;
}

/** Скільки пікселів займає 1 м на цій глибині. */
export function pxPerMeter(y: number, z = 0): number {
  return CAMERA.focal / Math.max(0.1, depthOf(y, z));
}

/** Екран (внутрішні пікселі) → точка на підлозі (м): промінь з камери до площини z = 0. */
export function toGround(sx: number, sy: number): { x: number; y: number } {
  const a = (sx - CAMERA.cx) / CAMERA.focal;
  const b = -(sy - CAMERA.cy) / CAMERA.focal;
  // напрямок = forward + a·right + b·up
  const dx = a;
  const dy = -cosP - b * sinP;
  const dz = -sinP + b * cosP;
  if (dz >= -1e-6) return { x: 0, y: -100 };
  const t = -CAMERA.z / dz;
  return { x: dx * t, y: CAMERA.y + dy * t };
}

/** Коло на підлозі, спроєктоване в перспективу (еліпс), як полігон. */
export function groundCircle(g: Graphics, x: number, y: number, r: number, segments = 20): Graphics {
  const pts: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const s = toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r, 0);
    pts.push(Math.round(s.x), Math.round(s.y));
  }
  return g.poly(pts, true);
}

/** Прямокутник на підлозі (x0..x1, y0..y1) як перспективний чотирикутник. */
export function groundQuad(g: Graphics, x0: number, y0: number, x1: number, y1: number): Graphics {
  const p = [toScreen(x0, y0), toScreen(x1, y0), toScreen(x1, y1), toScreen(x0, y1)];
  return g.poly(p.flatMap((s) => [s.x, s.y]), true);
}

/** Порядок малювання: що ближче до камери (більший y), те пізніше. */
export const depthZ = (y: number) => y;

export const COLORS = {
  /** Темрява під стелею залу (фон за стінами). */
  sky: 0x0e1118,
  floor: 0x2e7a58,
  floorDark: 0x2a7051,
  line: 0xe9efe6,
  netMesh: 0x0d1317,
  netTop: 0xf4f4f0,
  post: 0x9aa4ab,
  postBase: 0x3b4450,
  shadow: 0x0b1410,
  cork: 0xf2e9d8,
  skirt: 0xffffff,
  in: 0x7cf29a,
  out: 0xff5d5d,
  netHit: 0xffd65a,
  predict: 0xffd65a,
  launcher: 0x5ab4ff,
  target: 0xff8f3a,
} as const;

/**
 * Читання смешу: помаранчева смуга на половині захисника (`side` — бік того, хто б'є),
 * ±0.35 м навколо x, куди піде смеш. Матч і тренування малюють її однаково.
 */
export function drawSmashLane(g: Graphics, side: 1 | -1, x: number): void {
  const y0 = -side * 1.8;
  const y1 = -side * 6.2;
  groundQuad(g, x - 0.35, Math.min(y0, y1), x + 0.35, Math.max(y0, y1))
    .fill({ color: 0xff7a3d, alpha: 0.24 })
    .stroke({ color: 0xff7a3d, alpha: 0.6, width: 1, pixelLine: true });
}
