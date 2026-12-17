import { Sprite, Texture } from 'pixi.js';
import type { Vec3 } from '../../sim/vec3';
import type { Pose } from '../athletePose';
import { athleteRendering } from '../athleteRendering';
import type { CharacterAppearance } from '../characterAppearance';
import { pxPerMeter, toScreen } from '../view';
import { CharacterRendererV2 } from './characterRendererV2';

let shared: CharacterRendererV2 | null | undefined;

/** One WebGL2 context for every athlete: views are created per mode, contexts are a scarce resource. */
function renderer(): CharacterRendererV2 | null {
  if (shared === undefined) {
    try {
      shared = new CharacterRendererV2();
    } catch (error) {
      console.warn('Character Renderer V2 is unavailable; using the classic painter.', error);
      shared = null;
      athleteRendering.v2Available = false;
    }
  }
  return shared;
}

const POINTS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR', 'shL', 'shR', 'elbowL', 'elbowR',
  'handL', 'handR', 'head', 'racketHead'] as const;
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Vec3) => scale(a, 1 / Math.hypot(a.x, a.y, a.z));

/**
 * Gameplay host for Character Renderer V2: renders the athlete's screen box at the canvas's device
 * resolution into a texture shown by `sprite`, 1 texel = 1 device pixel.
 *
 * The court camera is a perspective camera. Across one athlete it is close to affine, so V2 uses the
 * camera's local Jacobian at the pelvis: screen axes, their inverse (world step per pixel) and the
 * view direction (the Jacobian's null space).
 */
export class AthleteSpriteV2 {
  readonly sprite = new Sprite();
  private readonly canvas = document.createElement('canvas');
  private texture?: Texture;

  /** Returns false when V2 cannot draw (no WebGL2); the caller then paints the classic athlete. */
  draw(pose: Pose, appearance: CharacterAppearance): boolean {
    const v2 = renderer();
    if (!v2) return false;
    const res = athleteRendering.resolution;
    const c: Vec3 = { x: (pose.hipL.x + pose.hipR.x) / 2, y: (pose.hipL.y + pose.hipR.y) / 2, z: (pose.hipL.z + pose.hipR.z) / 2 };
    const ppm = pxPerMeter(c.y, c.z);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const name of POINTS) {
      const p = pose[name];
      const s = toScreen(p.x, p.y, p.z);
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
    }
    // Volumes extend past the joints: hair above the head, the rim around the racket centre, shoes.
    const pad = 0.24 * ppm;
    const left = Math.floor((minX - pad) * res);
    const top = Math.floor((minY - pad * 1.2) * res);
    const width = Math.ceil((maxX - minX + 2 * pad) * res / 16) * 16;
    const height = Math.ceil((maxY - minY + 2.2 * pad) * res / 16) * 16;

    const h = 0.05;
    const derivative = (dx: number, dy: number, dz: number) => {
      const p = toScreen(c.x + dx, c.y + dy, c.z + dz);
      const m = toScreen(c.x - dx, c.y - dy, c.z - dz);
      return { x: (p.x - m.x) / (2 * h) * res, y: (p.y - m.y) / (2 * h) * res };
    };
    const dX = derivative(h, 0, 0), dY = derivative(0, h, 0), dZ = derivative(0, 0, h);
    // Gradients of screen x and screen up (device px per metre).
    const a: Vec3 = { x: dX.x, y: dY.x, z: dZ.x };
    const b: Vec3 = { x: -dX.y, y: -dY.y, z: -dZ.y };
    const aa = dot(a, a), ab = dot(a, b), bb = dot(b, b);
    const det = aa * bb - ab * ab;
    const center = toScreen(c.x, c.y, c.z);

    const out = v2.render(pose, appearance, {
      right: unit(a), up: unit(b), forward: unit(cross(a, b)), origin: c,
      pixelAxes: { a: scale(sub(scale(a, bb), scale(b, ab)), 1 / det), b: scale(sub(scale(b, aa), scale(a, ab)), 1 / det) },
      centerPx: { x: center.x * res - left, y: center.y * res - top },
      density: Math.sqrt(aa),
    }, width, height);

    if (!this.texture || this.canvas.width !== width || this.canvas.height !== height) {
      this.texture?.destroy(true);
      this.canvas.width = width;
      this.canvas.height = height;
      this.texture = Texture.from(this.canvas, true);
      this.texture.source.scaleMode = 'nearest';
      this.sprite.texture = this.texture;
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(out, 0, 0);
    this.texture.source.update();
    this.sprite.position.set(left / res, top / res);
    this.sprite.scale.set(1 / res);
    return true;
  }

  destroy(): void {
    this.texture?.destroy(true);
  }
}
