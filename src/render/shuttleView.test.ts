import { describe, expect, it } from 'vitest';
import type { ShotType } from '../sim/shots';
import { ShuttleView } from './shuttleView';
import { TRAIL_COLORS } from './trailColors';

type Instr = { action: string; data?: { style?: { color?: number } } };
const colors = (g: { context: { instructions: Instr[] } }, action: string) =>
  new Set(g.context.instructions.filter((i) => i.action === action).map((i) => i.data?.style?.color));

/** Політ після удару: кілька кадрів уздовж корту. */
function fly(view: ShuttleView, shot: ShotType | null) {
  view.update({ x: 0, y: 3, z: 2.5 }, { x: 0, y: 2, z: -3 }, true);
  if (shot) view.hit(shot);
  for (let k = 0; k < 6; k++) view.update({ x: 0, y: 2.9 - 0.4 * k, z: 2.4 - 0.15 * k }, { x: 0, y: -40, z: -12 }, true);
}

describe('shuttle trail colour', () => {
  it('a smash leaves a red trail and tinted path dots', () => {
    const v = new ShuttleView();
    fly(v, 'smash');
    expect(colors(v.body as never, 'stroke')).toContain(TRAIL_COLORS.power);
    const dots = colors(v.path as never, 'fill');
    expect(dots.has(0xffffff)).toBe(false);
    expect(dots.size).toBe(1);
  });

  it('a drop is blue, and a new shot changes the colour', () => {
    const v = new ShuttleView();
    fly(v, 'smash');
    fly(v, 'drop');
    expect(colors(v.body as never, 'stroke')).toContain(TRAIL_COLORS.soft);
    expect(colors(v.body as never, 'stroke')).not.toContain(TRAIL_COLORS.power);
  });

  it('a flight without a contact event (robot feed) stays neutral', () => {
    const v = new ShuttleView();
    fly(v, 'smash');
    fly(v, null);
    expect(colors(v.path as never, 'fill')).toEqual(new Set([0xffffff]));
    expect(colors(v.body as never, 'stroke')).not.toContain(TRAIL_COLORS.power);
  });
});
