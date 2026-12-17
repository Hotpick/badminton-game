import type { ShotType } from '../sim/shots';
import hitsUrl from './shuttle-hits.wav?url';

// Four 220 ms clips (soft, medium, hard, smash) cut from Joseph Sardin's
// "Badminton: racket shuttlecock" recording (CC0).
// https://bigsoundbank.com/badminton-racket-shuttlecock-s0537.html
const HIT_DURATION = 0.22;

let context: AudioContext | undefined;
let hits: AudioBuffer | undefined;
let loading = false;

async function loadHits(audio: AudioContext): Promise<void> {
  loading = true;
  try {
    const response = await fetch(hitsUrl);
    if (response.ok) hits = await audio.decodeAudioData(await response.arrayBuffer());
  } catch {
    // A later gesture can retry loading the sample.
  } finally {
    loading = false;
  }
}

/** Call from a user gesture so the browser can enable game audio. */
export function unlockShuttleAudio(): void {
  if (typeof AudioContext === 'undefined') return;
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume().catch(() => {});
  if (!hits && !loading) void loadHits(context);
}

/** Play the recorded racket contact at a volume based on launch speed in m/s. */
export function playShuttleHit(speed: number, shot: ShotType): void {
  if (context?.state !== 'running' || !hits) return;

  const strength = Math.sqrt(Math.min(1, Math.max(0, (speed - 6) / 134)));
  const smash = shot.startsWith('smash');
  const impactClip = speed < 22 ? 0 : speed < 60 ? 1 : 2;
  const clip = smash ? 3 : impactClip;
  const source = context.createBufferSource();
  source.buffer = hits;

  const volume = context.createGain();
  volume.gain.value = smash ? 0.32 + 0.60 * strength : 0.17 + 0.55 * strength;
  source.connect(volume).connect(context.destination);
  source.onended = () => {
    source.disconnect();
    volume.disconnect();
  };
  source.start(0, clip * HIT_DURATION, HIT_DURATION);
}
