import { describe, test } from 'vitest';
import { AI_LEVELS, AiLevelId, AiPlayer } from '../ai/aiPlayer';
import { playRally, seeded } from '../ai/sim.testutil';
import { emptyInput } from '../input/types';
import { SIM_DT, netHeightAt } from './constants';
import { inReach } from './player';
import { serveSpot } from './rules';
import { predictFlight, solveForApex } from './trajectory';
import { World } from './world';

/**
 * Court-positioning audit (see docs/specs/S001-court-positioning.md). Prints numbers, asserts nothing.
 * Skipped in `npm test`; run with:
 *   POSITIONING_AUDIT=1 npx vitest run src/sim/positioning.audit.test.ts --silent=false
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const enabled = !!env.POSITIONING_AUDIT;
/** Rallies per level matchup (AUDIT_RALLIES, default 120). */
const MATCHUP_RALLIES = Number(env.AUDIT_RALLIES ?? 120);

interface HighShot { name: string; from: { x: number; y: number; z: number }; apex: number }
const HIGH_SHOTS: HighShot[] = [
  { name: 'lift from net (apex 6.0)', from: { x: 0, y: -0.8, z: 0.6 }, apex: 6.0 },
  { name: 'att. lift from net (3.7)', from: { x: 0, y: -0.8, z: 0.6 }, apex: 3.7 },
  { name: 'clear from rear (7.8)', from: { x: 0, y: -5.6, z: 2.6 }, apex: 7.8 },
  { name: 'att. clear from mid (4.5)', from: { x: 0, y: -3.8, z: 2.5 }, apex: 4.5 },
];

/** P1 starts at `start`, reacts after `react` s and runs at full stick towards the rear corner. */
function rearReach(shot: HighShot, start: { x: number; y: number }, react: number): string {
  const target = { x: 2.2, y: 6.2 };
  const w = new World();
  const p = w.players[0];
  p.pos = { ...start };
  const sol = solveForApex(shot.from, target, shot.apex)!;
  w.launch(shot.from, sol.vel, -1);
  const flight = predictFlight(shot.from, sol.vel, false).flightTime;
  const goal = { x: target.x * 0.85, y: target.y - 0.6 };
  let firstOver: number | null = null;
  let lastOver: number | null = null;
  for (let t = 0; t < 4; t += SIM_DT) {
    const inp = emptyInput();
    const d = Math.hypot(goal.x - p.pos.x, goal.y - p.pos.y);
    if (t >= react && d > 0.1) inp.move = { x: (goal.x - p.pos.x) / d, y: (goal.y - p.pos.y) / d };
    w.step([inp, null]);
    const s = w.shuttle;
    if (s.phase !== 'flight') break;
    // Only the rear part of the flight counts (ignore the shuttle passing the player near the net).
    if (s.pos.y > 3 && inReach(p, s.pos) && s.pos.z - p.z >= 2.0) {
      firstOver ??= t;
      lastOver = t;
    }
  }
  const f = (v: number | null) => (v === null ? ' — ' : v.toFixed(2));
  return `${shot.name.padEnd(27)} start y=${start.y.toFixed(1)} | flight ${flight.toFixed(2)} s | overhead reach ${f(firstOver)}–${f(lastOver)} s`;
}

interface ContactRow { incoming: string; fromFront: boolean; wait: number; run: number; q: number; pe: number; z: number; lunge: boolean; ready: number; downgraded: boolean; shot: string }

