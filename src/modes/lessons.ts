/**
 * Уроки навчання (S008): що показати, що подавати і що вважати вдалою спробою.
 * Без PixiJS — логіку перевіряють тести, а малює `tutorial.ts`.
 */
import type { PlayerSettings } from '../ui/settings';
import type { TimingGrade } from '../sim/shots';
import type { SplitGrade } from '../sim/player';
import type { Feed } from './drillFeeds';

/** Кнопка в тексті підказки: `[high]` → J / A / «Високий» залежно від пристрою. */
export type Btn = 'move' | 'high' | 'soft' | 'power' | 'flat' | 'slice' | 'deceive' | 'split' | 'jump';
export type Device = 'kb' | 'pad' | 'touch';

const BUTTONS: Record<Btn, Record<Device, string>> = {
  move: { kb: 'WASD', pad: 'лівий стік', touch: 'джойстик' },
  high: { kb: 'J', pad: 'A', touch: 'Високий' },
  soft: { kb: 'K', pad: 'B', touch: "М'який" },
  power: { kb: 'L', pad: 'X', touch: 'Сильний' },
  flat: { kb: 'I', pad: 'Y', touch: 'Плаский' },
  slice: { kb: 'U', pad: 'LB', touch: 'Slice' },
  deceive: { kb: 'O', pad: 'RB', touch: 'Обман' },
  split: { kb: 'Space', pad: 'RT', touch: 'Split-step' },
  jump: { kb: 'Shift', pad: 'LT', touch: 'Стрибок' },
};

/** Підставити в текст кнопки пристрою; `wrap` обгортає назву кнопки (напр. у <kbd>). */
export function withButtons(text: string, device: Device, wrap: (b: string) => string = (b) => b): string {
  return text.replace(/\[(\w+)\]/g, (m, k: string) => (k in BUTTONS ? wrap(BUTTONS[k as Btn][device]) : m));
}

/** Одна спроба з подачею робота — те, що бачить `HitDrill` після приземлення. */
export interface ShotAttempt {
  outcome: 'in' | 'out' | 'net' | 'missed' | 'whiff';
  timing: TimingGrade | null;
  power: number | null;
  split: SplitGrade;
}

export interface LessonStep {
  /** Підказка; кнопки — як `[high]`. */
  hint: string;
  /** Що подає робот; null — не подає (урок руху). */
  feeds: Feed[] | null;
  /** Позначки на підлозі, до яких треба добігти й повернутися на базу (урок руху). */
  markers?: { x: number; y: number }[];
  /** Вдала спроба з подачею. Для кроку з позначками вдала — кожна позначка й повернення. */
  judge?: (a: ShotAttempt) => boolean;
  /** Скільки вдалих треба; `of` — серед скількох останніх спроб (без `of` — усього). */
  need: number;
  of?: number;
  /** Що рахує лічильник: «Good+», «сила 80%+». */
  goal: string;
}

export type LessonAssists = Pick<PlayerSettings, 'autoTiming' | 'autoReturn' | 'autoSplit'>;

export interface Lesson {
  id: number;
  name: string;
  group: 'basics' | 'advanced';
  /** Що це за механіка, 1–2 рядки (картка уроку). */
  summary: string;
  /** Асисти на час уроку (S008-I2: збережені налаштування не змінюються). */
  assists: LessonAssists;
  steps: LessonStep[];
}

const GOOD: TimingGrade[] = ['perfect', 'good'];

// Авто-повернення в навчанні вимкнене завжди: повертатися на базу гравець вчиться сам.
const BASICS: LessonAssists = { autoTiming: false, autoReturn: false, autoSplit: true };
const ADVANCED: LessonAssists = { autoTiming: false, autoReturn: false, autoSplit: false };

/** Позначки уроку руху: усі чотири кути своєї половини, навхрест. */
const MOVE_MARKERS = [
  { x: -1.9, y: 1.7 },
  { x: 1.9, y: 5.6 },
  { x: 1.9, y: 1.7 },
  { x: -1.9, y: 5.6 },
];

