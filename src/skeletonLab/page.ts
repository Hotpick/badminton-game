import './style.css';
import { poseStandingSkeleton, racketHeadCenter, readyRacketArm, restingDrive, restingJump, standingSkeleton, type DrivePose } from './model';
import { drawSkeleton, type Camera } from './render';
import { sampleShuttle, type ShuttlePose } from './shuttle';
import { sampleSmash, smashContactTime, smashDownAngle, smashDuration, type Smash } from './jumpSmash';

const views = {
  orbit: { yaw: Math.PI / 5, pitch: Math.PI / 12 },
  front: { yaw: 0, pitch: 0 },
  side: { yaw: Math.PI / 2, pitch: 0 },
} satisfies Record<string, Camera>;

const stature = new Intl.NumberFormat('uk', { minimumFractionDigits: 2 }).format(standingSkeleton.height);

document.title = '3D-скелет · Badminton';
document.querySelector('#app')!.innerHTML = `
  <main class="skeleton-lab">
    <header class="skeleton-header">
      <h1>3D-скелет</h1>
      <p><span id="skeleton-stance">Нейтральна стійка</span> <span aria-hidden="true">·</span> ${stature} м</p>
    </header>
    <section class="skeleton-viewer" aria-label="Перегляд скелета">
      <div class="skeleton-toolbar">
        <div class="skeleton-views" role="group" aria-label="Ракурс камери">
          <button type="button" data-view="orbit" aria-label="Три чверті" aria-pressed="true">¾</button>
          <button type="button" data-view="front" aria-pressed="false">Спереду</button>
          <button type="button" data-view="side" aria-pressed="false">Збоку</button>
        </div>
        <div class="skeleton-playback">
          <select id="skeleton-motion" aria-label="Анімація">
            <option value="combined">Разом</option>
            <option value="shoulders">Плечі</option>
            <option value="elbows">Лікті</option>
            <option value="hands">Кисті</option>
            <option value="squat">Присід</option>
            <option value="squat-with-arms">Присід із руками</option>
            <option value="step">Крок</option>
            <option value="forehand">Форхенд</option>
            <option value="backhand">Бекхенд</option>
            <option value="alternating">Форхенд ↔ бекхенд</option>
            <option value="ground-smash">Смеш з місця</option>
            <option value="smash">Смеш у стрибку</option>
            <option value="ready">Стійка готовності</option>
          </select>
          <button type="button" id="skeleton-playback"></button>
        </div>
      </div>
      <canvas tabindex="0" aria-label="3D-скелет у нейтральній стійці" aria-describedby="skeleton-help"></canvas>
      <footer id="skeleton-help">Перетягніть модель або скористайтеся клавішами зі стрілками.</footer>
    </section>
  </main>
`;

const canvas = document.querySelector<HTMLCanvasElement>('.skeleton-viewer canvas')!;
const ctx = canvas.getContext('2d')!;
const buttons = document.querySelectorAll<HTMLButtonElement>('.skeleton-views button');
const playback = document.querySelector<HTMLButtonElement>('#skeleton-playback')!;
const motionSelect = document.querySelector<HTMLSelectElement>('#skeleton-motion')!;
const stanceLabel = document.querySelector<HTMLElement>('#skeleton-stance')!;

type View = keyof typeof views;
type Drive = 'forehand' | 'backhand';
type SoloMotion = 'shoulders' | 'elbows' | 'hands' | 'squat' | 'step' | Smash | Drive;
type Motion = SoloMotion | 'combined' | 'squat-with-arms' | 'ready' | 'alternating';
const maxShoulderAngle = 86 * Math.PI / 180;
const maxElbowAngle = 80 * Math.PI / 180;
const combinedDuration = 4800;
const soloDuration = 3000;
const stepDuration = 3800;
const driveDuration = 3200;
const driveContactTime = 1185;
const restingStep = { forward: 0, lift: 0, support: 0 };
let camera = views.orbit;
let view: View | 'custom' = 'orbit';
let drag: { id: number; x: number; y: number } | undefined;

