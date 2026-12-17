import type { Vec3 } from '../../sim/vec3';
import type { Pose } from '../athletePose';
import { ATHLETE_INK, tint } from '../athleteLighting';
import type { CharacterAppearance } from '../characterAppearance';
import { buildRigV2, type Frame } from './rigV2';
import { BODY_FS, FULLSCREEN_VS, INK_FS, MATERIAL, MATERIAL_COUNT } from './shadersV2';

/**
 * Experimental Character Renderer V2. It is not used by gameplay.
 *
 * It consumes the unchanged `Pose` from `AthletePose.sample()` and renders the athlete as a 3D implicit
 * surface in its own WebGL2 context, at any pixel density, into an offscreen canvas. Callers composite
 * that canvas (Character Lab draws it into a 2D canvas; a future gameplay path would upload it as a Pixi texture).
 */
export interface CameraV2 {
  /** Camera basis in world space: screen right, screen up, view direction (into the screen). Unit vectors. */
  right: Vec3; up: Vec3; forward: Vec3;
  /**
   * World displacement of one output pixel along screen x and screen up. Defaults to `right / density` and
   * `up / density` (orthographic). Gameplay passes the inverse of the perspective camera's local Jacobian.
   */
  pixelAxes?: { a: Vec3; b: Vec3 };
  /** World point drawn at `centerPx`, usually the player's ground position. */
  origin: Vec3;
  centerPx: { x: number; y: number };
  /** Output pixels per metre. */
  density: number;
}

// World key light: high, from the left and from the camera end of the hall, so the faces the court
// camera sees (P1's back, P2's front) are lit. The 2D painter's key leans toward the net instead.
// A weak camera-side fill keeps the shaded planes readable.
const KEY = normalize({ x: -0.75, y: 0.45, z: 0.8 });
const LAMP = 0xfff2d2;

const DIGITS: Record<string, number[][]> = {
  0: [[0.15, 0, 0.85, 0, 1, 0.12, 1, 0.88, 0.85, 1, 0.15, 1, 0, 0.88, 0, 0.12, 0.15, 0]],
  1: [[0.22, 0.21, 0.59, 0, 0.59, 1]],
  2: [[0, 0.15, 0.17, 0, 0.85, 0, 1, 0.16, 1, 0.34, 0, 0.85, 0, 1, 1, 1]],
  3: [[0, 0, 0.86, 0, 1, 0.14, 1, 0.38, 0.77, 0.48, 1, 0.62, 1, 0.86, 0.86, 1, 0, 1], [0.29, 0.48, 0.77, 0.48]],
  4: [[0.71, 0, 0, 0.65, 1, 0.65], [0.77, 0.19, 0.77, 1]],
  5: [[1, 0, 0, 0, 0, 0.47, 0.82, 0.47, 1, 0.61, 1, 0.85, 0.83, 1, 0, 1]],
  6: [[0.92, 0, 0.23, 0, 0, 0.22, 0, 0.85, 0.19, 1, 0.83, 1, 1, 0.85, 1, 0.59, 0.83, 0.46, 0, 0.46]],
  7: [[0, 0, 1, 0, 0.34, 1]],
  8: [[0.19, 0, 0.81, 0, 1, 0.15, 1, 0.34, 0.81, 0.48, 0.19, 0.48, 0, 0.34, 0, 0.15, 0.19, 0],
    [0.81, 0.48, 1, 0.62, 1, 0.85, 0.81, 1, 0.19, 1, 0, 0.85, 0, 0.62, 0.19, 0.48]],
  9: [[0.06, 1, 0.77, 1, 1, 0.77, 1, 0.15, 0.81, 0, 0.17, 0, 0, 0.15, 0, 0.41, 0.17, 0.54, 1, 0.54]],
};

function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

const rgb = (c: number) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

