/**
 * Character Renderer V2 shaders (WebGL2 / GLSL ES 3.00).
 *
 * Pass 1 ray-marches an implicit (signed-distance) body built around the rig frames: every part is an
 * anatomically profiled volume (ellipsoids, variable-radius limbs, round cones) and neighbouring parts
 * are joined with a smooth minimum, which acts like weighted skinning at the joints. It writes the
 * cel-shaded colour and a G-buffer (depth, body part, material).
 * Pass 2 draws ink lines from that G-buffer: a 1-pixel outer silhouette, occlusion contours on the far
 * side of a depth step, and a soft shadow under garment hems.
 */

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const MATERIAL = {
  skin: 0, jersey: 1, trim: 2, shorts: 3, stripe: 4, sock: 5, sockBand: 6, shoe: 7,
  accent: 8, sole: 9, hair: 10, frame: 11, grip: 12, band: 13, ink: 14, panel: 15,
} as const;
export const MATERIAL_COUNT = 16;

export const BODY_FS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInfo;

uniform vec2 uSize;
uniform vec2 uCenter;
uniform float uDensity;
uniform vec3 uPa, uPb, uF; // world step per output pixel along screen x and screen up; view direction
uniform vec3 uLight, uFill;
uniform vec3 uRamp[64];
uniform vec3 uStrings;

uniform vec3 uHipL, uHipR, uKneeL, uKneeR, uAnkleL, uAnkleR;
uniform vec3 uShL, uShR, uElbL, uElbR, uWriL, uWriR, uHandL, uHandR;
uniform vec3 uThighFwdL, uThighFwdR, uShinFwdL, uShinFwdR, uOutL, uOutR;
uniform mat3 uPelvisM, uWaistM, uChestM, uHeadM, uFootLM, uFootRM, uHandLM, uHandRM, uRacketM;
uniform vec3 uPelvisO, uWaistO, uChestO, uHeadO, uFootLO, uFootRO, uRacketO;
uniform vec4 uGlyph[8];
uniform int uGlyphCount;

#define M_SKIN 0.
#define M_JERSEY 1.
#define M_TRIM 2.
#define M_SHORTS 3.
#define M_STRIPE 4.
#define M_SOCK 5.
#define M_SOCKBAND 6.
#define M_SHOE 7.
#define M_ACCENT 8.
#define M_SOLE 9.
#define M_HAIR 10.
#define M_FRAME 11.
#define M_GRIP 12.
#define M_BAND 13.
#define M_INK 14.
#define M_PANEL 15.

#define P_TORSO 1.
#define P_HEAD 2.
#define P_ARM_L 3.
#define P_ARM_R 4.
#define P_LEG_L 5.
#define P_LEG_R 6.
#define P_RACKET 7.

float PX; // world size of one output pixel
float gPelvis; // shorts seat, so each shorts leg can blend into it

vec3 loc(vec3 p, mat3 m, vec3 o) { return (p - o) * m; }

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float sdEll(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

/** Variable-radius limb: linear taper plus a Gaussian muscle belly at 'at' along the bone. */
float sdLimb(vec3 p, vec3 a, vec3 b, float r0, float r1, float bulge, float at) {
  vec3 ba = b - a;
  float t = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  float g = (t - at) / 0.3;
  return length(p - a - ba * t) - (mix(r0, r1, t) + bulge * exp(-g * g));
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 ba = b - a;
  float t = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - a - ba * t) - r;
}

float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float l2 = dot(ba, ba);
  float rr = r1 - r2;
  float a2 = l2 - rr * rr;
  float il2 = 1.0 / l2;
  vec3 pa = p - a;
  float y = dot(pa, ba);
  float z = y - l2;
  vec3 xv = pa * l2 - ba * y;
  float x2 = dot(xv, xv);
  float y2 = y * y * l2;
  float z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// res = (distance, material, part). Hard union keeps the nearer surface's material.
