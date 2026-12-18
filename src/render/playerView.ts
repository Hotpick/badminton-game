import { Container, Graphics } from 'pixi.js';
import { PLAYER, PlayerState, reachVolume } from '../sim/player';
import { strokeFor, type ShotType } from '../sim/shots';
import type { Stroke } from '../sim/swing';
import type { Vec3 } from '../sim/vec3';
import { SIM_DT } from '../sim/constants';
import type { CharacterAppearance } from './characterAppearance';
import { AthletePose } from './athletePose';
import { contactFramePosition } from './contactFrame';
import type { Interception } from './interception';
import { paintAthlete } from './paintAthlete';
import { paintAthleteShadow } from './athleteLighting';
import { athleteRendering, type AthleteRenderer } from './athleteRendering';
import { AthleteSpriteV2 } from './v2/athleteSpriteV2';
import { COLORS, groundCircle, pxPerMeter, toScreen } from './view';

export class PlayerView {
  readonly container = new Container();
  /** Тінь і зона досяжності лежать на підлозі — додаються в нижній шар режимом. */
  readonly ground = new Graphics();
  /** Racket trail and, for the classic renderer, the athlete. */
  private readonly body = new Graphics();
  /** Renderer V2 athlete (Settings → «Рендер гравців»). */
  private readonly v2 = new AthleteSpriteV2();
  /** Contact sparks, above the athlete with either renderer. */
  private readonly fx = new Graphics();
  showReach = true;
  showPower = true;
  /** Маркер бази (куди повертатися між ударами) — для людей, docs/specs/S001-court-positioning.md §3.4. */
  showBase = false;

  constructor(private readonly appearance: CharacterAppearance, private readonly renderer?: AthleteRenderer) {
    this.container.addChild(this.body, this.v2.sprite, this.fx);
  }

  dispose(): void {
    this.v2.destroy();
    this.container.destroy({ children: true });
    this.ground.destroy();
  }

  private readonly skeleton = new AthletePose();
  private hit?: { point: Vec3; shot: ShotType; stroke: Stroke; forehand: boolean; at: number; firstFrame?: number; firstShuttle?: Vec3 };
  private reaction?: { won: boolean; at: number };
  private trail: { x: number; y: number; at: number }[] = [];
  private dust?: { x: number; y: number; at: number };
  private lastMode: PlayerState['mode'] = 'ground';

  strike(p: PlayerState, point: Vec3, shot: ShotType): void {
    this.hit = { point: { ...point }, shot, stroke: strokeFor(point.z, p.z), forehand: p.swing?.forehand ?? true, at: p.time };
  }

  react(p: PlayerState, won: boolean): void {
    this.reaction = { won, at: p.time };
  }