let motion = motionSelect.value as Motion;
let playing = false;
let elapsed = 0;
let pose = { shoulderAngle: 0, elbowAngle: 0, closure: 0, squat: 0, step: restingStep, drive: restingDrive,
  ready: false, stepSide: 1 as -1 | 1, jump: restingJump };
let frame = 0;
let lastFrame = 0;
let manualClock = false;
let shuttle: ShuttlePose | null = null;

function render(): void {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  drawSkeleton(ctx, width, height, camera, shuttle, isSmash(motion));
}

function easeMotion(start: number, peak: number, release: number, rest: number, time = elapsed): number {
  const progress = Math.max(0, Math.min(1, (time - start) / (peak - start), (rest - time) / (rest - release)));
  return progress * progress * (3 - 2 * progress);
}

function easeIn(start: number, end: number, time: number): number {
  const progress = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return progress * progress * (3 - 2 * progress);
}

function usesArmSequence(): boolean {
  return motion === 'combined' || motion === 'squat-with-arms';
}

function footLift(start: number, end: number, time = elapsed): number {
  const progress = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return 16 * (progress * (1 - progress)) ** 2;
}

function sampleStep(): typeof restingStep {
  return {
    forward: easeMotion(600, 1500, 2250, 3150),
    lift: Math.max(footLift(600, 1500), footLift(2250, 3150)),
    support: Math.max(easeMotion(240, 560, 1500, 1740), easeMotion(1870, 2190, 3150, 3480)),
  };
}

function sampleDriveStep(time: number): typeof restingStep {
  return {
    forward: 0.72 * easeMotion(650, 1195, 1510, 2130, time),
    lift: 0.64 * Math.max(footLift(650, 1195, time), footLift(1510, 2130, time)),
    support: 0.85 * Math.max(easeMotion(380, 640, 1050, 1200, time), easeMotion(1410, 1510, 2130, 2290, time)),
  };
}

// Joint angles in degrees at the end of the backswing, impact and follow-through.
const driveContact = { lift: 67, sweep: 17, bend: 11, upperRoll: 0, roll: -29, wrist: 39, turn: 7 };
// Approximate the trained players' rising, shoulder-dominant traces in Lee & Kim (2024), Fig. 2.
// The reported ranges are group means, applied relative to our contact pose.
const driveBack = {
  lift: 48, sweep: 5, bend: 37, upperRoll: driveContact.upperRoll - 91.6,
  roll: driveContact.roll - 24.9, wrist: -5, turn: -11,
};
const driveFinish = { lift: 64, sweep: 20, bend: 19, upperRoll: 0, roll: -21, wrist: 25, turn: 9 };

// BWF Shuttle Time, Backhand Drive: thumb grip and pronation on preparation, then extension and supination.
const backhandBack = { lift: 65, sweep: 70, bend: 62, upperRoll: 5, roll: 38, wrist: 0, turn: -8 };
const backhandContact = { lift: 73, sweep: 110, bend: 16, upperRoll: 0, roll: -3, wrist: 0, turn: -8 };
const backhandFinish = { lift: 71, sweep: 115, bend: 23, upperRoll: 0, roll: -10, wrist: -3, turn: -6 };

function isDrive(motion: Motion): motion is Drive {
  return motion === 'forehand' || motion === 'backhand';
}

function isSmash(motion: Motion): motion is Smash {
  return motion === 'smash' || motion === 'ground-smash';
}

function currentDrive(): Drive | null {
  if (motion === 'alternating') return elapsed < driveDuration ? 'forehand' : 'backhand';
  return isDrive(motion) ? motion : null;
}