/** AI vs AI rallies; one row per contact. `wait` = time the hitter already stood within 0.4 m of the contact spot. */
function contactRows(a: AiLevelId, b: AiLevelId, n: number): ContactRow[] {
  const rows: ContactRow[] = [];
  for (let seed = 1; seed <= n; seed++) {
    const w = new World();
    w.rand = seeded(seed * 7 + 1);
    const ais = [new AiPlayer(w, 1, AI_LEVELS[a], seeded(seed * 13 + 2)), new AiPlayer(w, -1, AI_LEVELS[b], seeded(seed * 17 + 3))];
    w.players[0].pos = { ...serveSpot(1, true, false) };
    w.players[1].pos = { ...serveSpot(-1, true, true) };
    w.giveServe(1);
    const trail: { x: number; y: number }[][] = [[], []];
    const posAtOppHit = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    const runSince = [0, 0];
    let lastShot = 'serve';
    let ended = false;
    for (let t = 0; t < 60 && !ended; t += SIM_DT) {
      w.step([ais[0].poll(), ais[1].poll()]);
      for (let i = 0; i < 2; i++) {
        const p = w.players[i];
        trail[i].push({ ...p.pos });
        if (trail[i].length > 600) trail[i].shift();
        runSince[i] += Math.hypot(p.pos.x - p.prevPos.x, p.pos.y - p.prevPos.y);
      }
      for (const e of w.drainEvents()) {
        if (e.type === 'land') ended = true;
        if (e.type !== 'contact') continue;
        const i = e.side === 1 ? 0 : 1;
        const p = w.players[i];
        const tr = trail[i];
        let k = tr.length - 1;
        while (k > 0 && Math.hypot(tr[k].x - p.pos.x, tr[k].y - p.pos.y) < 0.4) k--;
        rows.push({
          incoming: lastShot,
          fromFront: Math.abs(posAtOppHit[i].y) < 2.3,
          wait: (tr.length - 1 - k) * SIM_DT,
          run: runSince[i],
          q: e.quality,
          pe: e.positionError,
          z: e.contact.z - p.z,
          lunge: p.mode === 'lunge' || p.mode === 'recover',
          ready: e.readiness,
          downgraded: e.intended !== e.shot,
          shot: e.shot,
        });
        lastShot = e.shot;
        const o = 1 - i;
        posAtOppHit[o] = { ...w.players[o].pos };
        runSince[o] = 0;
      }
    }
  }
  return rows;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct2 = <T,>(rows: T[], f: (r: T) => boolean) => `${Math.round((100 * rows.filter(f).length) / Math.max(1, rows.length))}%`;
const pct = (rows: ContactRow[], f: (r: ContactRow) => boolean) => `${Math.round((100 * rows.filter(f).length) / rows.length)}%`;

describe.runIf(enabled)('court positioning audit', () => {
  test('rear-court reach from the net vs from the base', () => {
    const out: string[] = [];
    for (const shot of HIGH_SHOTS) for (const start of [{ x: -1.2, y: 1.0 }, { x: 0, y: 3.6 }]) out.push(rearReach(shot, start, 0.2));
    console.log(out.join('\n'));
  });

  test('waiting time and contact quality by incoming shot', () => {
    for (const [a, b] of [['medium', 'medium'], ['hard', 'hard']] as [AiLevelId, AiLevelId][]) {
      const rows = contactRows(a, b, 80);
      const groups = new Map<string, ContactRow[]>();
      for (const r of rows) {
        const key = `${r.incoming}${r.fromFront ? ' (receiver in front)' : ''}`;
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      const line = (k: string, g: ContactRow[]) =>
        `${k.padEnd(34)} n=${String(g.length).padStart(4)}  wait ${median(g.map((r) => r.wait)).toFixed(2)} s  rushed ${pct(g, (r) => r.wait < 0.1)}  run ${mean(g.map((r) => r.run)).toFixed(1)} m  q ${mean(g.map((r) => r.q)).toFixed(2)}  posErr ${mean(g.map((r) => r.pe)).toFixed(2)}  overhead ${pct(g, (r) => r.z >= 2)}  lunge ${pct(g, (r) => r.lunge)}  late ${pct(g, (r) => r.ready < 0.8)}  rushed ${pct(g, (r) => r.ready < 0.4)}`;
      const out = [`== ${a} vs ${b}: ${rows.length} contacts`, line('ALL', rows)];
      for (const [k, g] of [...groups.entries()].sort((x, y) => y[1].length - x[1].length)) if (g.length >= 15) out.push(line(k, g));
      const smashes = rows.filter((r) => r.shot.startsWith('smash'));
      out.push(`downgraded shots ${pct(rows, (r) => r.downgraded)}; smashes ${pct(rows, (r) => r.shot.startsWith('smash'))} of contacts`);
      out.push(`(${smashes.length} smashes)`);
      console.log(out.join('\n'));
    }
  }, 60000);

  test('front-court height ladder: what happens by contact height relative to the tape', () => {
    const bands: [string, number, number][] = [
      ['≥ tape+0.2', 0.2, 9],
      ['tape..+0.2', 0, 0.2],
      ['tape−0.4..tape', -0.4, 0],
      ['0.3 m..tape−0.4', -9, -0.4],
    ];
    for (const lvl of ['medium', 'hard'] as AiLevelId[]) {
      type Row = { rel: number; z: number; shot: string; q: number; won: boolean; punished: boolean };
      const rows: Row[] = [];
      for (let seed = 1; seed <= 150; seed++) {
        const w = new World();
        w.rand = seeded(seed * 7 + 1);
        const ais = [new AiPlayer(w, 1, AI_LEVELS[lvl], seeded(seed * 13 + 2)), new AiPlayer(w, -1, AI_LEVELS[lvl], seeded(seed * 17 + 3))];
        w.players[0].pos = { ...serveSpot(1, true, false) };
        w.players[1].pos = { ...serveSpot(-1, true, true) };
        w.giveServe(1);
        const rally: (Row & { side: number })[] = [];
        for (let t = 0; t < 60; t += SIM_DT) {
          w.step([ais[0].poll(), ais[1].poll()]);
          let winner = 0;
          for (const e of w.drainEvents()) {
            if (e.type === 'contact') {
              const prev = rally[rally.length - 1];
              if (prev) prev.punished = e.shot === 'net-kill' || e.shot.startsWith('smash');
              rally.push({ side: e.side, rel: e.contact.z - netHeightAt(e.contact.x), z: e.contact.z, shot: e.shot, q: e.quality, won: false, punished: false, front: Math.abs(e.contact.y) < 2.3 } as Row & { side: number; front: boolean });
            } else if (e.type === 'land') winner = e.in ? (e.lastHitter ?? 1) : -(e.lastHitter ?? 1);
          }
          if (winner) {
            for (const r of rally as (Row & { side: number; front: boolean })[]) if (r.front) rows.push({ ...r, won: r.side === winner });
            break;
          }
        }
      }
      const out = [`== ${lvl} vs ${lvl}: ${rows.length} front-court contacts (serves excluded only by height)`];
      for (const [name, lo, hi] of bands) {
        const g = rows.filter((r) => r.rel >= lo && r.rel < hi && r.z >= 0.3);
        if (!g.length) continue;
        const shots = new Map<string, number>();
        for (const r of g) shots.set(r.shot, (shots.get(r.shot) ?? 0) + 1);
        const top = [...shots.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${Math.round((100 * n) / g.length)}%`).join(', ');
        out.push(`${name.padEnd(17)} n=${String(g.length).padStart(4)}  won ${pct2(g, (r) => r.won)}  punished ${pct2(g, (r) => r.punished)}  q ${mean(g.map((r) => r.q)).toFixed(2)} | ${top}`);
      }
      const ns = rows.filter((r) => r.shot === 'net-shot' || r.shot === 'cross-net');
      for (const [name, lo, hi] of [['net shot z ≥ 1.2', 1.2, 9], ['net shot 0.9–1.2', 0.9, 1.2], ['net shot 0.6–0.9', 0.6, 0.9], ['net shot < 0.6', 0, 0.6]] as [string, number, number][]) {
        const g = ns.filter((r) => r.z >= lo && r.z < hi);
        if (g.length) out.push(`${name.padEnd(17)} n=${String(g.length).padStart(4)}  won ${pct2(g, (r) => r.won)}  punished ${pct2(g, (r) => r.punished)}`);
      }
      const low = rows.filter((r) => r.z < 0.3);
      if (low.length) out.push(`below 0.3 m        n=${String(low.length).padStart(4)}  won ${pct2(low, (r) => r.won)}  q ${mean(low.map((r) => r.q)).toFixed(2)}`);
      console.log(out.join('\n'));
    }
  }, 120000);

  test('level matchups (wins of the first level)', () => {
    const out: string[] = [];
    for (const [a, b] of [['medium', 'easy'], ['hard', 'easy'], ['hard', 'medium']] as [AiLevelId, AiLevelId][]) {
      let wins = 0;
      let shots = 0;
      for (let seed = 1; seed <= MATCHUP_RALLIES; seed++) {
        const r = playRally(a, b, seed, seed % 2 ? 1 : -1);
        if (r.winner === 1) wins++;
        shots += r.shots;
      }
      out.push(`${a} vs ${b}: ${wins}/${MATCHUP_RALLIES}, ${(shots / MATCHUP_RALLIES).toFixed(1)} shots per rally`);
    }
    console.log(out.join('\n'));
  }, 600000);
});
