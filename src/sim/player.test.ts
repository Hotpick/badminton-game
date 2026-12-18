import { describe, expect, it } from 'vitest';
import { PlayerInput, emptyInput } from '../input/types';
import { SIM_DT } from './constants';
import { PLAYER, PlayerState, READY, SHOT_RECOVERY, STAMINA, createPlayer, gradeSplit, inReach, readiness, startLunge, startShotRecovery, stepPlayer } from './player';
import { newSwing } from './swing';
import { v3 } from './vec3';

const noAssist = { autoReturn: false };
const hold = (x: number, y: number): PlayerInput => ({ ...emptyInput(), move: { x, y } });

function run(p: PlayerState, input: PlayerInput | ((t: number) => PlayerInput), seconds: number) {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) stepPlayer(p, typeof input === 'function' ? input(i * SIM_DT) : input, noAssist);
}

/** Час, за який гравець пробігає `dist` метрів у напрямку (x, y). */
function timeToCover(p: PlayerState, x: number, y: number, dist: number): number {
  const start = { ...p.pos };
  let t = 0;
  while (Math.hypot(p.pos.x - start.x, p.pos.y - start.y) < dist && t < 5) {
    stepPlayer(p, hold(x, y), noAssist);
    t += SIM_DT;
  }
  return t;
}

describe('player movement', () => {
  it('a full charge roots the player; a fresh swing barely slows them', () => {
    const dist = (power: number | null) => {
      const p = createPlayer(1);
      p.pos = { x: -2, y: 4 };
      if (power !== null) p.swing = { ...newSwing('power'), power };
      run(p, hold(1, 0), 0.6);
      return p.pos.x + 2;
    };
    const free = dist(null);
    expect(dist(0)).toBeGreaterThan(0.8 * free);
    expect(dist(1)).toBeLessThan(0.5 * free);
  });

  it('runs forward faster than backwards (P1 forward = up the screen)', () => {
    const a = createPlayer(1);
    a.pos.y = 6.5;
    run(a, hold(0, -1), 1);
    const b = createPlayer(1);
    b.pos.y = 1;
    run(b, hold(0, 1), 1);
    expect(Math.abs(a.vel.y)).toBeCloseTo(PLAYER.speedForward, 1);
    expect(Math.abs(b.vel.y)).toBeCloseTo(PLAYER.speedBack, 1);
  });

  it('P2 forward is down the screen', () => {
    const p = createPlayer(-1);
    p.pos.y = -6.5;
    run(p, hold(0, 1), 1);
    expect(p.vel.y).toBeCloseTo(PLAYER.speedForward, 1);
  });

  it('has inertia: does not stop instantly', () => {
    const p = createPlayer(1);
    run(p, hold(1, 0), 1);
    stepPlayer(p, emptyInput(), noAssist);
    expect(Math.abs(p.vel.x)).toBeGreaterThan(3);
    run(p, emptyInput(), 0.4);
    expect(Math.abs(p.vel.x)).toBeLessThan(0.01);
  });

  it('cannot cross the net or leave the playing area', () => {
    const p = createPlayer(1);
    run(p, hold(0, -1), 3);
    expect(p.pos.y).toBeGreaterThanOrEqual(PLAYER.netGap - 1e-9);
    run(p, hold(1, 0), 3);
    expect(p.pos.x).toBeLessThanOrEqual(3.05 + PLAYER.outOfCourt + 1e-9);
  });
});

describe('split-step', () => {
  it('is a short hop (~0.2 s) and makes the first 1.5 m faster', () => {
    const plain = createPlayer(1);
    const tPlain = timeToCover(plain, 1, 0, 1.5);

    const s = createPlayer(1);
    stepPlayer(s, { ...emptyInput(), splitPressed: true }, noAssist);
    let air = SIM_DT;
    while (s.mode === 'split') {
      stepPlayer(s, emptyInput(), noAssist);
      air += SIM_DT;
    }
    expect(air).toBeGreaterThan(0.17);
    expect(air).toBeLessThan(0.24);
    const tSplit = timeToCover(s, 1, 0, 1.5);
    expect(tSplit).toBeLessThan(tPlain - 0.08);
  });

  it('grades timing against the opponent hit', () => {
    expect(gradeSplit(10.02, 10)).toBe('perfect');
    expect(gradeSplit(9.88, 10)).toBe('good');
    expect(gradeSplit(9.7, 10)).toBe('early');
    expect(gradeSplit(10.25, 10)).toBe('late');
    expect(gradeSplit(null, 10)).toBe('none');
  });
});

describe('lunge and jump', () => {
  it('scripted lunge extends reach, then a recovery', () => {
    const p = createPlayer(1);
    p.pos = { x: 0, y: 2.5 };
    const far = v3(0, 0.9, 0.5);
    expect(inReach(p, far)).toBe(false);
    stepPlayer(p, { ...hold(0, -1), lungePressed: true }, noAssist);
    expect(p.mode).toBe('lunge');
    let reached = false;
    for (let t = 0; t < 0.4; t += SIM_DT) {
      stepPlayer(p, hold(0, -1), noAssist);
      reached ||= inReach(p, far);
    }
    expect(reached).toBe(true);
    expect(p.mode).toBe('recover');
    expect(p.balance).toBeLessThan(1);
  });

  it('jump button = jump of ~0.45 m that raises overhead reach', () => {
    const p = createPlayer(1);
    const high = v3(0, p.pos.y, 3.1);
    expect(inReach(p, high)).toBe(false);
    stepPlayer(p, { ...emptyInput(), explosivePressed: true }, noAssist);
    expect(p.mode).toBe('jump');
    let maxZ = 0;
    let reached = false;
    while (p.mode === 'jump') {
      stepPlayer(p, emptyInput(), noAssist);
      maxZ = Math.max(maxZ, p.z);
      reached ||= inReach(p, high);
    }
    expect(maxZ).toBeGreaterThan(0.4);
    expect(maxZ).toBeLessThan(0.5);
    expect(reached).toBe(true);
  });
});

