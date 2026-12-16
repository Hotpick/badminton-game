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

/** Вертикальне положення телефона: гра тільки горизонтально. */
export const portraitQuery = matchMedia('(orientation: portrait)');

/** Стан, від якого залежить, що показувати поверх корту (CSS-класи на <html>). */
export function syncUiClasses(state: { menu: boolean; paused: boolean }): void {
  const c = document.documentElement.classList;
  c.toggle('menu-open', state.menu);
  c.toggle('paused', state.paused && !state.menu);
}

if (IS_TOUCH) document.documentElement.classList.add('touch');