function sampleDrive(motion: Drive, time: number): DrivePose {
  if (time <= 380 || time >= 2290) return readyRacketArm;

  const backhand = motion === 'backhand';
  const backswing = backhand ? backhandBack : driveBack;
  const contact = backhand ? backhandContact : driveContact;
  const followThrough = backhand ? backhandFinish : driveFinish;
  const back = easeIn(535, 1000, time);
  const hit = easeIn(1000, driveContactTime, time);
  const finish = easeIn(driveContactTime, 1365, time);
  const recover = easeIn(1370, 1940, time);
  const balanceBack = back * (1 - hit);
  const balanceForward = hit * (1 - recover);
  const radians = Math.PI / 180;
  function angle(channel: keyof typeof driveContact): number {
    const from = readyRacketArm[channel] * 180 / Math.PI;
    return (from +
      (backswing[channel] - from) * back +
      (contact[channel] - backswing[channel]) * hit +
      (followThrough[channel] - contact[channel]) * finish +
      (from - followThrough[channel]) * recover) * Math.PI / 180;
  }
  return {
    lift: angle('lift'),
    sweep: angle('sweep'),
    bend: angle('bend'),
    upperRoll: angle('upperRoll'),
    roll: angle('roll'),
    wrist: angle('wrist'),
    // Square the forehand face early enough to keep the racket moving forward into contact.
    faceForward: easeMotion(backhand ? 1030 : 980, driveContactTime, 1195, 1390, time),
    thumbGrip: backhand ? easeMotion(445, 830, 1400, 1940, time) : 0,
    turn: angle('turn'),
    squeeze: easeMotion(1100, 1180, 1205, 1305, time),
    load: easeMotion(1100, 1260, 1455, 1660, time),
    rise: 0.90 * easeMotion(690, 1160, 1350, 1960, time),
    freeArm: {
      lift: ((backhand ? 16 : 12) * balanceBack + (backhand ? 28 : 21) * balanceForward) * radians,
      sweep: ((backhand ? -9 : 17) * balanceBack - (backhand ? 19 : 14) * balanceForward) * radians,
      bend: ((backhand ? -10 : 6) * balanceBack - (backhand ? 27 : 21) * balanceForward) * radians,
    },
  };
}

// Derive the target from the same stroke pose and string-bed geometry used for rendering.
function contactPoint(motion: Drive) {
  poseStandingSkeleton({ ready: true, drive: sampleDrive(motion, driveContactTime),
    step: sampleDriveStep(driveContactTime), stepSide: motion === 'backhand' ? -1 : 1 });
  return racketHeadCenter(standingSkeleton.racket);
}
const contactPoints = { forehand: contactPoint('forehand'), backhand: contactPoint('backhand') };
function smashContactPoint(stroke: Smash) {
  poseStandingSkeleton({ ready: true, ...sampleSmash(stroke, smashContactTime) });
  return racketHeadCenter(standingSkeleton.racket);
}
const smashContactPoints = { smash: smashContactPoint('smash'), 'ground-smash': smashContactPoint('ground-smash') };
poseStandingSkeleton(pose);