describe('stamina', () => {
  it('charges less for a jump or lunge without a run-up', () => {
    const jump = { ...emptyInput(), explosivePressed: true };
    const standing = createPlayer(1, true);
    const running = createPlayer(1, true);
    running.vel.y = -PLAYER.speedForward;
    stepPlayer(standing, jump, noAssist);
    stepPlayer(running, jump, noAssist);
    expect(standing.fatigue).toBe(STAMINA.jumpCost);
    expect(running.fatigue).toBeCloseTo(STAMINA.jumpCost + STAMINA.jumpRunUpCost);

    standing.fatigue = 0;
    running.fatigue = 0;
    running.vel.y = -PLAYER.speedForward;
    startLunge(standing, { x: 0, y: -1 });
    startLunge(running, { x: 0, y: -1 });
    expect(standing.fatigue).toBe(STAMINA.lungeCost);
    expect(running.fatigue).toBeCloseTo(STAMINA.lungeCost + STAMINA.lungeRunUpCost);
  });

  it('slows the push-off after a series of lunges and jumps', () => {
    const fresh = createPlayer(1, true);
    const tired = createPlayer(1, true);
    const jump = { ...emptyInput(), explosivePressed: true };

    for (const dir of [1, -1, 1, -1]) {
      startLunge(tired, { x: 0, y: dir });
      while (tired.mode === 'lunge') stepPlayer(tired, emptyInput(), noAssist);
    }

    fresh.pos = { ...tired.pos };
    for (const p of [fresh, tired]) {
      stepPlayer(p, jump, noAssist);
      while (p.mode === 'jump') stepPlayer(p, emptyInput(), noAssist);
    }
    expect(tired.z).toBe(fresh.z);
    expect(tired.modeDuration).toBe(fresh.modeDuration);
    expect(tired.fatigue).toBeGreaterThan(fresh.fatigue!);

    run(fresh, hold(1, 0), PLAYER.jumpRecover);
    run(tired, hold(1, 0), PLAYER.jumpRecover);
    expect(tired.vel.x).toBeLessThan(fresh.vel.x);

    run(fresh, hold(1, 0), 0.4);
    run(tired, hold(1, 0), 0.4);
    expect(tired.vel.x).toBeCloseTo(fresh.vel.x);
    const fatigueAfterRun = tired.fatigue!;
    run(tired, emptyInput(), 1);
    expect(tired.fatigue).toBeLessThan(fatigueAfterRun);
  });
});

describe('assist', () => {
  it('auto-return drifts back to base when idle', () => {
    const p = createPlayer(1);
    p.pos = { x: 2, y: 1 };
    for (let t = 0; t < 3; t += SIM_DT) stepPlayer(p, emptyInput(), { autoReturn: true });
    expect(Math.hypot(p.pos.x, p.pos.y - PLAYER.baseDepth)).toBeLessThan(0.2);
  });

  it('S001-I8: auto-return goes to the current base, not the fixed centre', () => {
    const p = createPlayer(1);
    p.base = { x: -0.5, y: 2.6 };
    for (let t = 0; t < 3; t += SIM_DT) stepPlayer(p, emptyInput(), { autoReturn: true });
    expect(Math.hypot(p.pos.x + 0.5, p.pos.y - 2.6)).toBeLessThan(0.2);
  });
});

describe('readiness and recovery after a shot (docs/specs/S001-court-positioning.md)', () => {
  it('S001-I1: readiness builds up while standing and resets while running', () => {
    const p = createPlayer(1);
    run(p, hold(0, 1), 0.5);
    expect(readiness(p)).toBe(0);
    run(p, emptyInput(), 0.15); // braking from a run
    run(p, emptyInput(), READY.time + 0.05);
    expect(readiness(p)).toBe(1);
  });

  it('S001-I2: a lunge counts as ready', () => {
    const p = createPlayer(1);
    run(p, hold(0, -1), 0.4);
    expect(readiness(p)).toBe(0);
    startLunge(p, { x: 0, y: -1 });
    expect(readiness(p)).toBe(1);
  });

  it('S001-I5: recovery after a shot slows the first step; a jump smash costs the most', () => {
    const away = (shot: (p: PlayerState) => void) => {
      const p = createPlayer(1);
      shot(p);
      run(p, hold(1, 0), 0.3);
      return p.pos.x;
    };
    const free = away(() => {});
    const side = away((p) => startShotRecovery(p, false));
    const overhead = away((p) => startShotRecovery(p, true));
    expect(side).toBeLessThan(free);
    expect(overhead).toBeLessThan(side);
    const p = createPlayer(1);
    p.mode = 'jump';
    startShotRecovery(p, true);
    expect(p.shotRecovery).toBe(SHOT_RECOVERY.jump);
  });

  it('S001-I6: a lunge keeps its own recovery', () => {
    const p = createPlayer(1);
    startLunge(p, { x: 0, y: -1 });
    startShotRecovery(p, false);
    expect(p.shotRecovery).toBe(0);
  });
});
