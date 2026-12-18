import { describe, expect, it } from 'vitest';
import { emptyInput } from '../input/types';
import { createPlayer, stepPlayer } from '../sim/player';
import { SHOT_NAMES, type ShotType } from '../sim/shots';
import { newSwing, stepSwing } from '../sim/swing';
import { v3, type Vec3 } from '../sim/vec3';
import { AthletePose } from './athletePose';

describe.each([1, -1] as const)('athlete on side %i', side => {
  it.each(Object.keys(SHOT_NAMES) as ShotType[])('meets the shuttle on %s without modifying physics', shot => {
    for (const forehand of [true, false]) {
      const p = createPlayer(side);
      const low = /lift|net|block/.test(shot);
      const high = /smash|drop|clear|slice/.test(shot);
      if (low) {
        const input = { ...emptyInput(), lungePressed: true, move: { x: 0, y: -side } };
        for (let i = 0; i < 21; i++) stepPlayer(p, input, { autoReturn: false });
        expect(p.mode).toBe('lunge');
      }
      p.swing = { ...newSwing('power'), phase: 'swing', contacted: true, forehand };
      const point = v3(side * (forehand ? 0.4 : -0.4), p.pos.y - side * 0.6, low ? 0.27 : high ? 2.45 : 1.1);
      const snapshot = structuredClone(p);
      const model = new AthletePose();
      const pose = model.sample(p, 1, point, false, { point, shot, age: 0, forehand }, null);
      expect(pose.racketHead.x).toBeCloseTo(point.x, 5);
      expect(pose.racketHead.y).toBeCloseTo(point.y, 5);
      expect(pose.racketHead.z).toBeCloseTo(point.z, 5);
      expect(p).toEqual(snapshot);
    }
  });

  it('rolls the lead shoe from heel to sole without moving its plant point', () => {
    const player = createPlayer(side);
    const model = new AthletePose();
    const poses = [];
    for (let tick = 0; tick <= 43; tick++) {
      const input = emptyInput();
      input.move = { x: 0.8 * side, y: -0.6 * side };
      input.lungePressed = tick === 2;
      stepPlayer(player, input, { autoReturn: false });
      poses.push(model.sample(player, 1, null, false, null, null));
    }
    expect(poses[15].leadToeLift).toBe(0);
    expect(poses[27].leadToeLift).toBeGreaterThan(0.9);
    expect(poses[39].leadToeLift).toBe(0);
    for (const pose of poses.slice(29)) expect(pose.footR).toEqual(poses[29].footR);
  });

  it('keeps joints finite through split, jump, braking and recovery', () => {
    const p = createPlayer(side);
    const model = new AthletePose();
    for (let tick = 0; tick < 320; tick++) {
      const input = emptyInput();
      input.splitPressed = tick === 0;
      input.explosivePressed = tick === 50;
      input.lungePressed = tick === 210;
      if (tick >= 130 && tick < 225) input.move.x = tick < 180 ? 1 : -1;
      stepPlayer(p, input, { autoReturn: false });
      const pose = model.sample(p, 0.5, null, false, null, null);
      for (const value of Object.values(pose)) {
        const coords = typeof value === 'number' ? [value] : Object.values(value);
        expect(coords.every(Number.isFinite)).toBe(true);
      }
    }
  });
});

describe('animation timing', () => {
  it('freezes the pose on pause and raises the free hand after a win', () => {
    const p = createPlayer(1);
    p.time = 1;
    const model = new AthletePose();
    const ready = model.sample(p, 0.5, null, false, null, null);
    expect(model.sample(p, 0.5, null, false, null, null)).toEqual(ready);
    const win = model.sample(p, 0.5, null, false, null, { won: true, age: 0.4 });
    const loss = model.sample(p, 0.5, null, false, null, { won: false, age: 0.4 });
    expect(win.handL.z).toBeGreaterThan(ready.handL.z);
    expect(loss.head.z).toBeLessThan(ready.head.z);
  });

  it('distinguishes a smash follow-through from a drop at the same contact', () => {
    const p = createPlayer(1);
    const point = v3(0.35, 3.2, 2.45);
    const swing = (shot: ShotType) => new AthletePose().sample(p, 1, null, false, {
      shot, point, age: 0.15, forehand: true,
    }, null);
    expect(swing('drop').racketHead.z - swing('smash').racketHead.z).toBeGreaterThan(0.4);
  });
});

