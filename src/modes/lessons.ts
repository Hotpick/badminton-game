/**
 * Уроки навчання (S008): що показати, що подавати і що вважати вдалою спробою.
 * Без PixiJS — логіку перевіряють тести, а малює `tutorial.ts`.
 */
import type { PlayerSettings } from '../ui/settings';
import type { ShotType, TimingGrade } from '../sim/shots';
import type { SplitGrade } from '../sim/player';
import type { ShotFamily } from '../input/types';
import { COURT } from '../sim/constants';
import { type Box, inBox, serviceBox } from '../sim/rules';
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
  /** Кнопка, якою бив гравець; null — не влучив по волану. */
  family: ShotFamily | null;
  /** Де впав волан. */
  landing: { x: number; y: number } | null;
  /** Який удар вийшов; null — не влучив по волану. */
  shot: ShotType | null;
  /** Удар з випаду. */
  lunged: boolean;
  /** Удар з обманом (затримка контакту). */
  deceived: boolean;
  /** Гравець устиг підготуватися (без «не встиг»); false — не влучив по волану. */
  ready: boolean;
}

/** Типова помилка спроби — під неї точна підказка (S008 §4). */
export type ErrorKind = 'missed' | 'whiff' | 'early' | 'late' | 'rushed' | 'out' | 'net';

export const TIPS: Record<ErrorKind, string> = {
  early: 'Зарано: дай волану долетіти.',
  late: 'Запізно: відпускай раніше.',
  rushed: 'Повертайся на базу одразу після удару.',
  out: 'Аут: менше сили або ближчий приціл.',
  net: 'Сітка: бий вище або [high].',
  missed: 'Рушай раніше; split-step допомагає.',
  whiff: 'Стань так, щоб волан був збоку від тебе, а не над головою.',
};

/** На сенсорі split-step автоматичний — порада про рух інша. */
const TOUCH_TIPS: Partial<Record<ErrorKind, string>> = {
  missed: 'Рушай раніше: тягни джойстик, щойно робот б\'є по волану.',
};

export const tipText = (e: ErrorKind, device: Device): string => (device === 'touch' && TOUCH_TIPS[e]) || TIPS[e];

/** Підказка кроку для пристрою (кнопки ще не підставлено). */
export const hintFor = (s: LessonStep, device: Device): string => (device === 'touch' && s.touchHint) || s.hint;

/** Екранні кнопки кроку (сенсор): що підсвітити і чи кроку потрібен джойстик. */
export function touchCues(s: LessonStep): { acts: ('high' | 'soft' | 'power' | 'flat' | 'explosive')[]; stick: boolean } {
  const used = new Set([...hintFor(s, 'touch').matchAll(/\[(\w+)\]/g)].map((m) => m[1]));
  const acts = (['high', 'soft', 'power', 'flat'] as const).filter((f) => used.has(f));
  return { acts: used.has('jump') ? [...acts, 'explosive'] : [...acts], stick: used.has('move') || !!s.markers };
}

/** Що саме пішло не так. Спершу — чи влучив, потім таймінг, готовність і куди впав. */
export function errorOf(a: ShotAttempt): ErrorKind | null {
  if (a.outcome === 'missed' || a.outcome === 'whiff') return a.outcome;
  if (a.timing === 'early' || a.timing === 'late') return a.timing;
  if (!a.ready) return 'rushed';
  if (a.outcome === 'out' || a.outcome === 'net') return a.outcome;
  return null;
}

/** Точна підказка — після стількох однакових помилок поспіль. «Пропустити» — після стількох спроб чи секунд. */
export const TIP_AFTER = 3;
export const SKIP_AFTER = { attempts: 20, seconds: 180 };

/** Що показ ШІ має зробити на цьому кроці: яку кнопку натиснути, чи стрибати. */
export interface DemoForce {
  family?: ShotFamily;
  jump?: boolean;
  slice?: boolean;
  deceive?: boolean;
}

