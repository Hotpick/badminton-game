/**
 * Сенсорний пристрій (телефон/планшет): грубий вказівник без миші.
 * Для перевірки на комп'ютері — `?touch=1` в адресі (і `?touch=0`, щоб вимкнути).
 */
export function detectTouch(): boolean {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}

export const IS_TOUCH = detectTouch();

/** Підключені геймпади (браузер показує їх лише після натискання кнопки на геймпаді). */
export function connectedPads(): number[] {
  return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g).map((g) => g.index);
}

/**
 * Чи грає P1 кнопками на екрані: сенсорний пристрій, кнопки увімкнені в налаштуваннях і немає геймпада.
 * Тоді авто split-step примусово увімкнений — окремої кнопки для нього немає.
 */
export function touchControlsOn(s: { touchControls: boolean }): boolean {
  return IS_TOUCH && s.touchControls && connectedPads().length === 0;
}

/** Горизонтальне положення телефона: на мобільному гра тільки вертикально. */
export const landscapeQuery = matchMedia('(orientation: landscape)');

/** Вузьке вікно браузера: вмикаємо мобільний інтерфейс (без екранних кнопок, якщо це не сенсор). */
export const narrowQuery = matchMedia('(max-width: 760px)');

/** Чи активний мобільний (вертикальний) інтерфейс. */
export function isMobileLayout(): boolean {
  return IS_TOUCH || narrowQuery.matches;
}

/** Стан, від якого залежить, що показувати поверх корту (CSS-класи на <html>). */
export function syncUiClasses(state: { menu: boolean; paused: boolean }): void {
  const c = document.documentElement.classList;
  c.toggle('mobile', isMobileLayout());
  c.toggle('menu-open', state.menu);
  c.toggle('paused', state.paused && !state.menu);
}

if (IS_TOUCH) document.documentElement.classList.add('touch');
if (isMobileLayout()) document.documentElement.classList.add('mobile');
