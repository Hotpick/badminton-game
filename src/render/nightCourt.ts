import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { COURT } from '../sim/constants';
import { createCourt } from './court';
import { groundQuad, toScreen, VIEW_H, VIEW_W } from './view';

export const NIGHT_SKY = 0x141521;

type Point = [x: number, y: number, z: number];
const snap = (n: number) => Math.round(n * 2) / 2;

function shape(g: Graphics, points: Point[], color: number, alpha = 1): void {
  g.poly(points.flatMap(([x, y, z]) => {
    const p = toScreen(x, y, z);
    return [snap(p.x), snap(p.y)];
  }), true).fill({ color, alpha });
}

function wall(g: Graphics, x: number, y: number, z: number, w: number, h: number, color: number): void {
  shape(g, [[x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h]], color);
}

function line(g: Graphics, a: Point, b: Point, color: number, width: number): void {
  const p = toScreen(...a), q = toScreen(...b);
  g.moveTo(snap(p.x), snap(p.y)).lineTo(snap(q.x), snap(q.y)).stroke({ color, width });
}

function pixelLight(paint: (ctx: CanvasRenderingContext2D) => void): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  paint(canvas.getContext('2d')!);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  const sprite = new Sprite(texture);
  sprite.once('destroyed', () => texture.destroy(true));
  return sprite;
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, color);
  fade.addColorStop(1, 'transparent');
  ctx.fillStyle = fade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function createNightHall(): Container {
  const hall = new Container({ label: 'Evening arena' });
  const shell = hall.addChild(new Graphics());
  const backY = -10.7;
  groundQuad(shell, -21, backY, 21, 14).fill(0x282639);
  wall(shell, -20, backY, 0, 40, 12, 0x201e32);
  wall(shell, -20, backY, 0, 40, 2.4, 0x34304a);
  wall(shell, -20, backY, 0.02, 40, 0.19, 0x141521);
  wall(shell, -20, backY, 1.65, 40, 0.065, 0x635267);
  wall(shell, -20, backY, 1.71, 40, 0.16, 0x1d1b2c);
  for (let x = -17; x <= 17; x += 2.4) {
    // Tall recesses behind the concourse rail.
    wall(shell, x, backY, 0.25, 1.75, 4.1, 0x1c2033);
    wall(shell, x + 0.14, backY, 0.39, 1.46, 3.8, 0x292d48);
    wall(shell, x + 0.18, backY, 0.43, 0.035, 3.7, 0x50516a);
    wall(shell, x + 1.99, backY, 0, 0.15, 6, 0x19192a);
  }
  for (let y = -10.4; y <= 13; y += 0.94) {
    const stripe = Math.round(y * 10) % 3 === 0;
    groundQuad(shell, -19, y, 19, y + 0.84).fill(stripe ? 0x29283c : 0x272638);
  }
  for (let x = -14; x <= 14; x += 1.35) {
    groundQuad(shell, x, backY, x + 0.014, 14).fill({ color: 0x666582, alpha: 0.23 });
  }
  for (const side of [-1, 1]) {
    const outside = side * 4.0;
    const edge = side * 4.04;
    groundQuad(shell, Math.min(outside, edge), -8.7, Math.max(outside, edge), 12).fill(0x61556a);
  }

  const lamps = [-7.3, -4.5, 4.5, 7.3];
  hall.addChild(pixelLight((ctx) => {
    for (const x of lamps) {
      const fixture = toScreen(x, -10.53, 0.96);
      const pool = toScreen(x, -8.7);
      glow(ctx, fixture.x, fixture.y, 25, 16, '#ef995b82');
      glow(ctx, pool.x, pool.y, 45, 33, '#d98c4e70');
    }
    const left = toScreen(-8.2, 2.3);
    const right = toScreen(9.4, 1.3);
    glow(ctx, left.x, left.y, 108, 88, '#426eb164');
    glow(ctx, right.x, right.y, 101, 98, '#7859ac59');
    glow(ctx, VIEW_W / 2, VIEW_H + 3, 220, 74, '#72537643');
  }));

  const details = hall.addChild(new Graphics());
  for (const x of lamps) {
    wall(details, x - 0.225, -10.52, 0.85, 0.45, 0.23, 0x2a2330);
    wall(details, x - 0.15, -10.5, 0.88, 0.30, 0.13, 0xffcb80);
    wall(details, x - 0.14, -10.49, 0.95, 0.28, 0.052, 0xffe6b2);
    groundQuad(details, x - 0.16, -10.1, x + 0.16, -9.1).fill({ color: 0xf1a262, alpha: 0.16 });
  }

  // Dark tiers and railings frame the lit playing surface.
  for (const side of [-1, 1]) {
    for (let row = 3; row >= 0; row--) {
      const inner = side * (6.2 + row * 0.89), outer = inner + side * 0.87;
      const z = 0.22 + row * 0.49;
      shape(details, [[inner, -9.55, z], [outer, -9.55, z], [outer, 9.2, z], [inner, 9.2, z]], row % 2 ? 0x323049 : 0x38334d);
      shape(details, [[inner, -9.55, z], [inner, 9.2, z], [inner, 9.2, z - 0.15], [inner, -9.55, z - 0.15]], 0x1e1e32);
      line(details, [inner, -9.55, z], [inner, 9.2, z], 0x54516b, 0.5);
      for (let seat = 0; seat < 20; seat++) {
        const y = -9.2 + seat * 0.91;
        if (seat % 6 === 5) continue;
        const x = inner + side * 0.44;
        wall(details, Math.min(x, x + side * 0.19), y, z, 0.20, 0.25, 0x443d58);
        if ((seat * 7 + row * 5 + side + 1) % 9 >= 4) continue;
        const head = toScreen(x, y + 0.07, z + 0.57);
        const width = seat % 3 ? 2 : 2.5;
        details.rect(snap(head.x - width * 0.5), snap(head.y), width, width).fill(0x685769);
        details.rect(snap(head.x - width * 0.75), snap(head.y + width), width * 1.5, width * 1.32)
          .fill([0x4e4c69, 0x49405b, 0x494e68][(seat + row) % 3]);
      }
    }
    const railX = side * 5.86;
    line(details, [railX, -9.45, 0.65], [railX, 9.75, 0.65], 0x766176, 1.1);
    line(details, [railX, -9.45, 0.34], [railX, 9.75, 0.34], 0x51465f, 0.55);
    for (let y = -9.45; y <= 9.75; y += 2.4) {
      line(details, [railX, y, 0], [railX, y, 0.65], 0x61516a, 0.8);
    }
  }

  // Low amber markers at the entrances leave clear space behind the far player.
  for (const x of [-4.6, 4.6]) {
    wall(details, x - 0.35, -8.65, 0, 0.7, 0.46, 0x222033);
    wall(details, x - 0.32, -8.64, 0.04, 0.64, 0.32, 0x413442);
    wall(details, x - 0.24, -8.62, 0.24, 0.48, 0.045, 0xb18062);
    wall(details, x - 0.35, -8.65, 0.39, 0.7, 0.07, 0x564350);
  }
  return hall;
}

