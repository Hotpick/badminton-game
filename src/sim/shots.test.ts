import { describe, expect, it } from 'vitest';
import { PlayerInput, ShotFamily, emptyInput } from '../input/types';
import { COURT, SIM_DT, inSinglesCourt } from './constants';
import { BASE_DEPTH, BASE_SHIFT, ContactContext, DEFENCE, READINESS, ShotType, baseAfter, NET_LADDER, lowTag, contactQuality, counterTilt, gradeTiming, incomingPressure, lateTag, planShot, pressureFactor, resolveShot, shotCaption, solvePlan } from './shots';
import { SHOT_PRESETS } from './shotPresets';
import { predictFlight, solveShot } from './trajectory';
import { ContactEvent, LandEvent, World } from './world';
import { v3 } from './vec3';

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

describe('shot resolver', () => {
  const cases: [string, Partial<ContactContext>, ShotType][] = [
    ['high overhead rear → clear', { family: 'high' }, 'clear'],
    ['flat overhead → attacking clear', { family: 'flat' }, 'clear-att'],
    ['soft overhead → drop', { family: 'soft', power: 0.2 }, 'drop'],
    ['soft overhead strong → fast drop', { family: 'soft', power: 0.8 }, 'drop-fast'],
    ['soft overhead + slice aimed cross → slice drop', { family: 'soft', slice: true, contact: v3(2, 5.5, 2.6), aim: { x: -1, y: 0 } }, 'slice-drop'],
    ['soft overhead + slice straight → reverse slice', { family: 'soft', slice: true, contact: v3(2, 5.5, 2.6), aim: { x: 1, y: 0 } }, 'reverse-slice'],
    ['power overhead full → smash', { family: 'power', power: 1 }, 'smash'],
    ['power overhead medium → half smash', { family: 'power', power: 0.4 }, 'smash-half'],
    ['power overhead tap → stick smash', { family: 'power', power: 0.1 }, 'smash-stick'],
    ['power overhead airborne → jump smash', { family: 'power', airborne: true, contact: v3(0, 5, 3.0) }, 'smash-jump'],
    ['power at net above tape → net kill', { family: 'power', contact: v3(0, 1.0, 1.9) }, 'net-kill'],
    ['power mid height midcourt → drive', { family: 'power', contact: v3(1, 3.5, 1.3) }, 'drive'],
    ['flat mid height midcourt → drive', { family: 'flat', contact: v3(1, 3.5, 1.3) }, 'drive'],
    ['flat at net → push', { family: 'flat', contact: v3(0, 1.5, 1.2) }, 'push'],
    ['high low at net → lift', { family: 'high', contact: v3(0, 1.0, 0.4) }, 'lift'],
    ['power low → attacking lift', { family: 'power', contact: v3(0, 3, 0.5) }, 'lift-att'],
    ['soft low at net → net shot', { family: 'soft', contact: v3(1, 0.8, 0.8), aim: { x: 1, y: 0 } }, 'net-shot'],
    ['soft at net aimed across → cross net', { family: 'soft', contact: v3(1.5, 0.8, 0.8), aim: { x: -1, y: 0 } }, 'cross-net'],
    ['soft midcourt → block', { family: 'soft', contact: v3(1, 3.5, 1.0) }, 'block'],
    ['serving soft → short serve', { family: 'soft', serving: true, contact: v3(0.2, 2.5, 1.0) }, 'serve-short'],
    ['serving high → high serve', { family: 'high', serving: true, contact: v3(0.2, 2.5, 1.0) }, 'serve-high'],
    ['serving power → flick serve', { family: 'power', serving: true, contact: v3(0.2, 2.5, 1.0) }, 'serve-flick'],
    ['serving flat → drive serve', { family: 'flat', serving: true, contact: v3(0.2, 2.5, 1.0) }, 'serve-drive'],
    ['awful contact → frame', { quality: 0.2 }, 'frame'],
  ];
  for (const [name, o, want] of cases) it(name, () => expect(resolveShot(ctx(o))).toBe(want));
});

