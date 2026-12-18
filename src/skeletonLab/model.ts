export type Point3 = readonly [x: number, y: number, z: number];

type JointOffset = Point3 | ((closure: number, thumbGrip?: number) => Point3);

type RacketPose = { grip: Point3; axis: Point3; across: Point3 };

export const racketHeadDistance = 0.459;

export function racketHeadCenter({ grip, axis }: RacketPose): Point3 {
  return translate(grip, [axis[0] * racketHeadDistance, axis[1] * racketHeadDistance, axis[2] * racketHeadDistance]);
}

export type DrivePose = {
  lift: number;
  sweep: number;
  bend: number;
  upperRoll: number;
  roll: number;
  wrist: number;
  faceForward: number;
  faceDown?: number;
  thumbGrip: number;
  turn: number;
  squeeze: number;
  load: number;
  rise: number;
  freeArm?: { lift: number; sweep: number; bend: number };
};

export type JumpFoot = { back: number; lift: number; pitch: number };
export type JumpPose = {
  height: number; hipTurn: number; guide: number; leftFoot: JumpFoot; rightFoot: JumpFoot; pelvisShift?: Point3;
};
const restingFoot: JumpFoot = { back: 0, lift: 0, pitch: 0 };
export const restingJump: JumpPose = { height: 0, hipTurn: 0, guide: 0, leftFoot: restingFoot, rightFoot: restingFoot };

export const restingDrive: DrivePose = {
  lift: 0, sweep: 0, bend: 0, upperRoll: 0, roll: 0, wrist: 0, faceForward: 0, thumbGrip: 0, turn: 0, squeeze: 0, load: 0, rise: 0,
};

const radians = Math.PI / 180;
export const readyRacketArm: DrivePose = {
  ...restingDrive,
  lift: 35 * radians,
  sweep: 17 * radians,
  bend: 86 * radians,
  roll: -6 * radians,
  wrist: 17 * radians,
};

type Joint = {
  id: string;
  parent: Joint | null;
  offset: JointOffset;
  position: Point3;
  radii?: Point3;
  detail?: 'joint' | 'tip';
  armSide?: -1 | 1;
  followsForearm: boolean;
};

// Coordinates in metres: x lateral, y up, z forward.
const joints: Joint[] = [];
const footBraces: { from: Joint; to: Joint; fine: false }[] = [];
const legJoints = new Set<Joint>();
const legs: {
  side: -1 | 1;
  hip: Joint;
  knee: Joint;
  ankle: Joint;
  hipOffset: Point3;
  restingKnee: Point3;
  thighLengthSquared: number;
  shinLengthSquared: number;
  foot: { node: Joint; rest: Point3 }[];
}[] = [];

function translate([x, y, z]: Point3, [dx, dy, dz]: Point3): Point3 {
  return [x + dx, y + dy, z + dz];
}

function joint(
  id: string,
  parent: Joint | null,
  offset: JointOffset,
  options?: Partial<Pick<Joint, 'radii' | 'detail' | 'armSide' | 'followsForearm'>>,
): Joint {
  const node: Joint = {
    id,
    parent,
    offset,
    position: translate(parent?.position ?? [0, 0, 0], typeof offset === 'function' ? offset(0) : offset),
    radii: options?.radii,
    detail: options?.detail,
    armSide: options?.armSide ?? parent?.armSide,
    followsForearm: options?.followsForearm ?? parent?.followsForearm ?? false,
  };
  joints.push(node);
  return node;
}

