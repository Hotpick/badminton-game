/** Налаштування гравців, що зберігаються між сесіями (localStorage). */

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
}

const KEY = 'badminton.settings.v1';

export const defaultSettings = (): Settings => ({
  players: [
    { autoTiming: false, autoReturn: false, autoSplit: false },
    { autoTiming: false, autoReturn: false, autoSplit: false },
  ],
  p2Relative: false,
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
