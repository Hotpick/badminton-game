/**
 * Спливні написи над кортом (назва удару, таймінг). HTML поверх canvas — чіткий текст при будь-якому масштабі.
 */
let el: HTMLDivElement | null = null;
let timer = 0;

export function toast(lines: { text: string; cls?: string }[], ms = 1100): void {
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.getElementById('stage')!.appendChild(el);
  }
  el.innerHTML = lines.map((l) => `<div class="${l.cls ?? ''}">${l.text}</div>`).join('');
  el.classList.remove('show');
  void el.offsetWidth; // перезапуск анімації
  el.classList.add('show');
  clearTimeout(timer);
  timer = window.setTimeout(() => el?.classList.remove('show'), ms);
}
