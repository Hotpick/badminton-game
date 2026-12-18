import { AI_LEVELS, AiLevelId } from '../ai/aiPlayer';
import { SCORING, ScoringSystem } from '../sim/rules';
import { athleteRendering } from '../render/athleteRendering';
import { IS_TOUCH, connectedPads, touchControlsOn } from './device';
import { PlayerSettings, Settings, loadSettings, saveSettings } from './settings';
import { LESSONS, type Lesson, isReady, lessonById, lessonsFor } from '../modes/lessons';
import { lessonProgress, loadProgress, nextLessonId, resetProgress, saveProgress } from './tutorialProgress';

export type MenuChoice =
  | { kind: 'match-ai'; system: ScoringSystem; level: AiLevelId }
  | { kind: 'ai-vs-ai'; system: ScoringSystem; p1: AiLevelId; p2: AiLevelId }
  | { kind: 'match-2p'; system: ScoringSystem; pads: number[] }
  | { kind: 'hit-drill' }
  | { kind: 'shot-lab' }
  | { kind: 'lesson'; lesson: number; practice: boolean };

export { connectedPads };

/** Екрани меню. Головний — лише вибір, куди йти; параметри — на екрані конкретного режиму. */
type Screen = 'main' | 'vs-ai' | 'two-p' | 'practice' | 'ai-vs-ai' | 'settings' | 'first-run' | 'tutorial' | 'lesson' | 'lesson-done' | 'ready' | 'reset';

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
  'first-run': 'Вперше граєш?',
  tutorial: 'Навчання',
  lesson: 'Урок',
  'lesson-done': 'Урок пройдено',
  ready: 'Можна грати',
  reset: 'Скинути прогрес?',
};

