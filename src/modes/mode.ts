import type { Container } from 'pixi.js';

/** Режим екрана (пісочниця ударів, тренування футворку, згодом матч). */
export interface Mode {
  readonly title: string;
  readonly layer: Container;
  /** Один крок симуляції (SIM_DT). */
  step(): void;
  render(alpha: number): void;
  /** HTML бічної панелі; викликається, коли режим повідомляє про зміни. */
  panelHtml(): string;
  /** Навісити обробники на елементи панелі після рендеру. */
  bindPanel?(panel: HTMLElement): void;
  /** Клавіша для режиму; true — оброблено. */
  onKey?(e: KeyboardEvent): boolean;
  /** Мишка на корті (координати підлоги, м). */
  onPointer?(kind: 'down' | 'move' | 'up', ground: { x: number; y: number }, e: PointerEvent): void;
  setOnChange(fn: () => void): void;
}

export const fmt = (n: number | null | undefined, d = 1, unit = '') =>
  n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n.toFixed(d)}${unit}`;