function updatePose(): void {
  const drive = currentDrive();
  const overhead = isSmash(motion) ? motion : null;
  const smash = overhead ? sampleSmash(overhead, elapsed) : null;
  const driveTime = elapsed % driveDuration;
  const stepSide: -1 | 1 = drive === 'backhand' ? -1 : 1;
  const armSequence = usesArmSequence();
  const solo = armSequence ? 0 : easeMotion(600, 1500, 1850, 2900);
  // The next joint starts moving near the end of the preceding lift.
  const next = armSequence ? {
    shoulderAngle: maxShoulderAngle * easeMotion(400, 1450, 3500, 4570),
    elbowAngle: maxElbowAngle * easeMotion(1100, 2000, 3000, 3850),
    closure: easeMotion(1750, 2360, 2700, 3240),
    squat: motion === 'squat-with-arms' ? easeMotion(400, 2150, 2700, 4570) : 0,
    step: restingStep,
    drive: restingDrive,
    ready: false,
    stepSide,
    jump: restingJump,
  } : {
    shoulderAngle: motion === 'shoulders' ? maxShoulderAngle * solo : 0,
    elbowAngle: motion === 'elbows' ? maxElbowAngle * solo : 0,
    closure: motion === 'hands' ? solo : 0,
    squat: smash ? smash.squat : motion === 'squat' ? solo : 0,
    step: motion === 'step' ? sampleStep() : drive ? sampleDriveStep(driveTime) : restingStep,
    drive: smash ? smash.drive : drive ? sampleDrive(drive, driveTime) : motion === 'ready' ? readyRacketArm : restingDrive,
    ready: motion === 'ready' || drive !== null || smash !== null,
    stepSide,
    jump: smash ? smash.jump : restingJump,
  };
  const nextShuttle = overhead ? sampleShuttle(elapsed - smashContactTime, smashContactPoints[overhead], smashDownAngle[overhead])
    : drive ? sampleShuttle(driveTime - driveContactTime, contactPoints[drive]) : null;
  if (next.shoulderAngle === pose.shoulderAngle && next.elbowAngle === pose.elbowAngle &&
    next.closure === pose.closure && next.squat === pose.squat && next.step.forward === pose.step.forward &&
    next.step.lift === pose.step.lift && next.step.support === pose.step.support &&
    next.drive === pose.drive && next.ready === pose.ready && next.stepSide === pose.stepSide &&
    next.jump === pose.jump && nextShuttle === shuttle) return;
  shuttle = nextShuttle;
  pose = next;
  const guideTarget = overhead && shuttle
    ? shuttle.phase === 'outgoing' ? smashContactPoints[overhead] : shuttle.corkTip
    : undefined;
  poseStandingSkeleton({ ...pose, guideTarget });
  render();
}

function advance(ms: number): void {
  if (!playing || motion === 'ready') return;
  const duration = isSmash(motion) ? smashDuration : motion === 'alternating' ? 2 * driveDuration
    : isDrive(motion) ? driveDuration : motion === 'step' ? stepDuration
    : usesArmSequence() ? combinedDuration : soloDuration;
  elapsed = (elapsed + ms) % duration;
  updatePose();
}

function tick(now: number): void {
  advance(Math.min(50, Math.max(0, now - lastFrame)));
  lastFrame = now;
  frame = requestAnimationFrame(tick);
}

function setPlaying(next: boolean): void {
  playing = next;
  playback.textContent = playing ? 'Пауза' : 'Відтворити';
  playback.setAttribute('aria-label', playing ? 'Призупинити анімацію' : 'Відтворити анімацію');
  cancelAnimationFrame(frame);
  if (playing && !manualClock && motion !== 'ready') {
    lastFrame = performance.now();
    frame = requestAnimationFrame(tick);
  }
}

function selectMotion(): void {
  motion = motionSelect.value as Motion;
  elapsed = 0;
  const ready = motion === 'ready';
  playback.hidden = ready;
  stanceLabel.textContent = ready || isSmash(motion) || currentDrive() ? 'Стійка готовності' : 'Нейтральна стійка';
  canvas.setAttribute('aria-label', motion === 'forehand' ? 'Форхенд зі стійки готовності'
    : motion === 'backhand' ? 'Бекхенд зі стійки готовності'
    : motion === 'alternating' ? 'Форхенд і бекхенд по черзі зі стійки готовності'
    : motion === 'smash' ? 'Бадмінтонний смеш у стрибку'
    : motion === 'ground-smash' ? 'Бадмінтонний смеш з місця'
    : ready ? '3D-скелет у стійці готовності' : '3D-скелет у нейтральній стійці');
  updatePose();
  render();
  setPlaying(playing);
}

playback.addEventListener('click', () => setPlaying(!playing));
motionSelect.addEventListener('change', selectMotion);