describe.each([1, -1] as const)('footwork on side %i', side => {
  it.each([-1, 0, 1])('plants the racket foot through compression, direction %i', x => {
    const p = createPlayer(side);
    const model = new AthletePose();
    const frames = Array.from({ length: 85 }, (_, i) => {
      const input = emptyInput();
      input.lungePressed = i === 0;
      if (!i) input.move = { x, y: -side * (x ? 0.25 : 1) };
      stepPlayer(p, input, { autoReturn: false });
      return model.sample(p, 1, null, false, null, null);
    });
    const plant = frames[26].footR;
    expect(frames[13].footR.z).toBeGreaterThan(0.1);
    for (const { footR } of frames.slice(26, 45)) {
      expect(footR.z).toBeCloseTo(0);
      expect(Math.hypot(footR.x - plant.x, footR.y - plant.y)).toBeLessThan(0.025);
    }
    expect(frames[33].hipR.z).toBeLessThan(frames[26].hipR.z);
    expect(frames[61].footR.z).toBeGreaterThan(0.06);
    expect(frames[84].hipR.z).toBeGreaterThan(0.84);
  });

  it.each([-1, 0, 1])('keeps the racket shoulder back on every retreat and squares up after stopping, direction %i', x => {
    const p = createPlayer(side);
    const model = new AthletePose();
    for (let i = 0; i < 145; i++) {
      const input = emptyInput();
      if (i < 65) input.move = { x: x * side, y: side };
      stepPlayer(p, input, { autoReturn: false });
      const pose = model.sample(p, 1, null, false, null, null);
      if (i === 64) {
        expect(pose.chestYaw).toBeLessThan(-1);
        expect((pose.shR.y - pose.shL.y) * side).toBeGreaterThan(0.25);
        expect((pose.hipR.y - pose.hipL.y) * side).toBeGreaterThan(0.15);
      }
      if (i === 144) expect(Math.abs(pose.chestYaw)).toBeLessThan(0.1);
    }
  });

  it('stays side-on with the racket up at the baseline while the shuttle comes and while charging', () => {
    const p = createPlayer(side);
    const model = new AthletePose();
    let squareHead = 0;
    for (let i = 0; i < 230; i++) {
      const input = emptyInput();
      if (i < 70) input.move = { x: 0, y: side };
      if (i === 150) p.swing = newSwing('power');
      if (p.swing) input.shot = { ...input.shot, power: true };
      stepPlayer(p, input, { autoReturn: false });
      // Висока свічка суперника летить до гравця.
      const shuttle = v3(0, side * (-2 + i * 0.02), 3.5);
      const pose = model.sample(p, 1, shuttle, false, null, null);
      if (i === 140) {
        expect(pose.chestYaw).toBeLessThan(-0.85);
        expect(pose.racketHead.z).toBeGreaterThan(1.85);
      }
      if (i === 229) {
        expect(p.swing?.stroke).toBe('side');
        expect(pose.chestYaw).toBeLessThan(-0.85);
        expect(pose.racketHead.z).toBeGreaterThan(1.85);
      }
      if (i === 0) squareHead = pose.racketHead.z;
    }
    expect(squareHead).toBeLessThan(1.75);
  });
});

