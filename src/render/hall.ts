import { Container, Graphics } from 'pixi.js';
import { COURT } from '../sim/constants';
import type { MatchState } from '../sim/rules';
import { pxPerMeter, toScreen } from './view';

const HALL = {
  backY: -11.2,
  sideX: 13,
  nearY: 14.5,
  height: 15,
} as const;

const CHAIR = { seat: 0x8c96a3, frame: 0x5b6470 };
const EDGE = 0x202936;
const WALL = 0x263345;
const STRIPE = 0xb08552;
const SKIN_TONES = [0xb89176, 0x957666, 0x705344, 0xcaa88b];
const SCORE_DIGITS: Record<string, readonly string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '–': ['000', '000', '111', '000', '000'],
};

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

function horizontalQuad(g: Graphics, x0: number, y0: number, x1: number, y1: number, z: number, color: number, alpha = 1): void {
  poly(g, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], color, alpha);
}

function floorQuad(g: Graphics, x0: number, y0: number, x1: number, y1: number, color: number, alpha = 1): void {
  horizontalQuad(g, x0, y0, x1, y1, 0, color, alpha);
}

/** Суддівська вишка біля сітки (зліва від корту). */
function umpireChair(g: Graphics): void {
  const x = -COURT.doublesHalfWidth - 0.9;
  const legs: [number, number][] = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]];
  for (const [dx, dy] of legs) {
    const a = toScreen(x + dx, dy, 0);
    const b = toScreen(x + dx * 0.6, dy * 0.6, 1.45);
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: CHAIR.frame, width: 1 });
  }
  // Сидіння, спинка, суддя-силует.
  poly(g, [[x - 0.2, -0.2, 1.45], [x + 0.2, -0.2, 1.45], [x + 0.2, 0.2, 1.45], [x - 0.2, 0.2, 1.45]], CHAIR.seat);
  wallX(g, x - 0.2, -0.2, 0.2, 1.45, 2.05, CHAIR.frame);
  wallX(g, x - 0.05, -0.12, 0.12, 1.5, 2.15, 0x2d3346);
  const head = toScreen(x - 0.05, 0, 2.3);
  const r = Math.max(1, pxPerMeter(0, 2.3) * 0.1);
  g.circle(head.x, head.y, r).fill(0xd9a57c);
}

function drawFloorAndSideWalls(g: Graphics): void {
  const { backY, sideX, nearY, height } = HALL;

  floorQuad(g, -sideX, backY, sideX, nearY, 0x24313d);
  for (let x = -sideX + 0.8; x < sideX; x += 2.4) {
    floorQuad(g, x, backY, x + 0.028, nearY, EDGE, 0.55);
  }
  for (const [w, a] of [[8.0, 0.045], [6.0, 0.035], [4.5, 0.035]]) {
    floorQuad(g, -w, -10.5, w, 10.5, 0xb5dcf2, a);
  }

  for (const s of [-1, 1]) {
    const x = s * sideX;
    wallX(g, x, backY, nearY, 0, height, EDGE);
    wallX(g, x, backY, nearY, 0.16, 3.2, WALL);
    for (let y = backY + 0.2; y < nearY; y += 3.6) {
      wallX(g, x - s * 0.01, y, y + 0.12, 0.15, height, EDGE);
    }
    wallX(g, x, backY, nearY, 3.2, 3.36, EDGE);
  }
}