export interface LessonStep {
  /** Підказка; кнопки — як `[high]`. */
  hint: string;
  /** Підказка для сенсора, де жест інший, ніж кнопка (джойстик, приціл двома пальцями). */
  touchHint?: string;
  /** Що подає робот; null — не подає (урок руху); 'serve' — подає сам гравець. */
  feeds: Feed[] | 'serve' | null;
  /** Позначки на підлозі, до яких треба добігти й повернутися на базу (урок руху). */
  markers?: { x: number; y: number }[];
  /** Зона на підлозі суперника, куди треба влучити (підсвічується). */
  zone?: Box;
  /** Показ ШІ (S008 §2.6); false — показ тут нічого не пояснить (рух, приціл). */
  demo?: DemoForce | false;
  /** Вдала спроба з подачею. Для кроку з позначками вдала — кожна позначка й повернення. */
  judge?: (a: ShotAttempt) => boolean;
  /** Скільки вдалих треба; `of` — серед скількох останніх спроб (без `of` — усього). */
  need: number;
  of?: number;
  /** Що рахує лічильник: «Good+», «сила 80%+». */
  goal: string;
  /** Пауза робота між подачами, с (без — звична). */
  rest?: number;
  /**
   * Розіграші проти AI (урок 11): вдала спроба — виграний розіграш. Коли AI виграв `lose`,
   * а гравець ще не набрав `need`, рахунок починається знову (програшу немає).
   */
  rally?: { lose: number; level: 'easy' };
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
  /** Показ ШІ сам перед першою спробою кожного кроку (уроки 6–8). */
  autoDemo?: boolean;
  /** Урок не має сенсу на сенсорі (немає кнопок split-step, slice, обману) — ховаємо. */
  noTouch?: boolean;
}

const GOOD: TimingGrade[] = ['perfect', 'good'];

/** Удар потрібною кнопкою впав у корт. */
const familyIn = (f: ShotFamily) => (a: ShotAttempt) => a.family === f && a.outcome === 'in';
/** Удар впав у корт і в зону. */
const landedIn = (z: Box) => (a: ShotAttempt) => a.outcome === 'in' && !!a.landing && inBox(z, a.landing.x, a.landing.y);
/** Подача потрібною кнопкою впала в діагональне поле (не сітка). */
const serveIn = (f: ShotFamily) => (a: ShotAttempt) => a.family === f && a.outcome !== 'net' && !!a.landing && inBox(RECEIVE_BOX, a.landing.x, a.landing.y);

