import { type Container, Graphics } from 'pixi.js';
import { SIM_DT } from '../sim/constants';
import { type Vec3, lerp, v3 } from '../sim/vec3';
import { AthletePose } from '../render/athletePose';
import { CHARACTER_APPEARANCES } from '../render/characterAppearance';
import { PlayerView } from '../render/playerView';
import type { ShuttleView } from '../render/shuttleView';
import { COLORS, groundCircle, toScreen } from '../render/view';
import type { LabRally } from './labRally';
import { playShuttleHit } from '../audio/shuttleHit';

/** Плече + рука + ракетка (м): далі обід дістає лише «розтягнута» рука. */
export const ARM_AND_RACKET = 0.664 + 0.538;

/** Скільки від правого плеча до точки контакту в кадрі удару (та сама модель, що малює гравця). */
export function shoulderToContact(rally: LabRally): number {
  const model = new AthletePose();
  const c = rally.contactStep;
  let shoulder = v3();
  for (let i = 0; i <= c; i++) {
    const f = rally.frames[i];
    const hit = i === c ? { point: rally.contact, shot: rally.shot, age: 0, forehand: rally.forehand } : null;
    const pose = model.sample(f.p1, 1, i === c ? rally.contact : f.shuttle, f.held, hit, null);
    shoulder = pose.shR;
  }
  return Math.hypot(rally.contact.x - shoulder.x, rally.contact.y - shoulder.y, rally.contact.z - shoulder.z);
}

/**
 * Відтворення готового розіграшу кадрами: власна швидкість (1×…0.1×), пауза, покроково,
 * автостоп у кадрі контакту. Гравців малює той самий PlayerView, що й у матчі.
 */
export class LabPlayback {
  readonly marks = new Graphics();
  /** Шари гравців: підлога (тінь, досяжність) і тіла (сортуються за глибиною разом із сіткою й воланом). */
  private readonly grounds: Container[] = [];
  private readonly bodies: Container[] = [];

  speed = 1;
  paused = false;
  autoStop = true;
  /** Скільки кроків сима вже програно (дробове при сповільненні). */
  private t = 0;
  private p1View = new PlayerView(CHARACTER_APPEARANCES.blue);
  private p2View: PlayerView | null = null;
  private struck = new Set<number>();
  private stopped = false;
  private onEvent: () => void = () => {};

  constructor(readonly rally: LabRally, private readonly shuttleView: ShuttleView) {
    this.addView(this.p1View);
    if (rally.frames[0].p2) {
      this.p2View = new PlayerView(CHARACTER_APPEARANCES.red);
      this.p2View.showPower = false;
      this.addView(this.p2View);
    }
    this.grounds.push(this.marks);
  }

  private addView(v: PlayerView): void {
    this.grounds.push(v.ground);
    this.bodies.push(v.container);
  }

  attach(ground: Container, world: Container): void {
    for (const g of this.grounds) ground.addChild(g);
    for (const b of this.bodies) world.addChild(b);
  }

  detach(): void {
    for (const c of [...this.grounds, ...this.bodies]) {
      c.parent?.removeChild(c);
      c.destroy({ children: true });
    }
  }

  setOnEvent(fn: () => void): void {
    this.onEvent = fn;
  }

  get last(): number {
    return this.rally.frames.length - 1;
  }

  /** Номер кадру, який зараз видно. */
  get frame(): number {
    return Math.min(this.last, Math.round(this.t));
  }

  get done(): boolean {
    return this.t >= this.last;
  }

  step(): void {
    if (this.paused || this.done) return;
    this.advance(this.speed);
  }

  /** Один кадр сима вперед (на паузі). */
  stepFrame(): void {
    this.advance(1);
  }

  private advance(by: number): void {
    const c = this.rally.contactStep;
    const before = this.t;
    let next = Math.min(this.last, before + by);
    if (this.autoStop && !this.stopped && before < c && next >= c) {
      next = c;
      this.stopped = true;
      this.paused = true;
    }
    this.t = next;
    let crossedEvent = false;
    for (const e of this.rally.events) {
      if (e.step <= before || e.step > next) continue;
      crossedEvent = true;
      if (e.kind === 'contact' && this.rally.robot) playShuttleHit(this.rally.outSpeed, this.rally.shot);
      if (e.kind === 'p2-contact' && e.speed !== undefined && e.shot) playShuttleHit(e.speed, e.shot);
    }
    if (crossedEvent) this.onEvent();
  }

