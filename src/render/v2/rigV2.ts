import type { Vec3 } from '../../sim/vec3';
import type { Pose } from '../athletePose';

/**
 * Character Renderer V2, rig stage. Converts the existing `Pose` (world-space joints, metres) into
 * the frames the implicit-surface shader evaluates its body volumes in. Nothing here changes the
 * pose: it only derives orthonormal frames and secondary landmarks (ankle, wrist, muscle directions).
 *
 * Frame convention: x = the body's right, y = up along the part, z = forward (toward what the part faces).
 */
export interface Frame { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }

export interface RigV2 {
  hipL: Vec3; hipR: Vec3; kneeL: Vec3; kneeR: Vec3; ankleL: Vec3; ankleR: Vec3;
  shL: Vec3; shR: Vec3; elbowL: Vec3; elbowR: Vec3; wristL: Vec3; wristR: Vec3; handL: Vec3; handR: Vec3;
  /** Anterior directions of the thigh and shin, perpendicular to each bone (knee cap, quadriceps, calf). */
  thighFwdL: Vec3; thighFwdR: Vec3; shinFwdL: Vec3; shinFwdR: Vec3;
  /** Lateral (outward) direction of each leg, for the shorts stripe. */
  outL: Vec3; outR: Vec3;
  pelvis: Frame; waist: Frame; chest: Frame; head: Frame;
  footL: Frame; footR: Frame; handFrameL: Frame; handFrameR: Frame;
  /** x = across the frame, y = along the shaft (toward the tip), z = string-bed normal. */
  racket: Frame;
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const add = (a: Vec3, b: Vec3, k = 1) => v(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
const sub = (a: Vec3, b: Vec3) => add(a, b, -1);
const scale = (a: Vec3, k: number) => v(a.x * k, a.y * k, a.z * k);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const unit = (a: Vec3, fallback: Vec3 = v(0, 0, 1)) => {
  const length = Math.hypot(a.x, a.y, a.z);
  return length > 1e-6 ? scale(a, 1 / length) : fallback;
};
const mix = (a: Vec3, b: Vec3, t: number) => add(a, sub(b, a), t);
/** Component of `a` perpendicular to the unit axis `n`, normalized. */
const perpendicular = (a: Vec3, n: Vec3, fallback: Vec3) => unit(sub(a, scale(n, dot(a, n))), fallback);
const UP = v(0, 0, 1);

/** Right-handed frame from a rough right axis and an exact up axis: z = x × y points forward. */
function frame(o: Vec3, right: Vec3, up: Vec3): Frame {
  const y = unit(up);
  const x = perpendicular(right, y, v(1, 0, 0));
  return { o, x, y, z: cross(x, y) };
}

/** Rotates the frame's y/z about its x axis around a pivot `along` the foot (pitch, positive = toe down). */
function pitchFoot(f: Frame, angle: number, pivotAlong: number): Frame {
  if (angle === 0) return f;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const z = add(scale(f.z, c), f.y, -s);
  const y = add(scale(f.y, c), f.z, s);
  const pivot = add(f.o, f.z, pivotAlong);
  return { o: add(pivot, z, -pivotAlong), x: f.x, y, z };
}

export function buildRigV2(pose: Pose, origin: Vec3): RigV2 {
  const r = (p: Vec3) => sub(p, origin);
  const hipL = r(pose.hipL), hipR = r(pose.hipR);
  const shL = r(pose.shL), shR = r(pose.shR);
  const kneeL = r(pose.kneeL), kneeR = r(pose.kneeR);
  const elbowL = r(pose.elbowL), elbowR = r(pose.elbowR);
  const handL = r(pose.handL), handR = r(pose.handR);
  const pelvisO = mix(hipL, hipR, 0.5);
  const chestO = mix(shL, shR, 0.5);
  const spine = unit(sub(chestO, pelvisO));
  const pelvis = frame(pelvisO, sub(hipR, hipL), spine);
  const chest = frame(chestO, sub(shR, shL), spine);
  const waist = frame(mix(pelvisO, chestO, 0.42), add(pelvis.x, chest.x), spine);
  const head = frame(r(pose.head), chest.x, add(spine, UP));

  const foot = (side: 'L' | 'R'): Frame => {
    const toe = unit(pose[`toeDir${side}`], v(0, -1, 0));
    const flat: Frame = { o: r(pose[`foot${side}`]), x: cross(UP, toe), y: UP, z: toe };
    // The same heel and toe channels the 2D painter applies to the shoe: the heel rises about the ball
    // of the foot, the lead toe lifts about the heel.
    if (side === 'L' && pose.heel > 0) return pitchFoot(flat, Math.atan(pose.heel * 0.36), 0.145);
    if (side === 'R' && pose.leadToeLift > 0) return pitchFoot(flat, -Math.atan(pose.leadToeLift * 0.4), -0.055);
    return flat;
  };
  const footL = foot('L'), footR = foot('R');
  const ankle = (f: Frame) => add(add(f.o, f.y, 0.078), f.z, -0.02);
  const ankleL = ankle(footL), ankleR = ankle(footR);

  const forearmL = unit(sub(handL, elbowL));
  const forearmR = unit(sub(handR, elbowR));
  const shaft = unit(sub(r(pose.racketHead), handR), forearmR);
  const handFrame = (o: Vec3, along: Vec3): Frame => {
    const x = perpendicular(chest.x, along, perpendicular(UP, along, v(1, 0, 0)));
    return { o, x, y: cross(along, x), z: along };
  };
  const normal = perpendicular(pose.racketNormal, shaft, chest.z);
  const across = unit(cross(shaft, normal));

  const legForward = (from: Vec3, to: Vec3, toe: Vec3) => perpendicular(toe, unit(sub(to, from)), chest.z);
  const outward = (hip: Vec3, knee: Vec3, sign: number) => perpendicular(scale(pelvis.x, sign), unit(sub(knee, hip)), pelvis.x);

  return {
    hipL, hipR, kneeL, kneeR, ankleL, ankleR, shL, shR, elbowL, elbowR, handL, handR,
    wristL: add(handL, forearmL, -0.055), wristR: add(handR, forearmR, -0.06),
    thighFwdL: legForward(hipL, kneeL, footL.z), thighFwdR: legForward(hipR, kneeR, footR.z),
    shinFwdL: legForward(kneeL, ankleL, footL.z), shinFwdR: legForward(kneeR, ankleR, footR.z),
    outL: outward(hipL, kneeL, -1), outR: outward(hipR, kneeR, 1),
    pelvis, waist, chest, head, footL, footR,
    handFrameL: handFrame(handL, forearmL), handFrameR: handFrame(handR, shaft),
    racket: { o: r(pose.racketHead), x: across, y: shaft, z: normal },
  };
}
