import { Controller, PlayerInput, SHOT_FAMILIES, ShotFamily, clampUnit } from './types';

export interface KeyMap {
  up: string;
  down: string;
  left: string;
  right: string;
  split: string;
  explosive: string;
  shot: Record<ShotFamily, string>;
  slice: string;
  deception: string;
}

/** P1 за замовчуванням (docs/DESIGN.md). Коди фізичних клавіш — не залежать від розкладки (укр/англ). */
export const P1_KEYS: KeyMap = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  split: 'Space',
  explosive: 'ShiftLeft',
  shot: { high: 'KeyJ', soft: 'KeyK', power: 'KeyL', flat: 'KeyI' },
  slice: 'KeyU',
  deception: 'KeyO',
};

const held = new Set<string>();
const pressedSinceLastPoll = new Set<string>();
let installed = false;

function install(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('keydown', (e) => {
    if (!e.repeat) pressedSinceLastPoll.add(e.code);
    held.add(e.code);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
}

export class KeyboardController implements Controller {
  readonly label = 'Клавіатура';

  constructor(private readonly keys: KeyMap = P1_KEYS) {
    install();
  }

  poll(): PlayerInput {
    const k = this.keys;
    const move = clampUnit({
      x: (held.has(k.right) ? 1 : 0) - (held.has(k.left) ? 1 : 0),
      y: (held.has(k.down) ? 1 : 0) - (held.has(k.up) ? 1 : 0),
    });
    const explosiveDown = held.has(k.explosive) || held.has('ShiftRight');
    const shot = { high: held.has(k.shot.high), soft: held.has(k.shot.soft), power: held.has(k.shot.power), flat: held.has(k.shot.flat) };
    let shotPressed: ShotFamily | null = null;
    for (const f of SHOT_FAMILIES) if (this.take(k.shot[f]) && !shotPressed) shotPressed = f;
    return {
      move,
      explosive: explosiveDown,
      splitPressed: this.take(k.split),
      explosivePressed: this.take(k.explosive) || this.take('ShiftRight'),
      shot,
      shotPressed,
      slice: held.has(k.slice),
      deception: held.has(k.deception),
    };
  }

  /** Фронт натискання: true один раз на натиск. */
  private take(code: string): boolean {
    if (pressedSinceLastPoll.has(code)) {
      pressedSinceLastPoll.delete(code);
      return true;
    }
    return false;
  }
}