void add(inout vec3 res, float d, float m, float part) { if (d < res.x) res = vec3(d, m, part); }
void blend(inout vec3 res, float d, float m, float part, float k) {
  float h = clamp(0.5 + 0.5 * (d - res.x) / k, 0.0, 1.0);
  float nd = mix(d, res.x, h) - k * h * (1.0 - h);
  if (d < res.x) { res.y = m; res.z = part; }
  res.x = nd;
}
// Far from a group, its bounding volume stands in: a conservative distance with no material.
bool far(inout vec3 res, float bound) {
  if (bound > 0.06) { if (bound < res.x) res = vec3(bound, 0.0, 0.0); return true; }
  return false;
}

void torso(vec3 p, inout vec3 res) {
  if (far(res, sdCapsule(p, uPelvisO, uChestO, 0.32))) return;
  vec3 qp = loc(p, uPelvisM, uPelvisO);
  float pel = sdEll(qp - vec3(0.0, 0.0, -0.005), vec3(0.168, 0.115, 0.102));
  float glute = min(sdEll(qp - vec3(-0.064, -0.055, -0.03), vec3(0.07, 0.07, 0.062)),
                    sdEll(qp - vec3(0.064, -0.055, -0.03), vec3(0.07, 0.07, 0.062)));
  gPelvis = smin(pel, glute, 0.04);
  add(res, gPelvis, M_SHORTS, P_TORSO);

  vec3 qc = loc(p, uChestM, uChestO);
  vec3 qw = loc(p, uWaistM, uWaistO);
  float j = sdEll(qc - vec3(0.0, -0.14, 0.004), vec3(0.162, 0.165, 0.112));       // rib cage
  j = smin(j, sdEll(qc - vec3(0.0, -0.05, -0.014), vec3(0.19, 0.072, 0.09)), 0.05); // shoulder girdle
  j = smin(j, sdEll(qc - vec3(0.0, 0.0, -0.022), vec3(0.12, 0.062, 0.068)), 0.05);  // trapezius slope to the neck
  j = smin(j, sdEll(qc - vec3(0.0, -0.13, -0.03), vec3(0.17, 0.12, 0.08)), 0.04);   // latissimus wedge
  float blades = min(sdEll(qc - vec3(0.082, -0.1, -0.078), vec3(0.06, 0.075, 0.035)),
                     sdEll(qc - vec3(-0.082, -0.1, -0.078), vec3(0.06, 0.075, 0.035)));
  j = smin(j, blades, 0.03);                                                          // shoulder blades
  j = smin(j, sdEll(qw - vec3(0.0, -0.04, 0.0), vec3(0.14, 0.17, 0.102)), 0.06);    // abdomen
  j = smin(j, sdEll(qw - vec3(0.0, -0.2, -0.006), vec3(0.176, 0.1, 0.122)), 0.05);  // hem flare over the shorts
  j = smin(j, length(p - uShL + uChestM[1] * 0.014) - 0.064, 0.035);                // deltoids under the sleeve caps
  j = smin(j, length(p - uShR + uChestM[1] * 0.014) - 0.064, 0.035);
  j = max(j, -(qw.y + 0.275));
  add(res, j, M_JERSEY, P_TORSO);

  vec3 neckA = uChestO - uChestM[1] * 0.03 - uChestM[2] * 0.01;
  vec3 neckB = uHeadO - uHeadM[1] * 0.085 - uHeadM[2] * 0.02;
  blend(res, sdLimb(p, neckA, neckB, 0.072, 0.06, 0.0, 0.0), M_SKIN, P_TORSO, 0.025);
}

