import { expect, it } from 'vitest';
import { AI_LEVELS, AiPlayer, type AiLevelId } from '../ai/aiPlayer';
import { seeded } from '../ai/sim.testutil';
import { SIM_DT } from './constants';
import { serveSpot } from './rules';
import { World } from './world';

// Регресія: AI тримав замах, волан заходив у циліндр тіла перед ним (10–25 см) — рахувалося «влучання в тіло»,
// а через 2 кадри той самий гравець ще й відбивав волан.
it('a body hit is final: the same player never returns the shuttle afterwards', () => {
  const levels: AiLevelId[] = ['easy', 'medium', 'hard'];
  let bodies = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const w = new World();
    w.rand = seeded(seed * 7 + 1);
    const ai = [
      new AiPlayer(w, 1, AI_LEVELS[levels[seed % 3]], seeded(seed * 13 + 2)),
      new AiPlayer(w, -1, AI_LEVELS[levels[(seed >> 2) % 3]], seeded(seed * 17 + 3)),
    ];
    w.players[0].pos = { ...serveSpot(1, true, false) };
    w.players[1].pos = { ...serveSpot(-1, true, true) };
    w.giveServe(1);
    let body: { side: number; t: number } | null = null;
    let done = false;
    for (let t = 0; t < 40 && !done; t += SIM_DT) {
      w.step([ai[0].poll(), ai[1].poll()]);
      for (const e of w.drainEvents()) {
        if (e.type === 'body' && !body) {
          body = { side: e.side, t };
          bodies++;
          const p = w.playerOf(e.side);
          // Влучання тільки в сам тулуб, якщо гравець ще замахувався.
          if (p.swing && p.swing.phase !== 'recover' && !p.swing.contacted)
            expect(-p.side * (e.pos.y - p.pos.y), `seed ${seed}`).toBeLessThanOrEqual(0.1 + 1e-9);
        } else if (body && e.type === 'contact') {
          expect.fail(`seed ${seed}: body hit at ${body.t.toFixed(3)} then contact by ${e.side} at ${t.toFixed(3)}`);
        } else if (e.type === 'land') done = true;
      }
      if (body && t - body.t > 0.6) done = true;
    }
  }
  expect(bodies).toBeGreaterThanOrEqual(0);
}, 120000);
