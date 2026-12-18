/** Налаштування гравців, що зберігаються між сесіями (localStorage). */
import type { AthleteRenderer } from '../render/athleteRendering';
import type { MatchCourt } from '../render/court';
import { IS_TOUCH } from './device';

export interface PlayerSettings {
  /** Асист таймінгу: замах сам чекає на волан. */
  autoTiming: boolean;
  /** Повертатися в центр, коли немає вводу. */
  autoReturn: boolean;
  /** Split-step автоматично перед ударом суперника. */
  autoSplit: boolean;
}

export interface Settings {
  players: [PlayerSettings, PlayerSettings];
  /**
   * Керування P2: false — відносно екрана (вгору = від камери),
   * true — відносно гравця (вгору = до сітки, як у P1).
   */
  p2Relative: boolean;
  /** Кнопки на екрані (лише на сенсорних пристроях; ховаються, коли підключено геймпад). */
  touchControls: boolean;
  /** Вібрація при ударі (Android; iPhone не підтримує). */
  vibration: boolean;
  /** Накопичення втоми від випадів і стрибків у матчі. */
  stamina: boolean;
  /** Рендер гравців: класичний 2D-художник або експериментальний V2 (WebGL2, об'ємні фігури). */
  renderer: AthleteRenderer;
  matchCourt: MatchCourt;
}

const KEY = 'badminton.settings.v1';

export const defaultSettings = (): Settings => ({
  players: [
    // На склі таймінг відчутно важчий, ніж на клавішах, — асист за замовчуванням увімкнений.
    // Повернення на базу — теж: на склі важко одночасно бігти й цілити.
    { autoTiming: IS_TOUCH, autoReturn: IS_TOUCH, autoSplit: false },
    { autoTiming: false, autoReturn: false, autoSplit: false },
  ],
  p2Relative: false,
  touchControls: true,
  vibration: true,
  stamina: true,
  renderer: 'classic',
  matchCourt: 'standard',
});

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSettings();
    const d = defaultSettings();
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      players: [
        { ...d.players[0], ...(s.players?.[0] ?? {}) },
        { ...d.players[1], ...(s.players?.[1] ?? {}) },
      ],
      p2Relative: s.p2Relative ?? d.p2Relative,
      touchControls: s.touchControls ?? d.touchControls,
      vibration: s.vibration ?? d.vibration,
      stamina: typeof s.stamina === 'boolean' ? s.stamina : d.stamina,
      renderer: s.renderer === 'v2' ? 'v2' : d.renderer,
      matchCourt: s.matchCourt === 'evening' ? 'evening' : d.matchCourt,
    };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // приватний режим браузера — просто не зберігаємо
  }
}
