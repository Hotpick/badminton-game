Original prompt: Create a dev page at /character-lab in badminton-game using the shared character renderer. Include five camera angles, seven animations, playback with frame stepping and variable speed, three zoom levels, skeleton and joint overlays, fixed-pose screenshots, and Playwright access.

- The preview samples the game's character rig on simulation ticks and uses the same PixiJS character painter as gameplay.
- Playwright verified the five views, seven clips, zoom levels, overlays, playback, frame stepping, speed limits, mobile layout, and game entry. Seeking the same frame repeatedly produced the same image. The decoded PNG export matched the preview pixels.
- The production build and all 300 Vitest tests passed. The Playwright recipe is in docs/athlete-model.md.
- Added `npm run capture:poses` for batch Character Lab screenshots. Two independent runs produced identical manifests and verified PNG hashes for all 105 fixed poses and views. Keep the same browser version when comparing against a baseline.