  update(p: PlayerState, alpha: number, shuttle: Vec3 | null, serving: boolean, interception: Interception | null = null, receiving = false): Vec3 | null {
    const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
    const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;

    this.container.zIndex = y;

    // ---------- Підлога: тінь і зона досяжності ----------
    const gr = this.ground;
    gr.clear();
    if (this.showReach) {
      const r = reachVolume(p);
      groundCircle(gr, r.cx, r.cy, r.rh, 28).stroke({ color: 0xffffff, alpha: 0.16, width: 1, pixelLine: true });
    }
    if (this.showBase) {
      // Ледь помітне коло з хрестиком; яскравіше, коли гравець далеко від бази.
      const away = Math.min(1, Math.hypot(p.base.x - x, p.base.y - y) / 2);
      const alpha = 0.14 + 0.2 * away;
      groundCircle(gr, p.base.x, p.base.y, 0.22, 16).stroke({ color: 0xffffff, alpha, width: 1, pixelLine: true });
      const c = toScreen(p.base.x, p.base.y);
      gr.rect(Math.round(c.x) - 1, Math.round(c.y), 3, 1).fill({ color: 0xffffff, alpha });
      gr.rect(Math.round(c.x), Math.round(c.y) - 1, 1, 3).fill({ color: 0xffffff, alpha });
    }
    if (p.loaded > 0) {
      const a = toScreen(x - 0.3, y + 0.35);
      const b = toScreen(x - 0.3 + 0.6 * (p.loaded / PLAYER.loadedTime), y + 0.35);
      gr.rect(Math.round(a.x), Math.round(a.y), Math.max(1, Math.round(b.x - a.x)), 1).fill(COLORS.predict);
    }

    const sw = p.swing;
    // Шкала сили під час замаху.
    if (this.showPower && sw?.phase === 'charge') {
      const a = toScreen(x - 0.3, y + 0.5);
      const c = toScreen(x + 0.3, y + 0.5);
      const w = Math.round(c.x - a.x);
      gr.rect(Math.round(a.x), Math.round(a.y), w, 2).fill({ color: 0x000000, alpha: 0.5 });
      gr.rect(Math.round(a.x), Math.round(a.y), Math.max(1, Math.round(w * sw.power)), 2).fill(sw.power >= 1 ? 0xff8f3a : 0xffd65a);
    }

    const now = p.time + (alpha - 1) * SIM_DT;
    if (this.hit && now - (this.hit.firstFrame ?? this.hit.at) > 0.45) this.hit = undefined;
    if (this.reaction && now - this.reaction.at > 1.75) this.reaction = undefined;
    // Start the visual follow-through on the frame that actually shows contact.
    if (this.hit && this.hit.firstFrame === undefined) {
      this.hit.firstFrame = now;
      if (shuttle) this.hit.firstShuttle = { ...shuttle };
    }
    const hit = this.hit ? { ...this.hit, age: Math.max(0, now - (this.hit.firstFrame ?? this.hit.at)) } : null;
    const contactShuttle = hit && shuttle && hit.firstShuttle
      ? contactFramePosition(shuttle, hit.point, hit.firstShuttle, hit.age)
      : null;
    const reaction = this.reaction ? { won: this.reaction.won, age: Math.max(0, now - this.reaction.at) } : null;
    const pose = this.skeleton.sample(p, alpha, contactShuttle ?? shuttle, serving, hit, reaction, interception, receiving);
    paintAthleteShadow(gr, pose);
    const b = this.body;
    b.clear();

    if (p.mode === 'recover' && this.lastMode !== p.mode) {
      const foot = pose.footR.z < pose.footL.z ? pose.footR : pose.footL;
      this.dust = { ...toScreen(foot.x, foot.y), at: now };
    }
    this.lastMode = p.mode;
    if (this.dust) {
      const t = (now - this.dust.at) / 0.19;
      if (t >= 1) this.dust = undefined;
      else for (const i of [-2, -1, 1, 2]) {
        gr.rect(this.dust.x + i * (1 + t * 2), this.dust.y - Math.sin(t * Math.PI) * (3 - Math.abs(i)), 1, 0.6)
          .fill({ color: 0xfff3cf, alpha: 0.48 * (1 - t) });
      }
    }

    const tip = pose.racketHead;
    const screen = toScreen(tip.x, tip.y, tip.z);
    while (this.trail.length && now - this.trail[0].at > 0.075) this.trail.shift();
    if (sw?.phase === 'swing' || (hit && hit.age < 0.13)) {
      const last = this.trail.at(-1);
      if (!last || now - last.at > 0.006) this.trail.push({ ...screen, at: now });
    }
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1], c = this.trail[i];
      b.moveTo(a.x, a.y).lineTo(c.x, c.y).stroke({ width: 1.3, color: 0xcaffff, alpha: 0.38 * (1 - (now - a.at) / 0.075) });
    }
    const v2 = (this.renderer ?? athleteRendering.renderer) === 'v2' && this.v2.draw(pose, this.appearance);
    this.v2.sprite.visible = v2;
    if (!v2) paintAthlete(b, pose, this.appearance, p, pxPerMeter(y, 1));
    const fx = this.fx.clear();
    if (hit && hit.age < 0.085) {
      const q = toScreen(hit.point.x, hit.point.y, hit.point.z);
      const t = hit.age / 0.085;
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3 + 0.3;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const r = 1 + 5 * t;
        fx.moveTo(q.x + r * dx, q.y + r * dy).lineTo(q.x + (r + 2) * dx, q.y + (r + 2) * dy)
          .stroke({ width: 0.9, color: 0xfff6bd, alpha: 1 - t });
      }
    }
    return contactShuttle;
  }
}
