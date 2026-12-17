import { COURT } from './constants';
import type { SolveBy } from './trajectory';

/**
 * Еталонні удари для пісочниці етапу 1. На етапі 3 стануть основою резолвера ударів.
 * Ціль задається відносно половини суперника: depth — відстань від сітки (м).
 */

export interface ShotPreset {
  id: string;
  key: string;
  name: string;
  /** Розділ у списку лабораторії. */
  group: ShotGroup;
  contactZ: number;
  /** Де стоїть гравець на своїй половині: відстань від сітки. */
  fromDepth: number;
  /** Зміщення точки удару вбік (за замовчуванням — центр). */
  fromX?: number;
  targetDepth: number;
  targetX: number;
  solve: SolveBy;
}

export type ShotGroup = 'Над головою' | 'Бекхенд ззаду' | 'Середина корту' | 'Біля сітки' | 'Подачі';
export const SHOT_GROUPS: ShotGroup[] = ['Над головою', 'Бекхенд ззаду', 'Середина корту', 'Біля сітки', 'Подачі'];

const back = COURT.halfLength - 0.25;

const OH: ShotGroup = 'Над головою';
const BH: ShotGroup = 'Бекхенд ззаду';
const MID: ShotGroup = 'Середина корту';
const NET: ShotGroup = 'Біля сітки';
const SRV: ShotGroup = 'Подачі';

/** Клавіші обрано так, щоб не перетинатися з керуванням лабораторії (G R X C Z A F B U H) і меню (M T P). */
export const SHOT_PRESETS: ShotPreset[] = [
  { id: 'clear-def', key: '1', group: OH, name: 'Defensive clear', contactZ: 2.6, fromDepth: 5.8, targetDepth: back, targetX: 0, solve: { kind: 'apex', m: 8 } },
  { id: 'clear-att', key: '2', group: OH, name: 'Attacking clear', contactZ: 2.6, fromDepth: 5.8, targetDepth: back, targetX: 1.8, solve: { kind: 'apex', m: 4.6 } },
  { id: 'drop-slow', key: '3', group: OH, name: 'Slow drop', contactZ: 2.6, fromDepth: 5.8, targetDepth: 1.2, targetX: -1.5, solve: { kind: 'netClearance', m: 0.25 } },
  { id: 'drop-fast', key: '4', group: OH, name: 'Fast drop', contactZ: 2.6, fromDepth: 5.8, targetDepth: 2.4, targetX: 1.5, solve: { kind: 'netClearance', m: 0.12 } },
  { id: 'drop-cross', key: 'q', group: OH, name: 'Cross drop', contactZ: 2.6, fromDepth: 5.6, fromX: 1.8, targetDepth: 1.3, targetX: -1.8, solve: { kind: 'netClearance', m: 0.22 } },
  { id: 'slice-drop', key: 'w', group: OH, name: 'Slice drop', contactZ: 2.6, fromDepth: 5.6, fromX: 1.6, targetDepth: 1.8, targetX: -2.0, solve: { kind: 'netClearance', m: 0.1 } },
  { id: 'reverse-slice', key: 'e', group: OH, name: 'Reverse slice', contactZ: 2.6, fromDepth: 5.6, fromX: -1.6, targetDepth: 1.8, targetX: -2.0, solve: { kind: 'netClearance', m: 0.1 } },
  { id: 'smash', key: '5', group: OH, name: 'Smash', contactZ: 2.7, fromDepth: 4.5, targetDepth: 4.6, targetX: 2.2, solve: { kind: 'speed', mps: 85 } },
  { id: 'smash-half', key: 'y', group: OH, name: 'Half smash', contactZ: 2.6, fromDepth: 4.5, targetDepth: 4.9, targetX: 2.0, solve: { kind: 'speed', mps: 62 } },
  { id: 'smash-stick', key: 'i', group: OH, name: 'Stick smash', contactZ: 2.55, fromDepth: 4.0, targetDepth: 4.7, targetX: -2.0, solve: { kind: 'speed', mps: 64 } },
  { id: 'smash-jump', key: '6', group: OH, name: 'Jump smash', contactZ: 3.2, fromDepth: 4.5, targetDepth: 3.9, targetX: -2.2, solve: { kind: 'speed', mps: 105 } },
  { id: 'bh-clear', key: 'o', group: BH, name: 'Backhand clear', contactZ: 2.4, fromDepth: 5.8, fromX: -1.8, targetDepth: 5.8, targetX: -1.8, solve: { kind: 'apex', m: 6.5 } },
  { id: 'bh-drop', key: 's', group: BH, name: 'Backhand drop', contactZ: 2.4, fromDepth: 5.8, fromX: -1.8, targetDepth: 1.3, targetX: -1.6, solve: { kind: 'netClearance', m: 0.25 } },
  { id: 'drive', key: '7', group: MID, name: 'Drive', contactZ: 1.5, fromDepth: 3.0, targetDepth: 4.5, targetX: 2.3, solve: { kind: 'netClearance', m: 0.12 } },
  { id: 'push', key: 'd', group: MID, name: 'Push', contactZ: 1.2, fromDepth: 1.9, targetDepth: 3.0, targetX: 2.0, solve: { kind: 'netClearance', m: 0.12 } },
  { id: 'block', key: 'j', group: MID, name: 'Block', contactZ: 1.0, fromDepth: 3.8, targetDepth: 1.0, targetX: -1.2, solve: { kind: 'netClearance', m: 0.08 } },
  { id: 'net', key: '9', group: NET, name: 'Net shot', contactZ: 0.9, fromDepth: 0.9, targetDepth: 0.6, targetX: 0.4, solve: { kind: 'netClearance', m: 0.06 } },
  { id: 'cross-net', key: 'k', group: NET, name: 'Cross net', contactZ: 0.9, fromDepth: 0.9, fromX: 1.6, targetDepth: 0.7, targetX: -1.6, solve: { kind: 'netClearance', m: 0.05 } },
  { id: 'net-kill', key: 'l', group: NET, name: 'Net kill', contactZ: 2.1, fromDepth: 0.8, targetDepth: 3.6, targetX: 1.5, solve: { kind: 'speed', mps: 36 } },
  { id: 'lift', key: '8', group: NET, name: 'Net lift', contactZ: 0.4, fromDepth: 1.2, targetDepth: back, targetX: -1.8, solve: { kind: 'apex', m: 6 } },
  { id: 'lift-att', key: 'n', group: NET, name: 'Attacking lift', contactZ: 0.45, fromDepth: 1.2, targetDepth: back, targetX: 2.0, solve: { kind: 'apex', m: 3.7 } },
  { id: 'serve-short', key: '0', group: SRV, name: 'Short serve', contactZ: 1.05, fromDepth: 2.3, targetDepth: COURT.shortServiceLine + 0.15, targetX: -1.2, solve: { kind: 'netClearance', m: 0.1 } },
  { id: 'serve-high', key: '-', group: SRV, name: 'High serve', contactZ: 1.0, fromDepth: 2.3, targetDepth: back, targetX: -1.4, solve: { kind: 'apex', m: 8.5 } },
  { id: 'serve-flick', key: 'v', group: SRV, name: 'Flick serve', contactZ: 1.0, fromDepth: 2.3, targetDepth: back - 0.2, targetX: -1.4, solve: { kind: 'apex', m: 3.4 } },
  { id: 'serve-drive', key: '=', group: SRV, name: 'Drive serve', contactZ: 1.0, fromDepth: 2.3, targetDepth: 5.2, targetX: -1.6, solve: { kind: 'netClearance', m: 0.15 } },
];
