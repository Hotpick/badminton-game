import { readyRacketArm, restingJump, type DrivePose, type JumpFoot, type JumpPose } from './model';

export const smashDuration = 3400;
export const smashContactTime = 1230;
export const smashDownAngle = 25 * Math.PI / 180;

const takeoff = 930;
const touchdown = 1550;
const radians = Math.PI / 180;

function progress(time: number, start: number, end: number): number {
  return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

function ease(time: number, start: number, end: number): number {
  const t = progress(time, start, end);
  return t * t * (3 - 2 * t);
}

function sampleFoot(time: number, racketSide: boolean): JumpFoot {
  const tuck = ease(time, takeoff, racketSide ? 1125 : 1095);
  const extend = ease(time, racketSide ? 1125 : 1095, racketSide ? 1450 : 1420);
  const fold = tuck * (1 - extend);
  const heelRise = ease(time, racketSide ? 788 : 810, takeoff);
  const heelSettle = ease(time, touchdown, racketSide ? 1645 : 1610);
  const pitchAtTakeoff = racketSide ? 25 : 19;
  const pitchAtLanding = racketSide ? 15 : 10;

  return {
    back: (racketSide ? 0.37 : 0.24) * fold,
    lift: (racketSide ? 0.33 : 0.24) * fold,
    pitch: (pitchAtTakeoff * heelRise + (pitchAtLanding - pitchAtTakeoff) * extend - pitchAtLanding * heelSettle) * radians,
  };
}

// Racket-low position (RLP), high contact and short diagonal follow-through.
// Ramasamy et al., Fig. 4: lead with elevation, then extend the elbow and rotate the shoulder late.
const racketLow = { lift: 104, sweep: 27, bend: 105, upperRoll: -97, roll: -99, wrist: -55 };
const contact = { lift: 155, sweep: 13, bend: 8, upperRoll: 10, roll: -30, wrist: 20 };
const finish = { lift: 80, sweep: 90, bend: 30, upperRoll: 30, roll: 25, wrist: 27 };

export function sampleJumpSmash(time: number): { drive: DrivePose; jump: JumpPose; squat: number } {
  if (time <= 320 || time >= 2230) return { drive: readyRacketArm, jump: restingJump, squat: 0 };

  const flight = progress(time, takeoff, touchdown);
  const height = 0.36 * 4 * flight * (1 - flight);
  const guide = ease(time, 450, 880) * (1 - ease(time, 1000, 1390));
  const push = progress(time, 730, takeoff) ** 2;
  const absorb = 1 - (1 - progress(time, touchdown, 1660)) ** 2;
  const squat = 1.25 * ease(time, 320, 680) * (1 - push) +
    1.12 * absorb * (1 - ease(time, 1680, 2110));
  const windup = ease(time, 390, 1070);
  const extension = ease(time, 1070, smashContactTime);
  const shoulderRoll = ease(time, 1110, smashContactTime);
  const through = ease(time, smashContactTime - 18, 1490);
  const recover = ease(time, 1510, 2230);
  const tuckFreeArm = ease(time, 1030, 1345) * (1 - ease(time, 1490, 1960));

  // Coil side-on, then start opening the hips in flight before the shoulders follow.
  // The transient pelvis–thorax separation follows the pattern in King et al., Fig. 4.
  const hipTurn = -32 * ease(time, 395, 955) + 32 * ease(time, 975, 1195) +
    10 * ease(time, 1195, 1440) - 10 * recover;
  const chestTurn = -54 * ease(time, 420, 985) + 61 * ease(time, 1050, smashContactTime) +
    16 * through - 23 * recover;

  function angle(channel: keyof typeof contact, strike = extension): number {
    const ready = readyRacketArm[channel] / radians;
    return (ready +
      (racketLow[channel] - ready) * windup +
      (contact[channel] - racketLow[channel]) * strike +
      (finish[channel] - contact[channel]) * through +
      (ready - finish[channel]) * recover) * radians;
  }

  return {
    jump: { height, hipTurn: hipTurn * radians, guide, leftFoot: sampleFoot(time, false), rightFoot: sampleFoot(time, true) },
    squat,
    drive: {
      lift: angle('lift'),
      sweep: angle('sweep'),
      bend: angle('bend'),
      upperRoll: angle('upperRoll', shoulderRoll),
      roll: angle('roll', shoulderRoll),
      wrist: angle('wrist'),
      turn: chestTurn * radians,
      faceForward: ease(time, 1140, smashContactTime) * (1 - ease(time, 1240, 1410)),
      faceDown: smashDownAngle,
      thumbGrip: 0,
      squeeze: ease(time, 1145, smashContactTime) * (1 - ease(time, 1240, 1430)),
      load: 0,
      rise: 0.84 * push * (1 - ease(time, touchdown, 1930)),
      freeArm: { lift: 8 * radians * tuckFreeArm, sweep: 21 * radians * tuckFreeArm, bend: 30 * radians * tuckFreeArm },
    },
  };
}
