import { it, expect } from 'vitest';
import { emptyInput } from '../input/types';
import { createPlayer, stepPlayer, type Side } from '../sim/player';
import { type Vec3, len, v3 } from '../sim/vec3';
import { AthletePose, type Pose } from './athletePose';

const delta = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const angle = (a: Vec3, b: Vec3) =>
  (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (len(a) * len(b))))) * 180) / Math.PI;
type Sequence = 'run' | 'lunge' | 'moving lunge' | 'reverse' | 'jump' | 'split' | 'walk';

function audit(side: Side, stride: number, cases: Sequence[], directions: number[]) {
  const max: Record<string, number> = {},
    labels: Record<string, string> = {};
  let frames = 0,
    contacts = 0;
  for (const sequence of cases)
    for (const degrees of directions) {
      const rad = (degrees * Math.PI) / 180;
      const p = createPlayer(side),
        model = new AthletePose();
      const lunge = sequence.includes('lunge');
      const launch = sequence === 'lunge' ? 12 : 48;
      let previous: Pose | undefined;
      let flight = 0;
      for (let tick = 0; tick < 192; tick++) {
        const input = emptyInput();
        const speed = sequence === 'walk' ? 0.32 : sequence === 'reverse' && tick >= 60 ? -1 : 1;
        if (tick >= 8 && tick <= (lunge ? launch : 119) && !(sequence === 'lunge' && tick < launch)) {
          input.move = { x: Math.sin(rad) * side * speed, y: -Math.cos(rad) * side * speed };
        }
        input.lungePressed = lunge && tick === launch;
        input.explosivePressed = sequence === 'jump' && tick === launch;
        input.splitPressed = sequence === 'split' && tick === launch;
        stepPlayer(p, input, { autoReturn: false });
        if (tick % stride !== 0) continue;
        const q = model.sample(p, 1, null, false, null, null);
        frames++;
        const record = (key: string, value: number, leg: string) => {
          if (!Number.isFinite(value)) throw Error('Nonfinite ' + key);
          if (!(key in max) || value > max[key]) {
            max[key] = value;
            labels[key] = [sequence, degrees, tick, leg].join('/');
          }
        };
        const onFloor = (a: Vec3) => a.z <= 1e-6;
        if (p.mode === 'ground' && !onFloor(q.footL) && !onFloor(q.footR)) flight += stride;
        else flight = 0;
        record('airTime', flight / 120, 'both');
        for (const leg of ['L', 'R'] as const) {
          const foot = q[`foot${leg}`],
            hip = q[`hip${leg}`],
            knee = q[`knee${leg}`];
          const thigh = delta(knee, hip),
            shin = delta(foot, knee);
          const toe = q[`toeDir${leg}`];
          const axis = delta(foot, hip);
          const along = (thigh.x * axis.x + thigh.y * axis.y + thigh.z * axis.z) / len(axis) ** 2;
          const bend = v3(thigh.x - axis.x * along, thigh.y - axis.y * along, thigh.z - axis.z * along);
          const toeAlong = (toe.x * axis.x + toe.y * axis.y) / len(axis) ** 2;
          const pole = v3(toe.x - axis.x * toeAlong, toe.y - axis.y * toeAlong, -axis.z * toeAlong);
          if (len(bend) > 0.02 && len(pole) > 0.1) record('kneeAlignment', angle(bend, pole), leg);
          record('below', -foot.z, leg);
          record('lengthError', Math.max(Math.abs(len(thigh) - 0.47), Math.abs(len(shin) - 0.5)), leg);
          record('bend', angle(thigh, shin), leg);
          if (!previous) continue;
          const last = previous[`foot${leg}`],
            oldKnee = previous[`knee${leg}`];
          if (onFloor(foot) && onFloor(last)) {
            contacts++;
            record('slide', len(delta(foot, last)), leg);
            record('shoeTurn', angle(toe, previous[`toeDir${leg}`]), leg);
          }
          record('thigh', angle(thigh, delta(oldKnee, previous[`hip${leg}`])), leg);
          record('shin', angle(shin, delta(last, oldKnee)), leg);
        }
        previous = q;
      }
    }
  // Distances are in metres, angles in degrees. Require real support phases:
  // a permanently airborne foot must not pass the slip check.
  expect(contacts).toBeGreaterThan(frames * 0.4);
  const limits = {
    slide: 0.001, shoeTurn: 0.1, below: 1e-6, lengthError: 1e-5,
    kneeAlignment: 1, bend: 130, airTime: 0.12,
    thigh: 9 + stride * 10, shin: 9 + stride * 10,
  };
  for (const [key, limit] of Object.entries(limits)) {
    expect(max[key], key + ' at sequence/angle/tick/leg ' + labels[key]).toBeLessThan(limit);
  }
}

