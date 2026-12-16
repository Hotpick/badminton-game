import { Controller, PlayerInput, clampUnit, emptyInput } from './types';

const DEADZONE = 0.18;
/** Стандартна розкладка (Xbox/PS у браузері): 6 — LT, 7 — RT. */
const BTN_LT = 6;
const BTN_RT = 7;

export class GamepadController implements Controller {
  readonly label: string;
  private prevSplit = false;
  private prevExplosive = false;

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

    const split = (pad.buttons[BTN_RT]?.value ?? 0) > 0.4;
    const explosive = (pad.buttons[BTN_LT]?.value ?? 0) > 0.4;
    const input: PlayerInput = {
      move: clampUnit({ x, y }),
      explosive,
      splitPressed: split && !this.prevSplit,
      explosivePressed: explosive && !this.prevExplosive,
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
    }
    out.move = clampUnit(out.move);
    return out;
  }
}
