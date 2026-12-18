import { Container, Graphics } from 'pixi.js';
import { COURT, NET, netHeightAt } from '../sim/constants';
import { createHall } from './hall';
import { COLORS, groundQuad, pxPerMeter, toScreen } from './view';

export type MatchCourt = 'standard' | 'evening';

/** Статичний корт у перспективі: фон, підлога, лінії. Сітка — окремо (вона в сортуванні глибини). */
export function createCourt(look?: { hall: Container; surface: Container; floor: number; stripe: number; line: number }): Container {
  const c = new Container();
  const floor = new Graphics();

  // Спортзал (трибуни, зона розминки, освітлення) — під кортом.
  c.addChild(look?.hall ?? createHall(), floor);

  const hw = COURT.doublesHalfWidth;
  const hl = COURT.halfLength;
  const pad = 0.6;
  groundQuad(floor, -hw - pad, -hl - pad, hw + pad, hl + pad).fill(look?.floor ?? COLORS.floor);

  // Смуги покриття поперек корту — дають відчуття глибини.
  for (let y = -hl - pad; y < hl + pad; y += 0.6) {
    groundQuad(floor, -hw - pad, y, hw + pad, Math.min(y + 0.3, hl + pad)).fill(look?.stripe ?? COLORS.floorDark);
  }

  const g = look ? new Graphics() : floor;
  if (look) c.addChild(look.surface, g);
  // Тінь від сітки й стійок на підлозі (світло згори, трохи від камери).
  groundQuad(g, -NET.postX, -0.06, NET.postX, 0.1).fill({ color: COLORS.shadow, alpha: 0.28 });

  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = toScreen(x0, y0);
    const b = toScreen(x1, y1);
    g.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5)
      .lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5)
      .stroke({ color: look?.line ?? COLORS.line, width: 1, pixelLine: true });
  };

  const sw = COURT.singlesHalfWidth;
  // Зовнішня рамка (парні бокові + задні).
  line(-hw, -hl, hw, -hl);
  line(-hw, hl, hw, hl);
  line(-hw, -hl, -hw, hl);
  line(hw, -hl, hw, hl);
  // Одиночні бокові.
  line(-sw, -hl, -sw, hl);
  line(sw, -hl, sw, hl);
  // Лінії короткої подачі.
  const ss = COURT.shortServiceLine;
  line(-hw, -ss, hw, -ss);
  line(-hw, ss, hw, ss);
  // Центральні лінії (від короткої подачі до задньої).
  line(0, -hl, 0, -ss);
  line(0, ss, 0, hl);
  // Задні лінії подачі пар.
  const ls = hl - COURT.doublesLongServiceFromBack;
  line(-hw, -ls, hw, -ls);
  line(-hw, ls, hw, ls);

  return c;
}

/**
 * Сітка: напівпрозоре полотно від 0.76 м до верхнього троса (провисає в центрі), клітинка ниток,
 * біла стрічка зверху, стійки з основами. zIndex = 0 (площина y = 0).
 */
export function drawNet(g: Graphics): Graphics {
  const steps = 32;
  const top: number[] = [];
  const bottom: number[] = [];
  const snap = (n: number) => Math.round(n * 2) / 2;
  for (let i = 0; i <= steps; i++) {
    const x = -NET.postX + (2 * NET.postX * i) / steps;
    const t = toScreen(x, 0, netHeightAt(x));
    const b = toScreen(x, 0, 0.76);
    top.push(t.x, t.y);
    bottom.unshift(b.x, b.y);
  }
  g.poly([...top, ...bottom], true).fill({ color: COLORS.netMesh, alpha: 0.3 });

  // Клітинка: вертикальні нитки кожні ~20 см, горизонтальні — 4 ряди (за провисанням троса).
  const cells = 30;
  for (let i = 0; i <= cells; i++) {
    const x = -NET.postX + (2 * NET.postX * i) / cells;
    const t = toScreen(x, 0, netHeightAt(x) - 0.04);
    const b = toScreen(x, 0, 0.76);
    g.moveTo(snap(t.x), snap(t.y)).lineTo(snap(b.x), snap(b.y)).stroke({ color: COLORS.netMesh, alpha: 0.55, width: 0.5 });
  }
  for (let r = 1; r <= 4; r++) {
    const k = r / 5;
    let started = false;
    for (let i = 0; i <= steps; i++) {
      const x = -NET.postX + (2 * NET.postX * i) / steps;
      const z = 0.76 + (netHeightAt(x) - 0.76) * k;
      const p = toScreen(x, 0, z);
      if (!started) g.moveTo(snap(p.x), snap(p.y));
      else g.lineTo(snap(p.x), snap(p.y));
      started = true;
    }
    g.stroke({ color: COLORS.netMesh, alpha: 0.45, width: 0.5 });
  }
  // Нижній шнур і верхня біла стрічка (≈7.5 см).
  for (const [z0, color, width] of [[0.76, COLORS.netMesh, 0.5]] as const) {
    const a = toScreen(-NET.postX, 0, z0);
    const b = toScreen(NET.postX, 0, z0);
    g.moveTo(snap(a.x), snap(a.y)).lineTo(snap(b.x), snap(b.y)).stroke({ color, width });
  }
  const tape: number[] = [];
  const tapeLow: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = -NET.postX + (2 * NET.postX * i) / steps;
    const t = toScreen(x, 0, netHeightAt(x));
    const l = toScreen(x, 0, netHeightAt(x) - 0.075);
    tape.push(t.x, t.y);
    tapeLow.unshift(l.x, Math.max(l.y, t.y + 1));
  }
  g.poly([...tape, ...tapeLow], true).fill(COLORS.netTop);

  // Стійки з важкими основами.
  for (const side of [-1, 1]) {
    const x = side * NET.postX;
    const t = toScreen(x, 0, NET.heightPosts + 0.03);
    const f = toScreen(x, 0, 0);
    const w = Math.max(1.5, snap(pxPerMeter(0, 0) * 0.05));
    const base0 = toScreen(x - 0.22, 0, 0);
    const base1 = toScreen(x + 0.22, 0, 0.09);
    g.rect(snap(base0.x), snap(base1.y), snap(base1.x - base0.x), snap(base0.y - base1.y) + 0.5).fill(COLORS.postBase);
    g.rect(snap(t.x - w / 2), snap(t.y), w, snap(f.y - t.y)).fill(COLORS.post);
    g.rect(snap(t.x - w / 2), snap(t.y), w / 2, snap(f.y - t.y)).fill({ color: 0xffffff, alpha: 0.18 });
  }
  g.zIndex = 0;
  return g;
}

export function createNet(): Graphics {
  return drawNet(new Graphics());
}
