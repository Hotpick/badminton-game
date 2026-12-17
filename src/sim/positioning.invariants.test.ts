import { describe, expect, it } from 'vitest';
import { BASE_DEPTH, BASE_SHIFT, ContactContext, baseAfter, resolveShot } from './shots';
import { v3 } from './vec3';

// Invariants of docs/specs/S001-court-positioning.md §8 that have no tagged test elsewhere.

const ctx = (o: Partial<ContactContext>): ContactContext => ({
  side: 1,
  family: 'high',
  power: 0.5,
  slice: false,
  deception: false,
  aim: { x: 0, y: 0 },
  contact: v3(0, 5.5, 2.6),
  body: { x: 0, y: 5.8 },
  airborne: false,
  serving: false,
  quality: 0.9,
  ...o,
});

describe('S001 court positioning', () => {
  it('S001-I4: readiness never changes the shot in the front zone or for non-Power families', () => {
    const front = { contact: v3(0, 1.2, 2.0), body: { x: 0, y: 1.6 } };
    expect(resolveShot(ctx({ family: 'power', power: 1, readiness: 0, ...front }))).toBe(
      resolveShot(ctx({ family: 'power', power: 1, readiness: 1, ...front })),
    );
    for (const family of ['high', 'flat'] as const) {
      expect(resolveShot(ctx({ family, readiness: 0 }))).toBe(resolveShot(ctx({ family, readiness: 1 })));
    }
  });

  it('S001-I7: the base follows your own shot, mirrored, shifted within a limit', () => {
    expect(baseAfter('clear', null, 1).y).toBe(BASE_DEPTH.clear);
    expect(baseAfter('net-shot', null, 1).y).toBeLessThan(baseAfter('smash', null, 1).y);
    expect(baseAfter('smash', null, 1).y).toBeLessThan(baseAfter('clear', null, 1).y);
    expect(baseAfter('clear', null, -1).y).toBe(-BASE_DEPTH.clear);
    expect(Math.abs(baseAfter('clear', { x: -9 }, 1).x)).toBe(BASE_SHIFT.max);
  });
});