const float HEAD_SCALE = 1.18;
const float HEAD_DROP = 0.022;
void head(vec3 p, inout vec3 res) {
  vec3 q = loc(p, uHeadM, uHeadO) / HEAD_SCALE + vec3(0.0, HEAD_DROP, 0.0);
  if (far(res, (length(q - vec3(0.0, 0.03, 0.0)) - 0.19) * HEAD_SCALE)) return;
  float h = sdEll(q - vec3(0.0, 0.012, -0.006), vec3(0.077, 0.093, 0.092));
  h = smin(h, sdEll(q - vec3(0.0, -0.052, 0.024), vec3(0.062, 0.058, 0.068)), 0.03); // jaw
  h = smin(h, sdEll(q - vec3(0.0, -0.012, 0.094), vec3(0.011, 0.02, 0.014)), 0.012); // nose
  float ear = min(sdEll(q - vec3(0.078, -0.01, -0.006), vec3(0.014, 0.027, 0.018)),
                  sdEll(q - vec3(-0.078, -0.01, -0.006), vec3(0.014, 0.027, 0.018)));
  h = smin(h, ear, 0.008);
  add(res, h * HEAD_SCALE, M_SKIN, P_HEAD);

  // Hair: a cap above a sloping hairline (low at the nape, high at the forehead), then locks.
  vec3 c = vec3(0.0, 0.026, -0.014);
  float hair = sdEll(q - c, vec3(0.086, 0.083, 0.098));
  float line = mix(-0.085, 0.04, smoothstep(-0.07, 0.075, q.z));
  line = max(line, mix(line, 0.012, smoothstep(0.055, 0.08, abs(q.x)) * smoothstep(-0.04, 0.01, q.z)));
  hair = max(hair, line - q.y);
  // Clumped locks: each grows out of the cap and bends with gravity and a backward sweep.
  const vec4 locks[13] = vec4[13](
    vec4(0.0, 1.0, 0.2, 0.024), vec4(0.55, 0.8, 0.1, 0.03), vec4(-0.55, 0.8, 0.05, 0.03),
    vec4(0.3, 0.8, -0.5, 0.032), vec4(-0.32, 0.78, -0.52, 0.032), vec4(0.8, 0.35, -0.3, 0.04),
    vec4(-0.8, 0.38, -0.32, 0.04), vec4(0.1, 0.4, -0.9, 0.044), vec4(-0.45, 0.3, -0.8, 0.046),
    vec4(0.45, 0.3, -0.82, 0.046), vec4(0.3, 0.55, 0.78, 0.03), vec4(-0.35, 0.6, 0.72, 0.03), vec4(0.05, 0.62, 0.8, 0.028));
  for (int i = 0; i < 13; i++) {
    vec3 d = normalize(locks[i].xyz);
    vec3 base = c + d * 0.05;
    vec3 tip = c + d * 0.128 + vec3(0.0, -locks[i].w, -0.4 * locks[i].w * step(0.0, d.z) - 0.012);
    hair = smin(hair, sdRoundCone(q, base, tip, 0.034, 0.006), 0.011);
  }
  add(res, hair * HEAD_SCALE, M_HAIR, P_HEAD);
}

void arm(vec3 p, vec3 sh, vec3 el, vec3 wr, vec3 hand, mat3 hm, float part, bool band, inout vec3 res) {
  if (far(res, sdCapsule(p, sh, hand, 0.11))) return;
  float a = smin(sdLimb(p, sh, el, 0.062, 0.047, 0.018, 0.45), sdLimb(p, el, wr, 0.056, 0.034, 0.016, 0.2), 0.024);
  vec3 q = loc(p, hm, hand);
  a = smin(a, sdRoundBox(q - vec3(0.0, 0.0, 0.01), vec3(0.04, 0.034, 0.05), 0.024), 0.022);
  add(res, a, M_SKIN, part);
  vec3 up = normalize(el - sh);
  vec3 hem = mix(sh, el, 0.42);
  float sleeve = max(sdLimb(p, sh - up * 0.03, hem, 0.076, 0.074, 0.0, 0.0), dot(p - hem, up));
  add(res, sleeve, M_JERSEY, part);
  if (band) {
    vec3 fw = normalize(wr - el);
    vec3 a0 = mix(el, wr, 0.78), a1 = mix(el, wr, 0.97);
    float b = max(sdCapsule(p, a0, a1, 0.039), max(dot(p - a1, fw), dot(a0 - p, fw)));
    add(res, b, M_BAND, part);
  }
}