/** Зони уроку прицілу на половині суперника. Гравець дивиться в −y, тож його «ліво» — це −x. */
const W = COURT.singlesHalfWidth;
const L = COURT.halfLength;
export const AIM_ZONES = {
  leftDeep: { xMin: -W, xMax: -0.6, yMin: -L, yMax: -(L - 2) },
  rightDeep: { xMin: 0.6, xMax: W, yMin: -L, yMax: -(L - 2) },
  short: { xMin: -W, xMax: W, yMin: -(COURT.shortServiceLine + 0.8), yMax: 0 },
} satisfies Record<string, Box>;
/** Гравець подає з правого поля — волан має впасти в праве поле суперника, навскіс. */
const RECEIVE_BOX = serviceBox(-1, true);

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
        touchHint: 'Торкнись лівої половини екрана й тягни палець — під ним з\'явиться джойстик. Добіжи до світлої позначки, потім повернись у кільце бази.',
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
  {
    id: 3,
    name: 'Родини ударів',
    group: 'basics',
    summary: 'Чотири кнопки — чотири родини; висота волана обирає сам удар.',
    assists: BASICS,
    steps: [
      {
        hint: 'Кнопка обирає родину, а висота волана — сам удар. Волан високо: [high] — кліар, далеко й високо до задньої лінії.',
        feeds: ['clear-def'],
        judge: familyIn('high'),
        demo: { family: 'high' },
        need: 3,
        goal: 'Високий у корт',
      },
      {
        hint: '[soft] над головою — дроп: коротко, одразу за сітку.',
        feeds: ['clear-def'],
        judge: familyIn('soft'),
        demo: { family: 'soft' },
        need: 3,
        goal: "М'який у корт",
      },
      {
        hint: '[power] над головою — смеш: швидко вниз. Що довше тримаєш, то сильніше.',
        feeds: ['clear-def'],
        judge: familyIn('power'),
        demo: { family: 'power' },
        need: 3,
        goal: 'Сильний у корт',
      },
      {
        hint: 'Волан летить пласко, на рівні плеча. [flat] — драйв: пласко й швидко у відповідь.',
        feeds: ['drive'],
        judge: familyIn('flat'),
        demo: { family: 'flat' },
        need: 3,
        goal: 'Плаский у корт',
      },
    ],
  },
  {
    id: 4,
    name: 'Приціл',
    group: 'basics',
    summary: 'Напрямок у момент удару — убік, глибше чи коротше.',
    assists: BASICS,
    steps: [
      {
        hint: 'Приціл — це [move] у момент удару. Ціль — лівий задній кут: тримай вліво й бий [high].',
        touchHint: 'Приціл — це [move] у момент удару: лівий палець тягне вліво, правий відпускає [high]. Ціль — лівий задній кут.',
        feeds: ['clear-def'],
        zone: AIM_ZONES.leftDeep,
        judge: landedIn(AIM_ZONES.leftDeep),
        demo: false,
        need: 2,
        goal: 'у зону',
      },
      {
        hint: 'Тепер правий задній кут: тримай [move] вправо в момент удару [high].',
        touchHint: 'Тепер правий задній кут: тягни [move] вправо й не відпускай, поки правий палець відпускає [high].',
        feeds: ['clear-def'],
        zone: AIM_ZONES.rightDeep,
        judge: landedIn(AIM_ZONES.rightDeep),
        demo: false,
        need: 2,
        goal: 'у зону',
      },
      {
        hint: 'Коротко, біля сітки: [soft] над головою кладе дроп у передню зону.',
        feeds: ['clear-def'],
        zone: AIM_ZONES.short,
        judge: landedIn(AIM_ZONES.short),
        demo: false,
        need: 2,
        goal: 'у зону',
      },
    ],
  },
  {
    id: 5,
    name: 'Подача й прийом',
    group: 'basics',
    summary: 'Висока й коротка подача в правильне поле; прийом подачі.',
    assists: BASICS,
    steps: [
      {
        hint: 'Подача — знизу й навскіс, у підсвічене поле. Затисни й відпусти [high] — висока подача до задньої лінії.',
        feeds: 'serve',
        zone: RECEIVE_BOX,
        judge: serveIn('high'),
        demo: { family: 'high' },
        need: 3,
        goal: 'висока в поле',
      },
      {
        hint: '[soft] — коротка подача: ледь над сіткою, одразу за лінію короткої подачі.',
        feeds: 'serve',
        zone: RECEIVE_BOX,
        judge: serveIn('soft'),
        demo: { family: 'soft' },
        need: 3,
        goal: 'коротка в поле',
      },
      {
        hint: 'Прийом: подає робот, ти стоїш у своєму полі. Відбий будь-яким ударом у корт.',
        feeds: ['serve-high', 'serve-short'],
        judge: (a) => a.outcome === 'in',
        need: 3,
        goal: 'прийом у корт',
      },
    ],
  },
  {
    id: 6,
    name: 'Split-step',
    group: 'advanced',
    summary: 'Стрибок у момент удару суперника — і перший крок швидший.',
    assists: ADVANCED,
    autoDemo: true,
    noTouch: true,
    steps: [
      {
        hint: 'Натисни [split], коли робот б\'є по волану. Приземлишся «завантаженим» і рушиш швидше. Оцінка — за моментом приземлення.',
        feeds: ['clear-def', 'clear-att', 'drop-slow', 'drop-fast', 'net', 'lift', 'drive'],
        judge: (a) => a.split === 'perfect' || a.split === 'good',
        demo: {},
        need: 5,
        of: 8,
        goal: 'split-step Good+',
      },
    ],
  },
  {
    id: 7,
    name: 'Досяжність',
    group: 'advanced',
    summary: 'Випад до далекого волана і jump smash.',
    assists: ADVANCED,
    autoDemo: true,
    steps: [
      {
        hint: 'Волан падає далеко попереду? Просто тисни удар ([soft] чи [high]) — гравець сам зробить випад.',
        feeds: ['drop-slow', 'net'],
        judge: (a) => a.lunged && a.outcome === 'in',
        demo: {},
        need: 4,
        goal: 'з випаду в корт',
      },
      {
        hint: '[jump], а в повітрі [power] — jump smash. Стрибай, коли волан майже над тобою.',
        feeds: ['clear-def'],
        judge: (a) => a.shot === 'smash-jump' && a.outcome === 'in',
        demo: { family: 'power', jump: true },
        need: 3,
        goal: 'jump smash у корт',
      },
    ],
  },
  {
    id: 8,
    name: 'Захист',
    group: 'advanced',
    summary: 'Під смешем: блок, контрдрайв, лифт.',
    assists: ADVANCED,
    autoDemo: true,
    steps: [
      {
        hint: 'Робот смешить. Помаранчева смуга на підлозі — куди полетить смеш: стань туди. [soft] — блок: коротко під сітку. Затисни заздалегідь — вікно таймінгу ширше.',
        feeds: ['smash'],
        judge: familyIn('soft'),
        demo: { family: 'soft' },
        need: 3,
        goal: 'блок у корт',
      },
      {
        hint: '[flat] — контрдрайв: пласко й швидко у відповідь. Окупається лише з точним таймінгом.',
        feeds: ['smash'],
        judge: familyIn('flat'),
        demo: { family: 'flat' },
        need: 3,
        goal: 'контрдрайв у корт',
      },
      {
        hint: '[high] — лифт: високо назад, щоб устигнути повернутися на базу.',
        feeds: ['smash'],
        judge: familyIn('high'),
        demo: { family: 'high' },
        need: 3,
        goal: 'лифт у корт',
      },
    ],
  },
  {
    id: 9,
    name: 'Slice й обман',
    group: 'advanced',
    summary: 'Slice-дроп і затримка контакту: суперник читає удар пізніше.',
    assists: ADVANCED,
    // Кнопок slice й обману на сенсорі немає.
    noTouch: true,
    steps: [
      {
        hint: 'Тримай [slice] разом з [soft], коли б\'єш зверху, — slice-дроп: різаний, косо під сітку.',
        feeds: ['clear-def'],
        judge: (a) => (a.shot === 'slice-drop' || a.shot === 'reverse-slice') && a.outcome === 'in',
        demo: { family: 'soft', slice: true },
        need: 3,
        goal: 'slice-дроп у корт',
      },
      {
        hint: 'Тримай [deceive] під час удару — контакт затримується, і суперник прочитає удар пізніше. Підходить до [soft] і смешу [power].',
        feeds: ['clear-def'],
        judge: (a) => a.deceived && a.outcome === 'in',
        demo: { family: 'soft', deceive: true },
        need: 3,
        goal: 'удар з обманом у корт',
      },
    ],
  },
  {
    id: 10,
    name: 'Позиційна гра',
    group: 'advanced',
    summary: 'Повертайся на базу — і встигатимеш до кожного волана.',
    assists: ADVANCED,
    steps: [
      {
        hint: 'Після кожного удару повертайся на базу: робот подає швидко й куди завгодно. Хто чекає на волан, той б\'є краще.',
        feeds: ['clear-def', 'clear-att', 'drop-slow', 'drop-fast', 'drive', 'net'],
        rest: 0.4,
        judge: (a) => a.outcome === 'in' && a.ready,
        need: 8,
        of: 8,
        goal: 'поспіль у корт без «не встиг»',
      },
    ],
  },
  {
    id: 11,
    name: 'Фінал',
    group: 'advanced',
    summary: 'Справжні розіграші проти найслабшого AI: виграй 3, поки він не виграв 5.',
    assists: ADVANCED,
    steps: [
      {
        hint: 'Тепер справжній розіграш за звичайними правилами. Виграй 3 розіграші, поки AI не виграв 5. Удачі!',
        feeds: null,
        rally: { lose: 5, level: 'easy' },
        need: 3,
        goal: 'виграні розіграші',
      },
    ],
  },
];

