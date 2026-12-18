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

## Side Strokes in Matches

- The swing updates its predicted side during preparation. The actual contact then selects forehand or backhand, with a centered contact retaining the prepared side.
- The player rig distinguishes the wider forehand drive from the compact forehand block. Chrome captures confirmed both contact sides, including the mirrored player and Renderer V2.
- The production build and 518 tests passed. The four opt-in positioning checks were skipped by the default test run.

## Rear-Court Backhand

- The rear-backhand animation requires a left-court contact, recent retreat, and a player who is still getting set. The rig eases out of the torso turn as the player settles.
- A complete seeded AI-vs-AI match in Chrome finished 15–2, 15–3. Beyond 4.6 m from the net, it produced no rear backhands in 62 right-corner contacts and three in 61 left-corner contacts. All three followed recent retreat.
- The production build and all 132 renderer tests passed.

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

- Lesson 2 now uses a fixed stance and repeatable clear, live charge and release countdown, separate power and quality, and a replayable unscored AI demonstration. Verified in Chrome and tested release offsets of ±4 simulation ticks at 120 Hz.
- Replaced the stationary feed in lesson 2 with alternating diagonal approaches to both rear corners. Restored manual movement and added AI footwork, stopping and return. Verified two consecutive unscored 100% demonstrations in Chrome.

## Evening Court Preview

- The development route `/arena-preview` plays one repeatable AI rally with Renderer V2 and the match camera. It ends with a near-player smash landing in bounds. Replay restarts from the same serve.
- The prototype adds a night hall with cool stands, warm floor lighting, and a short contact accent. The `?baseline` view plays the same point on the tournament court.
- Chrome verified the three contacts, landing, automatic camera zoom, replay, and mobile canvas fit. Type checking, the production build, and all 136 renderer tests passed.

## Evening Court in Matches

- Match setup offers a saved court choice for play against AI, local two-player, and AI versus AI. The evening court requests V2 for its two athletes and uses the existing classic fallback when WebGL2 is unavailable.
- The match and preview share the evening arena, lighting and smash effects. Court lighting follows world coordinates on desktop and in portrait.
- Chrome verified a human keyboard serve, movement, pause/resume, scoring, switching courts, persisted selection, portrait resize, and WebGL2 fallback. Two-player setup was exercised with a simulated connected gamepad. Production build passed, with 568 tests passed and four skipped.

## 3D Skeleton Lab

