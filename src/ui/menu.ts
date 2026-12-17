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

/** Екрани меню. Головний — лише вибір, куди йти; параметри — на екрані конкретного режиму. */
type Screen = 'main' | 'vs-ai' | 'two-p' | 'practice' | 'ai-vs-ai' | 'settings';

type Item =
  /** Підзаголовок групи — не вибирається. */
  | { kind: 'head'; label: string }
  /** Дія або перехід на інший екран (`sub` — малює ›). */
  | { kind: 'action'; label: string; hint?: string; disabled?: boolean; primary?: boolean; sub?: boolean; focus?: boolean; act: () => void }
  /** Параметр зі значенням: ◀ значення ▶, ←/→ або Enter змінюють. */
  | { kind: 'option'; label: string; value: string; hint?: string; disabled?: boolean; step: (d: 1 | -1) => void };

const LEVELS: AiLevelId[] = ['easy', 'medium', 'hard'];
const SYSTEMS: ScoringSystem[] = [SCORING['3x15'], SCORING['3x21']];

const TITLES: Record<Screen, string> = {
  main: 'Бадмінтон',
  'vs-ai': 'Матч проти AI',
  'two-p': 'Двоє гравців',
  practice: 'Практика',
  'ai-vs-ai': 'AI проти AI',
  settings: 'Налаштування',
};

function cycle<T>(list: readonly T[], cur: T, d: 1 | -1): T {
  return list[(list.indexOf(cur) + d + list.length) % list.length];
}

const selectable = (it: Item | undefined): boolean => !!it && it.kind !== 'head';

/**
 * Головне меню (HTML поверх корту).
 * Навігація: мишка/дотик, W/S/↑/↓ — вибір, A/D/←/→ — змінити значення, Enter — ок, Esc/Backspace — назад.
 */
export class Menu {
  private readonly el: HTMLDivElement;
  private system: ScoringSystem = SCORING['3x15'];
  private aiLevel: AiLevelId = 'medium';
  private aiLevelP1: AiLevelId = 'hard';
  private index = 0;
  private screen: Screen = 'main';
  /** Звідки прийшли: екран і вибраний на ньому рядок — щоб «Назад» повертав туди ж. */
  private stack: { screen: Screen; index: number }[] = [];
  readonly settings: Settings = loadSettings();
  open = false;
  /** Меню відкрито посеред гри — є куди повертатися (на телефоні немає клавіші M). */
  private resumable = false;
  private padPrev = new Map<number, { up: boolean; down: boolean; left: boolean; right: boolean; a: boolean; b: boolean }>();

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