function poseLegs(atRest: boolean, footOffset: Point3, ready: boolean, stepSide: -1 | 1, jump: JumpPose): void {
  const hipCos = Math.cos(jump.hipTurn);
  const hipSin = Math.sin(jump.hipTurn);
  for (const { side, hip, knee, ankle, hipOffset, restingKnee, thighLengthSquared, shinLengthSquared, foot } of legs) {
    const [x, y, z] = hipOffset;
    hip.position = translate(pelvis.position, [x * hipCos - z * hipSin, y, z * hipCos + x * hipSin]);
    if (ready) {
      const { rest: [ankleX, ankleY, ankleZ] } = foot[0];
      const base: Point3 = [ankleX + side * 0.104, ankleY, ankleZ + (side === 1 ? 0.055 : -0.038)];
      const stepBase = side === stepSide ? translate(base, footOffset) : base;
      const { back, lift, pitch } = side === 1 ? jump.rightFoot : jump.leftFoot;
      const support = translate(stepBase, [0, jump.height + lift, -back]);
      const cos = Math.cos(0.13);
      const sin = side * Math.sin(0.13);
      const pitchCos = Math.cos(pitch);
      const pitchSin = Math.sin(pitch);
      const [, toeY, toeZ] = foot[2].rest;
      // Roll around the toe so it stays planted as the heel rises or settles.
      for (const { node, rest: [x, y, z] } of foot) {
        const dx = x - ankleX;
        const fromToeY = y - toeY;
        const fromToeZ = z - toeZ;
        const dz = z - ankleZ + fromToeY * pitchSin + fromToeZ * (pitchCos - 1);
        const dy = y - ankleY + fromToeY * (pitchCos - 1) - fromToeZ * pitchSin;
        node.position = translate(support, [dx * cos + dz * sin, dy, dz * cos - dx * sin]);
      }
    } else {
      for (const { node, rest } of foot) node.position = side === stepSide ? translate(rest, footOffset) : rest;
    }
    if (atRest) {
      knee.position = restingKnee;
      continue;
    }

    // Keep the knee's lateral coordinate fixed and solve the forward intersection in the sagittal plane.
    const [hipX, hipY, hipZ] = hip.position;
    const kneeX = restingKnee[0] + (ready ? side * 0.069 : 0);
    const thighPlanarSquared = thighLengthSquared - (kneeX - hipX) ** 2;
    const shinPlanarSquared = shinLengthSquared - (ankle.position[0] - kneeX) ** 2;
    const dy = ankle.position[1] - hipY;
    const dz = ankle.position[2] - hipZ;
    const distance = Math.hypot(dy, dz);
    const along = (thighPlanarSquared - shinPlanarSquared + distance ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, thighPlanarSquared - along ** 2));
    const axisY = dy / distance;
    const axisZ = dz / distance;
    knee.position = [
      kneeX,
      hipY + axisY * along + axisZ * bend,
      hipZ + axisZ * along - axisY * bend,
    ];
  }
}

