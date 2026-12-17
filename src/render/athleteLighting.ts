import type { Graphics } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';
import type { Pose } from './athletePose';
import type { CharacterAppearance } from './characterAppearance';
import { COLORS, toScreen, type Screen } from './view';

// Warm overhead court lamps, biased toward the far-left bank. XY is the
// horizontal run per metre of elevation. Both cameras see the same world light.
const KEY_X = -0.36;
const KEY_Y = -0.18;
const KEY_RUN = Math.hypot(KEY_X, KEY_Y);
const SHADOW_X = -KEY_X / KEY_RUN;
const SHADOW_Y = -KEY_Y / KEY_RUN;
export const ATHLETE_INK = 0x221f2a;
const SHADE = 0x242337;
const LAMP = 0xfff2d2; // The warm lamp wash used by the hall.

export type AthleteProjection = (point: Vec3, out?: Screen) => Screen;
export const projectAthlete: AthleteProjection = ({ x, y, z }, out) => toScreen(x, y, z, out);
export const snapAthlete = (n: number) => Math.round(n * 2) / 2;

export function projectArenaLight(origin: Vec3, screen: Screen, project: AthleteProjection): Screen {
  const above = project({ x: origin.x + KEY_X, y: origin.y + KEY_Y, z: origin.z + 1 });
  const x = above.x - screen.x;
  const y = above.y - screen.y;
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
}

export function tint(a: number, b: number, t: number): number {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bChannel = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bChannel;
}

function buildRamp({ jersey, shorts, skin, hair, shoes, socks }: CharacterAppearance) {
  return {
    skinShade: tint(skin, 0x783c40, 0.50),
    skinDeep: tint(skin, 0x603143, 0.69),
    skinLight: tint(skin, LAMP, 0.44),
    jerseyShade: tint(jersey.base, jersey.panels, 0.73),
    jerseyDeep: tint(jersey.panels, SHADE, 0.33),
    jerseyLight: tint(jersey.base, tint(jersey.trim, LAMP, 0.18), 0.43),
    panelEdge: tint(jersey.panels, jersey.trim, 0.55),
    shortShade: tint(shorts.base, SHADE, 0.62),
    shortLight: tint(shorts.base, shorts.panels, 0.75),
    hairShade: tint(hair.color, 0x15141d, 0.62),
    hairLight: tint(hair.color, 0xc8926e, 0.43),
    hairPlane: tint(hair.color, 0xc8926e, 0.17),
    shoeShade: tint(shoes.upper, 0x586783, 0.30),
    shoeMidsole: tint(shoes.sole, LAMP, 0.28),
    shoeLight: tint(shoes.upper, 0xfff9eb, 0.59),
    sockShade: tint(socks.color, 0x3c4964, 0.33),
  };
}

const ramps = new WeakMap<CharacterAppearance, ReturnType<typeof buildRamp>>();

export function athleteRamp(appearance: CharacterAppearance) {
  let ramp = ramps.get(appearance);
  if (!ramp) {
    ramp = buildRamp(appearance);
    ramps.set(appearance, ramp);
  }
  return ramp;
}

// Use a fixed contour, sampled in court space. Pixi retains the vertex array
// until it builds the path, so each polygon owns its coordinates.
const SHADOW_OVAL = [1, 0, 0.707, 0.707, 0, 1, -0.707, 0.707, -1, 0, -0.707, -0.707, 0, -1, 0.707, -0.707];
function floorShadow(
  graphics: Graphics, project: AthleteProjection, x: number, y: number,
  ux: number, uy: number, length: number, width: number, alpha: number,
): void {
  const point = { x, y, z: 0 };
  const projected = { x: 0, y: 0 };
  const vertices: number[] = [];
  for (let i = 0; i < SHADOW_OVAL.length; i += 2) {
    const along = SHADOW_OVAL[i] * length;
    const across = SHADOW_OVAL[i + 1] * width;
    point.x = x + ux * along - uy * across;
    point.y = y + uy * along + ux * across;
    const screen = project(point, projected);
    vertices.push(snapAthlete(screen.x), snapAthlete(screen.y));
  }
  graphics.poly(vertices, true).fill({ color: COLORS.shadow, alpha });
}

export function paintAthleteShadow(
  graphics: Graphics, pose: Pose, project: AthleteProjection = projectAthlete,
): void {
  const { footL, footR, hipL, hipR, toeDirL, toeDirR } = pose;
  const flight = Math.max(0, Math.min(footL.z, footR.z));
  const stance = Math.min(1, Math.hypot(footL.x - footR.x, footL.y - footR.y));
  const castHeight = 0.46 + flight * 0.83;
  const x = (hipL.x + hipR.x) * 0.36 + (footL.x + footR.x) * 0.14 - KEY_X * castHeight;
  const y = (hipL.y + hipR.y) * 0.36 + (footL.y + footR.y) * 0.14 - KEY_Y * castHeight;
  floorShadow(graphics, project, x, y, SHADOW_X, SHADOW_Y,
    0.30 + stance * 0.13 + flight * 0.11, 0.19 + stance * 0.06 + flight * 0.08,
    0.36 / (1 + flight * 2.4));
  footContact(graphics, project, footL, toeDirL, pose.heel, 0);
  footContact(graphics, project, footR, toeDirR, 0, pose.leadToeLift);
}

function footContact(
  graphics: Graphics, project: AthleteProjection, foot: Vec3, toe: Vec3, heelLift: number, toeLift: number,
): void {
  const height = Math.max(0, foot.z);
  const fade = Math.max(0, 1 - height / 0.15);
  if (fade === 0) return;
  const roll = heelLift - toeLift;
  const along = 0.057 + roll * 0.05;
  floorShadow(graphics, project, foot.x + toe.x * along - KEY_X * height,
    foot.y + toe.y * along - KEY_Y * height, toe.x, toe.y,
    0.139 - Math.abs(roll) * 0.065 + height * 0.2, 0.069 + height * 0.15, fade * fade * 0.56);
}
