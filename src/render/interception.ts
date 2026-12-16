import { GRAVITY, SIM_DT } from '../sim/constants';
import { inReach, type Side } from '../sim/player';
import { SWING } from '../sim/swing';
import type { Vec3 } from '../sim/vec3';
import type { World } from '../sim/world';

export interface Interception {
  point: Vec3;
  seconds: number;
}

const LOOKAHEAD = 0.125;

/** A short visual preview of the first reachable sample near the swing window. */
export function previewInterception(world: World, side: Side): Interception | null {
  const player = world.playerOf(side);
  const swing = player.swing;
  if (!swing || swing.contacted || swing.phase === 'recover' || world.lastHitter === side) return null;
  const delay = swing.deception ? SWING.deceptionDelay : 0;
  const opens = swing.phase === 'swing'
    ? world.time + delay - swing.t
    : (swing.swingAt ?? world.time + SIM_DT) + delay;
  const samplePlayer = { ...player, pos: { ...player.pos } };
  for (const sample of world.futurePath(LOOKAHEAD)) {
    if (sample.t < Math.max(world.time + SIM_DT * 0.5, opens) || sample.pos.y * side <= 0) continue;
    if (sample.t > opens + SWING.windowEnd + SIM_DT) break;
    const seconds = sample.t - world.time;
    samplePlayer.pos.x = player.pos.x + player.vel.x * seconds;
    samplePlayer.pos.y = player.pos.y + player.vel.y * seconds;
    if (player.mode === 'jump' || player.mode === 'split') {
      samplePlayer.z = Math.max(0, player.z + (player.vz - 0.5 * GRAVITY * (seconds + SIM_DT)) * seconds);
    }
    if (inReach(samplePlayer, sample.pos)) return { point: sample.pos, seconds };
  }
  return null;
}
