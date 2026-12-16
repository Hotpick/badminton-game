import { expect, it } from 'vitest';
import { AI_LEVELS, AiPlayer, type AiLevelId } from '../ai/aiPlayer';
import { seeded } from '../ai/sim.testutil';
import { SIM_DT } from '../sim/constants';
import type { Side } from '../sim/player';
import { serveSpot, serviceBox } from '../sim/rules';
import type { ShotType } from '../sim/shots';
import { v3, type Vec3 } from '../sim/vec3';
import { World } from '../sim/world';
import { AthletePose, type Pose } from './athletePose';

const d = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const L = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const angle = (a: Vec3, b: Vec3) =>
  (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (L(a) * L(b) || 1)))) * 180) / Math.PI;

// Справжні розіграші AI проти AI, кадр за кадром на 120 Гц (alpha 0.5 і 1),
// як у PlayerView: перевіряємо, що тіло не смикається між кадрами.
it('keeps legs and pelvis continuous through real AI rallies', () => {
  const max: Record<string, { v: number; at: string }> = {};
  const rec = (k: string, v: number, at: string) => {
    expect(Number.isFinite(v), k + ' ' + at).toBe(true);
    if (!max[k] || v > max[k].v) max[k] = { v, at };
  };
  const levels: AiLevelId[] = ['easy', 'medium', 'hard'];
  for (let seed = 1; seed <= 36; seed++) {
    const w = new World();
    w.rand = seeded(seed * 7 + 1);
    const ais = [
      new AiPlayer(w, 1, AI_LEVELS[levels[seed % 3]], seeded(seed * 13 + 2)),
      new AiPlayer(w, -1, AI_LEVELS[levels[Math.floor(seed / 3) % 3]], seeded(seed * 17 + 3)),
    ];
    const server: Side = seed % 2 ? 1 : -1;
    const right = seed % 4 < 2;
    for (const i of [0, 1]) {
      const side = w.players[i].side;
      const spot = serveSpot(side, right, side !== server);
      Object.assign(w.players[i], { pos: { ...spot }, prevPos: { ...spot } });
      w.confine[i] = serviceBox(side, right);
    }
    w.giveServe(server);
    const models = [new AthletePose(), new AthletePose()];
    const hits: ({ point: Vec3; shot: ShotType; forehand: boolean; at: number; first?: number } | null)[] = [null, null];
    const reacts: ({ won: boolean; at: number } | null)[] = [null, null];
    const last: (Pose | null)[] = [null, null];
    let ended = -1;
    for (let t = 0; t < 40; t += SIM_DT) {
      const inputs: [ReturnType<AiPlayer["poll"]>, ReturnType<AiPlayer["poll"]>] = [ais[0].poll(), ais[1].poll()];
      if (ended >= 0)
        for (const i of inputs) Object.assign(i, { shotPressed: null, move: { x: 0, y: 0 }, explosive: false, explosivePressed: false, lungePressed: false });
      w.step(inputs);
      for (const e of w.drainEvents()) {
        if (e.type === 'contact') {
          const i = e.side === 1 ? 0 : 1;
          const p = w.players[i];
          w.confine = [null, null];
          hits[i] = { point: { ...e.contact }, shot: e.shot, forehand: p.swing?.forehand ?? true, at: p.time };
        } else if ((e.type === 'land' || e.type === 'body') && ended < 0) {
          ended = t;
          const winner: Side = e.type === 'body' ? (-e.side as Side) : e.in ? (e.lastHitter ?? 1) : (-(e.lastHitter ?? 1) as Side);
          for (const i of [0, 1]) reacts[i] = { won: w.players[i].side === winner, at: w.players[i].time };
        }
      }
      if (ended >= 0 && t - ended > 1.8) break;
      for (const alpha of [0.5, 1])
        for (const i of [0, 1]) {
          const p = w.players[i];
          const now = p.time + (alpha - 1) * SIM_DT;
          let h = hits[i];
          if (h && now - h.at > 0.45) h = hits[i] = null;
          if (h) h.first ??= now;
          const hit = h ? { ...h, age: h.first === now ? 0 : Math.max(0, now - h.at) } : null;
          const r = reacts[i];
          const q = models[i].sample(p, alpha, w.shuttle.pos, w.server === p.side, hit, r ? { won: r.won, age: Math.max(0, now - r.at) } : null);
          const at = `seed ${seed} side ${p.side} t ${t.toFixed(3)} ${p.mode}@${p.modeTime.toFixed(3)}`;
          const prev = last[i];
          for (const leg of ['L', 'R'] as const) {
            const thigh = d(q[`knee${leg}`], q[`hip${leg}`]);
            const shin = d(q[`foot${leg}`], q[`knee${leg}`]);
            rec('legLength', Math.max(Math.abs(L(thigh) - 0.47), Math.abs(L(shin) - 0.5)), at);
            rec('footBelowFloor', -q[`foot${leg}`].z, at);
            if (prev) {
              rec('thigh', angle(d(prev[`knee${leg}`], prev[`hip${leg}`]), thigh), at);
              rec('shin', angle(d(prev[`foot${leg}`], prev[`knee${leg}`]), shin), at);
              if (q[`foot${leg}`].z < 1e-6 && prev[`foot${leg}`].z < 1e-6)
                rec('footSlide', L(d(q[`foot${leg}`], prev[`foot${leg}`])), at);
            }
          }
          if (prev) rec('pelvis', L(d(q.hipL, prev.hipL)), at);
          last[i] = q;
        }
    }
  }
  // Межі за один кадр 120 Гц. До виправлення відставала стопа на старті
  // випаду підтягувалася ривком: таз підскакував на 17 см, стегно — на 20°.
  const limits = { legLength: 1e-5, footBelowFloor: 1e-9, footSlide: 0.01, pelvis: 0.09, thigh: 16, shin: 14 };
  for (const [key, limit] of Object.entries(limits))
    expect(max[key].v, `${key} at ${max[key].at}`).toBeLessThan(limit);
}, 60000);
