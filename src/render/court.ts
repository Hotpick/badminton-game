import { Container, Graphics } from 'pixi.js';
import { COURT, NET, netHeightAt } from '../sim/constants';
import { COLORS, VIEW_H, VIEW_W, groundQuad, toScreen } from './view';

/** Статичний корт у перспективі: фон, підлога, лінії. Сітка — окремо (вона в сортуванні глибини). */
export function createCourt(): Container {
  const c = new Container();
  const g = new Graphics();

  g.rect(0, 0, VIEW_W, VIEW_H).fill(COLORS.sky);
  // Підлога залу навколо корту.
  groundQuad(g, -12, -16, 12, 12).fill(COLORS.surround);

  const hw = COURT.doublesHalfWidth;
  const hl = COURT.halfLength;
  const pad = 0.6;
  groundQuad(g, -hw - pad, -hl - pad, hw + pad, hl + pad).fill(COLORS.floor);

  // Смуги покриття поперек корту — дають відчуття глибини.
  for (let y = -hl - pad; y < hl + pad; y += 0.6) {
    groundQuad(g, -hw - pad, y, hw + pad, Math.min(y + 0.3, hl + pad)).fill(COLORS.floorDark);
  }

  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = toScreen(x0, y0);
    const b = toScreen(x1, y1);
    g.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5)
      .lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5)
      .stroke({ color: COLORS.line, width: 1, pixelLine: true });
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

  c.addChild(g);
  return c;
}

/** Сітка: напівпрозоре полотно від 0.76 м до верхнього троса, стійки. zIndex = 0 (площина y = 0). */
export function createNet(): Graphics {
  const g = new Graphics();
  const steps = 24;
  const top: number[] = [];
  const bottom: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = -NET.postX + (2 * NET.postX * i) / steps;
    const t = toScreen(x, 0, netHeightAt(x));
    const b = toScreen(x, 0, 0.76);
    top.push(t.x, t.y);
    bottom.unshift(b.x, b.y);
    // Вертикальні нитки сітки.
    if (i % 2 === 0) g.moveTo(Math.round(t.x) + 0.5, Math.round(t.y)).lineTo(Math.round(b.x) + 0.5, Math.round(b.y)).stroke({ color: COLORS.netMesh, alpha: 0.5, width: 1, pixelLine: true });
  }
  g.poly([...top, ...bottom], true).fill({ color: COLORS.netMesh, alpha: 0.38 });
  // Верхня біла стрічка.
  for (let i = 0; i < top.length - 2; i += 2) {
    g.moveTo(Math.round(top[i]), Math.round(top[i + 1]) + 0.5).lineTo(Math.round(top[i + 2]), Math.round(top[i + 3]) + 0.5).stroke({ color: COLORS.netTop, width: 1, pixelLine: true });
  }
  for (const side of [-1, 1]) {
    const t = toScreen(side * NET.postX, 0, NET.heightPosts);
    const f = toScreen(side * NET.postX, 0, 0);
    g.rect(Math.round(t.x) - 1, Math.round(t.y), 2, Math.round(f.y - t.y) + 1).fill(COLORS.post);
  }
  g.zIndex = 0;
  return g;
}
