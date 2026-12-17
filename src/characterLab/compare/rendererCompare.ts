import { Application, Container, Graphics } from 'pixi.js';
import targetUrl from '../../../references/target-character.png';
import { paintAthleteShadow } from '../../render/athleteLighting';
import type { CharacterAppearance } from '../../render/characterAppearance';
import { paintAthlete, type AthleteCamera } from '../../render/paintAthlete';
import { CharacterRendererV2, type CameraV2 } from '../../render/v2/characterRendererV2';
import { CAMERA, COLORS } from '../../render/view';
import type { Vec3 } from '../../sim/vec3';
import type { ClipFrame } from '../clips';
import { ORIGINAL_P1_PALETTE, paintOriginalAthlete } from './originalPainter';

/**
 * Character Lab renderer comparison: the same pose and camera through the original painter (7ce32a7),
 * the current painter, and the experimental V2 renderer, next to the target art reference.
 *
 * Every column is rasterized into a bitmap at the chosen pixel density and enlarged with nearest-neighbour
 * scaling, so "Game" density shows exactly the pixel budget an athlete gets in a match.
 */
export const DENSITIES = { game: 52, '2x game': 104, 'lab 4x': 208 } as const;
export type Density = keyof typeof DENSITIES;

/** Logical units of both 2D painters: 26 px per metre, rasterized at 2x in the game. */
const PAINTER_PPM = 26;
/** World window of each column, metres on screen. */
const WINDOW = { width: 1.7, height: 2.35, ground: 0.86 };
/** Blue athlete in the target image: hair top, sole bottom and head centre (source pixels). */
const TARGET = { top: 421, bottom: 679, headX: 288 };

const COLUMNS = [
  { id: 'original', title: 'Original', note: 'paintAthlete @ 7ce32a7' },
  { id: 'current', title: 'Current', note: 'paintAthlete (improved)' },
  { id: 'v2', title: 'Experimental V2', note: 'SDF volumes · cel · ink pass' },
  { id: 'target', title: 'Target', note: 'references/target-character.png' },
] as const;
type Column = (typeof COLUMNS)[number]['id'];

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const rel = (p: Vec3, o: Vec3): Vec3 => ({ x: p.x - o.x, y: p.y - o.y, z: p.z - o.z });

/** A rigid orthographic camera orbiting the player at the gameplay camera's elevation toward him. */
export function courtCamera(player: ClipFrame['player'], orbit: number) {
  const elevation = Math.atan2(CAMERA.z - 1.1, CAMERA.y - player.pos.y);
  const c = Math.cos(orbit), s = Math.sin(orbit);
  const ce = Math.cos(elevation), se = Math.sin(elevation);
  return {
    elevation,
    right: { x: c, y: -s, z: 0 },
    up: { x: -s * se, y: -c * se, z: ce },
    forward: { x: -s * ce, y: -c * ce, z: -se },
  };
}

