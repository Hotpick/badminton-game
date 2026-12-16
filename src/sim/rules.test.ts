import { SIM_DT } from './constants';
import { World } from './world';
import { emptyInput, ShotFamily, PlayerInput } from '../input/types';
import type { Side } from './player';
import { describe, expect, it } from 'vitest';
import { COURT } from './constants';
import { MatchState, PlayerId, SCORING, awardPoint, gameWinner, inBox, judgeRally, newMatch, receivingBox, serveFromRight, serveSpot, serviceBox } from './rules';

function play(m: MatchState, seq: string): ReturnType<typeof awardPoint>[] {
  return [...seq].map((c) => awardPoint(m, Number(c) as PlayerId));
}

describe('scoring 3×15', () => {
  const sys = SCORING['3x15'];
  it('game to 15 with two clear points', () => {
    expect(gameWinner([15, 13], sys)).toBe(0);
    expect(gameWinner([15, 14], sys)).toBeNull();
    expect(gameWinner([16, 14], sys)).toBe(0);
    expect(gameWinner([14, 16], sys)).toBe(1);
  });
  it('cap at 21: at 20–20 the next point wins', () => {
    expect(gameWinner([20, 20], sys)).toBeNull();
    expect(gameWinner([21, 20], sys)).toBe(0);
  });
  it('3×21 classic: cap 30', () => {
    const c = SCORING['3x21'];
    expect(gameWinner([21, 19], c)).toBe(0);
    expect(gameWinner([29, 29], c)).toBeNull();
    expect(gameWinner([30, 29], c)).toBe(0);
  });

  it('rally point: winner scores and serves', () => {
    const m = newMatch(sys, 0);
    awardPoint(m, 1);
    expect(m.points).toEqual([0, 1]);
    expect(m.server).toBe(1);
  });

  it('a full match: 2 games to win, game winner serves first, ends change, decider switch at 8', () => {
    const m = newMatch(sys, 0);
    const g1 = play(m, '0'.repeat(15));
    expect(g1.at(-1)).toEqual(['point', 'game', 'switch-ends']);
    expect(m.games).toEqual([1, 0]);
    expect(m.points).toEqual([0, 0]);
    expect(m.server).toBe(0);

    play(m, '1'.repeat(15));
    expect(m.games).toEqual([1, 1]);
    expect(m.server).toBe(1);

    // Вирішальний гейм: зміна сторін, коли хтось набрав 8.
    const n = play(m, '1111111' + '1');
    expect(n.at(-1)).toContain('switch-ends');
    expect(n.slice(0, -1).some((x) => x.includes('switch-ends'))).toBe(false);
    // Повторно не міняються.
    const later = play(m, '0'.repeat(8));
    expect(later.some((x) => x.includes('switch-ends'))).toBe(false);

    const end = play(m, '1'.repeat(7));
    expect(end.at(-1)).toEqual(['point', 'game', 'match']);
    expect(m.winner).toBe(1);
    expect(m.history).toEqual([
      [15, 0],
      [0, 15],
      [8, 15],
    ]);
    expect(awardPoint(m, 0)).toEqual([]);
  });
});

describe('service courts', () => {
  it('serve from the right on even score, left on odd', () => {
    const m = newMatch(SCORING['3x15'], 0);
    expect(serveFromRight(m)).toBe(true);
    awardPoint(m, 0);
    expect(serveFromRight(m)).toBe(false);
  });

  it('P1 right court is +x, P2 right court is −x (they face each other)', () => {
    const p1 = serviceBox(1, true);
    const p2 = serviceBox(-1, true);
    expect(p1.xMin).toBe(0);
    expect(p1.yMin).toBe(COURT.shortServiceLine);
    expect(p2.xMax).toBe(0);
    expect(p2.yMax).toBe(-COURT.shortServiceLine);
  });

  it('receiving court is diagonal to the server', () => {
    const m = newMatch(SCORING['3x15'], 0);
    // P1 подає з правого (+x) → приймає P2 у своєму правому (−x).
    const b = receivingBox(m);
    expect(inBox(b, -1, -4)).toBe(true);
    expect(inBox(b, 1, -4)).toBe(false);
    expect(inBox(b, -1, -1)).toBe(false); // коротше лінії короткої подачі
    expect(inBox(b, -1, -6.6)).toBe(true); // в одиночці — до задньої лінії
  });
});

describe('judging a rally', () => {
  const m = newMatch(SCORING['3x15'], 0);
  it('shot landing in the opponent court wins the point', () => {
    expect(judgeRally(m, { kind: 'land', x: 1, y: -3, hitNet: false, hitter: 0, serve: false })).toEqual({ winner: 0, reason: 'in' });
  });
  it('out over the singles sideline loses it (doubles alley is out)', () => {
    expect(judgeRally(m, { kind: 'land', x: 2.8, y: -3, hitNet: false, hitter: 0, serve: false })).toEqual({ winner: 1, reason: 'out' });
  });
  it('line is in', () => {
    expect(judgeRally(m, { kind: 'land', x: COURT.singlesHalfWidth, y: -COURT.halfLength, hitNet: false, hitter: 0, serve: false }).winner).toBe(0);
  });
  it('into the net loses it', () => {
    expect(judgeRally(m, { kind: 'land', x: 0, y: 0.1, hitNet: true, hitter: 0, serve: false })).toEqual({ winner: 1, reason: 'net' });
  });
  it('serve into the wrong court is a fault', () => {
    expect(judgeRally(m, { kind: 'land', x: 1, y: -4, hitNet: false, hitter: 0, serve: true })).toEqual({ winner: 1, reason: 'serve-box' });
    expect(judgeRally(m, { kind: 'land', x: -1, y: -1.5, hitNet: false, hitter: 0, serve: true })).toEqual({ winner: 1, reason: 'serve-box' });
    expect(judgeRally(m, { kind: 'land', x: -1, y: -4, hitNet: false, hitter: 0, serve: true }).winner).toBe(0);
  });
  it('shuttle hitting a player loses the point for that player', () => {
    expect(judgeRally(m, { kind: 'body', hitBy: 1, hitter: 0 })).toEqual({ winner: 0, reason: 'body' });
  });
});

describe('serve without aim', () => {
  it('lands diagonally in the receiving court for both players, both courts, short and high', () => {
    for (const side of [1, -1] as Side[])
      for (const right of [true, false])
        for (const fam of ['soft', 'high'] as ShotFamily[]) {
          const w = new World();
          w.rand = () => 0.5;
          const i = side === 1 ? 0 : 1;
          const sp = serveSpot(side, right, false);
          w.players[i].pos = { ...sp };
          w.players[i].prevPos = { ...sp };
          const rp = serveSpot(-side as Side, right, true);
          w.players[1 - i].pos = { ...rp };
          w.players[1 - i].prevPos = { ...rp };
          w.giveServe(side);
          let land: { x: number; y: number } | null = null;
          for (let t = 0; t < 4 && !land; t += SIM_DT) {
            const inp = emptyInput();
            if (t < 0.25) {
              inp.shot[fam] = true;
              if (t < SIM_DT * 1.5) inp.shotPressed = fam;
            }
            const inputs: [PlayerInput | null, PlayerInput | null] = [null, null];
            inputs[i] = inp;
            w.step(inputs);
            for (const e of w.drainEvents()) if (e.type === 'land') land = e.pos;
          }
          expect(land, `${side} ${right} ${fam}`).not.toBeNull();
          expect(inBox(serviceBox(-side as Side, right), land!.x, land!.y), `${side} ${right} ${fam}`).toBe(true);
        }
  });
});