  /** Навігація геймпадом: хрестовина/стік — вибір і значення, A — ок, B — назад. */
  private pollPads(): void {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      const now = {
        up: !!pad.buttons[12]?.pressed || ay < -0.6,
        down: !!pad.buttons[13]?.pressed || ay > 0.6,
        left: !!pad.buttons[14]?.pressed || ax < -0.6,
        right: !!pad.buttons[15]?.pressed || ax > 0.6,
        a: !!pad.buttons[0]?.pressed,
        b: !!pad.buttons[1]?.pressed,
      };
      const prev = this.padPrev.get(pad.index) ?? { up: false, down: false, left: false, right: false, a: false, b: false };
      this.padPrev.set(pad.index, now);
      if (now.up && !prev.up) this.move(-1);
      if (now.down && !prev.down) this.move(1);
      if (now.left && !prev.left) this.step(-1);
      if (now.right && !prev.right) this.step(1);
      if (now.a && !prev.a) this.activate();
      if (now.b && !prev.b) this.back();
    }
  }

  // ---------- Навігація ----------

  private move(d: 1 | -1): void {
    const items = this.items();
    let i = this.index;
    for (let n = 0; n < items.length; n++) {
      i = (i + d + items.length) % items.length;
      if (selectable(items[i])) break;
    }
    this.index = i;
    this.render();
  }

  private step(d: 1 | -1): void {
    const it = this.items()[this.index];
    if (it?.kind === 'option' && !it.disabled) {
      it.step(d);
      this.render();
    }
  }

  private activate(): void {
    const it = this.items()[this.index];
    if (!it || it.kind === 'head' || it.disabled) return;
    if (it.kind === 'option') this.step(1);
    else it.act();
  }

  private go(screen: Screen): void {
    this.stack.push({ screen: this.screen, index: this.index });
    this.screen = screen;
    this.index = this.firstFocus();
    this.render();
  }

  private back(): void {
    const prev = this.stack.pop();
    if (prev) {
      this.screen = prev.screen;
      this.index = prev.index;
      this.render();
    } else if (this.resumable) this.resume();
  }

  private resume(): void {
    this.hide();
    this.onResume();
  }

  /** Куди ставити курсор на новому екрані: на позначений пункт (кнопку «Почати»), інакше на перший доступний. */
  private firstFocus(): number {
    const items = this.items();
    const f = items.findIndex((it) => it.kind === 'action' && it.focus && !it.disabled);
    if (f >= 0) return f;
    const s = items.findIndex((it) => selectable(it) && !(it.kind !== 'head' && it.disabled));
    return Math.max(0, s >= 0 ? s : items.findIndex(selectable));
  }

  private toggle(fn: () => void): void {
    fn();
    saveSettings(this.settings);
  }

  // ---------- Екрани ----------

  private items(): Item[] {
    switch (this.screen) {
      case 'main':
        return this.mainItems();
      case 'vs-ai':
        return [
          this.levelOption('Суперник', this.aiLevel, (l) => (this.aiLevel = l)),
          this.scoringOption(),
          { kind: 'action', label: 'Почати матч', primary: true, focus: true, hint: 'AI грає без асистів, тими самими кнопками, що й ти', act: () => this.pick({ kind: 'match-ai', system: this.system, level: this.aiLevel }) },
          this.backItem(),
        ];
      case 'two-p': {
        const pads = connectedPads();
        return [
          this.scoringOption(),
          {
            kind: 'action',
            label: 'Почати матч',
            primary: true,
            focus: true,
            hint: pads.length ? `P1 — клавіатура${pads.length > 1 ? ' + геймпад 1' : ''}, P2 — геймпад ${pads.length > 1 ? 2 : 1}` : 'Підключи геймпад і натисни на ньому будь-яку кнопку',
            disabled: pads.length === 0,
            act: () => this.pick({ kind: 'match-2p', system: this.system, pads }),
          },
          this.backItem(),
        ];
      }
      case 'practice':
        return [
          { kind: 'action', label: 'Тренування ударів', hint: 'Робот подає — ти повертаєш', act: () => this.pick({ kind: 'hit-drill' }) },
          { kind: 'action', label: 'Лабораторія ударів', hint: 'Фізика польоту волана: будь-який удар з будь-якої точки', act: () => this.pick({ kind: 'shot-lab' }) },
          { kind: 'action', label: 'Дивитися AI проти AI', sub: true, hint: 'Матч двох AI — подивитися, як грають рівні', act: () => this.go('ai-vs-ai') },
          this.backItem(),
        ];
      case 'ai-vs-ai':
        return [
          this.levelOption('AI знизу', this.aiLevelP1, (l) => (this.aiLevelP1 = l)),
          this.levelOption('AI зверху', this.aiLevel, (l) => (this.aiLevel = l)),
          this.scoringOption(),
          { kind: 'action', label: 'Почати', primary: true, focus: true, act: () => this.pick({ kind: 'ai-vs-ai', system: this.system, p1: this.aiLevelP1, p2: this.aiLevel }) },
          this.backItem(),
        ];
      case 'settings':
        return this.settingsItems();
    }
  }

  private mainItems(): Item[] {
    const pads = connectedPads();
    const resume: Item[] = this.resumable ? [{ kind: 'action', label: 'Продовжити гру', primary: true, act: () => this.resume() }] : [];
    return [
      ...resume,
      { kind: 'action', label: 'Матч проти AI', sub: true, hint: `Суперник і рахунок — на наступному екрані`, act: () => this.go('vs-ai') },
      {
        kind: 'action',
        label: 'Двоє гравців',
        sub: true,
        hint: pads.length ? 'Другий гравець — на геймпаді' : 'Потрібен геймпад: підключи його й натисни будь-яку кнопку',
        disabled: pads.length === 0,
        act: () => this.go('two-p'),
      },
      { kind: 'action', label: 'Практика', sub: true, hint: 'Тренування ударів, лабораторія, AI проти AI', act: () => this.go('practice') },
      { kind: 'action', label: 'Налаштування', sub: true, hint: 'Асисти для кожного гравця, керування, графіка', act: () => this.go('settings') },
    ];
  }

  private levelOption(label: string, cur: AiLevelId, set: (l: AiLevelId) => void): Item {
    return { kind: 'option', label, value: AI_LEVELS[cur].name, hint: 'Реакція, точність таймінгу, швидкість, тактика', step: (d) => set(cycle(LEVELS, cur, d)) };
  }

  private scoringOption(): Item {
    return {
      kind: 'option',
      label: 'Рахунок',
      value: this.system.name,
      hint: this.system.id === '3x15' ? 'Три гейми до 15 — новий формат BWF' : 'Три гейми до 21 — класичний формат',
      step: (d) => (this.system = cycle(SYSTEMS, this.system, d)),
    };
  }

  private backItem(): Item {
    return { kind: 'action', label: '← Назад', act: () => this.back() };
  }

  private settingsItems(): Item[] {
    const on = (b: boolean) => (b ? 'увімк.' : 'вимк.');
    const flip = (label: string, get: () => boolean, set: (b: boolean) => void, hint?: string): Item => ({
      kind: 'option',
      label,
      value: on(get()),
      hint,
      step: () => this.toggle(() => set(!get())),
    });
    const player = (p: 0 | 1): Item[] => {
      const s: PlayerSettings = this.settings.players[p];
      return [
        { kind: 'head', label: `Гравець ${p + 1}` },
        flip('Асист таймінгу', () => s.autoTiming, (b) => (s.autoTiming = b), 'Можна відпускати кнопку раніше — замах дочекається волана'),
        flip('Повернення в центр', () => s.autoReturn, (b) => (s.autoReturn = b), 'Без вводу гравець сам іде на базову позицію'),
        p === 0 && touchControlsOn(this.settings)
          ? { kind: 'option', label: 'Авто split-step', value: 'завжди', disabled: true, hint: 'На сенсорі немає кнопки split-step, тож він завжди автоматичний', step: () => {} }
          : flip('Авто split-step', () => s.autoSplit, (b) => (s.autoSplit = b), 'Split-step сам у момент удару суперника'),
      ];
    };
    const v2 = this.settings.renderer === 'v2';
    return [
      ...player(0),
      ...player(1),
      {
        kind: 'option',
        label: 'Керування',
        value: this.settings.p2Relative ? 'від гравця' : 'від екрана',
        hint: this.settings.p2Relative ? 'Стік вгору — до сітки (як у P1)' : 'Стік вгору — вгору екрана (від камери)',
        step: () => this.toggle(() => (this.settings.p2Relative = !this.settings.p2Relative)),
      },
      { kind: 'head', label: IS_TOUCH ? 'Екран і графіка' : 'Графіка' },
      ...(IS_TOUCH
        ? [
            flip('Кнопки на екрані', () => this.settings.touchControls, (b) => (this.settings.touchControls = b), connectedPads().length ? 'Зараз сховані: підключено геймпад' : 'Джойстик ліворуч, удари праворуч'),
            flip('Вібрація при ударі', () => this.settings.vibration, (b) => (this.settings.vibration = b), 'Працює на Android; iPhone не дає сайтам вібрувати'),
          ]
        : []),
      {
        kind: 'option',
        label: 'Рендер гравців',
        value: v2 ? 'V2 (експеримент)' : 'класичний',
        hint: !athleteRendering.v2Available
          ? 'V2 недоступний: браузер не підтримує WebGL2 — малюється класичний'
          : v2 ? 'Об\'ємні 3D-фігури з cel-тінями; важчий для відеокарти' : 'Класичні піксельні фігури',
        step: () =>
          this.toggle(() => {
            this.settings.renderer = v2 ? 'classic' : 'v2';
            athleteRendering.renderer = this.settings.renderer;
          }),
      },
      this.backItem(),
    ];
  }

  private pick(c: MenuChoice): void {
    this.hide();
    this.onPick(c);
  }

  show(resumable = false): void {
    this.open = true;
    this.resumable = resumable;
    this.screen = 'main';
    this.stack = [];
    this.index = this.firstFocus();
    this.render();
    this.el.classList.add('show');
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('show');
  }

  // ---------- Малювання ----------

  private render(): void {
    const items = this.items();
    if (!selectable(items[this.index])) this.index = this.firstFocus();
    const row = (it: Item, i: number): string => {
      if (it.kind === 'head') return `<li class="head">${it.label}</li>`;
      const cls = [i === this.index && 'sel', it.disabled && 'off', it.kind === 'action' && it.primary && 'primary'].filter(Boolean).join(' ');
      const right =
        it.kind === 'option'
          ? `<span class="val"><b class="arr" data-d="-1">◀</b><span>${it.value}</span><b class="arr" data-d="1">▶</b></span>`
          : it.sub
            ? '<span class="chev">›</span>'
            : '';
      // Причину, чому пункт недоступний, видно одразу, а не лише при наведенні.
      const note = it.disabled && it.hint ? `<small>${it.hint}</small>` : '';
      return `<li data-i="${i}" class="${cls}"><div class="lbl">${it.label}${note}</div>${right}</li>`;
    };
    const sel = items[this.index];
    const desc = sel && sel.kind !== 'head' && !sel.disabled ? (sel.hint ?? '') : '';
    this.el.innerHTML = `
      <div class="card">
        <h1>${this.stack.length ? `<span class="crumb">${TITLES[this.stack[this.stack.length - 1].screen]} ›</span> ` : ''}${TITLES[this.screen]}</h1>
        <ul>${items.map(row).join('')}</ul>
        <p class="desc">${desc}</p>
        <p class="foot"><kbd>↑</kbd><kbd>↓</kbd> вибір · <kbd>←</kbd><kbd>→</kbd> змінити · <kbd>Enter</kbd>/A — ок · <kbd>Esc</kbd>/B — назад</p>
      </div>`;
    this.el.querySelectorAll<HTMLLIElement>('li[data-i]').forEach((li) => {
      const i = Number(li.dataset.i);
      li.addEventListener('mouseenter', () => {
        if (IS_TOUCH || this.index === i) return;
        this.index = i;
        this.render();
      });
      li.addEventListener('click', (e) => {
        const it = items[i];
        if (it.kind === 'head') return;
        this.index = i;
        if (it.disabled) return this.render();
        if (it.kind === 'option') {
          const d = (e.target as HTMLElement).closest<HTMLElement>('.arr')?.dataset.d === '-1' ? -1 : 1;
          it.step(d);
          this.render();
        } else it.act();
      });
    });
  }

  /** true — клавішу оброблено меню. */
  onKey(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.move(-1);
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.move(1);
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.step(-1);
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.step(1);
        break;
      case 'Enter':
      case 'Space':
        this.activate();
        break;
      case 'Backspace':
      case 'Escape':
        this.back();
        break;
    }
    return true;
  }
}
