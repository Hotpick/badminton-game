import { Graphics } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';
import { toScreen } from './view';

export function drawArenaEffects(g: Graphics, time: number, smash: { point: Vec3; at: number } | null): void {
  g.clear();
  for (let i = 0; i < 30; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (4.4 + (i * 71 % 13) * 0.18) + Math.sin(i + time * 0.56) * 0.30;
    const y = -10 + (i * 29 % 37) * 0.34;
    const z = 0.36 + ((i * 7) % 17) * 0.10 + Math.sin(i * 3 + time * 0.85) * 0.18;
    const p = toScreen(x, y, z);
    g.rect(Math.round(p.x), Math.round(p.y), 0.5, i % 7 === 0 ? 1 : 0.5)
      .fill({ color: 0xf2bc82, alpha: 0.14 + 0.11 * Math.sin(i + time) });
  }

  if (!smash) return;
  const age = Math.max(0, time - smash.at);
  if (age >= 0.16) return;
  const k = age / 0.16;
  const { x, y, z } = smash.point;
  const p = toScreen(x, y, z);
  const cx = Math.round(p.x * 2) / 2, cy = Math.round(p.y * 2) / 2;
  for (let i = 0; i < 7; i++) {
    const angle = 0.34 + i * (2 * Math.PI / 7);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const radius = 2 + k * (6 + i % 3);
    const tail = radius + (1 - k) * (2 + i % 2);
    g.moveTo(cx + dx * radius, cy + dy * radius).lineTo(cx + dx * tail, cy + dy * tail)
      .stroke({ width: i % 3 === 0 ? 1 : 0.5, color: i % 2 ? 0xffb86e : 0xffe4af, alpha: 0.95 * (1 - k) });
  }
  if (age < 0.045) {
    g.rect(cx - 1.5, cy - 0.5, 3, 1).rect(cx - 0.5, cy - 1.5, 1, 3)
      .fill({ color: 0xfff0cf, alpha: 1 - age / 0.075 });
  }
}
