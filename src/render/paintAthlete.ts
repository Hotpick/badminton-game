import type { Graphics } from 'pixi.js';
import type { PlayerState } from '../sim/player';
import type { Vec3 } from '../sim/vec3';
import type { Pose } from './athletePose';
import type { PlayerPalette } from './playerView';
import { depthOf, pxPerMeter, toScreen, type Screen } from './view';

type Point = Screen;
type Side = 'L' | 'R';

const INK = 0x221f2a;
const snap = (n: number) => Math.round(n * 2) / 2;
const offset = (p: Point, x: number, y: number): Point => ({ x: p.x + x, y: p.y + y });
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const project = ({ x, y, z }: Vec3) => toScreen(x, y, z);
const depth = ({ y, z }: Vec3) => depthOf(y, z);
const scaleAt = ({ y, z }: Vec3) => pxPerMeter(y, z);

export interface AthleteCamera {
  project(point: Vec3): Screen;
  depth(point: Vec3): number;
  scaleAt(point: Vec3): number;
  /** Orbit around the player in radians, relative to the game's +Y camera. */
  orbit: number;
}

function tint(a: number, b: number, t: number): number {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t) << shift;
  return channel(16) | channel(8) | channel(0);
}

function axis(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length > 0.01 ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 0, y: 1 };
}

/** The canvas is rendered at 2x, so the edges land on its half-pixel lattice. */
function polygon(g: Graphics, color: number, ...points: Point[]): void {
  g.poly(points.flatMap(({ x, y }) => [snap(x), snap(y)]), true).fill(color);
}

function ellipse(g: Graphics, color: number, at: Point, rx: number, ry: number): void {
  polygon(g, color,
    offset(at, -rx * 0.6, -ry), offset(at, rx * 0.6, -ry),
    offset(at, rx, -ry * 0.45), offset(at, rx, ry * 0.45),
    offset(at, rx * 0.55, ry), offset(at, -rx * 0.55, ry),
    offset(at, -rx, ry * 0.45), offset(at, -rx, -ry * 0.45));
}

function tube(g: Graphics, color: number, a: Point, b: Point, r0: number, r1: number): void {
  const u = axis(a, b);
  polygon(g, color,
    offset(a, u.y * r0, -u.x * r0), offset(a, -u.y * r0, u.x * r0),
    offset(b, -u.y * r1, u.x * r1), offset(b, u.y * r1, -u.x * r1));
}

/** A bent, tapered limb. Lighting follows the contour around the joint. */
function limb(
  g: Graphics, a: Point, joint: Point, b: Point, width: [number, number, number, number, number],
  unit: number, shade: number, skin: number, light: number,
): void {
  const [r0, upperRadius, r1, lowerRadius, r2] = width.map((r) => r * unit);
  const upper = axis(a, joint);
  const lower = axis(joint, b);
  const side = axis({ x: 0, y: 0 }, { x: upper.y + lower.y, y: -upper.x - lower.x });
  const n = side.x < 0 ? side : { x: -side.x, y: -side.y };
  const border = unit * 0.63;
  const upperMid = mix(a, joint, 0.31);
  const lowerMid = mix(joint, b, 0.29);
  const upperSide = { x: upper.y, y: -upper.x };
  const lowerSide = { x: lower.y, y: -lower.x };
  const lift = (p: Point, side: Point, r: number) => offset(p, side.x * r, side.y * r);
  const contour = (color: number, edge: number) => {
    const root = r0 + edge;
    const upperFull = upperRadius + edge;
    const bend = r1 + edge;
    const lowerFull = lowerRadius + edge;
    const tip = r2 + edge;
    polygon(g, color, lift(a, upperSide, root), lift(upperMid, upperSide, upperFull),
      lift(joint, upperSide, bend), lift(joint, upperSide, -bend),
      lift(upperMid, upperSide, -upperFull), lift(a, upperSide, -root));
    polygon(g, color, lift(joint, lowerSide, bend), lift(lowerMid, lowerSide, lowerFull),
      lift(b, lowerSide, tip), lift(b, lowerSide, -tip),
      lift(lowerMid, lowerSide, -lowerFull), lift(joint, lowerSide, -bend));
    ellipse(g, color, joint, r1 + edge, r1 + edge);
  };
  contour(INK, border);
  ellipse(g, INK, b, r2 + border, r2 + border);
  contour(shade, 0);
  // Use each segment's cross-section so the skin fill stays inside a folded limb.
  const lit = (side: Point) => side.x * n.x + side.y * n.y < 0 ? { x: -side.x, y: -side.y } : side;
  const upperLit = lit(upperSide);
  const lowerLit = lit(lowerSide);
  const bendLight = lift(joint, n, r1 * 0.74);
  const bendShade = lift(joint, n, -r1 * 0.18);
  polygon(g, skin, lift(a, upperLit, r0 * 0.68), lift(upperMid, upperLit, upperRadius * 0.81),
    bendLight, bendShade, lift(upperMid, upperLit, -upperRadius * 0.32), lift(a, upperLit, -r0 * 0.44));
  polygon(g, skin, bendLight, lift(lowerMid, lowerLit, lowerRadius * 0.78), lift(b, lowerLit, r2 * 0.6),
    lift(b, lowerLit, -r2 * 0.25), lift(lowerMid, lowerLit, -lowerRadius * 0.32), bendShade);
  polygon(g, light, lift(upperMid, upperLit, upperRadius * 0.72), lift(mix(a, joint, 0.7), upperLit, r1 * 0.66),
    lift(mix(a, joint, 0.65), upperLit, r1 * 0.24), lift(upperMid, upperLit, upperRadius * 0.35));
}

