import { PlayerInput, emptyInput } from '../input/types';
import { SIM_DT, inSinglesCourt } from './constants';
import { Assist, PlayerState, Side, createPlayer, inReach, stepPlayer } from './player';
import {
  ContactContext,
  ShotPlan,
  ShotType,
  TimingGrade,
  contactQuality,
  gradeTiming,
  planShot,
  positionError,
  resolveShot,
  solvePlan,
  strokeFor,
} from './shots';
import { ShuttleState, createShuttle, launchShuttle, stepShuttle } from './shuttle';
import { stepSwing } from './swing';
import { predictFlight } from './trajectory';
import { Vec3, clone } from './vec3';

/**
 * Ядро розіграшу: два гравці, волан, замахи й контакти. Режими (тренування, матч) керують ним ззовні
 * і читають події. Правила (подача, рахунок) — етап 4.
 */

export interface ContactEvent {
  type: 'contact';
  side: Side;
  shot: ShotType;
  plan: ShotPlan;
  quality: number;
  timing: TimingGrade | 'none';
  timingError: number | null;
  positionError: number;
  balance: number;
  power: number;
  speed: number;
  contact: Vec3;
  /** Куди волан реально впаде (прогноз одразу після удару). */
  predictedLanding: Vec3 | null;
}

export interface LandEvent {
  type: 'land';
  pos: Vec3;
  hitNet: boolean;
  lastHitter: Side | null;
  /** Влучив у корт суперника того, хто бив. */
  in: boolean;
}

export type WorldEvent = ContactEvent | LandEvent | { type: 'whiff'; side: Side } | { type: 'swing'; side: Side };

export interface PlayerAssist extends Assist {
  /** Відпуск кнопки раніше за ідеальний момент — замах сам чекає на волан. */
  autoTiming: boolean;
}

export class World {
  readonly players: [PlayerState, PlayerState] = [createPlayer(1), createPlayer(-1)];
  readonly shuttle: ShuttleState = createShuttle();
  readonly assist: [PlayerAssist, PlayerAssist] = [
    { autoReturn: false, autoTiming: false },
    { autoReturn: false, autoTiming: false },
  ];
  lastHitter: Side | null = null;
  /** Хто подає (гравець тримає волан у руці) — null, якщо волан у грі. */
  server: Side | null = null;
  time = 0;
  events: WorldEvent[] = [];
  rand: () => number = Math.random;

  /** Ідеальний момент контакту для поточного замаху кожного гравця (абсолютний час). */
  private idealTime: [number | null, number | null] = [null, null];

  playerOf(side: Side): PlayerState {
    return side === 1 ? this.players[0] : this.players[1];
  }

  /** Запустити волан напряму (робот-подавальник, тести). */
  launch(from: Vec3, vel: Vec3, hitter: Side): void {
    launchShuttle(this.shuttle, from, vel);
    this.lastHitter = hitter;
    this.server = null;
  }

  /** Дати волан гравцю для подачі. */
  giveServe(side: Side): void {
    this.server = side;
    this.shuttle.phase = 'idle';
    this.lastHitter = null;
  }

  /** Де волан, коли гравець тримає його для подачі. */
  serveHoldPoint(side: Side): Vec3 {
    const p = this.playerOf(side);
    return { x: p.pos.x + side * 0.15, y: p.pos.y - side * 0.35, z: 1.0 };
  }

  step(inputs: [PlayerInput | null, PlayerInput | null]): void {
    this.time += SIM_DT;
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const input = inputs[i] ?? emptyInput();
      stepPlayer(p, input, this.assist[i]);
      this.stepPlayerSwing(i as 0 | 1, input);
    }

    if (this.server !== null) {
      const hold = this.serveHoldPoint(this.server);
      this.shuttle.pos = hold;
      this.shuttle.prevPos = clone(hold);
    } else {
      const was = this.shuttle.phase;
      stepShuttle(this.shuttle);
      if (was === 'flight' && this.shuttle.phase === 'landed') this.emitLanding();
    }

