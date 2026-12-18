import type { Point3 } from './model';

export type ShuttlePose = {
  corkTip: Point3;
  tailDirection: Point3;
  opacity: number;
  phase: 'incoming' | 'contact' | 'outgoing';
};

export function sampleShuttle(timeSinceContact: number, contact: Point3): ShuttlePose | null {
  const approach = 750;
  const departure = 530;
  if (timeSinceContact <= -approach || timeSinceContact >= departure) return null;

  const incoming = timeSinceContact < 0;
  const travel = incoming
    ? 0.96 * (-timeSinceContact / approach) ** 1.15
    : 1.28 * (1 - Math.exp(-timeSinceContact / 260));
  const turn = Math.min(1, Math.max(0, timeSinceContact / 105));
  const flip = Math.PI * turn * turn * (3 - 2 * turn);
  return {
    corkTip: [contact[0], contact[1], contact[2] + travel],
    tailDirection: [0, Math.sin(flip), Math.cos(flip)],
    opacity: Math.min(1, (approach + timeSinceContact) / 85, (departure - timeSinceContact) / 150),
    phase: incoming ? 'incoming' : timeSinceContact === 0 ? 'contact' : 'outgoing',
  };
}
