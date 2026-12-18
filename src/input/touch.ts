import { SWING } from '../sim/swing';
import { Controller, PlayerInput, SHOT_FAMILIES, ShotFamily, clampUnit, noShots } from './types';

/**
 * Сенсорне керування (docs/DESIGN.md → «Телефон»): плаваючий джойстик у лівій половині екрана,
 * чотири кнопки ударів ромбом праворуч (як I/J/K/L на клавіатурі) і стрибок (випад робить кнопка удару сама).
 * Удар — як на клавіатурі: натиск → замах, утримання = сила (кільце навколо кнопки), відпуск = контакт.
 * Split-step і slice/обман на телефоні не мають кнопок (split робить асист).
 */

/** Радіус ходу джойстика, CSS px: повне відхилення = рух на повній швидкості. */
const STICK_RADIUS = 46;
const STICK_DEADZONE = 0.14;

type Action = ShotFamily | 'explosive';

const FAMILY_UI: Record<ShotFamily, { label: string; slot: string }> = {
  flat: { label: 'Плаский', slot: 'top' },
  high: { label: 'Високий', slot: 'left' },
  power: { label: 'Сильний', slot: 'right' },
  soft: { label: "М'який", slot: 'bottom' },
};

/** Палець «прилипає» до елемента, навіть коли з'їжджає з нього (кнопка не відпуститься сама). */
function capture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // неактивний вказівник (синтетичні події) — без захоплення
  }
}

class TouchPad {
  readonly el: HTMLDivElement;
  private readonly zone: HTMLDivElement;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly buttons = new Map<Action, HTMLButtonElement>();

