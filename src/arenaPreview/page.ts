import './style.css';
import { Application, Container, Graphics, TextureSource } from 'pixi.js';
import { athleteRendering } from '../render/athleteRendering';
import { CameraRig } from '../render/cameraRig';
import { createCourt } from '../render/court';
import { COLORS, VIEW_H, VIEW_W } from '../render/view';
import { SIM_DT } from '../sim/constants';
import { unlockShuttleAudio } from '../audio/shuttleHit';
import { ArenaRally } from './rally';
import { createNightCourt, NIGHT_SKY } from '../render/nightCourt';
import { drawArenaEffects } from '../render/arenaEffects';

const baseline = new URLSearchParams(location.search).has('baseline');

document.title = 'Вечірній корт · Badminton';
document.querySelector('#app')!.innerHTML = `
  <main>
    <div id="arena-canvas"></div>
    <div class="arena-controls">
      <h1>Вечірній корт</h1>
      <button type="button" id="replay">Повторити розіграш</button>
    </div>
    <p id="renderer-status" role="status" hidden></p>
  </main>
`;

TextureSource.defaultOptions.scaleMode = 'nearest';
athleteRendering.renderer = 'v2';
const app = new Application();
await app.init({
  width: VIEW_W, height: VIEW_H, background: baseline ? COLORS.sky : NIGHT_SKY,
  resolution: athleteRendering.resolution, antialias: false, autoStart: false,
  preference: 'webgl', preserveDrawingBuffer: true,
});
app.canvas.setAttribute('aria-label', 'Бадмінтонний розіграш з камерою матчу');
app.ticker.remove(app.render, app);
document.querySelector('#arena-canvas')!.append(app.canvas);
const world = app.stage.addChild(new Container());
world.addChild(baseline ? createCourt() : createNightCourt());
const effects = world.addChild(new Graphics());
let rig = new CameraRig(world);
let playback: ArenaRally;
let carry = 0;

function reset(): void {
  playback?.dispose();
  playback = new ArenaRally();
  world.addChildAt(playback.layer, 1);
  carry = 0;
  rig = new CameraRig(world);
  draw(0);
}

function draw(dt: number): void {
  playback.render(dt);
  if (!baseline) {
    const smash = playback.smash;
    drawArenaEffects(effects, playback.tick * SIM_DT, smash ? { point: smash.contact.contact, at: smash.tick * SIM_DT } : null);
  }
  rig.update(playback.cameraPoints(), dt);
  app.render();
}

function advance(ms: number): void {
  const dt = Math.min(100, ms) / 1000;
  carry += dt;
  while (carry + 1e-9 >= SIM_DT && !playback.done) {
    playback.step();
    carry -= SIM_DT;
  }
  draw(dt);
  if (playback.done) app.stop();
}

app.ticker.add((ticker) => advance(ticker.deltaMS));
document.querySelector('#replay')!.addEventListener('click', () => {
  unlockShuttleAudio();
  reset();
  app.start();
});
reset();

const status = document.querySelector<HTMLElement>('#renderer-status')!;
if (!athleteRendering.v2Available) {
  status.hidden = false;
  status.textContent = 'WebGL 2 недоступний. Увімкнено класичний рендер гравців.';
}

Object.assign(window, {
  advanceTime(ms: number) {
    app.stop();
    advance(ms);
  },
  render_game_to_text() {
    return JSON.stringify({
      tick: playback.tick, done: playback.done, renderer: athleteRendering.v2Available ? 'v2' : 'classic',
      court: baseline ? 'standard' : 'evening', zoom: rig.zoom,
      contacts: playback.contacts.map(({ side, shot, speed }) => ({ side, shot, speed })),
      smashTick: playback.smash?.tick, landing: playback.landing,
    });
  },
});
if (!new URLSearchParams(location.search).has('frame')) app.start();
