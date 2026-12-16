import { describe, expect, it } from 'vitest';
import { emptyInput } from '../input/types';
import { COURT, SIM_DT } from './constants';
import { createPlayer, inReach, stepPlayer } from './player';
import { SHOT_PRESETS } from './shotPresets';
import { createShuttle, launchShuttle, stepShuttle } from './shuttle';
import { predictFlight, solveShot } from './trajectory';
import { v3 } from './vec3';

/**
 * Перевірка балансу: «ідеальний» бот (split-step вчасно, біжить до найкращої точки перехоплення)
 * має дотягуватися до подач з кутів. Якщо ні — гравець занадто повільний або досяжність замала.
 */
function botReaches(shotId: string, tx: number, ty: number, standStill = false): boolean {
  const preset = SHOT_PRESETS.find((s) => s.id === shotId)!;
  const from = v3(0, -preset.fromDepth, preset.contactZ);
  const sol = solveShot(from, { x: tx, y: ty }, preset.solve)!;
  const path = predictFlight(from, sol.vel).samples;
  const p = createPlayer(1);
  // Ціль бота: найближча до нього точка траєкторії на зручній висоті для удару (0.3–2.7 м).
  const ok = path.filter((s) => s.y > 0.3 && s.z > 0.3 && s.z < 2.7);
  const dist = (s: { x: number; y: number }) => Math.hypot(s.x - p.pos.x, s.y - p.pos.y);
  const aim = ok.length ? ok.reduce((a, b) => (dist(b) < dist(a) ? b : a)) : path[path.length - 1];
  const sh = createShuttle();
  launchShuttle(sh, from, sol.vel);
  // Split-step так, щоб приземлитися в момент удару (≈0.2 с у повітрі).
  let t = -0.2;
  stepPlayer(p, { ...emptyInput(), splitPressed: true }, { autoReturn: false });
  for (; t < 0; t += SIM_DT) stepPlayer(p, emptyInput(), { autoReturn: false });
  while (sh.phase === 'flight') {
    const dx = aim.x - p.pos.x;
    const dy = aim.y - p.pos.y;
    const d = Math.hypot(dx, dy);
    const move = !standStill && d > 0.5 ? { x: dx / d, y: dy / d } : { x: 0, y: 0 };
    stepPlayer(p, { ...emptyInput(), move }, { autoReturn: false });
    stepShuttle(sh);
    if (inReach(p, sh.pos)) return true;
  }
  return false;
}

const w = COURT.singlesHalfWidth - 0.35;
const corners: Record<string, [number, number][]> = {
  'clear-def': [[-w, 6.4], [w, 6.4]],
  'clear-att': [[-w, 6.4], [w, 6.4]],
  'drop-slow': [[-w, 1.0], [w, 1.0]],
  'drop-fast': [[-w, 2.2], [w, 2.2]],
  net: [[-w, 0.6], [w, 0.6]],
  smash: [[-w, 4.5], [w, 4.5]],
  drive: [[-w, 4.2], [w, 4.2]],
};

describe('reachability from base position', () => {
  for (const [id, pts] of Object.entries(corners)) {
    for (const [x, y] of pts) {
      it(`${id} → (${x.toFixed(1)}, ${y})`, () => {
        expect(botReaches(id, x, y)).toBe(true);
      });
    }
  }
});

describe('corners are not reachable without moving', () => {
  for (const [id, pts] of Object.entries(corners)) {
    it(`${id} → (${pts[0][0].toFixed(1)}, ${pts[0][1]}) needs footwork`, () => {
      expect(botReaches(id, pts[0][0], pts[0][1], true)).toBe(false);
    });
  }
});
