import { COURT } from '../sim/constants';

/** Пікселів на метр у внутрішній (pixel-art) роздільності. */
export const PPM = 20;

/**
 * Псевдовисота у виді згори: волан на висоті z малюється вище по екрану на z·HEIGHT_LEAN.
 * Невелике значення, щоб високий clear не вилітав за екран.
 */
export const HEIGHT_LEAN = 0.25;

const MARGIN_SIDE_M = 1.6;
const MARGIN_TOP_M = 2.8;
const MARGIN_BOTTOM_M = 1.6;

export const VIEW_W = Math.ceil(((COURT.doublesHalfWidth + MARGIN_SIDE_M) * 2 * PPM) / 8) * 8;
export const VIEW_H = Math.ceil(((COURT.halfLength * 2 + MARGIN_TOP_M + MARGIN_BOTTOM_M) * PPM) / 8) * 8;

const ORIGIN_X = VIEW_W / 2;
const ORIGIN_Y = (MARGIN_TOP_M + COURT.halfLength) * PPM;

export interface Screen {
  x: number;
  y: number;
}

/** Світ (м) → екран (внутрішні пікселі). */
export function toScreen(x: number, y: number, z = 0): Screen {
  return { x: ORIGIN_X + x * PPM, y: ORIGIN_Y + y * PPM - z * PPM * HEIGHT_LEAN };
}

/** Екран (внутрішні пікселі) → точка на підлозі (м). */
export function toGround(sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - ORIGIN_X) / PPM, y: (sy - ORIGIN_Y) / PPM };
}

export const COLORS = {
  surround: 0x1b2630,
  floor: 0x2e7a58,
  floorDark: 0x286c4e,
  line: 0xe9efe6,
  netMesh: 0x10161b,
  netTop: 0xf4f4f0,
  post: 0x9aa4ab,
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
