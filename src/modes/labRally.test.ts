import { describe, expect, it } from 'vitest';
import { PLAYER } from '../sim/player';
import { SHOT_PRESETS } from '../sim/shotPresets';
import { SWING } from '../sim/swing';
import { LAB_SPECS, type LabHand, buildLabRally, labHandFor } from './labRally';
import { ARM_AND_RACKET, shoulderToContact } from './labPlayback';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

describe.each(SHOT_PRESETS.map((p) => [p.id, p] as const))('lab rally: %s', (_, preset) => {
  it.each(SEEDS)('seed %i: player arrives, swings into the contact frame and recovers', (seed) => {
    const picked: LabHand = (['auto', 'fh', 'rth', 'bh'] as const)[seed % 4];
    const r = buildLabRally({ seed, preset, hand: picked, contact: null, target: null, scenario: 'shot' });
    const hand = labHandFor({ preset, hand: picked });
    const spec = LAB_SPECS[preset.id];
    const at = r.frames[r.contactStep];
    const where = `${preset.id} seed ${seed}`;

    // Волан у кадрі контакту — рівно в точці удару; гравець її дістає і стоїть як слід.
    expect(at.shuttle, where).toEqual(r.contact);
    expect(r.inReach, where).toBe(true);
    expect(r.positionError, where).toBeLessThan(0.2);
    // Модель гравця не розтягує руку понад плече + руку + ракетку.
    expect(shoulderToContact(r), where).toBeLessThanOrEqual(ARM_AND_RACKET + 0.02);

    // Справжній замах: у кадрі контакту — фаза swing, у вікні контакту.
    const sw = at.p1.swing!;
    expect(sw.phase, where).toBe('swing');
    expect(sw.contacted, where).toBe(true);
    expect(sw.t, where).toBeGreaterThanOrEqual(SWING.windowStart);
    expect(sw.t, where).toBeLessThanOrEqual(SWING.windowEnd);
    if (!preset.id.startsWith('serve')) expect(sw.forehand, where).toBe(hand === 'auto' ? r.forehand : hand === 'fh');

    // Рух у межах сима: на землі не швидше за найшвидший напрям; останній крок — за ударом.
    const top = Math.max(PLAYER.speedForward, PLAYER.speedSide, PLAYER.speedBack) + 1e-6;
    for (const f of r.frames) if (f.p1.mode === 'ground') expect(Math.hypot(f.p1.vel.x, f.p1.vel.y), where).toBeLessThanOrEqual(top);
    if (preset.id === 'smash-jump') expect(at.p1.mode, where).toBe('jump');
    if (spec.final === 'lunge') expect(at.p1.mode, where).toBe('lunge');
    // Бекхенд із задньої лінії — справжній, спиною до сітки; крос і по лінії — у свій бік.
    if (spec.hand === 'bh') expect(r.trueBackhand, where).toBe(true);
    if (spec.dir) expect(Math.sign(r.target.x), where).toBe(Math.sign(r.contact.x) * (spec.dir === 'cross' ? -1 : 1));

    // Після удару — назад до бази (подача — стоїть на місці).
    const end = r.frames[r.frames.length - 1].p1;
    if (!preset.id.startsWith('serve')) expect(Math.hypot(end.pos.x, end.pos.y - PLAYER.baseDepth), where).toBeLessThan(0.5);

    // Детермінований: той самий seed — той самий розіграш.
    const again = buildLabRally({ seed, preset, hand: picked, contact: null, target: null, scenario: 'shot' });
    expect(again.contact, where).toEqual(r.contact);
    expect(again.frames.length, where).toBe(r.frames.length);
  });
});

it('backhand rear corner: back to the net is planned for deep overhead backhands', () => {
  const preset = SHOT_PRESETS.find((p) => p.id === 'clear-def')!;
  for (const seed of SEEDS) {
    const r = buildLabRally({ seed, preset, hand: 'bh', contact: null, target: null, scenario: 'shot' });
    expect(r.trueBackhand, `seed ${seed}`).toBe(Math.abs(r.contact.y) >= 4.5);
    // Справжній бекхенд — у лівому куті, і гравець ще відходить до волана від сітки.
    if (r.trueBackhand) {
      expect(r.contact.x, `seed ${seed}`).toBeLessThan(0);
      expect(r.frames[r.contactStep].p1.vel.y, `seed ${seed}`).toBeGreaterThan(0.5);
    }
    const rth = buildLabRally({ seed, preset, hand: 'rth', contact: null, target: null, scenario: 'shot' });
    expect(rth.trueBackhand).toBe(false);
  }
});

it('fixed contact point and target are respected', () => {
  const preset = SHOT_PRESETS.find((p) => p.id === 'drive')!;
  const r = buildLabRally({ seed: 9, preset, hand: 'fh', contact: { x: -1.2, y: 3.4 }, target: { x: 1.5, y: -4.5 }, scenario: 'shot' });
  expect(Math.hypot(r.contact.x + 1.2, r.contact.y - 3.4)).toBeLessThan(0.12);
  expect(r.target).toEqual({ x: 1.5, y: -4.5 });
});

it('body scenario: AI either returns or takes it on the body, never both', () => {
  const preset = SHOT_PRESETS.find((p) => p.id === 'smash')!;
  const verdicts = new Set<string>();
  for (let seed = 1; seed <= 10; seed++) {
    const r = buildLabRally({ seed, preset, hand: 'auto', contact: null, target: null, scenario: 'body' });
    expect(r.bodyVerdict, `seed ${seed}`).not.toBe('body-then-contact');
    verdicts.add(r.bodyVerdict ?? 'none');
  }
  expect(verdicts.has('returned')).toBe(true);
}, 30000);
