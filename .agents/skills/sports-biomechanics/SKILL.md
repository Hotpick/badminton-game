---
name: sports-biomechanics
description: "Review and correct badminton character technique, anatomical proportions, foot support, torso rotation, and stroke sequencing."
---

# Sports Biomechanics

Read `docs/athlete-model.md` before editing the player model and update it if the model structure changes. Use `src/render/rallyAudit.test.ts` to check movement during rallies. With Vite running via `npm run dev`, capture previews by running `node .agents/skills/game-motion-auditor/scripts/audit.mjs http://localhost:5173 ./audit-before`. Use a fresh output directory for each run.

Open `src/sim/player.ts` for simulated movement and `src/render/athletePose.ts` for `Pose` coordinates in meters. The z-axis points up and the direction toward the net depends on `side`. Check both sides. Interpret left and right from the player's perspective.

- Break the lunge into push-off, initial contact, braking, deepest position, and recovery. Check foot direction, knee alignment, and pelvis movement. For a jump, identify the final support phase, flight, and landing absorption. The midpoint between `hipL` and `hipR` is a proxy for pelvis position. Estimating center of mass requires additional body segments and their masses.
- For a smash, trace shoulder rotation relative to the pelvis, shoulder motion, elbow extension, racket motion, and follow-through. Compare it with a drop shot at the same contact height. Use orientation data to assess forearm rotation, since the elbow-to-wrist vector alone cannot resolve it.
- Compare 3D segment lengths before projection. For the angle at B, use atan2(|BA × BC|, BA · BC) and skip degenerate vectors. Wrap angle changes with atan2(sin Δ, cos Δ). Align footage at contact and record the frame rate and perspective uncertainty. Treat one athlete's motion as an example.
- For rear-court movement and overhead strokes (side-on retreat, round-the-head instead of an overhead backhand, non-racket arm, foot order, scissor landing), check the pose against `references/rear-court.md`. Its last table maps each requirement to the current model state; update it when the model changes. For the front court and lunge (reach, hit-and-land timing, contact height versus the net tape), see `references/front-court.md` (in Polish).
- Distinguish measurements from stylized motion. [Review of badminton lunges](https://pubmed.ncbi.nlm.nih.gov/33194445/), [study of smash kinematics](https://www.jhse.es/index.php/jhse/article/view/kinematic-analysis-badminton-smash-technique).

From the repository root, run `npm test -- src/sim/player.test.ts src/render/footwork.test.ts src/render/motionAudit.test.ts`. Report the phase, side, frame, and deviation. For issues visible only in the silhouette, inspect `paintAthlete.ts` before adjusting motion.
