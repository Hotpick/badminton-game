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

## Phase 6 Final Visual Review & Optimization

- Baseline recorded first (`artifacts/character-lab/phase-6/before`, 105 fixed poses in `poses-before`). New motion metrics: racket peak frame relative to contact, drop into contact, prep arc, lead-heel skid, crossover frames, minimum leg-segment gap, jump takeoff dip. Lab stroke clips now pass the game's contact forecast (`interception`), so the Lab shows what the match shows.
- Rig changes stay visual only; sim, hit detection, speeds and timing are unchanged (`sim/player.ts` only gained named lunge-brake constants and `playerBounds`, no behaviour change). `racketHead` equals `hit.point` at age 0 and a paused frame gives the same pose.
- Racket speed now peaks on the contact frame: clear 30.7 → 40.4 m/s at contact (peak offset −1 → 0), smash 19.8 → 35.5 m/s (drop into contact 15.6 → 0), jump smash 29.9 → 42.3 m/s (offset −1 → 0). Short serve: a steady pendulum, 2.2 → 6.2 m/s at contact (4.0 / 6.0 / 6.2 / 5.9 / 5.1 around contact), short follow-through.
- Lunge lead heel skid 29.6 / 30.2 / 29.6 mm → 0 mm (lunge / forward / side), net shot 30 → 0 mm; knee minimum 80.2 / 82.0 / 78.8°, pelvis minimum unchanged. The base at heel strike is predicted tick by tick from the sim's lunge braking.
- Crossover steps on deep retreats (new `retreat` clip): 9 crossover frames, minimum leg-segment gap 13.1 cm, foot slide 0 mm. Lateral moves along the net stay chassé, as `footwork.test.ts` requires.
- Jump smash: the pelvis lags the body for the first 0.16 s of flight (takeoff dip 1.0 → 7.0 cm); sim takeoff time and height are unchanged.
- New `Pose.racketNormal` with forearm pronation/supination: edge-on in the backswing (~75° off the shot line), square to the shot at contact (16–24°), rolling on in the follow-through; `paintAthlete` draws the string bed from it.
- Backhand: the racket is guided at a constant angular rate to the contact, so the one-frame shaft snap at contact fell from 83° to 55° (inside the 60° impact limit) and rim speed is steady at 17–24 m/s over the last 5 frames. Trade-off: 18 m/s at contact instead of a 32 m/s snap. Net shot: preparation arc 39 → 26 cm, 1.9 → 3.5 m/s at contact.
- Performance (Shot Lab, both athletes, SwiftShader, `phase-6/reproduce/performance.mjs`): update 0.179 → 0.181 ms, update + render 0.81 → 0.84 ms (noise level), 14 draw calls, 132/129 Graphics instructions and 2 textures in both. Node micro-benchmark: pose 12–13 → 13–16 µs and +3 KB per frame; painting ~110–130 µs and ~110 KB per frame in both. No bottleneck was found, so nothing was optimized.
- Remaining: the rear toe drags 16–21 mm during its last airborne frame in a lunge (pre-existing); the backhand trades contact-frame speed for smoothness because the sim gives 3 frames from release to contact. The net-shot follow-through was fixed after the phase: the finish pose keeps the racket up in front (hand 0.3 m forward, shaft up-forward, 0.16 s), so the rim stays under 4.7 m/s after contact instead of dropping flat at 11–14 m/s and swinging back up.
- Reports: `artifacts/character-lab/phase-6/index.html` (GIFs, keyframes, metrics, court before/after vs 339a671) and `phase-6/poses.html` (105 identical poses, before/after). 325 Vitest tests, typecheck and production build pass; Character Lab slow playback and an AI vs AI match showed no console errors.

## Shuttle Return Audio

- Match, Hit Drill, and Shot Lab play a short recording on racket returns. Launch speed selects one of three clips and controls volume. Serves, practice feeds, whiffs, and landings are silent.
- Chrome verified a softer net shot, a stronger smash, silent serves and practice feeds, and one sound per return in Shot Lab, Hit Drill, and AI vs AI. The production build and all 459 Vitest tests passed.
- The recorded clips come from [Badminton: racket shuttlecock](https://bigsoundbank.com/badminton-racket-shuttlecock-s0537.html) by Joseph Sardin (CC0). Chrome verified that all three clips play at different volumes and that serves and landings stay silent. The production build includes the WAV asset.
- Smash, jump smash, half smash, and stick smash now share a dedicated fourth clip from the same recording. Chrome verified the four variants and confirmed that a smash plays a louder, distinct clip from a drive at the same launch speed.

## Court Advertising

- Replaced the stands and spectators with wall panels.
- Kept the original arrangement and abstract artwork on the advertising boards. Increased the height from 0.8 m to 1.35 m and the width from 3.2 m to 3.3 m.
- Filled all 15 banner slots with brand logos. Banner dimensions and positions follow the existing court layout.
- Logo art sources: [Badminton HQ](https://badmintonhq.co.uk/pages/brands) (adidas, Ashaway, Babolat, Carlton, HEAD, Karakal, Li-Ning, Victor, Yonex), [Central Sports](https://centralsports.co.uk/pages/brands) (Apacs, Hundred, JNICE, RSL), [FZ Forza](https://fz-forza.com/), and [Gosen Canada](https://www.gosencanada.com/). The atlas crops margins and fits each mark onto a banner face.

## Tournament Hall

- The shared court now renders the approved tournament hall with spectator stands on the right, a warm-up area and officials' tables on the left, and tournament banners behind the far baseline.
- Chrome verified a live match with keyboard input and automatic zoom, the widest camera view, and resizing from desktop to portrait and back. The normal and wide camera views matched the approved mockup pixel for pixel outside the central court in the comparison. The production build passed. Vitest passed 528 tests, with four opt-in checks skipped.
- The wall display reads the same match state as the HUD. It shows current-game points and marks each game won, including two-digit scores and the final game's result. Outside a match it shows dashes. Chrome verified the display after scoring, at the next game, after a match restart, and after viewport changes.

## Courtside Coach

- Human P1 has a coach beside the near half in matches against AI or a second player. The coach shows `good.` for a won rally or a random line from the ten English swears for a lost rally. The bubble lasts 1.6 seconds of match time, and the coach's random selection uses a separate source from the match and AI.
- Chrome verified a live lost rally, all ten loss lines, the exact win line, the bubble timeout, portrait layout, and switching between human and AI-only matches.
- Reduced the coach and speech bubble footprint and moved the coach farther from the sideline. Verified that the longest line and the entire figure fit the portrait viewport at normal and wide camera zoom.
- Redrew the smaller coach with cartoon proportions, round glasses, a moustache, a whistle, and separate win and loss expressions. Reduced the caption from 7 to 6 internal pixels. Compared matched game frames and isolated 4× coach renders in Chrome, then verified the longest line in portrait.
- Animated the coach's shoulders for two alternating arm waves on a loss, with the clipboard attached to the moving hand, and the head for two short nods on a win. Reduced the caption from 6 to 5 internal pixels. Chrome verified the gesture extremes, planted feet, rest pose, and portrait bounds.
