import './style.css';
import { CHARACTER_APPEARANCES, type AppearancePreset } from '../render/characterAppearance';
import { buildClip, CLIPS, FRAME_RATE, type Animation, type ClipFrame } from './clips';
import { createRendererComparison, DENSITIES, type Density } from './compare/rendererCompare';
import { createPreview, VIEWS, type View, type Zoom } from './preview';

const choices = (name: string, values: readonly string[], selected: string) => values.map((value) =>
  `<label class="choice"><input type="radio" name="${name}" value="${value}" ${value === selected ? 'checked' : ''}><span>${value}</span></label>`,
).join('');

const root = document.querySelector<HTMLElement>('#app')!;
root.className = 'character-lab';
document.documentElement.lang = 'en';
document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content = 'width=device-width, initial-scale=1';
document.title = 'Character Lab · Badminton';
root.innerHTML = `
  <header class="lab-header">
    <div><a class="lab-back" href="/">← Badminton</a><h1>Character Lab</h1></div>
    <button id="capture" type="button" disabled><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 7h4l2-3h4l2 3h4a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></svg>Save PNG</button>
  </header>
  <main class="lab-workspace">
    <section class="lab-studio" aria-label="Pose preview">
      <div id="lab-preview">
        <p id="lab-status" role="status">Loading preview…</p>
        <span class="lab-view-label" aria-hidden="true"></span>
      </div>
      <div class="lab-timeline">
        <div class="lab-transport">
          <button id="previous" type="button" aria-label="Previous frame" title="Previous frame (←)">←</button>
          <button id="playback" type="button" title="Play or pause (Space)">Play</button>
          <button id="next" type="button" aria-label="Next frame" title="Next frame (→)">→</button>
        </div>
        <div class="lab-scrubber">
          <label for="frame">Frame</label><output id="frame-display" for="frame"></output>
          <input id="frame" type="range" min="0" max="0" step="1" value="0">
        </div>
      </div>
    </section>
    <aside class="lab-controls" aria-label="Character controls">
      <fieldset><legend>Renderer</legend><div class="lab-zooms lab-modes">${choices('mode', ['single', 'compare'], 'single')}</div></fieldset>
      <fieldset class="lab-density"><legend>Pixel density</legend><div class="lab-zooms">${choices('density', Object.keys(DENSITIES), 'game')}</div></fieldset>
      <fieldset><legend>Appearance</legend><div class="lab-zooms">${choices('appearance', Object.keys(CHARACTER_APPEARANCES), 'blue')}</div></fieldset>
      <fieldset><legend>Animation</legend><div class="lab-animations">${choices('animation', Object.keys(CLIPS), 'idle')}</div></fieldset>
      <fieldset><legend>View</legend><div class="lab-views">${choices('view', Object.keys(VIEWS), 'diagonal')}</div></fieldset>
      <fieldset><legend>Zoom</legend><div class="lab-zooms">${choices('zoom', ['1x', '2x', '4x'], '4x')}</div></fieldset>
      <div class="lab-speed"><label for="speed">Speed</label><output for="speed" id="speed-display">1.0x</output>
        <input id="speed" type="range" min="0.1" max="2" step="0.1" value="1">
      </div>
      <fieldset class="lab-overlays"><legend>Overlays</legend>
        <label><input id="skeleton" type="checkbox"><span class="lab-bone-mark" aria-hidden="true"></span>Show skeleton</label>
        <label><input id="joints" type="checkbox"><span class="lab-joint-mark" aria-hidden="true"></span>Show joints</label>
      </fieldset>
    </aside>
  </main>`;

const get = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const state = {
  animation: 'idle' as Animation, view: 'diagonal' as View, zoom: 4 as Zoom,
  appearance: 'blue' as AppearancePreset,
  frame: 0, playing: false, speed: 1, skeleton: false, joints: false,
  mode: 'single' as 'single' | 'compare', density: 'game' as Density,
};