describe('shot planning', () => {
  it.each([1, -1] as const)('a charged jump smash crosses the defence sooner and lower (side %s)', (side) => {
    const compare = (type: 'smash' | 'smash-jump', z: number) => {
      const contact = v3(0, 4.5 * side, z);
      const c = ctx({ side, contact, airborne: type === 'smash-jump', family: 'power', power: 1, quality: 0.9 });
      const plan = planShot(type, c, () => 0.25); // zero Gaussian scatter
      const solution = solvePlan(plan, contact, side);
      const flight = predictFlight(contact, solution.vel);
      expect(flight.hitNet).toBe(false);
      expect(inSinglesCourt(flight.landing!.x, flight.landing!.y)).toBe(true);
      const index = flight.samples.findIndex((sample) => sample.y * side <= -3);
      expect(index).toBeGreaterThan(0);
      return { speed: solution.speed, angle: solution.elevationRad, time: index * SIM_DT, height: flight.samples[index].z };
    };

    const ground = compare('smash', 2.65);
    const jump = compare('smash-jump', 3.05);
    expect(jump.speed).toBeGreaterThan(ground.speed * 1.25);
    expect(jump.time).toBeLessThan(ground.time - 0.03);
    expect(jump.height).toBeLessThan(ground.height - 0.15);
    expect(jump.angle).toBeLessThan(ground.angle);
  });

  const fixed = () => 0.5; // gauss(0.5, 0.5) ≈ 0 — без розкиду
  it('P1 aim left / right / deep / short', () => {
    const left = planShot('clear', ctx({ aim: { x: -1, y: 0 }, quality: 1 }), fixed);
    const right = planShot('clear', ctx({ aim: { x: 1, y: 0 }, quality: 1 }), fixed);
    expect(left.target.x).toBeLessThan(-1.5);
    expect(right.target.x).toBeGreaterThan(1.5);
    const deep = planShot('drop', ctx({ family: 'soft', aim: { x: 0, y: -1 } }), fixed);
    const short = planShot('drop', ctx({ family: 'soft', aim: { x: 0, y: 1 } }), fixed);
    expect(deep.target.y).toBeLessThan(short.target.y); // на половині P2 (y < 0) — глибше = менше y
    expect(deep.target.y).toBeLessThan(0);
  });

  it('P2 hits towards P1 (positive y), deeper = down the screen', () => {
    const c = ctx({ side: -1, contact: v3(0, -5.5, 2.6), body: { x: 0, y: -5.8 }, aim: { x: 0, y: 1 } });
    const p = planShot('clear', c, fixed);
    expect(p.target.y).toBeGreaterThan(5.5);
  });

  it('perfect quality lands close to the aim; poor quality scatters', () => {
    let spreadGood = 0;
    let spreadBad = 0;
    for (let i = 0; i < 200; i++) {
      const g = planShot('drive', ctx({ quality: 1, contact: v3(1, 3.5, 1.3) }));
      const b = planShot('drive', ctx({ quality: 0.4, contact: v3(1, 3.5, 1.3) }));
      spreadGood += Math.hypot(g.target.x - g.aimTarget.x, g.target.y - g.aimTarget.y);
      spreadBad += Math.hypot(b.target.x - b.aimTarget.x, b.target.y - b.aimTarget.y);
    }
    expect(spreadBad).toBeGreaterThan(spreadGood * 3);
  });

  it('timing grades and quality composition', () => {
    expect(gradeTiming(0.01).grade).toBe('perfect');
    expect(gradeTiming(-0.06).grade).toBe('good');
    expect(gradeTiming(-0.12).grade).toBe('early');
    expect(gradeTiming(0.12).grade).toBe('late');
    expect(contactQuality(1, 0, 1)).toBe(1);
    expect(contactQuality(0.65, 0.5, 0.3)).toBeLessThan(0.45);
  });

  it('a fast incoming shuttle pressures the return; a block absorbs it best', () => {
    expect(incomingPressure(6.4)).toBe(0); // кліар
    expect(incomingPressure(13.5)).toBe(1); // повний смеш
    const p = incomingPressure(13);
    expect(pressureFactor(p, 'soft')).toBeGreaterThan(pressureFactor(p, 'flat'));
    expect(pressureFactor(p, 'flat')).toBeGreaterThan(pressureFactor(p, 'high'));
    expect(pressureFactor(p, 'high')).toBeGreaterThan(pressureFactor(p, 'power'));
    expect(pressureFactor(1, 'power')).toBeCloseTo(0.6);
    expect(pressureFactor(0, 'power')).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Інтеграція: робот подає, бот-гравець біжить на позицію і б'є (з асистом таймінгу).
// ---------------------------------------------------------------------------------------------

function feed(world: World, shotId: string, target: { x: number; y: number }) {
  const p = SHOT_PRESETS.find((s) => s.id === shotId)!;
  const from = v3(0, -p.fromDepth, p.contactZ);
  const sol = solveShot(from, target, p.solve)!;
  world.launch(from, sol.vel, -1);
  return predictFlight(from, sol.vel).samples;
}

/** Біжить до точки траєкторії на бажаній висоті, тисне кнопку й відпускає одразу (асист чекає). */
function botRally(world: World, path: { x: number; y: number; z: number }[], family: ShotFamily, wantZ: number, extra: Partial<PlayerInput> = {}) {
  const me = world.players[0];
  world.assist[0].autoTiming = true;
  const spot = path.filter((s) => s.y > 0.4).reduce((a, b) => (Math.abs(b.z - wantZ) < Math.abs(a.z - wantZ) ? b : a));
  // Стати трохи позаду й лівіше точки контакту (ракетка праворуч).
  const stand = { x: spot.x - 0.35, y: spot.y + 0.35 };
  const events: (ContactEvent | LandEvent)[] = [];
  let pressed = false;
  for (let t = 0; t < 8; t += SIM_DT) {
    const dx = stand.x - me.pos.x;
    const dy = stand.y - me.pos.y;
    const d = Math.hypot(dx, dy);
    const input: PlayerInput = { ...emptyInput(), ...extra, move: d > 0.08 ? { x: dx / d, y: dy / d } : { x: 0, y: 0 } };
    if (!pressed && d < 0.3 && world.shuttle.phase === 'flight') {
      input.shotPressed = family;
      input.shot = { ...input.shot, [family]: true };
      pressed = true;
    }
    world.step([input, null]);
    for (const e of world.drainEvents()) if (e.type === 'contact' || e.type === 'land') events.push(e);
    if (events.some((e) => e.type === 'land')) break;
  }
  return { contact: events.find((e): e is ContactEvent => e.type === 'contact'), land: events.find((e): e is LandEvent => e.type === 'land') };
}

describe('world rally (bot with timing assist)', () => {
  const det = () => 0.5;

  it('returns a clear with a clear', () => {
    const w = new World();
    w.rand = det;
    const path = feed(w, 'clear-def', { x: 0.8, y: 5.8 });
    const r = botRally(w, path, 'high', 2.5);
    expect(r.contact?.shot).toBe('clear');
    expect(r.contact!.quality).toBeGreaterThan(0.7);
    expect(r.land?.in).toBe(true);
    expect(r.land!.pos.y).toBeLessThan(-4.5);
  });

  it('smashes a high lift', () => {
    const w = new World();
    w.rand = det;
    w.players[0].pos = { x: 0, y: 3.5 };
    const path = feed(w, 'lift', { x: -0.8, y: 5.2 });
    const r = botRally(w, path, 'power', 2.6);
    expect(r.contact?.shot).toMatch(/smash/);
    expect(r.contact!.speed * 3.6).toBeGreaterThan(200);
    expect(r.land?.in).toBe(true);
  });

  it('plays a net shot from a drop', () => {
    const w = new World();
    w.rand = det;
    const path = feed(w, 'drop-slow', { x: 0.5, y: 1.0 });
    const r = botRally(w, path, 'soft', 0.9);
    expect(r.contact?.shot).toMatch(/net/);
    expect(r.land?.in).toBe(true);
    expect(r.land!.pos.y).toBeGreaterThan(-1.5);
  });

  it('whiffs when the swing is released far too early (no assist)', () => {
    const w = new World();
    feed(w, 'clear-def', { x: 0, y: 5.8 });
    const me = w.players[0];
    me.pos = { x: 0, y: 5.8 };
    const events = [];
    // Натиснув і одразу відпустив на самому початку польоту.
    w.step([{ ...emptyInput(), shotPressed: 'high' }, null]);
    for (let t = 0; t < 3.5; t += SIM_DT) {
      w.step([emptyInput(), null]);
      events.push(...w.drainEvents());
    }
    expect(events.some((e) => e.type === 'whiff')).toBe(true);
    expect(events.some((e) => e.type === 'contact')).toBe(false);
  });
});

describe('serve', () => {
  it('short serve lands just past the short service line', () => {
    const w = new World();
    w.rand = () => 0.5;
    w.players[0].pos = { x: 0.4, y: 2.6 };
    w.giveServe(1);
    w.step([{ ...emptyInput(), shotPressed: 'soft', shot: { high: false, soft: true, power: false, flat: false }, move: { x: -0.2, y: 0 } }, null]);
    const events = [];
    for (let t = 0; t < 3; t += SIM_DT) {
      w.step([emptyInput(), null]);
      events.push(...w.drainEvents());
    }
    const c = events.find((e): e is ContactEvent => e.type === 'contact');
    const l = events.find((e): e is LandEvent => e.type === 'land');
    expect(c?.shot).toBe('serve-short');
    expect(l?.in).toBe(true);
    expect(-l!.pos.y).toBeGreaterThan(COURT.shortServiceLine);
    expect(-l!.pos.y).toBeLessThan(COURT.shortServiceLine + 1);
    expect(inSinglesCourt(l!.pos.x, l!.pos.y)).toBe(true);
  });
});

describe('low and short trajectories', () => {
  it('finds the low branch for a powerful cross-court net shot', () => {
    const from = v3(0.6, 0.9, 0.9);
    const target = { x: -1.792, y: -0.94 };
    const plan = { type: 'cross-net' as const, target, aimTarget: target, by: { kind: 'netClearance' as const, m: 0.05 } };
    const shot = solvePlan(plan, from, 1);
    const flight = predictFlight(from, shot.vel, false);
    expect(flight.hitNet).toBe(false);
    expect(Math.abs(flight.netClearance! - 0.05)).toBeLessThan(0.012);
    expect(shot.error).toBeLessThan(0.005);
  });

  it('reduces speed when a fixed-speed stick smash would miss an in-bounds target and go out', () => {
    const from = v3(0.6, 4.5, 2.7);
    const target = { x: -2.24, y: -2.996 };
    const plan = { type: 'smash-stick' as const, target, aimTarget: target, by: { kind: 'speed' as const, mps: 64 } };
    const shot = solvePlan(plan, from, 1);
    const flight = predictFlight(from, shot.vel, false);
    expect(shot.speed).toBeLessThan(64);
    expect(shot.elevationRad).toBeLessThan(0);
    expect(shot.error).toBeLessThan(0.01);
    expect(flight.hitNet).toBe(false);
    expect(inSinglesCourt(flight.landing!.x, flight.landing!.y)).toBe(true);
  });
});

describe('smash defence: every reply has its price', () => {
  const fixed = () => 0.5;
  // Смеш прийшов низько, гравець у середині корту.
  const low = { contact: v3(0.3, 3.4, 0.5), body: { x: 0, y: 3.4 } };

  it('flat under pressure is a counter-drive from any height below the head', () => {
    expect(resolveShot(ctx({ ...low, family: 'flat' }))).toBe('lift-att');
    expect(resolveShot(ctx({ ...low, family: 'flat', pressure: 1 }))).toBe('drive');
  });

  it('a counter-drive absorbs the pressure only when Perfect', () => {
    expect(pressureFactor(1, 'flat', 'perfect')).toBeCloseTo(pressureFactor(1, 'soft', 'perfect'), 1);
    expect(pressureFactor(1, 'flat', 'good')).toBeLessThan(pressureFactor(1, 'high', 'good'));
    // Без тиску й без таймінгу — як раніше.
    expect(pressureFactor(0.2, 'flat', 'good')).toBe(pressureFactor(0.2, 'flat'));
  });

  it('a mistimed counter-drive flies long when early and low when late', () => {
    expect(counterTilt(-0.06, 'good')).toBeGreaterThan(0);
    expect(counterTilt(0.06, 'good')).toBeLessThan(0);
    expect(counterTilt(0.01, 'perfect')).toBe(0);
    expect(Math.abs(counterTilt(-1, 'early'))).toBeCloseTo((DEFENCE.counterTiltMax * Math.PI) / 180);
  });

  it('a lift under pressure lands shorter, the worse the contact', () => {
    const calm = planShot('lift', ctx({ ...low, quality: 0.6 }), fixed);
    const pressed = planShot('lift', ctx({ ...low, quality: 0.6, pressure: 1 }), fixed);
    expect(Math.abs(pressed.aimTarget.y)).toBeLessThan(Math.abs(calm.aimTarget.y) - 1);
  });

  it('a loose block floats over the net; a clean one stays tight', () => {
    const clearance = (q: number) => {
      const by = planShot('block', ctx({ ...low, quality: q, pressure: 1 }), () => 0).by;
      return by.kind === 'netClearance' ? by.m : NaN;
    };
    expect(clearance(0.4)).toBeGreaterThan(clearance(0.9) + 0.3);
  });

  it('a smash from a poor contact aims closer to the net', () => {
    const rear = { contact: v3(0, 5.6, 2.6), body: { x: 0, y: 5.8 }, family: 'power' as const, power: 1 };
    const good = planShot('smash', ctx({ ...rear, quality: 1 }), fixed);
    const poor = planShot('smash', ctx({ ...rear, quality: 0.4 }), fixed);
    expect(Math.abs(poor.aimTarget.y)).toBeLessThan(Math.abs(good.aimTarget.y) - 0.5);
  });
});

describe('readiness (docs/specs/S001-court-positioning.md §3.2)', () => {
  const power = (readiness: number, o: Partial<ContactContext> = {}) => resolveShot(ctx({ family: 'power', power: 1, readiness, ...o }));

  it('a ready player smashes; a late one gets a half smash at most; a rushed one only an attacking clear', () => {
    expect(power(1)).toBe('smash');
    expect(power(0.6)).toBe('smash-half');
    expect(power(0.2)).toBe('clear-att');
  });

  it('a jump smash needs full readiness', () => {
    expect(power(1, { airborne: true })).toBe('smash-jump');
    expect(power(0.6, { airborne: true })).toBe('smash-half');
  });

  it('a stick smash stays a stick smash when late', () => {
    expect(power(0.6, { power: 0.1 })).toBe('smash-stick');
  });

  it('readiness does not change front-court or non-power shots', () => {
    expect(resolveShot(ctx({ family: 'power', readiness: 0, contact: v3(0, 1.2, 2.0), body: { x: 0, y: 1.6 } }))).toBe('net-kill');
    expect(resolveShot(ctx({ family: 'high', readiness: 0 }))).toBe('clear');
  });

  it('a rushed clear lands shorter', () => {
    const fixed = () => 0.5;
    const ready = planShot('clear', ctx({ readiness: 1 }), fixed);
    const rushed = planShot('clear', ctx({ readiness: 0.2 }), fixed);
    expect(Math.abs(ready.aimTarget.y) - Math.abs(rushed.aimTarget.y)).toBeCloseTo(READINESS.clearShort, 5);
  });

  it('the caption names the spoiled shot', () => {
    expect(shotCaption('smash-half', 'smash')).toBe('Smash → Half smash');
    expect(shotCaption('clear')).toBe('Clear');
    expect(lateTag(1)).toBe('');
    expect(lateTag(0.5)).not.toBe('');
  });
});

describe('base after your own shot (docs/specs/S001-court-positioning.md §3.4)', () => {
  it('depth follows the shot: deep after a clear, forward after a net shot, between after a smash', () => {
    expect(baseAfter('clear', null, 1).y).toBe(BASE_DEPTH.clear);
    expect(baseAfter('net-shot', null, 1).y).toBeLessThan(baseAfter('smash', null, 1).y);
    expect(baseAfter('smash', null, 1).y).toBeLessThan(baseAfter('clear', null, 1).y);
    expect(baseAfter('clear', null, -1).y).toBe(-BASE_DEPTH.clear);
  });

  it('shifts towards where the shuttle went, within a limit', () => {
    expect(baseAfter('clear', { x: 2 }, 1).x).toBeCloseTo(0.5, 5);
    expect(baseAfter('clear', { x: -9 }, 1).x).toBe(-BASE_SHIFT.max);
  });
});

describe('attacking lift from the net (docs/specs/S001-court-positioning.md §3.5)', () => {
  const front = { family: 'flat' as const, body: { x: 0, y: 1.6 } };
  it('S001-I11: Flat below 1.2 m in the front zone is an attacking lift; from tape height it stays a push', () => {
    expect(resolveShot(ctx({ ...front, contact: v3(0, 1.0, 1.0) }))).toBe('lift-att');
    expect(resolveShot(ctx({ ...front, contact: v3(0, 1.0, 0.5) }))).toBe('lift-att');
    expect(resolveShot(ctx({ ...front, contact: v3(0, 1.0, 1.4) }))).toBe('push');
  });

  it('S001-I11: a rushed attacking lift scatters more', () => {
    const spread = (readiness: number) => {
      let sum = 0;
      for (let i = 0; i < 400; i++) {
        const plan = planShot('lift-att', ctx({ ...front, contact: v3(0, 1.0, 0.8), quality: 0.9, readiness }), seededRand(i + 1));
        sum += Math.hypot(plan.target.x - plan.aimTarget.x, plan.target.y - plan.aimTarget.y);
      }
      return sum / 400;
    };
    expect(spread(0.2)).toBeGreaterThan(spread(1) + 0.4);
  });
});

describe('net height ladder (docs/specs/S001-court-positioning.md §3.7)', () => {
  const soft = { family: 'soft' as const, body: { x: 0, y: 1.5 }, quality: 0.9 };
  /** Середні висота над сіткою, глибина й чи вийшло. */
  const flight = (z: number) => {
    let over = 0, depth = 0;
    for (let i = 0; i < 40; i++) {
      const c = ctx({ ...soft, contact: v3(0, 0.9, z) });
      const s = solvePlan(planShot('net-shot', c, seededRand(i + 1)), c.contact, 1);
      const f = predictFlight(c.contact, s.vel, true);
      expect(f.hitNet).toBe(false);
      const k = f.samples.findIndex((p) => p.y < 0);
      over += f.samples[k].z;
      depth += -(f.landing?.y ?? 0);
    }
    return { over: over / 40, depth: depth / 40 };
  };

  it('S001-I16: the lower under the tape, the higher a net shot crosses and the farther it lands', () => {
    const hi = flight(1.3), mid = flight(0.9), low = flight(0.5);
    expect(mid.over).toBeGreaterThan(hi.over + 0.1);
    expect(low.over).toBeGreaterThan(mid.over + 0.15);
    expect(low.depth).toBeGreaterThan(hi.depth + 0.3);
  });

  it('S001-I16: from just under the tape a net shot does not float, and its caption says so only when low', () => {
    const plan = (z: number) => planShot('net-shot', ctx({ ...soft, contact: v3(0, 0.9, z) }), seededRand(5));
    expect(plan(1.4)).toEqual(plan(1.33));
    expect(lowTag('net-shot', v3(0, 0.9, 1.3))).toBe('');
    expect(lowTag('net-shot', v3(0, 0.9, 0.5))).not.toBe('');
    expect(lowTag('lift', v3(0, 0.9, 0.5))).toBe('');
  });

  it('S001-I17: Soft in the front zone below the lift-only height is a lift', () => {
    expect(resolveShot(ctx({ ...soft, contact: v3(0, 0.9, NET_LADDER.liftOnlyBelow - 0.05) }))).toBe('lift');
    expect(resolveShot(ctx({ ...soft, contact: v3(0, 0.9, NET_LADDER.liftOnlyBelow + 0.1) }))).toBe('net-shot');
  });
});

function seededRand(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
