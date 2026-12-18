import { Container } from 'pixi.js';
import { AiPlayer, AI_LEVELS } from '../ai/aiPlayer';
import { playShuttleHit } from '../audio/shuttleHit';
import { labRandom } from '../modes/labRally';
import { lookAhead } from '../render/cameraRig';
import { CHARACTER_APPEARANCES } from '../render/characterAppearance';
import { createNet } from '../render/court';
import { previewInterception } from '../render/interception';
import { PlayerView } from '../render/playerView';
import { ShuttleView } from '../render/shuttleView';
import { SIM_DT } from '../sim/constants';
import { serviceBox, serveSpot } from '../sim/rules';
import { World, type ContactEvent, type LandEvent } from '../sim/world';

const SEED = 17;
const END_HOLD = 0.9;

/** One reproducible point using the same two AI controllers, court and player views as a match. */
export class ArenaRally {
  readonly layer = new Container();
  private readonly world = new World();
  private readonly near = new AiPlayer(this.world, 1, AI_LEVELS.hard, labRandom(SEED * 13 + 2));
  private readonly far = new AiPlayer(this.world, -1, AI_LEVELS.medium, labRandom(SEED * 17 + 3));
  private readonly players = [new PlayerView(CHARACTER_APPEARANCES.blue), new PlayerView(CHARACTER_APPEARANCES.red)] as const;
  private readonly shuttle = new ShuttleView();

  tick = 0;
  contacts: ContactEvent[] = [];
  landing: LandEvent | null = null;
  smash: { tick: number; contact: ContactEvent } | null = null;
  private landedAt = 0;

  constructor() {
    this.world.rand = labRandom(SEED * 7 + 1);
    const ground = this.layer.addChild(new Container());
    const bodies = this.layer.addChild(new Container({ sortableChildren: true }));
    ground.addChild(this.shuttle.shadow);
    bodies.addChild(createNet(), this.shuttle.container);
    this.shuttle.path.visible = false;
    for (const [i, view] of this.players.entries()) {
      const p = this.world.players[i];
      const spot = serveSpot(p.side, true, p.side !== 1);
      Object.assign(p, { pos: { ...spot }, prevPos: { ...spot } });
      this.world.confine[i] = serviceBox(p.side, true);
      view.showReach = false;
      view.showPower = false;
      ground.addChild(view.ground);
      bodies.addChild(view.container);
    }
    this.world.giveServe(1);
  }

  get done(): boolean {
    return this.landing !== null && (this.tick - this.landedAt) * SIM_DT >= END_HOLD;
  }

  step(): void {
    if (this.done) return;
    this.tick++;
    this.world.step(this.landing ? [null, null] : [this.near.poll(), this.far.poll()]);
    for (const event of this.world.drainEvents()) {
      if (event.type === 'contact' && !this.landing) {
        this.world.confine = [null, null];
        const index = event.side === 1 ? 0 : 1;
        this.players[index].strike(this.world.players[index], event.contact, event.shot);
        this.shuttle.hit(event.shot);
        this.contacts.push(event);
        if (event.shot === 'smash') this.smash = { tick: this.tick, contact: event };
        playShuttleHit(event.speed, event.shot);
      } else if (event.type === 'land' && !this.landing) {
        this.landing = event;
        this.landedAt = this.tick;
      }
    }
  }

  render(dt: number): void {
    const { world } = this;
    const { pos, vel, phase } = world.shuttle;
    let shuttlePos = pos;
    for (const [i, view] of this.players.entries()) {
      const p = world.players[i];
      const contact = view.update(p, 1, pos, world.server === p.side, previewInterception(world, p.side), world.server === -p.side);
      if (phase === 'flight' && p.side === world.lastHitter && contact) shuttlePos = contact;
    }
    this.shuttle.update(shuttlePos, vel, true, dt);
  }

  cameraPoints() {
    const s = this.world.shuttle;
    return s.phase === 'flight' ? [s.pos, lookAhead(s.pos, s.vel)] : [];
  }

  dispose(): void {
    for (const view of this.players) view.dispose();
    this.layer.destroy({ children: true });
  }
}