export function poseStandingSkeleton({
  closure = 0, elbowAngle = 0, shoulderAngle = 0, squat = 0,
  step: { forward = 0, lift = 0, support = 0 } = {},
  stepSide = 1, ready = false, drive = ready ? readyRacketArm : restingDrive, jump = restingJump, guideTarget,
}: {
  closure?: number;
  elbowAngle?: number;
  shoulderAngle?: number;
  squat?: number;
  step?: { forward?: number; lift?: number; support?: number };
  stepSide?: -1 | 1;
  drive?: DrivePose;
  ready?: boolean;
  jump?: JumpPose;
  guideTarget?: Point3;
}): void {
  const leftElbowAngle = elbowAngle + (ready ? 47 * radians : 0) + (drive.freeArm?.bend ?? 0);
  const leftShoulderAngle = shoulderAngle + (ready ? 12 * radians : 0) + (drive.freeArm?.lift ?? 0);
  const freeArmSweep = drive.freeArm?.sweep ?? 0;
  const guideCos = Math.cos(freeArmSweep);
  const guideSin = Math.sin(freeArmSweep);
  const elbowCos = Math.cos(leftElbowAngle);
  const elbowSin = Math.sin(leftElbowAngle);
  const shoulderCos = Math.cos(leftShoulderAngle);
  const shoulderSin = Math.sin(leftShoulderAngle);
  const rightElbowCos = Math.cos(elbowAngle + drive.bend);
  const rightElbowSin = Math.sin(elbowAngle + drive.bend);
  const rightShoulderCos = Math.cos(shoulderAngle + drive.lift);
  const rightShoulderSin = Math.sin(shoulderAngle + drive.lift);
  const rollCos = Math.cos(drive.roll);
  const rollSin = Math.sin(drive.roll);
  const upperRollCos = Math.cos(drive.upperRoll);
  const upperRollSin = Math.sin(drive.upperRoll);
  const wristCos = Math.cos(drive.wrist);
  const wristSin = Math.sin(drive.wrist);
  const sweepCos = Math.cos(drive.sweep);
  const sweepSin = Math.sin(drive.sweep);
  const turnCos = Math.cos(drive.turn);
  const turnSin = Math.sin(drive.turn);
  const readyDepth = ready ? 1 - drive.rise : 0;
  const lean = 0.20 * readyDepth + squat * 0.19 + forward * 0.075 + drive.load * 0.06;
  const leanCos = Math.cos(lean);
  const leanSin = Math.sin(lean);
  const [shiftX, shiftY, shiftZ] = jump.pelvisShift ?? [0, 0, 0];
  pelvis.position = translate(restingPelvis, [
    shiftX + stepSide * (-0.058 * support + 0.062 * drive.load),
    shiftY + jump.height - 0.092 * readyDepth - 0.085 * squat - 0.047 * forward - 0.013 * support - 0.012 * drive.load,
    shiftZ - 0.04 * readyDepth - 0.075 * squat + 0.105 * forward + 0.038 * drive.load,
  ]);
  poseLegs(!ready && !squat && !forward && !lift && !support && !drive.load,
    [0, 0.077 * lift, 0.30 * forward], ready, stepSide, jump);

  function rotateOffset(offset: Point3, armSide: Joint['armSide'], followsForearm: boolean, beyondWrist = true): Point3 {
    const right = armSide === 1;
    const handOffset = right && followsForearm && beyondWrist && drive.wrist
      ? rotateAround(offset, racketAcross, wristCos, wristSin) : offset;
    const [x, y, z] = right && followsForearm && drive.roll
      ? rotateAround(handOffset, rightForearmAxis, rollCos, rollSin) : handOffset;
    const bendCos = right ? rightElbowCos : elbowCos;
    const bendSin = right ? rightElbowSin : elbowSin;
    const forearmY = followsForearm ? y * bendCos + z * bendSin : y;
    const forearmZ = followsForearm ? z * bendCos - y * bendSin : z;
    // Axial shoulder rotation turns the elbow's bending plane around the humerus.
    const [armX, armY, armZ] = right && followsForearm && drive.upperRoll
      ? rotateAround([x, forearmY, forearmZ], rightUpperArmAxis, upperRollCos, upperRollSin)
      : [x, forearmY, forearmZ];
    const sideSin = right ? rightShoulderSin : armSide === -1 ? -shoulderSin : 0;
    const sideCos = right ? rightShoulderCos : armSide === -1 ? shoulderCos : 1;
    const liftedX = armX * sideCos - armY * sideSin;
    const liftedY = armX * sideSin + armY * sideCos;
    const sweptX = right ? liftedX * sweepCos - armZ * sweepSin
      : armSide === -1 ? liftedX * guideCos + armZ * guideSin : liftedX;
    const sweptZ = right ? armZ * sweepCos + liftedX * sweepSin
      : armSide === -1 ? armZ * guideCos - liftedX * guideSin : armZ;
    const leanedZ = liftedY * leanSin + sweptZ * leanCos;
    return [
      sweptX * turnCos - leanedZ * turnSin,
      liftedY * leanCos - sweptZ * leanSin,
      leanedZ * turnCos + sweptX * turnSin,
    ];
  }

  // The racket uses the same rotations as the right palm, including the torso lean.
  for (const node of joints) {
    if (!node.parent || legJoints.has(node)) continue;
    const squeeze = node.armSide === 1 ? closure + drive.squeeze : closure;
    const offset = typeof node.offset === 'function'
      ? node.offset(squeeze, node.armSide === 1 ? drive.thumbGrip : 0)
      : node.offset;
    node.position = translate(node.parent.position, rotateOffset(offset, node.armSide, node.followsForearm, node !== rightWrist));
  }
  if (guideTarget && jump.guide > 0) {
    const palm = rotateOffset([1, 0, 0], -1, true);
    const fingers = rotateOffset([0, -1, 0], -1, true);
    guideLeftHand(guideTarget, jump.guide, palm, fingers, closure);
  }
  racket.grip = translate(rightHand.position, rotateOffset(racketGripOffset, 1, true));
  racket.axis = rotateOffset(racketAxis, 1, true);
  const gripRoll = -65 * radians * drive.thumbGrip;
  const across = drive.thumbGrip ? rotateAround(racketAcross, racketAxis, Math.cos(gripRoll), Math.sin(gripRoll)) : racketAcross;
  racket.across = rotateOffset(across, 1, true);

  if (drive.faceForward > 0) {
    // Swing the string-bed normal toward the shot with the smallest rotation about the wrist.
    const [ax, ay, az] = racket.axis;
    const [bx, by, bz] = racket.across;
    const face = drive.thumbGrip ? -1 : 1;
    const nx = face * (ay * bz - az * by);
    const ny = face * (az * bx - ax * bz);
    const nz = face * (ax * by - ay * bx);
    const targetY = -Math.sin(drive.faceDown ?? 0);
    const targetZ = Math.cos(drive.faceDown ?? 0);
    const cross: Point3 = [ny * targetZ - nz * targetY, -nx * targetZ, nx * targetY];
    const lateral = Math.hypot(...cross);
    const alignAxis: Point3 = lateral > 1e-9 ? unit(cross) : [1, 0, 0];
    const angle = drive.faceForward * Math.atan2(lateral, ny * targetY + nz * targetZ);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const wrist = rightWrist.position;
    function alignFromWrist([x, y, z]: Point3): Point3 {
      return translate(wrist, rotateAround([x - wrist[0], y - wrist[1], z - wrist[2]], alignAxis, cos, sin));
    }

    for (const node of joints) {
      if (node.armSide === 1 && node.followsForearm && node !== rightWrist) {
        node.position = alignFromWrist(node.position);
      }
    }
    racket.grip = alignFromWrist(racket.grip);
    racket.axis = rotateAround(racket.axis, alignAxis, cos, sin);
    racket.across = rotateAround(racket.across, alignAxis, cos, sin);
  }
}

