import { describe, expect, it } from 'vitest';
import { buildClip, FRAME_RATE, type Animation } from '../characterLab/clips';
import { type Vec3, len, v3 } from '../sim/vec3';

// Character Lab clips at 60 fps, same as the recorded motion reports. Contact is frame 24.
const CONTACT = 24;
const GROUND = 0.002;
const sub = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);
const degrees = (a: Vec3, b: Vec3) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))) * 180) / Math.PI;
const clips = new Map<Animation, ReturnType<typeof buildClip>>();
const clip = (name: Animation) => clips.get(name) ?? clips.set(name, buildClip(name)).get(name)!;
const rimSpeed = (name: Animation, i: number) => {
  const f = clip(name);
  return len(sub(f[i].pose.racketHead, f[i - 1].pose.racketHead)) * FRAME_RATE;
};

describe('stroke timing', () => {
  it.each(['clear', 'smash', 'jump-smash'] as const)('%s: the rim is fastest at contact, not a frame before', (name) => {
    const atContact = rimSpeed(name, CONTACT);
    for (let i = CONTACT - 8; i < CONTACT; i++) expect(rimSpeed(name, i), `frame ${i}`).toBeLessThanOrEqual(atContact + 0.5);
    expect(atContact).toBeGreaterThan(30);
  });

  it('short serve is a steady pendulum through contact', () => {
    const atContact = rimSpeed('serve', CONTACT);
    expect(atContact).toBeGreaterThan(3.5);
    expect(atContact).toBeLessThan(8);
    for (let i = CONTACT - 3; i <= CONTACT + 2; i++) expect(rimSpeed('serve', i), `frame ${i}`).toBeLessThan(10);
  });

  it('backhand: the racket turns into contact without a large one-frame snap', () => {
    const f = clip('backhand');
    const shaft = (i: number) => sub(f[i].pose.racketHead, f[i].pose.handR);
    for (let i = CONTACT - 6; i <= CONTACT; i++) expect(degrees(shaft(i - 1), shaft(i)), `frame ${i}`).toBeLessThan(60);
  });

  it('net shot: a short follow-through with the racket kept up, no swing after the touch', () => {
    // Was 11–14 m/s: the racket dropped to horizontal after contact and swung back up into the stance.
    const f = clip('net-shot');
    for (let i = CONTACT + 1; i < f.length; i++) expect(rimSpeed('net-shot', i), `frame ${i}`).toBeLessThan(6);
    for (let i = CONTACT; i < f.length; i++) expect(f[i].pose.racketHead.z, `frame ${i}`).toBeGreaterThan(f[i].pose.handR.z);
  });
});

describe('footwork', () => {
  it.each(['lunge', 'forward-lunge', 'side-lunge', 'net-shot'] as const)('%s: the lead heel plants without skidding', (name) => {
    const f = clip(name);
    const travel = (k: 'footL' | 'footR') => flat(f[0].pose[k], f[f.length - 1].pose[k]);
    const lead = travel('footR') >= travel('footL') ? 'footR' : 'footL';
    // Touchdown after the longest airborne run of the lead foot, then sum its slide while it stays down.
    let best = [0, 0], run = 0;
    f.forEach(({ pose }, i) => {
      run = pose[lead].z > GROUND ? run + 1 : 0;
      if (run > best[1]) best = [i + 1, run];
    });
    let skid = 0;
    for (let i = best[0] + 1; i < f.length && f[i].pose[lead].z <= GROUND; i++) skid += flat(f[i].pose[lead], f[i - 1].pose[lead]);
    expect(skid).toBeLessThan(0.005);
    const knee = Math.min(...f.map(({ pose }) => degrees(sub(pose.hipR, pose.kneeR), sub(pose.footR, pose.kneeR))));
    expect(knee).toBeGreaterThan(78);
  });

  it('deep retreat uses crossover steps without the legs passing through each other', () => {
    const f = clip('retreat');
    let crossed = 0, slide = 0, gap = Infinity;
    for (let i = 0; i < f.length; i++) {
      const q = f[i].pose;
      const hipAxis = sub(q.hipR, q.hipL);
      if (dot(sub(q.footR, q.footL), hipAxis) / len(hipAxis) < -0.02) crossed++;
      gap = Math.min(gap, segmentGap(q.kneeL, q.footL, q.kneeR, q.footR), segmentGap(q.hipL, q.kneeL, q.hipR, q.kneeR),
        segmentGap(q.hipL, q.kneeL, q.kneeR, q.footR), segmentGap(q.kneeL, q.footL, q.hipR, q.kneeR));
      if (i > 0) for (const k of ['footL', 'footR'] as const) {
        if (q[k].z < GROUND && f[i - 1].pose[k].z < GROUND) slide = Math.max(slide, flat(q[k], f[i - 1].pose[k]));
      }
    }
    expect(crossed).toBeGreaterThanOrEqual(4);
    expect(gap).toBeGreaterThan(0.1);
    expect(slide).toBeLessThan(0.001);
  });

  it('jump smash loads the legs at takeoff: the pelvis lags the body in the first airborne frames', () => {
    const f = clip('jump-smash');
    const takeoff = f.findIndex(({ player }) => player.mode === 'jump');
    const pelvis = (i: number) => (f[i].pose.hipL.z + f[i].pose.hipR.z) / 2 - f[i].player.z;
    const dip = pelvis(takeoff - 1) - Math.min(...[1, 2, 3, 4, 5, 6].map((k) => pelvis(takeoff + k)));
    expect(dip).toBeGreaterThan(0.04);
    expect(dip).toBeLessThan(0.12);
  });
});

describe('racket face', () => {
  it.each(['idle', 'clear', 'smash', 'backhand', 'serve', 'net-shot'] as const)('%s: the string-bed normal is a unit vector across the shaft', (name) => {
    for (const { pose } of clip(name)) {
      expect(len(pose.racketNormal)).toBeCloseTo(1, 6);
      const shaft = sub(pose.racketHead, pose.handR);
      expect(Math.abs(dot(pose.racketNormal, shaft)) / len(shaft)).toBeLessThan(1e-6);
    }
  });

  it.each(['clear', 'smash', 'jump-smash', 'backhand'] as const)('%s: edge-on in the backswing, square to the shot at contact', (name) => {
    const f = clip(name);
    const forward = v3(0, -f[0].player.side, 0);
    const offSquare = (i: number) => Math.min(degrees(f[i].pose.racketNormal, forward), 180 - degrees(f[i].pose.racketNormal, forward));
    expect(offSquare(16)).toBeGreaterThan(60);
    expect(offSquare(CONTACT)).toBeLessThan(30);
  });
});

/** Closest distance between segments ab and cd (Ericson, Real-Time Collision Detection 5.1.9). */
function segmentGap(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  const d1 = sub(b, a), d2 = sub(d, c), r = sub(a, c);
  const A = dot(d1, d1), E = dot(d2, d2), F = dot(d2, r), C = dot(d1, r), B = dot(d1, d2);
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const den = A * E - B * B;
  let s = den > 1e-12 ? clamp((B * F - C * E) / den) : 0;
  let t = (B * s + F) / E;
  if (t < 0) { t = 0; s = clamp(-C / A); } else if (t > 1) { t = 1; s = clamp((B - C) / A); }
  return len(sub(v3(a.x + d1.x * s, a.y + d1.y * s, a.z + d1.z * s), v3(c.x + d2.x * t, c.y + d2.y * t, c.z + d2.z * t)));
}