const STATUS_MARK = { new: '<span class="mark">·</span>', skipped: '<span class="mark warn">↷</span>', passed: '<span class="mark ok">✓</span>' };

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
  /** Прогрес навчання (S008); режим навчання пише в цей самий об'єкт. */
  readonly progress = loadProgress();
  /** Урок, відкритий на екрані «Урок» чи щойно пройдений. */
  private lessonId = 1;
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
          this.courtOption(),
          { kind: 'action', label: 'Почати матч', primary: true, focus: true, hint: 'AI грає без асистів, тими самими кнопками, що й ти', act: () => this.pick({ kind: 'match-ai', system: this.system, level: this.aiLevel }) },
          this.backItem(),
        ];
      case 'two-p': {
        const pads = connectedPads();
        return [
          this.scoringOption(),
          this.courtOption(),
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
          this.backItem(),
        ];
      case 'ai-vs-ai':
        return [
          this.levelOption('AI знизу', this.aiLevelP1, (l) => (this.aiLevelP1 = l)),
          this.levelOption('AI зверху', this.aiLevel, (l) => (this.aiLevel = l)),
          this.scoringOption(),
          this.courtOption(),
          { kind: 'action', label: 'Почати', primary: true, focus: true, act: () => this.pick({ kind: 'ai-vs-ai', system: this.system, p1: this.aiLevelP1, p2: this.aiLevel }) },
          this.backItem(),
        ];
      case 'settings':
        return this.settingsItems();
      case 'first-run':
        return [
          { kind: 'action', label: 'Навчання', primary: true, focus: true, hint: 'Короткі уроки: рух, удари, таймінг — і в матч', act: () => this.answerFirstRun('tutorial') },
          { kind: 'action', label: 'Одразу в гру', hint: 'Навчання завжди є в меню', act: () => this.answerFirstRun('play') },
        ];
      case 'tutorial':
        return this.tutorialItems();
      case 'lesson':
        return this.lessonItems();
      case 'lesson-done':
        return this.lessonDoneItems();
      case 'ready':
        return this.readyItems();
      case 'reset':
        return [
          { kind: 'action', label: 'Так, скинути', hint: 'Усі уроки знову стануть непройденими', act: () => { resetProgress(this.progress); saveProgress(this.progress); this.back(); } },
          { kind: 'action', label: '← Ні, назад', focus: true, act: () => this.back() },
        ];
    }
  }

  private title(screen: Screen): string {
    if (screen === 'lesson') return `Урок ${this.lessonId}`;
    if (screen === 'lesson-done' && this.lessonSkipped()) return 'Урок пропущено';
    return TITLES[screen];
  }

  // ---------- Навчання ----------

  private answerFirstRun(answer: 'tutorial' | 'play'): void {
    this.progress.firstRun = answer;
    saveProgress(this.progress);
    if (answer === 'tutorial') this.pick({ kind: 'lesson', lesson: LESSONS[0].id, practice: false });
    else this.openAt('main', []);
  }

  private lessonLabel(l: Lesson): string {
    return `${STATUS_MARK[lessonProgress(this.progress, l.id).status]} ${l.id}. ${l.name}`;
  }

  /** Уроки цього пристрою: на сенсорі без split-step (там він завжди автоматичний). */
  private lessons(): Lesson[] {
    return lessonsFor(touchControlsOn(this.settings));
  }

  private nextLesson(): Lesson | undefined {
    const id = nextLessonId(this.progress, this.lessons().map((l) => l.id));
    return id === null ? undefined : lessonById(id);
  }

  private tutorialItems(): Item[] {
    const next = this.nextLesson();
    const cont: Item = !next
      ? { kind: 'action', label: 'Курс пройдено', disabled: true, hint: 'Будь-який урок можна пройти ще раз', act: () => {} }
      : isReady(next)
        ? { kind: 'action', label: `Продовжити курс: Урок ${next.id} · ${next.name}`, primary: true, focus: true, hint: next.summary, act: () => this.pick({ kind: 'lesson', lesson: next.id, practice: false }) }
        : { kind: 'action', label: `Урок ${next.id} · ${next.name}`, disabled: true, hint: "З'явиться згодом", act: () => {} };
    const lesson = (l: Lesson): Item => ({
      kind: 'action',
      label: this.lessonLabel(l),
      sub: isReady(l),
      disabled: !isReady(l),
      hint: isReady(l) ? l.summary : "З'явиться згодом",
      act: () => {
        this.lessonId = l.id;
        this.go('lesson');
      },
    });
    return [
      cont,
      { kind: 'head', label: 'Основи' },
      ...this.lessons().filter((l) => l.group === 'basics').map(lesson),
      { kind: 'head', label: 'Просунуті' },
      ...this.lessons().filter((l) => l.group === 'advanced').map(lesson),
      { kind: 'action', label: 'Скинути прогрес', sub: true, hint: 'Почати курс спочатку', act: () => this.go('reset') },
      this.backItem(),
    ];
  }

  private lessonItems(): Item[] {
    const l = lessonById(this.lessonId)!;
    const p = lessonProgress(this.progress, l.id);
    const best = p.best.length
      ? ` Найкраще: ${p.best.map((n, i) => `крок ${i + 1} — ${n ?? '—'} спроб`).join(', ')}.`
      : '';
    const status = { new: 'Ще не пройдено.', skipped: 'Пропущено.', passed: 'Пройдено.' }[p.status];
    return [
      { kind: 'head', label: l.name },
      { kind: 'action', label: 'Урок', primary: true, focus: true, hint: `${l.summary} ${status}${best}`, act: () => this.pick({ kind: 'lesson', lesson: l.id, practice: false }) },
      { kind: 'action', label: 'Практика', hint: 'Без умов: робот подає, ти тренуєшся, видно статистику', act: () => this.pick({ kind: 'lesson', lesson: l.id, practice: true }) },
      this.backItem(),
    ];
  }

  private lessonSkipped(): boolean {
    return lessonProgress(this.progress, this.lessonId).status === 'skipped';
  }

  private lessonDoneItems(): Item[] {
    const l = lessonById(this.lessonId)!;
    const next = this.nextLesson();
    return [
      { kind: 'head', label: `${l.id}. ${l.name} ${this.lessonSkipped() ? '↷' : '✓'}` },
      ...(next && isReady(next)
        ? [{ kind: 'action' as const, label: `Далі: Урок ${next.id} · ${next.name}`, primary: true, focus: true, hint: next.summary, act: () => this.pick({ kind: 'lesson', lesson: next.id, practice: false }) }]
        : []),
      { kind: 'action', label: 'Ще раз', hint: 'Пройти цей урок знову', act: () => this.pick({ kind: 'lesson', lesson: l.id, practice: false }) },
      { kind: 'action', label: 'Практика', hint: 'Без умов: робот подає, ти тренуєшся, видно статистику', act: () => this.pick({ kind: 'lesson', lesson: l.id, practice: true }) },
      { kind: 'action', label: 'До списку уроків', act: () => this.openAt('tutorial', [{ screen: 'main', index: 0 }]) },
    ];
  }

  /** Після основ (S008 §2.8): пропозиція першого матчу — один раз. */
  private readyItems(): Item[] {
    const next = this.nextLesson();
    return [
      { kind: 'head', label: 'Ти знаєш достатньо, щоб грати' },
      { kind: 'action', label: 'Матч проти AI (легкий)', primary: true, focus: true, hint: 'Три гейми до 15 проти найслабшого суперника', act: () => this.pick({ kind: 'match-ai', system: SCORING['3x15'], level: 'easy' }) },
      next && next.group === 'advanced'
        ? { kind: 'action', label: `Далі: просунуті уроки (${next.id}. ${next.name})`, disabled: !isReady(next), hint: isReady(next) ? next.summary : "З'явиться згодом", act: () => this.pick({ kind: 'lesson', lesson: next.id, practice: false }) }
        : { kind: 'action', label: 'Далі: просунуті уроки', disabled: true, hint: 'Спершу дороби основи', act: () => {} },
      { kind: 'action', label: 'До списку уроків', act: () => this.openAt('tutorial', [{ screen: 'main', index: 0 }]) },
    ];
  }

  /** Відкрити меню на екрані `screen`; `stack` — куди веде «Назад». */
  private openAt(screen: Screen, stack: { screen: Screen; index: number }[], resumable = this.resumable): void {
    this.open = true;
    this.resumable = resumable;
    this.screen = screen;
    this.stack = stack;
    this.index = this.firstFocus();
    this.render();
    this.el.classList.add('show');
  }

  /** Перший запуск: «Вперше граєш?». Повертає false, якщо вже питали. */
  showFirstRun(): boolean {
    if (this.progress.firstRun !== null) return false;
    this.openAt('first-run', [], false);
    return true;
  }

  /** Список уроків (з паузи посеред уроку — `resumable`). */
  showTutorial(resumable = false): void {
    this.openAt('tutorial', [{ screen: 'main', index: 0 }], resumable);
  }

  /** Урок щойно пройдено: що далі. */
  showLessonDone(id: number): void {
    this.lessonId = id;
    const basics = LESSONS.filter((l) => l.group === 'basics');
    // Останній урок основ уперше — один раз запропонувати матч (S008 §2.8).
    if (id === basics[basics.length - 1].id && !this.progress.matchOffered) {
      this.progress.matchOffered = true;
      saveProgress(this.progress);
      this.openAt('ready', [{ screen: 'main', index: 0 }, { screen: 'tutorial', index: 0 }], false);
      return;
    }
    this.openAt('lesson-done', [{ screen: 'main', index: 0 }, { screen: 'tutorial', index: 0 }], false);
  }

  private mainItems(): Item[] {
    const pads = connectedPads();
    const resume: Item[] = this.resumable ? [{ kind: 'action', label: 'Продовжити гру', primary: true, act: () => this.resume() }] : [];
    return [
      ...resume,
      { kind: 'action', label: 'Навчання', sub: true, hint: 'Уроки для новачків і практика окремих механік', act: () => this.go('tutorial') },
      { kind: 'action', label: 'Матч проти AI', sub: true, hint: `Суперник і рахунок — на наступному екрані`, act: () => this.go('vs-ai') },
      {
        kind: 'action',
        label: 'Двоє гравців',
        sub: true,
        hint: pads.length ? 'Другий гравець — на геймпаді' : 'Потрібен геймпад: підключи його й натисни будь-яку кнопку',
        disabled: pads.length === 0,
        act: () => this.go('two-p'),
      },
      { kind: 'action', label: 'AI проти AI', sub: true, hint: 'Матч двох AI — подивитися, як грають рівні', act: () => this.go('ai-vs-ai') },
      { kind: 'action', label: 'Практика', sub: true, hint: 'Тренування ударів і лабораторія', act: () => this.go('practice') },
      { kind: 'action', label: 'Налаштування', sub: true, hint: 'Матч, асисти, керування й графіка', act: () => this.go('settings') },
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

  private courtOption(): Item {
    const evening = this.settings.matchCourt === 'evening';
    return {
      kind: 'option',
      label: 'Корт',
      value: evening ? 'Вечірній (V2)' : 'Турнірний',
      hint: evening ? 'Вечірнє освітлення й рендер V2. Без WebGL2 працює класичний рендер.' : 'Стандартний турнірний зал',
      step: () => this.toggle(() => { this.settings.matchCourt = evening ? 'standard' : 'evening'; }),
    };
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
      { kind: 'head', label: 'Матч' },
      flip('Витривалість', () => this.settings.stamina, (b) => (this.settings.stamina = b), 'Розбіг і стрибковий смеш підвищують витрати. Запас видно біля рахунку.'),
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
    this.openAt('main', [], resumable);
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
        <h1>${this.stack.length ? `<span class="crumb">${this.title(this.stack[this.stack.length - 1].screen)} ›</span> ` : ''}${this.title(this.screen)}</h1>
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
