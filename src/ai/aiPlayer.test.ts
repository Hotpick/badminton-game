import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../sim/constants';
import { solveForApex } from '../sim/trajectory';
import { World } from '../sim/world';
import { AI_LEVELS, AiLevelId, AiPlayer, outOfPosition } from './aiPlayer';
import { playRally, seeded } from './sim.testutil';

function series(a: AiLevelId, b: AiLevelId, n: number) {
  let wins = 0;
  let shots = 0;
  for (let s = 0; s < n; s++) {
    const r = playRally(a, b, s, s % 2 ? 1 : -1);
    if (r.winner === 1) wins++;
    shots += r.shots;
  }
  return { wins, avg: shots / n };
}

describe('AI player', () => {
  it('equal levels keep realistic rallies', () => {
    const r = series('medium', 'medium', 24);
    expect(r.avg).toBeGreaterThan(4);
  }, 30000);

  it('hard beats easy most of the time', () => {
    const r = series('hard', 'easy', 30);
    expect(r.wins).toBeGreaterThanOrEqual(21);
  }, 30000);

  it('medium beats easy more often than not', () => {
    const r = series('medium', 'easy', 30);
    expect(r.wins).toBeGreaterThan(15);
  }, 30000);

  /** Опонент (P1) б'є високий удар у задану точку на половині AI; що зробить AI? */
  function deepBall(level: AiLevelId, targetY: number): { hit: boolean } {
    const w = new World();
    w.rand = seeded(5);
    const ai = new AiPlayer(w, -1, AI_LEVELS[level], seeded(6));
    const from = { x: 0, y: 3.5, z: 2.4 };
    const sol = solveForApex(from, { x: 0.5, y: targetY }, 7.5)!;
    w.launch(from, sol.vel, 1);
    let hit = false;
    for (let t = 0; t < 5 && !hit; t += SIM_DT) {
      w.step([null, ai.poll()]);
      for (const e of w.drainEvents()) {
        if (e.type === 'contact' && e.side === -1) hit = true;
        if (e.type === 'land') return { hit };
      }
    }
    return { hit };
  }

  it('hard AI leaves a clear going clearly out and returns one landing in', () => {
    expect(deepBall('hard', -7.3).hit).toBe(false);
    expect(deepBall('hard', -6.2).hit).toBe(true);
  }, 20000);

  it('does not use assists', () => {
    const w = new World();
    w.assist[1] = { autoReturn: true, autoTiming: true, autoSplit: true };
    new AiPlayer(w, -1, AI_LEVELS.hard);
    expect(w.assist[1]).toEqual({ autoReturn: false, autoTiming: false, autoSplit: false });
  });
});

describe('AI punishes position (docs/court-positioning.md §3.5)', () => {
  const opp = (y: number, vy = 0, baseY = 3.6) => ({ pos: { x: 0, y }, vel: { x: 0, y: vy }, base: { x: 0, y: baseY } });

  it('S001-I12: an opponent on their base is in position; one at the net or well in front of the base is not', () => {
    expect(outOfPosition(opp(3.6), 0.6)).toBe(0);
    expect(outOfPosition(opp(4.5), 0.6)).toBe(0);
    expect(outOfPosition(opp(1.2), 0.6)).toBe(1);
    expect(outOfPosition(opp(2.6), 0.6)).toBeGreaterThan(0.5);
    expect(outOfPosition(opp(-1.2, 0, -3.6), 0.6)).toBe(1);
  });

  it('S001-I12: reads where the opponent will be: running back to the base counts', () => {
    expect(outOfPosition(opp(2.6, 3), 0.6)).toBeLessThan(outOfPosition(opp(2.6, 0), 0.6));
  });

  it('S001-I13: stronger levels punish more and return to base more strictly', () => {
    const { easy, medium, hard } = AI_LEVELS;
    expect(easy.punish).toBeLessThan(medium.punish);
    expect(medium.punish).toBeLessThan(hard.punish);
    expect(easy.returnDelay).toBeGreaterThan(hard.returnDelay);
    expect(easy.returnError).toBeGreaterThan(hard.returnError);
  });
});
