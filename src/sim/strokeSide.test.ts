import { describe, expect, it } from 'vitest';
import { emptyInput, type PlayerInput } from '../input/types';
import { startLunge, type Side } from './player';
import { SIDE, newSwing, strokeSide } from './swing';
import { v3 } from './vec3';
import { World } from './world';

// S009/E1: стійка сторона удару (docs/specs/S009-stroke-side.md).

const holding = (): PlayerInput => ({ ...emptyInput(), shot: { ...emptyInput().shot, high: true } });
const inputsFor = (side: Side, input: PlayerInput): [PlayerInput, PlayerInput] =>
  side === 1 ? [input, emptyInput()] : [emptyInput(), input];

/**
 * Високий волан, що прилітає над гравцем на 3.5 м від сітки; `right` — зсув праворуч від тіла
 * (у локальних координатах гравця). Траєкторія без x-швидкості: зсув однаковий на всьому польоті.
 */
function overhead(side: Side, right: number) {
  const w = new World();
  const p = w.playerOf(side);
  p.pos = { x: 0, y: 3.5 * side };
  w.launch(v3(right * side, 1 * side, 3.2), v3(0, 5 * side, 1.5), -side as Side);
  p.swing = newSwing('high', w.time);
  return { w, p };
}

describe('S009 stroke side', () => {
  it.each([1, -1] as const)('S009-I1: side comes from the player\'s local frame, mirrored for both halves (side %s)', (side) => {
    for (const [right, forehand] of [[0.4, true], [-0.5, false]] as const) {
      const { w, p } = overhead(side, right);
      w.step(inputsFor(side, holding()));
      expect(p.swing?.stroke).toBe('overhead');
      expect(p.swing?.forehand).toBe(forehand);
    }
  });

  it.each([1, -1] as const)('S009-I2: an overhead side is locked after the release, through the contact (side %s)', (side) => {
    const { w, p } = overhead(side, 0);
    w.step(inputsFor(side, holding()));
    expect(p.swing?.forehand).toBe(true);
    // Відпуск, потім волан опиняється далеко ліворуч від тіла.
    while (w.idealSwingTime(p)! - w.time > 0.12) w.step(inputsFor(side, holding()));
    w.step(inputsFor(side, emptyInput()));
    expect(p.swing?.swingAt).not.toBeNull();
    p.pos.x = 0.6 * side;
    let contact = false;
    for (let k = 0; k < 40 && !contact; k++) {
      w.step(inputsFor(side, emptyInput()));
      contact = w.drainEvents().some((e) => e.type === 'contact');
      expect(p.swing?.forehand).toBe(true);
    }
    expect(contact).toBe(true);
  });

  it.each([1, -1] as const)('S009-I2: an overhead side is locked SIDE.lockBefore ahead of the best point, but not earlier (side %s)', (side) => {
    // Рано: перехід ліворуч ще змінює сторону.
    const early = overhead(side, 0);
    early.w.step(inputsFor(side, holding()));
    expect(early.w.idealSwingTime(early.p)! - early.w.time).toBeGreaterThan(SIDE.lockBefore + 0.05);
    early.p.pos.x = 0.6 * side;
    early.w.step(inputsFor(side, holding()));
    expect(early.p.swing?.forehand).toBe(false);

    // Пізно: той самий перехід уже нічого не змінює.
    const late = overhead(side, 0);
    late.w.step(inputsFor(side, holding()));
    while (late.w.idealSwingTime(late.p)! - late.w.time > SIDE.lockBefore - 0.03) late.w.step(inputsFor(side, holding()));
    expect(late.p.swing?.phase).toBe('charge');
    late.p.pos.x = 0.6 * side;
    late.w.step(inputsFor(side, holding()));
    expect(late.p.swing?.forehand).toBe(true);
  });

  it.each([1, -1] as const)('S009-I2: the side chosen at the start of a lunge holds through it (side %s)', (side) => {
    for (const prepared of [true, false]) {
      const w = new World();
      const p = w.playerOf(side);
      p.pos = { x: 0, y: 3.0 * side };
      // Волан повільно йде вгору перед гравцем: увесь випад він у досяжності.
      w.launch(v3(0, 2.4 * side, 1.3), v3(0, 0.2 * side, 1.5), -side as Side);
      p.swing = { ...newSwing('soft', w.time), forehand: prepared, sided: true };
      startLunge(p, { x: 0, y: -side });
      for (const x of [-0.6, 0.6, -0.6, 0.6]) {
        p.pos.x = x * side;
        w.step(inputsFor(side, { ...holding(), shot: { ...holding().shot, high: false, soft: true } }));
        expect(p.mode).toBe('lunge');
        expect(p.swing?.forehand).toBe(prepared);
      }
    }
  });

  it.each([1, -1] as const)('S009-I2: a side contact changes the side only beyond the dead zone (side %s)', (side) => {
    for (const [right, prepared, expected] of [[0.03, false, false], [-0.03, true, true], [0.08, false, true], [-0.08, true, false]] as const) {
      const w = new World();
      const p = w.playerOf(side);
      p.pos = { x: 0, y: 3.2 * side };
      p.swing = { ...newSwing('flat'), phase: 'swing', forehand: prepared, sided: true };
      w.launch(v3(right * side, 2.65 * side, 1.5), v3(0, 8 * side, 0), -side as Side);
      w.step([null, null]);
      expect(w.drainEvents().some((e) => e.type === 'contact')).toBe(true);
      expect(p.swing?.forehand).toBe(expected);
    }
  });

  it('S009-I3: a contact point wobbling inside the dead zone never flips the side', () => {
    for (const stroke of ['overhead', 'side', 'under'] as const) {
      const edge = stroke === 'side' ? 0 : SIDE.overheadEdge;
      for (const start of [true, false]) {
        let side = start;
        let flips = 0;
        for (let k = 0; k < 200; k++) {
          const next = strokeSide(stroke, edge + 0.049 * Math.sin(k * 0.7), side);
          if (next !== side) flips++;
          side = next;
        }
        expect(flips, `${stroke} from ${start}`).toBe(0);
        // Вихід за мертву зону — рівно одне перемикання.
        const out = start ? edge - SIDE.dead - 0.01 : edge + SIDE.dead + 0.01;
        expect(strokeSide(stroke, out, side)).toBe(!start);
      }
    }
  });

  it('S009-I4: overhead on the racket side is always chosen as forehand', () => {
    for (let right = 0.001; right <= 1.4; right += 0.05) {
      expect(strokeSide('overhead', right, false)).toBe(true);
      expect(strokeSide('overhead', right, true)).toBe(true);
    }
    for (const side of [1, -1] as const) {
      const { w, p } = overhead(side, 0.3);
      p.swing = { ...newSwing('high', w.time), forehand: false, sided: true };
      w.step(inputsFor(side, holding()));
      expect(p.swing?.forehand).toBe(true);
    }
  });

  it.each([1, -1] as const)('S009-I8: the prepared side does not change the reach (side %s)', (side) => {
    for (const [right, z] of [[-0.6, 2.4], [0.6, 2.4], [-0.9, 1.4], [0.9, 1.4], [-0.5, 0.6], [0.5, 0.6]] as const) {
      const outcomes = [true, false].map((prepared) => {
        const w = new World();
        const p = w.playerOf(side);
        p.pos = { x: 0, y: 3.5 * side };
        p.swing = { ...newSwing('high'), phase: 'swing', forehand: prepared, sided: true };
        w.launch(v3(right * side, 3.3 * side, z), v3(0, 2 * side, 0), -side as Side);
        w.step([null, null]);
        const hit = w.drainEvents().find((e) => e.type === 'contact');
        return hit?.type === 'contact' ? `${hit.shot} ${hit.contact.x.toFixed(3)} ${hit.contact.z.toFixed(3)}` : 'none';
      });
      expect(outcomes[0], `right ${right}, z ${z}`).not.toBe('none');
      expect(outcomes[0]).toBe(outcomes[1]);
    }
  });
});
