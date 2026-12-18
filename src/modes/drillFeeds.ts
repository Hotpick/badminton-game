import type { ShotFamily } from '../input/types';
import type { ShotType } from '../sim/shots';

/**
 * Подачі робота в тренуванні й навчанні: id пресету з `SHOT_PRESETS` → як анімувати замах робота.
 * Без PixiJS, щоб логіку уроків можна було тестувати.
 */
export const FEED_MOTION = {
  'clear-def': ['clear', 'high'], 'clear-att': ['clear-att', 'high'],
  'drop-slow': ['drop', 'soft'], 'drop-fast': ['drop-fast', 'soft'],
  smash: ['smash', 'power'], 'smash-jump': ['smash-jump', 'power'],
  drive: ['drive', 'flat'], net: ['net-shot', 'soft'], lift: ['lift', 'high'],
  // Подачі робота (прийом подачі в навчанні): летять у діагональне поле гравця.
  'serve-high': ['serve-high', 'high'], 'serve-short': ['serve-short', 'soft'],
} satisfies Record<string, [ShotType, ShotFamily]>;

export type Feed = keyof typeof FEED_MOTION;
