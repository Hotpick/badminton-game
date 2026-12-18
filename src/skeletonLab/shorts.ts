import { standingSkeleton, type Point3 } from './model';

type Face = { points: Point3[]; color: string };
export const waistbandHeight = 0.078;
const outerSteps = 8;
const inseamSteps = 4;

function subtract([x, y, z]: Point3, [a, b, c]: Point3): Point3 {
  return [x - a, y - b, z - c];
}

function cross([x, y, z]: Point3, [a, b, c]: Point3): Point3 {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

function unit([x, y, z]: Point3): Point3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

export function shortsFaces(): Face[] {
  const { pelvis, thighs } = standingSkeleton;
  const [px, py, pz] = pelvis.position;
  const [left, right] = thighs;
  const [acrossX, , acrossZ] = unit(subtract(right.hip.position, left.hip.position));
  const faces: Face[] = [];

  function hipPoint(x: number, y: number, z: number): Point3 {
    return [px + acrossX * x - acrossZ * z, py + y, pz + acrossZ * x + acrossX * z];
  }

  function addFace(points: Point3[], lightness: number): void {
    const [nx, ny, nz] = unit(cross(subtract(points[1], points[0]), subtract(points[2], points[0])));
    const shade = Math.round(8 * (-nx * 0.42 + ny * 0.63 + nz * 0.65));
    faces.push({ points, color: `hsl(215 43% ${lightness + shade}%)` });
  }

  const waistband = Array.from({ length: 2 * outerSteps }, (_, index) => {
    const angle = Math.PI * index / outerSteps;
    return hipPoint(0.164 * Math.sin(angle), waistbandHeight, 0.101 * Math.cos(angle));
  });
  addFace(waistband, 22);

  for (const { side, hip, knee } of thighs) {
    const thigh = subtract(knee.position, hip.position);
    const legAxis = unit(thigh);
    const front = unit(cross(legAxis, [acrossX, 0, acrossZ]));
    const lateral = cross(front, legAxis);
    const [hx, hy, hz] = hip.position;
    const seat: Point3[] = [];
    const hem: Point3[] = [];
    const trim: Point3[] = [];

    for (let index = 0; index < outerSteps + inseamSteps; index++) {
      if (index <= outerSteps) {
        const angle = Math.PI * index / outerSteps;
        seat.push(hipPoint(side * 0.192 * Math.sin(angle), 0.031, 0.119 * Math.cos(angle)));
      } else {
        // Both leg panels meet at the same curved inseam beneath the pelvis.
        const t = (index - outerSteps) / inseamSteps;
        seat.push(hipPoint(0, 0.031 - 0.188 * Math.sin(Math.PI * t), 0.119 * (2 * t - 1)));
      }

      const degrees = index <= outerSteps ? -33 + 246 * index / outerSteps
        : 213 + 114 * (index - outerSteps) / inseamSteps;
      const theta = degrees * Math.PI / 180;
      const x = side * 0.087 * Math.sin(theta);
      const z = 0.081 * Math.cos(theta);
      const rim: Point3 = [
        hx + 0.75 * thigh[0] + x * lateral[0] + z * front[0],
        hy + 0.75 * thigh[1] + x * lateral[1] + z * front[1],
        hz + 0.75 * thigh[2] + x * lateral[2] + z * front[2],
      ];
      hem.push(rim);
      trim.push(subtract(rim, [0.017 * legAxis[0], 0.017 * legAxis[1], 0.017 * legAxis[2]]));
    }

    const waist = Array.from({ length: outerSteps + 1 }, (_, index) =>
      waistband[(side * index + waistband.length) % waistband.length]);
    function join(top: Point3[], bottom: Point3[], count: number, lightness: number): void {
      for (let index = 0; index < count; index++) {
        const next = (index + 1) % bottom.length;
        const panel = [top[index], bottom[index], bottom[next], top[next]];
        addFace(side === 1 ? panel : panel.reverse(), lightness);
      }
    }
    join(waist, seat, outerSteps, 25);
    join(seat, trim, seat.length, 37);
    join(trim, hem, hem.length, 28);
    addFace(side === 1 ? hem.reverse() : hem, 16);
  }

  return faces;
}
