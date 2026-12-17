// Biomechanical summary of one Character Lab clip, computed from the unprojected 3D pose (meters, z up).
// Frames are 1/60 s apart. The pelvis midpoint is a proxy for the center of mass.

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const len = (v) => Math.hypot(v.x, v.y, v.z);
const deg = (r) => r * 180 / Math.PI;
const angleAt = (a, b, c) => {
  const u = sub(a, b);
  const v = sub(c, b);
  const cross = Math.hypot(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x);
  return deg(Math.atan2(cross, u.x * v.x + u.y * v.y + u.z * v.z));
};
const between = (u, v) => {
  const d = (u.x * v.x + u.y * v.y + u.z * v.z) / Math.max(1e-9, len(u) * len(v));
  return deg(Math.acos(Math.max(-1, Math.min(1, d))));
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const round = (x, digits = 1) => Number(x.toFixed(digits));

const SEGMENTS = {
  upperArm: ['shR', 'elbowR'], forearm: ['elbowR', 'handR'], shaft: ['handR', 'racketHead'],
  thighL: ['hipL', 'kneeL'], thighR: ['hipR', 'kneeR'], shankL: ['kneeL', 'footL'], shankR: ['kneeR', 'footR'],
};

export function framePose({ pose }) {
  const pelvis = mid(pose.hipL, pose.hipR);
  const chest = mid(pose.shL, pose.shR);
  const hips = sub(pose.hipR, pose.hipL);
  const shoulders = sub(pose.shR, pose.shL);
  return {
    pelvis,
    lean: between(sub(chest, pelvis), { x: 0, y: 0, z: 1 }),
    separation: deg(wrap(Math.atan2(shoulders.y, shoulders.x) - Math.atan2(hips.y, hips.x))),
    kneeL: angleAt(pose.hipL, pose.kneeL, pose.footL),
    kneeR: angleAt(pose.hipR, pose.kneeR, pose.footR),
    elbow: angleAt(pose.shR, pose.elbowR, pose.handR),
    elbowLift: pose.elbowR.z - pose.shR.z,
  };
}

/** `contact` is the frame of racket contact, or null for clips without a stroke. */
export function motionMetrics(frames, contact = null) {
  const poses = frames.map(framePose);
  const pelvisZ = poses.map((p) => p.pelvis.z);
  let slideMax = 0;
  let slideTotal = 0;
  const racket = [0];
  const steps = Object.fromEntries(Object.keys(SEGMENTS).map((name) => [name, [0]]));
  for (let i = 1; i < frames.length; i++) {
    const [a, b] = [frames[i - 1].pose, frames[i].pose];
    for (const foot of ['footL', 'footR']) {
      if (a[foot].z < 0.002 && b[foot].z < 0.002) {
        const slide = Math.hypot(b[foot].x - a[foot].x, b[foot].y - a[foot].y);
        slideMax = Math.max(slideMax, slide);
        slideTotal += slide;
      }
    }
    racket.push(len(sub(b.racketHead, a.racketHead)) * 60);
    for (const [name, [from, to]] of Object.entries(SEGMENTS)) {
      steps[name].push(between(sub(a[to], a[from]), sub(b[to], b[from])));
    }
  }
  // Angular acceleration: change of per-frame rotation. Spikes mark pops or hard stops.
  const jerk = (series) => series.slice(2).reduce((m, x, i) => Math.max(m, Math.abs(x - series[i + 1])), 0);
  const peak = racket.reduce((best, v, i) => (v > racket[best] ? i : best), 0);
  const before = contact ?? frames.length;
  const prep = poses.slice(0, before);
  return {
    pelvisMin: round(Math.min(...pelvisZ) * 100), pelvisMax: round(Math.max(...pelvisZ) * 100),
    pelvisRange: round((Math.max(...pelvisZ) - Math.min(...pelvisZ)) * 100),
    kneeMin: round(Math.min(...poses.map((p) => Math.min(p.kneeL, p.kneeR)))),
    kneeMeanStanding: round(poses.reduce((s, p) => s + (p.kneeL + p.kneeR) / 2, 0) / poses.length),
    leanMax: round(Math.max(...poses.map((p) => p.lean))),
    separationMax: round(Math.max(...poses.map((p) => Math.abs(p.separation)))),
    elbowLiftMax: round(Math.max(...prep.map((p) => p.elbowLift)) * 100),
    footSlideMaxMm: round(slideMax * 1000, 2), footSlideTotalMm: round(slideTotal * 1000, 1),
    racketPeak: round(racket[peak]), racketPeakFrame: peak, contact,
    racketAtContact: contact === null ? null : round(racket[contact] ?? 0),
    // Drawn hand-to-rim distance at contact. The racket is 0.538 m; more means a stretched reach.
    racketLengthAtContact: contact === null ? null
      : round(len(sub(frames[contact].pose.racketHead, frames[contact].pose.handR)), 3),
    maxStepDeg: Object.fromEntries(Object.entries(steps).map(([k, s]) => [k, round(Math.max(...s))])),
    maxJerkDeg: Object.fromEntries(Object.entries(steps).map(([k, s]) => [k, round(jerk(s))])),
    series: {
      pelvisZ: pelvisZ.map((z) => round(z * 100)), racket: racket.map((v) => round(v)),
      lean: poses.map((p) => round(p.lean)), separation: poses.map((p) => round(p.separation)),
      knee: poses.map((p) => round(Math.min(p.kneeL, p.kneeR))), elbowLift: poses.map((p) => round(p.elbowLift * 100)),
    },
  };
}