describe.each([1, -1] as const)('jump smash on side %i', side => {
  it.each([true, false])('tucks both heels and extends for landing (contact: %s)', contacted => {
    const p = createPlayer(side);
    const model = new AthletePose();
    const input = emptyInput();
    const point = v3(side * 0.47, p.pos.y - side * 0.55, 2.8);
    let previousFeet: Vec3[] = [];
    for (let tick = 0; tick <= 88; tick++) {
      input.explosivePressed = tick === 16;
      input.shotPressed = tick === 8 ? 'power' : null;
      input.shot.power = tick >= 8 && tick < 42;
      stepPlayer(p, input, { autoReturn: false });
      p.swing = stepSwing(p.swing, input, p.time).swing;
      if (p.swing) {
        p.swing.stroke = 'overhead';
        p.swing.contacted = contacted && tick >= 48;
      }
      const hit = contacted && tick >= 48
        ? { point, age: (tick - 48) / 120, shot: 'smash-jump' as const, forehand: true }
        : null;
      const pose = model.sample(p, 1, point, false, hit, null);
      for (const [i, leg] of (['L', 'R'] as const).entries()) {
        const foot = pose[`foot${leg}`];
        const hip = pose[`hip${leg}`];
        const knee = pose[`knee${leg}`];
        if (tick === 44 || tick === 48) {
          expect(Math.abs(knee.z - foot.z)).toBeLessThan(0.18);
          const toe = pose[`toeDir${leg}`];
          expect((knee.x - foot.x) * toe.x + (knee.y - foot.y) * toe.y).toBeGreaterThan(0.38);
        }
        if (p.mode === 'jump' || tick === 88) {
          const previous = previousFeet[i];
          expect(Math.hypot(foot.x - previous.x, foot.y - previous.y, foot.z - previous.z)).toBeLessThan(0.085);
        }
        if (tick === 88) {
          expect(p.mode).toBe('recover');
          expect(foot.z).toBeCloseTo(0);
          expect(Math.hypot(foot.x - hip.x, foot.y - hip.y)).toBeLessThan(0.3);
          expect(knee.z - foot.z).toBeGreaterThan(0.38);
        }
        previousFeet[i] = foot;
      }
    }
  });
});

