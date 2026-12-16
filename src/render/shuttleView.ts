import { Container, Graphics } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';
import { COLORS, toScreen } from './view';

/** Волан + тінь. Спідниця волана дивиться проти напрямку руху (корок летить першим). */
export class ShuttleView {
  readonly shadow = new Graphics();
  readonly body = new Graphics();
  readonly container = new Container();

  constructor() {
    this.container.addChild(this.shadow, this.body);
  }

  update(pos: Vec3, vel: Vec3, visible: boolean): void {
    this.shadow.clear();
    this.body.clear();
    this.container.visible = visible;
    if (!visible) return;

    const g = toScreen(pos.x, pos.y, 0);
    const sx = Math.round(g.x);
    const sy = Math.round(g.y);
    // Тінь трохи розмивається з висотою.
    const big = pos.z > 2.5;
    this.shadow.rect(sx - (big ? 2 : 1), sy, big ? 4 : 3, 1).fill({ color: COLORS.shadow, alpha: big ? 0.35 : 0.55 });

    const s = toScreen(pos.x, pos.y, pos.z);
    const bx = Math.round(s.x);
    const by = Math.round(s.y);

    // Напрямок руху на екрані (з урахуванням висоти).
    const ahead = toScreen(pos.x + vel.x * 0.01, pos.y + vel.y * 0.01, pos.z + vel.z * 0.01);
    let dx = ahead.x - s.x;
    let dy = ahead.y - s.y;
    const n = Math.hypot(dx, dy);
    if (n < 1e-6) {
      dx = 0;
      dy = 1;
    } else {
      dx /= n;
      dy /= n;
    }
    const scale = pos.z > 4 ? 2 : 1;
    // Спідниця: 2–3 пікселі позаду корка.
    for (let i = 1; i <= 2 * scale; i++) {
      const px = Math.round(bx - dx * i);
      const py = Math.round(by - dy * i);
      this.body.rect(px - (scale - 1), py - (scale - 1), scale + (i > scale ? 1 : 0), scale + (i > scale ? 1 : 0)).fill(COLORS.skirt);
    }
    this.body.rect(bx, by, scale, scale).fill(COLORS.cork);
  }
}
