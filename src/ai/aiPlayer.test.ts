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

describe('AI punishes position (docs/specs/S001-court-positioning.md §3.5)', () => {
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

describe('AI punishes position: where it may and may not (docs/specs/S001-court-positioning.md §3.5)', () => {
  type Choose = { chooseShot(contact: { x: number; y: number; z: number }, incoming?: number, lead?: number): { family: string; aim: unknown } };
  /** Удар AI (P2) з точки контакту, коли суперник (P1) стоїть на глибині oppY, а база в нього 3.6. */
  const choose = (level: AiLevelId, contact: { x: number; y: number; z: number }, oppY: number, seed: number) => {
    const w = new World();
    const opp = w.playerOf(1);
    opp.pos = { x: 0, y: oppY };
    opp.vel = { x: 0, y: 0 };
    opp.base = { x: 0, y: 3.6 };
    const ai = new AiPlayer(w, -1, AI_LEVELS[level], seeded(seed)) as unknown as Choose;
    return ai.chooseShot(contact, 0);
  };
  const flatShare = (contact: { x: number; y: number; z: number }, oppY: number) => {
    let n = 0;
    for (let s = 1; s <= 200; s++) if (choose('hard', contact, oppY, s).family === 'flat') n++;
    return n / 200;
  };

  it('S001-I14: an opponent at the net draws deep Flat shots from the rear court', () => {
    const rear = { x: 0, y: -5.5, z: 2.6 };
    expect(flatShare(rear, 1.0)).toBeGreaterThan(flatShare(rear, 3.6) + 0.3);
  });

  it('S001-I14: never instead of a kill above the net, nor from push height at the net', () => {
    for (const contact of [{ x: 0, y: -1.0, z: 2.4 }, { x: 0, y: -1.0, z: 1.4 }]) {
      for (let s = 1; s <= 50; s++) expect(choose('hard', contact, 1.0, s)).toEqual(choose('hard', contact, 3.6, s));
    }
  });

  it('S001-I15: only Hard plays against the run', () => {
    expect(AI_LEVELS.easy.wrongFoot).toBe(0);
    expect(AI_LEVELS.medium.wrongFoot).toBe(0);
    expect(AI_LEVELS.hard.wrongFoot).toBeGreaterThan(0);
  });
});

describe('AI punishes position by level (docs/specs/S001-court-positioning.md §3.5)', () => {
  type Choose = { chooseShot(contact: { x: number; y: number; z: number }, incoming?: number, lead?: number): { family: string } };
  /** Наскільки частіше AI грає пласко за спину, коли суперник (P1) біля сітки, ніж коли він на базі. */
  const punishLift = (level: AiLevelId, contact: { x: number; y: number; z: number }) => {
    const share = (oppY: number) => {
      let n = 0;
      for (let s = 1; s <= 600; s++) {
        const w = new World();
        const opp = w.playerOf(1);
        opp.pos = { x: 0, y: oppY };
        opp.vel = { x: 0, y: 0 };
        opp.base = { x: 0, y: 3.6 };
        const ai = new AiPlayer(w, -1, AI_LEVELS[level], seeded(s)) as unknown as Choose;
        if (ai.chooseShot(contact, 0).family === 'flat') n++;
      }
      return n / 600;
    };
    return share(1.0) - share(3.6);
  };

  it('S001-I13: the weaker the level, the less an opponent out of position changes its shot', () => {
    for (const contact of [{ x: 0, y: -1.0, z: 0.6 }, { x: 0, y: -5.5, z: 2.6 }]) {
      const [easy, medium, hard] = (['easy', 'medium', 'hard'] as AiLevelId[]).map((l) => punishLift(l, contact));
      expect(easy).toBeLessThan(medium);
      expect(medium).toBeLessThan(hard);
      expect(easy).toBeLessThan(0.1);
    }
  });
});

describe('AI knows the net height ladder (docs/specs/S001-court-positioning.md §3.7)', () => {
  type Choose = { chooseShot(contact: { x: number; y: number; z: number }, incoming?: number, lead?: number): { family: string } };
  /** Частка net shot (Soft) AI біля сітки за висоти контакту z; суперник на своїй базі. */
  const softShare = (level: AiLevelId, z: number) => {
    let n = 0;
    for (let s = 1; s <= 600; s++) {
      const w = new World();
      const opp = w.playerOf(1);
      opp.pos = { x: 0, y: 3.6 };
      opp.vel = { x: 0, y: 0 };
      opp.base = { x: 0, y: 3.6 };
      const ai = new AiPlayer(w, -1, AI_LEVELS[level], seeded(s)) as unknown as Choose;
      if (ai.chooseShot({ x: 0, y: -1.0, z }, 0).family === 'soft') n++;
    }
    return n / 600;
  };

  it('S001-I18: from low under the net the AI plays fewer net shots, and a stronger level drops them more', () => {
    const drop = (level: AiLevelId) => softShare(level, 0.85) - softShare(level, 0.45);
    expect(softShare('hard', 0.45)).toBeLessThan(softShare('hard', 0.85));
    expect(drop('easy')).toBeLessThan(drop('hard'));
  });
});

describe('AI timing at the net', () => {
  it('a lunging AI is graded by the ideal it saw, so its net replies are not frames', () => {
    let near = 0;
    let frames = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const w = new World();
      w.rand = seeded(seed * 7 + 1);
      const ais = [new AiPlayer(w, 1, AI_LEVELS.hard, seeded(seed * 13 + 2)), new AiPlayer(w, -1, AI_LEVELS.hard, seeded(seed * 17 + 3))];
      w.giveServe(1);
      for (let t = 0, end = false; t < 40 && !end; t += SIM_DT) {
        w.step([ais[0].poll(), ais[1].poll()]);
        for (const e of w.drainEvents()) {
          if (e.type === 'land') end = true;
          if (e.type !== 'contact' || Math.abs(e.contact.y) > 1.0 || e.contact.z < 1.1) continue;
          near++;
          if (e.shot === 'frame') frames++;
        }
      }
    }
    expect(near).toBeGreaterThan(50);
    expect(frames / near).toBeLessThan(0.03);
  }, 60000);
});