// Finger bases spread front to back because the palms face the thighs.
const fingers = [
  { name: 'Index', base: [0, -0.015, 0.027], lengths: [0.040, 0.024, 0.017], curl: 0 },
  { name: 'Middle', base: [0, -0.021, 0.008], lengths: [0.044, 0.027, 0.018], curl: 3 },
  { name: 'Ring', base: [0, -0.018, -0.011], lengths: [0.041, 0.026, 0.017], curl: 7 },
  { name: 'Little', base: [0, -0.008, -0.029], lengths: [0.032, 0.019, 0.015], curl: 12 },
] as const;

const phalanges = [
  { end: 'Pip', relaxed: 7, closed: 80, detail: 'joint' },
  { end: 'Dip', relaxed: 23, closed: 158, detail: 'joint' },
  { end: 'Tip', relaxed: 37, closed: 205, detail: 'tip' },
] as const;

// The index reaches toward the shaft while the other fingers curve underneath the handle.
const forehandFingers = {
  Index: { angles: [5, 76, 158], spread: [0.24, 0.12, -0.03] },
  Middle: { angles: [24, 120, 200], spread: [0, 0, 0] },
  Ring: { angles: [33, 108, 190], spread: [0, 0, 0] },
  Little: { angles: [45, 50, 140], spread: [0, 0, 0] },
} as const;

