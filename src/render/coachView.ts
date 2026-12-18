import { Container, Graphics, Text } from 'pixi.js';
import { COURT } from '../sim/constants';
import { VIEW_W, pxPerMeter, toScreen } from './view';

const LOSS_LINES = [
  'Лох із ракеткою!',
  'Йобаний волан!',
  'Волан — підар, любить сітку!',
  'Бляха, ворушись!',
  'Ракетка винна, ага.',
  'Пиздець, який удар!',
  'Сітку, сука, шкода!',
  'Ти шо, на пікніку?',
  'Довбойобе, ноги!',
  'Дід би відбив!',
  'Хуйня, переграєм!',
] as const;

const COACH_X = COURT.doublesHalfWidth + 1.55;
const COACH_Y = 4.1;
const COACH_HEIGHT = 1.15;
const ART_HEIGHT = 44;
const WAVE_RIGHT_EXTENT = 19;
const BUBBLE_SECONDS = 1.6;
const PAPER = 0xfff4da;
const INK = 0x202c38;
const JACKET = 0x39837b;
const STRIPE = 0xf1c16d;
const SKIN = 0xe9aa79;

const NECK_Y = -28;
const WAVE_SECONDS = 1.12;
const NOD_SECONDS = 0.82;

function drawBody(): Graphics {
  const g = new Graphics();
  g.ellipse(0, -1, 15, 3).fill({ color: 0x131e27, alpha: 0.6 });

  // Wide stance, turned-out sneakers and a short, boxy tracksuit.
  g.poly([-8, -15, 8, -15, 9, -5, 3, -4, 0, -10, -3, -10, -6, -4, -12, -5]).fill(INK);
  g.poly([-9, -12, -5, -12, -7, -5, -10, -5]).fill(0x557483);
  g.rect(6, -11, 2, 6).fill(0x557483);
  g.poly([-11, -6, -6, -6, -6, -1, -16, -1, -16, -3]).fill(0xe9e9d8);
  g.poly([3, -6, 8, -6, 13, -3, 13, -1, 3, -1]).fill(0xe9e9d8);
  g.rect(-16, -2, 10, 2).fill(0x91a6a4);
  g.rect(3, -2, 10, 2).fill(0x91a6a4);

  // The sleeve shapes overlap this torso at the shoulder pivots.
  g.poly([-8, -25, -4, -29, 6, -28, 9, -24, 8, -12, -10, -13]).fill(INK);
  g.poly([-7, -25, -4, -27, 5, -27, 7, -24, 7, -14, -9, -15]).fill(JACKET);
  g.poly([3, -26, 6, -24, 7, -15, 2, -14, 0, -19]).fill(0x2a5b5e);
  g.poly([-3, -26, 0, -20, 4, -26], false).stroke({ color: INK, width: 1.2 });
  g.rect(-1, -21, 4, 2).fill(STRIPE);
  return g;
}

function drawHead(): Graphics {
  const g = new Graphics();
  const shade = 0xbb7558;
  // Oversized visor, round glasses, nose and a curled moustache.
  g.poly([-8, -40, 4, -42, 8, -38, 8, -33, 5, -28, 0, -26, -7, -28, -10, -32, -10, -37]).fill(INK);
  g.poly([-8, -39, 4, -40, 7, -37, 6, -31, 3, -28, -3, -27, -8, -31, -9, -36]).fill(SKIN);
  g.poly([4, -39, 8, -37, 8, -32, 5, -31, 4, -28, 1, -28, 3, -33]).fill(shade);
  g.poly([-9, -42, -4, -44, 4, -44, 8, -41, 8, -38, -7, -38, -15, -36, -16, -38]).fill(INK);
  g.poly([-9, -42, -4, -43, 4, -43, 7, -41, 6, -40, -10, -40]).fill(JACKET);
  g.poly([-10, -40, -1, -41, 7, -40, 7, -38, -8, -38, -15, -36, -15, -38]).fill(STRIPE);
  g.circle(-7, -35, 3.2).circle(1, -35.6, 3.5).fill(INK);
  g.rect(-5, -36, 4, 1.3).fill(INK);
  g.circle(-7.3, -35, 1.9).circle(0.7, -35.7, 2.2).fill(0xfaf0d4);
  g.rect(-8.6, -36, 1.5, 2.5).rect(-0.7, -36.8, 1.5, 2.8).fill(INK);
  g.poly([-8, -35, -12.5, -33.2, -12, -31, -8, -30.5, -6, -32]).fill(shade);
  g.poly([-8, -34.6, -11.9, -33, -11.1, -31.8, -8, -32]).fill(0xffc28b);
  g.poly([-8, -32, -4, -33, -1, -31.5, 3, -33, 2, -30.5, -0.5, -29.8, -4, -31, -7, -30.6, -10, -30, -11, -31.5]).fill(0x513039);

  return g;
}

