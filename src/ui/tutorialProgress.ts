/** Прогрес навчання (S008 §2.10): зберігається в localStorage окремо від налаштувань. */

export type LessonStatus = 'new' | 'skipped' | 'passed';

export interface LessonProgress {
  status: LessonStatus;
  /** Найменше спроб на кожен крок. */
  best: (number | null)[];
}

export interface TutorialProgress {
  lessons: Record<number, LessonProgress>;
  /** Відповідь на «Вперше граєш?»; null — ще не питали. */
  firstRun: 'tutorial' | 'play' | null;
  /** Екран «Можна грати» після основ уже показано. */
  matchOffered: boolean;
}

const KEY = 'badminton.tutorial.v1';

export const emptyProgress = (): TutorialProgress => ({ lessons: {}, firstRun: null, matchOffered: false });

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function loadProgress(s: Store | null = store()): TutorialProgress {
  try {
    const raw = s?.getItem(KEY);
    if (!raw) return emptyProgress();
    const p = JSON.parse(raw) as Partial<TutorialProgress>;
    return { ...emptyProgress(), ...p, lessons: { ...(p.lessons ?? {}) } };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: TutorialProgress, s: Store | null = store()): void {
  try {
    s?.setItem(KEY, JSON.stringify(p));
  } catch {
    // приватний режим браузера — просто не зберігаємо
  }
}

export function lessonProgress(p: TutorialProgress, id: number): LessonProgress {
  return p.lessons[id] ?? { status: 'new', best: [] };
}

/** Позначити урок. Статус не відкочується: пройдений лишається пройденим (S008-I5). */
export function markLesson(p: TutorialProgress, id: number, status: Exclude<LessonStatus, 'new'>, stepAttempts: number[] = []): void {
  const cur = lessonProgress(p, id);
  const best = [...cur.best];
  stepAttempts.forEach((n, i) => {
    if (n !== undefined && (best[i] == null || n < best[i]!)) best[i] = n;
  });
  p.lessons[id] = { status: cur.status === 'passed' ? 'passed' : status, best };
}

/** Перший урок курсу, що не пройдений і не пропущений. */
export function nextLessonId(p: TutorialProgress, ids: number[]): number | null {
  return ids.find((id) => lessonProgress(p, id).status === 'new') ?? null;
}

/** «Скинути прогрес»: усе, крім відповіді на питання першого запуску. */
export function resetProgress(p: TutorialProgress): void {
  p.lessons = {};
  p.matchOffered = false;
}
