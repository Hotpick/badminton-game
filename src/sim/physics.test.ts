import { describe, expect, it } from 'vitest';
import { COURT, SIM_DT } from './constants';
import { createShuttle, launchShuttle, stepShuttle } from './shuttle';
import { predictFlight, solveAngleForSpeed, solveSpeedForAngle } from './trajectory';
import { len, v3 } from './vec3';

describe('shuttle physics', () => {
  it('reaches terminal velocity ≈ 6.8 m/s when dropped', () => {
    const s = createShuttle();
    launchShuttle(s, v3(0, 3, 50), v3());
    for (let i = 0; i < 5 / SIM_DT; i++) stepShuttle(s);
    expect(len(s.vel)).toBeGreaterThan(6.6);
    expect(len(s.vel)).toBeLessThan(6.85);
  });

  it('a 100 m/s smash loses most of its speed within ~4 m', () => {
    const s = createShuttle();
    launchShuttle(s, v3(0, 4, 2.7), v3(0, -100, -10));
    while (s.pos.y > 0 && s.phase === 'flight') stepShuttle(s);
    // реальні дані: волан втрачає ~половину швидкості до сітки
    expect(len(s.vel)).toBeLessThan(60);
  });

  it('keeps a fixed-speed smash landing within 0.1 mm across time steps', () => {
    const fly = (hz: number) => {
      const shuttle = createShuttle();
      launchShuttle(shuttle, v3(0, 4, 2.7), v3(0, -100, -10));
      for (let tick = 0; tick < hz && shuttle.phase === 'flight'; tick++) {
        stepShuttle(shuttle, 1 / hz);
      }
      expect(shuttle.phase).toBe('landed');
      expect(shuttle.hitNet).toBe(false);
      return shuttle;
    };
    const reference = fly(1920);
    for (const hz of [60, 120, 240, 480]) {
      const flight = fly(hz);
      expect(Math.abs(flight.landing!.y - reference.landing!.y)).toBeLessThan(0.0001);
      expect(Math.abs(flight.netClearance! - reference.netClearance!)).toBeLessThan(0.0001);
      expect(Math.abs(flight.flightTime - reference.flightTime)).toBeLessThan(0.0001);
    }
  });

  it('falls almost vertically at the end of a high clear (steep descent)', () => {
    const p = predictFlight(v3(0, 5.8, 2.6), v3(0, -30, 30));
    const n = p.samples.length;
    const a = p.samples[n - 3];
    const b = p.samples[n - 1];
    const horiz = Math.hypot(b.x - a.x, b.y - a.y);
    expect(a.z - b.z).toBeGreaterThan(horiz * 2);
  });

  it('hits the net when launched low and flat', () => {
    const p = predictFlight(v3(0, 3, 0.5), v3(0, -15, 1));
    expect(p.hitNet).toBe(true);
    expect(p.landing!.y).toBeGreaterThan(0);
  });
});

describe('launch solvers', () => {
  it('solveSpeedForAngle lands within 5 cm of target', () => {
    const from = v3(1, 5.8, 2.6);
    const target = { x: -1.5, y: -(COURT.halfLength - 0.3) };
    const sol = solveSpeedForAngle(from, target, (45 * Math.PI) / 180)!;
    expect(sol).not.toBeNull();
    const p = predictFlight(from, sol.vel, false);
    expect(Math.hypot(p.landing!.x - target.x, p.landing!.y - target.y)).toBeLessThan(0.05);
  });

  it('solveAngleForSpeed finds a downward smash', () => {
    const from = v3(0, 4.5, 2.7);
    const target = { x: 2, y: -5.5 };
    const sol = solveAngleForSpeed(from, target, 85)!;
    expect(sol).not.toBeNull();
    expect(sol.elevationRad).toBeLessThan(0);
    expect(sol.error).toBeLessThan(0.05);
    const p = predictFlight(from, sol.vel, false);
    expect(p.hitNet).toBe(false);
  });

  it('a too-steep smash target is reported as unreachable, closest shot clears the net', () => {
    const from = v3(0, 4.5, 2.7);
    const sol = solveAngleForSpeed(from, { x: 0, y: -2 }, 85)!;
    expect(sol.error).toBeGreaterThan(0.5);
    const p = predictFlight(from, sol.vel, false);
    expect(p.hitNet).toBe(false);
    expect(p.netClearance!).toBeLessThan(0.05);
  });

  it('returns null for an unreachable clear (drag limits range)', () => {
    expect(solveSpeedForAngle(v3(0, 6, 1), { x: 0, y: -60 }, 0.6)).toBeNull();
  });
});