export const LESSONS: Lesson[] = [
  {
    id: 1,
    name: 'Рух',
    group: 'basics',
    summary: 'Як бігати кортом і чому після кожного удару повертаються на базу.',
    assists: BASICS,
    steps: [
      {
        hint: '[move] — бігти. Добіжи до світлої позначки, потім повернись у кільце бази.',
        feeds: null,
        markers: MOVE_MARKERS,
        need: 4,
        goal: 'позначки',
      },
    ],
  },
  {
    id: 2,
    name: 'Замах і таймінг',
    group: 'basics',
    summary: 'Утримання кнопки — сила, відпуск — удар. Коли відпустити, вирішує таймінг.',
    assists: BASICS,
    steps: [
      {
        hint: '[move] — біжи по діагоналі в задній кут. Зупинись у кільці. Затисни [high] на 0,5 с для 100% сили й відпусти на нулі. Повернись на базу.',
        feeds: ['clear-def'],
        judge: (a) => (a.power ?? 0) >= 0.8,
        need: 3,
        goal: 'сила 80%+',
      },
      {
        hint: 'Вийди в кільце й зупинись. Тримай [high] від 0,5 с. Відпусти на нулі, коли волан ще високо й трохи попереду. Perfect — у межах 35 мс. Early — зачекай довше, Late — відпусти раніше.',
        feeds: ['clear-def'],
        judge: (a) => a.timing !== null && GOOD.includes(a.timing),
        need: 5,
        of: 8,
        goal: 'Good+',
      },
    ],
  },
  { id: 3, name: 'Родини ударів', group: 'basics', summary: 'Чотири кнопки — чотири родини; висота волана обирає сам удар.', assists: BASICS, steps: [] },
  { id: 4, name: 'Приціл', group: 'basics', summary: 'Напрямок у момент удару — убік, глибше чи коротше.', assists: BASICS, steps: [] },
  { id: 5, name: 'Подача й прийом', group: 'basics', summary: 'Висока й коротка подача в правильне поле; прийом подачі.', assists: BASICS, steps: [] },
  { id: 6, name: 'Split-step', group: 'advanced', summary: 'Стрибок у момент удару суперника — і перший крок швидший.', assists: ADVANCED, steps: [] },
  { id: 7, name: 'Досяжність', group: 'advanced', summary: 'Випад до далекого волана і jump smash.', assists: ADVANCED, steps: [] },
  { id: 8, name: 'Захист', group: 'advanced', summary: 'Під смешем: блок, контрдрайв, лифт.', assists: ADVANCED, steps: [] },
  { id: 9, name: 'Slice й обман', group: 'advanced', summary: 'Slice-дроп і затримка контакту.', assists: ADVANCED, steps: [] },
  { id: 10, name: 'Позиційна гра', group: 'advanced', summary: 'Повертайся на базу — і встигатимеш до кожного волана.', assists: ADVANCED, steps: [] },
  { id: 11, name: 'Фінал', group: 'advanced', summary: 'Справжній розіграш проти найслабшого AI.', assists: { autoTiming: false, autoReturn: false, autoSplit: false }, steps: [] },
];

/** Урок уже зроблено (є кроки). Решта — «з'явиться згодом». */
export const isReady = (l: Lesson): boolean => l.steps.length > 0;

export const lessonById = (id: number): Lesson | undefined => LESSONS.find((l) => l.id === id);

/**
 * Асисти, з якими йде урок. Нова копія: налаштування гравця не чіпаємо (S008-I2).
 * На сенсорі немає кнопки split-step, тож він там завжди автоматичний.
 */
export function lessonAssists(lesson: Lesson, touch: boolean): LessonAssists {
  return { ...lesson.assists, autoSplit: touch || lesson.assists.autoSplit };
}

export type RecordResult = 'ignored' | 'counted' | 'step-done' | 'lesson-done';

/**
 * Хід уроку чи практики: кроки, лічильник, статистика.
 * Урок: крок завершується, коли виконано умову. Практика: умов немає, крок перемикає гравець.
 */
export class LessonRun {
  stepIndex = 0;
  done = false;
  /** Результати останніх спроб кроку (для «5 із 8») і їх загальна кількість. */
  private recent: boolean[] = [];
  attempts = 0;
  successes = 0;
  streak = 0;
  bestStreak = 0;
  inCourt = 0;
  shots = 0;
  /** Скільки спроб пішло на кожен пройдений крок (найкращий результат — найменше). */
  readonly finished: number[] = [];

  constructor(
    readonly lesson: Lesson,
    readonly practice: boolean,
  ) {}

  get step(): LessonStep {
    return this.lesson.steps[this.stepIndex];
  }

  /** Скільки вдалих зараз зараховано до умови кроку. */
  get have(): number {
    return this.recent.filter(Boolean).length;
  }

  /** Записати спробу. `slow` — повільний режим чи демонстрація: не зараховується (S008-I3). */
  record(ok: boolean, opts: { slow: boolean; inCourt?: boolean }): RecordResult {
    if (this.done || opts.slow) return 'ignored';
    this.attempts++;
    if (opts.inCourt !== undefined) {
      this.shots++;
      if (opts.inCourt) this.inCourt++;
    }
    if (ok) {
      this.successes++;
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
    } else this.streak = 0;
    this.recent.push(ok);
    const of = this.step.of;
    if (of && this.recent.length > of) this.recent.shift();
    if (this.practice || this.have < this.step.need) return 'counted';
    this.finished[this.stepIndex] = this.attempts;
    if (this.stepIndex + 1 < this.lesson.steps.length) {
      this.goTo(this.stepIndex + 1);
      return 'step-done';
    }
    this.done = true;
    return 'lesson-done';
  }

  /** Оцінити спробу з подачею за умовою кроку. */
  judge(a: ShotAttempt): boolean {
    return this.step.judge?.(a) ?? false;
  }

  goTo(i: number): void {
    this.stepIndex = (i + this.lesson.steps.length) % this.lesson.steps.length;
    this.resetCounters();
  }

  restartStep(): void {
    this.resetCounters();
  }

  private resetCounters(): void {
    this.recent = [];
    this.attempts = this.successes = this.streak = this.bestStreak = this.inCourt = this.shots = 0;
  }
}
