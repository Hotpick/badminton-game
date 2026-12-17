import type { Container } from 'pixi.js';
import type { Vec3 } from '../sim/vec3';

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
  /** Прибрати HTML-елементи режиму при виході. */
  dispose?(): void;
  /** Чи цей геймпад керує гравцем (для автопаузи при відключенні). */
  usesPad?(index: number): boolean;
  /** Людина грає кнопками на екрані — показати їх. */
  usesTouch?(): boolean;
  /** Дії режиму, які на клавіатурі мають клавішу, — кнопками на екрані паузи на телефоні. */
  touchActions?(): TouchAction[];
  /** Показувати ці дії на паузі на будь-якому пристрої, а не лише на телефоні. */
  pauseActionsEverywhere?: boolean;
  /** Точки, які камера має тримати в кадрі (волан у польоті тощо). */
  cameraPoints?(): Vec3[];
  /** Змінився темп гри (T — сповільнення); 1 — звичайний. */
  onTimeScale?(scale: number): void;
  /** Перебудувати статичну графіку (сітку) при зміні кадру між десктопом і мобільним видом. */
  onViewportChange?(): void;
}

export interface TouchAction {
  label: string;
  run: () => void;
  /** Після дії одразу продовжити гру (а не лишатися на паузі). */
  resume?: boolean;
}

export const fmt = (n: number | null | undefined, d = 1, unit = '') =>
  n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n.toFixed(d)}${unit}`;
