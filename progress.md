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

## Phase 4 Lighting and Shading

- Reviewed the anatomy, joint deformation, jump-smash footwork, and clothing and equipment passes against `references/target-character.png`. The target uses broader lit planes, stronger overlap shadows, and clearer shoe contact.
- Character Lab and gameplay share a warm overhead court light and cached material tones. Highlights follow projected limb axes, jersey cross-sections, hair, shoe surfaces, and the racket rim. Ground shadows follow the posed feet and shift and fade continuously through jumps.
- Matched Playwright captures are in `artifacts/character-lab/phase-4/index.html`. The comparison includes 105 fixed 4× poses across five views, 108 additional Lab pairs across 1×, 2× and 4×, and six native court pairs including jump takeoff, contact, and landing. The court comparison uses the same seed, frame and camera for each pair.
- On the same two-athlete court frame in Chromium WebGL with SwiftShader, the median trial mean for updates plus Pixi rendering was 0.815 ms before and 0.818 ms after. The 95th percentile was 1.0 ms in both versions. These are CPU timings through WebGL submission. The benchmark scripts and raw manifests are included with the screenshots.

## Phase 5 Animation Polish and Badminton Biomechanics

- Character Lab gained split-step, footwork (chassé, direction change, recovery), clear and net-shot clips, plus `characterLab.clip()` for 3D pose data. New scripts: `record:motion` (slow-motion GIFs, keyframes, motion metrics), `record:court` (Shot Lab gameplay, rig from a git ref vs working tree, same seed and frames) and `compare:motion` (HTML report). The baseline was recorded before any animation change.
- Rig changes are visual only. The simulation, hit detection, speeds and timing are unchanged, and `racketHead` still equals the contact point on the contact frame. Changes: an athletic stance while the shuttle is in the air, weight sway and breathing, acceleration lean, a real split-step hop, foot placement without landing skid, a more upright lunge trunk, hips leading the chest into overhead strokes, elbow-led preparation, a follow-through that keeps racket speed after contact, compact preparation for net shots, blocks and short serves, and a higher backhand preparation.
- Measured on the Lab clips: the racket no longer stalls after contact (smash 23→6→16 m/s after contact became 20→21→22), the backhand no longer stretches the racket at contact (hand to rim 1.05 m → 0.51 m, peak 62.6 → 33.5 m/s), landing skid of swinging feet dropped from 34 mm to 0 in run and footwork, smash shoulder–hip separation rose from 18° to 27°, and the smash elbow rises 14 cm above the shoulder instead of 5 cm.
- Report: `artifacts/character-lab/phase-5/index.html`. 4× fixed poses: `phase-5/poses-4x.html`. All 304 Vitest tests, typecheck and production build passed. Live AI vs AI play and Lab slow-motion playback showed no console errors.
