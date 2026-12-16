import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../sim/constants';
import { World } from '../sim/world';
import { TrainingBot } from './trainingBot';

/** Детермінований генератор (mulberry32). */
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('training bot', () => {
  it('two bots keep rallies going', () => {
    const lengths: number[] = [];
    for (let r = 0; r < 8; r++) {
      const w = new World();
      w.rand = seeded(100 + r);
      const a = new TrainingBot(w, 1, 0.2, seeded(r));
      const b = new TrainingBot(w, -1, 0.2, seeded(50 + r));
      w.players[0].pos = { x: 0.45, y: 2.6 };
      w.giveServe(1);
      let shots = 0;
      for (let t = 0; t < 40; t += SIM_DT) {
        w.step([a.poll(), b.poll()]);
        const ev = w.drainEvents();
        shots += ev.filter((e) => e.type === 'contact').length;
        if (ev.some((e) => e.type === 'land' || e.type === 'body')) break;
      }
      lengths.push(shots);
    }
    const avg = lengths.reduce((x, y) => x + y, 0) / lengths.length;
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(1);
    expect(avg).toBeGreaterThan(3);
  }, 20000);
});
