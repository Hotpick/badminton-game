import type { MatchState } from '../sim/rules';
import { STAMINA } from '../sim/player';

/** Табло в кутку корту (HTML поверх canvas). */
export class Scoreboard {
  private readonly el: HTMLDivElement;
  private meters: HTMLMeterElement[] = [];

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
        <meter class="stamina" aria-label="Витривалість ${this.names[p]}" min="0" max="100"
          low="${100 * (1 - STAMINA.fatigueThreshold)}" high="100" optimum="100" value="100" hidden></meter>
        ${m.history.map((g) => `<span class="past">${g[p]}</span>`).join('')}
        ${m.winner === null ? `<span class="pts">${m.points[p]}</span>` : ''}
      </div>`;
    this.el.innerHTML = `${row(0)}${row(1)}<div class="sys">${m.system.name} · гейм ${m.game + 1}</div>`;
    this.meters = Array.from(this.el.querySelectorAll<HTMLMeterElement>('.stamina'));
  }

  updateStamina(p1: number | null, p2: number | null): void {
    this.meters.forEach((meter, index) => {
      const fatigue = index === 0 ? p1 : p2;
      const hidden = fatigue === null;
      if (meter.hidden !== hidden) meter.hidden = hidden;
      if (fatigue === null) return;
      const value = Math.round(100 * (1 - fatigue));
      if (meter.value !== value) meter.value = value;
    });
  }

  dispose(): void {
    this.el.remove();
  }
}
