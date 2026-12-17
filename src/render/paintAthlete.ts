import type { Graphics } from 'pixi.js';
import type { PlayerState } from '../sim/player';
import type { Vec3 } from '../sim/vec3';
import type { Pose } from './athletePose';
import type { CharacterAppearance } from './characterAppearance';
import { depthOf, pxPerMeter, toScreen, type Screen } from './view';

type Point = Screen;
type Side = 'L' | 'R';

const INK = 0x221f2a;
const UP = { x: 0, y: 1 };
const RACKET_OVAL = Array.from({ length: 16 }, (_, i) => ({
  x: Math.cos(i * Math.PI / 8),
  y: Math.sin(i * Math.PI / 8),
}));
// Coordinates in each glyph run from zero to one across and down the shirt.
const digit = (...paths: number[][]): Point[][] => paths.map((path) => {
  const points: Point[] = [];
  for (let i = 0; i < path.length; i += 2) points.push({ x: path[i], y: path[i + 1] });
  return points;
});
const JERSEY_DIGITS: Record<string, Point[][]> = {
  0: digit([0.15, 0, 0.85, 0, 1, 0.12, 1, 0.88, 0.85, 1, 0.15, 1, 0, 0.88, 0, 0.12, 0.15, 0]),
  1: digit([0.22, 0.21, 0.59, 0, 0.59, 1]),
  2: digit([0, 0.15, 0.17, 0, 0.85, 0, 1, 0.16, 1, 0.34, 0, 0.85, 0, 1, 1, 1]),
  3: digit([0, 0, 0.86, 0, 1, 0.14, 1, 0.38, 0.77, 0.48, 1, 0.62, 1, 0.86, 0.86, 1, 0, 1],
    [0.29, 0.48, 0.77, 0.48]),
  4: digit([0.71, 0, 0, 0.65, 1, 0.65], [0.77, 0.19, 0.77, 1]),
  5: digit([1, 0, 0, 0, 0, 0.47, 0.82, 0.47, 1, 0.61, 1, 0.85, 0.83, 1, 0, 1]),
  6: digit([0.92, 0, 0.23, 0, 0, 0.22, 0, 0.85, 0.19, 1, 0.83, 1, 1, 0.85, 1, 0.59, 0.83, 0.46, 0, 0.46]),
  7: digit([0, 0, 1, 0, 0.34, 1]),
  8: digit([0.19, 0, 0.81, 0, 1, 0.15, 1, 0.34, 0.81, 0.48, 0.19, 0.48, 0, 0.34, 0, 0.15, 0.19, 0],
    [0.81, 0.48, 1, 0.62, 1, 0.85, 0.81, 1, 0.19, 1, 0, 0.85, 0, 0.62, 0.19, 0.48]),
  9: digit([0.06, 1, 0.77, 1, 1, 0.77, 1, 0.15, 0.81, 0, 0.17, 0, 0, 0.15, 0, 0.41, 0.17, 0.54, 1, 0.54]),
};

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
  return length > 0.01 ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : UP;
}

/** The canvas is rendered at 2x, so the edges land on its half-pixel lattice. */
function pixelVertices(points: readonly Point[]): number[] {
  const vertices: number[] = [];
  for (const { x, y } of points) vertices.push(snap(x), snap(y));
  return vertices;
}

function polygon(g: Graphics, color: number, ...points: Point[]): void {
  g.poly(pixelVertices(points), true).fill(color);
}

function tube(g: Graphics, color: number, a: Point, b: Point, r0: number, r1: number): void {
  const u = axis(a, b);
  polygon(g, color,
    offset(a, u.y * r0, -u.x * r0), offset(a, -u.y * r0, u.x * r0),
    offset(b, -u.y * r1, u.x * r1), offset(b, u.y * r1, -u.x * r1));
}

function line(g: Graphics, color: number, width: number, points: readonly Point[], closed = false): void {
  g.poly(pixelVertices(points), closed)
    .stroke({ color, width, join: 'round', cap: 'round' });
}

/** Outline of the projected shoe last, including the faces visible at this angle. */
function hull(points: Point[]): Point[] {
  const ordered = points.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (row: Point[]) => {
    const edge: Point[] = [];
    for (const p of row) {
      while (edge.length >= 2) {
        const a = edge[edge.length - 2];
        const b = edge[edge.length - 1];
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        edge.pop();
      }
      edge.push(p);
    }
    edge.pop();
    return edge;
  };
  return [...half(ordered), ...half(ordered.reverse())];
}

