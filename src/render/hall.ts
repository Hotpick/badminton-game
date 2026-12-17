import { Assets, Container, Graphics, PerspectiveMesh, Rectangle, Texture } from 'pixi.js';
import { COURT } from '../sim/constants';
import { pxPerMeter, toScreen } from './view';

/**
 * Спортзал навколо корту (статичний, малюється один раз): підлога залу, задня й бокові стіни,
 * рекламні щити, освітлення й суддівська вишка.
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
  boardH: 1.35,
  /** Бокові щити закінчуються біля задньої лінії P1 — ближчі були б завеликі в кадрі. */
  boardSideEndY: 7.8,
} as const;

const C = {
  floor: 0x1e2a36,
  floorLine: 0x263544,
  wall: 0x232838,
  wallPanel: 0x282e40,
  wallSeam: 0x1b1f2c,
  lampGlow: 0xfff2d2,
  beam: 0x161a24,
  chair: 0x8c96a3,
  chairDark: 0x5b6470,
};

// Порядок комірок атласу збігається з порядком щитів: задні, ліві, праві.
const BOARD_BRANDS = [
  'Carlton', 'FZ Forza', 'Yonex', 'Victor', 'Li-Ning', 'Babolat', 'Apacs',
  'Karakal', 'Gosen', 'Ashaway', 'Hundred',
  'adidas', 'RSL', 'JNICE', 'HEAD',
];

export async function loadBoardLogos(): Promise<Texture[]> {
  const atlas = await Assets.load<Texture>({
    src: new URL('./board-logos/atlas.png', import.meta.url).href,
    data: { scaleMode: 'linear', autoGenerateMipmaps: true },
  }, { strategy: 'skip' });
  if (!atlas) return [];

  return BOARD_BRANDS.map((_, i) => new Texture({
    source: atlas.source,
    frame: new Rectangle((i % 4) * 256, Math.floor(i / 4) * 128, 256, 128),
  }));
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

/** Проєктує логотип на площину щита. */
function board(
  hall: Container,
  g: Graphics,
  corners: (u: number, v: number) => P3,
  idx: number,
  texture: Texture | undefined,
): void {
  if (!texture) {
    poly(g, [corners(0, 0), corners(1, 0), corners(1, 1), corners(0, 1)], 0x111721);
    return;
  }
  const tl = toScreen(...corners(0, 1));
  const tr = toScreen(...corners(1, 1));
  const br = toScreen(...corners(1, 0));
  const bl = toScreen(...corners(0, 0));
  const face = new PerspectiveMesh({
    label: BOARD_BRANDS[idx],
    texture,
    verticesX: 8,
    verticesY: 6,
    x0: tl.x, y0: tl.y,
    x1: tr.x, y1: tr.y,
    x2: br.x, y2: br.y,
    x3: bl.x, y3: bl.y,
  });
  const geometry = face.geometry;
  face.once('destroyed', () => geometry.destroy(true));
  hall.addChild(face);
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
  g.circle(head.x, head.y, r).fill(0xd9a57c);
}

export function createHall(boardLogos: readonly Texture[]): Container {
  const hall = new Container();
  const g = hall.addChild(new Graphics());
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

  // Задня стіна з панелями, плінтусом і балками.
  wallY(g, backY, -sideX, sideX, 0, height, C.wall);
  for (let x = -sideX; x < sideX; x += 2.6) wallY(g, backY + 0.01, x + 0.1, x + 2.5, 0.5, height - 0.4, C.wallPanel);
  wallY(g, backY + 0.02, -sideX, sideX, 0, 0.45, C.wallSeam);
  for (let z = 9.2; z < height; z += 2.8) wallY(g, backY + 0.02, -sideX, sideX, z, z + 0.18, C.beam);

  // Світло ламп: м'яка пляма на підлозі навколо корту (самі лампи вище кадру).
  for (const [w, a] of [[7.5, 0.035], [5.5, 0.04], [4, 0.045]] as const) floorQuad(g, -w, -w * 1.45, w, w * 1.45, C.lampGlow, a);

  // Рекламні щити: задні (уздовж), бокові (вздовж корту).
  const bw = 3.3;
  let k = 0;
  for (let x = -sideX + 0.35; x + bw <= sideX - 0.35; x += bw + 0.05, k++) {
    const x0 = x;
    const y = HALL.boardBackY;
    board(hall, g, (u, v) => [x0 + u * bw, y, v * HALL.boardH], k, boardLogos[k]);
  }
  for (const s of [-1, 1]) {
    for (let y = HALL.boardBackY + 0.55; y + bw <= HALL.boardSideEndY; y += bw + 0.1, k++) {
      const y0 = y;
      const x = s * HALL.boardSideX;
      // На лівій стороні ближчий край щита зліва на екрані.
      board(hall, g, (u, v) => [x, y0 + (s < 0 ? 1 - u : u) * bw, v * HALL.boardH], k, boardLogos[k]);
    }
  }

  umpireChair(hall.addChild(new Graphics()));
  return hall;
}
