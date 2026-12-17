import { emptyInput, type PlayerInput } from '../input/types';
import { SIM_DT, SIM_HZ } from '../sim/constants';
import { createPlayer, stepPlayer, type PlayerState } from '../sim/player';
import { strokeFor } from '../sim/shots';
import { stepSwing } from '../sim/swing';
import { v3, type Vec3 } from '../sim/vec3';
import { AthletePose, type Pose } from '../render/athletePose';

export const FRAME_RATE = 60;
const ticksPerFrame = SIM_HZ / FRAME_RATE;
export const CLIPS = {
  idle: 104, ready: 104, 'split-step': 110, run: 102, footwork: 150, retreat: 96,
  lunge: 60, 'forward-lunge': 60, 'side-lunge': 60,
  clear: 66, smash: 66, 'jump-smash': 78, backhand: 66, serve: 66, 'net-shot': 72,
};
export type Animation = keyof typeof CLIPS;

export interface ClipFrame {
  player: PlayerState;
  pose: Pose;
}

const strokes = {
  clear: { family: 'high', shot: 'clear', x: 0.42, z: 2.46 },
  smash: { family: 'power', shot: 'smash', x: 0.47, z: 2.42 },
  'jump-smash': { family: 'power', shot: 'smash-jump', x: 0.47, z: 2.8 },
  // Справжній бекхенд б'ють на відході в лівий задній кут: волан ліворуч і трохи попереду корпусу.
  backhand: { family: 'high', shot: 'clear', x: -0.5, z: 2.16 },
  serve: { family: 'soft', shot: 'serve-short', x: 0.24, z: 0.97 },
  'net-shot': { family: 'soft', shot: 'net-shot', x: 0.3, z: 1.0 },
} as const;

const lungeDirections = {
  lunge: { x: 0.8, y: -0.6 },
  'forward-lunge': { x: 0, y: -1 },
  'side-lunge': { x: 1, y: 0 },
  'net-shot': { x: 0, y: -1 },
};

const start: Partial<Record<Animation, number>> = {
  backhand: 4.5, clear: 5.0, run: 4.7, 'net-shot': 2.75, retreat: 2.6,
};
const releaseTick = 42;
const impactTick = releaseTick + 6;

/** Scripted stick input for the movement clips, in sim ticks (120 Hz). */
function steer(animation: Animation, tick: number, input: PlayerInput) {
  input.splitPressed = false;
  input.move = { x: 0, y: 0 };
  if (animation === 'run' && tick < 127) input.move = { x: 0.25, y: -0.96 };
  if (animation === 'split-step') {
    // Split as the opponent strikes, a loaded first push to the right, then recovery to base.
    input.splitPressed = tick === 24;
    if (tick >= 52 && tick < 104) input.move = { x: 1, y: 0 };
  }
  // Deep retreat to the rear forehand corner: a long backward run that turns into crossover steps.
  if (animation === 'retreat' && tick >= 10 && tick < 110) input.move = { x: 0.45, y: 0.89 };
  // Late to the rear backhand corner: still moving back and left as the shuttle is struck.
  if (animation === 'backhand' && tick < impactTick + 4) input.move = { x: -0.45, y: 0.89 };
  if (animation === 'footwork') {
    // Chassé to the right, plant and change direction, cover the left side, then recover.
    if (tick >= 10 && tick < 82) input.move = { x: 1, y: 0 };
    else if (tick >= 82 && tick < 196) input.move = { x: -1, y: 0 };
  }
  const lunge = animation in lungeDirections ? lungeDirections[animation as keyof typeof lungeDirections] : null;
  if (lunge && tick === 15) input.move = lunge;
  input.lungePressed = lunge !== null && tick === 15;
  input.explosivePressed = animation === 'jump-smash' && tick === 16;
}

const autoReturn = (animation: Animation, tick: number) =>
  (animation === 'split-step' && tick >= 112) || (animation === 'footwork' && tick >= 200) || (animation === 'retreat' && tick >= 150);

function freshPlayer(animation: Animation) {
  const player = createPlayer(1);
  player.pos.y = start[animation] ?? player.pos.y;
  player.prevPos = { ...player.pos };
  // The backhand clip opens mid-retreat: the player is already late and moving to the corner.
  if (animation === 'backhand') player.vel = { x: -0.9, y: 1.8 };
  return player;
}

/** Where the player stands at the impact tick, so moving strokes meet the shuttle in reach. */
function impactBase(animation: Animation): Vec3 {
  const player = freshPlayer(animation);
  const input = emptyInput();
  for (let tick = 1; tick <= impactTick; tick++) {
    steer(animation, tick, input);
    stepPlayer(player, input, { autoReturn: false });
  }
  return v3(player.pos.x, player.pos.y, player.z);
}

export function buildClip(animation: Animation): ClipFrame[] {
  const rig = new AthletePose();
  const player = freshPlayer(animation);
  const input = emptyInput();
  const stroke = animation in strokes ? strokes[animation as keyof typeof strokes] : null;
  const moving = animation === 'net-shot' || animation === 'backhand';
  const at = moving ? impactBase(animation) : v3(player.pos.x, player.pos.y);
  const lead = animation === 'backhand' ? 0.12 : moving ? 0.72 : 0.55;
  const impact = stroke ? v3(at.x + stroke.x, at.y - lead, stroke.z) : null;
  const frames: ClipFrame[] = [];

  for (let tick = 0; tick < CLIPS[animation] * ticksPerFrame; tick++) {
    if (tick > 0) {
      steer(animation, tick, input);
      stepPlayer(player, input, { autoReturn: autoReturn(animation, tick) });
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
    // Rear-court strokes see an incoming shuttle, so the rig takes its side-on preparation.
    const incoming = animation === 'backhand' || animation === 'clear';
    const shuttle = impact && tick < impactTick
      ? incoming ? { ...impact, y: impact.y + age * 3 } : impact
      : null;
    // The game forecasts the contact point and time once the shuttle is within 125 ms of a reachable
    // swing (`previewInterception`). The Lab knows the contact exactly, so it passes the same forecast.
    const ahead = (impactTick - tick) * SIM_DT;
    const interception = impact && player.swing && !player.swing.contacted && ahead > 0 && ahead <= 0.125
      ? { point: impact, seconds: ahead } : null;
    const pose = rig.sample(player, 1, shuttle, serving, hit, null, interception, animation === 'ready');
    if (tick % ticksPerFrame === 0) {
      frames.push({ player: { ...player, pos: { ...player.pos }, vel: { ...player.vel } }, pose });
    }
  }
  return frames;
}
