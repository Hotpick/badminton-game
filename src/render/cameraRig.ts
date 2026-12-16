import type { Container } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';
import { VIEW_H, VIEW_W, toScreen } from './view';

/**
 * «Оператор»: коли волан летить високо й виходить за верх кадру, камера плавно відʼїжджає
 * (зменшує фокусну відстань). Для перспективної камери це точно дорівнює масштабуванню
 * екранної картинки навколо однієї точки — тож ми масштабуємо весь світ, закріпивши низ кадру
 * (ближній гравець лишається на місці, зверху відкривається простір).
 */
export const RIG = {
  /** Точка, що не рухається при зумі (низ кадру, по центру). */
  get anchorX(): number {
    return VIEW_W / 2;
  },
  get anchorY(): number {
    return VIEW_H - 4;
  },
  /** Скільки пікселів лишати над воланом. */
  topMargin: 10,
  /** Найдальший відʼїзд (частка від звичайного масштабу). */
  minZoom: 0.5,
  /** Наперед, с: куди буде волан — щоб камера не запізнювалася на підйомі. */
  lookAhead: 0.3,
  /** Швидкість реакції: відʼїзд швидкий, повернення повільніше (1/с). */
  outRate: 6,
  inRate: 2.2,
};

/** Який зум потрібен, щоб усі точки вмістилися з запасом зверху. */
export function requiredZoom(points: Vec3[]): number {
  let zoom = 1;
  for (const p of points) {
    const s = toScreen(p.x, p.y, p.z);
    const top = RIG.topMargin;
    if (s.y < top) {
      // anchorY + k·(s.y − anchorY) ≥ top  →  k ≤ (anchorY − top) / (anchorY − s.y)
      zoom = Math.min(zoom, (RIG.anchorY - top) / (RIG.anchorY - s.y));
    }
  }
  return Math.max(RIG.minZoom, zoom);
}

/** Позиція волана трохи наперед (балістика без опору — для камери вистачає). */
export function lookAhead(pos: Vec3, vel: Vec3): Vec3 {
  const t = RIG.lookAhead;
  return { x: pos.x + vel.x * t, y: pos.y + vel.y * t, z: Math.max(0, pos.z + vel.z * t - 4.9 * t * t) };
}

export class CameraRig {
  zoom = 1;

  constructor(private readonly target: Container) {}

  update(points: Vec3[], dt: number): void {
    const want = requiredZoom(points);
    const rate = want < this.zoom ? RIG.outRate : RIG.inRate;
    this.zoom += (want - this.zoom) * (1 - Math.exp(-rate * dt));
    if (Math.abs(this.zoom - 1) < 1e-3 && want === 1) this.zoom = 1;
    const k = this.zoom;
    this.target.scale.set(k);
    this.target.position.set(RIG.anchorX * (1 - k), RIG.anchorY * (1 - k));
  }

  /** Екранні (внутрішні) координати → координати до зуму (для toGround). */
  unproject(sx: number, sy: number): { x: number; y: number } {
    const k = this.zoom;
    return { x: (sx - this.target.position.x) / k, y: (sy - this.target.position.y) / k };
  }
}
