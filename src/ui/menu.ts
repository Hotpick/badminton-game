import { AI_LEVELS, AiLevelId } from '../ai/aiPlayer';
import { SCORING, ScoringSystem } from '../sim/rules';
import { athleteRendering } from '../render/athleteRendering';
import { IS_TOUCH, connectedPads, touchControlsOn } from './device';
import { PlayerSettings, Settings, loadSettings, saveSettings } from './settings';

export type MenuChoice =
  | { kind: 'match-ai'; system: ScoringSystem; level: AiLevelId }
  | { kind: 'ai-vs-ai'; system: ScoringSystem; p1: AiLevelId; p2: AiLevelId }
  | { kind: 'match-2p'; system: ScoringSystem; pads: number[] }
  | { kind: 'hit-drill' }
  | { kind: 'shot-lab' };

export { connectedPads };

/**
 * Головне меню (HTML поверх корту). Навігація: мишка або W/S/↑/↓ + Enter.
 */
export class Menu {
  private readonly el: HTMLDivElement;
  private system: ScoringSystem = SCORING['3x15'];
  private aiLevel: AiLevelId = 'medium';
  private aiLevelP1: AiLevelId = 'hard';
  private index = 0;
  private view: 'main' | 'settings' = 'main';
  readonly settings: Settings = loadSettings();
  open = false;
  /** Меню відкрито посеред гри — є куди повертатися (на телефоні немає клавіші M). */
  private resumable = false;
  private padPrev = new Map<number, { up: boolean; down: boolean; a: boolean; b: boolean }>();