function setCamera(next: Camera, nextView: typeof view): void {
  camera = next;
  view = nextView;
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  render();
}

function orbit(yawDelta: number, pitchDelta: number): void {
  const turn = Math.PI * 2;
  const pitchLimit = Math.PI * 0.42;
  setCamera({
    yaw: (camera.yaw + yawDelta) % turn,
    pitch: Math.max(-pitchLimit, Math.min(pitchLimit, camera.pitch + pitchDelta)),
  }, 'custom');
}

for (const button of buttons) {
  const preset = button.dataset.view as View;
  button.addEventListener('click', () => setCamera(views[preset], preset));
}

canvas.addEventListener('pointerdown', (event) => {
  if (drag || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
});

canvas.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!dx && !dy) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  orbit(-dx * 0.009, dy * 0.009);
});

canvas.addEventListener('lostpointercapture', (event) => {
  if (drag?.id === event.pointerId) drag = undefined;
});

const arrowTurns: Record<string, readonly [number, number] | undefined> = {
  ArrowLeft: [0.12, 0],
  ArrowRight: [-0.12, 0],
  ArrowUp: [0, -0.12],
  ArrowDown: [0, 0.12],
};
canvas.addEventListener('keydown', (event) => {
  const turn = arrowTurns[event.key];
  if (!turn) return;
  event.preventDefault();
  orbit(...turn);
});

function animationState(channel: SoloMotion): { playing: boolean; elapsed: number } {
  const drive = currentDrive();
  const driveChannel = drive === channel || (channel === 'step' && drive !== null);
  const active = motion === channel || driveChannel || (channel === 'squat' && motion === 'squat-with-arms') ||
    ((channel === 'shoulders' || channel === 'elbows' || channel === 'hands') && usesArmSequence());
  return { playing: playing && active, elapsed: driveChannel ? elapsed % driveDuration : active ? elapsed : 0 };
}

Object.assign(window, {
  render_game_to_text: () => JSON.stringify({
    mode: 'skeleton-lab',
    pose: pose.ready && pose.drive === readyRacketArm ? 'ready' : 'standing',
    height: standingSkeleton.height,
    axes: 'x lateral, y up, z forward (metres)',
    view,
    camera,
    motion,
    activeDrive: currentDrive(),
    shoulderAnimation: { ...animationState('shoulders'), angle: pose.shoulderAngle },
    elbowAnimation: { ...animationState('elbows'), angle: pose.elbowAngle },
    handAnimation: { ...animationState('hands'), closure: pose.closure },
    squatAnimation: { ...animationState('squat'), depth: pose.squat },
    stepAnimation: { ...animationState('step'), ...pose.step },
    forehandAnimation: { ...animationState('forehand'), ...(isSmash(motion) || currentDrive() === 'backhand' ? restingDrive : pose.drive) },
    backhandAnimation: { ...animationState('backhand'), ...(currentDrive() === 'backhand' ? pose.drive : restingDrive) },
    smashAnimation: { ...animationState('smash'), ...(motion === 'smash' ? pose.drive : restingDrive),
      ...(motion === 'smash' ? pose.jump : restingJump), crouch: motion === 'smash' ? pose.squat : 0 },
    groundSmashAnimation: { ...animationState('ground-smash'), ...(motion === 'ground-smash' ? pose.drive : restingDrive),
      ...(motion === 'ground-smash' ? pose.jump : restingJump), crouch: motion === 'ground-smash' ? pose.squat : 0 },
    racket: standingSkeleton.racket,
    shuttle,
    joints: Object.fromEntries(standingSkeleton.joints.map(({ id, position }) => [id, position])),
  }),
  advanceTime(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    manualClock = true;
    cancelAnimationFrame(frame);
    advance(ms);
  },
});

new ResizeObserver(render).observe(canvas);
window.addEventListener('resize', render);
render();
playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
selectMotion();
