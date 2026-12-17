import type { TouchAction } from '../modes/mode';

/** Екран паузи поверх корту + системні кнопки геймпада (Start — пауза, Select — меню). */
export class PauseScreen {
  private readonly el: HTMLDivElement;
  private prev = new Map<number, { start: boolean; select: boolean }>();
  private known = new Set<number>();

  constructor(
    private readonly handlers: {
      togglePause: () => void;
      openMenu: () => void;
      /** Геймпад, що бере участь у грі, відключився. */
      padLost: (index: number) => void;
      /** Дії поточного режиму (кнопки на телефоні замість клавіш). */
      actions: () => TouchAction[];
      /** Дії режиму видно й на десктопі (навчання). */
      actionsEverywhere?: () => boolean;
    },
  ) {
    this.el = document.createElement('div');
    this.el.id = 'pause';
    document.getElementById('stage')!.appendChild(this.el);
    window.addEventListener('gamepaddisconnected', (e) => {
      this.known.delete(e.gamepad.index);
      this.handlers.padLost(e.gamepad.index);
    });
  }

  show(reason: string): void {
    const actions = this.handlers.actions();
    this.el.innerHTML = `<div class="card">
      <h1>Пауза</h1><p>${reason}</p>
      <div class="touch-actions${this.handlers.actionsEverywhere?.() ? ' always' : ''}">
        <button data-a="resume" class="primary">▶ Продовжити</button>
        <button data-a="menu">Меню</button>
        ${actions.map((a, i) => `<button data-i="${i}">${a.label}</button>`).join('')}
      </div>
      <p class="foot"><kbd>Esc</kbd>/Start — продовжити · <kbd>M</kbd>/Select — меню</p>
    </div>`;
    this.el.querySelectorAll<HTMLButtonElement>('.touch-actions button').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.a === 'resume') this.handlers.togglePause();
        else if (b.dataset.a === 'menu') this.handlers.openMenu();
        else {
          const a = actions[Number(b.dataset.i)];
          a.run();
          if (a.resume) this.handlers.togglePause();
          // Підписи дій можуть змінитися (увімк./вимк.).
          else this.show(reason);
        }
      }),
    );
    this.el.classList.add('show');
  }

  hide(): void {
    this.el.classList.remove('show');
  }

  /** Опитування Start/Select з усіх геймпадів (щокадру). */
  poll(): void {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const now = { start: !!pad.buttons[9]?.pressed, select: !!pad.buttons[8]?.pressed };
      // Перше опитування нового геймпада лише запам'ятовує стан.
      const prev = this.known.has(pad.index) ? (this.prev.get(pad.index) ?? now) : now;
      this.known.add(pad.index);
      this.prev.set(pad.index, now);
      if (now.start && !prev.start) this.handlers.togglePause();
      if (now.select && !prev.select) this.handlers.openMenu();
    }
  }
}
