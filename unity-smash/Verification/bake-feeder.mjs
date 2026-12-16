// Records the main game's feeder lift (AthletePose, P2) into Assets/Resources/FeederLift.json.
// Run from the repository root: node unity-smash/Verification/bake-feeder.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const game = fileURLToPath(new URL('../../', import.meta.url));
const output = fileURLToPath(new URL('../Assets/Resources/FeederLift.json', import.meta.url));
const compiled = mkdtempSync(join(tmpdir(), 'smash-feeder-'));
const require = createRequire(join(game, 'package.json'));

// The feeder stands in its front court and lifts from waist height, forehand, as in hitDrill.
const FEEDER = { x: 0.4, y: -2.0 };
const CONTACT = { x: FEEDER.x - 0.4, y: FEEDER.y + 0.6, z: 0.85 };
const WINDUP = 0.55; // hitDrill: how long the robot winds up before the feed
const BEFORE = 0.8, AFTER = 1.2;
const JOINTS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR', 'toeDirL', 'toeDirR',
  'shL', 'shR', 'elbowL', 'elbowR', 'handL', 'handR', 'head', 'racketHead'];

try {
  execFileSync(join(game, 'node_modules/.bin/tsc'), [
    '--ignoreConfig', '--skipLibCheck', '--target', 'es2022', '--module', 'commonjs',
    '--rootDir', 'src', '--outDir', compiled, 'src/render/athletePose.ts',
  ], { cwd: game, stdio: 'inherit' });
  const { AthletePose } = require(join(compiled, 'render/athletePose.js'));
  const { createPlayer } = require(join(compiled, 'sim/player.js'));
  const { newSwing } = require(join(compiled, 'sim/swing.js'));
  const { strokeFor } = require(join(compiled, 'sim/shots.js'));
  const { SIM_DT } = require(join(compiled, 'sim/constants.js'));

  const robot = createPlayer(-1);
  robot.pos = { ...FEEDER };
  robot.prevPos = { ...FEEDER };
  const model = new AthletePose();
  const settle = Math.round(1 / SIM_DT);
  const first = -Math.round(BEFORE / SIM_DT), last = Math.round(AFTER / SIM_DT);
  const data = [];
  for (let tick = first - settle; tick <= last; tick++) {
    robot.time += SIM_DT;
    const t = tick * SIM_DT;
    // Same display state as HitDrill.feederPose(): a 'high' swing charging toward the feed.
    const display = { ...robot };
    if (t < 0 && t >= -WINDUP) {
      const swing = newSwing('high');
      swing.swingAt = robot.time - t;
      swing.t = Math.max(0, t + 0.32);
      swing.power = swing.t / 0.32;
      swing.stroke = strokeFor(CONTACT.z);
      display.swing = swing;
    }
    const hit = t >= 0 ? { point: CONTACT, shot: 'lift', age: t, forehand: true } : null;
    const pose = model.sample(display, 1, null, false, hit, null);
    if (tick === 0) {
      for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(pose.racketHead[k] - CONTACT[k]) < 1e-6, `racket misses the feed on ${k}`);
    }
    if (tick < first) continue;
    for (const name of JOINTS) data.push(pose[name].x, pose[name].y, pose[name].z);
  }

  const frames = data.length / (JOINTS.length * 3);
  const at = (frame, joint) => data.slice((frame * JOINTS.length + joint) * 3, (frame * JOINTS.length + joint) * 3 + 3);
  let drift = 0;
  for (let j = 0; j < JOINTS.length; j++) {
    const a = at(0, j), b = at(frames - 1, j);
    drift = Math.max(drift, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  // The idle stance breathes, so Unity blends the last frame into the first before the next windup.
  assert.ok(drift < 0.04, `the lift does not return to its stance: ${drift.toFixed(3)} m`);

  const round = v => Math.round(v * 1e5) / 1e5;
  writeFileSync(output, JSON.stringify({
    ticksPerSecond: Math.round(1 / SIM_DT),
    contactFrame: -first,
    joints: JOINTS,
    contact: [CONTACT.x, CONTACT.y, CONTACT.z],
    feeder: [FEEDER.x, FEEDER.y],
    positions: data.map(round),
  }) + '\n');
  console.log(`${frames} frames, contact at frame ${-first}, stance drift ${(drift * 1000).toFixed(1)} mm → ${output}`);
} finally {
  rmSync(compiled, { recursive: true, force: true });
}