void leg(vec3 p, vec3 hip, vec3 knee, vec3 ankle, vec3 tf, vec3 sf, vec3 lat, mat3 fm, vec3 fo, float part, inout vec3 res) {
  if (far(res, min(sdCapsule(p, hip, ankle, 0.15), length(loc(p, fm, fo) - vec3(0.0, 0.05, 0.06)) - 0.17))) return;
  vec3 th = knee - hip;
  vec3 sh = ankle - knee;
  float t = sdLimb(p, hip + th * 0.18, knee, 0.096, 0.064, 0.014, 0.3);
  t = smin(t, sdRoundCone(p, hip + th * 0.3 + tf * 0.022, hip + th * 0.86 + tf * 0.028, 0.08, 0.052), 0.03); // rectus, vastus lateralis
  t = smin(t, sdEll(p - (hip + th * 0.82 + tf * 0.012 - lat * 0.034), vec3(0.046)), 0.02);                    // vastus medialis teardrop
  t = smin(t, length(p - knee - sf * 0.028) - 0.048, 0.02);                                                  // knee cap
  float s = sdLimb(p, knee, ankle, 0.062, 0.039, 0.0, 0.0);
  // Gastrocnemius: two heads with a shallow groove between them, the medial one fuller and lower.
  s = smin(s, sdRoundCone(p, knee + sh * 0.1 - sf * 0.032 + lat * 0.02, knee + sh * 0.5 - sf * 0.014 + lat * 0.012, 0.066, 0.036), 0.022);
  s = smin(s, sdRoundCone(p, knee + sh * 0.12 - sf * 0.032 - lat * 0.022, knee + sh * 0.6 - sf * 0.012 - lat * 0.012, 0.07, 0.036), 0.022);
  add(res, smin(t, s, 0.03), M_SKIN, part);

  vec3 ax = normalize(th);
  vec3 hem = hip + th * 0.5;
  float shorts = max(sdRoundCone(p, hip + th * 0.1, hem, 0.108, 0.118), max(dot(p - hem, ax), dot(hip - p, ax) - 0.02));
  add(res, smin(shorts, gPelvis, 0.035), M_SHORTS, P_TORSO + (part - P_TORSO) * step(0.0, dot(p - hip, ax) - 0.12));

  vec3 cuff = knee + sh * 0.66;
  float sock = max(sdLimb(p, cuff, ankle, 0.047, 0.043, 0.0, 0.0), dot(cuff - p, normalize(sh)));
  add(res, sock, M_SOCK, part);

  vec3 q = loc(p, fm, fo);
  float up = sdEll(q - vec3(0.0, 0.066, -0.032), vec3(0.054, 0.062, 0.064));
  up = smin(up, sdEll(q - vec3(0.0, 0.054, 0.06), vec3(0.06, 0.053, 0.094)), 0.022);
  up = smin(up, sdEll(q - vec3(0.0, 0.04, 0.138), vec3(0.053, 0.04, 0.07)), 0.022);
  up = max(up, 0.026 - q.y);
  add(res, up, M_SHOE, part);
  add(res, sdRoundBox(q - vec3(0.0, 0.017, 0.06), vec3(0.059, 0.015, 0.15), 0.014), M_SOLE, part);
}

void racket(vec3 p, inout vec3 res) {
  vec3 a = uRacketM[1];
  if (far(res, sdCapsule(p, uHandR - a * 0.12, uRacketO, 0.14))) return;
  add(res, sdCapsule(p, uHandR - a * 0.1, uHandR + a * 0.075, 0.017), M_GRIP, P_RACKET);
  float shaft = sdCapsule(p, uHandR + a * 0.07, uRacketO - a * 0.11, max(0.0036, PX * 0.45));
  vec3 q = loc(p, uRacketM, uRacketO);
  float e = length(vec2(q.x / 0.098, q.y / 0.118));
  float rim = length(vec2((e - 1.0) * 0.105, q.z)) - max(0.0055, PX * 0.5);
  add(res, min(shaft, rim), M_FRAME, P_RACKET);
}

