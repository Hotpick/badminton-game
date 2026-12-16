import { Controller, PlayerInput, ShotFamily, emptyInput } from '../input/types';
import { SIM_DT } from '../sim/constants';
import type { Side } from '../sim/player';
import type { World } from '../sim/world';

/**
 * Простий тренувальний суперник (тимчасовий, до справжнього AI на етапі 6).
 * Реагує із затримкою, біжить у точку перехоплення, обирає удар за висотою контакту, цілиться випадково.
 * Користується асистами (таймінг і повернення в центр), тож б'є акуратно, але без тактики.
 */
export class TrainingBot implements Controller {
  readonly label = 'Тренувальний бот';
  private plan: { stand: { x: number; y: number }; hitAt: number; z: number } | null = null;
  private pressed: ShotFamily | null = null;
  private released = false;
  private aim = { x: 0, y: 0 };
  private serveWait = 0;

  constructor(
    private readonly world: World,
    private readonly side: Side,
    private readonly reaction = 0.2,
    private readonly rand: () => number = Math.random,
  ) {
    const i = side === 1 ? 0 : 1;
    world.assist[i].autoTiming = true;
    world.assist[i].autoReturn = true;
  }

  poll(): PlayerInput {
    const w = this.world;
    const me = w.playerOf(this.side);
    const input = emptyInput();

    // Відпустити кнопку на наступному кроці після натиску — асист таймінгу дочекається волана.
    if (this.pressed && !this.released) {
      this.released = true;
      input.move = this.aim;
      return input;
    }

    if (w.server === this.side) {
      this.serveWait += SIM_DT;
      if (this.serveWait > 0.9 && !me.swing) {
        this.serveWait = 0;
        const fam: ShotFamily = this.rand() < 0.7 ? 'soft' : 'high';
        return this.press(input, fam);
      }
      return input;
    }
    this.serveWait = 0;

    const s = w.shuttle;
    const incoming = s.phase === 'flight' && w.lastHitter !== this.side;
    if (!incoming) {
      this.plan = null;
      this.pressed = null;
      return input;
    }
    if (s.flightTime < this.reaction) return input;

    if (!this.plan) {
      this.plan = this.makePlan(me.pos);
      this.pressed = null;
      this.released = false;
    }
    if (!this.plan) return input;

    const dx = this.plan.stand.x - me.pos.x;
    const dy = this.plan.stand.y - me.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.1) input.move = { x: dx / d, y: dy / d };

    if (!this.pressed && !me.swing && this.plan.hitAt - w.time < 0.3) {
      return this.press(input, this.pickFamily(this.plan.z));
    }
    return input;
  }

  private press(input: PlayerInput, fam: ShotFamily): PlayerInput {
    this.pressed = fam;
    this.released = false;
    // Приціл: убік випадково; P2 «глибше» — вниз екрана.
    this.aim = { x: this.rand() * 2 - 1, y: (this.rand() - 0.4) * 0.8 * -this.side };
    input.shotPressed = fam;
    input.shot = { high: false, soft: false, power: false, flat: false, [fam]: true };
    return input;
  }

  /** Найраніша точка траєкторії на своїй половині, куди встигаємо добігти, на зручній висоті. */
  private makePlan(me: { x: number; y: number }) {
    const path = this.world.futurePath();
    const now = this.world.time;
    const rs = this.side === 1 ? 1 : -1;
    let fallback: { stand: { x: number; y: number }; hitAt: number; z: number } | null = null;
    for (const { t: at, pos: p } of path) {
      if (p.y * this.side < 0.5 || p.z < 0.35 || p.z > 2.9) continue;
      const stand = { x: p.x - rs * 0.4, y: p.y + this.side * 0.3 };
      const t = at - now;
      const need = Math.hypot(stand.x - me.x, stand.y - me.y) / 3.8 + 0.15;
      const cand = { stand, hitAt: now + t, z: p.z };
      if (need <= t) return cand;
      fallback = cand;
    }
    return fallback;
  }

  private pickFamily(z: number): ShotFamily {
    const r = this.rand();
    if (z > 2.0) return r < 0.35 ? 'high' : r < 0.65 ? 'power' : r < 0.85 ? 'soft' : 'flat';
    if (z > 0.9) return r < 0.4 ? 'flat' : r < 0.7 ? 'soft' : 'high';
    return r < 0.6 ? 'high' : 'soft';
  }
}