/** A tapered silhouette with a rounded outside and a compressed inside at the bend. */
function limb(
  g: Graphics, a: Point, joint: Point, b: Point, width: [number, number, number, number, number],
  unit: number, shade: number, skin: number, light: number,
): void {
  const upperLength = Math.hypot(joint.x - a.x, joint.y - a.y);
  const lowerLength = Math.hypot(b.x - joint.x, b.y - joint.y);
  const upper = upperLength > 0.01 ? axis(a, joint) : axis(joint, b);
  const lower = lowerLength > 0.01 ? axis(joint, b) : upper;
  const upperSide = { x: upper.y, y: -upper.x };
  const lowerSide = { x: lower.y, y: -lower.x };
  const dot = upper.x * lower.x + upper.y * lower.y;
  const cross = upper.x * lower.y - upper.y * lower.x;
  const outside = cross < 0 ? -1 : 1;
  const angle = Math.atan2(cross, dot);
  const arcSide = (fraction: number) => {
    const cos = Math.cos(angle * fraction);
    const sin = Math.sin(angle * fraction);
    return { x: upperSide.x * cos - upperSide.y * sin, y: upperSide.x * sin + upperSide.y * cos };
  };
  const arcA = arcSide(1 / 3);
  const arcB = arcSide(2 / 3);
  const upperMid = mix(a, joint, 0.31);
  const lowerMid = mix(joint, b, 0.29);
  const flex = (1 - dot) * 0.5;
  const r0 = width[0] * unit;
  const upperRadius = width[1] * unit * (1 + 0.13 * flex);
  const bendRadius = width[2] * unit;
  const lowerRadius = width[3] * unit * (1 + 0.09 * flex);
  const r2 = width[4] * unit;
  const border = unit * 0.63;
  const miter = Math.abs(cross) / Math.max(0.001, 1 + dot);
  const folded = dot < -0.8 || miter * (bendRadius + border) >
    Math.min(0.69 * upperLength, 0.29 * lowerLength);
  const lift = (p: Point, n: Point, r: number) => offset(p, n.x * r, n.y * r);
  const contour = (color: number, edge: number, scale: number, lightBias: number) => {
    const placed = (p: Point, n: Point, r: number, side: number) =>
      lift(p, n, (r * scale + edge) * side + n.x * lightBias);
    const outer = [
      placed(a, upperSide, r0, outside), placed(upperMid, upperSide, upperRadius, outside),
      placed(joint, upperSide, bendRadius, outside), placed(joint, arcA, bendRadius, outside),
      placed(joint, arcB, bendRadius, outside), placed(joint, lowerSide, bendRadius, outside),
      placed(lowerMid, lowerSide, lowerRadius, outside), placed(b, lowerSide, r2, outside),
    ];
    const innerTip = placed(b, lowerSide, r2, -outside);
    const innerLower = placed(lowerMid, lowerSide, lowerRadius, -outside);
    const innerUpper = placed(upperMid, upperSide, upperRadius, -outside);
    const innerRoot = placed(a, upperSide, r0, -outside);
    if (folded) {
      // The inside offset lines cross back into a segment in a tight fold.
      // Let the two volumes occlude each other, with only the outer arc exposed.
      const innerIn = placed(joint, upperSide, bendRadius, -outside);
      const innerOut = placed(joint, lowerSide, bendRadius, -outside);
      polygon(g, color, outer[0], outer[1], outer[2], innerIn, innerUpper, innerRoot);
      polygon(g, color, outer[5], outer[6], outer[7], innerTip, innerLower, innerOut);
      polygon(g, color, outer[2], outer[3], outer[4], outer[5], joint);
    } else {
      const innerBend = offset(joint, (upperSide.x + lowerSide.x) / (1 + dot)
        * -(bendRadius * scale + edge) * outside + lightBias,
        (upperSide.y + lowerSide.y) / (1 + dot) * -(bendRadius * scale + edge) * outside);
      polygon(g, color, ...outer, innerTip, innerLower, innerBend, innerUpper, innerRoot);
    }
  };
  contour(INK, border, 1, 0);
  contour(shade, 0, 1, 0);
  contour(skin, 0, 0.71, -0.15 * unit);

  const compression = Math.max(0, flex - 0.45) * Math.abs(cross);
  if (compression > 0) {
    const creaseEnd = mix(joint, b, 0.21);
    const inner = -outside * bendRadius;
    polygon(g, shade, lift(joint, lowerSide, inner * 0.54),
      lift(creaseEnd, lowerSide, inner * (0.54 - compression)),
      lift(creaseEnd, lowerSide, inner * 0.54));
  }

  // The highlight stays on the upper segment and tapers before the compression.
  const bias = -upperSide.x * 0.43;
  const highlightStart = mix(a, joint, 0.29);
  const highlightEnd = mix(a, joint, 0.69);
  polygon(g, light, lift(highlightStart, upperSide, upperRadius * (bias + 0.19)),
    lift(highlightEnd, upperSide, bendRadius * (bias + 0.10)),
    lift(highlightEnd, upperSide, bendRadius * (bias - 0.10)),
    lift(highlightStart, upperSide, upperRadius * (bias - 0.09)));
}