vec3 map(vec3 p) {
  vec3 res = vec3(1e5, 0.0, 0.0);
  gPelvis = 1e5;
  torso(p, res);
  leg(p, uHipL, uKneeL, uAnkleL, uThighFwdL, uShinFwdL, uOutL, uFootLM, uFootLO, P_LEG_L, res);
  leg(p, uHipR, uKneeR, uAnkleR, uThighFwdR, uShinFwdR, uOutR, uFootRM, uFootRO, P_LEG_R, res);
  head(p, res);
  arm(p, uShL, uElbL, uWriL, uHandL, uHandLM, P_ARM_L, false, res);
  arm(p, uShR, uElbR, uWriR, uHandR, uHandRM, P_ARM_R, true, res);
  racket(p, res);
  return res;
}

float mapD(vec3 p) { return map(p).x; }

vec3 normalAt(vec3 p) {
  float e = max(0.0012, PX * 0.4);
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * mapD(p + k.xyy * e) + k.yyx * mapD(p + k.yyx * e) +
                   k.yxy * mapD(p + k.yxy * e) + k.xxx * mapD(p + k.xxx * e));
}

// Cast shadows only: a hard-edged test (cel look) that starts clear of the surface it leaves, so grazing
// light on a limb does not shadow the limb itself in streaks.
float shadow(vec3 ro, vec3 rd) {
  float t = 0.05;
  for (int i = 0; i < 32; i++) {
    float h = mapD(ro + rd * t);
    if (h < 0.004) return 0.0;
    t += clamp(h, 0.01, 0.12);
    if (t > 1.4) break;
  }
  return 1.0;
}

float occlusion(vec3 p, vec3 n) {
  float o = 0.0, w = 1.0;
  for (int i = 1; i <= 4; i++) {
    float h = 0.018 * float(i);
    o += (h - mapD(p + n * h)) * w;
    w *= 0.72;
  }
  return clamp(1.0 - 3.6 * o, 0.0, 1.0);
}

float segment2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

