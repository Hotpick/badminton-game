import type { MatchState } from '../sim/rules';

/** Табло в кутку корту (HTML поверх canvas). */
export class Scoreboard {
  private readonly el: HTMLDivElement;

  constructor(private readonly names: [string, string]) {
    this.el = document.createElement('div');
    this.el.id = 'scoreboard';
    document.getElementById('stage')!.appendChild(this.el);
  }

  render(m: MatchState): void {
    const row = (p: 0 | 1) => `
      <div class="row ${m.winner === p ? 'won' : ''}">
        <span class="serve">${m.winner === null && m.server === p ? '●' : ''}</span>
        <span class="name p${p + 1}">${this.names[p]}</span>
        ${m.history.map((g) => `<span class="past">${g[p]}</span>`).join('')}
        ${m.winner === null ? `<span class="pts">${m.points[p]}</span>` : ''}
      </div>`;
    this.el.innerHTML = `${row(0)}${row(1)}<div class="sys">${m.system.name} · гейм ${m.game + 1}</div>`;
  }

  dispose(): void {
    this.el.remove();
  }
}
