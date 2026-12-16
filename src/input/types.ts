/**
 * Стан «контролера» гравця на один крок симуляції. Його видає клавіатура, геймпад або (пізніше) AI.
 * move — у координатах екрана: x вправо, y вниз; довжина ≤ 1.
 */
export interface PlayerInput {
  move: { x: number; y: number };
  /** Кнопка стрибка/випаду утримується. */
  explosive: boolean;
  /** Split-step натиснуто саме на цьому кроці (фронт). */
  splitPressed: boolean;
  /** Стрибок/випад натиснуто саме на цьому кроці (фронт). */
  explosivePressed: boolean;
}

export const emptyInput = (): PlayerInput => ({
  move: { x: 0, y: 0 },
  explosive: false,
  splitPressed: false,
  explosivePressed: false,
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
