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

const horizontal = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Shortest distance between segments [p1,q1] and [p2,q2] (Ericson, Real-Time Collision Detection 5.1.9).
export function segmentGap(p1, q1, p2, q2) {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const dot = (u, v) => u.x * v.x + u.y * v.y + u.z * v.z;
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const c = dot(d1, r);
  const b = dot(d1, d2);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const denom = a * e - b * b;
  let s = denom > 1e-12 ? clamp((b * f - c * e) / denom) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  const a1 = { x: p1.x + d1.x * s, y: p1.y + d1.y * s, z: p1.z + d1.z * s };
  const a2 = { x: p2.x + d2.x * t, y: p2.y + d2.y * t, z: p2.z + d2.z * t };
  return len(sub(a1, a2));
}
const GROUND = 0.002;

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
  // Racket timing around contact: the speed peak should land on the contact frame (offset 0) or one
  // frame after it, and the frame entering contact should not be slower than the two before it.
  const near = contact === null ? [] : racket.map((v, i) => [v, i]).filter(([, i]) => i >= contact - 8 && i <= contact + 6);
  const nearPeak = near.reduce((best, x) => (x[0] > best[0] ? x : best), [-1, -1]);
  // Swing length: the farthest the racket head is from its contact position in the last 6 frames (0.1 s).
  const prepArc = contact === null ? null : Math.max(...frames.slice(Math.max(0, contact - 6), contact)
    .map((f) => len(sub(f.pose.racketHead, frames[contact].pose.racketHead))));
  // Lunge heel skid: the foot that travels farthest is the lead foot. From the frame it first touches
  // down after its longest swing until it lifts again, sum how far it moves on the court.
  const travel = (foot) => frames.slice(1).reduce((s, f, i) => s + horizontal(f.pose[foot], frames[i].pose[foot]), 0);
  const leadFoot = travel('footL') > travel('footR') ? 'footL' : 'footR';
  let skid = 0;
  {
    let longest = 0;
    let run = 0;
    let landing = -1;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].pose[leadFoot].z >= GROUND) run++;
      else {
        if (run > longest) { longest = run; landing = i; }
        run = 0;
      }
    }
    for (let i = landing + 1; landing >= 0 && i < frames.length && frames[i].pose[leadFoot].z < GROUND; i++) {
      skid += horizontal(frames[i].pose[leadFoot], frames[i - 1].pose[leadFoot]);
    }
  }
  // Crossover: the feet swap sides relative to the pelvis. Leg gap: closest approach of the two legs'
  // bone axes (thigh and shank), so a crossing leg must pass in front of or behind the other one.
  let crossed = 0;
  let legGap = Infinity;
  for (const { pose } of frames) {
    const right = sub(pose.hipR, pose.hipL);
    const width = Math.hypot(right.x, right.y);
    if (width > 1e-6 && ((pose.footR.x - pose.footL.x) * right.x + (pose.footR.y - pose.footL.y) * right.y) / width < -0.02) crossed++;
    for (const [a, b] of [['hipL', 'kneeL'], ['kneeL', 'footL']]) {
      for (const [c, d] of [['hipR', 'kneeR'], ['kneeR', 'footR']]) {
        legGap = Math.min(legGap, segmentGap(pose[a], pose[b], pose[c], pose[d]));
      }
    }
  }
  // Jump anticipation: how far the pelvis dips relative to the simulated body height around takeoff.
  const takeoff = frames.findIndex((f) => f.mode === 'jump');
  let dip = null;
  if (takeoff > 0) {
    const rel = (i) => mid(frames[i].pose.hipL, frames[i].pose.hipR).z - (frames[i].z ?? 0);
    const from = Math.max(0, takeoff - 4);
    const window = Array.from({ length: Math.min(frames.length, takeoff + 7) - from }, (_, k) => rel(from + k));
    dip = round((rel(from) - Math.min(...window)) * 100);
  }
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
    racketPeakOffset: contact === null ? null : nearPeak[1] - contact,
    racketDropIntoContact: contact === null ? null : round(Math.max(racket[contact - 1], racket[contact - 2]) - racket[contact]),
    racketAfterContact: contact === null ? null : round(racket[contact + 1] ?? 0),
    prepArcCm: prepArc === null ? null : round(prepArc * 100),
    leadHeelSkidMm: round(skid * 1000, 1),
    crossoverFrames: crossed,
    legGapMinCm: round(legGap * 100),
    takeoffDipCm: dip,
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