  render(alpha: number): void {
    const frames = this.rally.frames;
    const shown = Math.min(this.last, this.t + (this.paused || this.done ? 0 : alpha * this.speed));
    const i = Math.max(1, Math.ceil(shown - 1e-9));
    const a = Math.max(0, Math.min(1, 1 - (i - shown)));
    const f = frames[i];
    const prev = frames[i - 1];

    // Удари: так само, як режими реагують на подію contact після кроку сима.
    for (const e of this.rally.events) {
      if (e.step > i || this.struck.has(e.step) || !e.pos) continue;
      if (e.kind === 'contact') {
        this.p1View.strike(frames[e.step].p1, e.pos, this.rally.shot);
        this.shuttleView.hit(this.rally.shot);
      } else if (e.kind === 'p2-contact' && this.p2View && e.shot) {
        this.p2View.strike(frames[e.step].p2!, e.pos, e.shot);
        this.shuttleView.hit(e.shot);
      } else continue;
      this.struck.add(e.step);
    }

    const pos = lerp(prev.shuttle, f.shuttle, a);
    const p1Shuttle = this.p1View.update(f.p1, a, pos, f.held, null);
    const p2Shuttle = this.p2View && f.p2 ? this.p2View.update(f.p2, a, pos, false, null) : null;
    const p2Hit = this.rally.events.some((e) => e.kind === 'p2-contact' && e.step <= i);
    const visual = (p2Hit ? p2Shuttle : p1Shuttle) ?? pos;
    this.shuttleView.update(visual, f.shuttleVel, true);
    this.drawMarks(i);
  }

  private drawMarks(i: number): void {
    const g = this.marks;
    g.clear();
    const r = this.rally;
    // Робот-подавальник: кружок на підлозі й «стійка» до висоти удару.
    if (r.robot) {
      const b = toScreen(r.robot.x, r.robot.y, 0);
      const top = toScreen(r.robot.x, r.robot.y, r.robot.z);
      groundCircle(g, r.robot.x, r.robot.y, 0.3, 14).stroke({ color: COLORS.launcher, width: 1, pixelLine: true });
      g.rect(Math.round(b.x), Math.round(top.y), 1, Math.round(b.y - top.y)).fill({ color: COLORS.launcher, alpha: 0.6 });
      g.rect(Math.round(top.x) - 1, Math.round(top.y) - 1, 3, 3).fill(COLORS.launcher);
    }
    // Точка контакту: проєкція на підлогу, поки удар попереду.
    if (i <= r.contactStep) {
      groundCircle(g, r.contact.x, r.contact.y, 0.12, 10).stroke({ color: COLORS.predict, width: 1, pixelLine: true, alpha: 0.7 });
    }
    // Ціль.
    const t = toScreen(r.target.x, r.target.y, 0);
    for (let k = -2; k <= 2; k++) {
      g.rect(Math.round(t.x) + k, Math.round(t.y) + k, 1, 1).fill(COLORS.target);
      g.rect(Math.round(t.x) + k, Math.round(t.y) - k, 1, 1).fill(COLORS.target);
    }
    for (const e of r.events) {
      if (e.step > i || !e.pos) continue;
      if (e.kind === 'land') {
        const color = r.outcome === 'in' ? COLORS.in : r.outcome === 'net' ? COLORS.netHit : COLORS.out;
        groundCircle(g, e.pos.x, e.pos.y, 0.18, 12).stroke({ color, width: 1, pixelLine: true });
      } else if (e.kind === 'body') {
        groundCircle(g, e.pos.x, e.pos.y, 0.25, 12).stroke({ color: COLORS.out, width: 1, pixelLine: true });
      }
    }
  }

  /** Поточний стан для панелі. */
  status() {
    const f = this.rally.frames[this.frame];
    const sw = f.p1.swing;
    return {
      time: this.frame * SIM_DT,
      toContact: (this.rally.contactStep - this.frame) * SIM_DT,
      swing: sw ? `${sw.phase} ${Math.round(sw.t * 1000)} мс` : '—',
      mode: `${f.p1.mode}${f.p1.footwork !== 'idle' ? ' · ' + f.p1.footwork : ''}`,
    };
  }

  cameraPoints(): Vec3[] {
    const f = this.rally.frames[this.frame];
    const pts = [f.shuttle, v3(f.p1.pos.x, f.p1.pos.y, 1.2)];
    if (f.p2) pts.push(v3(f.p2.pos.x, f.p2.pos.y, 1.2));
    return pts;
  }
}
