import { Container, Graphics } from 'pixi.js';
import { PLAYER, PlayerState, reachVolume } from '../sim/player';
import { SWING, type Stroke } from '../sim/swing';
import { COLORS, groundCircle, pxPerMeter, toScreen } from './view';

export interface PlayerPalette {
  shirt: number;
  shirtDark: number;
  skin: number;
  hair: number;
  shorts: number;
  shoes: number;
}

export const P1_PALETTE: PlayerPalette = { shirt: 0x4aa3ff, shirtDark: 0x2b6fb8, skin: 0xf0c39a, hair: 0x3a2a1e, shorts: 0x1d2a44, shoes: 0xf2f2f2 };
export const P2_PALETTE: PlayerPalette = { shirt: 0xff6a5a, shirtDark: 0xb8443a, skin: 0xd9a57c, hair: 0x15110e, shorts: 0x3a1d1d, shoes: 0xf2f2f2 };

type P3 = { x: number; y: number; z: number };

const add = (a: P3, b: Partial<P3>, k = 1): P3 => ({ x: a.x + (b.x ?? 0) * k, y: a.y + (b.y ?? 0) * k, z: a.z + (b.z ?? 0) * k });

/** Поза руки з ракеткою відносно правого плеча: s — убік (у бік ракетки), f — уперед до сітки, z — вгору. */
type Pose = { hand: [number, number, number]; racket: [number, number, number] };
/** Ключові пози замаху: замах (charge) → контакт → проводка. */
const SWING_POSES: Record<Stroke, [Pose, Pose, Pose]> = {
  overhead: [
    { hand: [0.15, -0.15, 0.3], racket: [0, -0.35, -0.25] },
    { hand: [0.1, 0.3, 0.6], racket: [0, 0.15, 0.55] },
    { hand: [-0.3, 0.35, -0.35], racket: [-0.3, 0.2, -0.3] },
  ],
  side: [
    { hand: [0.45, -0.25, -0.1], racket: [0.35, -0.3, 0.25] },
    { hand: [0.5, 0.3, -0.15], racket: [0.5, 0.4, 0.05] },
    { hand: [-0.1, 0.4, 0], racket: [-0.4, 0.3, 0.15] },
  ],
  under: [
    { hand: [0.3, -0.2, -0.6], racket: [0.1, -0.3, -0.35] },
    { hand: [0.2, 0.35, -0.7], racket: [0, 0.5, -0.2] },
    { hand: [0.15, 0.4, 0.1], racket: [0, 0.3, 0.5] },
  ],
};
const READY: Pose = { hand: [0.1, 0.28, -0.3], racket: [0, 0.12, 0.5] };
const mix = (a: Pose, b: Pose, t: number): Pose => ({
  hand: a.hand.map((v, i) => v + (b.hand[i] - v) * t) as [number, number, number],
  racket: a.racket.map((v, i) => v + (b.racket[i] - v) * t) as [number, number, number],
});

/**
 * Заглушка pixel-art гравця для виду зі спини (етап 7 замінить на спрайт-лист).
 * Будується простий 3D-скелет (ноги, таз, плечі, голова, руки, ракетка) і проєктується камерою,
 * тож перспектива, випад і стрибок виходять природно. P1 видно зі спини, P2 — спереду.
 */
export class PlayerView {
  readonly container = new Container();
  /** Тінь і зона досяжності лежать на підлозі — додаються в нижній шар режимом. */
  readonly ground = new Graphics();
  private readonly body = new Graphics();
  showReach = true;

  constructor(private readonly palette: PlayerPalette) {
    this.container.addChild(this.body);
  }

