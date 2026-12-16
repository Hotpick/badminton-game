import { Container, Graphics } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';
import { COLORS, pxPerMeter, toScreen } from './view';

/**
 * Волан + тінь у перспективі. Тінь лежить на підлозі під воланом — головна підказка висоти й глибини.
 * Розмір залежить від відстані до камери; спідниця дивиться проти напрямку руху.
 * Тінь і волан — окремі контейнери: тінь завжди під усім (на підлозі), волан сортується за глибиною.
 */
export class ShuttleView {
  readonly shadow = new Graphics();
  readonly body = new Graphics();
  readonly container = new Container();

  constructor() {
    this.container.addChild(this.body);
  }

  update(pos: Vec3, vel: Vec3, visible: boolean): void {
    this.shadow.clear();
    this.body.clear();
    this.container.visible = visible;
    this.shadow.visible = visible;
    if (!visible) return;

    const g = toScreen(pos.x, pos.y, 0);
    const gppm = pxPerMeter(pos.y, 0);
    const sw = Math.max(2, Math.round(0.1 * gppm));
    // Тінь світліша й ширша, коли волан високо.
    const alpha = Math.max(0.25, 0.6 - pos.z * 0.04);
    this.shadow.rect(Math.round(g.x - sw / 2), Math.round(g.y), sw, 1).fill({ color: COLORS.shadow, alpha });

    const s = toScreen(pos.x, pos.y, pos.z);
    const bx = Math.round(s.x);
    const by = Math.round(s.y);
    const ppm = pxPerMeter(pos.y, pos.z);
    this.container.zIndex = pos.y + 0.01;

    // Напрямок руху на екрані.
    const ahead = toScreen(pos.x + vel.x * 0.01, pos.y + vel.y * 0.01, pos.z + vel.z * 0.01);
    let dx = ahead.x - s.x;
    let dy = ahead.y - s.y;
    const n = Math.hypot(dx, dy);
    if (n < 1e-6) {
      dx = 0;
      dy = -1;
    } else {
      dx /= n;
      dy /= n;
    }
    const scale = ppm > 26 ? 2 : 1;
    const skirt = Math.max(2, Math.round(0.08 * ppm));
    for (let i = 1; i <= skirt; i++) {
      const px = Math.round(bx - dx * i);
      const py = Math.round(by - dy * i);
      const wide = i > skirt / 2 ? 1 : 0;
      this.body.rect(px - wide, py - wide, scale + wide, scale + wide).fill(COLORS.skirt);
    }
    this.body.rect(bx, by, scale, scale).fill(COLORS.cork);
  }
}