export async function createRendererComparison(host: HTMLElement) {
  const grid = document.createElement('div');
  grid.className = 'lab-compare';
  grid.hidden = true;
  const canvases = {} as Record<Column, HTMLCanvasElement>;
  const sizes = {} as Record<Column, HTMLElement>;
  for (const column of COLUMNS) {
    const figure = document.createElement('figure');
    figure.dataset.column = column.id;
    const canvas = document.createElement('canvas');
    canvas.dataset.testid = `compare-${column.id}`;
    canvas.setAttribute('aria-label', `${column.title} renderer`);
    const caption = document.createElement('figcaption');
    caption.innerHTML = `<strong>${column.title}</strong><span>${column.note}</span><output></output>`;
    figure.append(canvas, caption);
    grid.append(figure);
    canvases[column.id] = canvas;
    sizes[column.id] = caption.querySelector('output')!;
  }
  host.append(grid);

  const pixi = new Application();
  await pixi.init({ width: 64, height: 64, backgroundAlpha: 0, antialias: false, resolution: 1, autoStart: false, preserveDrawingBuffer: true });
  const figure = new Container();
  const shadow = new Graphics();
  const body = new Graphics();
  figure.addChild(shadow, body);
  pixi.stage.addChild(figure);
  const v2 = new CharacterRendererV2();
  const target = new Image();
  target.src = targetUrl;
  const targetReady = target.decode().catch(() => undefined);
  let v2Ms = 0;

  function draw(frame: ClipFrame, orbit: number, density: Density, appearance: CharacterAppearance) {
    const D = DENSITIES[density];
    const width = Math.round(WINDOW.width * D);
    const height = Math.round(WINDOW.height * D);
    const center = { x: width / 2, y: Math.round(height * WINDOW.ground) };
    const { player, pose } = frame;
    const origin: Vec3 = { x: player.pos.x, y: player.pos.y, z: 0 };
    const basis = courtCamera(player, orbit);
    const camera: AthleteCamera & { scaleAt(): number } = {
      orbit,
      project: (point, out = { x: 0, y: 0 }) => {
        const p = rel(point, origin);
        out.x = PAINTER_PPM * dot(p, basis.right);
        out.y = -PAINTER_PPM * dot(p, basis.up);
        return out;
      },
      depth: (point) => dot(rel(point, origin), basis.forward),
      scaleAt: () => PAINTER_PPM,
    };

    const contexts = {} as Record<Column, CanvasRenderingContext2D>;
    for (const column of COLUMNS) {
      const canvas = canvases[column.id];
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = `#${COLORS.floor.toString(16).padStart(6, '0')}`;
      ctx.fillRect(0, 0, width, height);
      contexts[column.id] = ctx;
      sizes[column.id].textContent = `${width}×${height} px · ${D} px/m`;
    }

    pixi.renderer.resize(width, height);
    figure.position.set(center.x, center.y);
    figure.scale.set(D / PAINTER_PPM);
    const paint = (column: Column, painter: ((g: Graphics) => void) | null) => {
      paintAthleteShadow(shadow.clear(), pose, camera.project);
      body.clear();
      painter?.(body);
      pixi.render();
      contexts[column].drawImage(pixi.canvas, 0, 0);
    };
    paint('original', (g) => paintOriginalAthlete(g, pose, ORIGINAL_P1_PALETTE, player, PAINTER_PPM, camera));
    paint('current', (g) => paintAthlete(g, pose, appearance, player, PAINTER_PPM, camera));
    paint('v2', null);
    const cameraV2: CameraV2 = { ...basis, origin, centerPx: center, density: D };
    const started = performance.now();
    contexts.v2.drawImage(v2.render(pose, appearance, cameraV2, width, height), 0, 0);
    v2Ms = performance.now() - started;

    // The reference is scaled so its head-to-floor height equals this pose's, head over head.
    const project = (p: Vec3) => ({ x: center.x + D * dot(rel(p, origin), basis.right), y: center.y - D * dot(rel(p, origin), basis.up) });
    const top = project({ ...pose.head, z: pose.head.z + 0.14 });
    const floor = Math.max(project(pose.footL).y, project(pose.footR).y);
    const scale = (floor - top.y) / (TARGET.bottom - TARGET.top);
    void targetReady.then(() => {
      const ctx = contexts.target;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(target, top.x - TARGET.headX * scale, floor - TARGET.bottom * scale, target.width * scale, target.height * scale);
    });
  }

  /** Median V2 frame time including GPU work, per density, for the same pose and camera. */
  function benchmark(frame: ClipFrame, orbit: number, appearance: CharacterAppearance, runs = 15) {
    const result: Record<string, { pixels: string; ms: number }> = {};
    for (const [name, D] of Object.entries(DENSITIES)) {
      const width = Math.round(WINDOW.width * D);
      const height = Math.round(WINDOW.height * D);
      const camera: CameraV2 = {
        ...courtCamera(frame.player, orbit), origin: { x: frame.player.pos.x, y: frame.player.pos.y, z: 0 },
        centerPx: { x: width / 2, y: Math.round(height * WINDOW.ground) }, density: D,
      };
      const times: number[] = [];
      for (let i = 0; i < runs; i++) {
        const started = performance.now();
        v2.render(frame.pose, appearance, camera, width, height);
        v2.finish();
        times.push(performance.now() - started);
      }
      times.sort((a, b) => a - b);
      result[name] = { pixels: `${width}×${height}`, ms: Math.round(times[runs >> 1] * 100) / 100 };
    }
    return result;
  }

  return {
    element: grid,
    draw,
    benchmark,
    canvases,
    /** Milliseconds the last V2 render took on the CPU side (GPU work is asynchronous). */
    lastV2Ms: () => v2Ms,
  };
}
