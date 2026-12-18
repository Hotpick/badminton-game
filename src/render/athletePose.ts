import { GRAVITY, SIM_DT } from '../sim/constants';
import { PLAYER, READY, playerBounds, type PlayerState } from '../sim/player';
import { type ShotType, strokeFor } from '../sim/shots';
import { SWING, type Stroke, type Swing } from '../sim/swing';
import { len, lerp, v3, type Vec3 } from '../sim/vec3';
import type { Interception } from './interception';

export interface Pose {
  hipL: Vec3; hipR: Vec3;
  kneeL: Vec3; kneeR: Vec3;
  footL: Vec3; footR: Vec3;
  toeDirL: Vec3; toeDirR: Vec3;
  shL: Vec3; shR: Vec3;
  elbowL: Vec3; elbowR: Vec3;
  handL: Vec3; handR: Vec3;
  head: Vec3; racketHead: Vec3;
  /** Одинична нормаль площини струн (перпендикулярна до ручки): куди «дивиться» обід. */
  racketNormal: Vec3;
  gazeX: number; gazeZ: number; chestYaw: number; toeL: number; toeR: number; heel: number; leadToeLift: number;
}

type Hit = { point: Vec3; shot: ShotType; age: number; forehand: boolean; stroke?: Stroke };
type Reaction = { won: boolean; age: number };
type Offset = [right: number, forward: number, up: number];

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const add = (a: Vec3, b: Vec3, k = 1) => v3(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
const sub = (a: Vec3, b: Vec3) => add(a, b, -1);
const scale = (v: Vec3, k: number) => v3(v.x * k, v.y * k, v.z * k);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (v: Vec3) => scale(v, 1 / Math.max(1e-8, len(v)));
const limit = (v: Vec3, d: number) => scale(v, Math.min(1, d / Math.max(1e-8, len(v))));
const cross = (a: Vec3, b: Vec3) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
/** Складова `v`, перпендикулярна до одиничної осі `axis`, нормована. */
const perpendicular = (v: Vec3, axis: Vec3) => unit(add(v, axis, -dot(v, axis)));
/** Поворот `v` навколо одиничної осі `axis` на `radians` (для `v`, перпендикулярного до осі). */
const roll = (v: Vec3, axis: Vec3, radians: number) => add(scale(v, Math.cos(radians)), cross(axis, v), Math.sin(radians));

/** Пронація/супінація: на скільки радіан обід повернутий навколо ручки від положення на контакті. */
const ROLL_PREP = 1.25;
const ROLL_FOLLOW = -0.95;
/** Найбільша кутова швидкість обертання площини струн (рад/с) поза кадром удару. */
const FACE_TURN_RATE = 40;

// Поворот у площині двох напрямків без ривка, коли вони протилежні.
function turnToward(from: Vec3, to: Vec3, radians: number): Vec3 {
  const projection = clamp(dot(from, to), -1, 1);
  if (radians >= Math.PI || projection >= Math.cos(radians)) return to;
  let tangent = add(to, from, -projection);
  if (len(tangent) < 1e-6) {
    tangent = Math.abs(from.z) < 0.9 ? v3(-from.y, from.x, 0) : v3(from.z, 0, -from.x);
  }
  return add(scale(from, Math.cos(radians)), unit(tangent), Math.sin(radians));
}

/** За скільки секунд до прогнозованого контакту рука починає йти до нього (= горизонт прогнозу). */
const APPROACH_FROM = 0.125;
/** Степінь кривої підходу: сильні удари розганяються в останні кадри (пік швидкості — на контакті). */
const APPROACH_POWER = 4.5;
const APPROACH_POWER_BACKHAND = 4;
/** Короткі удари (`gentle` = 1) ідуть рівно; подача — м'який маятник. */
const APPROACH_POWER_GENTLE = 1;
const APPROACH_POWER_SERVE = 2.8;
/** Наскільки пізно ракетка повертається до волана: вага підходу в цьому степені. */
const RACKET_LATE_POWER = 8;
const RACKET_LATE_POWER_SERVE = 6;
/** Найбільша кутова швидкість ракетки (рад/с) поза кадром удару. */
const RACKET_TURN_RATE = 35;

// Наскільки рука й ракетка вже пройшли шлях до прогнозованого контакту, за час до нього (с).
// Для сильних ударів крива досягає 1 за один тік сима до контакту: прогноз у грі зупиняється
// на τ = SIM_DT, і ракетка мусить уже бути на місці. Короткі удари (`gentle`) ідуть рівніше.
function approachCurve(seconds: number, gentle: number, backhand = false, serve = false) {
  const to = serve ? 0 : SIM_DT * (1 - gentle);
  const power = backhand ? APPROACH_POWER_BACKHAND : APPROACH_POWER;
  const end = serve ? APPROACH_POWER_SERVE : APPROACH_POWER_GENTLE;
  const u = clamp((APPROACH_FROM - seconds) / (APPROACH_FROM - to));
  return u ** (power + (end - power) * gentle);
}

// Поворот напрямку `from` до `to` на частку `t` кута між ними (довжина — лінійно). На відміну від
// lerp, кут росте рівномірно з `t`: при майже протилежних напрямках lerp провертає ракетку
// майже повністю поблизу t = 0.5, і замах закінчується раніше, ніж настає контакт.
function slerp(from: Vec3, to: Vec3, t: number): Vec3 {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const a = unit(from);
  const b = unit(to);
  const angle = Math.acos(clamp(dot(a, b), -1, 1));
  return scale(turnToward(a, b, angle * t), len(from) + (len(to) - len(from)) * t);
}

/**
 * Де буде база гравця в момент `at` (с від початку випаду), якщо зараз показано момент з інтерполяцією
 * `alpha`. Повторює покрокову модель `stepPlayer`: швидкість гальмує на кожному кроці сима до
 * оновлення позиції, а `confine` не пускає за межі половини корту.
 */
function lungeBase(p: PlayerState, base: Vec3, alpha: number, at: number): Vec3 {
  let speed = Math.hypot(p.vel.x, p.vel.y);
  const heading = speed > 1e-6 ? v3(p.vel.x / speed, p.vel.y / speed) : v3();
  // Від показаної (інтерпольованої) бази до позиції поточного кроку сима.
  let travel = (1 - alpha) * speed * SIM_DT;
  let tick = Math.round(p.modeTime / SIM_DT);
  const braking = (n: number) => n * SIM_DT / PLAYER.lungeTime > PLAYER.lungeBrakeAt;
  if (at < p.modeTime) travel -= (p.modeTime - at) * speed;
  else {
    while ((tick + 1) * SIM_DT <= at + 1e-9) {
      tick++;
      if (braking(tick)) speed = Math.max(0, speed - PLAYER.lungeBrake * SIM_DT);
      if (tick * SIM_DT >= PLAYER.lungeTime) speed = 0;
      travel += speed * SIM_DT;
    }
    travel += (braking(tick + 1) ? Math.max(0, speed - PLAYER.lungeBrake * SIM_DT) : speed) * (at - tick * SIM_DT);
  }
  const { maxX, minY, maxY } = playerBounds(p.side);
  const end = add(base, heading, travel);
  return v3(clamp(end.x, -maxX, maxX), clamp(end.y, minY, maxY), base.z);
}

type Arm = { upper: Vec3; lower: Vec3 };

// Коли кисть проходить поблизу плеча, розв'язок для ліктя може змінити бік.
// Обмежуємо швидкість обох сегментів і згин ліктя, зберігаючи довжину кісток.
function poseArm(shoulder: Vec3, elbow: Vec3, hand: Vec3, prev: Arm | null, dt: number, speed: number) {
  let upper = unit(sub(elbow, shoulder));
  let lower = unit(sub(hand, elbow));
  if (prev) {
    upper = turnToward(prev.upper, upper, speed * dt);
    lower = turnToward(prev.lower, turnToward(upper, lower, 2.48), speed * 1.28 * dt);
  }
  lower = turnToward(upper, lower, 2.48);
  const joint = add(shoulder, upper, 0.325);
  return { upper, lower, elbow: joint, hand: add(joint, lower, 0.348) };
}

// Два сегменти фіксованої довжини. Полюс задає площину згину коліна, ліктя або зап'ястка.
function joint(a: Vec3, b: Vec3, pole: Vec3, upper: number, lower: number): Vec3 {
  const delta = sub(b, a);
  const d = Math.max(0.001, len(delta));
  const axis = scale(delta, 1 / d);
  const along = clamp((d * d + upper * upper - lower * lower) / (2 * d), -upper, upper);
  let bend = add(pole, axis, -dot(pole, axis));
  if (len(bend) < 0.0001) bend = Math.abs(axis.z) < 0.9 ? v3(-axis.y, axis.x, 0) : v3(1);
  return add(add(a, axis, along), unit(bend), Math.sqrt(Math.max(0, upper * upper - along * along)));
}

// Координати відносно правого плеча. Напрямок стрижня окремий від кисті:
// у коротких ударах кисть зупиняється майже одразу, обід продовжує рух.
type Finish = {
  coil: number;
  duration: number;
  hand: Offset;
  shaft: Offset;
};
const finish = (coil: number, duration: number, hand: Offset, shaft: Offset): Finish =>
  ({ coil, duration, hand, shaft });

const FINISH: Record<ShotType, Finish> = {
  clear:           finish(0.89, 0.167, [-0.38, 0.42, 0.04], [-0.78, 0.55, -0.22]),
  'clear-att':     finish(0.8,  0.138, [-0.29, 0.49,-0.09], [-0.57, 0.73, -0.42]),
  lift:            finish(0.62, 0.175, [ 0.05, 0.52, 0.23], [-0.14, 0.48,  0.86]),
  'lift-att':      finish(0.48, 0.126, [ 0.16, 0.55, 0.05], [ 0.04, 0.85,  0.52]),
  drop:            finish(0.72, 0.154, [ 0.02, 0.49, 0.23], [-0.22, 0.95, -0.12]),
  'drop-fast':     finish(0.81, 0.127, [-0.13, 0.52, 0.06], [-0.28, 0.84, -0.52]),
  'slice-drop':    finish(0.82, 0.146, [-0.42, 0.35, 0.12], [-0.94, 0.24, -0.31]),
  'reverse-slice': finish(0.76, 0.151, [ 0.31, 0.45, 0.14], [ 0.82, 0.49, -0.41]),
  smash:           finish(1.0,  0.144, [-0.47, 0.27,-0.31], [-0.69, 0.08, -0.74]),
  'smash-half':    finish(0.78, 0.123, [-0.26, 0.48,-0.21], [-0.42, 0.53, -0.79]),
  'smash-stick':   finish(0.53, 0.084, [ 0.07, 0.51, 0.16], [ 0.12, 0.66, -0.75]),
  'smash-jump':    finish(1.1,  0.151, [-0.48, 0.15,-0.37], [-0.82,-0.37, -0.61]),
  drive:           finish(0.56, 0.108, [-0.27, 0.51,-0.03], [-0.72, 0.67,  0.11]),
  push:            finish(0.28, 0.115, [ 0.04, 0.55,-0.12], [-0.09, 0.99,  0.17]),
  block:           finish(0.14, 0.081, [ 0.16, 0.33,-0.21], [ 0.19, 0.59,  0.77]),
  'net-shot':      finish(0.16, 0.16, [ 0.06, 0.3,-0.3], [ 0.3, 0.3, 0.9]),
  'cross-net':     finish(0.22, 0.134, [-0.18, 0.51,-0.19], [-0.86, 0.49,  0.16]),
  'net-kill':      finish(0.43, 0.078, [ 0.02, 0.48,-0.18], [-0.13, 0.63, -0.75]),
  'serve-short':   finish(0.13, 0.095, [ 0.26, 0.33,-0.115], [-0.78, 0.51, -0.34]),
  'serve-high':    finish(0.74, 0.201, [-0.22, 0.44, 0.33], [-0.57, 0.21,  0.81]),
  'serve-flick':   finish(0.29, 0.116, [ 0.18, 0.48,-0.15], [-0.45, 0.59,  0.71]),
  'serve-drive':   finish(0.34, 0.099, [ 0.22, 0.56,-0.21], [-0.38, 0.91,  0.04]),
  frame:           finish(0.35, 0.071, [ 0.31, 0.22,-0.39], [ 0.87,-0.13, -0.52]),
};

// До контакту відомі лише сім'я, висота і заряд. Після контакту використовуємо фактичний удар.
function anticipate(sw: Swing | null, serving: boolean, front: boolean, jumping: boolean): ShotType {
  if (serving) {
    if (!sw) return 'serve-short';
    return ({ high: 'serve-high', flat: 'serve-drive', soft: 'serve-short', power: 'serve-flick' } as const)[sw.family];
  }
  if (!sw) return jumping ? 'smash-jump' : 'drive';
  switch (sw.family) {
    case 'high': return sw.stroke === 'under' || (front && sw.stroke === 'side') ? 'lift' : 'clear';
    case 'flat': return sw.stroke === 'overhead' ? 'clear-att' : front ? 'push' : sw.stroke === 'under' ? 'lift-att' : 'drive';
    case 'soft': return sw.stroke === 'overhead' ? (sw.power > 0.55 ? 'drop-fast' : 'drop') : front ? 'net-shot' : 'block';
    case 'power':
      if (sw.stroke === 'under') return 'lift-att';
      if (front) return 'net-kill';
      if (sw.stroke === 'side') return 'drive';
      return jumping ? 'smash-jump' : sw.power < 0.25 ? 'smash-stick' : sw.power < 0.6 ? 'smash-half' : 'smash';
  }
}

type Foot = {
  point: Vec3;
  yaw: number;
  start: Vec3;
  duration: number;
  elapsed: number;
  /** Тип кроку, фіксується на початку: 1 — кросовер, −1 — вихід зі схрещеної стійки, 0 — звичайний. */
  cross: number;
  /** Наскільки крок відходу боком тримає зазор уздовж осі тазу (фіксується на початку кроку). */
  gap: number;
};
const newFoot = (point: Vec3, yaw: number): Foot => ({ point, yaw, start: point, duration: 0, elapsed: 0, cross: 0, gap: 0 });

const ARM = 0.664;
const SHAFT = 0.538;
/** Тривалість ножиць на ударі з землі, с. */
const KICK = 0.3;

/** Один екземпляр на гравця. Зберігаємо тільки ритм кроків і опору, стан симуляції не змінюємо. */
export class AthletePose {
  private lastTime = -1;
  private lastBase = v3();
  private velocity = v3();
  private phase = 0;
  private pivot = 0;
  private overhead = 0;
  /** Вага стійки прийому подачі (0..1). */
  private ready = 0;
  private incoming = false;
  private lastShuttle: Vec3 | null = null;
  private racketAxis = v3(0, 0, 1);
  private impactLength = SHAFT;
  private racketNormal = v3(0, 1, 0);
  private handVelocity = v3();
  /** Бекхенд-обід уже наводиться на контакт (до удару не відпускаємо). */
  private guiding = false;
  private lastHand: Vec3 | null = null;
  private left: Arm | null = null;
  private right: Arm | null = null;
  private lean = v3();
  private roll = 0;
  private pelvis = 0;
  private chest = 0;
  private feet: Foot[] = [];
  private nextStep = 1;
  private sinceStep = 0;
  private launch: Vec3 | null = null;
  private jumpSmash = 0;
  private lungeStart = -1;
  private braking = 0;
  private sink = 0;
  /** Початок ножиць (час контакту) і для якого контакту вже запам'ятали старт стоп. */
  private kickAt = -1;
  /** Де волан перетне площину гравця: зсув праворуч від корпусу (м), і вага справжнього бекхенду. */
  private cross = 0;
  private back = 0;
  /** 0..1 — гравець відходить до волана від сітки (запізнюється); фіксується з початком замаху. */
  private chase = 0;
  private kickFrom = -1;
  /** Атлетична стійка, поки волан у повітрі (0..1). */
  private alert = 0;
  /** Скільки гравець пробіг в одному напрямку (м) і в якому: довгий біг боком — кросовер. */
  private runDistance = 0;
  private stanceYaw = 0;
  private runDir = v3();

  sample(p: PlayerState, alpha: number, shuttle: Vec3 | null, serving: boolean, hit: Hit | null, reaction: Reaction | null, interception: Interception | null = null, receiving = false): Pose {
    const local = (right = 0, forward = 0, up = 0) => v3(p.side * right, -p.side * forward, up);
    const base = lerp(v3(p.prevPos.x, p.prevPos.y, p.prevZ), v3(p.pos.x, p.pos.y, p.z), alpha);
    const now = p.time - (1 - alpha) * SIM_DT;
    const dt = now - this.lastTime;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const velocity = v3(p.vel.x, p.vel.y);
    const reset = this.lastTime < 0 || dt < 0 || dt > 0.15 || len(sub(base, this.lastBase)) > 1.1;
    const frequency = 1.18 + Math.min(speed, 5) * 0.26;
    if (reset) {
      this.phase = 0;
      this.impactLength = SHAFT;
      this.pivot = 0;
      this.feet = [];
      this.launch = null;
      this.sinceStep = 1;
      this.lungeStart = -1;
      this.velocity = velocity;
      this.braking = 0;
    } else if (dt > 0) {
      const decel = clamp((len(this.velocity) - speed) / 0.85);
      this.braking += (decel - this.braking) * (1 - Math.exp(-dt * 22));
      this.velocity = lerp(this.velocity, velocity, 1 - Math.exp(-dt * 18));
      this.phase = (this.phase + dt * frequency * smooth(0, 0.46, len(this.velocity))) % 1;
    }
    this.lastTime = now;
    this.lastBase = base;

    const motion = len(this.velocity);
    const moving = smooth(0.06, 1.3, motion);
    const run = clamp(motion / 4.7);
    const direction = unit(this.velocity);
    const lateral = direction.x * p.side;
    // Перший крок відкриває таз. На прямому відході правша відводить праве плече.
    const retreat = smooth(0.22, 0.72, direction.y * p.side) * moving;
    // Волан летить до гравця. Оновлюємо лише коли час іде, щоб пауза не змінювала позу.
    if (reset || !shuttle || hit) this.incoming = false;
    else if (dt > 0 && this.lastShuttle) {
      const dy = (shuttle.y - this.lastShuttle.y) * p.side;
      if (Math.abs(dy) > 1e-4) this.incoming = dy > 0;
    }
    // Куди прилетить волан: горизонтальний напрям польоту майже сталий (опір діє вздовж швидкості).
    if (reset || !shuttle) this.cross = 0;
    else if (dt > 0 && this.lastShuttle && !hit) {
      const vx = shuttle.x - this.lastShuttle.x;
      const vy = shuttle.y - this.lastShuttle.y;
      if (vy * p.side > 1e-4) this.cross = (shuttle.x + vx / vy * (base.y - shuttle.y) - base.x) * p.side;
    }
    if (dt > 0 || reset) this.lastShuttle = shuttle ? { ...shuttle } : null;
    // У задній зоні гравець чекає волан боком, із піднятою ракеткою, і після зупинки.
    // Після власного удару (волан летить геть) і перед ударом знизу стає анфас.
    const waiting = this.incoming || p.swing?.phase === 'charge' || p.swing?.phase === 'swing';
    const rear = smooth(4.3, 5.1, base.y * p.side) * (p.swing?.stroke === 'under' ? 0 : 1)
      * (waiting ? 1 : 0) * (1 - smooth(-0.2, -0.75, direction.y * p.side) * moving);
    // Справжній бекхенд у лівому задньому куті: волан ліворуч від корпусу, а гравець ще відходить
    // до нього від сітки — запізнився, через голову не встигає. Тоді спиною до сітки, права нога до кута.
    // Хто встиг стати під волан, б'є «через голову». Після відходу лишаємо короткий час
    // на гальмування, навіть якщо гравець уже почав замах.
    const chaseNow = retreat * smooth(0.5, 1.4, motion);
    if (reset) this.chase = hit || p.swing ? 0 : chaseNow;
    else if (dt > 0) {
      if (chaseNow > this.chase) this.chase += (chaseNow - this.chase) * (1 - Math.exp(-14 * dt));
      else this.chase += (chaseNow - this.chase) * (1 - Math.exp(-4 * dt));
    }
    const backhandSide = hit ? !hit.forehand : p.swing ? !p.swing.forehand : true;
    const crossNow = hit ? (hit.point.x - base.x) * p.side : this.cross;
    const contactPoint = hit?.point ?? interception?.point;
    const courtX = contactPoint ? contactPoint.x * p.side : base.x * p.side + crossNow;
    const leftCourt = smooth(0, -0.25, courtX);
    // Якщо гравець устиг поставити ноги, попередній відхід уже не диктує замах.
    const arriving = smooth(READY.time, READY.time * 0.5, p.settled);
    const recentRetreat = smooth(0.3, 0.7, this.chase);
    const backGoal = p.mode === 'ground' && backhandSide && p.swing?.stroke !== 'under'
      ? smooth(4.0, 4.6, base.y * p.side) * smooth(-0.38, -0.46, crossNow) * recentRetreat : 0;
    this.back += (leftCourt * arriving * backGoal - this.back) * (reset ? 1 : 1 - Math.exp(-10 * Math.max(0, dt)));
    const back = this.back;
    const desired = p.mode === 'ground' ? -Math.max(retreat, 0.85 * rear) * (1 - back) + 0.95 * back : 0;
    const rate = p.mode === 'jump' ? 5 : 12;
    this.pivot += (desired - this.pivot) * (reset ? 1 : 1 - Math.exp(-rate * Math.max(0, dt)));
    // Поки прогноз не знає висоти контакту (типовий 'side'), замах у задній зоні готуємо над головою.
    const overheadGoal = !p.swing || p.swing.stroke === 'side' ? rear : 0;
    this.overhead += (overheadGoal - this.overhead) * (reset ? 1 : 1 - Math.exp(-8 * Math.max(0, dt)));
    const pivot = this.pivot;
    // Відходячи назад, повертаємось лівим плечем до волана, що летить до нас:
    // волан лівіше — розворот менший, правіше — більший.
    let facing = 1;
    if (shuttle && this.incoming) {
      const rx = (shuttle.x - base.x) * p.side;
      const fy = -(shuttle.y - base.y) * p.side;
      const d = Math.hypot(rx, fy);
      const ratio = clamp(Math.atan2(-fy, -rx) / (-Math.PI / 2), 0.55, 1.25);
      facing = 1 + (ratio - 1) * smooth(0.8, 2, d) * smooth(0, 0.5, fy / Math.max(d, 1e-6)) * (1 - back);
    }
    // Прийом подачі: ліва нога попереду, права позаду, коліна зігнуті, ракетка піднята перед собою.
    const readyGoal = receiving && p.mode === 'ground' && !p.swing ? 1 : 0;
    this.ready += (readyGoal - this.ready) * (reset ? 1 : 1 - Math.exp(-7 * Math.max(0, dt)));
    const sideways = Math.abs(pivot);
    // Довгий відхід назад (≈1 м і більше, на швидкості) — приставні кроки переходять у кросовер:
    // корпус розвернутий боком, і задня відносно руху нога переступає позаду опорної.
    // Бічні переміщення вздовж сітки лишаються приставними (ноги не перетинаються).
    if (reset) this.runDistance = 0;
    else if (dt > 0) {
      if (motion > 0.5 && dot(direction, this.runDir) > 0.9) this.runDistance += motion * dt;
      else this.runDistance = 0;
      if (motion > 0.5) this.runDir = direction;
    }
    const cross = retreat * smooth(0.4, 0.8, Math.abs(this.pivot)) * smooth(0.8, 1.2, this.runDistance)
      * smooth(2.4, 3.4, motion) * (1 - smooth(0.1, 0.3, this.braking)) * Number(p.mode === 'ground');
    const chasse = smooth(0.56, 0.88, Math.abs(lateral)) * moving * (1 - cross);
    const beat = Math.cos((this.phase - 0.16) * Math.PI * 2);
    const breath = Math.sin(now * 3.65 + p.side) * (1 - run);
    const mt = Math.max(0, p.modeTime - (1 - alpha) * SIM_DT);
    const recovering = p.mode === 'recover';
    const lunging = p.mode === 'lunge' || (recovering && p.modeDuration === PLAYER.lungeRecover);
    const elapsed = lunging ? mt + (recovering ? PLAYER.lungeTime : 0) : 0;
    const plantAt = 0.215;
    const lunge = smooth(0, 0.254, elapsed) * (1 - smooth(0.33, 0.68, elapsed));
    const loadKnee = smooth(0.105, 0.282, elapsed) * (1 - smooth(0.34, 0.595, elapsed));
    const ld = v3(p.lungeDir.x, p.lungeDir.y);
    const jumpTime = 2 * PLAYER.jumpVz / GRAVITY;
    const jump = p.mode === 'jump' ? clamp(mt / jumpTime) : 0;
    const air = Math.sin(jump * Math.PI);
    const pushOff = p.mode === 'jump' ? Math.sin(Math.PI * clamp(mt / 0.16)) ** 2 : 0;
    const scissors = Math.sin(2 * Math.PI * jump);
    const landing = recovering && p.modeDuration === PLAYER.jumpRecover ? Math.sin(Math.PI * clamp(mt / PLAYER.jumpRecover)) : 0;
    const loaded = clamp(p.loaded / PLAYER.loadedTime);
    const split = p.mode === 'split' ? smooth(0, 0.14, mt) : loaded;
    const splitHop = p.mode === 'split' ? Math.sin(Math.PI * clamp(mt * GRAVITY / (2 * PLAYER.splitVz))) : 0;
    const stance = 1 - Math.max(lunge, air, split, landing);
    const ready = this.ready * stance * (1 - moving);
    // Поки волан у повітрі, гравець тримає атлетичну стійку: коліна зігнуті, центр мас нижче,
    // ракетка перед тілом. Після розіграшу (волан на підлозі) — знову вільна стійка.
    const alertGoal = shuttle && shuttle.z > 0.05 && !serving && !receiving && p.mode !== 'jump' ? 1 : 0;
    this.alert += (alertGoal - this.alert) * (reset ? 1 : 1 - Math.exp(-5 * Math.max(0, dt)));
    const athletic = this.alert * (1 - this.ready) * stance;
    // Повільне перенесення ваги з ноги на ногу у стійці (≈0.2 Гц), щоб поза не застигала.
    const sway = Math.sin(now * 1.27 + 1.9 * p.side) * (1 - moving) * stance;
    const pump = beat * moving * stance;
    const emote = reaction ? smooth(0.045, 0.31, reaction.age) * (1 - smooth(1.35, 1.75, reaction.age)) : 0;
    const win = reaction?.won ? emote : 0;
    const loss = emote - win;
    const fist = win * Math.sin(smooth(0.12, 0.62, reaction?.age ?? 0) * Math.PI);

    if (hit && (hit.age >= 0.45 || hit.age < 0)) hit = null;
    const sw = p.swing;
    if (sw?.phase === 'charge' && hit && hit.age > 0) hit = null;
    // У правій задній зоні нерухомий гравець тримає ракетку вгорі, поки кнопку
    // високого удару затиснуто. Низький прогноз веде кисть до волана після відпуску.
    const waitingClear = !hit && !serving && sw?.family === 'high' && sw.phase === 'charge'
      && sw.swingAt === null && sw.stroke !== 'overhead' && p.mode === 'ground'
      && p.settled >= READY.time && base.x * p.side > 0 && base.y * p.side >= 4.6;
    if (waitingClear) interception = null;
    const shot = hit?.shot ?? (waitingClear ? 'clear' : anticipate(sw, serving, Math.abs(base.y) < 2.3, jump > 0));
    const spec = FINISH[shot];
    const serve = shot.startsWith('serve-');
    const stroke = hit ? hit.stroke ?? strokeFor(hit.point.z, base.z)
      : waitingClear ? 'overhead' : sw?.stroke ?? (jump ? 'overhead' : 'side');
    const high = !serve && stroke === 'overhead';
    const low = !serve && stroke === 'under';
    // Над головою з лівого боку б'ємо «через голову»: тіло боком, ліва нога попереду,
    // як у форхенді. Спиною до сітки — лише справжній бекхенд у задньому куті (`back`).
    // Таз виходить із розвороту плавно, але замах у правому куті одразу ведемо як форхенд.
    const backArm = Math.min(back, leftCourt, arriving, recentRetreat);
    const fore = (high && backArm < 0.5) || (hit?.forehand ?? sw?.forehand ?? true);
    const sign = fore ? 1 : -1;
    const sideForehand = !serve && stroke === 'side' && fore;
    const delay = sw?.deception ? SWING.deceptionDelay : 0;
    const swingTime = sw?.phase === 'swing' ? sw.t - delay : 0;
    // Вікно контакту відкривається вже на наступному кроці після відпуску.
    const lead = sw?.swingAt != null ? 0.036 + Math.min(0.041, sw.swingAt - sw.releasedAt) : 0;
    // Після контакту ракетка не зупиняється: проводка стартує зі швидкістю, що залежить від сили
    // удару (крива Ерміта з початковим нахилом `kick`), і плавно гальмує до кінцевої пози.
    const kick = serve ? 1 : Math.min(1, 1.2 * spec.coil);
    const ft = hit ? clamp(hit.age / spec.duration) : 0;
    const follow = hit ? kick * (ft ** 3 - 2 * ft * ft + ft) + 3 * ft * ft - 2 * ft ** 3 :
      sw?.phase === 'recover' ? 1 : smooth(0.07, SWING.windowEnd, swingTime);
    let release = hit ? 1 : sw?.phase === 'recover' ? 1 :
      sw?.phase === 'charge' && sw.swingAt !== null ? smooth(-lead, 0.044, p.time - sw.swingAt - delay) :
      sw?.phase === 'swing' ? smooth(-lead, 0.044, swingTime) : 0;
    // Після відпуску тіло розкручується до прогнозованого контакту, а не за сталий час.
    if (!hit && interception && sw?.swingAt != null && sw.phase !== 'recover') {
      release = Math.max(Math.min(release, 0.25), approachCurve(interception.seconds, 0));
    }
    const recover = hit ? smooth(spec.duration * 0.86, 0.275 + 0.15 * spec.coil, hit.age) :
      sw?.phase === 'recover' ? smooth(0, SWING.recover, sw.t) : 0;
    // Короткі удари готуються спокійніше: ракетка виходить уперед за ~0.22 с, а не ривком.
    const gentle = 1 - smooth(0.2, 0.5, spec.coil);
    const load = hit ? 1 : sw?.phase === 'charge' ? Math.max(release, smooth(0, 0.125 + 0.1 * gentle, sw.t)) : sw ? 1 : air * 0.88;
    const action = (serving ? 1 : load) * (1 - recover);
    // Вага overhead-підготовки для замаху, тип якого ще не визначено.
    const lift = high || low || serve || (sideForehand && (hit || interception)) ? 0 : this.overhead;
    const coil = (spec.coil + Math.max(0, FINISH.clear.coil - spec.coil) * lift)
      * (sw?.phase === 'charge' ? 0.78 + 0.22 * sw.power : 1);
    const prep = action * (1 - release);
    const contact = action * release * (1 - follow);
    const finishWeight = action * follow;
    const target = hit?.point ?? shuttle;
    const focus = shuttle ?? target;
    const look = focus ? sub(focus, add(base, v3(0, 0, 1.64))) : local(0, 1);
    const gazeX = clamp(look.x / Math.max(0.65, Math.hypot(look.x, look.y)), -1, 1) * (1 - emote);
    const gazeZ = clamp(look.z / Math.max(0.55, len(look)), -1, 1) * (1 - emote) + 0.45 * win - 0.95 * loss;

    // Під час відступу відкриваємо стегна, при ударі плечі наздоганяють таз.
    // На виході в протилежний кут не розвертаємося на інший бік за один замах.
    const opposite = high ? smooth(0, 0.72, pivot * (fore ? 1 : -1)) : 0;
    // У задній зоні замах над головою продовжує бічний розворот, а не скасовує його.
    const windupYaw = (fore ? -0.96 + (high ? 0.45 * pivot * facing : 0) : 1.34) * (1 - opposite) + 0.42 * pivot * opposite;
    const twist = (prepWeight: number, contactWeight: number) => windupYaw * prepWeight * coil
      + (fore ? 0.38 : 1.15 + 0.5 * back) * contactWeight + (fore ? 0.91 : -0.24) * finishWeight * coil;
    const turn = twist(prep, contact);
    // Кінетичний ланцюг: таз розкручується першим, груди — із запізненням. Над головою плечі
    // заводяться далі за таз, тож у замаху видно скрутку плечі–таз, яка розкручується до контакту.
    const lagged = release * release;
    const prepChest = action * (1 - lagged);
    const turnChest = twist(prepChest, action * lagged * (1 - follow))
      - (high && fore ? 0.2 * coil * prepChest * (1 - back) : 0);
    const reachYaw = 0.22 + 0.69 * Math.acos(clamp(ld.x * p.side, -1, 1));
    // Замах заміщує розворот під час відступу. Не додаємо два повні повороти.
    // У справжньому бекхенді спина до сітки тримається й під час замаху.
    const approachYaw = pivot * facing * (1 - action + back * prep) * (1 - lunge);
    const stepYaw = reachYaw * lunge;
    const hipsGoal = clamp(1.48 * approachYaw + 0.13 * pump + 0.66 * turn
      - 0.32 * scissors + stepYaw - 0.38 * ready, -1.55, 2.35);
    const chestGoal = -0.3 * ready + 1.32 * approachYaw - 0.12 * pump + turnChest - 0.21 * scissors
      - 0.13 * gazeX * p.side + stepYaw * (0.78 - 0.32 * action);
    // Відштовхування починається тазом. Плечі можуть випередити його під час
    // удару, але залишаються в межах одного повороту й не стрибають між кадрами.
    const rotate = (previous: number, goal: number, rate: number) => reset ? goal :
      previous + clamp(goal - previous, -rate * dt, rate * dt);
    const preparingJumpSmash = shot === 'smash-jump' && (sw !== null || hit !== null);
    const jumpSmash = this.jumpSmash = p.mode === 'jump' ? rotate(this.jumpSmash, Number(preparingJumpSmash), 9) : 0;
    // Починаємо розгинати ноги після удару, а при промаху — до кінця польоту.
    const beforeLanding = 1 - smooth(0.52, 0.94, jump);
    const afterContact = hit ? smooth(0.025, 0.23, hit.age) : 0;
    const tuckHeels = smooth(0.12, 0.43, jump) * Math.min(beforeLanding, 1 - afterContact);
    const hipYaw = this.pelvis = rotate(this.pelvis, hipsGoal, 11.5);
    const chestYaw = this.chest = rotate(this.chest, clamp(chestGoal, hipYaw - 0.55, hipYaw + 0.55), 15);
    const hipAxis = local(Math.cos(hipYaw) * 0.121, Math.sin(hipYaw) * 0.121, -0.018 * pump);
    const deep = target ? smooth(1.12, 0.12, target.z - base.z) * contact : 0;
    const impact = loaded * smooth(0, 0.047, (1 - loaded) * PLAYER.loadedTime);
    // Прискорення (різниця між миттєвою і згладженою швидкістю): у нього нахиляється тулуб
    // і трохи опускається таз на відштовхуванні.
    const push = sub(velocity, this.velocity);
    const pushing = clamp(len(push) / 1.1) * (p.mode === 'ground' || recovering ? 1 : 0);
    const grounded = p.mode === 'ground' ? 1 - lunge : 0;
    const crouch = 0.104 * lunge + 0.213 * loadKnee + 0.105 * landing + 0.097 * impact + 0.064 * this.braking
      + 0.047 * (1 - p.balance) + 0.093 * deep * (1 - lunge) + 0.075 * ready
      // Над головою ноги розгинаються в контакт: присід стійки й завантаження зникають до удару.
      + 0.048 * athletic * (1 - 0.6 * run) * (1 - (contact + finishWeight) * Number(high))
      + 0.03 * prep * Number(high) * grounded + 0.02 * pushing
      // Відштовхування у стрибку: таз іде вгору повільніше за центр мас сима — коліна ще зігнуті
      // в перших кадрах польоту й розгинаються вибухово. Лише вигляд: висота й час стрибка ті самі.
      + 0.12 * pushOff;
    const bounce = 0.034 * (1 - 2 * beat * beat) * moving * stance + 0.008 * breath;
    // Ножиці: удар над головою з землі в задній зоні (гравець боком). Ноги відриваються в момент
    // контакту, права (задня) летить уперед, ліва назад; приземлення — права попереду.
    if (reset) this.kickAt = -1;
    const hitStart = hit ? now - hit.age : -1;
    if (hit && high && hit.age < 0.05 && pivot < -0.4 && p.mode === 'ground' && Math.abs(this.kickAt - hitStart) > 0.06) this.kickAt = hitStart;
    const kickT = this.kickAt >= 0 ? Math.max(0, now - this.kickAt) / KICK : 2;
    const kicking = kickT >= 0 && kickT < 1 && p.mode === 'ground';
    const hop = kicking ? Math.sin(Math.PI * kickT) : 0;
    let hip = add(base, local(0.029 * pump + 0.013 * sway, -0.038, 0.889 + bounce - crouch + 0.045 * air + 0.044 * win + 0.05 * hop));
    hip = add(hip, ld, 0.065 * lunge + 0.112 * loadKnee);
    const hipL = sub(hip, hipAxis);
    const hipR = add(hip, hipAxis);

    // Кожна стопа зберігає і точку опори на корті, і напрямок носка.
    // Змінюємо їх тільки при перенесенні ноги, навіть коли гравець гальмує.
    const sockets = [hipL, hipR];
    const spread = 0.286 - 0.134 * moving + 0.156 * chasse + 0.078 * this.braking - 0.08 * ready
      + 0.05 * athletic * (1 - moving);
    // Над головою в задній зоні стопи лишаються в боковій стійці (ліва попереду),
    // поки таз розкручується до контакту: удар іде над поставленими ногами.
    const approachStance = 1.48 * pivot * facing * (1 - lunge);
    const sideStance = (high || back > 0) && p.mode === 'ground' && !hit
      ? (pivot < 0 ? Math.min(hipYaw, approachStance) : Math.max(hipYaw, approachStance)) : hipYaw;
    // Розворот стійки обмежуємо за швидкістю: зміна режиму (удар, висока подача) не перекидає
    // місця стоп за кадр, і стопа, що приземлюється, не смикається за ними.
    const stanceYaw = this.stanceYaw = rotate(this.stanceYaw, clamp(sideStance, -1.35, 1.35 + back) * (1 - 0.75 * lunge), 14);
    // Обличчям туди, куди дивиться таз: у бекхенді — у задній кут.
    const face = local(-Math.sin(stanceYaw), Math.cos(stanceYaw));
    const across = local(Math.cos(stanceYaw), Math.sin(stanceYaw));
    const home = (s: number) => {
      const width = spread + (0.373 - spread) * split;
      const stagger = 0.048 * (1 - moving) + 0.126 * (serve ? action : 0) - 0.27 * ready;
      const normal = add(add(base, across, s * width), local(0, s * stagger));
      // Бекхенд: права нога — крок у кут, ліва позаду, ближче до сітки.
      const corner = add(add(base, across, s * 0.13), face, s > 0 ? 0.36 : -0.3);
      return lerp(normal, corner, back);
    };
    const heading = (s: number) => {
      const normal = s * (0.32 + 0.14 * split) - 0.83 * stanceYaw + 0.19 * lateral * moving;
      return normal + (-stanceYaw - (s > 0 ? 0 : 0.9) - normal) * back;
    };
    if (!this.feet.length) {
      this.feet = [-1, 1].map(s => newFoot(home(s), heading(s)));
      this.nextStep = lateral < 0 && !retreat ? 0 : 1;
    }
    const airborne = p.mode === 'jump' || p.mode === 'split';
    const takeoff = airborne && !this.launch;
    const landed = !airborne && this.launch !== null;
    const firstLunge = lunging && Math.abs(now - elapsed - this.lungeStart) > 0.04;
    if (firstLunge) this.lungeStart = now - elapsed;
    if (takeoff || firstLunge) {
      this.launch = takeoff ? base : null;
      for (const f of this.feet) {
        f.start = f.point;
        f.duration = 0;
      }
    }
    if (kicking && this.kickFrom !== this.kickAt) {
      this.kickFrom = this.kickAt;
      for (const f of this.feet) {
        f.start = f.point;
        f.duration = 0;
      }
    }
    if (!kicking && this.kickAt >= 0 && dt > 0) {
      // Приземлились: стопи на підлозі, далі звичайні кроки.
      this.kickAt = -1;
      this.sinceStep = 0.1;
      for (const f of this.feet) f.point = v3(f.point.x, f.point.y);
    }
    if (landed) {
      this.launch = null;
      this.sinceStep = 0.275;
      this.nextStep = lateral < 0 ? 1 : 0;
      for (const f of this.feet) f.point = v3(f.point.x, f.point.y);
    }

    // Інтервал між кроками коротший за час переносу тільки під час бігу.
    const interval = 0.5 / frequency;
    const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);
    if (!airborne && !lunging && !kicking && dt > 0 && !reset) {
      this.sinceStep += dt;
      const walking = speed > 0.12;
      if (this.sinceStep > 0.46 && walking) this.nextStep = lateral < -0.2 && !retreat ? 0 : 1;
      const next = this.feet[this.nextStep];
      const s = this.nextStep ? 1 : -1;
      const gather = (f: Foot, side: number) =>
        distance(f.point, home(side)) > 0.095 || Math.abs(f.yaw - heading(side)) > 0.55;
      if (!walking && !gather(next, s) && gather(this.feet[1 - this.nextStep], -s)) this.nextStep = 1 - this.nextStep;
      // Після кросоверу ноги схрещені: першою виходить нога, що не переступала (розплутує стійку).
      const sep = dot(sub(this.feet[1].point, this.feet[0].point), across);
      const crosser = this.feet.findIndex(f => f.cross > 0);
      if (sep < 0.1 && crosser >= 0 && this.feet.every(f => f.duration === 0)) this.nextStep = 1 - crosser;
      for (const i of [this.nextStep, 1 - this.nextStep]) {
        const f = this.feet[i];
        if (f.duration > 0) continue;
        const far = distance(f.point, sockets[i]) > 0.405;
        const due = i === this.nextStep && (walking ? this.sinceStep >= interval :
          this.sinceStep >= 0.18 && gather(f, i ? 1 : -1));
        if (!due && !far) continue;
        // Після приземлення спершу робимо короткий крок. Якщо опорна нога
        // вже повністю витягнута, інша має швидше закінчити перенос.
        const other = this.feet[1 - i];
        const remaining = other.duration - other.elapsed;
        if (remaining > 0.088) {
          const ratio = 0.088 / remaining;
          other.elapsed *= ratio;
          other.duration *= ratio;
        }
        f.elapsed = 0;
        f.duration = landed ? 0.145 : walking ? interval * (0.69 + 0.47 * run) : 0.157;
        // Переступає нога, що позаду відносно руху в системі тазу.
        // Рішення приймаємо на весь крок: кросовер, вихід зі схрещеної стійки або звичайний крок.
        const crossed = crosser === 1 - i && sep < 0.1;
        f.cross = crossed ? -1 : Number(!landed && cross > 0.5 && dot(direction, across) * (i ? 1 : -1) < 0);
        f.gap = f.cross === 0 && this.feet[1 - i].cross === 0 ? retreat * smooth(0.56, 0.88, Math.abs(dot(direction, across))) * smooth(1.6, 2.6, motion) : 0;
        this.sinceStep = landed ? 0.102 : 0;
        this.nextStep = 1 - i;
        break;
      }
    }

    const place = (i: number, s: number) => {
      const f = this.feet[i];
      const socket = sockets[i];
      if (!reset && dt === 0) return f.point;
      let point = f.point;
      let yaw = heading(s);
      let swinging = false;
      if (airborne) {
        const rise = smooth(0, p.mode === 'jump' ? 0.16 : 0.125, mt);
        const start = add(f.start, sub(base, this.launch ?? base));
        // Split-step — справжній підскок: стопи відриваються майже на висоту таза й трохи підтягуються.
        const hopZ = p.mode === 'split' ? Math.max(0, base.z - 0.006) * 0.85 + 0.016 * splitHop : 0;
        const flightFoot = add(home(s), local(0, -s * 0.34 * scissors, air * (0.19 - s * 0.065) + hopZ));
        if (jumpSmash > 0) {
          // Ціль відносно таза: гомілки йдуть назад, а права й ліва стопи трохи рознесені.
          const raisedHeel = add(add(socket, face, -0.51 + s * 0.025), across, s * 0.045);
          raisedHeel.z -= 0.48 + s * 0.025;
          const landingFoot = lerp(home(s), add(base, across, s * 0.165), 0.3);
          const smashFoot = lerp(landingFoot, raisedHeel, tuckHeels);
          point = lerp(flightFoot, smashFoot, jumpSmash);
          yaw += (-stanceYaw - yaw) * tuckHeels * jumpSmash;
        } else {
          point = flightFoot;
        }
        const ahead = smooth(0.55, 1, p.mode === 'jump' ? jump : split) * 0.052;
        // Згладжена швидкість: сим обнуляє швидкість у повітрі, коли гравець упирається в сітку чи межу,
        // і сира `p.vel` перекидала стопи на 16 см за кадр.
        point = lerp(start, add(point, this.velocity, ahead), rise);
        swinging = point.z > 1e-6;
      } else if (kicking) {
        const target = add(home(s), local(0, s * 0.12));
        point = lerp(f.start, target, smooth(0, 1, kickT));
        point.z = Math.max((s > 0 ? 0.13 : 0.075) * hop, f.start.z * (1 - smooth(0, 0.3, kickT)));
        swinging = true;
      } else if (lunging) {
        const leadFoot = s > 0;
        const land = leadFoot ? plantAt : 0.27;
        const releaseAt = leadFoot ? 0.43 : 0.335;
        const returnAt = leadFoot ? 0.64 : 0.535;
        const progress = smooth(leadFoot ? 0 : 0.026, land, elapsed);
        if (elapsed < land || firstLunge || elapsed - dt < land) {
          // Задня нога відштовхується, відривається від підлоги й стає на носок.
          // Ціль — там, де буде база в момент постановки (за моделлю гальмування випаду з сима), а не
          // там, де вона зараз: інакше стопа доїжджає до цілі, що рухається, і п'ята ковзає по корту.
          // Решту ходу після постановки бере таз і коліно.
          const lane = add(p.mode === 'lunge' ? lungeBase(p, base, alpha, land) : base, v3(-ld.y, ld.x), s * 0.133);
          const target = add(lane, ld, leadFoot ? 0.805 : -0.726);
          // Передня п'ята доходить до цілі по горизонталі трохи раніше, ніж торкається корту.
          point = lerp(f.start, target, leadFoot ? smooth(0, land * 0.92, elapsed) : progress);
          // Задня стопа перед постановкою вже не їде вперед, а лише опускається на носок.
          if (!leadFoot && progress > 0.88 && !firstLunge) point = v3(f.point.x, f.point.y, point.z);
          point.z += (leadFoot ? 0.151 : 0.085) * Math.sin(Math.PI * progress);
          yaw = Math.atan2(ld.x * p.side, -ld.y * p.side) - (leadFoot ? 0 : 1.48);
          swinging = progress > 0;
        } else if (elapsed > releaseAt && elapsed - dt < returnAt) {
          if (elapsed - dt <= releaseAt) f.start = f.point;
          const gather = smooth(releaseAt, returnAt, elapsed);
          const ready = add(base, local(s * 0.286, s * 0.048));
          point = lerp(f.start, lerp(ready, home(s), moving * gather), gather);
          point.z += (leadFoot ? 0.106 : 0.072) * Math.sin(Math.PI * gather);
          if (!leadFoot && gather < 0.16) yaw = f.yaw;
          swinging = true;
        }
        this.sinceStep = 0.135;
        this.nextStep = 0;
      } else if (f.duration > 0) {
        // Прогнозуємо приземлення за швидкістю гравця. Після зміни напрямку
        // переплановуємо лише решту дуги, не пересуваючи точку відштовхування.
        // Стопа доходить до місця опори трохи раніше, ніж торкається підлоги:
        // останні 14% кроку вона лише опускається, без ковзання по корту.
        const settle = 0.86;
        const prev = smooth(0, f.duration * settle, f.elapsed);
        f.elapsed = Math.min(f.duration, f.elapsed + dt);
        const t = f.elapsed / f.duration;
        const progress = smooth(0, settle, t);
        const ahead = f.duration - f.elapsed + 0.059;
        // Кросовер: задня відносно руху стопа виноситься вперед (куди дивиться таз) і переступає
        // через лінію опорної ноги, обходячи її спереду, щоб ноги не проходили одна крізь одну.
        const trailing = Math.max(0, f.cross);
        const goal = trailing > 0 ? lerp(home(s), add(add(base, across, 0.15 * s), face, 0.3), trailing) : home(s);
        let target = add(goal, velocity, ahead);
        // При відході назад боком приставний крок іде вздовж осі тазу: точку приземлення
        // тримаємо по свій бік від опорної ноги (пряма дуга від старту тоді теж не перетинає її).
        const other = this.feet[1 - i];
        const plain = f.cross === 0 && other.cross === 0;
        if (f.gap > 0) {
          const gap = dot(sub(target, other.point), across) * s;
          target = add(target, across, Math.max(0, 0.192 * f.gap - gap) * s);
        }
        // Виходячи зі схрещеної стійки, ставимо стопу знову по свій бік від опорної, не впритул.
        if (f.cross < 0 && other.duration === 0) {
          const gap = dot(sub(target, other.point), across) * s;
          target = add(target, across, Math.max(0, 0.2 - gap) * s);
        }
        // У приставному кроці задня стопа наближається до передньої,
        // але не перетинає її. Звичайний крок не перетинає опорну ногу; виняток — лише крок-кросовер.
        // Обмежуємо ціль, а не точку: стопа, що стартує зі схрещеної стійки, переходить на свій бік
        // за крок, а не стрибком за кадр (було 19 см за кадр). Опорна стоїть — лерп між двома точками
        // по свій бік від неї теж лишається по свій бік.
        if (plain && chasse > 0) {
          const gap = (target.x - other.point.x) * p.side * s;
          target.x += Math.max(0, 0.192 * chasse - gap) * p.side * s * chasse;
        }
        point = lerp(f.point, target, (progress - prev) / Math.max(1e-8, 1 - prev));
        const arc = (u: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, u) / settle)) ** 2;
        // Розплутуючи стійку, стопа обходить опорну позаду (та стоїть попереду).
        point = add(point, face, 0.1 * f.cross * (arc(t) - arc((f.elapsed - dt) / f.duration)));
        point.z = (0.068 + 0.102 * run - 0.046 * chasse) * Math.sin(Math.PI * t) ** 1.35;
        if (t >= 1) f.duration = 0;
        swinging = true;
      }

      if (swinging) {
        // Запас згину перед приземленням. Після контакту коригуємо висоту
        // таза, а не позицію взуття. Досяжність рахуємо від уже опущеного
        // таза, тож відстала стопа не перескакує до нього за один кадр.
        // Стопа, що ще не відірвалась (перший кадр ножиць чи випаду), стоїть: якщо таз пішов угору,
        // його опускає `sink`, а не тягне взуття по корту (було до 5 см за кадр).
        if (point.z > 1e-6 || f.point.z > 1e-6) {
          const reach = Math.sqrt(Math.max(0.001, 0.955 ** 2 - (point.z - socket.z + this.sink) ** 2));
          const horizontal = limit(v3(point.x - socket.x, point.y - socket.y), reach);
          point = v3(socket.x + horizontal.x, socket.y + horizontal.y, point.z);
        }
        point = v3(point.x, point.y, Math.max(0, point.z));
        f.yaw = rotate(f.yaw, yaw, 13);
      }
      f.point = point;
      return point;
    };
    const footL = place(0, -1);
    const footR = place(1, 1);
    const ceiling = (h: Vec3, f: Vec3) => f.z + Math.sqrt(Math.max(0, 0.959 ** 2 - distance(h, f) ** 2));
    // Таз опускається одразу, щойно нога не дістає опори, а піднімається
    // плавно: коли відстала стопа відривається, тіло не підскакує.
    const needed = Math.max(0, hipL.z - ceiling(hipL, footL), hipR.z - ceiling(hipR, footR));
    const compress = this.sink = reset ? needed : Math.max(needed, this.sink - 1.4 * Math.max(0, dt));
    hip.z -= compress;
    hipL.z -= compress;
    hipR.z -= compress;
    const toeDir = (f: Foot) => local(Math.sin(f.yaw), Math.cos(f.yaw));
    const toeDirL = toeDir(this.feet[0]);
    const toeDirR = toeDir(this.feet[1]);
    const kneeL = joint(hipL, footL, toeDirL, 0.47, 0.50);
    const kneeR = joint(hipR, footR, toeDirR, 0.47, 0.50);

    let lean = local(0.038 * pump - 0.088 * sign * prep * Number(high),
      0.116 + 0.06 * ready + 0.035 * athletic + 0.079 * loss - 0.105 * win - 0.105 * prep * Number(high)
        + (0.108 + 0.06 * Number(high)) * finishWeight * coil);
    lean = add(lean, direction, (0.15 * run * (1 - 0.65 * prep) - 0.158 * this.braking) * (1 - lunge));
    lean = add(lean, push, 0.075 * (1 - lunge));
    // Випад: тулуб нахилений, але груди відкриті й спина пряма — не «складаємося» над коліном.
    lean = add(lean, ld, 0.205 * lunge);
    if (target && contact > 0) {
      const reach = sub(target, hip);
      reach.z = 0;
      lean = lerp(lean, scale(unit(reach), 0.145 + 0.23 * deep + 0.07 * lunge), contact * smooth(0.53, 1.25, len(reach)));
    }
    lean = limit(lean, 0.457);
    this.lean = lean = reset ? lean : add(this.lean, limit(sub(lean, this.lean), 3.6 * dt));
    const shoulders = add(hip, v3(lean.x, lean.y, Math.sqrt(0.555 ** 2 - dot(lean, lean)) + 0.004 * breath));
    const roll = high ? 0.077 * contact - 0.046 * prep : -0.045 * contact;
    this.roll = rotate(this.roll, roll - 0.064 * lunge - 0.044 * finishWeight * coil + 0.018 * pump, 1.9);
    const shoulderAxis = scale(unit(local(Math.cos(chestYaw), Math.sin(chestYaw), this.roll / 0.205)), 0.205);
    const shL = sub(shoulders, shoulderAxis);
    const shR = add(shoulders, shoulderAxis);
    const head = add(add(shoulders, local(0, 0.044 + 0.067 * loss, 0.235 + 0.032 * gazeZ - 0.049 * loss)),
      v3(0.058 * gazeX + lean.x * 0.18, lean.y * 0.17, 0));

    let free = local(-0.205 - 0.092 * chasse, 0.302 - 0.29 * pump, -0.26 + 0.052 * pump + 0.015 * breath);
    const leftReach = smooth(0, 0.48, -ld.x * p.side);
    const counter = lunge * (1 - leftReach);
    free = lerp(free, add(local(-0.105, -0.17, -0.08), ld, -0.535), counter);
    free = add(free, local(-1.09 * counter * (1 - lunge)));
    // Вільна рука в атлетичній стійці трохи піднята вперед для балансу, у split-step розводиться.
    free = lerp(free, local(-0.25, 0.31, -0.19), athletic * (1 - action) * (1 - moving));
    free = add(free, local(-0.05, 0.02, 0.07), splitHop * (1 - action));
    free = lerp(free, local(0.27 * pivot, 0.36, -0.04 + 0.085 * pump), sideways * (1 - action));
    free = lerp(free, local(-0.24, 0.34, -0.02), ready);
    const guide = high && fore ? local(-0.105, 0.336, 0.509) : local(-0.295, fore ? 0.33 : -0.28, -0.146);
    free = lerp(free, guide, prep * (1 - lunge));
    free = lerp(free, local(-0.14, 0.188, -0.41), (contact + finishWeight) * (1 - lunge));
    if (serve) {
      const hold = target && serving ? target : add(base, local(0.15, 0.35, 1));
      free = lerp(free, sub(hold, shL), prep + contact);
    }
    free = lerp(free, local(-0.259, 0.119, 0.28 + 0.268 * fist), win);
    free = lerp(free, local(-0.109, 0.071, -0.627), loss);
    let handL = add(shL, limit(free, ARM));
    const freePole = lerp(local(-0.74, -0.42, -1), local(0.22, -0.95, -0.05), counter);
    let elbowL = joint(shL, handL, freePole, 0.325, 0.348);
    // У випаді під бекхенд лікоть веде рух, а кисть лишається перед ним.
    // Обидва сегменти обертаються разом із грудною кліткою.
    const tuck = leftReach * smooth(0, 0.76, lunge) * (1 - emote);
    if (tuck > 0) {
      const outward = local(-Math.cos(chestYaw), -Math.sin(chestYaw));
      const forward = local(-Math.sin(chestYaw), Math.cos(chestYaw));
      const upper = add(add(scale(outward, 0.63), forward, -0.21), v3(0, 0, -0.75));
      const lower = add(add(scale(outward, 0.42), forward, 0.87), v3(0, 0, -0.22));
      const bend = (bone: Vec3, goal: Vec3) => unit(lerp(unit(bone), unit(goal), tuck));
      const forearm = bend(sub(handL, elbowL), lower);
      elbowL = add(shL, bend(sub(elbowL, shL), upper), 0.325);
      handL = add(elbowL, forearm, 0.348);
    }

    const left = this.left = poseArm(shL, elbowL, handL, reset ? null : this.left, dt, 13);
    elbowL = left.elbow;
    handL = left.hand;

    // Куди цілиться удар (відносно правого плеча) і де буде кисть у контакті.
    const nominal = high ? local(0.16 * sign, 0.38, 1.04) :
      low ? local(0.4 * sign, 0.675, -0.77) : local(0.62 * sign, 0.654, -0.115);
    const preview = !hit && interception ? sub(interception.point, shR) : null;
    const approaching = interception !== null && preview !== null && len(preview) < 1.5 && interception.seconds < 0.125;
    const reachable = target !== null && len(sub(target, shR)) < 1.46;
    const aim = hit ? sub(hit.point, shR) : approaching ? preview! :
      reachable ? sub(target, shR) : nominal;
    const aimed = hit !== null || approaching || reachable;
    // Волан під плечем або позаду нього (випад проносить тіло повз точку контакту): кисть лишається
    // позаду волана, обід дивиться вперед-униз. Інакше кисть виходила вперед, і напрям ракетки
    // в контакті перекидався назад за кілька кадрів — ривок 60–85° на кадрі удару.
    const ahead = -p.side * aim.y;
    const poleForward = high || !fore ? 0.21 : 0.21 - 0.56 * (1 - smooth(0.05, 0.3, ahead));
    const wristPole = serve && shot !== 'serve-high' ? local(1, 0.14, 0.22) :
      local(0.34 * sign, poleForward, high ? -0.54 : -0.96);
    const extension = clamp(len(aim) - SHAFT + 0.065, Math.max(0.365, SHAFT - len(aim) + 0.005), ARM);
    const wrist = joint(v3(), aim, wristPole, extension, SHAFT);
    const strike = unit(sub(aim, wrist));

    let grip = local(0.134 + 0.047 * chasse, 0.327 + 0.18 * pump, -0.249 - 0.072 * pump + 0.013 * breath);
    let shaft = unit(local(0.363, 0.47, 0.809 + gazeZ * 0.19));
    grip = lerp(grip, add(local(0.045, 0, -0.286), ld, 0.566), lunge);
    shaft = lerp(shaft, add(ld, local(0, 0, -0.22)), lunge);
    // Атлетична стійка: ракетка перед тілом на рівні грудей, головка вгору.
    const front = athletic * (1 - action) * (1 - 0.6 * moving);
    grip = lerp(grip, local(0.105, 0.37, -0.185 + 0.012 * breath), front);
    shaft = lerp(shaft, unit(local(0.17, 0.5, 0.85)), front);
    grip = add(grip, local(0, 0.03, 0.06), splitHop * (1 - action));
    grip = lerp(grip, local(-0.26 * pivot, -0.23, 0.095 + 0.08 * pump), sideways * (1 - action));
    shaft = lerp(shaft, local(-0.36 * pivot, -0.32, 0.88), sideways * (1 - action));
    grip = lerp(grip, local(0.2, 0.34, 0.1), ready);
    shaft = lerp(shaft, unit(local(0.12, 0.42, 0.9)), ready);
    let wind: Vec3;
    let cock: Vec3;
    if (serve && shot !== 'serve-high') {
      wind = local(0.305, 0.22, -0.176);
      cock = local(-0.87, -0.11 - coil, -0.48);
    } else if (high) {
      wind = fore ? local(0.117 + 0.032 * coil, -0.235 * coil, 0.19 + 0.148 * coil) : local(-0.354, 0.235, 0.12);
      cock = waitingClear ? local(0.25, -0.65, 0.72)
        : fore ? local(-0.32, -0.91, -0.26 * coil) : local(-0.79, -0.38, -0.43);
    } else if (low || serve) {
      wind = fore ? local(0.245, -0.41 * coil, -0.436) : local(-0.445, 0.232, -0.32);
      cock = local(0.54 * sign, -0.85 * coil, -0.58);
    } else {
      // Outside the right shoulder, a block keeps the hand in front.
      // A drive draws it farther back before the shoulder turns into the shuttle.
      wind = fore ? local(0.25 + 0.23 * coil, 0.27 - 0.69 * coil, -0.17) : local(-0.38, 0.31, -0.14);
      cock = fore ? local(0.59 + 0.2 * coil, -1.02 * coil, 0.68 - 0.34 * coil) : local(-0.68, -0.9 * coil, 0.67);
      if (lift > 0) {
        wind = lerp(wind, fore ? local(0.117 + 0.032 * coil, -0.235 * coil, 0.19 + 0.148 * coil) : local(-0.354, 0.235, 0.12), lift);
        cock = lerp(cock, fore ? local(-0.32, -0.91, -0.26 * coil) : local(-0.79, -0.38, -0.43), lift);
      }
    }
    // Справжній бекхенд (у системі грудей): кисть біля лівого боку голови, лікоть угору в бік
    // волана, обід опущений за спину. Звідси передпліччя встигає розігнатися до контакту,
    // і ракетка не розтягується (раніше кисть у кадрі контакту була за 1.04 м від волана).
    const chestRight = local(Math.cos(chestYaw), Math.sin(chestYaw));
    const chestFront = local(-Math.sin(chestYaw), Math.cos(chestYaw));
    const bodyFrame = (r: number, f: number, u: number) => add(add(scale(chestRight, r), chestFront, f), v3(0, 0, u));
    if (backArm > 0 && !serve && !sideForehand) {
      wind = lerp(wind, bodyFrame(-0.19, 0.1, 0.41), backArm);
      cock = lerp(cock, bodyFrame(-0.2, -0.3, -0.9), backArm);
    }
    // Короткі удари (сітка, коротка подача, блок, підставка): ракетка готується рано й близько
    // за точкою контакту, тож сам удар — короткий контрольований рух без зайвого замаху.
    // Лише коли контакт попереду: волан збоку чи позаду корпусу (випад повз нього) так не грають.
    const compact = aimed ? gentle * smooth(0.3, 0.5, -p.side * aim.y) : 0;
    const approachWeight = approaching
      ? approachCurve(interception!.seconds, serve ? 1 : Math.max(compact, gentle), !fore, serve) : 0;
    if (compact > 0) {
      // Кисть відходить назад уздовж лінії ракетки, але не ближче до плеча, ніж у контакті:
      // рука не складається до упору, і після контакту передпліччя не «вистрілює».
      // Поки волан далеко, кисть чекає перед тілом (не далі 0.5 м від плеча), головка ракетки вгорі.
      const back13 = add(wrist, strike, -0.13);
      // Подача: короткий маятник — кисть на півдорозі до контакту, головка ракетки внизу позаду.
      const servePrep = serve ? 0.8 : 1;
      wind = lerp(wind, limit(scale(unit(back13), Math.max(len(back13), len(wrist))), 0.5), compact * servePrep);
      cock = lerp(cock, serve ? add(strike, local(0, -0.5, 0)) : add(strike, v3(0, 0, 1.1)), compact * servePrep);
    }
    // Коли гра знає, коли й де буде контакт, руку з ракеткою до нього веде прогноз (`approachWeight`),
    // а не фаза замаху сима: інакше рука доходить до волана за кадр до контакту й зупиняється.
    const armRelease = approachWeight > 0 && !hit ? 0 : release;
    const armPrep = action * (1 - armRelease);
    const armContact = action * armRelease * (1 - follow);
    grip = lerp(grip, wind, armPrep);
    shaft = lerp(shaft, unit(cock), armPrep);

    const [x, y, z] = spec.hand;
    const [rx, ry, rz] = spec.shaft;
    const through = local(fore ? x : -x - 0.21, y, z);
    const followAxis = unit(local(rx * sign, ry, rz));
    const snap = shot === 'frame' && hit ? 0.19 * Math.sin(86 * hit.age) : 0;
    grip = add(scale(grip, 1 - finishWeight - armContact), through, finishWeight);
    shaft = add(scale(shaft, 1 - finishWeight - armContact), add(followAxis, local(0, 0, snap)), finishWeight);

    // Розв'язуємо трикутник плече–кисть–обід у точці контакту, навіть під час випаду.
    // Дуга проводки йде попереду тіла, а не навпростець крізь нього.
    if (armContact > 0 || approachWeight > 0) {
      const arc = 4 * follow * (1 - follow) * coil;
      grip = add(grip, wrist, armContact);
      grip = add(grip, local(0, 0.265, high ? 0.08 : 0), arc * action);
      shaft = add(shaft, strike, armContact);
      shaft = add(shaft, local(0, 0.63, 0), arc * action);
      // Move the wrist and racket together toward the forecast contact.
      const anticipation = approachWeight * (1 - armContact);
      grip = lerp(grip, wrist, anticipation);
      shaft = slerp(shaft, strike, anticipation);
    }
    grip = lerp(grip, local(0.414, 0.073, 0.315), win);
    shaft = lerp(shaft, local(0.29, 0.01, 0.96), win);
    grip = lerp(grip, local(0.142, 0.121, -0.615), loss);
    shaft = lerp(shaft, local(0.24, 0.25, -0.93), loss);
    const targetHand = add(shR, limit(grip, ARM));
    let elbowPole = lerp(local(0.79, -0.45, -1), local(0.95, -0.71, 0.09), high ? prep : lift * prep);
    elbowPole = lerp(elbowPole, bodyFrame(0.3, 0.6, 0.7), backArm * prep);
    let targetElbow = joint(shR, targetHand, elbowPole, 0.325, 0.348);
    // Лікоть веде удар: ще в замаху плече виходить у положення контакту, а передпліччя
    // з ракеткою лишається позаду й наздоганяє його на розгоні. У бекхенді це головне джерело руху.
    const elbowLead = aimed && !hit ? (0.32 * Number(high) * (1 - backArm) + 0.7 * backArm) * (1 - compact) * action * (1 - follow) : 0;
    if (elbowLead > 0) {
      const strikeElbow = add(shR, joint(v3(), wrist, local(0.79, -0.45, -1), 0.325, 0.348));
      targetElbow = lerp(targetElbow, strikeElbow, elbowLead);
    }
    const right = this.right = poseArm(shR, targetElbow, targetHand, reset ? null : this.right, dt, 21);
    const { elbow: elbowR, hand: handR } = right;
    shaft = add(shaft, sub(targetHand, handR), armContact / SHAFT);
    // На краю фізичної зони досяжності віддаємо пріоритет контакту з воланом.
    const correction = hit ? Math.max(0, len(aim) - ARM - SHAFT) * contact : 0;
    // Після контакту обід продовжує дугу, навіть якщо напрями замаху й проводки протилежні.
    const impactAxis = hit?.age === 0 ? sub(hit.point, handR) : null;
    let goal = impactAxis ?? add(scale(unit(shaft), SHAFT), unit(aim), correction);
    // Ракетка повертається до волана пізніше, ніж рука: обід приходить у точку контакту на самому контакті.
    const latePower = serve ? RACKET_LATE_POWER_SERVE : RACKET_LATE_POWER * (1 - compact) + compact;
    if (preview && approachWeight > 0) {
      const late = approachWeight ** latePower;
      goal = slerp(goal, sub(add(shR, preview), handR), late);
    } else if (!hit && sw?.swingAt != null && target && len(sub(target, shR)) < 1.55) {
      const approach = smooth(-0.085, -0.015, now - sw.swingAt - delay) * (1 - follow);
      goal = lerp(goal, sub(target, handR), approach);
    }
    // Бекхенд: від відпуску до контакту лише кілька кадрів, а ракетку треба розвернути на ~130°.
    // Тож обід наводимо за часом до контакту: рівна кутова швидкість (не більша за ліміт), з якою
    // він приходить у точку удару саме на контакті. Почати треба тоді, коли інакше вже не встигнути.
    // Кисть на контакті ще буде деінде: оцінюємо її положення за поточною швидкістю.
    if (reset || !this.lastHand) this.handVelocity = v3();
    else if (dt > 0) this.handVelocity = scale(sub(handR, this.lastHand), 1 / dt);
    if (dt > 0 || reset) this.lastHand = handR;
    const handAtContact = interception ? add(handR, this.handVelocity, interception.seconds) : handR;
    const toContact = preview && interception && !hit && !fore && !serve
      ? unit(sub(add(shR, preview), handAtContact)) : null;
    const remaining = toContact ? Math.acos(clamp(dot(this.racketAxis, toContact), -1, 1)) : 0;
    if (!toContact || reset) this.guiding = false;
    else if (dt > 0 && remaining / Math.max(interception!.seconds, 1e-3) > 0.8 * RACKET_TURN_RATE) this.guiding = true;
    const guided = this.guiding;
    if (guided && !reset) {
      this.racketAxis = turnToward(this.racketAxis, toContact!, Math.min(RACKET_TURN_RATE * dt, remaining * dt / (interception!.seconds + dt)));
    } else if (len(goal) > 1e-6) {
      this.racketAxis = reset || impactAxis ? unit(goal) : turnToward(this.racketAxis, unit(goal), RACKET_TURN_RATE * dt);
    }
    if (impactAxis) this.impactLength = len(impactAxis);
    // Keep the extension from the contact frame at the start of the follow-through.
    const impactWeight = hit ? 1 - smooth(0, 0.065, hit.age) : 0;
    const previewLength = preview && approachWeight > 0
      ? clamp(len(sub(add(shR, preview), handR)), SHAFT, SHAFT + 0.25)
      : SHAFT;
    const reachLength = SHAFT + (previewLength - SHAFT) * approachWeight ** latePower;
    const length = (reachLength + correction) * (1 - impactWeight) + this.impactLength * impactWeight;
    const racketHead = hit?.age === 0 ? { ...hit.point } : add(handR, this.racketAxis, length);
    const racketNormal = this.faceRacket(p, racketHead, handR, chestYaw, shot, high, gentle, sign,
      { action, prep, finishWeight }, hit?.age === 0, reset, dt);
    const heel = smooth(0, 0.11, elapsed) * (1 - smooth(0.31, 0.51, elapsed));
    // The lead heel meets the court first. Lower the toe as the lead knee takes the load.
    const leadToeLift = smooth(plantAt - 0.07, plantAt, elapsed) * (1 - smooth(plantAt, plantAt + 0.078, elapsed));
    return { chestYaw, toeDirL, toeDirR, toeL: toeDirL.x, toeR: toeDirR.x, heel, leadToeLift, hipL, hipR, kneeL, kneeR, footL, footR, shL, shR, elbowL, elbowR, handL, handR, head, racketHead, racketNormal, gazeX, gazeZ };
  }
  /**
   * Нормаль площини струн. Без удару обід лежить уздовж поперечної осі грудей. У ударі
   * передпліччя крутить ракетку навколо ручки: на підготовці обід іде ребром уперед
   * (супінація у форхенді, пронація в бекхенді), на контакті струни дивляться в напрямку
   * удару (смеш — донизу, кліар і підрізка — угору), після контакту кисть докручує далі.
   */
  private faceRacket(p: PlayerState, racketHead: Vec3, handR: Vec3, chestYaw: number, shot: ShotType,
    high: boolean, gentle: number, sign: number,
    w: { action: number; prep: number; finishWeight: number }, impact: boolean, reset: boolean, dt: number): Vec3 {
    // Пауза (dt = 0) показує ту саму позу.
    if (!reset && !impact && dt === 0) return this.racketNormal;
    const shaft = unit(sub(racketHead, handR));
    const forward = v3(0, -p.side);
    const rest = perpendicular(cross(v3(Math.cos(chestYaw), Math.sin(chestYaw)), shaft), shaft);
    const tilt = high ? (shot.startsWith('smash') ? -0.3 : shot.includes('drop') ? 0.1 : 0.5) : gentle > 0.5 ? 0.8 : 0.15;
    const towardShot = perpendicular(add(forward, v3(0, 0, 1), tilt), shaft);
    const power = 1 - 0.6 * gentle;
    const angle = sign * power * (ROLL_PREP * w.prep + ROLL_FOLLOW * w.finishWeight);
    const stroke = roll(towardShot, shaft, angle);
    // Обидві сторони струн рівноцінні (знак нормалі довільний): беремо ближчу, щоб обід не перевертався.
    const flat = dot(rest, stroke) < 0 ? scale(rest, -1) : rest;
    let goal = perpendicular(lerp(flat, stroke, w.action), shaft);
    if (dot(goal, this.racketNormal) < 0) goal = scale(goal, -1);
    const turned = reset || impact ? goal : turnToward(this.racketNormal, goal, FACE_TURN_RATE * dt);
    return this.racketNormal = perpendicular(turned, shaft);
  }

}
