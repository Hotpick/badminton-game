import { expect, it } from 'vitest';
import { emptyInput, type ShotFamily } from '../input/types';
import { SIM_DT } from '../sim/constants';
import { serveSpot } from '../sim/rules';
import { planShot, solvePlan } from '../sim/shots';
import { solveForNetClearance } from '../sim/trajectory';
import { lerp, v3, type Vec3 } from '../sim/vec3';
import { World, type ContactEvent } from '../sim/world';
import { AthletePose } from './athletePose';
import { previewInterception } from './interception';

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

it.each([
  { name: 'flat shot at the net', flat: true, release: 17, maxApproach: 0.06, maxFollow: 0.10 },
  { name: 'jump return of a flick serve', flat: false, release: 98, maxApproach: 0.18, maxFollow: 0.20 },
])('keeps the racket continuous through the $name', ({ flat, release, maxApproach, maxFollow }) => {
  const world = new World();
  const player = world.playerOf(1);
  player.pos = flat ? { x: 0, y: 0.5 } : serveSpot(1, true, true);
  player.prevPos = { ...player.pos };
  world.rand = () => 0.25;

  const origin = flat ? v3(0, -3, 1.55) : v3(-0.6, -2.23, 1);
  const family: ShotFamily = flat ? 'flat' : 'power';
  if (flat) {
    const launch = solveForNetClearance(origin, { x: 0, y: 4.8 }, 0.12)!;
    world.launch(origin, launch.vel, -1);
  } else {
    const plan = planShot('serve-flick', {
      side: -1, serving: true, contact: origin, power: 0.55, aim: { x: 0, y: 0 }, quality: 1,
      body: { x: -0.45, y: -2.58 }, family: 'power', slice: false, deception: false, airborne: false,
    }, world.rand);
    world.launch(origin, solvePlan(plan, origin, -1).vel, -1);
  }

  const model = new AthletePose();
  const poses: ReturnType<AthletePose['sample']>[] = [];
  let hit: ContactEvent | undefined;
  let hitTick = -1;
  for (let tick = 0; tick < 120; tick++) {
    const input = emptyInput();
    input.explosivePressed = !flat && tick === 66;
    if (tick === release - 8) input.shotPressed = family;
    input.shot[family] = tick >= release - 8 && tick < release;
    world.step([input, null]);
    for (const event of world.drainEvents()) {
      if (event.type === 'contact' && event.side === 1) {
        hit = event;
        hitTick = tick;
      }
    }
    const contact = hit ? { point: hit.contact, shot: hit.shot, age: (tick - hitTick) * SIM_DT, forehand: player.swing?.forehand ?? true } : null;
    const shuttle = lerp(world.shuttle.prevPos, world.shuttle.pos, 0.5);
    poses.push(model.sample(player, 0.5, shuttle, false, contact, null, previewInterception(world, 1)));
    if (hit && tick === hitTick + 1) break;
  }

  expect(hit?.shot).toBe(flat ? 'push' : 'smash-jump');
  const impact = poses[hitTick];
  expect(impact.racketHead).toEqual(hit!.contact);
  expect(distance(poses[hitTick - 1].racketHead, impact.racketHead)).toBeLessThan(maxApproach);
  expect(distance(poses[hitTick + 1].racketHead, impact.racketHead)).toBeLessThan(maxFollow);
  expect(Math.abs(distance(impact.racketHead, impact.handR) - distance(poses[hitTick + 1].racketHead, poses[hitTick + 1].handR))).toBeLessThan(0.03);
});