function opposeThumb(rest: Point3, target: Point3, alongHandle?: Point3): JointOffset {
  const length = Math.hypot(...rest);
  return (closure, thumbGrip = 0) => {
    // Let the fingers start to curl before the thumb crosses them.
    const time = Math.max(0, (closure - 0.18) / 0.82);
    const weight = time * time * (3 - 2 * time);
    const pressed = alongHandle ?? target;
    const x = rest[0] + (target[0] - rest[0]) * weight * (1 - thumbGrip) + (pressed[0] - rest[0]) * thumbGrip;
    const y = rest[1] + (target[1] - rest[1]) * weight * (1 - thumbGrip) + (pressed[1] - rest[1]) * thumbGrip;
    const z = rest[2] + (target[2] - rest[2]) * weight * (1 - thumbGrip) + (pressed[2] - rest[2]) * thumbGrip;
    const scale = length / Math.hypot(x, y, z);
    return [x * scale, y * scale, z * scale];
  };
}

function addFingers(side: string, sign: number, palm: Joint): void {
  const holdsRacket = sign === 1;
  for (const finger of fingers) {
    const id = side + finger.name;
    let parent = joint(id + 'Mcp', palm, finger.base, { detail: 'joint' });
    for (const [index, { end, relaxed, closed, detail }] of phalanges.entries()) {
      const length = finger.lengths[index];
      const grip = forehandFingers[finger.name];
      const start = holdsRacket ? grip.angles[index] : relaxed + finger.curl;
      const finish = holdsRacket ? start + 6 : closed + finger.curl / 4;
      const spread = holdsRacket ? grip.spread[index] : 0;
      const planarLength = length * Math.sqrt(1 - spread ** 2);
      parent = joint(id + end, parent, (closure) => {
        const angle = (start + (finish - start) * closure) * Math.PI / 180;
        return [-sign * planarLength * Math.sin(angle), -planarLength * Math.cos(angle), length * spread];
      }, { detail });
    }
  }

  if (holdsRacket) {
    // The thumb approaches the opposite bevel of the grip to form a V with the index.
    const base = joint(side + 'ThumbCmc', palm, [-0.005, 0.035, 0.014], { detail: 'joint' });
    const mcp = joint(side + 'ThumbMcp', base,
      opposeThumb([-0.011, -0.030, 0.010], [-0.011, -0.031, 0.008], [-0.012, -0.030, 0.008]), { detail: 'joint' });
    const ip = joint(side + 'ThumbIp', mcp,
      opposeThumb([-0.015, -0.022, 0.008], [-0.013, -0.024, 0.007], [-0.004, -0.025, 0.009]), { detail: 'joint' });
    joint(side + 'ThumbTip', ip,
      opposeThumb([0.004, -0.020, 0.006], [0.006, -0.020, 0.004], [0.005, -0.015, 0.014]), { detail: 'tip' });
    return;
  }

  const thumbBase = joint(side + 'ThumbCmc', palm, [-sign * 0.004, 0.048, 0.017], { detail: 'joint' });
  const thumbMcp = joint(side + 'ThumbMcp', thumbBase,
    opposeThumb([-sign * 0.008, -0.025, 0.022], [-sign * 0.019, -0.026, 0.004]), { detail: 'joint' });
  const thumbIp = joint(side + 'ThumbIp', thumbMcp,
    opposeThumb([-sign * 0.009, -0.023, 0.013], [-sign * 0.019, -0.012, -0.013]), { detail: 'joint' });
  joint(side + 'ThumbTip', thumbIp,
    opposeThumb([-sign * 0.010, -0.019, 0.001], [-sign * 0.009, -0.010, -0.017]), { detail: 'tip' });
}

const restingPelvis: Point3 = [0, 0.96, 0];
const pelvis = joint('pelvis', null, restingPelvis);
const waist = joint('waist', pelvis, [0, 0.15, 0.02]);
const chest = joint('chest', waist, [0, 0.29, -0.035]);
const neck = joint('neck', chest, [0, 0.14, 0.015]);
const headRadii: Point3 = [0.09, 0.125, 0.107];
const head = joint('head', neck, [0, 0.135, 0.025], { radii: headRadii });
const rightUpperArm: Point3 = [0.021, -0.305, -0.032];
const rightForearm: Point3 = [-0.017, -0.255, 0.067];

