import { it, expect } from 'vitest';
import { emptyInput, type ShotFamily } from '../input/types';
import { createPlayer, stepPlayer } from '../sim/player';
import { SHOT_NAMES, strokeFor, type ShotType } from '../sim/shots';
import { newSwing } from '../sim/swing';
import { v3, type Vec3 } from '../sim/vec3';
import { AthletePose } from './athletePose';

const delta = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const length = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const angle = (a: Vec3, b: Vec3) =>
  (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (length(a) * length(b))))) * 180) / Math.PI;

function profile(shot: ShotType): [ShotFamily, number] {
  switch (shot) {
    case 'serve-short':
      return ['soft', 1];
    case 'serve-high':
      return ['high', 1];
    case 'serve-flick':
      return ['power', 1];
    case 'serve-drive':
      return ['flat', 1];
    case 'lift':
      return ['high', 0.35];
    case 'lift-att':
      return ['flat', 0.55];
    case 'clear':
      return ['high', 2.45];
    case 'clear-att':
      return ['flat', 2.35];
    case 'drive':
    case 'frame':
      return ['flat', 1.45];
    case 'push':
      return ['flat', 1.1];
    case 'net-shot':
    case 'cross-net':
    case 'block':
      return ['soft', 0.85];
    case 'net-kill':
      return ['power', 1.8];
    case 'smash-jump':
      return ['power', 2.9];
    case 'smash':
    case 'smash-stick':
    case 'smash-half':
      return ['power', 2.5];
    default:
      return ['soft', 2.4];
  }
}

it('checks continuous movement through preparation, impact and recovery', () => {
  const max: Record<string, number> = {};
  const worst: Record<string, string> = {};

  for (const shot of Object.keys(SHOT_NAMES) as ShotType[]) {
    const [family, z] = profile(shot);
    const serve = shot.startsWith('serve');
    const directions = serve
      ? [null]
      : shot === 'smash-jump'
        ? [null, -135, 135]
        : z > 2
          ? [null, -135, 135, 0]
          : [null, -105, -90, -60, -45, -30, -15, 0, 15, 30, 45, 60, 90, 105];
    for (const side of [1, -1] as const)
      for (const dir of directions)
        for (const forehand of serve ? [true] : [true, false]) {
          const p = createPlayer(side),
            model = new AthletePose();
          const rad = ((dir ?? 0) * Math.PI) / 180;
          const rear = dir !== null && Math.abs(dir) > 110;
          const jump = shot === 'smash-jump';
          let previous: Record<string, Vec3> = {};
          const supports: Record<string, Vec3> = {};
          let point = v3();
          for (let tick = 0; tick <= 144; tick += 2) {
            const input = emptyInput();
            if (dir !== null && tick <= 36) input.move = { x: side * Math.sin(rad), y: -side * Math.cos(rad) };
            input.explosivePressed = jump && tick === 24;
            input.lungePressed = !jump && !rear && dir !== null && tick === 36;
            stepPlayer(p, input, { autoReturn: false });
            input.explosivePressed = false;
            input.lungePressed = false;
            stepPlayer(p, input, { autoReturn: false });
            if (tick <= 60)
              point = v3(
                p.pos.x + (serve ? 0.15 : forehand ? 0.48 : -0.48) * side,
                p.pos.y - (serve ? 0.35 : 0.45) * side,
                z,
              );
            p.swing =
              tick >= 24 && tick < 60
                ? {
                    ...newSwing(family),
                    forehand,
                    stroke: strokeFor(z, p.z),
                    t: (tick - 24) / 120,
                    power: 0.6,
                    swingAt: tick >= 52 ? p.time + (60 - tick) / 120 : null,
                    releasedAt: p.time - (tick - 52) / 120,
                  }
                : null;
            const hit = tick >= 60 ? { shot, point, forehand, age: (tick - 60) / 120 } : null;
            const q = model.sample(p, 1, point, serve && !hit, hit, null);
            const record = (key: string, n: number) => {
              if (!Number.isFinite(n)) throw Error(key + ' ' + shot);
              if (!(key in max) || n > max[key]) {
                max[key] = n;
                worst[key] = [shot, side, dir, forehand, tick].join('/');
              }
            };
            const bones: Record<string, Vec3> = {};
            for (const arm of ['L', 'R'] as const) {
              const upper = (bones['upper' + arm] = delta(q[`elbow${arm}`], q[`sh${arm}`]));
              const lower = (bones['lower' + arm] = delta(q[`hand${arm}`], q[`elbow${arm}`]));
              record('bend' + arm, angle(upper, lower));
              record('error', Math.max(Math.abs(length(upper) - 0.325), Math.abs(length(lower) - 0.348)));
            }
            for (const leg of ['L', 'R'] as const) {
              const foot = q[`foot${leg}`];
              const thigh = delta(q[`knee${leg}`], q[`hip${leg}`]);
              const shin = delta(foot, q[`knee${leg}`]);
              record('kneeBend', angle(thigh, shin));
              record('legError', Math.max(Math.abs(length(thigh) - 0.47), Math.abs(length(shin) - 0.5)));
              if (foot.z < 1e-6 && supports[leg]?.z < 1e-6) record('slide', length(delta(foot, supports[leg])));
              supports[leg] = foot;
            }
            bones.shaft = delta(q.racketHead, q.handR);

            bones.spine = delta(
              v3((q.shL.x + q.shR.x) / 2, (q.shL.y + q.shR.y) / 2, (q.shL.z + q.shR.z) / 2),
              v3((q.hipL.x + q.hipR.x) / 2, (q.hipL.y + q.hipR.y) / 2, (q.hipL.z + q.hipR.z) / 2),
            );
            bones.shoulders = delta(q.shR, q.shL);
            record(
              'twist',
              Math.abs(q.chestYaw - Math.atan2((q.hipL.y - q.hipR.y) * side, (q.hipR.x - q.hipL.x) * side)),
            );
            for (const key in bones)
              if (previous[key])
                record(key === 'shaft' && tick === 60 ? 'impact' : key, angle(previous[key], bones[key]));
            if (tick === 60) expect(q.racketHead).toEqual(point);
            previous = bones;
          }
        }
  }
  // Angular limits in degrees per 60 Hz frame. Twist is in radians.
  const limits = {
    kneeBend: 135,
    legError: 1e-5,
    slide: 0.001,
    twist: 0.56,
    bendL: 143,
    bendR: 143,
    error: 1e-5,
    upperL: 14,
    lowerL: 19,
    upperR: 22,
    lowerR: 33,
    spine: 9,
    shoulders: 18,
    shaft: 35,
    impact: 60,
  };
  for (const [key, limit] of Object.entries(limits)) {
    expect(max[key], key + ' at shot/side/direction/forehand/tick ' + worst[key]).toBeLessThan(limit);
  }
});