/** Surface decoration: garment trims, panels, number, sock bands, shoe accents, face marks. */
float decorate(vec3 p, float m, float part) {
  if (m == M_JERSEY) {
    if (part == P_ARM_L || part == P_ARM_R) {
      vec3 sh = part == P_ARM_L ? uShL : uShR;
      vec3 el = part == P_ARM_L ? uElbL : uElbR;
      vec3 up = normalize(el - sh);
      if (dot(p - mix(sh, el, 0.42), up) > -0.016) return M_TRIM;
      return M_JERSEY;
    }
    vec3 qc = loc(p, uChestM, uChestO);
    vec3 qw = loc(p, uWaistM, uWaistO);
    // Collar ring around the neck base.
    vec3 neckA = uChestO - uChestM[1] * 0.03;
    if (sdCapsule(p, neckA, neckA + uChestM[1] * 0.2, 0.074) < 0.0 && qc.y > -0.06) return M_TRIM;
    // Raglan piping from the collar to the armpit.
    vec2 r = vec2(abs(qc.x), qc.y);
    if (segment2(r, vec2(0.07, -0.005), vec2(0.168, -0.15)) < 0.0075) return M_TRIM;
    // Side panels with piping.
    float side = abs(normalize(vec2(qw.x / 0.14, qw.z / 0.1)).x);
    if (qc.y < -0.13) {
      if (side > 0.945) return M_PANEL;
      if (side > 0.91) return M_TRIM;
    }
    // Number on the back, in chest coordinates: an outlined glyph.
    if (qc.z < 0.0 && uGlyphCount > 0) {
      vec2 g = vec2(qc.x, qc.y);
      float d = 1e5;
      for (int i = 0; i < 8; i++) {
        if (i >= uGlyphCount) break;
        d = min(d, segment2(g, uGlyph[i].xy, uGlyph[i].zw));
      }
      if (d < 0.0125) return M_TRIM;
      if (d < 0.0195) return M_PANEL;
    }
    return M_JERSEY;
  }
  if (m == M_SHORTS) {
    // Twin stripes down the outer seam of the nearer shorts leg, from the waist to the hem.
    vec3 axL = normalize(uKneeL - uHipL), axR = normalize(uKneeR - uHipR);
    vec3 rL = p - uHipL - axL * dot(p - uHipL, axL);
    vec3 rR = p - uHipR - axR * dot(p - uHipR, axR);
    bool left = length(rL) < length(rR);
    float s = dot(normalize(left ? rL : rR), left ? uOutL : uOutR);
    if (s > 0.95 || (s > 0.86 && s < 0.9)) return M_STRIPE;
    return M_SHORTS;
  }
  if (m == M_SOCK) {
    vec3 knee = part == P_LEG_L ? uKneeL : uKneeR;
    vec3 ankle = part == P_LEG_L ? uAnkleL : uAnkleR;
    vec3 ax = ankle - knee;
    float d = dot(p - knee - ax * 0.66, normalize(ax));
    if ((d > 0.014 && d < 0.028) || (d > 0.038 && d < 0.05)) return M_SOCKBAND;
    return M_SOCK;
  }
  if (m == M_SHOE) {
    mat3 fm = part == P_LEG_L ? uFootLM : uFootRM;
    vec3 q = loc(p, fm, part == P_LEG_L ? uFootLO : uFootRO);
    if (q.z < -0.072 && q.y > 0.06) return M_ACCENT;                                   // heel tab
    if (abs(q.x) > 0.03 && q.y > 0.03 && q.y < 0.1 &&
        abs(q.z - 0.045 + (q.y - 0.06) * 1.1) < 0.02) return M_ACCENT;                 // side swoop
    if (abs(q.x) < 0.02 && q.y > 0.085 && q.z > 0.0 && q.z < 0.11 && fract(q.z / 0.024) < 0.45) return M_SOLE; // laces
    return M_SHOE;
  }
  if (m == M_SKIN && part == P_HEAD) {
    vec3 q = loc(p, uHeadM, uHeadO) / HEAD_SCALE + vec3(0.0, HEAD_DROP, 0.0);
    if (q.z > 0.055) {
      vec2 f = vec2(abs(q.x), q.y);
      if (length((f - vec2(0.031, -0.004)) / vec2(0.012, 0.0085)) < 1.0) return M_INK;      // eyes
      if (segment2(f, vec2(0.018, 0.022), vec2(0.046, 0.026)) < 0.0055) return M_HAIR;       // brows
      if (abs(q.x) < 0.018 && abs(q.y + 0.068) < 0.0035) return M_PANEL;                     // mouth
    }
  }
  return m;
}

vec3 ramp(float m, int band) { return uRamp[int(m) * 4 + band]; }