function unit([x, y, z]: Point3): Point3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function difference([x, y, z]: Point3, [a, b, c]: Point3): Point3 {
  return [x - a, y - b, z - c];
}

function scaled([x, y, z]: Point3, scale: number): Point3 {
  return [x * scale, y * scale, z * scale];
}

function dot([x, y, z]: Point3, [a, b, c]: Point3): number {
  return x * a + y * b + z * c;
}

function cross([x, y, z]: Point3, [a, b, c]: Point3): Point3 {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

function rotateAround([x, y, z]: Point3, [ax, ay, az]: Point3, cos: number, sin: number): Point3 {
  const along = (ax * x + ay * y + az * z) * (1 - cos);
  return [
    x * cos + (ay * z - az * y) * sin + ax * along,
    y * cos + (az * x - ax * z) * sin + ay * along,
    z * cos + (ax * y - ay * x) * sin + az * along,
  ];
}

function perpendicular(vector: Point3, axis: Point3): Point3 {
  return unit(difference(vector, scaled(axis, dot(vector, axis))));
}

function guideLeftHand(target: Point3, weight: number, palm: Point3, fingers: Point3, closure: number): void {
  const shoulder = leftShoulder.position;
  const upper = difference(leftElbow.position, shoulder);
  const forearm = difference(leftWrist.position, leftElbow.position);
  const toward = unit(difference(target, shoulder));
  const outward = perpendicular([-1, 0, 0], toward);

  function blend(from: Point3, to: Point3): Point3 {
    const axis = cross(from, to);
    const sine = Math.hypot(...axis);
    const angle = weight * Math.atan2(sine, dot(from, to));
    const rotationAxis = sine > 1e-9 ? unit(axis) : outward;
    return rotateAround(from, rotationAxis, Math.cos(angle), Math.sin(angle));
  }

  const upperAim = unit(translate(toward, scaled(outward, 0.10)));
  const forearmAim = unit(translate(toward, scaled(outward, 0.55)));
  leftElbow.position = translate(shoulder, scaled(blend(unit(upper), upperAim), Math.hypot(...upper)));
  leftWrist.position = translate(leftElbow.position, scaled(blend(unit(forearm), forearmAim), Math.hypot(...forearm)));

  // Keep the fingers angled away from the flight line so the palm can face the shuttle.
  const wristAim = unit(difference(target, leftWrist.position));
  const wristOut = perpendicular(outward, wristAim);
  const palmAim = translate(scaled(wristAim, Math.cos(24 * radians)), scaled(wristOut, -Math.sin(24 * radians)));
  const fingerAim = translate(scaled(wristAim, Math.sin(24 * radians)), scaled(wristOut, Math.cos(24 * radians)));
  // Align the palm normal, then rotate the fingers in the palm plane. This keeps the hand rigid.
  const swing = cross(palm, palmAim);
  const swingLength = Math.hypot(...swing);
  const swingAxis = swingLength > 1e-9 ? unit(swing) : fingers;
  const swingAngle = Math.atan2(swingLength, dot(palm, palmAim));
  const align = swingAngle * weight;
  const x = rotateAround(palm, swingAxis, Math.cos(align), Math.sin(align));
  const from = rotateAround(fingers, swingAxis, Math.cos(align), Math.sin(align));
  const remaining = align - swingAngle;
  const to = rotateAround(fingerAim, swingAxis, Math.cos(remaining), Math.sin(remaining));
  const twist = weight * Math.atan2(dot(x, cross(from, to)), dot(from, to));
  const down = rotateAround(from, x, Math.cos(twist), Math.sin(twist));
  const z = cross(down, x);
  for (const node of joints) {
    if (node.armSide !== -1 || !node.followsForearm || node === leftWrist) continue;
    const [dx, dy, dz] = typeof node.offset === 'function' ? node.offset(closure) : node.offset;
    node.position = translate(node.parent!.position,
      translate(scaled(x, dx), translate(scaled(down, -dy), scaled(z, dz))));
  }
}

const rightUpperArmAxis = unit(rightUpperArm);
const rightForearmAxis = unit(rightForearm);

for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
  const shoulder = joint(`${side}Shoulder`, chest, [sign * 0.205, 0.015, 0]);
  const elbow = joint(`${side}Elbow`, shoulder,
    [sign * rightUpperArm[0], rightUpperArm[1], rightUpperArm[2]], { armSide: sign });
  const wrist = joint(`${side}Wrist`, elbow,
    sign === 1 ? rightForearm : [-rightForearm[0], rightForearm[1], rightForearm[2]], { followsForearm: true });
  const palm = joint(`${side}Hand`, wrist, [-sign * 0.01, -0.085, 0.02], { detail: 'joint' });
  addFingers(side, sign, palm);

  const hipOffset: Point3 = [sign * 0.105, -0.045, 0];
  const kneeOffset: Point3 = [sign * 0.018, -0.425, 0.035];
  const ankleOffset: Point3 = [sign * 0.006, -0.415, -0.045];
  const hip = joint(`${side}Hip`, pelvis, hipOffset);
  const knee = joint(`${side}Knee`, hip, kneeOffset);
  const ankle = joint(`${side}Ankle`, knee, ankleOffset);
  const heel = joint(`${side}Heel`, ankle, [0, -0.055, -0.06]);
  const toe = joint(`${side}Toe`, heel, [0, 0, 0.245]);
  for (const node of [hip, knee, ankle, heel, toe]) legJoints.add(node);
  legs.push({
    side: sign,
    hip,
    knee,
    ankle,
    hipOffset,
    restingKnee: knee.position,
    thighLengthSquared: kneeOffset[0] ** 2 + kneeOffset[1] ** 2 + kneeOffset[2] ** 2,
    shinLengthSquared: ankleOffset[0] ** 2 + ankleOffset[1] ** 2 + ankleOffset[2] ** 2,
    foot: [ankle, heel, toe].map((node) => ({ node, rest: node.position })),
  });
  footBraces.push({ from: ankle, to: toe, fine: false });
}

