import { Container, Graphics } from 'pixi.js';
import type { ShotType } from '../sim/shots';
import type { Vec3 } from '../sim/vec3';
import { TRAIL_COLORS, trailKind } from './trailColors';
import { COLORS, groundCircle, pxPerMeter, toScreen } from './view';

/**
 * Волан + тінь у перспективі. Тінь лежить на підлозі під воланом — головна підказка висоти й глибини.
 * Корок попереду, віяло пір'я — проти напрямку руху; розмір залежить від відстані до камери
 * (трохи перебільшений, щоб волан читався в pixel art). Після удару — короткий слід кольору типу удару.
 * Тінь і волан — окремі контейнери: тінь завжди під усім (на підлозі), волан сортується за глибиною.
 * Пунктир позаду волана — траєкторія поточного польоту від останнього удару (світові точки,
 * проєктуються щокадру, тож не «їдуть» разом із камерою).
 */

/** Відстань між крапками пунктиру, м. */
const PATH_STEP = 0.3;
/** Стрибок швидкості за кадр, що вважаємо ударом (новий політ — новий пунктир), м/с. */
const HIT_DV = 4;
const PATH_MAX = 160;

/** Перебільшення розміру волана для читабельності. */
const SIZE = 1.8;
const LENGTH = 0.085 * SIZE;
const SKIRT_R = 0.033 * SIZE;
const CORK_R = 0.0125 * SIZE;

const snap = (n: number) => Math.round(n * 2) / 2;

/** Скільки секунд тягнеться слід. */
const TRAIL_T = 0.12;

function mix(a: number, b: number, k: number): number {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k) << sh;
  return ch(16) | ch(8) | ch(0);
}

export class ShuttleView {
  readonly shadow = new Graphics();
  readonly body = new Graphics();
  readonly path = new Graphics();
  readonly container = new Container();
  private pathPts: Vec3[] = [];
  private lastVel: Vec3 | null = null;
  private trail: { x: number; y: number; t: number }[] = [];
  private time = 0;
  private lastZ = 0;
  private lastSeen = 0;
  private puff: { x: number; y: number; t: number } | null = null;
  /** Удар поточного польоту (колір сліду); null — подача робота, пускова установка тощо. */
  private shot: ShotType | null = null;
  private justHit = false;

  constructor() {
    this.container.addChild(this.path, this.body);
  }

  /** Подія контакту: новий політ і колір сліду за типом удару. Викликати до `update` цього кадру. */
  hit(shot: ShotType): void {
    this.shot = shot;
    this.justHit = true;
    this.pathPts = [];
    this.trail = [];
  }

