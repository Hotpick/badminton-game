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
  contactZ: number;
  /** Де стоїть гравець на своїй половині: відстань від сітки. */
  fromDepth: number;
  targetDepth: number;
  targetX: number;
  solve: SolveBy;
}

const back = COURT.halfLength - 0.25;

export const SHOT_PRESETS: ShotPreset[] = [
  { id: 'clear-def', key: '1', name: 'Defensive clear', contactZ: 2.6, fromDepth: 5.8, targetDepth: back, targetX: 0, solve: { kind: 'apex', m: 8 } },
  { id: 'clear-att', key: '2', name: 'Attacking clear', contactZ: 2.6, fromDepth: 5.8, targetDepth: back, targetX: 1.8, solve: { kind: 'apex', m: 4.6 } },
  { id: 'drop-slow', key: '3', name: 'Slow drop', contactZ: 2.6, fromDepth: 5.8, targetDepth: 1.2, targetX: -1.5, solve: { kind: 'netClearance', m: 0.25 } },
  { id: 'drop-fast', key: '4', name: 'Fast drop', contactZ: 2.6, fromDepth: 5.8, targetDepth: 2.4, targetX: 1.5, solve: { kind: 'netClearance', m: 0.12 } },
  { id: 'smash', key: '5', name: 'Smash', contactZ: 2.7, fromDepth: 4.5, targetDepth: 4.6, targetX: 2.2, solve: { kind: 'speed', mps: 85 } },
  { id: 'smash-jump', key: '6', name: 'Jump smash', contactZ: 3.2, fromDepth: 4.5, targetDepth: 3.9, targetX: -2.2, solve: { kind: 'speed', mps: 105 } },
  { id: 'drive', key: '7', name: 'Drive', contactZ: 1.5, fromDepth: 3.0, targetDepth: 4.5, targetX: 2.3, solve: { kind: 'netClearance', m: 0.12 } },
  { id: 'lift', key: '8', name: 'Net lift', contactZ: 0.4, fromDepth: 1.2, targetDepth: back, targetX: -1.8, solve: { kind: 'apex', m: 6 } },
  { id: 'net', key: '9', name: 'Net shot', contactZ: 0.9, fromDepth: 0.9, targetDepth: 0.6, targetX: 0.4, solve: { kind: 'netClearance', m: 0.06 } },
  { id: 'serve-short', key: '0', name: 'Short serve', contactZ: 1.05, fromDepth: 2.3, targetDepth: COURT.shortServiceLine + 0.15, targetX: -1.2, solve: { kind: 'netClearance', m: 0.1 } },
  { id: 'serve-high', key: '-', name: 'High serve', contactZ: 1.0, fromDepth: 2.3, targetDepth: back, targetX: -1.4, solve: { kind: 'apex', m: 8.5 } },
];