  constructor(
    private readonly onPick: (c: MenuChoice) => void,
    private readonly onResume: () => void = () => {},
  ) {
    this.el = document.createElement('div');
    this.el.id = 'menu';
    document.getElementById('stage')!.appendChild(this.el);
    window.addEventListener('gamepadconnected', () => this.open && this.render());
    window.addEventListener('gamepaddisconnected', () => this.open && this.render());
    const tick = () => {
      if (this.open) this.pollPads();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Навігація геймпадом: хрестовина/стік — вибір, A — ок, B — назад. */
  private pollPads(): void {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const now = {
        up: !!pad.buttons[12]?.pressed || (pad.axes[1] ?? 0) < -0.6,
        down: !!pad.buttons[13]?.pressed || (pad.axes[1] ?? 0) > 0.6,
        a: !!pad.buttons[0]?.pressed,
        b: !!pad.buttons[1]?.pressed,
      };
      const prev = this.padPrev.get(pad.index) ?? { up: false, down: false, a: false, b: false };
      this.padPrev.set(pad.index, now);
      if (now.up && !prev.up) this.move(-1);
      if (now.down && !prev.down) this.move(1);
      if (now.a && !prev.a) this.activate();
      if (now.b && !prev.b) this.back();
    }
  }

  private move(d: number): void {
    const n = this.items().length;
    this.index = (this.index + d + n) % n;
    this.render();
  }

  private activate(): void {
    const it = this.items()[this.index];
    if (it && !it.disabled) it.act();
  }

  private back(): void {
    if (this.view === 'settings') {
      this.view = 'main';
      this.index = 0;
      this.render();
    }
  }

  private toggle(fn: () => void): void {
    fn();
    saveSettings(this.settings);
    this.render();
  }

  private items(): { label: string; hint?: string; disabled?: boolean; act: () => void }[] {
    if (this.view === 'settings') return this.settingsItems();
    const pads = connectedPads();
    const resume = this.resumable ? [{ label: '▶ Продовжити гру', act: () => (this.hide(), this.onResume()) }] : [];
    return [
      ...resume,
      { label: `Матч проти AI · ${AI_LEVELS[this.aiLevel].name}`, hint: 'AI грає без асистів, тими самими кнопками, що й ти', act: () => this.pick({ kind: 'match-ai', system: this.system, level: this.aiLevel }) },
      {
        label: `Складність AI: ${AI_LEVELS[this.aiLevel].name}`,
        hint: 'Реакція, точність таймінгу, швидкість, тактика',
        act: () => {
          const order: AiLevelId[] = ['easy', 'medium', 'hard'];
          this.aiLevel = order[(order.indexOf(this.aiLevel) + 1) % order.length];
          this.render();
        },
      },
      {
        label: 'Матч: 2 гравці',
        hint: pads.length ? `P1 — клавіатура${pads.length > 1 ? ' + геймпад 1' : ''}, P2 — геймпад ${pads.length > 1 ? 2 : 1}` : 'Підключи геймпад і натисни на ньому будь-яку кнопку',
        disabled: pads.length === 0,
        act: () => this.pick({ kind: 'match-2p', system: this.system, pads }),
      },
      {
        label: `AI проти AI · ${AI_LEVELS[this.aiLevelP1].name} vs ${AI_LEVELS[this.aiLevel].name}`,
        hint: 'Подивитися матч: знизу — «AI знизу», зверху — «Складність AI»',
        act: () => this.pick({ kind: 'ai-vs-ai', system: this.system, p1: this.aiLevelP1, p2: this.aiLevel }),
      },
      {
        label: `AI знизу: ${AI_LEVELS[this.aiLevelP1].name}`,
        hint: 'Рівень нижнього AI в режимі «AI проти AI»',
        act: () => {
          const order: AiLevelId[] = ['easy', 'medium', 'hard'];
          this.aiLevelP1 = order[(order.indexOf(this.aiLevelP1) + 1) % order.length];
          this.render();
        },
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
      {
        label: 'Налаштування',
        hint: 'Асисти для кожного гравця, керування P2, рендер гравців',
        act: () => {
          this.view = 'settings';
          this.index = 0;
          this.render();
        },
      },
    ];
  }

  private settingsItems(): { label: string; hint?: string; disabled?: boolean; act: () => void }[] {
    const on = (b: boolean) => (b ? 'увімк.' : 'вимк.');
    const rows = (p: 0 | 1) => {
      const s: PlayerSettings = this.settings.players[p];
      const tag = `P${p + 1}`;
      return [
        { label: `${tag}: асист таймінгу — ${on(s.autoTiming)}`, hint: 'Можна відпускати кнопку раніше — замах дочекається волана', act: () => this.toggle(() => (s.autoTiming = !s.autoTiming)) },
        { label: `${tag}: авто-повернення в центр — ${on(s.autoReturn)}`, act: () => this.toggle(() => (s.autoReturn = !s.autoReturn)) },
        p === 0 && touchControlsOn(this.settings)
          ? { label: `${tag}: авто split-step — завжди`, hint: 'На сенсорі немає кнопки split-step, тож він завжди автоматичний', disabled: true, act: () => {} }
          : { label: `${tag}: авто split-step — ${on(s.autoSplit)}`, hint: 'Split-step сам у момент удару суперника', act: () => this.toggle(() => (s.autoSplit = !s.autoSplit)) },
      ];
    };
    const touch = IS_TOUCH
      ? [
          {
            label: `Кнопки на екрані: ${on(this.settings.touchControls)}`,
            hint: connectedPads().length ? 'Зараз сховані: підключено геймпад' : 'Джойстик ліворуч, удари праворуч',
            act: () => this.toggle(() => (this.settings.touchControls = !this.settings.touchControls)),
          },
          {
            label: `Вібрація при ударі: ${on(this.settings.vibration)}`,
            hint: 'Працює на Android; iPhone не дає сайтам вібрувати',
            act: () => this.toggle(() => (this.settings.vibration = !this.settings.vibration)),
          },
        ]
      : [];
    const v2 = this.settings.renderer === 'v2';
    return [
      ...touch,
      {
        label: `Рендер гравців: ${v2 ? 'V2 (експеримент)' : 'класичний'}`,
        hint: !athleteRendering.v2Available
          ? 'V2 недоступний: браузер не підтримує WebGL2 — малюється класичний'
          : v2 ? 'Об\'ємні 3D-фігури з cel-тінями; важчий для відеокарти' : 'Натисни, щоб увімкнути експериментальний V2',
        act: () => this.toggle(() => {
          this.settings.renderer = v2 ? 'classic' : 'v2';
          athleteRendering.renderer = this.settings.renderer;
        }),
      },
      ...rows(0),
      ...rows(1),
      {
        label: `Керування P2: ${this.settings.p2Relative ? 'відносно гравця' : 'відносно екрана'}`,
        hint: this.settings.p2Relative ? 'Стік вгору — до сітки (як у P1)' : 'Стік вгору — вгору екрана (від камери)',
        act: () => this.toggle(() => (this.settings.p2Relative = !this.settings.p2Relative)),
      },
      { label: '← Назад', act: () => this.back() },
    ];
  }

  private pick(c: MenuChoice): void {
    this.hide();
    this.onPick(c);
  }

  show(resumable = false): void {
    this.open = true;
    this.resumable = resumable;
    this.index = 0;
    this.view = 'main';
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
        <h1>${this.view === 'settings' ? 'Налаштування' : 'Бадмінтон'}</h1>
        <ul>${items
          .map(
            (it, i) =>
              `<li data-i="${i}" class="${i === this.index ? 'sel' : ''} ${it.disabled ? 'off' : ''}"><div>${it.label}</div>${it.hint ? `<small>${it.hint}</small>` : ''}</li>`,
          )
          .join('')}</ul>
        <p class="foot"><kbd>W</kbd>/<kbd>S</kbd> або хрестовина — вибір · <kbd>Enter</kbd>/A — ок · <kbd>Backspace</kbd>/B — назад · <kbd>M</kbd>/Select — меню</p>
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
      this.activate();
      return true;
    } else if (e.code === 'Backspace' || e.code === 'Escape') {
      this.back();
      return true;
    } else return true;
    this.render();
    return true;
  }
}