  update(pos: Vec3, vel: Vec3, visible: boolean, frameDt?: number): void {
    // Власний годинник за кадрами: модулі передають лише стан, без часу.
    const now = performance.now() / 1000;
    const dt = frameDt ?? (this.lastSeen ? Math.min(0.1, now - this.lastSeen) : 0);
    this.lastSeen = now;
    this.time += dt;

    this.shadow.clear();
    this.body.clear();
    this.path.clear();
    this.container.visible = visible;
    this.shadow.visible = true;

    // Приземлення: хмарка пилу/пір'їнок на підлозі.
    if (visible && this.lastZ > 0.02 && pos.z <= 0.001) this.puff = { x: pos.x, y: pos.y, t: 0 };
    this.lastZ = visible ? pos.z : 0;
    if (this.puff) {
      this.puff.t += dt;
      const k = this.puff.t / 0.35;
      if (k >= 1) this.puff = null;
      else {
        groundCircle(this.shadow, this.puff.x, this.puff.y, 0.08 + 0.25 * k, 14).stroke({ color: 0xfff6dd, alpha: 0.5 * (1 - k), width: 1, pixelLine: true });
        for (const [dx, dz] of [[-0.12, 0.05], [0.1, 0.07], [0.02, 0.1]]) {
          const p = toScreen(this.puff.x + dx * (0.5 + k), this.puff.y, dz * Math.sin(k * Math.PI));
          this.shadow.rect(snap(p.x), snap(p.y), 1, 1).fill({ color: 0xffffff, alpha: 0.7 * (1 - k) });
        }
      }
    }

    if (!visible) {
      this.trail = [];
      this.pathPts = [];
      this.lastVel = null;
      this.shot = null;
      this.justHit = false;
      return;
    }
    const color = this.shot ? TRAIL_COLORS[trailKind(this.shot)] : null;
    this.drawPath(pos, vel, color);
    this.justHit = false;

    // Тінь: еліпс на підлозі, менший і блідіший, коли волан високо.
    const shadowR = Math.max(0.03, 0.055 - pos.z * 0.002) * SIZE;
    const alpha = Math.max(0.2, 0.55 - pos.z * 0.04);
    groundCircle(this.shadow, pos.x, pos.y, shadowR, 10).fill({ color: COLORS.shadow, alpha });

    const s = toScreen(pos.x, pos.y, pos.z);
    const ppm = pxPerMeter(pos.y, pos.z);
    this.container.zIndex = pos.y + 0.01;

    // Слід: після удару — кольоровий за типом удару (яскравіший на швидкості), інакше білий лише на швидких.
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    this.trail.push({ x: s.x, y: s.y, t: this.time });
    while (this.trail.length && this.time - this.trail[0].t > TRAIL_T) this.trail.shift();
    const a = color !== null ? 0.35 + 0.5 * Math.min(1, Math.max(0, speed - 5) / 25) : speed > 14 ? 0.45 * Math.min(1, (speed - 14) / 30) : 0;
    if (a > 0) {
      for (let i = 1; i < this.trail.length; i++) {
        const p0 = this.trail[i - 1];
        const p1 = this.trail[i];
        const fade = 1 - (this.time - p0.t) / TRAIL_T;
        this.body.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({ color: color ?? 0xffffff, alpha: a * fade, width: 1 });
      }
    }

    // Орієнтація: корок у напрямку руху (у світі), пір'я — позаду.
    const vn = speed > 1e-6 ? { x: vel.x / speed, y: vel.y / speed, z: vel.z / speed } : { x: 0, y: 0, z: -1 };
    const tailW = { x: pos.x - vn.x * LENGTH, y: pos.y - vn.y * LENGTH, z: pos.z - vn.z * LENGTH };
    const tail = toScreen(tailW.x, tailW.y, tailW.z);
    // Перпендикуляр на екрані для ширини спідниці.
    let ax = tail.x - s.x;
    let ay = tail.y - s.y;
    const al = Math.hypot(ax, ay);
    const minLen = Math.max(1, ppm * LENGTH * 0.35);
    if (al < minLen) {
      // Летить прямо на камеру/від неї — показуємо коротку спідницю вниз.
      ax = 0;
      ay = minLen;
    }
    const n = Math.hypot(ax, ay);
    const ux = ax / n;
    const uy = ay / n;
    const len = Math.max(minLen, al);
    const half = Math.max(1, ppm * SKIRT_R);
    const cork = Math.max(0.75, ppm * CORK_R);
    const end = { x: s.x + ux * len, y: s.y + uy * len };
    const base = { x: s.x + ux * cork, y: s.y + uy * cork };
    const px = -uy;
    const py = ux;

    // Спідниця: темний контур, біле віяло, ребра пір'я, що «крутяться».
    this.body
      .poly([base.x + px * cork * 0.8, base.y + py * cork * 0.8, end.x + px * half, end.y + py * half, end.x - px * half, end.y - py * half, base.x - px * cork * 0.8, base.y - py * cork * 0.8], true)
      .fill({ color: 0x2a2f3a, alpha: 0.55 });
    this.body
      .poly([base.x + px * cork * 0.6, base.y + py * cork * 0.6, end.x + px * (half - 0.5), end.y + py * (half - 0.5), end.x - px * (half - 0.5), end.y - py * (half - 0.5), base.x - px * cork * 0.6, base.y - py * cork * 0.6], true)
      .fill(COLORS.skirt);
    const spin = (this.time * Math.min(40, speed * 1.5)) % 1;
    for (const k of [-0.55, 0, 0.55]) {
      const o = ((k + spin * 0.55 + 1.65) % 1.65) - 0.825;
      this.body.moveTo(base.x, base.y).lineTo(end.x + px * half * o, end.y + py * half * o).stroke({ color: 0xc9d2dc, width: 0.5, alpha: 0.9 });
    }
    // Кромка спідниці.
    this.body.moveTo(end.x + px * half, end.y + py * half).lineTo(end.x - px * half, end.y - py * half).stroke({ color: 0xe6ecf2, width: 0.5 });
    // Корок.
    this.body.circle(s.x, s.y, cork).fill(COLORS.cork);
    this.body.circle(s.x - cork * 0.3, s.y - cork * 0.3, cork * 0.45).fill({ color: 0xffffff, alpha: 0.6 });
  }

  /** Пунктир траєкторії: крапка кожні PATH_STEP м, старіші блідіші; скидається на ударі. */
  private drawPath(pos: Vec3, vel: Vec3, color: number | null): void {
    const lv = this.lastVel;
    if (!this.justHit && lv && Math.hypot(vel.x - lv.x, vel.y - lv.y, vel.z - lv.z) > HIT_DV) {
      // Новий політ без події контакту (подача робота, установка) — нейтральний колір.
      this.pathPts = [];
      this.shot = null;
      color = null;
    }
    this.lastVel = { x: vel.x, y: vel.y, z: vel.z };
    const last = this.pathPts[this.pathPts.length - 1];
    if (pos.z > 0.001 && (!last || Math.hypot(pos.x - last.x, pos.y - last.y, pos.z - last.z) >= PATH_STEP)) {
      this.pathPts.push({ x: pos.x, y: pos.y, z: pos.z });
      if (this.pathPts.length > PATH_MAX) this.pathPts.shift();
    }
    const n = this.pathPts.length;
    const dot = color === null ? 0xffffff : mix(0xffffff, color, 0.6);
    for (let i = 0; i < n; i++) {
      const p = this.pathPts[i];
      const sp = toScreen(p.x, p.y, p.z);
      const a = 0.25 + 0.5 * ((i + 1) / n);
      this.path.rect(snap(sp.x) - 0.5, snap(sp.y) - 0.5, 1, 1).fill({ color: dot, alpha: a });
    }
  }
}
