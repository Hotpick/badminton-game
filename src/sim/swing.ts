import type { PlayerInput, ShotFamily } from '../input/types';
import { SIM_DT } from './constants';

/**
 * Замах ракеткою: натиск → «charge» (утримання набирає силу) → відпуск → «swing» (вікно контакту)
 * → «recover» (короткий провал перед наступним замахом).
 */

export type Stroke = 'overhead' | 'side' | 'under';

export type SwingPhase = 'charge' | 'swing' | 'recover';

export interface Swing {
  family: ShotFamily;
  phase: SwingPhase;
  /** Час у поточній фазі, с. */
  t: number;
  /** 0..1 — набрана сила (зростає під час charge). */
  power: number;
  /** Очікуваний тип замаху (оновлює World з прогнозу польоту). */
  stroke: Stroke;
  /** Ракетка з боку forehand. */
  forehand: boolean;
  /** Сторону вже обрано з прогнозу хоч раз (S009: до цього фіксації немає). */
  sided: boolean;
  /** Над головою чи знизу тип і сторону замаху зафіксовано (S009: відпуск або SIDE.lockBefore до контакту). */
  sideLocked: boolean;
  /** Обман/затримка: вікно контакту зсувається пізніше. */
  deception: boolean;
  /** Абсолютний час початку swing (для таймінгу). */
  releasedAt: number;
  /** Абсолютний час, коли swing має реально початися (асист таймінгу може відкласти). */
  swingAt: number | null;
  /** Чи був контакт у цьому замаху. */
  contacted: boolean;
  /** Абсолютний час натиску (початку charge). */
  startedAt: number;
}

export const SWING = {
  /** Скільки утримувати для повної сили, с. */
  chargeFull: 0.5,
  /** Вікно контакту після відпуску, с. */
  windowStart: 0.0,
  windowEnd: 0.16,
  /** Затримка вікна при обмані, с. */
  deceptionDelay: 0.08,
  /** Скільки триває відновлення після замаху, с. */
  recover: 0.22,
  /** Швидкість руху на початку замаху (частка від звичайної). */
  chargeMoveFactor: 0.85,
  /**
   * Швидкість руху з повним зарядом: заряд «прив'язує» до місця.
   * Повна сила — лише тому, хто встиг стати під волан заздалегідь.
   */
  chargeRoot: 0.4,
} as const;

/** S009: стійка сторона удару — мертва зона біля межі сторін і фіксація перед контактом. */
export const SIDE = {
  /** Мертва зона навколо межі сторін, м: усередині сторона лишається попередньою. */
  dead: 0.05,
  /** Межа над головою й знизу: до 0.1 м ліворуч від центру тіла — ще форхенд. Збоку межа — 0. */
  overheadEdge: -0.1,
  /** За стільки секунд до найзручнішої точки сторона над головою й знизу більше не змінюється. */
  lockBefore: 0.2,
} as const;

/**
 * Сторона удару з зсуву точки контакту праворуч від центру тіла (`right`, у локальних координатах
 * гравця). Біля межі (у мертвій зоні) лишається попередня сторона — сторона не «тремтить».
 */
export function strokeSide(stroke: Stroke, right: number, prev: boolean): boolean {
  const edge = stroke === 'side' ? 0 : SIDE.overheadEdge;
  if (right > edge + SIDE.dead) return true;
  if (right < edge - SIDE.dead) return false;
  return prev;
}

/** Частка звичайної швидкості руху під час замаху: від chargeMoveFactor (сила 0) до chargeRoot (сила 1). */
export function swingMoveFactor(s: Swing | null): number {
  if (!s || s.phase === 'recover') return 1;
  return SWING.chargeMoveFactor + (SWING.chargeRoot - SWING.chargeMoveFactor) * s.power;
}

export function newSwing(family: ShotFamily, startedAt = 0): Swing {
  return {
    family,
    phase: 'charge',
    t: 0,
    power: 0,
    stroke: 'side',
    forehand: true,
    sided: false,
    sideLocked: false,
    deception: false,
    releasedAt: 0,
    swingAt: null,
    contacted: false,
    startedAt,
  };
}

/** Чи зараз відкрите вікно контакту. */
export function contactWindowOpen(s: Swing): boolean {
  if (s.phase !== 'swing' || s.contacted) return false;
  const delay = s.deception ? SWING.deceptionDelay : 0;
  return s.t >= SWING.windowStart + delay && s.t <= SWING.windowEnd + delay;
}

export type SwingEvent = 'start' | 'release' | 'whiff' | null;

/**
 * Один крок замаху. `now` — абсолютний час симуляції.
 * Повертає подію, якщо фаза змінилася.
 */
export function stepSwing(swing: Swing | null, input: PlayerInput, now: number, dt: number = SIM_DT): { swing: Swing | null; event: SwingEvent } {
  if (!swing) {
    const fam = input.shotPressed;
    if (fam) return { swing: newSwing(fam, now), event: 'start' };
    return { swing: null, event: null };
  }
  swing.t += dt;
  switch (swing.phase) {
    case 'charge': {
      swing.power = Math.min(1, swing.t / SWING.chargeFull);
      const released = swing.swingAt === null && !input.shot[swing.family];
      if (released) {
        swing.releasedAt = now;
        swing.deception = input.deception;
        swing.swingAt = now;
        // swingAt може відкласти асист таймінгу (World); тоді фаза лишається charge до swingAt.
        return { swing, event: 'release' };
      }
      if (swing.swingAt !== null && now >= swing.swingAt) {
        swing.phase = 'swing';
        swing.t = 0;
      }
      return { swing, event: null };
    }
    case 'swing': {
      const delay = swing.deception ? SWING.deceptionDelay : 0;
      if (swing.t > SWING.windowEnd + delay) {
        const missed = !swing.contacted;
        swing.phase = 'recover';
        swing.t = 0;
        return { swing, event: missed ? 'whiff' : null };
      }
      return { swing, event: null };
    }
    case 'recover':
      if (swing.t >= SWING.recover) return { swing: null, event: null };
      return { swing, event: null };
  }
}
