---
name: game-motion-auditor
description: "Run reproducible before-and-after badminton animation audits for foot sliding, abrupt pose changes, and racket misses with Vitest and PixiJS previews."
---

# Game Motion Auditor

Run `node .agents/skills/game-motion-auditor/scripts/audit.mjs` from the repository root for numerical tests. The audit includes `src/render/rallyAudit.test.ts` for rally movement. For screenshots, start Vite with `npm run dev`, then pass its local URL and a new output directory to the script. Use `http://localhost:5173 ./audit-before` for the first run and `http://localhost:5173 ./audit-after` for the comparison.

- In `src/render/footwork.test.ts`, identify the sequence, direction, tick, and foot. Measure horizontal drift in world coordinates across frames belonging to the same planted-foot interval. Check toe rotation and camera movement separately.
- In `motionAudit.test.ts`, compare segment directions, lengths, and `racketHead` at contact. The current fixture uses tick 60. In `athletePose.test.ts`, check for finite coordinates, pause behavior, and differences between shots. Compare angles over equal time intervals.
- Review the PNGs and identify the preview, pose, side, and phase for each defect. Use fixed gallery poses for pixel comparisons. The rally preview uses a randomized match.
- Report browser or server setup failures separately from game defects. For audit-only work, preserve the game code. Before fixing a defect, reproduce it in a test and record the baseline limits. Report the worst case, measurement, expected result, and remaining uncertainty. Review the rendered motion for naturalness alongside the test results.
