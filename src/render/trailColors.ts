import type { ShotType } from '../sim/shots';

/** Тип удару для кольору сліду: за кнопкою (сім'єю), slice окремо. */
export type TrailKind = 'high' | 'flat' | 'power' | 'soft' | 'slice' | 'frame';

export function trailKind(shot: ShotType): TrailKind {
  switch (shot) {
    case 'clear':
    case 'lift':
    case 'serve-high':
      return 'high';
    case 'clear-att':
    case 'lift-att':
    case 'drive':
    case 'push':
    case 'serve-drive':
      return 'flat';
    case 'smash':
    case 'smash-half':
    case 'smash-stick':
    case 'smash-jump':
    case 'net-kill':
    case 'serve-flick':
      return 'power';
    case 'slice-drop':
    case 'reverse-slice':
      return 'slice';
    case 'frame':
      return 'frame';
    default:
      return 'soft';
  }
}

/** Колір сліду: Високий — помаранчевий, Плаский — жовтий, Сильний — червоний, М'який — блакитний, slice — фіолетовий. */
export const TRAIL_COLORS: Record<TrailKind, number> = {
  high: 0xffa23a,
  flat: 0xffe14d,
  power: 0xff4d4d,
  soft: 0x5fc8ff,
  slice: 0xc58cff,
  frame: 0xb8c0c8,
};
