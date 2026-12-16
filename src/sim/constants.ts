/** Усі величини — метри, секунди, кілограми. Див. docs/DESIGN.md → система координат. */

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

export const GRAVITY = 9.81;

export const COURT = {
  /** Від сітки до задньої лінії. */
  halfLength: 6.7,
  /** Половина ширини одиночного корту (5.18 м). */
  singlesHalfWidth: 2.59,
  /** Половина ширини парного корту (6.1 м) — тут стоять стійки сітки. */
  doublesHalfWidth: 3.05,
  /** Лінія короткої подачі від сітки. */
  shortServiceLine: 1.98,
  /** Задня лінія подачі для пар (в одиночці — задня лінія корту). */
  doublesLongServiceFromBack: 0.76,
  /** Ширина ліній (входить у площу корту). */
  lineWidth: 0.04,
} as const;

export const NET = {
  heightCenter: 1.524,
  heightPosts: 1.55,
  /** Стійки трохи за боковими лініями пар. */
  postX: 3.05,
} as const;

/** Висота сітки в точці x (сітка трохи провисає до центру). */
export function netHeightAt(x: number): number {
  const t = Math.min(Math.abs(x) / NET.postX, 1);
  return NET.heightCenter + (NET.heightPosts - NET.heightCenter) * t * t;
}

export const SHUTTLE = {
  mass: 0.0051,
  /**
   * Термінальна швидкість пір'яного волана ≈ 6.7–6.9 м/с.
   * Опір F = -m·k·|v|·v, тому k = g / vt².
   */
  terminalVelocity: 6.8,
  /** Скільки підкроків інтегрування на один крок симуляції (smash ~100 м/с). */
  substeps: 4,
} as const;

export const DRAG_K = GRAVITY / (SHUTTLE.terminalVelocity * SHUTTLE.terminalVelocity);

/** Чи точка на підлозі в межах одиночного корту (лінії — це «в полі»). */
export function inSinglesCourt(x: number, y: number): boolean {
  return Math.abs(x) <= COURT.singlesHalfWidth && Math.abs(y) <= COURT.halfLength;
}
