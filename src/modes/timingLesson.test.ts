import { expect, it } from 'vitest';
import { World } from '../sim/world';
import { solveShot } from '../sim/trajectory';
import { SIM_DT } from '../sim/constants';
import { demoInput, timingFeed } from './timingLesson';

it.each([-3, -2, -1, 0, 1, 2, 3, 4, 5])('відпуск зі зсувом у тактах %i', offset => {
  const w = new World();
  const { spot, target: timingTarget } = timingFeed(offset < 0 ? -1 : 1);
  const from = { x: timingTarget.x, y: -5.8, z: 2.6 };
  w.assist[0].autoTiming = false;
  w.launch(from, solveShot(from, timingTarget, { kind: 'apex', m: 8 })!.vel, -1);
  const player = w.players[0];
  for (let i = 0; i < 3 / SIM_DT; i++) {
    const left = w.idealSwingTime(player)! - w.time - SIM_DT + offset * SIM_DT;
    w.step([demoInput(player, spot, left), null]);
    for (const e of w.drainEvents()) {
      if (e.type !== 'contact') continue;
      expect(Math.hypot(player.pos.x - spot.x, player.pos.y - spot.y)).toBeLessThan(0.02);
      expect(Math.abs(e.contact.x - player.pos.x)).toBeLessThan(0.02);
      expect(player.pos.y - e.contact.y).toBeCloseTo(0.4, 1);
      expect(e.contact.z).toBeGreaterThan(2);
      expect(e.power).toBe(1);
      expect(e.timing).toBe('perfect');
      expect(e.quality).toBeGreaterThan(0.97);
      if (offset === 0) expect(Math.round(e.quality * 100)).toBe(100);
      return;
    }
  }
  throw Error('Немає контакту');
});
