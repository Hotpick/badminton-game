import { describe, expect, it } from 'vitest';
import { emptyInput } from '../input/types';
import { SIM_DT } from './constants';
import { STAMINA, gradeSplit } from './player';
import { serviceBox } from './rules';
import { AI_LEVELS, AiPlayer, bestContact } from '../ai/aiPlayer';
import { solveAngleForSpeed, solveForApex } from './trajectory';
import { v3 } from './vec3';
import { AUTO_LUNGE, TELL, World } from './world';
import { BASE_DEPTH } from './shots';
import { newSwing } from './swing';

describe('world', () => {
  it('restores stamina partially once between points', () => {
    const w = new World({ stamina: true });
    const [p1, p2] = w.players;
    p1.fatigue = 0.8;
    p2.fatigue = 0.4;
    w.giveServe(-1);
    const tired = [0.8, 0.4].map((fatigue) => fatigue * STAMINA.fatigueRetainedBetweenPoints);
    expect(w.players.map((p) => p.fatigue)).toEqual(tired);
    for (let t = 0; t < 2; t += SIM_DT) w.step([null, null]);
    expect(w.players.map((p) => p.fatigue)).toEqual(tired);
  });

  it.each([1, -1] as const)('updates a queued side swing as the player moves (side %s)', (side) => {
    const w = new World();
    const p = w.playerOf(side);
    const inputs: Parameters<World['step']>[0] = [null, null];
    p.pos = { x: 0.08 * side, y: 3.2 * side };
    p.swing = { ...newSwing('flat'), swingAt: w.time + 0.1 };
    w.launch(v3(0, 2.5 * side, 1.4), v3(0, 8 * side, 0), side === 1 ? -1 : 1);
    w.step(inputs);
    expect(p.swing?.phase).toBe('charge');
    expect(p.swing?.forehand).toBe(false);

    p.pos.x = -0.08 * side;
    w.step(inputs);
    expect(p.swing?.forehand).toBe(true);
  });

  it.each([
    ['flat', 'drive', 1], ['flat', 'drive', -1],
    ['soft', 'block', 1], ['soft', 'block', -1],
  ] as const)('uses the actual side of a %s %s contact (side %s)', (family, shot, side) => {
    for (const [right, prepared, expected] of [[0.08, false, true], [-0.08, true, false], [0, false, false], [0, true, true]] as const) {
      const w = new World();
      const p = w.playerOf(side);
      p.pos = { x: 0, y: 3.2 * side };
      p.swing = { ...newSwing(family), phase: 'swing', forehand: prepared };
      w.launch(v3(right * side, 2.65 * side, 1.5), v3(0, 8 * side, 0), side === 1 ? -1 : 1);
      w.step([null, null]);
      const hit = w.drainEvents().find((e) => e.type === 'contact');
      expect(hit?.shot).toBe(shot);
      expect(p.swing?.forehand).toBe(expected);
    }
  });

  /** Кліар на гравця, що стоїть; відпуск «Високого» на `offset` с від найзручнішого моменту. */
  function releaseClear(offset: number) {
    const w = new World();
    w.players[0].pos = { x: 0.3, y: 5.6 };
    const from = v3(0, -4, 2.3);
    w.launch(from, solveForApex(from, { x: 0.1, y: 5.6 }, 7.5)!.vel, -1);
    const ideal = bestContact(w, w.players[0])!.t;
    let pressed = false;
    for (let t = 0; t < 4; t += SIM_DT) {
      const now = w.time + SIM_DT;
      const input = emptyInput();
      if (now >= ideal + offset - 0.2 && now < ideal + offset) {
        input.shot.high = true;
        if (!pressed) input.shotPressed = 'high';
        pressed = true;
      }
      w.step([input, null]);
      const c = w.drainEvents().find((e) => e.type === 'contact');
      if (c?.type === 'contact') return c;
    }
    return null;
  }

  it('grades timing from the release, both ways: a late or early swing is not Perfect', () => {
    expect(releaseClear(0)?.timing).toBe('perfect');
    // Пізній відпуск: волан ще в досяжності, але найзручніша точка вже пройдена.
    const late = releaseClear(0.12)!;
    expect(late.timing).toBe('late');
    expect(late.timingError!).toBeGreaterThan(0.1);
    // Ранній: волан влітає у вікно пізніше, але мах уже почався.
    const early = releaseClear(-0.12)!;
    expect(early.timing).toBe('early');
    expect(early.quality).toBeLessThan(releaseClear(0)!.quality);
  });

  /**
   * Смеш з тилу: «Сильний» затиснуто заздалегідь, відпуск у найзручніший момент (з обманом — на затримку раніше).
   * Стік до підказки — `shown`, після — `real`.
   */
  function smashWithTell(shown: number, real: number, deception = false) {
    const w = new World();
    w.players[0].pos = { x: 0.3, y: 4.6 };
    const from = v3(0, -4, 2.3);
    w.launch(from, solveForApex(from, { x: 0.3, y: 4.6 }, 6.5)!.vel, -1);
    const ideal = bestContact(w, w.players[0])!.t;
    const release = ideal - (deception ? 0.08 : 0);
    let pressed = false;
    let tellX: number | null = null;
    let tellAt = NaN;
    for (let t = 0; t < 4; t += SIM_DT) {
      const now = w.time + SIM_DT;
      const input = emptyInput();
      if (now >= ideal - 0.5 && now < release) {
        input.shot.power = true;
        if (!pressed) input.shotPressed = 'power';
        pressed = true;
      }
      input.deception = deception;
      // Стік і рухає гравця, тож приціл — лише в останні миті перед ударом.
      if (now >= ideal - TELL.lead - 0.05) input.move = { x: w.tell[0] ? real : shown, y: -0.3 };
      w.step([input, null]);
      if (tellX === null && w.tell[0]) ({ x: tellX, at: tellAt } = w.tell[0]);
      const events = w.drainEvents();
      const c = events.find((e) => e.type === 'contact');
      if (c?.type === 'contact') {
        const tellLead = w.time - tellAt;
        for (let k = 0; k < 240; k++) {
          w.step([emptyInput(), null]);
          const land = w.drainEvents().find((e) => e.type === 'land');
          if (land?.type === 'land') return { shot: c.shot, timing: c.timing, tellX, tellLead, land: land.pos };
        }
      }
    }
    return null;
  }

  /** Смеш з місця; `settled` — скільки гравець «устиг постояти» (примусово, ніби щойно прибіг). */
  function smashWhenSettled(settled: number | null, jump = false) {
    const w = new World({ stamina: true });
    const p = w.players[0];
    p.pos = { x: 0.3, y: 4.6 };
    const from = v3(0, -4, 2.3);
    w.launch(from, solveForApex(from, { x: 0.3, y: 4.6 }, 6.5)!.vel, -1);
    const ideal = bestContact(w, p)!.t;
    let pressed = false;
    let jumped = false;
    for (let t = 0; t < 4; t += SIM_DT) {
      const now = w.time + SIM_DT;
      const input = emptyInput();
      if (jump && !jumped && now >= ideal - 0.20) {
        input.explosivePressed = true;
        jumped = true;
      }
      if (now >= ideal - 0.5 && now < ideal) {
        input.shot.power = true;
        if (!pressed) input.shotPressed = 'power';
        pressed = true;
      }
      if (settled !== null) p.settled = settled;
      w.step([input, null]);
      const c = w.drainEvents().find((e) => e.type === 'contact');
      if (c?.type === 'contact') return { c, shotRecovery: p.shotRecovery, base: { ...p.base }, fatigue: p.fatigue };
    }
    return null;
  }

  it('charges the extra stamina cost only for a resolved jump smash', () => {
    const grounded = smashWhenSettled(null)!;
    expect(grounded.c.shot).toBe('smash');
    expect(grounded.fatigue).toBe(0);

    const jumpSmash = smashWhenSettled(null, true)!;
    expect(jumpSmash.c.shot).toBe('smash-jump');
    expect(jumpSmash.fatigue).toBeCloseTo(STAMINA.jumpCost + STAMINA.jumpSmashCost);

    const rushed = smashWhenSettled(0, true)!;
    expect(rushed.c.shot).toBe('clear-att');
    expect(rushed.fatigue).toBeCloseTo(STAMINA.jumpCost);
  });

  it('S001-I3, S001-I8: a player who just arrived loses the full smash; the contact sets the base', () => {
    const ready = smashWhenSettled(null)!;
    expect(ready.c.shot).toBe('smash');
    expect(ready.c.intended).toBe('smash');
    expect(ready.c.readiness).toBe(1);
    expect(ready.shotRecovery).toBeGreaterThan(0);
    // База після власного смешу — трохи вперед від центру.
    expect(ready.base.y).toBeCloseTo(BASE_DEPTH.smash, 5);
    const late = smashWhenSettled(0.12)!;
    expect(late.c.shot).toBe('smash-half');
    expect(late.c.intended).toBe('smash');
    const rushed = smashWhenSettled(0)!;
    expect(rushed.c.shot).toBe('clear-att');
    expect(rushed.c.intended).toBe('smash');
    expect(rushed.c.quality).toBeLessThan(ready.c.quality);
  });

  it('a smash shows its side before the hit, and keeps it unless deceived', () => {
    const honest = smashWithTell(1, -1)!;
    expect(honest.shot).toMatch(/^smash/);
    expect(honest.tellX!).toBeGreaterThan(1);
    expect(honest.tellLead).toBeGreaterThan(TELL.lead - 0.03);
    // Після підказки стік у інший бік уже нічого не змінює: волан летить туди, куди показав замах.
    expect(honest.land.x).toBeGreaterThan(1);
    // З обманом показ підробний: волан іде в інший бік.
    const fake = smashWithTell(1, -1, true)!;
    expect(fake.tellX!).toBeGreaterThan(1);
    expect(fake.land.x).toBeLessThan(-1);
  });

  it('a block held before the attack has a wider timing window', () => {
    /** Смеш у гравця; М'який затиснуто з `holdFrom` с до моменту відпуску, відпуск із похибкою `offset`. */
    const block = (offset: number, early: boolean, jumpSmash = false) => {
      const w = new World();
      w.players[0].pos = { x: 0.4, y: 3.4 };
      const from = jumpSmash ? v3(0, -4.5, 3.2) : v3(0, -3, 2.8);
      const start = w.time;
      let launched = false;
      let ideal = Infinity;
      let pressed = false;
      for (let t = 0; t < 3; t += SIM_DT) {
        const now = w.time + SIM_DT;
        if (!launched && now - start >= 0.3) {
          w.launch(from, solveAngleForSpeed(from, { x: 0.3, y: 3.8 }, jumpSmash ? 122 : 70)!.vel, -1);
          launched = true;
          ideal = bestContact(w, w.players[0])!.t;
        }
        const input = emptyInput();
        const holdFrom = early ? start : ideal - 0.25;
        if (now >= holdFrom && now < ideal + offset) {
          input.shot.soft = true;
          if (!pressed) input.shotPressed = 'soft';
          pressed = true;
        }
        w.step([input, null]);
        const c = w.drainEvents().find((e) => e.type === 'contact');
        if (c?.type === 'contact') return c;
      }
      return null;
    };
    expect(block(0, true)?.timing).toBe('perfect');
    expect(block(-0.05, false)?.timing).not.toBe('perfect');
    expect(block(-0.05, true)?.timing).toBe('perfect');
    expect(block(0, true, true)).toMatchObject({ shot: 'block', timing: 'perfect' });
  });

  it('a smash at a standing player flies through the body and lands in', () => {
    const w = new World();
    const me = w.players[0];
    me.pos = { x: 0, y: 3.6 };
    const from = v3(0, -4, 2.8);
    // Ціль — трохи за гравцем, щоб траєкторія пройшла крізь тулуб.
    const sol = solveAngleForSpeed(from, { x: 0, y: 4.6 }, 80)!;
    w.launch(from, sol.vel, -1);
    const events = [];
    for (let t = 0; t < 1.5; t += SIM_DT) {
      w.step([emptyInput(), null]);
      events.push(...w.drainEvents());
    }
    // Влучання в тіло не рахується: волан пролітає крізь гравця й падає в полі за ним.
    const land = events.find((e) => e.type === 'land');
    expect(land?.type === 'land' && land.in && land.pos.y > me.pos.y).toBe(true);
  });

  it('hit button lunges by itself for a low shuttle just out of standing reach', () => {
    for (const autoLunge of [true, false]) {
      const w = new World();
      const me = w.players[0];
      me.pos = { x: 0, y: 3.6 };
      // Дроп, що падає приблизно за 1.9 м перед гравцем: стоячи (1.35 м) не дістати.
      const from = v3(0, -3, 2.5);
      const sol = solveForApex(from, { x: 0, y: 1.6 }, 3.2)!;
      w.launch(from, sol.vel, -1);
      let pressed = false;
      let contact = false;
      for (let t = 0; t < 3 && !contact; t += SIM_DT) {
        const s = w.shuttle.pos;
        const press = !pressed && s.y > 0 && s.z < 0.9;
        if (press) pressed = true;
        const input = press ? { ...emptyInput(), shot: { ...emptyInput().shot, soft: true }, shotPressed: 'soft' as const } : emptyInput();
        if (!autoLunge && me.mode === 'lunge') me.mode = 'ground';
        w.step([input, null]);
        if (!autoLunge && me.mode === 'lunge') {
          me.mode = 'ground';
          me.vel = { x: 0, y: 0 };
        }
        contact = w.drainEvents().some((e) => e.type === 'contact' && e.side === 1);
      }
      expect(pressed).toBe(true);
      expect(contact).toBe(autoLunge);
    }
  });

  it.each([true, false])('charged hit button lunges early so the foot lands at contact (auto timing %s)', (autoTiming) => {
    const w = new World();
    w.assist[0].autoTiming = autoTiming;
    const me = w.players[0];
    me.pos = { x: 0, y: 3.6 };
    const from = v3(0, -3, 2.5);
    w.launch(from, solveForApex(from, { x: 0, y: 1.6 }, 3.2)!.vel, -1);
    let held = false;
    let lungeAt = -1;
    let contactAt = -1;
    for (let t = 0; t < 3 && contactAt < 0; t += SIM_DT) {
      const s = w.shuttle.pos;
      const press = !held && s.y > 0;
      if (press) held = true;
      // Без асиста відпускаємо з запасом після старту випаду — гравець сам «ловить» момент.
      const hold = held && (lungeAt < 0 || w.time < lungeAt + (autoTiming ? 0 : 0.12));
      const input = { ...emptyInput(), shot: { ...emptyInput().shot, soft: hold }, shotPressed: press ? ('soft' as const) : null };
      w.step([input, null]);
      if (lungeAt < 0 && me.mode === 'lunge') lungeAt = w.time;
      if (w.drainEvents().some((e) => e.type === 'contact' && e.side === 1)) contactAt = w.time;
    }
    expect(lungeAt).toBeGreaterThan(0);
    expect(contactAt).toBeGreaterThan(0);
    // Опора стопи у випаді — ~0.25 с; контакт не раніше за неї і не набагато пізніше.
    expect(contactAt - lungeAt).toBeGreaterThanOrEqual(AUTO_LUNGE.plant - 1e-9);
    expect(contactAt - lungeAt).toBeLessThanOrEqual(AUTO_LUNGE.lead + 0.05);
  });

  it('jump button never lunges, even when moving forward', () => {
    const w = new World();
    const me = w.players[0];
    me.pos = { x: 0, y: 3.6 };
    w.step([{ ...emptyInput(), move: { x: 0, y: -1 }, explosive: true, explosivePressed: true }, null]);
    expect(me.mode).toBe('jump');
  });

  it('freezes a player in the service court before the serve', () => {
    const w = new World();
    w.confine[0] = serviceBox(1, true);
    w.players[0].pos = { x: 1, y: 3 };
    for (let t = 0; t < 2; t += SIM_DT) w.step([{ ...emptyInput(), move: { x: -1, y: -1 }, explosive: true, explosivePressed: true }, null]);
    expect(w.players[0].pos).toEqual({ x: 1, y: 3 });
    expect(w.players[0].z).toBe(0);
  });

  it('never lets a frozen player stand on a line', () => {
    const w = new World();
    w.confine[0] = serviceBox(1, true);
    w.players[0].pos = { x: 0.05, y: 2.0 };
    w.step([emptyInput(), null]);
    expect(w.players[0].pos.x).toBeGreaterThanOrEqual(0.3);
    expect(w.players[0].pos.y).toBeGreaterThan(2.2);
  });

  it('auto split-step lands around the opponent hit', () => {
    let total = 0;
    let goodTotal = 0;
    for (const seed of [0.1, 0.2, 0.3, 0.5, 0.7, 0.9]) {
      const w = new World();
      w.rand = () => 0.5;
      const bot = new AiPlayer(w, -1, AI_LEVELS.hard, () => seed);
      // P1 — AI без власного split-step: його робить асист World, який і перевіряємо.
      const p1 = new AiPlayer(w, 1, { ...AI_LEVELS.hard, splitChance: 0 }, () => seed);
      w.assist[0].autoSplit = true;
      w.players[0].pos = { x: 0.45, y: 2.6 };
      w.giveServe(1);
      const hits: number[] = [];
      const lands: number[] = [];
      let wasSplit = false;
      for (let t = 0; t < 30; t += SIM_DT) {
        w.step([p1.poll(), bot.poll()]);
        const isSplit = w.players[0].mode === 'split';
        if (wasSplit && !isSplit) lands.push(w.time);
        wasSplit = isSplit;
        for (const e of w.drainEvents()) if (e.type === 'contact' && e.side === -1) hits.push(w.time);
        if (w.shuttle.phase === 'landed') break;
      }
      expect(hits.length).toBeGreaterThan(0);
      const grades = hits.map((h) => gradeSplit(lands.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a), -99), h));
      goodTotal += grades.filter((g) => g === 'perfect' || g === 'good').length;
      total += hits.length;
    }
    // Щонайменше 75% split-step приземлюються в межах «Good» (±160 мс) від удару суперника.
    expect(goodTotal).toBeGreaterThanOrEqual(Math.ceil(total * 0.75));
  });
});