/** Four cel bands per material: core shadow, shade, base, lit. Ramps are derived from the appearance. */
export function buildRampV2(a: CharacterAppearance): Float32Array {
  const cool = 0x2a2a52;
  const deep = 0x1c1830;
  const cloth = (c: number, light = tint(c, LAMP, 0.3)) => [tint(c, deep, 0.5), tint(c, cool, 0.28), c, light];
  const skin = [tint(a.skin, 0x5e2a3c, 0.52), tint(a.skin, 0x9c4a48, 0.36), a.skin, tint(a.skin, LAMP, 0.42)];
  const white = (c: number) => [tint(c, 0x4a5578, 0.42), tint(c, 0x7d8db0, 0.3), c, tint(c, 0xffffff, 0.6)];
  const panel = tint(a.jersey.panels, a.jersey.base, 0.25);
  const ramps: number[][] = [];
  ramps[MATERIAL.skin] = skin;
  ramps[MATERIAL.jersey] = cloth(a.jersey.base, tint(a.jersey.base, a.jersey.trim, 0.32));
  ramps[MATERIAL.trim] = white(tint(a.jersey.trim, 0xffffff, 0.55));
  ramps[MATERIAL.shorts] = cloth(a.shorts.base, tint(a.shorts.base, a.shorts.panels, 0.7));
  ramps[MATERIAL.stripe] = white(0xeef2f6);
  ramps[MATERIAL.sock] = white(a.socks.color);
  ramps[MATERIAL.sockBand] = cloth(a.socks.stripe ?? a.jersey.base);
  ramps[MATERIAL.shoe] = white(a.shoes.upper);
  ramps[MATERIAL.accent] = cloth(a.shoes.accent);
  ramps[MATERIAL.sole] = white(tint(a.shoes.upper, 0xffffff, 0.4));
  ramps[MATERIAL.hair] = [tint(a.hair.color, 0x0d0b12, 0.55), tint(a.hair.color, 0x15141d, 0.25), a.hair.color, tint(a.hair.color, 0xc8926e, 0.38)];
  ramps[MATERIAL.frame] = white(0xd7e2ea);
  ramps[MATERIAL.grip] = cloth(tint(a.jersey.panels, 0x101830, 0.3));
  ramps[MATERIAL.band] = white(a.wristbands?.right ?? 0xe6edf2);
  ramps[MATERIAL.ink] = [ATHLETE_INK, ATHLETE_INK, ATHLETE_INK, ATHLETE_INK];
  ramps[MATERIAL.panel] = cloth(panel);
  const out = new Float32Array(MATERIAL_COUNT * 4 * 3);
  ramps.forEach((bands, m) => bands.forEach((c, b) => out.set(rgb(c), (m * 4 + b) * 3)));
  return out;
}

/** Number strokes on the back in chest coordinates (x = right, y = up from the shoulder line), metres. */
function glyphSegments(number: string | undefined): { data: Float32Array; count: number } {
  const segments: number[] = [];
  if (number && /^\d{1,2}$/.test(number)) {
    const height = 0.15;
    const width = number.length === 1 ? 0.1 : 0.068;
    const spacing = width + 0.022;
    const start = -(spacing * (number.length - 1) + width) / 2;
    for (let i = 0; i < number.length; i++) {
      for (const path of DIGITS[number[i]]) {
        for (let k = 0; k + 3 < path.length; k += 2) {
          // The slant matches the 2D painter's italic numbers.
          const at = (gx: number, gy: number) => [
            start + spacing * i + gx * width + (0.5 - gy) * 0.02, -0.105 - gy * height];
          segments.push(...at(path[k], path[k + 1]), ...at(path[k + 2], path[k + 3]));
        }
      }
    }
  }
  const data = new Float32Array(32);
  data.set(segments.slice(0, 32));
  return { data, count: Math.min(8, segments.length / 4) };
}

const FRAMES = ['Pelvis', 'Waist', 'Chest', 'Head', 'FootL', 'FootR', 'HandL', 'HandR', 'Racket'] as const;

