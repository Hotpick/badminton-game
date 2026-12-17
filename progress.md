Original prompt: Create a dev page at /character-lab in badminton-game using the shared character renderer. Include five camera angles, seven animations, playback with frame stepping and variable speed, three zoom levels, skeleton and joint overlays, fixed-pose screenshots, and Playwright access.

- The preview samples the game's character rig on simulation ticks and uses the same PixiJS character painter as gameplay.
- Playwright verified the five views, seven clips, zoom levels, overlays, playback, frame stepping, speed limits, mobile layout, and game entry. Seeking the same frame repeatedly produced the same image. The decoded PNG export matched the preview pixels.
- The production build and all 300 Vitest tests passed. The Playwright recipe is in docs/athlete-model.md.
- Added `npm run capture:poses` for batch Character Lab screenshots. Two independent runs produced identical manifests and verified PNG hashes for all 105 fixed poses and views. Keep the same browser version when comparing against a baseline.

## Phase 3 Clothing and Equipment

- The shared procedural painter now uses `CharacterAppearance` for the jersey, shorts, skin, hair, shoes, socks, and wristbands. Character Lab offers Blue 7, Red 12, and Gold 23. Match and drills use the blue and red kits.
- The jersey and shorts follow the existing torso and leg landmarks. The shoes use the rig's toe direction and foot pitch. The racket frame stays centered on the existing contact point, with its grip anchored to the right hand.
- Phase 3 screenshots and the comparison gallery are in `artifacts/character-lab/phase-3`. Playwright captured 105 matched 4× poses across five views, two matched native gameplay frames, and 120 additional preset screenshots. It verified that the rig overlays match across presets, checked preview playback and mobile layout, and compared the decoded PNG export against the preview.
- The production build and all 304 Vitest tests passed.