    for (let i = 0; i < 2; i++) this.tryContact(i as 0 | 1, inputs[i] ?? emptyInput());
  }

  private stepPlayerSwing(i: 0 | 1, input: PlayerInput): void {
    const p = this.players[i];
    const before = p.swing;
    const r = stepSwing(p.swing, input, this.time);
    p.swing = r.swing;
    if (r.event === 'start' && p.swing) {
      this.updateStroke(i);
      this.events.push({ type: 'swing', side: p.side });
    }
    if (p.swing?.phase === 'charge' && p.swing.swingAt === null) this.updateStroke(i);
    if (r.event === 'release' && p.swing) {
      this.idealTime[i] = this.findIdealTime(p);
      const ideal = this.idealTime[i];
      // Асист таймінгу: якщо відпустив зарано — замах чекає до ідеального моменту.
      if (this.assist[i].autoTiming && ideal !== null && ideal - 0.02 > this.time) p.swing.swingAt = ideal - 0.02;
    }
    if (r.event === 'whiff' && before) this.events.push({ type: 'whiff', side: p.side });
  }

  /** Тип замаху з прогнозу: на якій висоті волан пройде через зону досяжності. */
  private updateStroke(i: 0 | 1): void {
    const p = this.players[i];
    if (!p.swing) return;
    if (this.server === p.side) {
      p.swing.stroke = 'under';
      p.swing.forehand = true;
      return;
    }
    const ideal = this.idealContactPoint(p);
    if (ideal) {
      p.swing.stroke = strokeFor(ideal.z, p.z);
      p.swing.forehand = (ideal.x - p.pos.x) * p.side >= -0.1;
    }
  }

  /** Точки майбутнього польоту в зоні досяжності гравця (якщо він стоятиме на місці). */
  private reachablePath(p: PlayerState): { t: number; pos: Vec3 }[] {
    if (this.shuttle.phase !== 'flight' || this.lastHitter === p.side) return [];
    const pred = predictFlight(this.shuttle.pos, this.shuttle.vel);
    const out: { t: number; pos: Vec3 }[] = [];
    for (let k = 0; k < pred.samples.length; k++) {
      const s = pred.samples[k];
      if (s.y * p.side > 0 && inReach(p, s)) out.push({ t: this.time + k * SIM_DT, pos: s });
    }
    return out;
  }

  private best(p: PlayerState): { t: number; pos: Vec3 } | null {
    let best: { t: number; pos: Vec3; err: number } | null = null;
    for (const c of this.reachablePath(p)) {
      const err = positionError(p.side, p.pos, p.z, c.pos);
      if (!best || err < best.err - 1e-9) best = { ...c, err };
    }
    return best;
  }

  private idealContactPoint(p: PlayerState): Vec3 | null {
    return this.best(p)?.pos ?? null;
  }

  private findIdealTime(p: PlayerState): number | null {
    return this.best(p)?.t ?? null;
  }

  private tryContact(i: 0 | 1, input: PlayerInput): void {
    const p = this.players[i];
    const sw = p.swing;
    if (!sw || sw.phase !== 'swing' || sw.contacted) return;
    const delay = sw.deception ? 0.08 : 0;
    if (sw.t < delay || sw.t > 0.16 + delay) return;

    let contact: Vec3;
    const serving = this.server === p.side;
    if (serving) {
      contact = this.serveHoldPoint(p.side);
    } else {
      const s = this.shuttle;
      if (s.phase !== 'flight' || this.lastHitter === p.side) return;
      if (s.pos.y * p.side <= 0) return; // ще не перелетів сітку
      if (!inReach(p, s.pos)) return;
      contact = clone(s.pos);
    }

    sw.contacted = true;
    const ideal = this.idealTime[i];
    const timingError = serving ? 0 : ideal === null ? null : this.time - ideal;
    const tg = timingError === null ? { grade: 'none' as const, factor: 0.7 } : gradeTiming(timingError);
    const posErr = serving ? 0 : positionError(p.side, p.pos, p.z, contact);
    const quality = contactQuality(tg.factor, posErr, p.balance);

    const ctx: ContactContext = {
      side: p.side,
      family: sw.family,
      power: sw.power,
      slice: input.slice,
      deception: sw.deception,
      aim: input.move,
      contact,
      body: p.pos,
      airborne: p.mode === 'jump',
      serving,
      quality,
    };
    const shot = resolveShot(ctx);
    const plan = planShot(shot, ctx, this.rand);
    const sol = solvePlan(plan, contact, p.side);
    this.server = null;
    launchShuttle(this.shuttle, contact, sol.vel);
    this.lastHitter = p.side;
    const pred = predictFlight(contact, sol.vel, false);
    this.events.push({
      type: 'contact',
      side: p.side,
      shot,
      plan,
      quality,
      timing: tg.grade,
      timingError,
      positionError: posErr,
      balance: p.balance,
      power: sw.power,
      speed: sol.speed,
      contact,
      predictedLanding: pred.landing,
    });
  }

  private emitLanding(): void {
    const s = this.shuttle;
    const pos = s.landing ?? s.pos;
    const hitter = this.lastHitter;
    const inOpp = hitter !== null && !s.hitNet && pos.y * hitter < 0 && inSinglesCourt(pos.x, pos.y);
    this.events.push({ type: 'land', pos: clone(pos), hitNet: s.hitNet, lastHitter: hitter, in: inOpp });
  }

  drainEvents(): WorldEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
