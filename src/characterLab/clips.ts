import { emptyInput } from '../input/types';
import { SIM_DT, SIM_HZ } from '../sim/constants';
import { createPlayer, stepPlayer, type PlayerState } from '../sim/player';
import { strokeFor } from '../sim/shots';
import { stepSwing } from '../sim/swing';
import { v3 } from '../sim/vec3';
import { AthletePose, type Pose } from '../render/athletePose';

export const FRAME_RATE = 60;
const ticksPerFrame = SIM_HZ / FRAME_RATE;
export const CLIPS = {
  idle: 104, ready: 104, run: 102, lunge: 60, 'forward-lunge': 60, 'side-lunge': 60,
  smash: 66, 'jump-smash': 78, backhand: 66, serve: 66,
};
export type Animation = keyof typeof CLIPS;

export interface ClipFrame {
  player: PlayerState;
  pose: Pose;
}

const strokes = {
  smash: { family: 'power', shot: 'smash', x: 0.47, z: 2.42 },
  'jump-smash': { family: 'power', shot: 'smash-jump', x: 0.47, z: 2.8 },
  backhand: { family: 'high', shot: 'clear', x: -0.78, z: 2.16 },
  serve: { family: 'soft', shot: 'serve-short', x: 0.24, z: 0.97 },
} as const;

const lungeDirections = {
  lunge: { x: 0.8, y: -0.6 },
  'forward-lunge': { x: 0, y: -1 },
  'side-lunge': { x: 1, y: 0 },
};

export function buildClip(animation: Animation): ClipFrame[] {
  const rig = new AthletePose();
  const player = createPlayer(1);
  const input = emptyInput();
  const stroke = animation in strokes ? strokes[animation as keyof typeof strokes] : null;
  const lunge = animation in lungeDirections ? lungeDirections[animation as keyof typeof lungeDirections] : null;
  if (animation === 'backhand') player.pos.y = 5.2;
  if (animation === 'run') player.pos.y = 4.7;
  player.prevPos = { ...player.pos };

  const releaseTick = 42;
  const impactTick = releaseTick + 6;
  const impact = stroke ? v3(stroke.x, player.pos.y - 0.55, stroke.z) : null;
  const frames: ClipFrame[] = [];

  for (let tick = 0; tick < CLIPS[animation] * ticksPerFrame; tick++) {
    if (tick > 0) {
      input.move = animation === 'run' && tick < 127 ? { x: 0.25, y: -0.96 }
        : lunge && tick === 15 ? lunge : { x: 0, y: 0 };
      input.lungePressed = lunge !== null && tick === 15;
      input.explosivePressed = animation === 'jump-smash' && tick === 16;
      stepPlayer(player, input, { autoReturn: false });
    }
    if (stroke && impact) {
      const startsAt = animation === 'serve' ? 1 : 8;
      input.shotPressed = tick === startsAt ? stroke.family : null;
      input.shot[stroke.family] = tick >= startsAt && tick < releaseTick;
      player.swing = stepSwing(player.swing, input, player.time).swing;
      if (player.swing) {
        player.swing.stroke = strokeFor(impact.z, player.z);
        player.swing.forehand = animation !== 'backhand';
        player.swing.contacted = tick >= impactTick;
      }
    }

    const age = (tick - impactTick) * SIM_DT;
    const hit = stroke && impact && age >= 0 && age < 0.45
      ? { point: impact, shot: stroke.shot, age, forehand: animation !== 'backhand' }
      : null;
    const serving = animation === 'serve' && tick < impactTick;
    // Feed the rig an incoming target so it recognizes the rear-court backhand.
    const shuttle = impact && tick < impactTick
      ? animation === 'backhand' ? { ...impact, y: impact.y + age * 3 } : impact
      : null;
    const pose = rig.sample(player, 1, shuttle, serving, hit, null, null, animation === 'ready');
    if (tick % ticksPerFrame === 0) {
      frames.push({ player: { ...player, pos: { ...player.pos }, vel: { ...player.vel } }, pose });
    }
  }
  return frames;
}
