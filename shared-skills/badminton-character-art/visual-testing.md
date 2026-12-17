# Visual testing

## Capture at two scales

For every visual improvement, capture the current implementation before editing and repeat the same captures afterward. Record the scenario, palette or court side, viewport and device scale, camera state, frame or shot phase, and any overlays. Keep browser version, renderer, viewport, framing, and input sequence fixed across each pair.

1. **Native gameplay.** Use Playwright on the game route. Capture the normal game canvas at its gameplay framing and inspect actual-sized players without enlarging the capture. Use the same display scale on both passes and keep the unresized source PNG. Include P1's near/back and P2's far/front silhouettes with the court for context. Match the same camera zoom for each comparison. Use the in-game Shot Lab's repeatable seed, pause, frame stepping, or contact stop for stroke-specific changes. Use match or AI-vs-AI footage when checking whole-court composition and live zoom. Lab 1× is a useful extra control, since its orthographic orbit and fixed scale give different results from match perspective.
2. **Character Lab at 4×.** Start `npm run dev` and open `/character-lab`, or use the batch capture script to start and stop its own Vite server. Capture clean renders with skeleton and joints off. Save matching overlay frames separately for joint, footwear, and contact issues. Choose the most revealing of front, back, left, right, and diagonal, and include neighboring frames on tight bends, silhouettes turning through depth crossings, and contact.

## Deterministic Character Lab capture

`src/characterLab/clips.ts` precomputes pose sequences from the actual player and swing stepping code using a fresh `AthletePose`. `page.ts` provides playback, timeline, zoom, views, and overlays. `window.characterLab.seek(frame)` pauses, clamps the frame, and redraws immediately. Frames are zero-based at 60 fps. For custom captures, wait for `window.characterLab`, choose `input[name="animation"]`, `input[name="view"]`, and `input[name="zoom"]` by value, then seek through `page.evaluate`. Verify `getState()` and export the canvas with `toDataURL('image/png')` or capture `[data-testid="character-preview"]` with Playwright. Keep the same method for both passes.

```sh
npm run capture:poses -- artifacts/character-lab/before
# Repeat after the visual change
npm run capture:poses -- artifacts/character-lab/after
npm run compare:poses -- artifacts/character-lab/before artifacts/character-lab/after artifacts/character-lab/report.html
```

Use new output directories. The capture script uses Chromium via Playwright, with a macOS Chrome fallback when the packaged browser is absent and a `WEB_GAME_BROWSER` executable override. It captures 105 PNGs at 4× across seven clips, five views, and three phases per clip. The manifest records settings and hashes. The comparison script matches relative PNG paths and shows changed, added, or removed images with pixel diffs. The batch covers Lab 4× only. Collect the required gameplay pair separately and use an equivalent folder layout if comparing it with the same script. Track Playwright page errors and console errors during both capture workflows.

Standing reference frame 0, lunge plant frame 23, and smash/backhand/serve contact frame 24 are useful starting points. Step just before and after each relevant pose. Scrub or play the transition to check timing of visible changes, as well as still images at each scale.

## Review and record

- At native scale, check team identification, body and racket silhouette, planted shoe and shadow, overlap with the court and net, and readability on the far side and when the camera backs out.
- At 4×, check seams and bent-joint volume, contour consistency across views, fabric attachment, stable shading clusters, heel/toe ownership, wrist/handle continuity, the racket center at contact, and flicker in near/far crossings. Use overlays to localize any disagreement between skin or equipment and its anchor.
- Review matched images side by side. Use diffs to locate unexpected movement or palette changes. Inspect the images themselves to judge improvement. Deliver paths to the before/after pairs and describe any unverified view or motion.
- Run `npm run typecheck` and the relevant existing tests for code changes. `npx vitest run src/render` covers the pose, footwork, motion, rally, camera, and contact regressions. Use gameplay checks if a change touches shared integration. Preserve existing tolerances and investigate a newly failing test.