function drawClipboardArm(): Graphics {
  const g = new Graphics();
  g.poly([-5, -27, -10, -25, -13, -21, -14, -17, -10, -16, -7, -22, -4, -24]).fill(INK);
  g.poly([-6, -26, -10, -24, -12, -20, -10, -19, -6, -24]).fill(JACKET);
  g.poly([-10, -23, -8, -26, -6, -25, -9, -22]).fill(STRIPE);

  // Tilted clipboard with a metal clip and two handwritten lines.
  g.poly([-13, -23, -4, -21, -6, -12, -15, -14]).fill(INK);
  g.poly([-12, -22, -5, -20.5, -6.5, -13, -14, -14.5]).fill(0xb17a4f);
  g.poly([-11, -21, -6, -20, -7.5, -14.5, -12.7, -15.5]).fill(PAPER);
  g.poly([-10, -22, -7, -21.4, -7.4, -20, -10.5, -20.6]).fill(0x738a92);
  g.poly([-10.5, -19, -7.7, -18.4], false).stroke({ color: 0x647783, width: 0.8 });
  g.poly([-11, -17.5, -8.2, -16.9], false).stroke({ color: 0x647783, width: 0.8 });
  g.circle(-13, -17, 1.8).fill(SKIN);
  return g;
}

function drawFreeArm(): Graphics {
  const g = new Graphics();
  g.poly([4, -27, 8, -27, 12, -23, 14, -20, 11, -16, 8, -16, 7, -19, 9, -20, 5, -23]).fill(INK);
  g.poly([5, -26, 8, -26, 12, -22, 12, -20, 10, -18, 8, -19, 10, -21, 6, -24]).fill(JACKET);
  g.poly([7, -25, 10, -23, 12, -21, 11, -20, 9, -22]).fill(STRIPE);
  g.poly([7, -19, 10, -19, 11, -17, 9, -16, 7, -17]).fill(SKIN);
  return g;
}

function drawExpression(g: Graphics, won: boolean | null): void {
  g.clear();
  if (won === null) {
    g.poly([-5, -29.3, -2, -28.9, 0.5, -29.5], false).stroke({ color: 0x6a3b3c, width: 1.2 });
  } else if (won) {
    g.poly([-6, -30, 0.7, -30.3, -1, -27.8, -3.2, -27.5]).fill(0x6a3b3c);
    g.poly([-5.1, -29.8, -0.4, -30, -2, -28.8, -4, -28.7]).fill(PAPER);
  } else {
    g.ellipse(-3, -28.5, 2.6, 1.9).fill(0x643341);
    g.ellipse(-3, -27.8, 1.4, 0.65).fill(0xdf7c71);
  }
}

/** Courtside feedback for the human player on the near half. */
export class CoachView {
  readonly container = new Container({ label: 'P1 coach' });

  private readonly body = this.container.addChild(new Container());
  private readonly clipboardArm = drawClipboardArm();
  private readonly freeArm = drawFreeArm();
  private readonly head = new Container({ label: 'Coach head' });
  private readonly expression = new Graphics();
  private readonly bubble = this.container.addChild(new Container({ label: 'Coach speech bubble', visible: false }));
  private readonly paper = this.bubble.addChild(new Graphics());
  private readonly caption = this.bubble.addChild(new Text({
    style: { fill: INK, fontFamily: 'monospace', fontSize: 5, fontWeight: 'bold' },
    resolution: 2,
  }));
  private remaining = 0;
  private won = false;

