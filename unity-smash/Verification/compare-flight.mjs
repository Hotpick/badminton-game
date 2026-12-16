import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const game = fileURLToPath(new URL('../../game/', import.meta.url));
const project = fileURLToPath(new URL('./FlightParity.csproj', import.meta.url));
const compiled = mkdtempSync(join(tmpdir(), 'smash-parity-'));
const require = createRequire(join(game, 'package.json'));

function point(x, y, z) {
  return { x, y, z };
}

function compare(actual, expected, label) {
  if (typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) < 1e-10, `${label}: C# ${actual} vs TS ${expected}`);
  } else if (Array.isArray(expected)) {
    assert.equal(actual.length, expected.length, label);
    expected.forEach((value, i) => compare(actual[i], value, `${label}[${i}]`));
  } else if (expected !== null && typeof expected === 'object') {
    for (const [key, value] of Object.entries(expected)) compare(actual[key], value, `${label}.${key}`);
  } else {
    assert.equal(actual, expected, label);
  }
}

try {
  execFileSync(join(game, 'node_modules/.bin/tsc'), [
    '--ignoreConfig', '--skipLibCheck', '--target', 'es2022', '--module', 'commonjs',
    '--rootDir', 'src', '--outDir', compiled, 'src/sim/shotPresets.ts',
  ], { cwd: game, stdio: 'inherit' });
  const { predictFlight, solveShot } = require(join(compiled, 'sim/trajectory.js'));
  const { SHOT_PRESETS } = require(join(compiled, 'sim/shotPresets.js'));
  const smash = SHOT_PRESETS.find(({ id }) => id === 'smash');
  const contact = point(0, smash.fromDepth, smash.contactZ);
  const target = { x: smash.targetX, y: -smash.targetDepth };
  const smashSolution = solveShot(contact, target, smash.solve);
  const cases = [
    { name: 'Shot Lab smash', preset: true, from: contact, velocity: smashSolution.vel },
    { name: 'Defensive clear', preset: false, from: point(0, 5.8, 2.6), velocity: point(0, -30, 30) },
    { name: 'Net collision', preset: false, from: point(0, 3, 0.5), velocity: point(0, -15, 1) },
    { name: 'Mirrored net collision', preset: false, from: point(0, -3, 0.5), velocity: point(0, 15, 1) },
  ];
  const output = execFileSync('dotnet', ['run', '--project', project, '--verbosity', 'quiet'], {
    input: cases.map(test => JSON.stringify(test)).join('\n'), encoding: 'utf8',
  }).trim().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  assert.equal(output.length, cases.length);
  cases.forEach(({ name, from, velocity }, index) => {
    const expected = { from, velocity, ...predictFlight(from, velocity) };
    compare(output[index], expected, name);
    console.log(`${name}: ${expected.samples.length} samples; time ${expected.flightTime.toFixed(5)} s; ` +
      `apex ${expected.apexZ.toFixed(4)} m; net ${expected.netClearance.toFixed(5)} m; ` +
      `landing (${expected.landing.x.toFixed(5)}, ${expected.landing.y.toFixed(5)}) m`);
  });
} finally {
  rmSync(compiled, { recursive: true, force: true });
}
