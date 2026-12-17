/** Сім'ї ударів (docs/DESIGN.md → «Керування»). */
export type ShotFamily = 'high' | 'soft' | 'power' | 'flat';
export const SHOT_FAMILIES: ShotFamily[] = ['high', 'soft', 'power', 'flat'];

/**
 * Стан «контролера» гравця на один крок симуляції. Його видає клавіатура, геймпад або (пізніше) AI.
 * move — у координатах екрана: x вправо, y вниз; довжина ≤ 1.
 */
export interface PlayerInput {
  move: { x: number; y: number };
  /** Кнопка стрибка утримується. */
  explosive: boolean;
  /** Split-step натиснуто саме на цьому кроці (фронт). */
  splitPressed: boolean;
  /** Стрибок натиснуто саме на цьому кроці (фронт). */
  explosivePressed: boolean;
  /**
   * Скриптований випад у напрямку `move` на цьому кроці. Жодна кнопка його не дає: гравцю випад робить
   * кнопка удару (авто-випад у World). Для AI, лабораторних режимів і тестів пози.
   */
  lungePressed?: boolean;
  /** Які кнопки ударів утримуються. */
  shot: Record<ShotFamily, boolean>;
  /** Кнопку удару натиснуто на цьому кроці (фронт) — щоб не загубити дуже короткий тап. */
  shotPressed: ShotFamily | null;
  /** Модифікатор «slice / обертання» утримується. */
  slice: boolean;
  /** Модифікатор «обман / затримка» утримується. */
  deception: boolean;
  /**
   * Куди «показує» замах до удару (читання смешу, World.tell). Людині — не потрібно: береться `move`.
   * AI задає тут свій приціл (або, з обманом, — підробний), бо `move` у нього — рух.
   */
  aimIntent?: { x: number; y: number };
}

export const noShots = (): Record<ShotFamily, boolean> => ({ high: false, soft: false, power: false, flat: false });

export const emptyInput = (): PlayerInput => ({
  move: { x: 0, y: 0 },
  explosive: false,
  splitPressed: false,
  explosivePressed: false,
  shot: noShots(),
  shotPressed: null,
  slice: false,
  deception: false,
});

export interface Controller {
  readonly label: string;
  /** Викликається раз на крок симуляції. */
  poll(): PlayerInput;
}

/** Обрізати вектор до довжини 1 (діагональ на клавіатурі не швидша). */
export function clampUnit(v: { x: number; y: number }): { x: number; y: number } {
  const n = Math.hypot(v.x, v.y);
  return n > 1 ? { x: v.x / n, y: v.y / n } : v;
}

/**
 * Керування «відносно гравця» для P2: він стоїть обличчям до камери, тож «вгору» на стіку
 * має означати «до сітки» (вниз екрана). Перевертає рух і приціл.
 */
export class FlippedController implements Controller {
  readonly label: string;
  constructor(private readonly inner: Controller) {
    this.label = inner.label;
  }
  poll(): PlayerInput {
    const i = this.inner.poll();
    i.move = { x: -i.move.x, y: -i.move.y };
    return i;
  }
}
