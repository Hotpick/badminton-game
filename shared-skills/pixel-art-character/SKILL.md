---
name: pixel-art-character
description: "Improve the game's PixiJS pixel art athletes, including silhouettes, lighting, clothing, footwear, palettes, and depth ordering."
---

# Pixel Art Character

Read `docs/athlete-model.md` before editing the player model and update it if the model structure changes. Use `src/render/rallyAudit.test.ts` to check movement during rallies. With Vite running via `npm run dev`, capture previews by running `node .agents/skills/game-motion-auditor/scripts/audit.mjs http://localhost:5173 ./audit-before`. Use a fresh output directory for each run.

Work in `src/render/`. The renderer draws a 3D `Pose` with PixiJS `Graphics`. Start in `paintAthlete.ts` for clothing and outlines, and use `P1_PALETTE` and `P2_PALETTE` in `playerView.ts` for colors. Use references for shape and color while preserving the rig during cosmetic edits.

1. Compare `gallery.png` and `rally.png` from the audit. Match the pose, scale, and camera for before-and-after comparisons. Use `footview.png` for feet and `turn.png` for turns. Check that the preview imports still match the renderer.
2. Check both players' silhouettes at game scale. Keep the hand distinct from the torso, the racket rim distinct from the head, and the sole distinct from the shadow. Merge flickering details into larger areas of consistent value.
3. In `limb`, `tube`, `torso`, `face`, `leg`, `arm`, and `racket`, use `ppm` for thickness, `depthOf` for camera-relative depth, and `tint` for color. Apply `snap` after projection. Check near-zero projected segments and depth ordering when a limb points toward the camera. Preserve joint positions during outline edits.
4. Compare both palettes on the green court, including overlap with the net, lunges, and overhead shots. Inspect adjacent frames at native scale and with nearest-neighbor magnification. Save comparisons separately from existing PNGs.

Run `npm run typecheck` and `npm test -- src/render`. State which observations came from visual inspection and which came from tests.
