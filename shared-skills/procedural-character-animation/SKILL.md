---
name: procedural-character-animation
description: "Develop procedural badminton animation in AthletePose, including two-bone IK, foot planting, swing phases, racket contact, and transitions."
---

# Procedural Character Animation

Read `docs/athlete-model.md` before editing the player model and update it if the model structure changes. Use `src/render/rallyAudit.test.ts` to check movement during rallies. With Vite running via `npm run dev`, capture previews by running `node .agents/skills/game-motion-auditor/scripts/audit.mjs http://localhost:5173 ./audit-before`. Use a fresh output directory for each run.

Trace `src/render/playerView.ts` through `AthletePose.sample` in `athletePose.ts` to `paintAthlete.ts`. Compare simulation state from `player.ts`, `swing.ts`, and `world.ts` with the unprojected `Pose` and the rendered frame. Identify where the discontinuity first appears.

- For `joint(a,b,pole,upper,lower)`, check reachability between |upper−lower| and upper+lower. Near full extension, stabilize the bend plane by projecting the previous bend direction perpendicular to the limb axis. Handle zero distance and collinearity. If a target is unreachable, check torso and shoulder placement before adjusting arm length.
- Keep a planted foot fixed in court coordinates until liftoff. For direction changes, check support, swing, and the next landing. Reset pose history when teleporting to a serve position. Keep stance and flight interpolation separate.
- Compare `charge`, pre-contact `swing`, the `strike` event, and `recover`. Include a miss with no hit event. Bring `racketHead` to the contact point on the impact frame and lead smoothly into it. If post-IK smoothing displaces the racket, inspect `poseArm` and `turnToward`.
- Use elapsed simulation time. Rendering the same paused state must preserve the pose. Try different render intervals and both sides of the court.

Run `npm test -- src/render` and review `steps.png`, `turn.png`, and `gallery.png`. For a regression, report the first failing tick, the joint, and the change in degrees or meters.
