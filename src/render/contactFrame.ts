import type { Vec3 } from '../sim/vec3';

const CATCH_UP_SECONDS = 0.04;

/** Align the first displayed cork position with the racket and fade out the visual offset. */
export function contactFramePosition(
  pos: Vec3, contact: Vec3, firstSample: Vec3, age: number,
): Vec3 {
  if (age <= 0) return contact;
  if (age >= CATCH_UP_SECONDS) return pos;
  const t = age / CATCH_UP_SECONDS;
  const remaining = 1 - t * t * (3 - 2 * t);
  return {
    x: pos.x + (contact.x - firstSample.x) * remaining,
    y: pos.y + (contact.y - firstSample.y) * remaining,
    z: pos.z + (contact.z - firstSample.z) * remaining,
  };
}
