import { Container, Graphics } from 'pixi.js';
import { PlayerState, reachVolume } from '../sim/player';
import { COLORS, PPM, toScreen } from './view';

export interface PlayerPalette {
  shirt: number;
  shirtDark: number;
  skin: number;
  hair: number;
  shorts: number;
}

export const P1_PALETTE: PlayerPalette = { shirt: 0x4aa3ff, shirtDark: 0x2b6fb8, skin: 0xf0c39a, hair: 0x3a2a1e, shorts: 0x1d2a44 };
export const P2_PALETTE: PlayerPalette = { shirt: 0xff6a5a, shirtDark: 0xb8443a, skin: 0xd9a57c, hair: 0x15110e, shorts: 0x3a1d1d };

/**
 * Заглушка pixel-art гравця, вид згори (етап 7 замінить на спрайт-лист).
 * Тінь на підлозі, тіло піднімається над нею у стрибку й split-step.
 */
export class PlayerView {
  readonly container = new Container();
  private readonly shadow = new Graphics();
  private readonly body = new Graphics();
  private readonly reach = new Graphics();
  showReach = true;

  constructor(private readonly palette: PlayerPalette) {
    this.container.addChild(this.reach, this.shadow, this.body);
  }

  update(p: PlayerState, alpha: number): void {
    const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
    const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
    const z = p.prevZ + (p.z - p.prevZ) * alpha;
    const pal = this.palette;

    // Глибина для сортування з воланом: за положенням на підлозі.
    this.container.zIndex = toScreen(x, y).y;

    const g0 = toScreen(x, y, 0);
    const gx = Math.round(g0.x);
    const gy = Math.round(g0.y);

    this.reach.clear();
    if (this.showReach) {
      const r = reachVolume(p);
      const c = toScreen(r.cx, r.cy, 0);
      this.reach.circle(Math.round(c.x), Math.round(c.y), Math.round(r.rh * PPM)).stroke({ color: 0xffffff, alpha: 0.18, width: 1, pixelLine: true });
    }

    this.shadow.clear();
    const sw = z > 0.2 ? 7 : 9;
    this.shadow.rect(gx - Math.floor(sw / 2), gy - 1, sw, 3).fill({ color: COLORS.shadow, alpha: 0.45 });

    const b = this.body;
    b.clear();
    const s = toScreen(x, y, z);
    const bx = Math.round(s.x);
    const by = Math.round(s.y);
    // facing: P1 дивиться вгору екрана (−1), P2 — вниз (+1).
    const f = -p.side;
    // Права рука (з ракеткою): у P1 — праворуч на екрані, у P2 — ліворуч.
    const hand = p.side === 1 ? 1 : -1;

    // Ноги: крок анімується від часу й типу футворку.
    const stride = p.footwork === 'idle' ? 0 : Math.round(Math.sin(p.time * (p.footwork === 'run' ? 22 : 16)) * 2);
    const legColor = pal.shorts;
    if (p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration > 0.3)) {
      // Випадна нога витягнута в напрямку випаду.
      const lx = Math.round(bx + p.lungeDir.x * 6);
      const ly = Math.round(by + p.lungeDir.y * 6);
      b.rect(Math.min(bx, lx), Math.min(by, ly), Math.abs(lx - bx) + 2, Math.abs(ly - by) + 2).fill(legColor);
      b.rect(lx - 1, ly - 1, 3, 3).fill(0xffffff);
    } else if (p.footwork === 'chasse') {
      b.rect(bx - 4 + stride, by - 1, 2, 3).fill(legColor);
      b.rect(bx + 2 + stride, by - 1, 2, 3).fill(legColor);
    } else {
      b.rect(bx - 3, by - 1 + stride * f, 2, 3).fill(legColor);
      b.rect(bx + 1, by - 1 - stride * f, 2, 3).fill(legColor);
    }

    // Плечі/тулуб (вид згори — овал 9×5).
    b.rect(bx - 4, by - 2, 9, 4).fill(pal.shirt);
    b.rect(bx - 3, by - 3, 7, 1).fill(pal.shirt);
    b.rect(bx - 3, by + 2, 7, 1).fill(pal.shirtDark);
    // Голова.
    b.rect(bx - 1, by - 2 + f, 3, 3).fill(pal.skin);
    b.rect(bx - 1, by - 2 + f - f, 3, 2).fill(pal.hair);
    // Рука з ракеткою: витягнута вперед-убік.
    const rx = bx + hand * 5;
    const ry = by + f * 2;
    b.rect(rx, ry, 1, 2).fill(pal.skin);
    b.rect(rx - (hand < 0 ? 1 : 0), ry + f * 2 - (f < 0 ? 1 : 0), 2, 3).stroke({ color: 0xe8e8e8, width: 1, pixelLine: true });

    // Індикатор «завантаженого» першого кроку після split-step.
    if (p.loaded > 0) b.rect(bx - 4, by + 4, Math.ceil((p.loaded / 0.3) * 9), 1).fill(0xffd65a);
  }
}
