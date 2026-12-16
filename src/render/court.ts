import { Container, Graphics } from 'pixi.js';
import { COURT, NET, netHeightAt } from '../sim/constants';
import { COLORS, PPM, VIEW_H, VIEW_W, toScreen } from './view';

/** Статичний корт: підлога, лінії. Сітка — окремо, бо малюється поверх волана на своїй половині. */
export function createCourt(): Container {
  const c = new Container();
  const g = new Graphics();

  g.rect(0, 0, VIEW_W, VIEW_H).fill(COLORS.surround);

  const hw = COURT.doublesHalfWidth;
  const hl = COURT.halfLength;
  const tl = toScreen(-hw, -hl);
  const br = toScreen(hw, hl);
  const pad = 0.5 * PPM;
  g.rect(tl.x - pad, tl.y - pad, br.x - tl.x + pad * 2, br.y - tl.y + pad * 2).fill(COLORS.floor);

  // Легка «пікселна» смуга покриття.
  for (let y = Math.floor(tl.y - pad); y < br.y + pad; y += 4) {
    g.rect(tl.x - pad, y, br.x - tl.x + pad * 2, 1).fill(COLORS.floorDark);
  }

  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = toScreen(x0, y0);
    const b = toScreen(x1, y1);
    const x = Math.round(Math.min(a.x, b.x));
    const y = Math.round(Math.min(a.y, b.y));
    const w = Math.max(1, Math.round(Math.abs(b.x - a.x)));
    const h = Math.max(1, Math.round(Math.abs(b.y - a.y)));
    g.rect(x, y, w, h).fill(COLORS.line);
  };

  const sw = COURT.singlesHalfWidth;
  // Зовнішня рамка (парні бокові + задні).
  line(-hw, -hl, hw, -hl);
  line(-hw, hl, hw + 1 / PPM, hl);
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

/** Сітка: смуга від підлоги до верхнього троса, зміщена вгору на висоту (псевдо-3D). */
export function createNet(): Graphics {
  const g = new Graphics();
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const x0 = -NET.postX + (2 * NET.postX * i) / steps;
    const x1 = -NET.postX + (2 * NET.postX * (i + 1)) / steps;
    const top = toScreen(x0, 0, netHeightAt(x0));
    const bottom = toScreen(x0, 0, 0.76);
    const right = toScreen(x1, 0, 0);
    const w = Math.ceil(right.x - top.x);
    g.rect(Math.round(top.x), Math.round(top.y), w, Math.round(bottom.y - top.y)).fill({ color: COLORS.netMesh, alpha: 0.55 });
    g.rect(Math.round(top.x), Math.round(top.y), w, 1).fill(COLORS.netTop);
  }
  for (const side of [-1, 1]) {
    const top = toScreen(side * NET.postX, 0, NET.heightPosts);
    const foot = toScreen(side * NET.postX, 0, 0);
    g.rect(Math.round(top.x) - 1, Math.round(top.y), 2, Math.round(foot.y - top.y) + 1).fill(COLORS.post);
  }
  return g;
}
