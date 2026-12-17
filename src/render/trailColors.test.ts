import { describe, expect, it } from 'vitest';
import { SHOT_NAMES, type ShotType } from '../sim/shots';
import { TRAIL_COLORS, trailKind } from './trailColors';

describe('shuttle trail colours', () => {
  it('groups shots by the button that plays them', () => {
    expect(trailKind('clear')).toBe('high');
    expect(trailKind('serve-high')).toBe('high');
    expect(trailKind('drive')).toBe('flat');
    expect(trailKind('lift-att')).toBe('flat');
    expect(trailKind('smash-jump')).toBe('power');
    expect(trailKind('net-kill')).toBe('power');
    expect(trailKind('net-shot')).toBe('soft');
    expect(trailKind('drop-fast')).toBe('soft');
    expect(trailKind('reverse-slice')).toBe('slice');
  });

  it('every shot has a colour and the families are distinct', () => {
    for (const shot of Object.keys(SHOT_NAMES) as ShotType[]) expect(TRAIL_COLORS[trailKind(shot)]).toBeTypeOf('number');
    const colours = Object.values(TRAIL_COLORS);
    expect(new Set(colours).size).toBe(colours.length);
  });
});