export function paintAthlete(g: Graphics, pose: Pose, pal: PlayerPalette, p: PlayerState, ppm: number, camera?: AthleteCamera): void {
  const projectPoint = camera?.project ?? project;
  const pointDepth = camera?.depth ?? depth;
  const pointScale = camera?.scaleAt ?? scaleAt;
  const yaw = pose.chestYaw - (camera?.orbit ?? 0);
  const back = camera ? -p.side * Math.cos(yaw) < 0.22 : p.side === 1;
  const profile = camera ? Math.abs(Math.sin(yaw)) : Math.min(1, Math.abs(yaw) / 1.35);
  const facing = -p.side * Math.sign(camera ? Math.sin(yaw) : yaw);
  const cameraX = Math.cos(camera?.orbit ?? 0);
  const u = Math.max(0.65, ppm / 26);
  const flutter = Math.min(1, Math.hypot(p.vel.x, p.vel.y) / 4 + Math.abs(p.vz) / 3);
  const sway = flutter * Math.sin(p.time * 23) - (p.vel.x * cameraX - p.vel.y * Math.sin(camera?.orbit ?? 0)) * 0.13;
  const skinShade = tint(pal.skin, 0x783c40, 0.49);
  const skinLight = tint(pal.skin, 0xffebbd, 0.56);
  const jerseyLight = tint(pal.shirt, back ? 0xb7f8ff : 0xffcf9a, 0.46);
  const jerseyShade = tint(pal.shirtDark, back ? 0x222849 : 0x461f37, 0.36);
  const trim = back ? 0x98f1df : 0xffd08c;
  const shortShade = tint(pal.shorts, 0x141923, 0.5);
  const shortLight = tint(pal.shorts, back ? 0x759ace : 0xb77575, 0.3);
  const hairShade = tint(pal.hair, 0x15141d, 0.55);
  const hairLight = tint(pal.hair, back ? 0xd69562 : 0x756287, 0.42);

  const shL = projectPoint(pose.shL);
  const shR = projectPoint(pose.shR);
  const hipL = projectPoint(pose.hipL);
  const hipR = projectPoint(pose.hipR);
  const shoulder = mix(shL, shR, 0.5);
  const hip = mix(hipL, hipR, 0.5);
  const head = projectPoint(pose.head);
  const handR = projectPoint(pose.handR);
  const racketHead = projectPoint(pose.racketHead);
  const chestDepth = (pointDepth(pose.shL) + pointDepth(pose.shR) + pointDepth(pose.hipL) + pointDepth(pose.hipR)) / 4;

  function leg(side: Side): void {
    const h = side === 'L' ? hipL : hipR;
    const kneeWorld = pose[`knee${side}`];
    const footWorld = pose[`foot${side}`];
    const k = projectPoint(kneeWorld);
    const direction = pose[`toeDir${side}`];
    const heel = side === 'L' ? pose.heel : 0;
    const toe = side === 'R' ? pose.leadToeLift : 0;
    // Будуємо кросівок від опорної точки на корті. Носок обертається
    // без дзеркального перевороту, коли стопа проходить через центр.
    const shoe = (along: number, across: number, height: number) => projectPoint({
      x: footWorld.x + along * direction.x - across * direction.y,
      y: footWorld.y + along * direction.y + across * direction.x,
      z: footWorld.z + height + heel * Math.max(0, 0.145 - along) * 0.36
        + toe * Math.max(0, along + 0.055) * 0.40,
    });
    const hem = mix(h, k, 0.57);
    const ankle = shoe(-0.02, 0, 0.065);
    limb(g, hem, k, ankle, [2.22, 2.04, 1.48, 1.78, 0.84], u, skinShade, pal.skin, skinLight);
    const sock = mix(k, ankle, 0.73);
    tube(g, INK, sock, ankle, 1.58 * u, 1.36 * u);
    tube(g, 0xa2b4c6, sock, ankle, 1.13 * u, 0.98 * u);
    tube(g, 0xe7eeed, offset(sock, -0.26 * u, 0), offset(ankle, -0.18 * u, 0), 0.67 * u, 0.62 * u);
    tube(g, jerseyShade, sock, mix(sock, ankle, 0.22), 1.14 * u, 1.11 * u);

    const shoeScale = Math.max(0.65, pointScale(footWorld) / 26);
    const sole = (height: number, width: number, color: number) => {
      const heelPoint = shoe(-0.055, 0, height);
      const toePoint = shoe(0.13, 0, height);
      const radius = width * shoeScale;
      tube(g, color, heelPoint, toePoint, radius * 0.88, radius);
      ellipse(g, color, heelPoint, radius * 0.88, radius * 0.79);
      ellipse(g, color, toePoint, radius, radius * 0.79);
    };
    sole(0.025, 1.76, INK);
    sole(0.032, 1.35, 0x9ca8b8);
    sole(0.073, 1.53, INK);
    sole(0.073, 1.12, pal.shoes);
    tube(g, pal.shirtDark, shoe(-0.044, 0, 0.072), shoe(0.025, 0, 0.085), 0.85 * shoeScale, 0.45 * shoeScale);
    tube(g, 0x9ca8b8, shoe(0.066, -0.035, 0.105), shoe(0.066, 0.035, 0.105), 0.24, 0.24);

    const thigh = axis(h, k);
    const top = offset(h, -thigh.x * 0.65 * u, -thigh.y * 0.65 * u);
    const seam = (t: number, d: number) => offset(mix(top, hem, t), thigh.y * d * u, -thigh.x * d * u);
    polygon(g, INK, seam(0, -2.02), seam(0.23, -3.2), seam(1, -2.64),
      seam(1, 2.64), seam(0.23, 3.2), seam(0, 2.02));
    polygon(g, pal.shorts, seam(0.05, -1.87), seam(0.25, -2.69), seam(0.95, -2.13),
      seam(0.95, 2.13), seam(0.25, 2.69), seam(0.05, 1.87));
    polygon(g, shortLight, seam(0.19, -1.95), seam(0.29, -0.65),
      seam(0.75, -0.5), seam(0.91, -1.49));
    polygon(g, shortShade, seam(0.52, 1.95), seam(0.92, 1.68), seam(0.92, -0.8), seam(0.74, 0.89));
    polygon(g, pal.shirtDark, seam(0.78, -1.9), seam(0.9, -1.87),
      seam(0.92, -0.96), seam(0.82, -0.94));
  }

  function racket(): void {
    const v = axis(handR, racketHead);
    const actual = Math.hypot(racketHead.x - handR.x, racketHead.y - handR.y);
    // Keep the frame visible when the shaft points into the camera.
    const length = Math.min(4.5 * u, Math.max(2.15 * u, actual * 0.43));
    const width = (back ? 3.05 : 2.85) * u;
    const at = (x: number, y: number) => offset(racketHead, v.y * x + v.x * y, -v.x * x + v.y * y);
    const butt = offset(handR, -v.x * 2.25 * u, -v.y * 2.25 * u);
    tube(g, INK, butt, at(0, -0.7 * length), 0.75 * u, 0.66 * u);
    tube(g, 0xe3eee7, handR, at(0, -0.7 * length), 0.29 * u, 0.36 * u);
    tube(g, 0x895854, butt, mix(handR, racketHead, 0.29), 0.53 * u, 0.49 * u);

    const rim = (stroke: number, color: number) => {
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const b = (i + 1) * Math.PI / 6;
        tube(g, color, at(width * Math.cos(a), length * Math.sin(a)),
          at(width * Math.cos(b), length * Math.sin(b)), stroke, stroke);
      }
    };
    rim(0.76 * u, INK);
    for (const t of [-0.52, 0, 0.52]) {
      const extent = Math.sqrt(0.85 - t * t);
      tube(g, 0x91aba9, at(t * width, -extent * length), at(t * width, extent * length), 0.24, 0.24);
      tube(g, 0x91aba9, at(-extent * width, t * length), at(extent * width, t * length), 0.24, 0.24);
    }
    rim(0.39 * u, trim);
    tube(g, 0xfcf1cf, at(-0.44 * width, 0.86 * length), at(0.5 * width, 0.84 * length), 0.27, 0.27);
  }

  function arm(side: Side): void {
    const sh = side === 'L' ? shL : shR;
    const e = projectPoint(pose[`elbow${side}`]);
    const h = projectPoint(pose[`hand${side}`]);
    const end = mix(sh, e, 0.37);
    limb(g, end, e, h, [1.87, 1.84, 1.22, 1.46, 0.88], u, skinShade, pal.skin, skinLight);
    if (side === 'R') {
      tube(g, 0xeaf0e9, mix(e, h, 0.74), mix(e, h, 0.88), u, u);
      ellipse(g, INK, h, 1.55 * u, 1.62 * u);
      ellipse(g, pal.skin, offset(h, -0.13 * u, -0.1 * u), 1.09 * u, 1.11 * u);
      polygon(g, skinLight, offset(h, -u, -0.69 * u), offset(h, 0.45 * u, -0.8 * u),
        offset(h, 0.3 * u, -0.24 * u), offset(h, -0.9 * u, 0.03 * u));
      polygon(g, skinShade, offset(h, -0.22 * u, 0.5 * u), offset(h, 0.88 * u, 0.3 * u),
        offset(h, 0.69 * u, 0.91 * u), offset(h, -0.35 * u, 0.96 * u));
    } else {
      const finger = axis(e, h);
      const tip = offset(h, finger.x * 1.03 * u, finger.y * 1.03 * u);
      tube(g, INK, h, tip, 1.43 * u, 1.02 * u);
      tube(g, pal.skin, h, tip, 0.98 * u, 0.72 * u);
      ellipse(g, skinLight, offset(h, -0.31 * u, -0.35 * u), 0.53 * u, 0.48 * u);
    }

    const upper = axis(sh, e);
    const cap = offset(sh, -upper.x * 1.45 * u, -upper.y * 1.45 * u);
    const sleeve = (t: number, width: number) =>
      offset(mix(cap, end, t), upper.y * width * u, -upper.x * width * u);
    polygon(g, INK, sleeve(0, -1.48), sleeve(0.34, -2.63), sleeve(1, -2.3),
      sleeve(1, 2.3), sleeve(0.34, 2.63), sleeve(0, 1.48));
    polygon(g, side === 'L' ? pal.shirt : jerseyShade, sleeve(0.09, -1.26),
      sleeve(0.36, -2.13), sleeve(1, -1.74), sleeve(1, 1.74),
      sleeve(0.36, 2.13), sleeve(0.09, 1.26));
    tube(g, trim, mix(cap, end, 0.84), end, 1.78 * u, 1.7 * u);
  }

  function torso(): void {
    const up = axis(hip, shoulder);
    // A vertical projected shoulder line must not flip the jersey in one frame.
    const span = axis(shL, shR);
    const slope = 0.32 * span.x;
    // A foreshortened shoulder line can run along the spine in a deep lunge.
    // Keep the jersey cross-section transverse even at that camera angle.
    const across = axis({ x: 0, y: 0 }, { x: -up.y + slope * span.x, y: up.x + slope * span.y });
    // Keep side-on rib cage and pelvis volume as the sockets foreshorten.
    const halfSpan = (left: Point, right: Point) =>
      ((right.x - left.x) * across.x + (right.y - left.y) * across.y) / (2 * u);
    const shWidth = Math.hypot(halfSpan(shL, shR) * 0.91, 3.0);
    const hipWidth = Math.hypot(halfSpan(hipL, hipR) * 0.85, 2.5);
    const chestWidth = shWidth * 0.95;
    const waistWidth = hipWidth * 0.94;
    const ribsWidth = (chestWidth + waistWidth) * 0.5;
    const at = (t: number, x: number) => {
      const center = mix(shoulder, hip, t);
      const fold = Math.max(0, t - 0.52) * sway;
      return offset(center, across.x * (x + fold) * u, across.y * (x + fold) * u);
    };
    const sections = [
      [-0.13, shWidth * 0.52, 0],
      [-0.03, shWidth, 0.9],
      [0.19, chestWidth, 1],
      [0.43, ribsWidth, 0.8],
      [0.73, waistWidth, 0.65],
      [0.95, hipWidth, 0.75],
      [1.035, hipWidth * 0.85, 0.65],
    ];
    const contour = (edge: number) => [
      ...sections.map(([t, width, inset]) => at(t, -width - inset * edge)),
      ...sections.slice().reverse().map(([t, width, inset]) => at(t, width + inset * edge)),
    ];
    const neck = offset(shoulder, up.x * 0.35 * u, up.y * 0.35 * u);
    tube(g, INK, neck, head, 1.85 * u, 1.67 * u);
    tube(g, skinShade, neck, head, 1.39 * u, 1.21 * u);
    tube(g, pal.skin, offset(neck, -u * 0.4, 0), offset(head, -u * 0.25, 0), 0.52 * u, 0.73 * u);
    polygon(g, INK, ...contour(1.41).map((pt, i) => {
      const section = Math.min(i, sections.length * 2 - 1 - i);
      const edge = section === 0 ? 0.36 : section === sections.length - 1 ? -0.36 : 0;
      return offset(pt, up.x * edge * u, up.y * edge * u);
    }));
    polygon(g, jerseyShade, ...contour(0.83));
    polygon(g, pal.shirt, at(-0.065, -shWidth * 0.65), at(0.035, -shWidth - 0.58),
      at(0.19, -chestWidth - 0.53), at(0.43, -ribsWidth - 0.34),
      at(0.73, -waistWidth - 0.38), at(0.91, -hipWidth - 0.21),
      at(0.97, hipWidth * 0.32), at(0.64, hipWidth * 0.73), at(0.27, shWidth * 0.79),
      at(0.028, shWidth * 0.66), at(-0.075, shWidth * 0.39));
    polygon(g, jerseyLight, at(0.02, -shWidth * 0.76), at(0.12, -shWidth * 0.95),
      at(0.23, -shWidth * 0.61), at(0.23, -0.61), at(0.17, -0.18), at(0.093, -1.65));
    polygon(g, pal.shirtDark, at(0.51, shWidth * 0.52), at(0.67, hipWidth * 0.82),
      at(0.92, hipWidth * 0.36), at(0.82, -hipWidth * 0.12));
    polygon(g, trim, at(0.25, -(chestWidth * 0.75 + ribsWidth * 0.25) - 0.48),
      at(0.43, -ribsWidth - 0.39), at(0.77, -waistWidth - 0.43),
      at(0.68, -waistWidth - 0.06), at(0.46, -ribsWidth + 0.29));
    polygon(g, pal.shirtDark, at(-0.11, -1.8), at(-0.13, 1.8), at(0.06, 1.36),
      at(0.113, 0.05), at(0.069, -1.38));
    polygon(g, trim, at(-0.068, -1.46), at(0.03, 0), at(-0.077, 1.5),
      at(0.021, 1.38), at(0.1, 0), at(0.018, -1.29));
    if (profile > 0.35) {
      const edge = facing * (back ? -1 : 1);
      polygon(g, jerseyShade, at(0.13, edge * shWidth), at(0.33, edge * shWidth * 0.38),
        at(0.89, edge * hipWidth * 0.52), at(0.93, edge * hipWidth));
    }
    if (back && profile < 0.88) {
      // The number shears with the shirt as the shoulders rotate over the hips.
      polygon(g, jerseyShade, at(0.315, -1.78), at(0.315, 1.62), at(0.44, 1.64),
        at(0.694, 0.14), at(0.694, -1.01), at(0.43, 0.37), at(0.43, -1.76));
      polygon(g, 0xe0fff6, at(0.287, -1.98), at(0.287, 1.38), at(0.402, 1.38),
        at(0.666, -0.11), at(0.666, -1.16), at(0.4, 0.12), at(0.4, -1.98));
    } else if (!back) {
      polygon(g, 0xfff0ce, at(0.27, -1.88), at(0.34, -0.77), at(0.38, -1.06), at(0.335, -1.92));
    }
  }

  function face(): void {
    const turn = Math.max(-1, Math.min(1, pose.gazeX * cameraX + facing * profile * 0.72));
    const tilt = pose.gazeZ * 0.65;
    const at = (x: number, y: number) => {
      const tuft = Math.max(0, -y - 2.5);
      return offset(head, (x + turn * y * 0.09 + tuft * sway * 0.27) * 0.93 * u,
        ((y - tilt * x * turn * 0.19 + tuft * p.vz * 0.08) * 0.91 + 0.22) * u);
    };
    const shape = (color: number, points: [number, number][]) =>
      polygon(g, color, ...points.map(([x, y]) => at(x, y)));

    shape(INK, [[-3.72, -1.48], [-3.34, -3.4], [-1.6, -4.46], [1.74, -4.31],
      [3.13, -3.22], [3.46, -0.97], [3.5 + turn * 0.44, 0.98], [2.77, 2.37],
      [1.26, 3.29], [-1.38, 3.27], [-2.7, 2.49], [-3.66, 0.81]]);
    shape(skinShade, [[-3.11, -1.02], [-2.77, -2.82], [2.83, -2.54], [2.91, -0.96],
      [3.02 + turn * 0.52, 0.77], [2.29, 1.92], [1.13, 2.74], [-1.37, 2.68],
      [-2.31, 1.97], [-3, 0.55]]);
    if (back) {
      shape(pal.skin, [[-2.95, -0.56], [-2.09, -0.28], [-1.75, 1.04], [0.89, 1.6],
        [2.32, 0.28], [2.95, -0.32], [2.88, 0.87], [1.66, 2.02], [0.9, 2.51],
        [-1.45, 2.34], [-2.68, 0.92]]);
      shape(hairShade, [[-3.23, -1.72], [-2.91, -3.16], [-1.75, -3.81],
        [-1.91 + turn * 0.18, -5.13], [0.25, -4.75], [2.41, -4.06], [3.13, -2.85],
        [2.97, -0.77], [1.78, 0.56], [0.75, 1.86], [-0.79, 1.61], [-2.1, 0.76], [-2.41, -0.2]]);
      shape(pal.hair, [[-3.01, -2.14], [-1.71, -3.49], [-1.16, -4.39], [1.01, -4.37],
        [2.83, -3.03], [2.12, -1.12], [0.87, 0.51], [-0.95, 0.91], [-2.05, -0.48]]);
      shape(hairLight, [[-2.66, -2.84], [-1.13, -4.14], [0.81 + turn * 0.35, -4.18],
        [1.68, -3.63], [-0.59, -3.56], [-2.23, -2.15]]);
      shape(tint(pal.hair, hairLight, 0.48), [[-2.21, -1.56], [-0.99, -2.79],
        [1.15, -3.08], [0.41, -2.32], [-1.51, -1.13]]);
      if (profile > 0.48) {
        const d = facing;
        shape(pal.skin, [[d * 2.0, -0.75], [d * 3.1, -1.6], [d * 3.8, 0.3],
          [d * 3.05, 0.5], [d * 2.65, 1.9], [d * 1.25, 2.3]]);
        shape(INK, [[d * 2.5, -0.65], [d * 3.15, -0.76], [d * 3.14, 0], [d * 2.6, 0]]);
      } else if (Math.abs(turn) > 0.47) {
        const s = Math.sign(turn);
        shape(skinShade, [[s * 2.79, -0.42], [s * 3.33, -0.25],
          [s * (2.92 + Math.abs(turn)), 0.43 + tilt * 0.2], [s * 2.75, 0.94]]);
      }
    } else {
      shape(pal.skin, [[-2.44, -1.75], [-0.6, -2.25], [2.38, -1.44], [2.7, -0.32],
        [2.43, 1.48], [1.19, 2.38], [-0.66, 2.47], [-2.03, 1.59], [-2.66, 0.04]]);
      shape(skinLight, [[turn * 0.51 - 1.84, -1.21 - tilt], [turn * 0.68 + 0.33, -1.61 - tilt],
        [turn * 0.68 + 0.61, 0.35 - tilt], [turn * 0.62 + 0.19, 0.8 - tilt],
        [-0.91, 0.38], [-1.98, 0.92]]);
      shape(hairShade, [[-3.35, -1.44], [-3.25, -3.18], [-2.16, -4.18],
        [-0.61, -4.9], [1.99 + turn * 0.27, -4.54], [3.21, -3.49],
        [3.35, -1.58], [2.66, -0.31], [2.13, -1.71], [0.84, -1.96],
        [-0.71, -1.34], [-2.26, -0.99], [-2.91, -0.14]]);
      shape(hairLight, [[-2.9, -2.98], [-1.61, -4.02], [0.57, -4.27],
        [1.92, -3.8], [-0.48, -3.59], [-2.49, -2.53]]);
      shape(tint(pal.hair, hairLight, 0.54), [[-2.67, -2.01], [-0.55, -3.15],
        [1, -3.26], [0.36, -2.64], [-2.12, -1.46]]);
      const eyes = turn * 0.59;
      const eyeLine = -0.24 - tilt;
      shape(INK, [[eyes - 1.81, eyeLine - 0.15], [eyes - 0.61, eyeLine - 0.22],
        [eyes - 0.61, eyeLine + 0.32], [eyes - 1.73, eyeLine + 0.4]]);
      shape(INK, [[eyes + 0.64, eyeLine - 0.2], [eyes + 1.56, eyeLine - 0.1],
        [eyes + 1.56, eyeLine + 0.37], [eyes + 0.64, eyeLine + 0.3]]);
      shape(skinShade, [[eyes - 0.57, 1.74 - tilt], [eyes + 0.67, 1.62 - tilt],
        [eyes + 0.55, 2.0 - tilt], [eyes - 0.47, 2.01 - tilt]]);
    }
  }

  const legs: Side[] = pointDepth(pose.footL) > pointDepth(pose.footR) ? ['L', 'R'] : ['R', 'L'];
  legs.forEach(leg);

  const armDepth = (side: Side) => pointDepth(pose[`elbow${side}`]) * 0.42 + pointDepth(pose[`hand${side}`]) * 0.58;
  const arms: Side[] = armDepth('L') > armDepth('R') ? ['L', 'R'] : ['R', 'L'];
  const racketBehind = (pointDepth(pose.racketHead) + pointDepth(pose.handR)) / 2 > chestDepth;
  if (racketBehind) racket();
  arms.filter((side) => armDepth(side) > chestDepth).forEach(arm);
  torso();
  face();
  if (!racketBehind) racket();
  arms.filter((side) => armDepth(side) <= chestDepth).forEach(arm);
}
