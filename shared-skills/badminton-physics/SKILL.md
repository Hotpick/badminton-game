---
name: badminton-physics
description: "Calibrate shuttlecock drag, racket contact, net clearance, and shot solver accuracy in the game's TypeScript simulation."
---

# Badminton Physics

Trace shots through `src/sim/shots.ts`, `trajectory.ts`, and `shuttle.ts`. Check contact timing and events in `world.ts` and scoring in `rules.ts`. Keep the simulation independent of PixiJS. Use meters, seconds, and radians. The x-axis runs across the court, the y-axis runs along it, and z points up. The net is at y = 0.

1. Run `node .agents/skills/badminton-physics/scripts/flight.mjs` from the repository root before and after changes. These checkpoints use fixed launch velocities. Compare solver landing error separately against identical targets, since recalculating the launch speed can hide a change in drag.
2. The current model is a = −gẑ − k|v|v, where k = g/v_terminal². Verify the direction of drag, convergence with smaller time steps in an isolated experiment, terminal speed, and speed loss during a smash. `predictFlight` reuses `stepShuttle`. Use independent measurements to validate both. Record the shuttle type, launch conditions, and where the speed was measured. Keep visual rotation after impact separate from aerodynamic drag. [The physics of badminton](https://doi.org/10.1088/1367-2630/17/6/063001).
3. Check between-step crossings of the net plane using `netHeightAt(x)`, landings close to lines, and mirrored launches. Check the order of `tryContact` and `checkBody` in `world.ts`. Reproduce fast shots that cross a collision zone entirely between ticks. Use a fixed seed in randomized tests.
4. Run `npm test -- src/sim src/ai`. Report flight time, apex, clearance, landing position, and error with units. Add a regression case for the defect being fixed. Keep gravity consistent across shot presets.
