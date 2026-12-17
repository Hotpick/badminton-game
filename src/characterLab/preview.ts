import { Application, Container, Graphics } from 'pixi.js';
import { paintAthlete, type AthleteCamera } from '../render/paintAthlete';
import { paintAthleteShadow } from '../render/athleteLighting';
import type { CharacterAppearance } from '../render/characterAppearance';
import type { Pose } from '../render/athletePose';
import type { Vec3 } from '../sim/vec3';
import type { ClipFrame } from './clips';

export const VIEWS = { front: Math.PI, back: 0, left: -Math.PI / 2, right: Math.PI / 2, diagonal: 3 * Math.PI / 4 };
export type View = keyof typeof VIEWS;
export type Zoom = 1 | 2 | 4;

const PPM = 26;
const BONES = [
  ['hipL', 'hipR'], ['hipL', 'shL'], ['hipR', 'shR'], ['shL', 'shR'],
  ['shL', 'elbowL'], ['elbowL', 'handL'], ['shR', 'elbowR'], ['elbowR', 'handR'],
  ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR'],
  ['handR', 'racketHead'],
] as const satisfies readonly (readonly [keyof Pose, keyof Pose])[];
const JOINTS = new Set([...BONES.flat(), 'head'] as const);

export async function createPreview(host: HTMLElement) {
  const app = new Application();
  await app.init({
    background: 0x18272b, autoStart: false, antialias: false, resolution: 2,
    preserveDrawingBuffer: true,
  });
  app.canvas.setAttribute('aria-label', 'Character pose preview');
  app.canvas.dataset.testid = 'character-preview';
  host.prepend(app.canvas);

  const grid = new Graphics();
  const figure = new Container();
  const shadow = new Graphics();
  const body = new Graphics();
  const overlay = new Graphics();
  figure.addChild(shadow, body, overlay);
  app.stage.addChild(grid, figure);

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    app.renderer.resize(width, height);
    grid.clear();
    const cx = Math.round(width / 2);
    const cy = Math.round(height / 2);
    for (let x = cx % 24; x < width; x += 24) grid.moveTo(x, 0).lineTo(x, height);
    for (let y = cy % 24; y < height; y += 24) grid.moveTo(0, y).lineTo(width, y);
    grid.stroke({ color: 0x91b3a9, alpha: 0.09, pixelLine: true });
    const radius = Math.max(0, Math.min(width, height) / 2 - 25);
    for (const [x, y] of [[cx - radius, cy - radius], [cx + radius, cy - radius],
      [cx - radius, cy + radius], [cx + radius, cy + radius]]) {
      grid.moveTo(x - 5, y).lineTo(x + 5, y).moveTo(x, y - 5).lineTo(x, y + 5);
    }
    grid.stroke({ color: 0x73968c, alpha: 0.6, pixelLine: true });
  }

  function draw(frame: ClipFrame, view: View, zoom: Zoom, skeleton: boolean, joints: boolean, appearance: CharacterAppearance) {
    const { player, pose } = frame;
    const orbit = VIEWS[view];
    const c = Math.cos(orbit);
    const s = Math.sin(orbit);
    const rotatedY = ({ x, y }: Vec3) => (x - player.pos.x) * s + (y - player.pos.y) * c;
    const camera: AthleteCamera = {
      orbit,
      project: (point, out = { x: 0, y: 0 }) => {
        out.x = PPM * ((point.x - player.pos.x) * c - (point.y - player.pos.y) * s);
        out.y = -PPM * (point.z * 0.965 + rotatedY(point) * 0.26);
        return out;
      },
      depth: (point) => -rotatedY(point) * 0.965 - point.z * 0.26,
    };

    figure.position.set(Math.round(app.screen.width / 2), Math.round(app.screen.height / 2 + 25 * zoom));
    figure.scale.set(zoom);
    paintAthleteShadow(shadow.clear(), pose, camera.project);
    paintAthlete(body.clear(), pose, appearance, player, PPM, camera);
    overlay.clear();
    if (skeleton) {
      for (const [from, to] of BONES) {
        const a = camera.project(pose[from]);
        const b = camera.project(pose[to]);
        overlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      const left = camera.project(pose.shL);
      const right = camera.project(pose.shR);
      const head = camera.project(pose.head);
      overlay.moveTo((left.x + right.x) / 2, (left.y + right.y) / 2).lineTo(head.x, head.y)
        .stroke({ width: 1.5 / zoom, color: 0x9ff5dc });
    }
    if (joints) {
      for (const name of JOINTS) {
        const p = camera.project(pose[name]);
        overlay.circle(p.x, p.y, 3 / zoom).fill(0xffcd86)
          .stroke({ width: 1 / zoom, color: 0x2a2a27 });
      }
    }
    app.render();
  }

  return { canvas: app.canvas, draw, resize };
}