void main() {
  PX = 1.0 / uDensity;
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec3 ro = uPa * (px.x - uCenter.x) + uPb * (uCenter.y - px.y) - uF * 4.0;
  vec3 rd = uF;

  float t = 0.0;
  vec3 hit = vec3(-1.0);
  for (int i = 0; i < 140; i++) {
    vec3 h = map(ro + rd * t);
    if (h.x < max(0.0006, PX * 0.12) && h.z > 0.0) { hit = vec3(t, h.y, h.z); break; }
    t += h.x * 0.85;
    if (t > 8.0) break;
  }

  // Strings: the string-bed plane, intersected analytically, a few pixels per gap.
  vec4 strings = vec4(0.0);
  float denom = dot(rd, uRacketM[2]);
  if (abs(denom) > 1e-4) {
    float ts = dot(uRacketO - ro, uRacketM[2]) / denom;
    vec3 q = loc(ro + rd * ts, uRacketM, uRacketO);
    float e = length(vec2(q.x / 0.098, q.y / 0.118));
    if (ts > 0.0 && e < 0.985 && (hit.x < 0.0 || ts < hit.x)) {
      float gap = max(0.016, PX * 3.0);
      vec2 cell = abs(fract(q.xy / gap + 0.5) - 0.5) * gap;
      if (min(cell.x, cell.y) < PX * 0.5) strings = vec4(uStrings, 0.75);
    }
  }

  if (hit.x < 0.0) {
    outColor = vec4(strings.rgb * strings.a, strings.a);
    outInfo = vec4(0.0);
    return;
  }

  vec3 p = ro + rd * hit.x;
  vec3 n = normalAt(p);
  float key = dot(n, uLight);
  float lit = key > 0.0 ? key * shadow(p + n * 0.012, uLight) : 0.0;
  float fill = max(dot(n, uFill), 0.0);
  float ao = occlusion(p, n);
  float lum = (0.12 + 0.8 * lit + 0.16 * fill) * mix(0.5, 1.0, ao);
  float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0) * step(0.3, lit);
  int band = lum > 0.5 ? 2 : lum > 0.24 ? 1 : 0;
  if (rim > 0.4 || (lum > 0.9 && hit.y == M_SKIN)) band = 3;
  // Concave creases (muscle grooves, cloth folds, armpits) step one band darker: a cel accent line.
  float crease = clamp((0.009 - mapD(p + n * 0.009)) / 0.009, 0.0, 1.0);
  if (crease > 0.28 && band > 0) band -= 1;

  float m = decorate(p, hit.y, hit.z);
  vec3 color = ramp(m, band);
  color = mix(color, strings.rgb, strings.a);
  outColor = vec4(color, 1.0);

  float depth = clamp(hit.x / 8.0, 0.0, 1.0) * 255.0;
  outInfo = vec4(floor(depth) / 255.0, fract(depth), (hit.z * 16.0 + m) / 255.0, 1.0);
}
`;

export const INK_FS = /* glsl */ `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uColor;
uniform sampler2D uInfo;
uniform vec3 uInk;
uniform float uDensity;

struct Info { bool hit; float depth; float part; float mat; };

Info info(ivec2 c) {
  ivec2 size = textureSize(uInfo, 0);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return Info(false, 0.0, 0.0, 0.0);
  vec4 v = texelFetch(uInfo, c, 0);
  float id = floor(v.b * 255.0 + 0.5);
  return Info(v.a > 0.5, (v.r * 255.0 + v.g) / 255.0 * 8.0, floor(id / 16.0), mod(id, 16.0));
}

bool cloth(float m) { return m == 1.0 || m == 2.0 || m == 3.0 || m == 4.0 || m == 15.0; }

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 color = texelFetch(uColor, c, 0);
  Info me = info(c);
  bool ink = false;
  bool hemShade = false;
  // Line weight follows the pixel density: about 1.6 cm of ink, 1 to 4 pixels.
  int radius = int(clamp(floor(uDensity * 0.016 + 0.5), 1.0, 4.0));
  for (int y = -4; y <= 4; y++) {
    for (int x = -4; x <= 4; x++) {
      if ((x == 0 && y == 0) || abs(x) > radius || abs(y) > radius || x * x + y * y > radius * radius + 1) continue;
      Info nb = info(c + ivec2(x, y));
      if (!nb.hit) continue;
      if (!me.hit) { ink = true; continue; }
      float step = me.depth - nb.depth;
      // A contour sits on the farther pixel of a depth step: across parts for overlaps, within a part
      // only for a fold (forearm over upper arm, calf against thigh).
      if (step > (me.part != nb.part ? 0.035 : 0.1)) ink = true;
      if (x * x + y * y == 1 && me.mat == 0.0 && cloth(nb.mat) && step > -0.004) hemShade = true;
    }
  }
  if (ink) { outColor = vec4(uInk, 1.0); return; }
  if (hemShade) color.rgb *= vec3(0.8, 0.74, 0.8);
  outColor = color;
}
`;