describe.each([1, -1] as const)('rear court rotation on side %i', side => {
  it.each(['side', 'under'] as const)('keeps a held high shot ready overhead with a %s forecast in the right corner', stroke => {
    const p = createPlayer(side);
    p.pos = p.prevPos = { x: 1.4 * side, y: 5.3 * side };
    const model = new AthletePose();
    const point = v3(0.82 * side, 4.9 * side, stroke === 'under' ? 0.5 : 1.35);
    p.swing = { ...newSwing('high'), stroke, forehand: false };
    for (let tick = 0; tick <= 42; tick++) {
      p.time = p.swing.t = tick / 120;
      p.swing.power = Math.min(1, p.time / 0.5);
      const pose = model.sample(p, 1, point, false, null, null, { point, seconds: 0.04 });
      if (tick === 42) {
        expect(pose.chestYaw).toBeLessThan(-0.3);
        expect(pose.racketHead.z).toBeGreaterThan(1.65);
      }
    }

    p.time += 1 / 120;
    const hit = { point, stroke, shot: 'lift' as const, age: 0, forehand: false };
    expect(model.sample(p, 1, point, false, hit, null).racketHead).toEqual(point);
  });

  it.each([1, -1])('uses the overhead backhand stance only in the left corner (corner %i)', corner => {
    const p = createPlayer(side);
    p.pos = { x: corner * 1.3 * side, y: 4.25 * side };
    p.prevPos = { ...p.pos };
    p.vel.y = 1.8 * side;
    const model = new AthletePose();
    const move = { ...emptyInput(), move: { x: 0, y: side } };
    // Both shuttles are left of the player. Only the second is in the left half of the court.
    const x = p.pos.x - 0.52 * side;
    let prepYaw = 0;
    for (let tick = 0; tick < 60; tick++) {
      stepPlayer(p, move, { autoReturn: false });
      if (tick >= 24) p.swing = { ...newSwing('high'), stroke: 'overhead', forehand: false, t: (tick - 24) / 120 };
      const shuttle = v3(x, (p.pos.y * side - 0.25 - (59 - tick) * 0.095) * side, 2.18);
      const hit = tick === 59 ? { point: shuttle, shot: 'clear' as const, age: 0, forehand: false } : null;
      const pose = model.sample(p, 1, shuttle, false, hit, null);
      if (tick === 56) prepYaw = pose.chestYaw;
      if (hit) expect(pose.racketHead).toEqual(shuttle);
    }
    if (corner > 0) expect(prepYaw).toBeLessThan(-0.3);
    else expect(prepYaw).toBeGreaterThan(1.2);
  });

  it('unwinds a rear backhand if the player gets set before contact', () => {
    const p = createPlayer(side);
    p.pos = { x: -1.3 * side, y: 4.25 * side };
    p.prevPos = { ...p.pos };
    p.vel.y = 1.8 * side;
    const model = new AthletePose();
    const move = { ...emptyInput(), move: { x: 0, y: side } };
    for (let tick = 0; tick <= 138; tick++) {
      stepPlayer(p, tick < 60 ? move : emptyInput(), { autoReturn: false });
      if (tick >= 24) p.swing = { ...newSwing('high'), stroke: 'overhead', forehand: false, t: (tick - 24) / 120 };
      const shuttle = v3(-1.82 * side, p.pos.y - 0.25 * side - side * (138 - tick) * 0.035, 2.18);
      const hit = tick === 138 ? { point: shuttle, shot: 'clear' as const, age: 0, forehand: false } : null;
      const pose = model.sample(p, 1, shuttle, false, hit, null);
      if (tick === 56) expect(pose.chestYaw).toBeGreaterThan(1.2);
      if (tick === 137) expect(pose.chestYaw).toBeLessThan(-0.3);
      if (hit) expect(pose.racketHead).toEqual(shuttle);
    }
  });

  it.each([-1, 1])('keeps hips and shoulders together during a scissor jump into corner %i', corner => {
    for (const forehand of [true, false]) {
      const p = createPlayer(side);
      const model = new AthletePose();
      let previous = 0, previousHip = 0, maxTwist = 0, maxStep = 0;
      for (let tick = 0; tick < 210; tick++) {
        const input = emptyInput();
        if (tick <= 62) input.move = { x: corner * side, y: side };
        input.explosivePressed = tick === 62;
        stepPlayer(p, input, { autoReturn: false });
        if (tick >= 42 && tick < 98) {
          p.swing = { ...newSwing('power'), stroke: 'overhead', forehand, t: (tick - 42) / 120, power: 0.9 };
        } else p.swing = null;
        const point = v3(p.pos.x + (forehand ? 0.34 : -0.34) * side, p.pos.y - 0.4 * side, 2.85);
        const hit = tick >= 98 ? { point, age: (tick - 98) / 120, forehand, shot: 'smash-jump' as const } : null;
        const pose = model.sample(p, 1, point, false, hit, null);
        const hip = Math.atan2((pose.hipL.y - pose.hipR.y) * side, (pose.hipR.x - pose.hipL.x) * side);
        maxTwist = Math.max(maxTwist, Math.abs(pose.chestYaw - hip));
        maxStep = Math.max(maxStep, Math.abs(pose.chestYaw - previous), Math.abs(hip - previousHip));
        previous = pose.chestYaw;
        previousHip = hip;
        if (tick === 98) expect(pose.racketHead).toEqual(point);
      }
      expect(maxTwist).toBeLessThan(0.62);
      expect(maxStep).toBeLessThan(0.14);
      expect(Math.abs(previous)).toBeLessThan(0.1);
    }
  });
});

describe.each([1, -1] as const)('free arm on side %i', side => {
  it.each([0, 0.8])('keeps the wrist ahead of the elbow in a left lunge, forward component %s', forward => {
    const p = createPlayer(side);
    const model = new AthletePose();
    for (let tick = 0; tick < 85; tick++) {
      const input = emptyInput();
      input.lungePressed = tick === 0;
      if (!tick) input.move = { x: -side, y: -forward * side };
      stepPlayer(p, input, { autoReturn: false });
      const point = v3(p.pos.x - 0.7 * side, p.pos.y - 0.4 * side, 0.35);
      const hit = tick < 30 ? null : { point, age: (tick - 30) / 120, shot: 'lift' as const, forehand: false };
      const { shL, elbowL, handL, chestYaw, racketHead } = model.sample(p, 1, point, false, hit, null);
      const dx = handL.x - elbowL.x, dy = handL.y - elbowL.y;
      expect(Math.hypot(dx, dy, handL.z - elbowL.z)).toBeCloseTo(0.348, 4);
      if (tick >= 22 && tick <= 50) {
        expect(-side * (dx * Math.sin(chestYaw) + dy * Math.cos(chestYaw))).toBeGreaterThan(0.15);
        expect(elbowL.z).toBeLessThan(shL.z);
      }
      if (tick === 30) expect(racketHead).toEqual(point);
    }
  });
});
