/** Which athlete renderer gameplay draws with. Set from the settings menu; read by every `PlayerView` each frame. */
export type AthleteRenderer = 'classic' | 'v2';

export const athleteRendering = {
  renderer: 'classic' as AthleteRenderer,
  /** Device pixels per internal pixel of the game canvas (`app.renderer.resolution`). */
  resolution: 2,
  /** False once Renderer V2 has failed to start (no WebGL2): gameplay stays on the classic painter. */
  v2Available: true,
};
