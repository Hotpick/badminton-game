import { Controller, PlayerInput, SHOT_FAMILIES, ShotFamily, clampUnit, emptyInput } from './types';

const DEADZONE = 0.18;
/** Стандартна розкладка (Xbox/PS у браузері): 6 — LT, 7 — RT. */
const BTN_LT = 6;
const BTN_RT = 7;
/** A, B, X, Y → сім'ї ударів; LB — slice, RB — обман. */
const BTN_SHOT: Record<ShotFamily, number> = { high: 0, soft: 1, power: 2, flat: 3 };
const BTN_LB = 4;
const BTN_RB = 5;

export class GamepadController implements Controller {
  readonly label: string;
  private prevSplit = false;
  private prevExplosive = false;
  private prevShot: Record<ShotFamily, boolean> = { high: false, soft: false, power: false, flat: false };
  /** Перше опитування лише запам'ятовує кнопки: натиск «A» в меню не має стати ударом у грі. */
  private primed = false;

  constructor(private readonly index: number) {
    this.label = `Геймпад ${index + 1}`;
  }

  static connected(index: number): boolean {
    return !!navigator.getGamepads?.()[index];
  }

  poll(): PlayerInput {
    const pad = navigator.getGamepads?.()[this.index];
    if (!pad) return emptyInput();
    let x = pad.axes[0] ?? 0;
    let y = pad.axes[1] ?? 0;
    // Радіальна мертва зона з перемасштабуванням — плавний старт руху.
    const mag = Math.hypot(x, y);
    if (mag < DEADZONE) {
      x = 0;
      y = 0;
    } else {
      const k = (mag - DEADZONE) / (1 - DEADZONE) / mag;
      x *= k;
      y *= k;
    }
    // D-pad як запасний варіант.
    if (pad.buttons[12]?.pressed) y = -1;
    if (pad.buttons[13]?.pressed) y = 1;
    if (pad.buttons[14]?.pressed) x = -1;
    if (pad.buttons[15]?.pressed) x = 1;

    if (!this.primed) {
      this.primed = true;
      for (const f of SHOT_FAMILIES) this.prevShot[f] = !!pad.buttons[BTN_SHOT[f]]?.pressed;
      this.prevSplit = (pad.buttons[BTN_RT]?.value ?? 0) > 0.4;
      this.prevExplosive = (pad.buttons[BTN_LT]?.value ?? 0) > 0.4;
    }
    const split = (pad.buttons[BTN_RT]?.value ?? 0) > 0.4;
    const explosive = (pad.buttons[BTN_LT]?.value ?? 0) > 0.4;
    const shot = { high: false, soft: false, power: false, flat: false };
    let shotPressed: ShotFamily | null = null;
    for (const f of SHOT_FAMILIES) {
      shot[f] = !!pad.buttons[BTN_SHOT[f]]?.pressed;
      if (shot[f] && !this.prevShot[f] && !shotPressed) shotPressed = f;
    }
    this.prevShot = shot;
    const input: PlayerInput = {
      move: clampUnit({ x, y }),
      explosive,
      splitPressed: split && !this.prevSplit,
      explosivePressed: explosive && !this.prevExplosive,
      shot: { ...shot },
      shotPressed,
      slice: !!pad.buttons[BTN_LB]?.pressed,
      deception: !!pad.buttons[BTN_RB]?.pressed,
    };
    this.prevSplit = split;
    this.prevExplosive = explosive;
    return input;
  }
}

/** Клавіатура + перший геймпад одночасно (для одного гравця в тренуванні). */
export class MergedController implements Controller {
  readonly label: string;
  constructor(private readonly parts: Controller[]) {
    this.label = parts.map((p) => p.label).join(' + ');
  }
  poll(): PlayerInput {
    const out = emptyInput();
    for (const p of this.parts) {
      const i = p.poll();
      out.move.x += i.move.x;
      out.move.y += i.move.y;
      out.explosive ||= i.explosive;
      out.splitPressed ||= i.splitPressed;
      out.explosivePressed ||= i.explosivePressed;
      for (const f of SHOT_FAMILIES) out.shot[f] ||= i.shot[f];
      out.shotPressed ??= i.shotPressed;
      out.slice ||= i.slice;
      out.deception ||= i.deception;
    }
    out.move = clampUnit(out.move);
    return out;
  }
}
