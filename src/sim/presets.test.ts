import { describe, expect, it } from 'vitest';
import { inSinglesCourt } from './constants';
import { SHOT_PRESETS } from './shotPresets';
import { predictFlight, solveShot } from './trajectory';
import { v3 } from './vec3';

describe('shot presets', () => {
  for (const p of SHOT_PRESETS) {
    it(`${p.name}: lands on target, in court, over the net`, () => {
      const from = v3(p.fromX ?? 0, p.fromDepth, p.contactZ);
      const target = { x: p.targetX, y: -p.targetDepth };
      const sol = solveShot(from, target, p.solve)!;
      expect(sol).not.toBeNull();
      expect(sol.error).toBeLessThan(0.05);
      const f = predictFlight(from, sol.vel, false);
      expect(f.hitNet).toBe(false);
      if (p.solve.kind === 'netClearance') {
        expect(Math.abs(f.netClearance! - p.solve.m)).toBeLessThan(0.012);
      }
      expect(inSinglesCourt(f.landing!.x, f.landing!.y)).toBe(true);
      // Реалістичні межі початкової швидкості: 10–450 км/год.
      expect(sol.speed * 3.6).toBeGreaterThan(10);
      expect(sol.speed * 3.6).toBeLessThan(450);
    });
  }
});