function createCourtLight(): Sprite {
  return pixelLight((ctx) => {
    const x = COURT.doublesHalfWidth + 0.6, y = COURT.halfLength + 0.6;
    const corners = [toScreen(-x, -y), toScreen(x, -y), toScreen(x, y), toScreen(-x, y)];
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (const p of corners.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.clip();
    const warm = toScreen(-0.6, 4.35);
    const cool = toScreen(1.4, -4.5);
    const nearShadow = toScreen(3.25, 7.5);
    const farShadow = toScreen(0.3, -6.5);
    glow(ctx, warm.x, warm.y, 152, 126, '#efb46382');
    glow(ctx, cool.x, cool.y, 125, 75, '#63c9da48');
    glow(ctx, nearShadow.x, nearShadow.y + 10, 136, 80, '#101e404c');
    glow(ctx, farShadow.x, farShadow.y, 90, 38, '#171e4131');

    // Tiny, broken floor grain stays lower contrast than court markings.
    const left = Math.floor(corners[3].x), top = Math.floor(corners[0].y);
    const width = Math.ceil(corners[2].x) - left, height = Math.ceil(corners[2].y) - top;
    for (let i = 0; i < 430; i++) {
      const sx = left + i * 197 % width, sy = top + i * 137 % height;
      ctx.fillStyle = i % 3 ? '#f6d79912' : '#10293926';
      ctx.fillRect(sx, sy, i % 7 === 0 ? 2 : 1, 1);
    }
  });
}

export function createNightCourt(): Container {
  return createCourt({
    hall: createNightHall(),
    surface: createCourtLight(),
    floor: 0x245e58,
    stripe: 0x265f5a,
    line: 0xdbdfc6,
  });
}