it.each([1, -1] as const)('checks empty lunges and misses on side %i', (side) => {
  for (let direction = -107; direction <= 107; direction++) {
    for (const miss of [false, true]) {
      const rad = (direction * Math.PI) / 180;
      const p = createPlayer(side),
        model = new AthletePose();
      let last: Vec3[] = [];
      const worst = [0, 0, 0, 0, 0, 0];
      let twist = 0;
      for (let tick = 0; tick <= 108; tick += 2) {
        const input = emptyInput();
        if (tick === 8) {
          input.lungePressed = true;
          input.move = { x: side * Math.sin(rad), y: -side * Math.cos(rad) };
        }
        stepPlayer(p, input, { autoReturn: false });
        stepPlayer(p, emptyInput(), { autoReturn: false });
        if (tick === 8) expect(p.mode).toBe('lunge');
        if (miss && tick >= 10 && tick < 70) {
          const phase = tick < 24 ? 'charge' : tick < 44 ? 'swing' : 'recover';
          const start = phase === 'charge' ? 10 : phase === 'swing' ? 24 : 44;
          p.swing = { ...newSwing('soft'), forehand: direction >= 0, stroke: 'under', phase, t: (tick - start) / 120 };
        } else p.swing = null;
        const q = model.sample(p, 1, null, false, null, null);
        const arms = [
          delta(q.elbowL, q.shL),
          delta(q.handL, q.elbowL),
          delta(q.elbowR, q.shR),
          delta(q.handR, q.elbowR),
          delta(q.shR, q.shL),
          v3(
            q.shL.x + q.shR.x - q.hipL.x - q.hipR.x,
            q.shL.y + q.shR.y - q.hipL.y - q.hipR.y,
            q.shL.z + q.shR.z - q.hipL.z - q.hipR.z,
          ),
        ];
        const pelvis = Math.atan2((q.hipL.y - q.hipR.y) * side, (q.hipR.x - q.hipL.x) * side);
        twist = Math.max(twist, Math.abs(q.chestYaw - pelvis));
        if (last.length) arms.forEach((bone, i) => (worst[i] = Math.max(worst[i], angle(bone, last[i]))));
        last = arms;
      }
      expect(twist).toBeLessThan(0.56);
      worst.forEach((n, i) =>
        expect(n, 'direction ' + direction + ' miss ' + miss + ' bone ' + i).toBeLessThan([14, 19, 22, 33, 18, 9][i]),
      );
    }
  }
});
