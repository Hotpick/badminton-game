import { SIM_DT } from './constants';

/**
 * Фіксований крок симуляції з акумулятором. Рендер отримує alpha ∈ [0,1)
 * для інтерполяції між попереднім і поточним станом.
 */
export class FixedLoop {
  private acc = 0;
  timeScale = 1;
  paused = false;

  constructor(private readonly step: () => void, private readonly maxStepsPerFrame = 12) {}

  /** realDt — секунди реального часу з попереднього кадру. Повертає alpha. */
  advance(realDt: number): number {
    if (this.paused) return this.acc / SIM_DT;
    this.acc += Math.min(realDt, 0.1) * this.timeScale;
    let n = 0;
    while (this.acc >= SIM_DT && n < this.maxStepsPerFrame) {
      this.step();
      this.acc -= SIM_DT;
      n++;
    }
    if (n === this.maxStepsPerFrame) this.acc = 0;
    return this.acc / SIM_DT;
  }

  /** Один крок вручну (для покрокового режиму на паузі). */
  stepOnce(): void {
    this.step();
  }
}