function drawBackWall(g: Graphics): void {
  const { backY, sideX, height } = HALL;
  const wall = (x0: number, x1: number, z0: number, z1: number, color: number, alpha = 1) =>
    wallY(g, backY + 0.02, x0, x1, z0, z1, color, alpha);

  wallY(g, backY, -sideX, sideX, 0, height, WALL);
  wall(-sideX, sideX, 7.65, 7.86, EDGE);
  wall(-sideX, sideX, 8.6, 8.84, EDGE);
  wall(-sideX, sideX, 0, 0.23, EDGE);

  wall(-sideX, sideX, 0.24, 2.62, 0x263e50);
  for (let x = -12.8; x < 12.5; x += 2.6) {
    wall(x, x + 0.045, 0.25, 2.62, EDGE, 0.55);
  }
  wall(-sideX, sideX, 2.62, 2.73, EDGE);
  for (const x of [-9.7, -3.24, 3.24, 9.7]) {
    wall(x - 1.16, x + 1.16, 6.05, 6.14, 0x566879);
    wall(x - 1.02, x + 1.02, 6.07, 6.12, 0x9caab2);
  }
  for (const x of [-12.2, 12.2]) {
    wall(x - 0.61, x + 0.61, 0.22, 2.12, 0x1d2732);
    wall(x - 0.51, x + 0.51, 0.22, 2.00, 0x283241);
    wall(x - 0.43, x + 0.43, 0.9, 0.945, 0x4c5c6e);
    wall(x - 0.13, x + 0.13, 2.19, 2.25, 0x628a77);
  }
  // Upper wall cladding, air returns, structural columns, and the lighting rail.
  wall(-sideX, sideX, 5.46, 5.64, 0x1b2532);
  wall(-sideX, sideX, 5.62, 5.67, 0x586776, 0.66);
  wall(-sideX, sideX, 2.72, 2.86, 0x354956);
  for (let bay = 0; bay < 8; bay++) {
    const x = -13 + bay * 3.25;
    wall(x + 0.12, x + 3.17, 5.67, 7.64, bay % 2 ? 0x2a3749 : 0x293648);
    wall(x, x + 0.12, 2.85, 7.65, 0x1d2836);
    wall(x + 0.12, x + 0.165, 2.85, 7.65, 0x3e4c5a);
  }
  for (const x of [-11, -4.5, 2, 8.5]) {
    wall(x, x + 2.45, 6.43, 7.14, 0x202c3a);
    for (let i = 0; i < 4; i++) {
      const z = 6.55 + i * 0.143;
      wall(x + 0.10, x + 2.35, z, z + 0.032, 0x485667);
    }
  }
  for (const x of [-9.7, -3.24, 3.24, 9.7]) {
    wall(x - 1.22, x + 1.22, 5.39, 5.57, 0x182532);
    wall(x - 1.11, x + 1.11, 5.41, 5.465, 0xb9cbd1);
    for (let layer = 0; layer < 9; layer++) {
      const spread = layer * 0.078;
      const z = 5.4 - layer * 0.18;
      wall(x - 1.11 - spread, x + 1.11 + spread, z - 0.18, z, 0x9ec9da, 0.145 - 0.014 * layer);
    }
  }
  // Padded panels at floor level and the court number to the left.
  for (let i = 0; i < 24; i++) {
    const x = -11.15 + i * 0.97;
    wall(x + 0.02, x + 0.94, 0.25, 1.32, i % 2 === 0 ? 0x2b4051 : 0x2b3e50);
    wall(x + 0.045, x + 0.91, 1.27, 1.32, 0x4b606d, 0.7);
  }
  wall(-8.95, -6.5, 3.24, 4.65, 0x1c2a37);
  wall(-8.86, -6.59, 3.31, 4.56, 0x314858);
  wall(-8.71, -8.63, 3.44, 4.43, 0x5d8291);
  const courtNumber = ['111010', '101110', '101010', '101010', '111111'];
  for (const [row, line] of courtNumber.entries()) {
    for (const [column, bit] of [...line].entries()) {
      if (bit === '0') continue;
      const x = -8.36 + column * 0.195;
      const z = 4.36 - row * 0.185;
      wall(x, x + 0.149, z - 0.142, z, 0x9cb3bd);
    }
  }
  // Small wall display off the centerline.
  wall(5.2, 8.6, 3.05, 4.65, 0x1c2531);
  wall(5.28, 8.52, 3.14, 4.56, 0x151f2a);
  wall(5.46, 8.34, 4.2, 4.25, 0x496a81);
  wall(6.83, 6.96, 3.68, 3.75, 0x536e7f);
  wall(5.46, 6.4, 4.29, 4.38, 0x497a93);
  wall(7.43, 8.34, 4.29, 4.38, 0x995f5e);
  wall(5.47, 8.33, 3.22, 3.25, 0x344c62);
  wall(-sideX, sideX, 1.85, 1.93, 0x456479);
  wall(-sideX, sideX, 2.70, 2.74, 0x66879b, 0.65);
}