const rightHand = joints.find(({ id }) => id === 'rightHand')!;
const leftShoulder = joints.find(({ id }) => id === 'leftShoulder')!;
const leftElbow = joints.find(({ id }) => id === 'leftElbow')!;
const leftWrist = joints.find(({ id }) => id === 'leftWrist')!;
const rightWrist = rightHand.parent!;
const racketGripOffset: Point3 = [-0.026, -0.039, 0.004];
const racketYaw = 0.33;
const racketPitch = -0.22;
const racketAxis: Point3 = [
  Math.sin(racketYaw) * Math.cos(racketPitch),
  Math.sin(racketPitch),
  Math.cos(racketYaw) * Math.cos(racketPitch),
];
// Roll the string bed almost upright for the handshake orientation.
const racketRoll = 0.28;
const racketAcross: Point3 = [
  -Math.sin(racketYaw) * Math.sin(racketPitch) * Math.cos(racketRoll) + Math.cos(racketYaw) * Math.sin(racketRoll),
  Math.cos(racketPitch) * Math.cos(racketRoll),
  -Math.cos(racketYaw) * Math.sin(racketPitch) * Math.cos(racketRoll) - Math.sin(racketYaw) * Math.sin(racketRoll),
];
const racket: RacketPose = { grip: rightHand.position, axis: racketAxis, across: racketAcross };
poseStandingSkeleton({});

export const standingSkeleton = {
  joints,
  racket,
  pelvis,
  thighs: legs.map(({ side, hip, knee }) => ({ side, hip, knee })),
  bones: [
    ...joints.flatMap((node) => node.parent
      ? [{ from: node.parent, to: node, fine: Boolean(node.detail) }]
      : []),
    ...footBraces,
  ],
  height: head.position[1] + headRadii[1],
};