- The development route `/skeleton-lab` displays an independent standing skeleton with metre-based joints, a floor grid, and an orthographic orbit camera. Shoulder joints are attachment points for the next iteration.
- Chrome verified the three presets, mouse and touch drag, keyboard orbit, fixed joint positions, and portrait fit. The production build passed, with 574 tests passed and four skipped.
- Added mirrored shoulder–elbow–wrist–hand chains in the standing pose, with compact hand outlines. Chrome verified the arm positions and all three camera presets.
- Detailed both hands with mirrored finger chains. The thumb has two phalanges and the other digits have three each, with greater resting flexion toward the little finger. Chrome verified the hierarchy, symmetry, resting flexion, and camera controls.
- Added a three-second hand animation that curls both sets of fingers into fists and returns them to rest. The wrists, palms, arms, and body stay fixed, and each animated segment keeps its length. Chrome verified the full loop, pause and resume, reduced motion, and the camera presets.
- Added an elbow animation with both forearms rotating up to 80° from their resting angle. The shoulders, elbows, torso, and legs stay fixed. The animation menu switches between elbow flexion and the existing fist cycle. Chrome verified the full loop, rigid wrist and finger motion during elbow flexion, pause, and switching modes.
- Added a shoulder animation that raises both arms sideways to shoulder height and lowers them to rest. Elbow, wrist, and finger angles stay fixed throughout the lift. The elbow and fist cycles remain selectable. Chrome verified the full loop, fixed torso and legs, rigid arm movement, camera presets, and playback controls.
- Added the default combined animation. The arms lift sideways, the elbows bend, and the fingers close, then the three motions ease back to rest in reverse order. Chrome verified the full loop, fixed torso and legs, bone lengths, pause, camera presets, and all three individual modes.
- Added a separate shallow squat cycle. The pelvis lowers 8.5 cm and the knees bend while the ankles, heels, and toes stay fixed. The upper body leans slightly forward with the arms relaxed at the sides. Chrome verified the full loop, fixed feet, constant leg lengths, pause, mode switching, and the previous arm animations.
- Added a squat-with-arms mode that synchronizes the shallow squat with the existing shoulder lift, elbow flexion, and fist cycle. Chrome verified the planted feet, exact return to rest, mode switching, and mobile playback.
- Added a forward step mode. The pelvis shifts toward the planted left foot, the right foot lifts and lands 30 cm forward, then returns to its starting point. The arms stay relaxed. Chrome verified fixed foot contact, leg lengths through the cycle, exact pose reset, mobile playback, and the previous squat modes.
- Added a badminton racket with a handle, shaft, and string bed mounted to the right palm. The right fingers retain a grip while animating. Chrome verified the mount in all seven modes and three camera presets, and rechecked the step cycle.
- Set the lowered right hand to a basic forehand V-grip. The string bed sits nearly upright, the index leads toward the shaft, and the thumb approaches the opposite side of the handle. Chrome verified the grip geometry and racket mount in all seven modes.
- Added a separate forehand rehearsal without a shuttle. The right arm takes the racket back, extends and rotates forward, then follows through and returns to the starting grip and stance. The feet stay planted. Chrome verified the racket path, pause, recovery, mode switching, and the previous racket animations.
- Reworked the forehand rehearsal into a compact drive based on BWF's preparation, backswing, contact and recovery sequence. It now starts with the racket in front, sets the wrist on the backswing, squares the string bed through implied contact and plants the right foot just after that point. Chrome verified the shorter follow-through, forward-facing strings, support-foot contact, exact recovery, and prior modes.
- Used [Lee and Kim (2024), Fig. 2](https://commons.nmu.edu/isbs/vol42/iss1/91/) to couple axial shoulder rotation and forearm pronation from peak external rotation to contact. The rig uses the trained-group mean ranges (91.6° and 24.9°) with an eased in-phase approximation. The figure plots angle against angle, so the existing animation clock supplies timing.
- Added a static badminton ready stance with a wider staggered base, flexed knees, forward torso lean, and the racket raised in front. It is selectable alongside the animations and can be inspected with all camera controls. Chrome verified the stance geometry, grounded feet, mode switching, and mobile layout.
- Adjusted the ready stance so the racket wrist sits slightly farther to the player's right while the racket remains raised in front. Chrome checked the wrist and racket offsets in world coordinates and verified the camera presets and forehand playback.
- The forehand cycle now starts and settles in the same stance as the static ready mode. The forehand step is relative to the ready footholds, and the knees rise slightly through contact before settling again. Chrome verified exact pose and racket matching at both ends, planted support, the Figure 2 coupling, and other mode resets.
- Aligned the racket's string-bed normal with the player's forward direction at forehand contact. The correction eases in and out at the wrist and rotates the hand and racket together. Chrome verified the exact face orientation, grip, and return to the ready stance.
- Added a shuttle to the forehand mode. It approaches the center of the strings sampled at the actual contact frame, turns over, and departs straight along the player's forward axis. Chrome verified the exact cork-to-string contact, straight departure, pause and reset, and the absence of the shuttle in other modes.
- Added a backhand drive with a thumb grip, raised bent elbow and pronated forearm in preparation, then elbow extension, supination and a left-foot step. The stroke returns to the shared ready stance. Technique reference: BWF Shuttle Time, Backhand Drive, p. 62. Chrome verified the grip, joint lengths, exact shuttle contact, straight departure, and forehand regression.
- Added an alternating forehand/backhand mode that reuses both drives and holds the shared ready stance between feeds. A kinematics check found a brief forehand racket retreat before impact, so face alignment now starts earlier. Chrome verified both contacts, forward racket travel, elbow extension, opposite forearm rotation, fixed arm segment lengths, exact ready poses, and the standalone modes.
- Added a jump smash with a low racket position behind the wrist, late shoulder rotation and elbow extension inspired by Ramasamy et al., Fig. 4. The shuttle meets the strings in the air and leaves forward and downward. The skeleton absorbs the landing and returns to ready. Chrome verified flight, contact, landing, fixed segment lengths, and mobile playback.
- Animated the left shoulder and elbow for balance on both drives, including the alternating mode. The free arm rises during smash preparation and folds inward through the strike. Chrome verified the left arm pose changes and recovery to the shared ready stance.
- Reworked the jump smash legs from the supplied reference photos. The heels rise over planted toes at push-off, both feet fold backward with the racket-side foot higher, and the knees extend through the strike before flexing to absorb landing. Chrome sampled the cycle every 5 ms to check fixed segment lengths, toe contact, floor clearance, and the exact return to ready.
- Added independent pelvis and chest rotation to the jump smash. The skeleton coils side-on, and the pelvis opens 75 ms before the shoulders while airborne. Chrome verified the lead using the actual hip and shoulder positions, then checked shuttle contact, foot support, and recovery.
- Added navy sports shorts to Skeleton Lab. The waistband follows the pelvis, each leg opening follows its thigh, and the garment shares the existing canvas depth order with the skeleton and racket. Reviewed matched ready and airborne poses, plus squat and step from side and orbit views.
- Added a standing smash that shares the overhead swing with the jump smash. The right foot steps back and rolls onto the toe as the pelvis transfers toward the planted left foot. The shuttle meets the strings overhead and leaves forward and downward. Chrome verified both smash variants, front-foot support, exact contact, pause, recovery, and mobile playback.
- The left arm now tracks the incoming shuttle during preparation in both overhead smashes and turns its palm toward the cork. The guide blends out through the strike. Chrome checked the palm direction using the actual finger joints, smooth 5 ms samples, fixed segment lengths, exact racket contact, and recovery.