async function start() {
  const host = get('lab-preview');
  const status = get('lab-status');
  const preview = await createPreview(host);
  const comparison = await createRendererComparison(host);
  const clipCache = new Map<Animation, ClipFrame[]>();
  const frameInput = get<HTMLInputElement>('frame');
  const frameDisplay = get('frame-display');
  const playback = get<HTMLButtonElement>('playback');
  const previous = get<HTMLButtonElement>('previous');
  const next = get<HTMLButtonElement>('next');
  const capture = get<HTMLButtonElement>('capture');
  const viewLabel = root.querySelector<HTMLElement>('.lab-view-label')!;
  const lastFrame = () => CLIPS[state.animation] - 1;
  const getState = () => ({ ...state, lastFrame: lastFrame(), fps: FRAME_RATE });
  let clock = 0;
  let pendingFrame = 0;
  let lastTime = 0;

  function draw() {
    let clip = clipCache.get(state.animation);
    if (!clip) {
      clip = buildClip(state.animation);
      clipCache.set(state.animation, clip);
    }
    if (state.mode === 'compare') comparison.draw(clip[state.frame], VIEWS[state.view], state.density, CHARACTER_APPEARANCES[state.appearance]);
    else preview.draw(clip[state.frame], state.view, state.zoom, state.skeleton, state.joints, CHARACTER_APPEARANCES[state.appearance]);
    frameInput.max = String(lastFrame());
    frameInput.value = String(state.frame);
    frameDisplay.textContent = `${String(state.frame).padStart(3, '0')} / ${lastFrame()} · ${FRAME_RATE} fps`;
    previous.disabled = state.frame === 0;
    next.disabled = state.frame === lastFrame();
    viewLabel.textContent = state.mode === 'compare' ? `${state.view} · court camera` : `${state.view} · ${state.zoom}x`;
  }

  function tick(now: number) {
    const elapsed = Math.min(now - lastTime, 100);
    lastTime = now;
    advance(elapsed);
    pendingFrame = requestAnimationFrame(tick);
  }

  function advance(ms: number) {
    clock = (clock + ms * state.speed * FRAME_RATE / 1000) % (lastFrame() + 1);
    const frame = Math.floor(clock + 1e-8) % (lastFrame() + 1);
    if (frame !== state.frame) {
      state.frame = frame;
      draw();
    }
  }

  function setPlaying(playing: boolean) {
    if (state.playing === playing) return;
    state.playing = playing;
    playback.textContent = playing ? 'Pause' : 'Play';
    cancelAnimationFrame(pendingFrame);
    if (playing) {
      lastTime = performance.now();
      pendingFrame = requestAnimationFrame(tick);
    }
  }

  function seek(frame: number) {
    if (!Number.isFinite(frame)) return;
    setPlaying(false);
    state.frame = Math.max(0, Math.min(lastFrame(), Math.round(frame)));
    clock = state.frame;
    draw();
  }

  root.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    const { name, value } = input;
    if (name === 'animation') {
      state.animation = value as Animation;
      state.frame = clock = 0;
    } else if (name === 'mode') {
      setMode(value as 'single' | 'compare');
      return;
    } else if (name === 'density') state.density = value as Density;
    else if (name === 'appearance') state.appearance = value as AppearancePreset;
    else if (name === 'view') state.view = value as View;
    else if (name === 'zoom') state.zoom = Number.parseInt(value, 10) as Zoom;
    else if (input.id === 'skeleton') state.skeleton = input.checked;
    else if (input.id === 'joints') state.joints = input.checked;
    else return;
    draw();
  });
  const speed = get<HTMLInputElement>('speed');
  speed.addEventListener('input', () => {
    state.speed = speed.valueAsNumber;
    get('speed-display').textContent = `${state.speed.toFixed(1)}x`;
  });

  playback.addEventListener('click', () => setPlaying(!state.playing));
  previous.addEventListener('click', () => seek(state.frame - 1));
  next.addEventListener('click', () => seek(state.frame + 1));
  frameInput.addEventListener('input', () => seek(frameInput.valueAsNumber));
  document.addEventListener('keydown', (event) => {
    if (event.target !== document.body) return;
    if (event.code === 'Space' && !event.repeat) setPlaying(!state.playing);
    else if (event.code === 'ArrowLeft') seek(state.frame - 1);
    else if (event.code === 'ArrowRight') seek(state.frame + 1);
    else return;
    event.preventDefault();
  });

  capture.addEventListener('click', () => {
    setPlaying(false);
    const file = `character-${state.appearance}-${state.animation}-${state.view}-f${state.frame}-${state.zoom}x.png`;
    preview.canvas.toBlob((blob) => {
      if (!blob) {
        status.textContent = 'PNG export failed. Try Save PNG again.';
        return;
      }
      status.textContent = '';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  });

  /** Comparison opens on the V2 reference case: the blue athlete's ready stance seen from the court camera. */
  function setMode(mode: 'single' | 'compare') {
    state.mode = mode;
    root.classList.toggle('comparing', mode === 'compare');
    comparison.element.hidden = mode !== 'compare';
    preview.canvas.hidden = mode === 'compare';
    if (mode === 'compare') {
      setPlaying(false);
      for (const [name, value] of [['animation', 'ready'], ['view', 'back'], ['appearance', 'blue']] as const) {
        const input = root.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;
        input.checked = true;
      }
      state.animation = 'ready';
      state.view = 'back';
      state.appearance = 'blue';
      state.frame = clock = 60;
    }
    resize();
  }

  function resize() {
    preview.resize();
    draw();
  }

  resize();
  new ResizeObserver(resize).observe(host);
  status.textContent = '';
  capture.disabled = false;
  Object.assign(window, {
    characterLab: {
      seek, getState, setMode,
      compareCanvases: () => comparison.canvases,
      v2Ms: () => comparison.lastV2Ms(),
      benchmarkV2: () => comparison.benchmark(clipCache.get(state.animation)?.[state.frame] ?? buildClip(state.animation)[state.frame],
        VIEWS[state.view], CHARACTER_APPEARANCES[state.appearance]),
      /** Unprojected 3D poses and player states of one clip, for motion metrics. */
      clip: (animation: Animation) => buildClip(animation).map(({ player, pose }) => ({
        pose, pos: player.pos, z: player.z, mode: player.mode, time: player.time,
      })),
    },
    render_game_to_text: () => JSON.stringify(getState()),
    advanceTime: (ms: number) => {
      if (!Number.isFinite(ms) || ms < 0) return;
      setPlaying(false);
      advance(ms);
    },
  });
}

void start().catch((error: unknown) => {
  get('lab-status').textContent = 'Could not start the character preview.';
  console.error(error);
});
