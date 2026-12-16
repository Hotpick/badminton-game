import { describe, expect, it } from 'vitest';
import { SHOT_PRESETS } from '../sim/shotPresets';
import { predictFlight, solveShot } from '../sim/trajectory';
import { v3 } from '../sim/vec3';
import { RIG, requiredZoom } from './cameraRig';
import { CAMERA, VIEW_H, VIEW_W, setViewport } from './view';

/** Траєкторія еталонного удару: від P1 до P2 (dir = 1) або від P2 до P1 (dir = −1). */
function flight(id: string, dir: 1 | -1) {
  const p = SHOT_PRESETS.find((s) => s.id === id)!;
  const from = v3(0, dir * p.fromDepth, p.contactZ);
  const sol = solveShot(from, { x: p.targetX, y: -dir * p.targetDepth }, p.solve)!;
  return predictFlight(from, sol.vel).samples;
}

describe('camera rig', () => {
  it('barely moves for flat shots (a far jump smash contact may need a touch)', () => {
    for (const id of ['smash', 'smash-jump', 'drive', 'net', 'serve-short', 'drop-fast']) {
      expect(requiredZoom(flight(id, 1))).toBeGreaterThan(0.95);
      expect(requiredZoom(flight(id, -1))).toBeGreaterThan(0.95);
    }
  });

  it('pulls back for high shots and every high shot fits without hitting the zoom limit', () => {
    for (const id of ['clear-def', 'serve-high', 'lift']) {
      const z = requiredZoom(flight(id, 1));
      expect(z).toBeLessThan(1);
      expect(z).toBeGreaterThan(RIG.minZoom);
    }
  });

  it('tracks portrait mobile viewport size in RIG anchors and fits high shots', () => {
    const prev = { w: VIEW_W, h: VIEW_H, cy: CAMERA.cy };
    try {
      setViewport(240, 432, Math.round(432 * 0.36));
      expect(RIG.anchorX).toBe(120);
      expect(RIG.anchorY).toBe(428);
      for (const id of ['clear-def', 'serve-high', 'lift']) {
        const z = requiredZoom(flight(id, 1));
        expect(z).toBeGreaterThan(RIG.minZoom);
      }
    } finally {
      setViewport(prev.w, prev.h, prev.cy);
    }
  });
});
