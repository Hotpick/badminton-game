import { emptyInput } from '../input/types';
import { PLAYER, type PlayerState } from '../sim/player';
import { SIM_DT } from '../sim/constants';

export function timingFeed(side: number) {
  const spot = { x: side * 1.65, y: PLAYER.baseDepth + 1.65 };
  // Ціль — місце падіння. На висоті удару волан ще за 40 см перед гравцем.
  return { spot, target: { x: spot.x, y: spot.y - 0.1125 } };
}

export function demoInput(p: PlayerState, goal: PlayerState['pos'], left: number | null) {
  const input = emptyInput();
  const x = goal.x - p.pos.x;
  const y = goal.y - p.pos.y;
  const distance = Math.hypot(x, y);
  // Гальмуємо завчасно, як при відпусканні стіка.
  const speed = Math.hypot(p.vel.x, p.vel.y);
  if (distance > 0.003 && distance > speed ** 2 / (2 * PLAYER.brake)) {
    const scale = Math.min(1, distance * 5) / distance;
    input.move = { x: x * scale, y: y * scale };
  }
  if (distance < 0.03 && left !== null && left <= 1 && left > 1.5 * SIM_DT) {
    input.shot.high = true;
    if (!p.swing) input.shotPressed = 'high';
  }
  return input;
}
