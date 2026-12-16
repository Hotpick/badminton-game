import { SCORING, ScoringSystem } from '../sim/rules';

export type MenuChoice =
  | { kind: 'match-bot'; system: ScoringSystem }
  | { kind: 'match-2p'; system: ScoringSystem; pads: number[] }
  | { kind: 'hit-drill' }
  | { kind: 'shot-lab' };

/** Підключені геймпади (браузер показує їх лише після натискання кнопки на геймпаді). */
export function connectedPads(): number[] {
  return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g).map((g) => g.index);
}

/**
 * Головне меню (HTML поверх корту). Навігація: мишка або W/S/↑/↓ + Enter.
 */
export class Menu {
  private readonly el: HTMLDivElement;
  private system: ScoringSystem = SCORING['3x15'];
  private index = 0;
  open = false;

  constructor(private readonly onPick: (c: MenuChoice) => void) {
    this.el = document.createElement('div');
    this.el.id = 'menu';
    document.getElementById('stage')!.appendChild(this.el);
    window.addEventListener('gamepadconnected', () => this.open && this.render());
    window.addEventListener('gamepaddisconnected', () => this.open && this.render());
  }

  private items(): { label: string; hint?: string; disabled?: boolean; act: () => void }[] {
    const pads = connectedPads();
    return [
      { label: 'Матч проти бота', hint: 'Тимчасовий тренувальний бот (справжній AI — етап 6)', act: () => this.pick({ kind: 'match-bot', system: this.system }) },
      {
        label: 'Матч: 2 гравці',
        hint: pads.length ? `P1 — клавіатура${pads.length > 1 ? ' + геймпад 1' : ''}, P2 — геймпад ${pads.length > 1 ? 2 : 1}` : 'Підключи геймпад і натисни на ньому будь-яку кнопку',
        disabled: pads.length === 0,
        act: () => this.pick({ kind: 'match-2p', system: this.system, pads }),
      },
      { label: 'Тренування ударів', hint: 'Робот подає — ти повертаєш', act: () => this.pick({ kind: 'hit-drill' }) },
      { label: 'Лабораторія ударів', hint: 'Фізика польоту волана', act: () => this.pick({ kind: 'shot-lab' }) },
      {
        label: `Рахунок: ${this.system.name}`,
        hint: 'Натисни, щоб змінити',
        act: () => {
          this.system = this.system.id === '3x15' ? SCORING['3x21'] : SCORING['3x15'];
          this.render();
        },
      },
    ];
  }

  private pick(c: MenuChoice): void {
    this.hide();
    this.onPick(c);
  }

  show(): void {
    this.open = true;
    this.render();
    this.el.classList.add('show');
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('show');
  }

  private render(): void {
    const items = this.items();
    this.index = Math.min(this.index, items.length - 1);
    this.el.innerHTML = `
      <div class="card">
        <h1>Бадмінтон</h1>
        <ul>${items
          .map(
            (it, i) =>
              `<li data-i="${i}" class="${i === this.index ? 'sel' : ''} ${it.disabled ? 'off' : ''}"><div>${it.label}</div>${it.hint ? `<small>${it.hint}</small>` : ''}</li>`,
          )
          .join('')}</ul>
        <p class="foot"><kbd>W</kbd>/<kbd>S</kbd> — вибір · <kbd>Enter</kbd> — ок · <kbd>M</kbd> — меню під час гри</p>
      </div>`;
    this.el.querySelectorAll<HTMLLIElement>('li').forEach((li) =>
      li.addEventListener('click', () => {
        const it = items[Number(li.dataset.i)];
        if (!it.disabled) it.act();
      }),
    );
  }

  /** true — клавішу оброблено меню. */
  onKey(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    const items = this.items();
    if (e.code === 'KeyW' || e.code === 'ArrowUp') this.index = (this.index + items.length - 1) % items.length;
    else if (e.code === 'KeyS' || e.code === 'ArrowDown') this.index = (this.index + 1) % items.length;
    else if (e.code === 'Enter' || e.code === 'Space') {
      const it = items[this.index];
      if (!it.disabled) it.act();
      return true;
    } else return true;
    this.render();
    return true;
  }
}