export class CharacterRendererV2 {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly body: WebGLProgram;
  private readonly ink: WebGLProgram;
  private readonly fbo: WebGLFramebuffer;
  private readonly colorTex: WebGLTexture;
  private readonly infoTex: WebGLTexture;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private width = 0;
  private height = 0;
  private rampFor?: CharacterAppearance;

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true });
    if (!gl) throw new Error('Character Renderer V2 needs WebGL2.');
    this.gl = gl;
    this.body = this.program(FULLSCREEN_VS, BODY_FS);
    this.ink = this.program(FULLSCREEN_VS, INK_FS);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    for (const program of [this.body, this.ink]) {
      const location = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    }
    this.colorTex = this.texture();
    this.infoTex = this.texture();
    this.fbo = gl.createFramebuffer()!;
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link');
    return program;
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private resize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    const gl = this.gl;
    this.width = this.canvas.width = width;
    this.height = this.canvas.height = height;
    for (const texture of [this.colorTex, this.infoTex]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.infoTex, 0);
  }

  private u(program: WebGLProgram, name: string) {
    const key = `${program === this.body ? 'b' : 'i'}:${name}`;
    if (!this.uniforms.has(key)) this.uniforms.set(key, this.gl.getUniformLocation(program, name));
    return this.uniforms.get(key)!;
  }

  /** Blocks until the GPU has finished the last render (for timing only). */
  finish(): void {
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Renders one athlete. Returns the canvas, `width × height` pixels, premultiplied alpha. */
  render(pose: Pose, appearance: CharacterAppearance, camera: CameraV2, width: number, height: number): HTMLCanvasElement {
    const gl = this.gl;
    this.resize(width, height);
    const rig = buildRigV2(pose, camera.origin);
    const b = this.body;
    gl.useProgram(b);
    const vec = (name: string, v: Vec3) => gl.uniform3f(this.u(b, name), v.x, v.y, v.z);
    const frame = (name: string, f: Frame) => {
      gl.uniformMatrix3fv(this.u(b, `u${name}M`), false, [f.x.x, f.x.y, f.x.z, f.y.x, f.y.y, f.y.z, f.z.x, f.z.y, f.z.z]);
      vec(`u${name}O`, f.o);
    };
    gl.uniform2f(this.u(b, 'uSize'), width, height);
    gl.uniform2f(this.u(b, 'uCenter'), camera.centerPx.x, camera.centerPx.y);
    gl.uniform1f(this.u(b, 'uDensity'), camera.density);
    const scaled = (v: Vec3, k: number) => ({ x: v.x * k, y: v.y * k, z: v.z * k });
    vec('uPa', camera.pixelAxes?.a ?? scaled(camera.right, 1 / camera.density));
    vec('uPb', camera.pixelAxes?.b ?? scaled(camera.up, 1 / camera.density));
    vec('uF', camera.forward);
    vec('uLight', KEY);
    vec('uFill', normalize({ x: -camera.forward.x - camera.right.x * 0.6 + camera.up.x * 0.5, y: -camera.forward.y - camera.right.y * 0.6 + camera.up.y * 0.5, z: -camera.forward.z - camera.right.z * 0.6 + camera.up.z * 0.5 }));
    vec('uStrings', { x: 0.86, y: 0.92, z: 0.9 });
    const joints = {
      uHipL: rig.hipL, uHipR: rig.hipR, uKneeL: rig.kneeL, uKneeR: rig.kneeR, uAnkleL: rig.ankleL, uAnkleR: rig.ankleR,
      uShL: rig.shL, uShR: rig.shR, uElbL: rig.elbowL, uElbR: rig.elbowR, uWriL: rig.wristL, uWriR: rig.wristR,
      uHandL: rig.handL, uHandR: rig.handR, uThighFwdL: rig.thighFwdL, uThighFwdR: rig.thighFwdR,
      uShinFwdL: rig.shinFwdL, uShinFwdR: rig.shinFwdR, uOutL: rig.outL, uOutR: rig.outR,
    };
    for (const [name, value] of Object.entries(joints)) vec(name, value);
    const frames: Record<(typeof FRAMES)[number], Frame> = {
      Pelvis: rig.pelvis, Waist: rig.waist, Chest: rig.chest, Head: rig.head, FootL: rig.footL, FootR: rig.footR,
      HandL: rig.handFrameL, HandR: rig.handFrameR, Racket: rig.racket,
    };
    for (const name of FRAMES) frame(name, frames[name]);
    if (this.rampFor !== appearance) {
      gl.uniform3fv(this.u(b, 'uRamp'), buildRampV2(appearance));
      const glyph = glyphSegments(appearance.jersey.number);
      gl.uniform4fv(this.u(b, 'uGlyph'), glyph.data);
      gl.uniform1i(this.u(b, 'uGlyphCount'), glyph.count);
      this.rampFor = appearance;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.ink);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.infoTex);
    gl.uniform1i(this.u(this.ink, 'uColor'), 0);
    gl.uniform1i(this.u(this.ink, 'uInfo'), 1);
    const [r, g, bl] = rgb(ATHLETE_INK);
    gl.uniform3f(this.u(this.ink, 'uInk'), r, g, bl);
    gl.uniform1f(this.u(this.ink, 'uDensity'), camera.density);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}