  constructor() {
    this.clipboardArm.pivot.set(-6, -25);
    this.clipboardArm.position.set(-6, -25);
    this.freeArm.pivot.set(6, -25);
    this.freeArm.position.set(6, -25);
    this.head.pivot.y = NECK_Y;
    this.head.y = NECK_Y;
    this.head.addChild(drawHead(), this.expression);
    this.body.addChild(drawBody(), this.clipboardArm, this.freeArm, this.head);
    drawExpression(this.expression, null);
    this.layout();
  }

  layout(): void {
    const foot = toScreen(COACH_X, COACH_Y);
    const height = pxPerMeter(COACH_Y, COACH_HEIGHT / 2) * COACH_HEIGHT;
    const scale = height / ART_HEIGHT;
    // Reserve room for the raised hand at the edge of a portrait viewport.
    const x = Math.min(Math.round(foot.x), VIEW_W - Math.ceil(scale * WAVE_RIGHT_EXTENT) - 2);
    this.container.position.set(x, Math.round(foot.y));
    this.body.scale.set(scale);
    this.bubble.y = -Math.round(height) - 15;
    if (this.bubble.visible) this.layoutBubble();
  }

  react(won: boolean): void {
    // Use a separate source of randomness so the taunt never alters a match's RNG sequence.
    const roll = won ? 0 : globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000;
    this.caption.text = won ? 'good.' : LOSS_LINES[Math.floor(roll * LOSS_LINES.length)];
    drawExpression(this.expression, won);
    this.won = won;
    this.pose(0);
    this.remaining = BUBBLE_SECONDS;
    this.bubble.visible = true;
    this.layoutBubble();
  }

  step(dt: number): void {
    if (!this.bubble.visible) return;
    this.remaining -= dt;
    if (this.remaining <= 0) this.reset();
    else this.pose(BUBBLE_SECONDS - this.remaining);
  }

  reset(): void {
    this.bubble.visible = false;
    drawExpression(this.expression, null);
    this.pose(0);
  }

  private pose(seconds: number): void {
    // Two downward nods or two big shoulder-led flaps, then settle before the line clears.
    const nodTime = this.won ? Math.min(seconds / NOD_SECONDS, 1) : 0;
    const nod = Math.sin(2 * Math.PI * nodTime) ** 2 * (1 - 0.3 * nodTime);
    this.head.rotation = -0.28 * nod;
    this.head.y = NECK_Y + 2.8 * nod;
    this.head.scale.y = 1 - 0.1 * nod;

    const waveTime = this.won ? 0 : Math.min(seconds / WAVE_SECONDS, 1);
    const lift = Math.sin(Math.PI * waveTime);
    const swing = 0.5 - 0.5 * Math.cos(4 * Math.PI * waveTime);
    this.clipboardArm.rotation = lift * (0.63 + 1.18 * swing);
    this.freeArm.rotation = -lift * (0.58 + 1.16 * (1 - swing));
  }

  private layoutBubble(): void {
    const width = Math.ceil(this.caption.width) + 6;
    const height = 9;
    const coachX = this.container.x;
    const margin = 4;
    const left = Math.max(margin, Math.min(VIEW_W - width - margin, Math.round(coachX - width / 2)));
    this.bubble.x = left - coachX;
    const tail = Math.max(4, Math.min(width - 4, -this.bubble.x));
    this.paper.clear().poly([
      2, 0, width - 2, 0, width, 2, width, height - 2, width - 2, height,
      tail + 2, height, tail, height + 4, tail - 2, height, 2, height, 0, height - 2, 0, 2,
    ]).fill(PAPER).stroke({ color: INK, width: 1 });
    this.caption.position.set(3, Math.round((height - this.caption.height) / 2));
  }
}