it.each([1, -1] as const)('checks both feet across all lunge angles on side %i', (side) => {
  audit(
    side,
    2,
    ['lunge', 'moving lunge'],
    Array.from({ length: 215 }, (_, i) => i - 107),
  );
});
it.each([1, 2, 4])('checks steps, changes of direction, split and landing every %i ticks', (stride) => {
  audit(
    1,
    stride,
    ['run', 'walk', 'reverse', 'split'],
    Array.from({ length: 24 }, (_, i) => i * 15),
  );
  audit(-1, stride, ['jump'], [-150, 150, 180]);
  if (stride !== 2) audit(-1, stride, ['lunge', 'moving lunge'], [-107, -90, -45, 0, 45, 90, 107]);
});

it.each([1, -1] as const)('keeps the racket shoulder back while changing rear corners on side %i', (side) => {
  const p = createPlayer(side);
  const model = new AthletePose();
  for (let tick = 0; tick < 130; tick++) {
    const input = emptyInput();
    input.move = { x: side * (tick < 65 ? -1 : 1), y: side };
    stepPlayer(p, input, { autoReturn: false });
    const pose = model.sample(p, 0.5, v3(-side, 0, 2.4), false, null, null);
    if (tick > 44) {
      expect((pose.shR.y - pose.shL.y) * side).toBeGreaterThan(0.2);
      expect((pose.hipR.y - pose.hipL.y) * side).toBeGreaterThan(0.12);
    }
  }
});

it('preserves supports under interpolation, pause, and automatic recovery', () => {
  const p = createPlayer(1);
  const model = new AthletePose();
  let before: Pose | undefined;
  let supports = 0;
  for (let tick = 0; tick < 360; tick++) {
    const input = emptyInput();
    if (tick < 66) input.move = { x: -1, y: 1 };
    if (tick === 134) {
      input.move = { x: 0.8, y: -1 };
      input.lungePressed = true;
    }
    stepPlayer(p, input, { autoReturn: true });
    for (const alpha of [0.2, 0.85]) {
      const current = model.sample(p, alpha, null, false, null, null);
      if (tick % 30 === 0) expect(model.sample(p, alpha, null, false, null, null)).toEqual(current);
      for (const foot of ['footL', 'footR'] as const) {
        if (before && current[foot].z < 1e-6 && before[foot].z < 1e-6) {
          expect(len(delta(before[foot], current[foot]))).toBeLessThan(0.001);
          supports++;
        }
      }
      before = current;
    }
  }
  expect(supports).toBeGreaterThan(180);
});

it.each([1, -1] as const)('keeps the feet ordered in lateral chasse on side %i', side => {
  for (const x of [-1, 1]) {
    const p = createPlayer(side);
    const model = new AthletePose();
    let minGap = Infinity;
    for (let tick = 0; tick < 140; tick++) {
      const input = emptyInput();
      if (tick >= 8 && tick < 108) input.move.x = x;
      stepPlayer(p, input, { autoReturn: false });
      const pose = model.sample(p, 1, null, false, null, null);
      minGap = Math.min(minGap, (pose.footR.x - pose.footL.x) * side);
    }
    expect(minGap).toBeGreaterThan(0.06);
  }
});