export function paintAthlete(g: Graphics, pose: Pose, appearance: CharacterAppearance, p: PlayerState, ppm: number, camera?: AthleteCamera): void {
  const projectPoint = camera?.project ?? project;
  const pointDepth = camera?.depth ?? depth;
  const pointScale = camera?.scaleAt ?? scaleAt;
  const yaw = pose.chestYaw - (camera?.orbit ?? 0);
  const viewOfChest = -p.side * Math.cos(yaw);
  const back = viewOfChest < 0;
  const signedTurn = -p.side * Math.sin(yaw);
  const profile = Math.abs(signedTurn);
  const facing = Math.sign(signedTurn);
  const cameraX = Math.cos(camera?.orbit ?? 0);
  const u = Math.max(0.65, ppm / 26);
  const flutter = Math.min(1, Math.hypot(p.vel.x, p.vel.y) / 4 + Math.abs(p.vz) / 3);
  const sway = flutter * Math.sin(p.time * 23) - (p.vel.x * cameraX - p.vel.y * Math.sin(camera?.orbit ?? 0)) * 0.13;
  const { jersey, shorts, skin, hair, shoes, socks, wristbands } = appearance;
  const skinShade = tint(skin, 0x783c40, 0.49);
  const skinLight = tint(skin, 0xffebbd, 0.56);
  const jerseyLight = tint(jersey.base, jersey.trim, 0.39);
  const jerseyShade = tint(jersey.panels, INK, 0.29);
  const trim = jersey.trim;
  const shortShade = tint(shorts.base, 0x141923, 0.5);
  const shortLight = tint(shorts.base, shorts.panels, 0.65);
  const hairShade = tint(hair.color, 0x15141d, 0.55);
  const hairLight = tint(hair.color, 0xc8926e, 0.34);

  const shL = projectPoint(pose.shL);
  const shR = projectPoint(pose.shR);
  const hipL = projectPoint(pose.hipL);
  const hipR = projectPoint(pose.hipR);
  const shoulder = mix(shL, shR, 0.5);
  const hip = mix(hipL, hipR, 0.5);
  const head = projectPoint(pose.head);
  const handR = projectPoint(pose.handR);
  const racketHead = projectPoint(pose.racketHead);
  const shoulderDepth = (pointDepth(pose.shL) + pointDepth(pose.shR)) * 0.5;
  const hipDepth = (pointDepth(pose.hipL) + pointDepth(pose.hipR)) * 0.5;
  const chestDepth = (shoulderDepth + hipDepth) * 0.5;
  const spine = axis(shoulder, hip);
  const spineLength = Math.max(1, Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y));
  const torsoDepthAt = (at: Point) => {
    const t = ((at.x - shoulder.x) * spine.x + (at.y - shoulder.y) * spine.y) / spineLength;
    return shoulderDepth + (hipDepth - shoulderDepth) * Math.max(0, Math.min(1, t));
  };

  function pelvis(): void {
    // The waistband spans the hip sockets. The crotch follows both upper thighs.
    const inset = (p: Point, amount: number) => offset(p, spine.x * amount * u, spine.y * amount * u);
    const left = mix(hipL, projectPoint(pose.kneeL), 0.19);
    const right = mix(hipR, projectPoint(pose.kneeR), 0.19);
    const center = mix(left, right, 0.5);
    const topL = inset(hipL, -0.98);
    const topR = inset(hipR, -0.98);
    const topCenter = inset(hip, -0.72);
    polygon(g, INK, topL, topCenter, topR, right, inset(center, 0.65), left);
    polygon(g, shortShade, topL, topCenter, topR, right, inset(center, 0.15), left);
    polygon(g, shortLight, topL, topCenter, topR, inset(topR, 0.55), inset(topCenter, 0.64), inset(topL, 0.55));
  }

  function leg(side: Side): void {
    const h = side === 'L' ? hipL : hipR;
    const kneeWorld = pose[`knee${side}`];
    const footWorld = pose[`foot${side}`];
    const k = projectPoint(kneeWorld);
    const direction = pose[`toeDir${side}`];
    const heel = side === 'L' ? pose.heel : 0;
    const toe = side === 'R' ? pose.leadToeLift : 0;
    // The sole and upper share the planted foot's orientation and pitch.
    const shoeWorld = (along: number, across: number, height: number) => ({
      x: footWorld.x + along * direction.x - across * direction.y,
      y: footWorld.y + along * direction.y + across * direction.x,
      z: footWorld.z + height + heel * Math.max(0, 0.145 - along) * 0.36
        + toe * Math.max(0, along + 0.055) * 0.40,
    });
    const shoe = (along: number, across: number, height: number) => projectPoint(shoeWorld(along, across, height));
    const hem = mix(h, k, 0.57);
    const ankle = shoe(-0.02, 0, 0.065);
    limb(g, hem, k, ankle, [2.22, 2.04, 1.48, 1.78, 0.84], u, skinShade, skin, skinLight);
    const sockHeight = socks.height === 'crew' ? 0.68 : 0.83;
    const sock = mix(k, ankle, sockHeight);
    const cuff = mix(k, ankle, sockHeight + 0.075);
    const collar = mix(ankle, shoe(-0.02, 0, 0.04), 0.65);
    const shin = axis(k, ankle);
    const wrap = (at: Point, width: number) => offset(at, shin.y * width * u, -shin.x * width * u);
    const sockShade = tint(socks.color, 0x3c4964, 0.31);
    const sockRadius = socks.height === 'crew' ? 1.21 : 1.04;
    polygon(g, INK, wrap(sock, -sockRadius - 0.29), wrap(sock, sockRadius + 0.29),
      wrap(collar, 1.23), wrap(collar, -1.23));
    polygon(g, sockShade, wrap(sock, -sockRadius), wrap(sock, sockRadius),
      wrap(collar, 0.97), wrap(collar, -0.97));
    const sockLight = -shin.y * 0.23;
    polygon(g, socks.color, wrap(sock, sockLight - 0.68), wrap(sock, sockLight + 0.68),
      wrap(collar, sockLight + 0.6), wrap(collar, sockLight - 0.6));
    if (socks.stripe !== undefined) {
      polygon(g, socks.stripe, wrap(sock, -sockRadius), wrap(sock, sockRadius), wrap(cuff, sockRadius), wrap(cuff, -sockRadius));
    }

    const heelBack = -0.078;
    const toeFront = 0.20;
    const sole = (z: number, inset: number) => [
      shoe(heelBack + inset, -0.032, z), shoe(heelBack + inset, 0.031, z),
      shoe(-0.012, 0.054 - inset, z), shoe(0.137, 0.065 - inset, z),
      shoe(toeFront - inset, 0.032, z), shoe(toeFront - inset, -0.031, z),
      shoe(0.152, -0.057 + inset, z), shoe(0.002, -0.046 + inset, z),
    ];
    const bottom = sole(0.013, 0.005);
    const tread = sole(0.034, 0);
    const midsole = sole(0.055, 0.002);
    const upper = [
      shoe(heelBack + 0.013, -0.029, 0.101), shoe(heelBack + 0.012, 0.03, 0.101),
      shoe(0.007, 0.04, 0.121), shoe(0.046, 0.042, 0.106),
      shoe(0.143, 0.04, 0.077), shoe(0.18, 0.015, 0.072),
      shoe(0.169, -0.029, 0.081), shoe(0.026, -0.037, 0.119),
    ];
    line(g, INK, 0.83 * u, hull([...bottom, ...upper, ...tread]), true);
    polygon(g, shoes.sole, ...hull([...bottom, ...tread]));
    polygon(g, tint(shoes.upper, 0xe9f1fb, 0.55), ...hull([...tread, ...midsole]));
    polygon(g, tint(shoes.upper, 0x455475, 0.26), ...hull([...midsole, ...upper]));
    polygon(g, shoes.upper, ...upper);
    const visibleSide = pointDepth(shoeWorld(0, 0.05, 0.07)) < pointDepth(shoeWorld(0, -0.05, 0.07)) ? 1 : -1;
    const panel = (along: number, across: number, height: number) => shoe(along, across * visibleSide, height);
    polygon(g, shoes.accent, panel(-0.064, 0.03, 0.092), panel(-0.018, 0.044, 0.108),
      panel(0.053, 0.049, 0.098), panel(0.117, 0.053, 0.066), panel(0.046, 0.05, 0.065),
      panel(-0.015, 0.046, 0.075));
    polygon(g, tint(shoes.upper, 0xffffff, 0.35), shoe(0.068, -0.035, 0.101),
      shoe(0.134, -0.032, 0.091), shoe(0.164, 0.008, 0.085), shoe(0.083, 0.021, 0.105));
    if (pointScale(footWorld) > 20) {
      line(g, tint(shoes.accent, shoes.upper, 0.60), 0.43 * u,
        [shoe(0.025, -0.023, 0.122), shoe(0.043, 0.023, 0.115)]);
    }

    const thigh = axis(h, k);
    const top = mix(offset(h, -thigh.x * 0.96 * u, -thigh.y * 0.96 * u), hip, 0.17);
    const seam = (t: number, d: number) => offset(mix(top, hem, t), thigh.y * d * u, -thigh.x * d * u);
    const outward = ((h.x - hip.x) * thigh.y - (h.y - hip.y) * thigh.x) / u;
    const panelSide = Math.sign(outward) || (side === 'L' ? -1 : 1);
    const panelWidth = Math.min(1, Math.abs(outward) / 1.25);
    polygon(g, INK, seam(0, -1.68), seam(0.13, -2.91), seam(0.31, -3.2), seam(0.96, -2.64),
      seam(1.05, 0), seam(0.96, 2.64), seam(0.31, 3.2), seam(0.13, 2.91), seam(0, 1.68));
    polygon(g, shorts.base, seam(0.04, -1.81), seam(0.24, -2.66), seam(0.91, -2.14),
      seam(1.01, 0), seam(0.91, 2.14), seam(0.24, 2.66), seam(0.04, 1.81));
    polygon(g, shortLight, seam(0.16, -1.87), seam(0.28, -0.54), seam(0.8, -0.68), seam(0.87, -1.39));
    polygon(g, shortShade, seam(0.73, -2.19), seam(0.89, 0.16), seam(0.75, 2.24),
      seam(0.91, 2.11), seam(1.01, 0), seam(0.91, -2.11));
    const sidePanel = (t: number, d: number) => seam(t, panelSide * d);
    polygon(g, shorts.panels, sidePanel(0.21, 2.48), sidePanel(0.82, 2.24), sidePanel(0.91, 2.08),
      sidePanel(0.87, 2.08 - 0.87 * panelWidth), sidePanel(0.35, 2.55 - 0.86 * panelWidth));
  }

  const shaft = axis(handR, racketHead);
  const shaftLength = Math.hypot(racketHead.x - handR.x, racketHead.y - handR.y);
  const gripPoint = (along: number) => offset(handR, shaft.x * along * u, shaft.y * along * u);
  const gripShoulder = gripPoint(Math.min(1.86, shaftLength * 0.30 / u));

  function racket(): void {
    // The string bed follows the shaft and rolls with the chest's lateral axis.
    // Keep a narrow rim visible when the string bed turns edge-on.
    const point = pose.racketHead;
    const orbit = pose.chestYaw;
    const acrossFrame = projectPoint({ x: point.x + Math.cos(orbit) * 0.11, y: point.y + Math.sin(orbit) * 0.11, z: point.z });
    const frameProjection = Math.abs((acrossFrame.x - racketHead.x) * shaft.y - (acrossFrame.y - racketHead.y) * shaft.x);
    const length = Math.min(4.5 * u, Math.hypot(1.75 * u, shaftLength * 0.27));
    const width = Math.min(3.0 * u, Math.hypot(1.25 * u, frameProjection));
    const at = (x: number, y: number) => offset(racketHead, shaft.y * x + shaft.x * y, -shaft.x * x + shaft.y * y);
    const throat = at(0, -length * 0.95);
    if (shaftLength > length + 1.1 * u) {
      tube(g, INK, gripShoulder, throat, 0.63 * u, 0.57 * u);
      tube(g, 0xbdcfd7, gripShoulder, throat, 0.29 * u, 0.29 * u);
    }
    const rim = RACKET_OVAL.map(({ x, y }) => at(x * width * (0.95 + 0.12 * y), y * length));
    if (width > 1.55 * u) {
      for (const t of [-0.48, 0, 0.48]) {
        const extent = Math.sqrt(0.82 - t * t);
        line(g, 0x93aeb3, 0.36 * u, [at(t * width, -extent * length), at(t * width, extent * length)]);
        line(g, 0x93aeb3, 0.36 * u, [at(-extent * width, t * length), at(extent * width, t * length)]);
      }
    }
    line(g, INK, 1.28 * u, rim, true);
    line(g, 0xdce9ee, 0.66 * u, rim, true);
    line(g, jersey.trim, 0.77 * u, rim.slice(10, 15));
  }

  function arm(side: Side): void {
    const sh = side === 'L' ? shL : shR;
    const e = projectPoint(pose[`elbow${side}`]);
    const h = projectPoint(pose[`hand${side}`]);
    const end = mix(sh, e, 0.38);
    limb(g, end, e, h, [1.87, 1.84, 1.22, 1.46, 0.88], u, skinShade, skin, skinLight);
    const forearm = axis(e, h);
    const hand = (along: number, wide: number) =>
      offset(h, (forearm.x * along + forearm.y * wide) * u, (forearm.y * along - forearm.x * wide) * u);
    const band = side === 'L' ? wristbands?.left : wristbands?.right;
    if (band !== undefined) {
      tube(g, tint(band, INK, 0.38), mix(e, h, 0.73), mix(e, h, 0.88), 1.16 * u, 1.13 * u);
      tube(g, band, mix(e, h, 0.75), mix(e, h, 0.86), 0.99 * u, 0.95 * u);
    }
    if (side === 'R') {
      const butt = gripPoint(-2.51);
      tube(g, INK, butt, gripShoulder, 0.88 * u, 0.66 * u);
      tube(g, 0x776172, gripPoint(-2.27), gripShoulder, 0.59 * u, 0.45 * u);
      tube(g, 0xb7abb3, gripPoint(-2.49), gripPoint(-2.09), 0.62 * u, 0.56 * u);
      const thumbSide = forearm.y * shaft.x - forearm.x * shaft.y < 0 ? -1 : 1;
      const thumb = (along: number, wide: number) => hand(along, wide * thumbSide);
      polygon(g, INK, thumb(-0.88, -1.27), thumb(0.39, -1.47), thumb(1.36, -0.83),
        thumb(1.44, 0.75), thumb(0.64, 1.23), thumb(-0.37, 1.54), thumb(-0.93, 1.03));
      polygon(g, skin, thumb(-0.91, -0.65), thumb(0.31, -1.0), thumb(1.04, -0.6),
        thumb(1.10, 0.57), thumb(0.43, 0.86), thumb(-0.48, 1.17), thumb(-0.9, 0.57));
      polygon(g, skinShade, thumb(-0.48, 0.81), thumb(0.1, 0.28), thumb(1.01, 0.36),
        thumb(0.65, 0.68), thumb(0.18, 0.63));
      polygon(g, skinLight, thumb(-0.35, -0.69), thumb(0.38, -0.77), thumb(0.95, -0.49), thumb(0.51, -0.26));
    } else {
      polygon(g, INK, hand(-0.79, -1.31), hand(0.26, -1.56), hand(0.92, -0.94),
        hand(1.34, -0.42), hand(1.47, 0.55), hand(0.79, 1.13), hand(-0.16, 1.45), hand(-0.85, 1.22));
      polygon(g, skin, hand(-0.91, -0.67), hand(0.16, -1.08), hand(0.62, -0.63),
        hand(0.81, -0.46), hand(1.01, 0.45), hand(0.44, 0.87), hand(-0.82, 0.73));
      polygon(g, skinShade, hand(-0.12, -0.83), hand(0.45, -0.65), hand(0.74, 0.17), hand(0.45, 0.13));
      polygon(g, skinLight, hand(-0.45, 0.21), hand(0.55, 0.38), hand(0.32, 0.74), hand(-0.3, 0.61));
    }

    const upper = axis(sh, e);
    const cap = mix(offset(sh, -upper.x * 1.45 * u, -upper.y * 1.45 * u), shoulder, 0.19);
    const sleeve = (t: number, width: number) =>
      offset(mix(cap, end, t), upper.y * width * u, -upper.x * width * u);
    polygon(g, INK, sleeve(0, -1.25), sleeve(0.16, -2.35), sleeve(0.39, -2.68), sleeve(0.95, -2.15),
      sleeve(1.04, 0.34), sleeve(0.94, 2.15), sleeve(0.35, 2.53), sleeve(0.12, 2.06), sleeve(0, 1.25));
    polygon(g, jersey.panels, sleeve(0.02, -1.15), sleeve(0.20, -1.99), sleeve(0.40, -2.2),
      sleeve(0.93, -1.77), sleeve(1.02, 0.33), sleeve(0.91, 1.7), sleeve(0.33, 2.06), sleeve(0.02, 1.15));
    polygon(g, jersey.base, sleeve(0.12, -1.02), sleeve(0.35, -1.92), sleeve(0.92, -1.41),
      sleeve(0.97, 0.20), sleeve(0.40, 0.93), sleeve(0.15, 0.88));
    polygon(g, trim, sleeve(0.83, -1.82), sleeve(0.92, -1.77), sleeve(1.02, 0.33),
      sleeve(0.91, 1.70), sleeve(0.84, 1.72), sleeve(0.94, 0.29));

  }

  const neckRoot = mix(shoulder, hip, 0.035);
  const jaw = offset(head, 0, 2.82 * u);
  const neckLength = Math.hypot(jaw.x - neckRoot.x, jaw.y - neckRoot.y);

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
    const sectionTilt = (left: Point, right: Point) => {
      const alongSpine = (right.x - left.x) * spine.x + (right.y - left.y) * spine.y;
      return Math.max(-0.25, Math.min(0.25, alongSpine * halfSpan(left, right) / (20 * u)));
    };
    const shoulderTilt = sectionTilt(shL, shR);
    const hipTilt = sectionTilt(hipL, hipR);
    const at = (t: number, x: number) => {
      const center = mix(shoulder, hip, t);
      const fold = Math.max(0, t - 0.53) * sway * 0.42;
      const shear = (shoulderTilt + (hipTilt - shoulderTilt) * t) * x * u;
      return offset(center, across.x * (x + fold) * u + spine.x * shear,
        across.y * (x + fold) * u + spine.y * shear);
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
    tube(g, INK, neckRoot, head, 2.08 * u, 1.59 * u);
    tube(g, skinShade, neckRoot, jaw, 1.5 * u, 1.19 * u);
    tube(g, skin, offset(neckRoot, -u * 0.34, 0), offset(jaw, -u * 0.23, 0), 0.64 * u, 0.79 * u);
    polygon(g, INK, ...contour(1.41).map((pt, i) => {
      const section = Math.min(i, sections.length * 2 - 1 - i);
      const edge = section === 0 ? 0.36 : section === sections.length - 1 ? -0.36 : 0;
      return offset(pt, up.x * edge * u, up.y * edge * u);
    }));
    polygon(g, jerseyShade, ...contour(0.83));
    polygon(g, jersey.base, at(-0.065, -shWidth * 0.65), at(0.035, -shWidth - 0.58),
      at(0.19, -chestWidth - 0.53), at(0.43, -ribsWidth - 0.34),
      at(0.73, -waistWidth - 0.38), at(0.91, -hipWidth - 0.21),
      at(0.97, hipWidth * 0.32), at(0.64, hipWidth * 0.73), at(0.27, shWidth * 0.79),
      at(0.028, shWidth * 0.66), at(-0.075, shWidth * 0.39));
    const surfaceShift = signedTurn * viewOfChest;
    const surface = (t: number, x: number) => at(t,
      x * (1 - 0.58 * profile) + surfaceShift * (shWidth * 0.62 - t * 0.85));
    // Shoulder yoke and side panels follow the same cross-sections as the base.
    polygon(g, jerseyLight, at(-0.03, -shWidth * 0.82), at(0.02, -shWidth - 0.29),
      at(0.14, -shWidth * 0.76), surface(0.13, -0.78), surface(0.04, -1.60));
    polygon(g, jersey.panels, surface(0.03, 1.22), at(-0.035, shWidth * 0.57),
      at(-0.015, shWidth + 0.24), at(0.17, chestWidth + 0.16), surface(0.135, 1.36));

    const sidePanel = (side: number, exposure: number, color: number) => {
      const edge = (t: number, x: number) => at(t, side * x);
      polygon(g, color, edge(0.19, chestWidth + 0.55), edge(0.43, ribsWidth + 0.46),
        edge(0.73, waistWidth + 0.36), edge(0.95, hipWidth + 0.32),
        edge(1.015, hipWidth * 0.81), edge(0.82, waistWidth - exposure),
        edge(0.53, ribsWidth - exposure), edge(0.26, chestWidth - exposure * 0.57));
      polygon(g, tint(color, trim, 0.76), edge(0.28, chestWidth - exposure * 0.58),
        edge(0.54, ribsWidth - exposure + 0.03), edge(0.82, waistWidth - exposure + 0.07),
        edge(0.95, hipWidth - exposure * 0.61), edge(0.80, waistWidth - exposure + 0.52),
        edge(0.53, ribsWidth - exposure + 0.62));
    };
    const panelSpread = profile * 0.33;
    sidePanel(-1, 0.59 + panelSpread + 0.96 * Math.max(0, surfaceShift), jersey.panels);
    sidePanel(1, 0.59 + panelSpread - 0.96 * Math.min(0, surfaceShift), jerseyShade);

    const crease = Math.min(0.11, Math.abs(shoulderTilt - hipTilt) * 0.30 + flutter * 0.032);
    polygon(g, tint(jersey.base, jersey.panels, 0.63), surface(0.73 - crease, -3.12),
      surface(0.81, -0.21), surface(0.87 + crease, 1.06), surface(0.85, -0.67));
    polygon(g, jerseyLight, surface(0.88, -2.57), surface(0.92, 0.13), surface(0.955, -0.48), surface(0.93, -2.58));

    const neckDrop = 0.08 + 0.055 * viewOfChest;
    polygon(g, jerseyShade, surface(-0.14, -1.80), surface(-0.14, 1.80),
      surface(0.03, 1.44), surface(neckDrop + 0.045, 0), surface(0.03, -1.44));
    polygon(g, trim, surface(-0.106, -1.42), surface(-0.106, 1.42),
      surface(0.015, 1.16), surface(neckDrop + 0.015, 0), surface(0.015, -1.16));
    polygon(g, skinShade, surface(-0.143, -1.23), surface(-0.143, 1.23),
      surface(-0.014, 1.02), surface(neckDrop - 0.039, 0), surface(-0.014, -1.02));

    if (back && profile < 0.87 && jersey.number && /^\d{1,2}$/.test(jersey.number)) {
      const digitWidth = jersey.number.length === 1 ? 2.92 : 1.98;
      const spacing = digitWidth + 0.9;
      const start = -(spacing * (jersey.number.length - 1) + digitWidth) / 2;
      for (let i = 0; i < jersey.number.length; i++) {
        const paths = JERSEY_DIGITS[jersey.number[i]].map(path => path.map(({ x, y }) =>
          surface(0.30 + y * 0.34, start + spacing * i + x * digitWidth + (0.5 - y) * 0.58)));
        for (const path of paths) line(g, jerseyShade, 1.44 * u, path);
        for (const path of paths) line(g, 0xf6f5e8, 0.89 * u, path);
      }
    } else if (!back && profile < 0.78) {
      polygon(g, trim, surface(0.29, -2.50), surface(0.29, -0.99),
        surface(0.355, -1.28), surface(0.355, -2.47));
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

    shape(INK, [[-3.65, -1.32], [-3.02, -3.23], [-1.56, -3.72], [1.71, -3.63],
      [3.05, -2.94], [3.44, -0.97], [3.5 + turn * 0.44, 0.98], [2.77, 2.37],
      [1.26, 3.29], [-1.38, 3.27], [-2.7, 2.49], [-3.66, 0.81]]);
    shape(skinShade, [[-3.11, -1.02], [-2.77, -2.82], [2.83, -2.54], [2.91, -0.96],
      [3.02 + turn * 0.52, 0.77], [2.29, 1.92], [1.13, 2.74], [-1.37, 2.68],
      [-2.31, 1.97], [-3, 0.55]]);
    if (back) {
      shape(skin, [[-2.95, -0.56], [-2.09, -0.28], [-1.75, 1.04], [0.89, 1.6],
        [2.32, 0.28], [2.95, -0.32], [2.88, 0.87], [1.66, 2.02], [0.9, 2.51],
        [-1.45, 2.34], [-2.68, 0.92]]);
    } else {
      shape(skin, [[-2.44, -1.75], [-0.6, -2.25], [2.38, -1.44], [2.7, -0.32],
        [2.43, 1.48], [1.19, 2.38], [-0.66, 2.47], [-2.03, 1.59], [-2.66, 0.04]]);
      shape(skinLight, [[turn * 0.51 - 1.84, -1.21 - tilt], [turn * 0.68 + 0.33, -1.61 - tilt],
        [turn * 0.68 + 0.61, 0.35 - tilt], [turn * 0.62 + 0.19, 0.8 - tilt],
        [-0.91, 0.38], [-1.98, 0.92]]);
    }
    const crown: [number, number][] = hair.style === 'swept'
      ? [[-3.34, -2.9], [-2.83, -4.04], [-1.97, -3.93], [-1.38, -5.32],
        [-0.41, -4.65], [0.58, -5.08], [1.50, -4.57], [2.67, -4.56], [3.41, -3.05]]
      : hair.style === 'crop'
        ? [[-3.23, -2.83], [-2.72, -3.75], [-1.34, -4.28], [1.23, -4.24], [2.65, -3.82], [3.23, -2.80]]
        : [[-3.55, -2.60], [-3.49, -3.68], [-2.74, -4.34], [-2.09, -4.28], [-1.58, -5.02],
          [-0.72, -5.24], [0.04, -4.94], [0.91, -5.31], [1.88, -5.08], [2.25, -4.55],
          [3.03, -4.52], [3.62, -3.62], [3.58, -2.62]];
    const rear = Math.max(0, Math.min(1, 0.5 - viewOfChest * 1.18));
    const hairline = hair.style === 'crop' ? 0.38 : hair.style === 'curls' ? 0.17 : 0;
    const edge: [number, number][] = [[3.31, -1.07], [2.79, 0.36 - rear * 0.37], [2.25, -1.66 + rear * 1.54 - hairline],
      [1.12, -2.06 + rear * 3.32 - hairline], [-0.62, -1.54 + rear * 2.85 - hairline],
      [-1.85, -1.16 + rear * 1.99 - hairline], [-2.56, -0.31 + rear * 0.43], [-3.34, -1.28]];
    shape(INK, [...crown, ...edge]);
    shape(hairShade, [...crown.map(([x, y]): [number, number] => [x * 0.94, y + 0.34]),
      ...edge.map(([x, y]): [number, number] => [x * 0.95, y - 0.17])]);
    shape(hair.color, [[-3.1, -2.71], [-2.21, -3.83], [-0.86, -4.13], [1.33, -3.99],
      [2.86, -3.31], [2.59, -1.71], [1.23, -1.97 + rear * 2.19 - hairline],
      [-0.96, -1.87 + rear * 2.63 - hairline], [-2.43, -1.3 + rear * 0.75]]);
    if (hair.style === 'curls') {
      shape(hairLight, [[-2.64, -3.36], [-1.84, -4.13], [-0.93, -4.43], [-0.37, -4.08],
        [-1.45, -3.68], [-1.7, -3.16]]);
      shape(hairLight, [[0.08, -3.62], [0.65, -4.56], [1.41, -4.59], [2.09, -4.1], [1.13, -3.91]]);
    } else {
      shape(hairLight, [[-2.68, -2.95], [-1.51, -3.96], [-0.24, -4.08],
        [1.52, -3.82], [-0.56, -3.37], [-1.75, -2.87], [-2.28, -2.36]]);
      if (hair.style === 'swept') {
        shape(tint(hair.color, hairLight, 0.56), [[-1.6, -2.26], [-0.38, -3.06], [1.8, -3.29],
          [1.11, -2.75], [-0.49, -2.57], [-1.44, -1.74]]);
      }
    }

    const eyes = turn * 0.59;
    const eyeLine = -0.24 - tilt;
    if (profile > 0.48) {
      const d = facing;
      shape(skin, [[d * 2.32, -0.75], [d * 3.13, -0.78], [d * (3.35 + profile * 0.51), 0.39],
        [d * 3.04, 0.52], [d * 2.49, 1.69], [d * 1.75, 1.81]]);
      shape(skinShade, [[-d * 2.58, 0.06], [-d * 3.11, -0.41], [-d * 3.18, 0.5],
        [-d * 2.76, 1.17], [-d * 2.35, 0.96]]);
      if (viewOfChest > -0.5) {
        shape(INK, [[d * 2.34, eyeLine - 0.08], [d * 3.10, eyeLine - 0.05],
          [d * 3.02, eyeLine + 0.33], [d * 2.38, eyeLine + 0.35]]);
      }
    }
    if (!back) {
      for (const eye of [-1, 1]) {
        if (profile > 0.48 && eye === facing) continue;
        if (profile > 0.74) continue;
        const x = eyes + eye * (1.14 - 0.48 * profile);
        shape(INK, [[x - 0.51, eyeLine - 0.12], [x + 0.53, eyeLine - 0.21],
          [x + 0.45, eyeLine + 0.31], [x - 0.46, eyeLine + 0.39]]);
      }
      shape(skinShade, [[eyes + 0.12, 0.35 - tilt], [eyes + 0.43, 0.97 - tilt],
        [eyes - 0.25, 1.03 - tilt]]);
      shape(tint(skin, skinShade, 0.76), [[eyes - 0.53, 1.63 - tilt], [eyes + 0.64, 1.61 - tilt],
        [eyes + 0.46, 1.93 - tilt], [eyes - 0.42, 1.91 - tilt]]);
    }
  }

  const legDepth = (side: Side) => pointDepth(pose[`hip${side}`]) * 0.29 +
    pointDepth(pose[`knee${side}`]) * 0.52 + pointDepth(pose[`foot${side}`]) * 0.19;
  const leftLegFarther = legDepth('L') > legDepth('R');
  pelvis();
  leg(leftLegFarther ? 'L' : 'R');
  leg(leftLegFarther ? 'R' : 'L');

  const armLayer = (side: Side) => {
    const socket = pose[`sh${side}`];
    const elbow = pose[`elbow${side}`];
    const hand = pose[`hand${side}`];
    const relative = (p: Vec3) => pointDepth(p) - torsoDepthAt(projectPoint(p));
    // The projected wrist can cross the chest while the sleeve's socket stays
    // on the far side. Give the elbow the most weight at that crossover.
    return relative(socket) * 0.26 + relative(elbow) * 0.49 + relative(hand) * 0.25;
  };
  const leftArmLayer = armLayer('L');
  const rightArmLayer = armLayer('R');
  const arms: Side[] = leftArmLayer > rightArmLayer ? ['L', 'R'] : ['R', 'L'];
  const layer = (side: Side) => side === 'L' ? leftArmLayer : rightArmLayer;
  const gripDepth = pointDepth(pose.handR);
  const rimDepth = pointDepth(pose.racketHead);
  const shaftX = racketHead.x - handR.x;
  const shaftY = racketHead.y - handR.y;
  const shaftLengthSquared = shaftX * shaftX + shaftY * shaftY;
  const towardHead = Math.max(0, Math.min(1, ((head.x - handR.x) * shaftX +
    (head.y - handR.y) * shaftY) / Math.max(0.01, shaftLengthSquared)));
  const atHead = mix(handR, racketHead, towardHead);
  const crossesHead = Math.hypot(atHead.x - head.x, atHead.y - head.y) < 4.5 * u;
  const racketBehind = crossesHead
    ? gripDepth + (rimDepth - gripDepth) * towardHead > pointDepth(pose.head)
    : (rimDepth * 2 + gripDepth) / 3 > Math.min(chestDepth, torsoDepthAt(racketHead));
  if (racketBehind) racket();
  for (const side of arms) if (layer(side) > 0) arm(side);
  torso();
  face();
  // Blend across the central jaw line where enough neck is exposed. Keep the
  // side of the jaw marked and leave the collar's trim around the base.
  const exposedNeck = Math.max(0, Math.min(1, (neckLength / u - 1.75) / 1.25)) * u;
  if (exposedNeck > 0) {
    const nape = mix(neckRoot, jaw, 0.65);
    tube(g, skinShade, nape, jaw, exposedNeck, 1.08 * exposedNeck);
    tube(g, skin, offset(nape, -0.25 * exposedNeck, 0), offset(jaw, -0.14 * exposedNeck, 0),
      0.62 * exposedNeck, 0.71 * exposedNeck);
  }
  if (!racketBehind) racket();
  for (const side of arms) if (layer(side) <= 0) arm(side);
}
