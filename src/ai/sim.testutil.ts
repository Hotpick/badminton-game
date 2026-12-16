import { SIM_DT } from '../sim/constants';
import type { Side } from '../sim/player';
import { serveSpot } from '../sim/rules';
import { World } from '../sim/world';
import { AI_LEVELS, AiLevelId, AiPlayer } from './aiPlayer';

/** Детермінований генератор (mulberry32). */
export function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RallyResult {
  winner: Side;
  shots: number;
  reason: 'in' | 'out' | 'net' | 'body' | 'timeout';
  timings: string[];
  types: string[];
}

/** Один розіграш AI проти AI (без перевірки поля подачі — лише рух волана). */
export function playRally(a: AiLevelId, b: AiLevelId, seed: number, server: Side = 1): RallyResult {
  const w = new World();
  w.rand = seeded(seed * 7 + 1);
  const p1 = new AiPlayer(w, 1, AI_LEVELS[a], seeded(seed * 13 + 2));
  const p2 = new AiPlayer(w, -1, AI_LEVELS[b], seeded(seed * 17 + 3));
  const right = true;
  const si = server === 1 ? 0 : 1;
  w.players[si].pos = { ...serveSpot(server, right, false) };
  w.players[1 - si].pos = { ...serveSpot(-server as Side, right, true) };
  w.giveServe(server);
  let shots = 0;
  const timings: string[] = [];
  const types: string[] = [];
  for (let t = 0; t < 60; t += SIM_DT) {
    w.step([p1.poll(), p2.poll()]);
    for (const e of w.drainEvents()) {
      if (e.type === 'contact') {
        shots++;
        timings.push(e.timing);
        types.push(e.shot);
      } else if (e.type === 'land') {
        const hitter = e.lastHitter ?? 1;
        return { winner: e.in ? hitter : (-hitter as Side), shots, reason: e.in ? 'in' : e.hitNet ? 'net' : 'out', timings, types };
      } else if (e.type === 'body') {
        return { winner: (-e.side) as Side, shots, reason: 'body', timings, types };
      }
    }
  }
  return { winner: 1, shots, reason: 'timeout', timings, types };
}