/** Raster-style digits and game-win indicators on the wall display. */
export function drawWallScore(g: Graphics, match: MatchState | undefined): void {
  g.clear();
  const y = HALL.backY + 0.02;
  const cellW = 0.154;
  const cellH = 0.134;
  const digitWidth = 3 * cellW;
  const digitAdvance = digitWidth + 0.11;
  for (const player of [0, 1] as const) {
    const center = player === 0 ? 6.01 : 7.89;
    const value = match ? String(match.points[player]) : '–';
    const left = center - ((value.length - 1) * digitAdvance + digitWidth) / 2;
    for (const [index, digit] of [...value].entries()) {
      for (const [row, cells] of SCORE_DIGITS[digit].entries()) {
        const top = 4.12 - row * cellH;
        // Paint runs as single quads so adjacent lit pixels share their edge.
        for (const run of cells.matchAll(/1+/g)) {
          const x = left + index * digitAdvance + run.index! * cellW;
          wallY(g, y, x, x + run[0].length * cellW, top - cellH, top, 0xb3c6ce);
        }
      }
    }

    if (!match) continue;
    const winColor = player === 0 ? 0x6da6c0 : 0xc38779;
    for (const game of [0, 1]) {
      const x = center - 0.19 + game * 0.23;
      wallY(g, y, x, x + 0.15, 3.29, 3.37, game < match.games[player] ? winColor : 0x384f62);
    }
  }
}

function drawBenches(g: Graphics): void {
  // Service lane and benches with kit bags.
  floorQuad(g, -10.85, -9.05, 10.85, -8.98, 0x596c78, 0.65);
  floorQuad(g, -10.85, -8.98, -10.78, 4.5, 0x596c78, 0.65);
  floorQuad(g, 10.78, -8.98, 10.85, 4.5, 0x596c78, 0.65);
  for (const half of [-1, 1]) {
    const x = half * 8.0;
    const y = -9.67;
    floorQuad(g, x - 1.99, y - 0.12, x + 1.99, y + 0.81, 0x18232d, 0.7);
    for (const offset of [-1.50, 1.50]) {
      wallY(g, y + 0.54, x + offset - 0.05, x + offset + 0.05, 0, 0.45, 0x151f29);
      wallX(g, x + offset, y + 0.02, y + 0.64, 0.1, 0.17, 0x1b2832);
    }
    poly(g, [[x - 1.75, y, 0.49], [x + 1.75, y, 0.49], [x + 1.75, y + 0.66, 0.49], [x - 1.75, y + 0.66, 0.49]], 0x5e7180);
    wallY(g, y + 0.66, x - 1.75, x + 1.75, 0.40, 0.49, 0x324552);
    const caseX = x + half * 0.96;
    const bag = half < 0 ? 0x394b59 : 0x464648;
    poly(g, [[caseX - 0.37, y + 0.55, 0.50], [caseX + 0.37, y + 0.55, 0.50], [caseX + 0.31, y + 0.51, 0.76], [caseX - 0.29, y + 0.51, 0.78]], bag);
    wallY(g, y + 0.56, caseX - 0.24, caseX + 0.25, 0.65, 0.70, 0x78818a, 0.55);
  }
}

function drawCourtsideRails(g: Graphics): void {
  for (const half of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const x = 5.55 * half;
      const y = -2.95 + i * 2.95;
      wallX(g, x, y, y + 2.85, 0, 0.75, 0x1f2c37);
      wallX(g, x - half * 0.008, y, y + 2.85, 0.68, 0.75, 0x516575);
      wallX(g, x - half * 0.01, y + 0.38, y + 2.47, 0.28, 0.34, 0x405361);
    }
  }
}