/** Урок уже зроблено (є кроки). Решта — «з'явиться згодом». */
export const isReady = (l: Lesson): boolean => l.steps.length > 0;

export const lessonById = (id: number): Lesson | undefined => LESSONS.find((l) => l.id === id);

/** Уроки, які є на цьому пристрої (на сенсорі без split-step). */
export const lessonsFor = (touch: boolean): Lesson[] => LESSONS.filter((l) => !(touch && l.noTouch));

/** Чи можна показати крок: робот подає чи гравець подає, і крок не вимикає показ. */
export const hasDemo = (s: LessonStep): boolean => s.feeds !== null && s.demo !== false;

/** Урок — розіграші проти AI (матч), а не подачі робота. */
export const isRallyLesson = (l: Lesson): boolean => l.steps.some((s) => !!s.rally);

/**
 * Асисти, з якими йде урок. Нова копія: налаштування гравця не чіпаємо (S008-I2).
 * На сенсорі немає кнопки split-step, тож він там завжди автоматичний.
 */
export function lessonAssists(lesson: Lesson, touch: boolean): LessonAssists {
  return { ...lesson.assists, autoSplit: touch || lesson.assists.autoSplit };
}

/** `reset` — урок розіграшів: AI виграв своє раніше, рахунок знову з нуля. */
export type RecordResult = 'ignored' | 'counted' | 'reset' | 'step-done' | 'lesson-done';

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
  /** Скільки секунд гри на цьому кроці (для «Пропустити»). */
  elapsed = 0;
  /** Остання помилка й скільки разів поспіль вона була (для точної підказки). */
  private lastError: ErrorKind | null = null;
  private errorRun = 0;
  /** Розіграші уроку 11: скільки виграв AI у цій спробі. */
  lost = 0;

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

  /** Точна підказка під помилку, що повторилась `TIP_AFTER` разів поспіль; зникає після вдалої спроби. */
  get tip(): ErrorKind | null {
    return !this.practice && this.lastError && this.errorRun >= TIP_AFTER ? this.lastError : null;
  }

  /** «Пропустити»: на кроці вже ~20 спроб чи 3 хвилини (лише в уроці). */
  get canSkip(): boolean {
    return !this.practice && !this.done && (this.attempts >= SKIP_AFTER.attempts || this.elapsed >= SKIP_AFTER.seconds);
  }

  tick(dt: number): void {
    if (!this.done) this.elapsed += dt;
  }

  /**
   * Записати спробу. `slow` — повільний режим чи демонстрація: не зараховується (S008-I3).
   * `error` — що пішло не так у невдалій спробі (точна підказка).
   */
  record(ok: boolean, opts: { slow: boolean; inCourt?: boolean; error?: ErrorKind | null }): RecordResult {
    if (this.done || opts.slow) return 'ignored';
    this.attempts++;
    const error = ok ? null : opts.error ?? null;
    this.errorRun = error && error === this.lastError ? this.errorRun + 1 : error ? 1 : 0;
    this.lastError = error;
    if (this.step.rally && !ok) this.lost++;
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
    if (!this.practice && this.step.rally && this.have < this.step.need && this.lost >= this.step.rally.lose) {
      // AI виграв своє раніше: нова спроба з 0:0. Спроби й час на кроці лишаються (для «Пропустити»).
      this.recent = [];
      this.lost = 0;
      return 'reset';
    }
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
    this.elapsed = this.errorRun = this.lost = 0;
    this.lastError = null;
  }
}