  /** Палець джойстика і точка, де він торкнувся. */
  private stick: { id: number; x: number; y: number } | null = null;
  move = { x: 0, y: 0 };
  /** Дія → id пальця, що її тримає. */
  private readonly held = new Map<Action, number>();
  private readonly heldSince = new Map<Action, number>();
  private readonly pressed = new Set<Action>();
  /** Джойстик зараз веде показ ШІ, а не палець. */
  private demoStick = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'touch-pad';
    this.el.innerHTML = `
      <div class="stick-zone"><div class="stick-base"><div class="stick-knob"></div></div></div>
      <div class="shot-pad">
        ${SHOT_FAMILIES.map((f) => `<button data-act="${f}" class="shot ${FAMILY_UI[f].slot} ${f}"><span>${FAMILY_UI[f].label}</span></button>`).join('')}
      </div>
      <button data-act="explosive" class="explosive"><span>Стрибок</span></button>`;
    this.zone = this.el.querySelector('.stick-zone')!;
    this.base = this.el.querySelector('.stick-base')!;
    this.knob = this.el.querySelector('.stick-knob')!;
    this.el.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((b) => {
      this.buttons.set(b.dataset.act as Action, b);
      b.addEventListener('pointerdown', (e) => this.press(b, e));
      const up = (e: PointerEvent) => this.release(b.dataset.act as Action, e.pointerId);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
    });
    this.zone.addEventListener('pointerdown', (e) => this.stickDown(e));
    this.zone.addEventListener('pointermove', (e) => this.stickMove(e));
    const stickUp = (e: PointerEvent) => {
      if (this.stick?.id === e.pointerId) this.stickReset();
    };
    this.zone.addEventListener('pointerup', stickUp);
    this.zone.addEventListener('pointercancel', stickUp);
    this.zone.addEventListener('lostpointercapture', stickUp);
    // Довгий натиск на iOS не має відкривати меню «Скопіювати/Знайти».
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.getElementById('stage')!.appendChild(this.el);
    const tick = () => {
      this.drawCharge();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private press(b: HTMLButtonElement, e: PointerEvent): void {
    e.preventDefault();
    const act = b.dataset.act as Action;
    capture(b, e.pointerId);
    if (!this.held.has(act)) {
      this.pressed.add(act);
      this.heldSince.set(act, performance.now());
    }
    this.held.set(act, e.pointerId);
    b.classList.add('down');
    b.classList.remove('perfect');
  }

  private release(act: Action, pointerId: number): void {
    if (this.held.get(act) !== pointerId) return;
    this.held.delete(act);
    this.heldSince.delete(act);
    const b = this.buttons.get(act)!;
    b.classList.remove('down');
    b.style.removeProperty('--charge');
  }

  private stickDown(e: PointerEvent): void {
    if (this.stick) return;
    this.demoStick = false;
    this.base.classList.remove('demo');
    this.zone.classList.remove('guide');
    e.preventDefault();
    capture(this.zone, e.pointerId);
    const r = this.zone.getBoundingClientRect();
    this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.base.style.left = `${e.clientX - r.left}px`;
    this.base.style.top = `${e.clientY - r.top}px`;
    this.base.classList.add('active');
    this.stickMove(e);
  }

  private stickMove(e: PointerEvent): void {
    if (this.stick?.id !== e.pointerId) return;
    let dx = (e.clientX - this.stick.x) / STICK_RADIUS;
    let dy = (e.clientY - this.stick.y) / STICK_RADIUS;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    this.knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`;
    // Мертва зона з перемасштабуванням — як на геймпаді.
    const m = Math.min(1, mag);
    const k = m < STICK_DEADZONE ? 0 : (m - STICK_DEADZONE) / (1 - STICK_DEADZONE) / (m || 1);
    this.move = clampUnit({ x: dx * k, y: dy * k });
  }

  private stickReset(): void {
    this.stick = null;
    this.move = { x: 0, y: 0 };
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    this.base.style.left = '';
    this.base.style.top = '';
  }

  /** Кільце сили: та сама шкала, що й у симуляції (повна сила за SWING.chargeFull). */
  private drawCharge(): void {
    const now = performance.now();
    for (const f of SHOT_FAMILIES) {
      const since = this.heldSince.get(f);
      if (since === undefined) continue;
      const p = Math.min(1, (now - since) / 1000 / SWING.chargeFull);
      this.buttons.get(f)!.style.setProperty('--charge', `${p * 360}deg`);
    }
  }

  isHeld(a: Action): boolean {
    return this.held.has(a);
  }

  take(a: Action): boolean {
    return this.pressed.delete(a);
  }

  /** Спалах кнопки після удару (Perfect — золотий). */
  flash(family: ShotFamily, perfect: boolean): void {
    const b = this.buttons.get(family);
    if (!b) return;
    b.classList.remove('hit', 'perfect');
    void b.offsetWidth; // перезапуск CSS-анімації
    b.classList.add(perfect ? 'perfect' : 'hit');
  }

  /**
   * Підказки навчання (S008 §2.9): `cue` — кнопки кроку пульсують, `stick` — «тягни тут» у зоні джойстика;
   * `demo` — що «тримає» показ ШІ і куди веде джойстик. Порожнє — прибрати все.
   */
  guide(cue: readonly Action[], stick: boolean, demo: { acts: readonly Action[]; move: { x: number; y: number } } | null): void {
    for (const [a, b] of this.buttons) {
      b.classList.toggle('guide', cue.includes(a) && !demo);
      b.classList.toggle('demo', !!demo?.acts.includes(a));
    }
    this.zone.classList.toggle('guide', stick && !demo && !this.stick);
    if (this.stick) return;
    if (demo) {
      this.demoStick = true;
      this.base.classList.add('active', 'demo');
      this.knob.style.transform = `translate(${demo.move.x * STICK_RADIUS}px, ${demo.move.y * STICK_RADIUS}px)`;
    } else if (this.demoStick) {
      this.demoStick = false;
      this.base.classList.remove('demo');
      this.stickReset();
    }
  }

  /** Відпустити все (пауза, меню, втрата фокуса) — щоб не лишилося «залиплих» кнопок. */
  clear(): void {
    for (const [a, id] of [...this.held]) this.release(a, id);
    this.pressed.clear();
    if (this.stick) this.stickReset();
  }
}

let pad: TouchPad | null = null;

/** Оверлей кнопок (створюється при першому зверненні). */
export function touchPad(): TouchPad {
  pad ??= new TouchPad();
  return pad;
}

export class TouchController implements Controller {
  readonly label = 'Сенсор';
  private readonly pad = touchPad();
  /** Остання сім'я удару — для спалаху кнопки після контакту. */
  lastFamily: ShotFamily | null = null;

  poll(): PlayerInput {
    const p = this.pad;
    const shot = noShots();
    let shotPressed: ShotFamily | null = null;
    for (const f of SHOT_FAMILIES) {
      shot[f] = p.isHeld(f);
      if (p.take(f) && !shotPressed) shotPressed = f;
    }
    if (shotPressed) this.lastFamily = shotPressed;
    return {
      move: { ...p.move },
      explosive: p.isHeld('explosive'),
      splitPressed: false,
      explosivePressed: p.take('explosive'),
      shot,
      shotPressed,
      slice: false,
      deception: false,
    };
  }

  /** Відгук на контакт: спалах кнопки, вібрація (Android; iPhone її не підтримує). */
  feedback(perfect: boolean, vibrate: boolean): void {
    if (this.lastFamily) this.pad.flash(this.lastFamily, perfect);
    if (vibrate) navigator.vibrate?.(perfect ? [12, 40, 12] : 12);
  }
}