function drawBanners(g: Graphics): void {
  const bannerY = HALL.backY + 0.15;
  const face = (x0: number, x1: number, z0: number, z1: number, color: number) =>
    wallY(g, bannerY, x0, x1, z0, z1, color);

  const drawLetters = (label: string[], x: number, y: number, z: number, unit: number, tone: number) => {
    for (const [row, bits] of label.entries()) {
      for (const [col, bit] of [...bits].entries()) {
        if (bit === '#') wallY(g, y, x + col * unit, x + (col + 1) * unit, z - (row + 1) * unit, z - row * unit, tone);
      }
    }
  };

  // Central event banner and two wall-mounted club pennants.
  face(-4.83, 4.83, 3.17, 5.12, 0x1b2c3c);
  face(-4.8, 4.8, 3.22, 5.09, 0x314759);
  face(-4.8, 4.8, 5.02, 5.07, 0x799097);
  face(-4.8, 4.8, 3.25, 3.33, STRIPE);
  const words = [
    '.##..###..###..#..#..###..',
    '#..#.#..#.#....##.#.#..#..',
    '####.###..###..#.##.####..',
    '#..#.#.#..#....#..#.#..#..',
    '#..#.#..#.###..#..#.#..#..',
  ];
  drawLetters(words, -2.72, bannerY + 0.015, 4.88, 0.241, 0xb4c3c8);
  for (const x of [-10.7, 9.65]) {
    const color = x < 0 ? 0x426879 : 0x795b54;
    poly(g, [[x, bannerY, 5.45], [x + 1.65, bannerY, 5.45], [x + 1.65, bannerY, 2.98], [x + 0.82, bannerY, 2.63], [x, bannerY, 2.98]], color);
    face(x - 0.08, x + 1.73, 5.43, 5.50, 0x637b86);
    for (const off of [0.23, 1.35]) face(x + off, x + off + 0.047, 3.02, 5.39, 0x91a3a9);
    const mark = toScreen(x + 0.825, bannerY + 0.02, 4.37);
    const r = 5.4;
    g.poly([mark.x, mark.y - r, mark.x + r * 0.8, mark.y, mark.x, mark.y + r, mark.x - r * 0.8, mark.y]).fill(0xb4c3c8);
  }
}

function drawGalleryWall(g: Graphics): void {
  // Side wall has an elevated gallery, a rail and warm wall washers.
  const side = HALL.sideX - 0.015;
  wallX(g, side, -10.6, 8.8, 2.87, 4.93, 0x202e3c);
  for (let y = -10.47; y < 8.2; y += 2.43) {
    wallX(g, side - 0.025, y, y + 2.28, 3.04, 4.75, 0x324454);
    wallX(g, side - 0.03, y + 0.14, y + 2.11, 4.55, 4.67, 0x66767d);
    wallX(g, side - 0.04, y + 0.3, y + 1.95, 4.55, 4.60, 0xc5ac84);
    wallX(g, side - 0.01, y + 0.2, y + 2.03, 3.48, 4.54, 0x9e7856, 0.13);
  }
}

function drawWarmupArea(g: Graphics): void {
  // Secondary warm-up surface and a striped buffer on the officials' side.
  floorQuad(g, -12.65, -7.44, -7.75, 8.80, 0x2d4d52);
  floorQuad(g, -12.65, -7.44, -7.75, -7.15, 0x405e60);
  floorQuad(g, -7.96, -7.44, -7.75, 8.80, 0x466167);
  for (let y = -7.1; y < 8.75; y += 0.72) floorQuad(g, -12.62, y, -7.97, y + 0.34, 0x2a464c);
  for (const y of [-6.7, -3.2, 0, 3.2, 7.7]) floorQuad(g, -12.47, y, -8.13, y + 0.034, 0x658383);
  for (const x of [-12.47, -10.30, -8.16]) floorQuad(g, x, -6.68, x + 0.036, 7.72, 0x658383);
  floorQuad(g, -7.48, -7.44, -7.32, 8.80, 0x8e7657);
  for (let y = -7.15; y < 8.6; y += 0.40) {
    poly(g, [[-7.48, y, 0], [-7.32, y + 0.11, 0], [-7.32, y + 0.25, 0], [-7.48, y + 0.14, 0]], 0x293844);
  }
}

