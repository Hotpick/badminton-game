import { describe, expect, it } from 'vitest';
import { emptyInput } from '../input/types';
import { SIM_DT } from './constants';
import { serviceBox } from './rules';
import { solveAngleForSpeed } from './trajectory';
import { v3 } from './vec3';
import { World } from './world';

describe('world', () => {
  it('a smash at a standing player hits the body', () => {
    const w = new World();
    const me = w.players[0];
    me.pos = { x: 0, y: 3.6 };
    const from = v3(0, -4, 2.8);
    // Ціль — трохи за гравцем, щоб траєкторія пройшла крізь тулуб.
    const sol = solveAngleForSpeed(from, { x: 0, y: 4.6 }, 80)!;
    w.launch(from, sol.vel, -1);
    const events = [];
    for (let t = 0; t < 1.5; t += SIM_DT) {
      w.step([emptyInput(), null]);
      events.push(...w.drainEvents());
    }
    expect(events.some((e) => e.type === 'body' && e.side === 1)).toBe(true);
  });

  it('keeps a player inside the service court before the serve', () => {
    const w = new World();
    w.confine[0] = serviceBox(1, true);
    w.players[0].pos = { x: 1, y: 3 };
    for (let t = 0; t < 2; t += SIM_DT) w.step([{ ...emptyInput(), move: { x: -1, y: -1 } }, null]);
    expect(w.players[0].pos.x).toBeGreaterThanOrEqual(0);
    expect(w.players[0].pos.y).toBeGreaterThan(1.98);
  });
});