  update(p: PlayerState, alpha: number): void {
    const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
    const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
    const z = p.prevZ + (p.z - p.prevZ) * alpha;
    const pal = this.palette;
    this.container.zIndex = y;

    // ---------- Підлога: тінь і зона досяжності ----------
    const gr = this.ground;
    gr.clear();
    if (this.showReach) {
      const r = reachVolume(p);
      groundCircle(gr, r.cx, r.cy, r.rh, 28).stroke({ color: 0xffffff, alpha: 0.16, width: 1, pixelLine: true });
    }
    groundCircle(gr, x, y, z > 0.15 ? 0.22 : 0.3, 14).fill({ color: COLORS.shadow, alpha: 0.4 });
    if (p.loaded > 0) {
      const a = toScreen(x - 0.3, y + 0.35);
      const b = toScreen(x - 0.3 + 0.6 * (p.loaded / PLAYER.loadedTime), y + 0.35);
      gr.rect(Math.round(a.x), Math.round(a.y), Math.max(1, Math.round(b.x - a.x)), 1).fill(COLORS.predict);
    }

    // ---------- Скелет у світових координатах ----------
    const side = p.side;
    const fwd = { x: 0, y: -side };
    const rs = side === 1 ? 1 : -1; // бік руки з ракеткою (праворукий)
    const base: P3 = { x, y, z };
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const vdir = speed > 0.05 ? { x: p.vel.x / speed, y: p.vel.y / speed } : { x: 0, y: 0 };

    const lunging = p.mode === 'lunge' || (p.mode === 'recover' && p.modeDuration === PLAYER.lungeRecover);
    const lt = p.mode === 'lunge' ? Math.min(1, p.modeTime / (p.modeDuration * 0.5)) : lunging ? 1 - p.modeTime / p.modeDuration : 0;
    const airborne = p.mode === 'jump' || p.mode === 'split';

    let footL: P3;
    let footR: P3;
    if (lunging) {
      const ld = p.lungeDir;
      footR = add(base, { x: ld.x * 0.7 * lt + rs * 0.1, y: ld.y * 0.7 * lt });
      footL = add(base, { x: -ld.x * 0.35 * lt - rs * 0.12, y: -ld.y * 0.35 * lt });
    } else {
      const phase = Math.sin(p.time * (p.footwork === 'run' ? 20 : 15));
      const stride = p.footwork === 'idle' || airborne ? 0 : 0.16;
      const wide = p.mode === 'split' ? 0.24 : 0.18;
      footL = add(base, { x: -rs * wide + vdir.x * stride * phase, y: vdir.y * stride * phase, z: Math.max(0, phase) * stride * 0.4 });
      footR = add(base, { x: rs * wide - vdir.x * stride * phase, y: -vdir.y * stride * phase, z: Math.max(0, -phase) * stride * 0.4 });
    }

    const lean = { x: p.vel.x * 0.035, y: p.vel.y * 0.035 };
    const hip = add(base, { x: (lunging ? p.lungeDir.x * 0.22 * lt : 0) + lean.x * 0.3, y: (lunging ? p.lungeDir.y * 0.22 * lt : 0) + lean.y * 0.3, z: 0.88 - 0.28 * lt });
    const shoulder = add(hip, { x: lean.x + (lunging ? p.lungeDir.x * 0.18 * lt : 0), y: lean.y + (lunging ? p.lungeDir.y * 0.18 * lt : 0), z: 0.56 });
    const shR = add(shoulder, { x: rs * 0.2 });
    const shL = add(shoulder, { x: -rs * 0.2 });
    const head = add(shoulder, { z: 0.24 });

    let handR: P3;
    let racketHead: P3;
    let handL: P3;
    if (lunging) {
      handR = add(shR, { x: p.lungeDir.x * 0.5 * lt + fwd.x * 0.1, y: p.lungeDir.y * 0.5 * lt + fwd.y * 0.1, z: -0.35 });
      racketHead = add(handR, { x: p.lungeDir.x * 0.5, y: p.lungeDir.y * 0.5, z: -0.05 });
      handL = add(shL, { x: -p.lungeDir.x * 0.35, y: -p.lungeDir.y * 0.35, z: -0.25 });
    } else if (p.mode === 'jump') {
      // Замах над головою: ракетка за спиною, ліва рука вказує вгору.
      handR = add(shR, { x: rs * 0.1, z: 0.25, y: -fwd.y * 0.1 });
      racketHead = add(handR, { z: 0.3, y: -fwd.y * 0.35 });
      handL = add(shL, { x: fwd.x * 0.3, y: fwd.y * 0.3, z: 0.45 });
    } else {
      // Готовність: ракетка попереду, головка вгору.
      handR = add(shR, { x: rs * 0.1, y: fwd.y * 0.28, z: -0.3 });
      racketHead = add(handR, { y: fwd.y * 0.12, z: 0.5 });
      handL = add(shL, { y: fwd.y * 0.25, z: -0.35 });
    }

    // ---------- Замах ракеткою перекриває базову позу руки ----------
    const sw = p.swing;
    if (sw && !lunging) {
      const keys = SWING_POSES[sw.stroke];
      let pose: Pose;
      if (sw.phase === 'charge') pose = mix(READY, keys[0], Math.min(1, sw.t / 0.12));
      else if (sw.phase === 'swing') {
        const u = sw.t / (SWING.windowEnd + (sw.deception ? SWING.deceptionDelay : 0));
        pose = u < 0.45 ? mix(keys[0], keys[1], u / 0.45) : mix(keys[1], keys[2], Math.min(1, (u - 0.45) / 0.55));
      } else pose = mix(keys[2], READY, Math.min(1, sw.t / SWING.recover));
      const sgn = sw.forehand ? 1 : -1;
      const at = (o: [number, number, number]) => ({ x: rs * o[0] * sgn, y: fwd.y * o[1], z: o[2] });
      handR = add(shR, at(pose.hand));
      racketHead = add(handR, at(pose.racket));
    }

    // Шкала сили під час замаху.
    if (sw?.phase === 'charge') {
      const a = toScreen(x - 0.3, y + 0.5);
      const c = toScreen(x + 0.3, y + 0.5);
      const w = Math.round(c.x - a.x);
      gr.rect(Math.round(a.x), Math.round(a.y), w, 2).fill({ color: 0x000000, alpha: 0.5 });
      gr.rect(Math.round(a.x), Math.round(a.y), Math.max(1, Math.round(w * sw.power)), 2).fill(sw.power >= 1 ? 0xff8f3a : 0xffd65a);
    }

    // ---------- Малювання ----------
    const b = this.body;
    b.clear();
    const ppm = pxPerMeter(y, 1);
    const S = (q: P3) => toScreen(q.x, q.y, q.z);
    const limb = (a: P3, c: P3, w: number, color: number) => {
      const sa = S(a);
      const sc = S(c);
      b.moveTo(Math.round(sa.x), Math.round(sa.y))
        .lineTo(Math.round(sc.x), Math.round(sc.y))
        .stroke({ color, width: Math.max(1, Math.round(w * ppm)), cap: 'square' });
    };

    const hipL = add(hip, { x: -rs * 0.12 });
    const hipR = add(hip, { x: rs * 0.12 });
    const kneeUp = (f: P3, h: P3) => add({ x: (f.x + h.x) / 2, y: (f.y + h.y) / 2, z: (f.z + h.z) / 2 }, { x: fwd.x * 0.06, y: fwd.y * 0.06 });

    const drawLegs = () => {
      for (const [f, h] of [
        [footL, hipL],
        [footR, hipR],
      ] as const) {
        const k = kneeUp(f, h);
        limb(f, k, 0.11, pal.skin);
        limb(k, h, 0.13, pal.skin);
        const sf = S(f);
        const sw = Math.max(2, Math.round(0.14 * ppm));
        b.rect(Math.round(sf.x - sw / 2), Math.round(sf.y) - 1, sw, 2).fill(pal.shoes);
      }
      // Шорти.
      limb(add(hipL, { z: -0.12 }), add(hipR, { z: -0.12 }), 0.22, pal.shorts);
    };

    const drawTorso = () => {
      const pts = [add(hip, { x: -0.16 }), add(hip, { x: 0.16 }), add(shoulder, { x: 0.22 }), add(shoulder, { x: -0.22 })].map(S);
      b.poly(pts.flatMap((q) => [Math.round(q.x), Math.round(q.y)]), true).fill(side === 1 ? pal.shirtDark : pal.shirt);
      const sh = head;
      const sc = S(sh);
      const r = Math.max(2, Math.round(0.11 * ppm));
      b.circle(Math.round(sc.x), Math.round(sc.y), r).fill(side === 1 ? pal.hair : pal.skin);
      if (side === -1) b.rect(Math.round(sc.x) - r, Math.round(sc.y) - r, r * 2, Math.max(1, Math.round(r * 0.7))).fill(pal.hair);
    };

    const drawArms = () => {
      limb(shL, handL, 0.08, pal.skin);
      limb(shR, handR, 0.08, pal.skin);
      // Ракетка: ручка + обідок.
      limb(handR, racketHead, 0.03, 0x2b2b2b);
      const rh = S(racketHead);
      const rr = Math.max(1.5, 0.12 * ppm);
      b.ellipse(Math.round(rh.x), Math.round(rh.y), rr, rr * 1.2).stroke({ color: 0xe8e8e8, width: 1, pixelLine: true });
    };

    drawLegs();
    if (side === 1) {
      // Зі спини: руки й ракетка частково за тулубом.
      drawArms();
      drawTorso();
      // Ракетка над плечем має бути видно й зі спини.
      const rh = S(racketHead);
      if (racketHead.z > shoulder.z) {
        const rr = Math.max(1.5, 0.12 * ppm);
        b.ellipse(Math.round(rh.x), Math.round(rh.y), rr, rr * 1.2).stroke({ color: 0xe8e8e8, width: 1, pixelLine: true });
      }
    } else {
      drawTorso();
      drawArms();
    }
  }
}