function drawPerson(g: Graphics, x: number, y: number, z: number, clothing: number, paletteIndex: number, seated: boolean): void {
  const h = seated ? 0.84 : 1.55;
  const px = pxPerMeter(y, z + h * 0.65);
  const bottom = toScreen(x, y, z + (seated ? 0.12 : 0.61));
  const top = toScreen(x, y, z + h - 0.25);
  const head = toScreen(x, y, z + h - 0.10);
  const feet = toScreen(x, y + 0.06, z + (seated ? -0.08 : 0));
  const w = Math.max(1.7, px * (seated ? 0.15 : 0.17));
  g.moveTo(bottom.x - w * 0.46, bottom.y).lineTo(feet.x - w * 0.61, feet.y)
    .moveTo(bottom.x + w * 0.32, bottom.y).lineTo(feet.x + w * 0.50, feet.y)
    .stroke({ color: 0x27323c, width: Math.max(1, w * 0.47) });
  g.poly([top.x - w, top.y + w * 0.25, top.x + w * 0.91, top.y + w * 0.22, bottom.x + w * 0.56, bottom.y, bottom.x - w * 0.57, bottom.y]).fill(clothing);
  if (!seated) {
    g.moveTo(top.x - w * 0.8, top.y + w * 0.4).lineTo(bottom.x - w * 1.05, bottom.y + w * 0.22)
      .stroke({ color: clothing, width: Math.max(1, w * 0.54) });
  }
  g.circle(head.x, head.y, px * 0.102).fill(SKIN_TONES[paletteIndex % SKIN_TONES.length]);
  g.ellipse(head.x + px * 0.010, head.y - px * 0.078, px * 0.097, px * 0.052).fill(paletteIndex % 3 ? 0x2e3337 : 0x5b483c);
}

function drawStands(g: Graphics): void {
  const sections = [[-8.51, -2.45], [-1.17, 5.56]] as const;
  const shirts = [0x536e85, 0x95695e, 0x687a80, 0x716c85, 0x9b865f, 0x6e8793];
  const rail = (p: P3, q: P3, color: number, width = 1) => {
    const a = toScreen(...p);
    const b = toScreen(...q);
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color, width });
  };

  // Right-side retractable seating, split by an aisle.
  for (const [block, [y0, y1]] of sections.entries()) {
    for (let row = 3; row >= 0; row--) {
      const x = 8.13 + row * 0.99;
      const z = 0.31 + row * 0.55;
      const top = row % 2 ? 0x465b6b : 0x4f616e;
      horizontalQuad(g, x, y0, x + 0.98, y1, z, top);
      wallX(g, x, y0, y1, Math.max(0, z - 0.56), z, 0x263745);
      wallX(g, x - 0.012, y0, y1, z - 0.047, z, STRIPE);
      wallY(g, y1, x, x + 0.99, 0, z, 0x314351);
      for (let seat = 0; y0 + 0.40 + seat * 0.60 < y1 - 0.20; seat++) {
        const y = y0 + 0.40 + seat * 0.60;
        const variant = seat * 17 + row * 11 + block * 3;
        const clothing = shirts[(seat + 3 * row + block) % shirts.length];
        const plastic = (row + block) % 3 === 0 ? 0x795f58 : 0x586f83;
        horizontalQuad(g, x + 0.29, y - 0.20, x + 0.78, y + 0.20, z + 0.16, plastic);
        wallX(g, x + 0.73, y - 0.21, y + 0.21, z + 0.15, z + 0.46, plastic);
        if (variant % 9 < 5) {
          drawPerson(g, x + 0.42, y + 0.035, z + 0.17, clothing, variant + row, true);
        }
      }
    }
    const railX = 7.99;
    for (let y = y0; y <= y1; y += 1.51) rail([railX, y, 0.03], [railX, y, 0.92], 0x9ba7ae);
    rail([railX, y0, 0.92], [railX, y1, 0.92], 0xa2adb2, 1.4);
    rail([railX, y0, 0.52], [railX, y1, 0.52], 0x607583, 1);
  }
  for (let step = 0; step < 8; step++) {
    const x = 8.06 + step * 0.50;
    const z = step * 0.268;
    horizontalQuad(g, x, -2.38, x + 0.50, -1.24, z, 0x4b606d);
    wallX(g, x, -2.38, -1.24, Math.max(0, z - 0.26), z, 0x2a3d48);
    wallX(g, x - 0.008, -2.38, -1.24, Math.max(0, z - 0.042), z, STRIPE);
  }
}

function drawOfficialsArea(g: Graphics): void {
  // Officials' tables and crew opposite the stands.
  for (const [y, color] of [[-6.28, 0x627c88], [-1.1, 0x66848e], [3.76, 0x5b7a82]]) {
    const x = -6.5;
    floorQuad(g, x - 0.85, y - 0.18, x + 0.92, y + 1.86, 0x14232e, 0.46);
    horizontalQuad(g, x - 0.6, y, x + 0.5, y + 1.65, 0.71, color);
    wallX(g, x + 0.5, y, y + 1.65, 0.17, 0.71, 0x304653);
    wallY(g, y + 1.65, x - 0.6, x + 0.5, 0.15, 0.71, 0x293f4c);
    horizontalQuad(g, x - 0.12, y + 0.35, x + 0.32, y + 0.70, 0.729, 0xb3b4a1);
    wallY(g, y + 1.33, x - 0.30, x - 0.10, 0.71, 0.98, 0x78909c);
    drawPerson(g, x - 0.89, y + 0.56, 0, y < -4 ? 0x7d8870 : 0x426478, 2 + Math.floor(y + 7), false);
  }
  drawPerson(g, -8.97, -5.05, 0, 0x87695e, 1, false);
  drawPerson(g, -10.40, 2.77, 0, 0x5d7684, 2, false);
}

function drawFarEnd(g: Graphics): void {
  // Tournament mats and a short row of courtside dividers at the far end.
  floorQuad(g, -4.5, -10.35, 4.5, -8.05, 0x304a56);
  floorQuad(g, -4.50, -8.09, 4.50, -8.02, 0x6d8690);
  for (let index = 0; index < 6; index++) {
    const x = -4.75 + index * 1.58;
    const y = -8.88;
    wallY(g, y, x, x + 1.49, 0.08, 0.73, index % 2 ? 0x35596e : 0x3c6171);
    wallY(g, y + 0.008, x, x + 1.49, 0.67, 0.73, 0x7995a0);
    if (index === 0 || index === 5) wallY(g, y + 0.016, x + 0.20, x + 1.26, 0.29, 0.41, 0xa8a491);
  }
  drawPerson(g, -5.81, -9.59, 0, 0x697f89, 0, false);
  drawPerson(g, 5.83, -9.41, 0, 0x7d8870, 2, false);
}

/**
 * Static tournament surroundings in world coordinates. Rebuild when the viewport
 * changes so the hall follows the court through camera zoom and portrait mode.
 */
export function createHall(): Container {
  const hall = new Container({ label: 'Tournament hall' });
  const scene = hall.addChild(new Graphics());
  drawFloorAndSideWalls(scene);
  drawBackWall(scene);
  drawBenches(scene);
  drawCourtsideRails(scene);
  drawBanners(scene);
  drawGalleryWall(scene);
  drawWarmupArea(scene);
  drawStands(scene);
  drawOfficialsArea(scene);
  drawFarEnd(scene);
  umpireChair(hall.addChild(new Graphics()));
  return hall;
}
