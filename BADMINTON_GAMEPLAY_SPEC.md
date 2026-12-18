# Badminton singles — movement, shot resolution, contact and animation specification

## Master prompt for the coding agent

You are working in my existing 2D pixel-art badminton game. Implement a physically believable singles badminton gameplay and animation system. The character must react to the real position and movement of the shuttle, choose an appropriate stroke and use the correct racket hand, body orientation, footwork and contact animation in every region of the court.

This document is the target behaviour, not a requirement to rewrite the engine. First inspect the existing repository, rendering pipeline, player controls, opponent AI, physics, animation assets, scene coordinates, hit detection, timing and tests. Identify the existing integration points and explain the intended changes. Reuse existing code/assets and keep the game's current pixel-art style, camera and controls. Do not copy external game assets. Implement incrementally, running tests and checking the visual result after each step.

Important: do not implement a simplistic rule such as "left side of court = backhand; right side = forehand" or "rear court = smash." Court zone is a tactical prior only. The actual shot must depend on the predicted contact pose, local shuttle coordinates, height, time to contact, reach, game input and available animations.

No exact numerical animation timing, world scale, engine or sprite dimensions are assumed here. Proposed tuning values must be adapted to this project's coordinate system and assets. Keep thresholds configurable.

## 1. Scope and architecture

Implement or adapt these independent modules:

| Module | Responsibility |
|---|---|
| CourtModel | Dimensions, side ownership, net, court-relative coordinates, zone lookup |
| ShuttlePredictor | Predict upcoming valid contact samples from the existing trajectory |
| InterceptPlanner | Determine reachable contact pose, movement path, approach direction and timing |
| MovementController | Acceleration, directional movement, braking, footwork, planting and recovery |
| ShotResolver | Enumerate physically legal strokes, choose family and tactical type |
| AnimationController | Resolve movement/stroke clip, blend/transition, contact marker, sprite anchors |
| ContactResolver | Test actual racket–shuttle interaction at the contact window |
| ShuttlePhysics | Launch selected trajectory after verified contact; net/ground/out handling |
| PlayerInput / OpponentAI | Provide intent, aim and movement; never bypass contact rules |
| DebugOverlay | Show zones, local coordinates, predicted contact, reach, current state and selected shot |

Keep the gameplay state independent of projected screen coordinates and the visual sprite implementation. Separate the **stroke family** (body/arm mechanics), **shot type** (flight), **aim** (destination), and **footwork** (movement). The same overhead forehand family can support clear, drop, half-smash and smash, with appropriate clips or variants. The same shot type can have both forehand and backhand versions.

## 2. Court geometry and coordinates

Standard singles playing area: 5.18 m wide, 13.40 m long, with a net across the middle (half length 6.70 m). Net height is about 1.524 m at centre and 1.55 m at the posts. Use scaled equivalents in the game and preserve its established court geometry if intentionally stylised. Singles side boundaries are the inner sidelines; back boundaries are the outer back lines. The short service line is 1.98 m from the net. Do not confuse the doubles long-service line with the singles rally boundary.

Represent the shuttle in 3D world coordinates even if the game renders in 2D:
- x/y = floor plane.
- z = height above the court surface.
- ground shadow uses the floor projection.
- sprite display position uses the camera's projection from world position including z.
- prospective hit tests use world positions, not rendered pixel distance.

For either player define local court coordinates:
- courtForward: unit vector toward the net from that player's side.
- courtRight: unit vector pointing to the character's right when facing the net.
- longitudinal depth d = distance to net / half-court length; d=0 near the net, d=1 at baseline.
- transverse u = normalised horizontal position in that player's own frame, from left=0 to right=1.

Divide each half into a 3 × 3 grid (initial tuning: thirds). These zones are not official court markings, and their boundaries must not cause abrupt animation changes.

             NET / OPPONENT
          +------+------+------+
          |  FL  |  FC  |  FR  |  FRONT: d < 1/3
          +------+------+------+
          |  ML  |  MC  |  MR  |  MID: 1/3 <= d < 2/3
          +------+------+------+
          |  RL  |  RC  |  RR  |  REAR: d >= 2/3
          +------+------+------+
              OWN BASELINE

Mirror the local frame for the opposite side; do not hardcode screen north for both characters.

For the contact pose, calculate the shuttle position in **body-local** coordinates using the player's actual planned facing (which can differ from courtForward during a pivot):
    relative = shuttleContact.xy - predictedPlayerFeet.xy
    lateral = dot(relative, bodyRight)
    forward = dot(relative, bodyForward)
    height = shuttleContact.z - feetGroundZ

Positive lateral = to the player's anatomical right; positive forward = in front of their actual body. For a left-handed player invert the racket-side decision, not world coordinates. Use a central dead zone and hysteresis to avoid flickering between stroke families.

## 3. Shot context and resolver contract

Adapt the following illustrative TypeScript types to the existing codebase:

```ts
type CourtZone = 'FL' | 'FC' | 'FR' | 'ML' | 'MC' | 'MR' |
                 'RL' | 'RC' | 'RR';
type Hand = 'left' | 'right';
type StrokeFamily =
  | 'forehand_overhead'
  | 'backhand_overhead'
  | 'round_the_head_overhead'
  | 'forehand_underarm'
  | 'backhand_underarm'
  | 'forehand_drive'
  | 'backhand_drive'
  | 'forehand_net'
  | 'backhand_net'
  | 'forehand_block'
  | 'backhand_block'
  | 'forehand_kill'
  | 'backhand_kill';
type ShotType =
  | 'clear' | 'attacking_clear' | 'drop' | 'fast_drop'
  | 'slice_drop' | 'smash' | 'half_smash' | 'lift'
  | 'attacking_lift' | 'net_shot' | 'spinning_net'
  | 'net_kill' | 'drive' | 'push' | 'block'
  | 'late_drop' | 'recovery_lift';
type Intent = 'attack' | 'neutral' | 'defend' | 'auto';

interface ShotContext {
  zone: CourtZone;
  courtDepth: number;
  hand: Hand;
  bodyFacing: Vector2;
  playerFeet: Vector2;
  playerVelocity: Vector2;
  predictedContact: Vector3;
  shuttleVelocity: Vector3;
  contactTime: number;
  lateral: number;
  forward: number;
  contactHeight: number;
  netHeight: number;
  timeToContact: number;
  canPlant: boolean;
  canReach: boolean;
  intent: Intent;
  requestedShot?: ShotType;
  requestedAim?: Vector2;
  opponentPosition?: Vector2;
}

interface ShotPlan {
  family: StrokeFamily;
  shot: ShotType;
  animationId: string;
  movementMode: string;
  contactTime: number;
  contactPosition: Vector3;
  intendedLanding: Vector2;
}
```

These types are conceptual, not a drop-in implementation. Store per-clip timing, contact anchor and reach data in an animation registry. A failed resolver must return an explicit no-valid-shot result rather than force an impossible animation.

## 4. Shot selection matrix

Classify height using calibrated character waist, shoulder, overhead reach and actual net height; do not infer height from screen y. A shoulder-height interception may be above or below the net depending on character scale.

- LOW: underarm/low-contact envelope, normally below waist, including emergency reach.
- MID: comfortable waist-to-shoulder contact envelope.
- HIGH: above shoulder/overhead envelope; must still be below the stroke's maximum reach.

The entries below are **candidate shot types**; filter by actual contact envelope, relative position, incoming speed, balance and available clip.

| Zone | LOW | MID | HIGH |
|---|---|---|---|
| FL | Net, lift, recovery lift | Net, push, block, lift; kill only above net | Net kill, push, net, spinning net |
| FC | Net, lift | Net, push, block, lift; kill only above net | Net kill, push, net |
| FR | Net, lift, recovery lift | Net, push, block, lift; kill only above net | Net kill, push, net, spinning net |
| ML | Block, lift, recovery lift | Drive, block, push, lift | Smash, half-smash, drop, clear, interception |
| MC | Block, lift | Drive, block, push, lift | Smash, half-smash, drop, clear, interception |
| MR | Block, lift, recovery lift | Drive, block, push, lift | Smash, half-smash, drop, clear, interception |
| RL | Recovery lift, emergency return | Lift, drive, late controlled return | Clear, attacking clear, drop, fast drop, slice, half-smash, smash |
| RC | Recovery lift | Lift, drive, late controlled return | Clear, attacking clear, drop, fast drop, half-smash, smash |
| RR | Recovery lift, emergency return | Lift, drive, late controlled return | Clear, attacking clear, drop, fast drop, slice, half-smash, smash |

Conditional variants:
- LOW at the net: no net kill/smash; choose a legal net return or lift. A lift itself is invalid if shuttle cannot be reached.
- Net kill: contact on own side of net and sufficiently above the local net height with a downward trajectory that can clear it.
- Drive: mid-level or high-enough forward/side contact with a feasible horizontal path above the net.
- Block: appropriate against a fast incoming shot; not a universal overhead return.
- Push: controlled flat or shallow upward return through available space.
- Overhead/smash: requires sufficient overhead contact, workable forward reach and suitable body alignment. Smash additionally requires a feasible downward shot. If off balance/late, prefer a controlled drop, clear or legal recovery shot instead.
- Round-the-head: forehand overhead action toward the non-racket side, when there is time and a valid overhead pose.
- Backhand overhead: use when contact on the non-racket side and body orientation/reach favours backhand, particularly under time pressure. Do not magically switch racket hand.
- Late overhead: a distinct constrained pose/clip; only select strokes supported by its envelope. May allow a late drop or controlled clear.
- Shuttle behind body: attempt bounded legal pivot/reposition if time allows, otherwise use emergency stroke or miss. Do not rotate instantaneously.
- At the precise centre, prioritise a reachable comfortable family; do not oscillate when lateral offset crosses zero.
- Impossible contact, shuttle already grounded, invalid rally or obstructed trajectory = no shot. Never invent contact.

A stroke is not intrinsically tied to a single destination. For each eligible shot, aim straight (same lane), cross-court (opposite lane), centre, or left/right from centre. Validate destination and trajectory. Singles racket/arm movement should correspond to contact geometry and shot mechanic, not automatically face the destination. Cross-court is not a horizontal sprite flip.

## 5. Footwork by target position

These are default movement styles in the court frame. Select using distance, current velocity, time and existing animations, not just zone labels.

| Target | Approach | Contact pose | Exit |
|---|---|---|---|
| FL | Forward-left diagonal | Controlled lunge; forehand/backhand at contact | Push off toward recovery |
| FC | Forward | Lunge or short adjustment | Retreat to ready/next target |
| FR | Forward-right diagonal | Controlled lunge; forehand/backhand at contact | Push off toward recovery |
| ML | Left side movement | Side step, plant or lateral lunge | Step toward new base |
| MC | Short adjustment | Balanced ready/plant | Ready |
| MR | Right side movement | Side step, plant or lateral lunge | Step toward new base |
| RL | Pivot and backward-left movement | Forehand round-the-head or backhand/late pose if appropriate | Land, turn, recover forward |
| RC | Pivot and backward movement | Overhead stance with legal contact | Land, recover forward |
| RR | Pivot and backward-right movement | Overhead forehand if appropriate | Land, recover forward |

Implement acceleration, max speed, braking and turn-rate constraints. No teleportation; no switching feet without a valid transition; no moonwalking. For running phases, sprite foot motion should correspond to the world movement direction and speed. For planted/lunge poses, planted foot should stay grounded unless a deliberate step occurs. For airborne clips, drive the visual pose from the actual jump state.

For NPCs (or explicit movement-assist mode) choose an intercept position based on the legal contact anchor and time remaining, not the predicted shuttle landing position. Update the plan as the shuttle travels until the animation commitment window. During committed swing, restrict or cancel movement in a controlled manner according to the existing control policy.

For manual players honour player movement and input. Do not automatically drag a player around the court or choose a destination against their input unless an assist mode is enabled. The resolver can adapt an infeasible stroke to an explicitly allowed fallback, or report a miss/failed attempt based on the game's intended controls.

Recovery base is dynamic. It may shift toward likely straight replies, more forward after a good net shot or downward attack, and slightly deeper after a defensive high return. It is not a mandated court-centre waypoint. CPU/assisted recovery should be interruptible by the next opponent shot.

### 5A. Advanced footwork resolver — full court-to-court coverage

Footwork is a configurable sequence of physical movement primitives and poses, not a single animation assigned to a destination. The player can begin in **any** of the nine zones, including a previous lunge, landing, run or recovery. Build the route directly to the next feasible contact pose; never force a detour through centre. The same movement pattern should be reusable with different compatible shot types.

Terminology: racket leg (R) is the leg on the dominant-hand side, non-racket leg (N) is the opposite. For a right-handed character R = right, N = left. The terms Malaysian step and China jump are sometimes used for different coaching variants. In this specification, **Malaysian step** means the rapid approach to the rear non-racket/backhand corner for a forehand round-the-head overhead; **China jump** means a travelling rear/side overhead jump-out/block-jump variant. Do not confuse these with a generic jump smash or backhand turn. Match the precise pose sequence to an agreed visual reference before authoring a final clip.

#### A. Pattern registry

Each pattern defines approach, foot-contact order, required orientation, height/velocity constraints, contact phase, compatible stroke families and recoveries. The following names are suggested gameplay IDs, not mandatory asset filenames.

| Pattern ID | Start/conditions | Approach and stroke pose | Exit |
|---|---|---|---|
| `split_step_neutral` | Ready/recovering; opponent contact about to happen | Brief unload, land in balanced wide stance; push toward detected shuttle | Directional first step |
| `split_step_directional` | Direction predicted or visible | Asymmetric split landing, load appropriate foot to accelerate into route | Chassé/run/pivot |
| `adjustment_step` | Contact near body at any zone | One short step, small pivot or weight shift, plant before contact | Ready or next step |
| `front_single_lunge` | Short forward/diagonal distance | Push from rear support, extend R toward contact in normal net approach; strike near plant | Push back or short forward adjustment |
| `front_chasse_lunge` | Medium distance toward front | Chassé plus R lunge; forehand or backhand net/lift as local contact allows | Chassé/run back |
| `front_running_lunge` | Long distance to net, enough time | Directional run steps, brake in final R lunge; controlled reach | Stabilise then reverse |
| `front_pivot_hop_lunge` | Non-racket front corner, turn required | Pivot/hop on N to align, then R lunge across body | Push back, unwind |
| `front_interception` | High weak shuttle near net; early reach | Short explosive step or bounded hop; racket prepared above net, legal contact on own side | Land/plant, recover; no automatic kill if height invalid |
| `side_chasse` | Midcourt lateral contact within short/medium travel | Smooth lateral push and step-close/step; plant or hit while supported | Reverse or ready |
| `side_crossover_run` | Larger lateral distance, enough time | Crossover/run steps for coverage, decelerate and align before swing | Recovery run/step |
| `defence_body` | Drive/smash toward body | Low balanced stance; compact weight shift, minimal foot displacement | Return to defensive stance |
| `defence_racket_side_lunge` | Fast low/wide shuttle on racket side | Lateral push into R-side half/full lunge; compact forehand block/drive/lift | Push back with support foot |
| `defence_non_racket_side_lunge` | Fast wide shuttle on non-racket side | N-leg wide lunge for rapid, compact backhand defence while facing net when feasible | Push back toward ready |
| `defence_cross_lunge` | Greater reach needed non-racket side | R-leg crosses/steps across for extended backhand reach; turn only as needed | Unwind/pivot, recover |
| `defence_emergency_stretch` | Late, marginally reachable low/wide contact | Lower root, extend legal reach, support foot/controlled lunge; no imaginary reach extension | Longer recovery or miss |
| `rear_chasse_overhead` | Racket rear/centre, enough time for normal retreat | Pivot into side-on stance, retreat with chassé/run steps, plant and overhead | Turn and move forward |
| `rear_cross_behind` | Forehand rear corner; deeper or wider route | Cross-behind / retreat step and align, then grounded lunge or overhead stance | Pivot/hop into recovery |
| `rear_scissor_jump` | High rear contact, time for take-off | R loads behind body, take off with rotation/leg exchange, forehand overhead airborne; typically N lands behind, R steps toward net | Landing and continuous forward recovery |
| `rear_malaysian_step` | High shuttle toward non-racket rear corner; forward/neutral start, enough time for fast pivot | Rapid pivot and step sequence toward non-racket rear corner, enter side-on/round-the-head contact pose; may chain to scissor action if feasible | Land/plant, facing returns toward net, recover forward |
| `rear_backhand_turn` | Non-racket rear; overhead forehand no longer feasible but backhand reachable | Pivot toward rear around N where appropriate, step/plant R, backhand overhead with torso turned | Unwind through controlled pivot |
| `rear_backhand_late_lunge` | Late low or behind body, emergency rear contact | Turn, step out and lower into reach; late backhand/underarm family according to height | Stabilise then unwind; miss if unreachable |
| `rear_china_jump` | High shuttle drifting wide/rear, time to travel sideways/back in air | Side-on approach, jump outward toward contact, compact overhead while airborne, generally land toward the travel side; do not force scissor exchange | Absorb landing, pivot/chassé or run back |
| `rear_jump_smash` | Sufficient prep, a valid high forward contact and jump capability | Load, upward/controlled travelling jump, overhead smash at planned aerial contact | Physical landing and deceleration; cover likely block |
| `rear_grounded_overhead` | High contact achievable without jump | Stable pivot/plant with racket prepared, overhead stroke | Transfer weight toward next target |
| `recovery_forward` | Grounded after rear stroke | Step toward predicted base/next front target; start when landing permits | Split-step if time |
| `recovery_backward` | After front lunge | Push off planted leg, controlled backward adjustment and retreat; pivot if heading rear | Split-step or rear approach |
| `recovery_side` | After wide midcourt contact | Rebalance, reverse lateral momentum with available support foot | Ready or direct next route |

A jump is not required for every rear stroke. Malaysian step is an approach variant, not itself a stroke and not inherently a jump. Scissor, outward jump and vertical jump smash are distinct take-off/contact/landing patterns; a Malaysian approach may lead to a scissor/grounded round-the-head shot depending on its feasible contact plan.

Do not force a lunge to use the same leg in every context: the standard forward net approach often uses R, while a quick wide defensive interception may use either leg. Do not assign R/N from screen-left/right. Track support foot and anatomical identity explicitly.

#### B. Detailed key animation sequences

**Malaysian step / non-racket rear approach (right-handed example: rear-left):**
1. Begin in ready or after a prior front/mid recovery. Keep racket prepared and feet connected to root.
2. Load into directional split/pivot, turn shoulders/hips to permit backward-diagonal movement.
3. Execute quick retreat/turn steps toward the predicted rear-left intercept, with the specific R/N step order authored from the selected Malaysian-step reference. Avoid generic backward run facing the net.
4. Achieve the side-on pose and overhead reach over non-racket shoulder; same physical racket hand, no arm swapping.
5. If time and profile permit, use planted round-the-head or scissor contact; otherwise resolve to a compatible true backhand or miss. Do not use the Malaysian label as a reason to grant reach.
6. Stabilise after contact/landing, face toward net and recover forward or directly toward the next intercept.

**Scissor jump (rear overhead):**
1. Pivot into side-on preparation with R foot loaded rearward.
2. Apply actual take-off impulse. Forehand overhead contact occurs airborne at the validated time.
3. Rotate and exchange leg positions in the air. In the standard reference, N lands rearward and R follows promptly toward net.
4. Match landing frames to the floor collision and recover forward without an artificial pause. Do not turn the character 180° instantly or duplicate legs.

**Travelling rear jump-out / China jump:**
1. Choose only when high contact is reachable with lateral/backward jump trajectory and an appropriate clip.
2. Align/load, take off outward toward intercept, overhead contact during the flight.
3. Land consistently with actual travel direction; absorb landing and use a side/pivot recovery. Do not automatically insert scissor leg swap if the jump-out clip does not use it.

**Defensive response:**
1. Prepare low responsive stance with racket in front; split around opponent contact.
2. Body attack = short adjustment; wide attack = push toward racket or non-racket side with the appropriate support/lead leg.
3. Compact block, drive or lift at contact; avoid long overhead windup for low fast shuttle.
4. The character stays loaded/low during reach, then recovers after the plant. No generic full jump-smash pose for defence.

**Front lunge and retreat:**
1. For near net use single lunge; for longer approach use chassé/run plus lunge.
2. Use suitable torso/hand reach and trailing leg for balance. Net kill has a distinct high contact pose; low lift stays low.
3. Push from actual support foot, not slide the lunge sprite backward.
4. If next shuttle goes deep, transition from recovery into pivot/backward approach directly; no mandatory centre waypoint.

#### C. Movement from one shot location to the next

Use initial **pose and velocity**, not only start zone. Zone routing is a hint, not a state machine that must visit the cells step-by-step. The following matrix describes all 81 origin/destination pairs in nine-zone court coordinates; each entry is a candidate route family.

Legend: AD = adjustment; F = forward (short/long as distance dictates); B = backward (pivot/retreat); L = lateral; FD = forward diagonal; BD = backward diagonal. X suffix = long transit across both side columns. The final movement phase is still chosen by the **actual** contact height, local side, stance and reach. For instance, BD to the non-racket rear corner can select Malaysian step, conventional round-the-head approach, backhand turn, jump, or late recovery.

| From / to | FL | FC | FR | ML | MC | MR | RL | RC | RR |
|---|---|---|---|---|---|---|---|---|---|
| FL | AD | L | LX | B | BD | BDX | B | BD | BDX |
| FC | L | AD | L | BD | B | BD | BD | B | BD |
| FR | LX | L | AD | BDX | BD | B | BDX | BD | B |
| ML | F | FD | FDX | AD | L | LX | B | BD | BDX |
| MC | FD | F | FD | L | AD | L | BD | B | BD |
| MR | FDX | FD | F | LX | L | AD | BDX | BD | B |
| RL | F | FD | FDX | F | FD | FDX | AD | L | LX |
| RC | FD | F | FD | FD | F | FD | L | AD | L |
| RR | FDX | FD | F | FDX | FD | F | LX | L | AD |

Examples:
- FL → RR: finish actual front-lunge push-off; pivot, long direct backward diagonal, rear forehand stance or jump-out if feasible.
- FR → RL: front recovery into non-racket rear approach, select Malaysian step if reachable and compatible, or standard pivot/backhand fallback.
- RL → FR: rear landing/unwind then long direct forward diagonal, run into front lunge; do not wait at MC.
- ML → MR on successive smashes: low side/crossover recovery as time permits, then racket-side defence. Never reset pose to idle between impacts.
- RR → RR: small adjustment, maintain appropriate overhead preparation; no run to centre and back.

#### D. Pattern selection and animation metadata

Extend the InterceptPlanner to enumerate feasible combinations of move pattern + contact pose + stroke. Rank only valid combinations. Inputs: current support leg, feet positions or active clip phase, world velocity, body facing, root jump height, time to contact, target root/contact pose, expected outgoing stroke, recovery state. Typical priorities:
- small reachable adjustment before a costly run;
- grounded stance before unnecessary jump;
- use a movement/shot pair that can finish before contact;
- maintain momentum if possible, otherwise account for braking and pivot time;
- transition directly to the next shuttle when safe/feasible;
- prefer Malaysian/round-the-head only when their pose and time are actually available;
- if currently airborne and next shot cannot be reached without landing, return miss instead of changing jump trajectory instantly.

Illustrative metadata:

```ts
type Foot = 'left' | 'right';
type FootEvent = {
  timeSeconds: number;
  type: 'plant' | 'push_off' | 'toe_off' | 'takeoff' | 'land';
  foot: Foot | 'both';
};

interface FootworkClip {
  id: string;
  pattern: string;
  facing: Facing;
  durationSeconds: number;
  rootMotionSamples: RootSample[];
  footEvents: FootEvent[];
  // Contact clip can be integrated, or linked to an independently compatible swing.
  supportedStrokeFamilies: StrokeFamily[];
  contactWindow?: [number, number];
  entryPoseTags: string[];
  exitPoseTags: string[];
  canInterruptAt: number[];
}
```

Author clips using the existing sprite scale and camera, and sync frame timing to world motion. Use one authoritative movement source: either code motion with appropriate animation playback, or root motion extracted into the world controller; never apply both. Ground contact locks planted feet at world anchors until toe-off. If stretching the animation causes slide, select a different step length/cycle or add adjustment. For jumps, actual vertical root physics determines airborne height and landing; sprite projection and ground shadow agree with it. Racket-anchor tracks include the root jump displacement exactly once. Draw order/layers must preserve torso/arms/legs/racket connections on left/right and upper/lower court orientations.

For finite sprite sheets, prefer reusable movement primitives and compatible transition clips instead of rendering 81 distinct full trajectories. A pattern may be an ordered list of clips with explicit pose constraints; compound jump/shot clips are allowed when splitting would visibly break anatomy. Never instant-morph one planted foot into another. When a compatible transition is absent, mark missing animation and use a compatible simpler movement or reject the combination. Preserve existing ability to move manually; complex automatic approach is only for NPC/assist unless the player explicitly requests it.

#### E. Tests specific to movement

- Deterministically generate all 81 from-zone/to-zone pairs per side at short, medium and long time-to-contact, including prior recovery poses rather than only ready start. Select a valid pattern or explicit miss; do not require every pair to be reachable.
- Test mirrored handedness and both court sides independently.
- Verify Malaysian step approaches the non-racket rear corner and finishes in a forehand round-the-head pose; late arrival uses a legal alternative, not a forced animation.
- Compare grounded rear overhead, scissor jump, travelling jump-out and jump smash: distinct root/foot trajectories, landing physics, contact pose and recovery.
- Verify airborne contact height includes jump displacement once; no midair steering beyond movement model.
- Test front-to-deep transition immediately after lunge; rear-to-front immediately after landing; successive left/right defensive lunges; repeat same corner.
- Inspect every selected clip's keyframes: anatomical racket hand stays fixed, feet remain attached, planted foot does not drift, leg exchange occurs only when intended, ground shadow follows root, no clipping/snap at pose changes.
- Ensure jump and lunge reach limits are configurable and no new pattern gives artificial reach or guaranteed shots.
- Debug overlay should show active footwork pattern, target root, current R/N support, contact/plant/jump events and transition rejection reason.
- Run a visual shadow-footwork test scene without shuttle and a separate real incoming-shuttle test scene. The former tests motion/poses; the latter verifies timed contact and physics. A shadow clip alone is not validation of successful shot mechanics.

#### Reference material for the movement animation author

- BWF Coach Education Level 2, movement skills, typical movement patterns (forecourt/rearcourt): https://vbadminton.ru/sites/default/files/BWF_Coach_Manual_Level_2_English.pdf#page=97
- BWF Shuttle Time manual, scissor jump rhythm and recovery: https://blogs.sch.gr/xkonstant/files/2015/05/Shuttle-Time-Manual.pdf#page=74
- BWF Coach Education Level 2, defensive and forecourt recovery: https://www.smkrocks.com/wp-content/uploads/2022/04/BWF_Coach_Manual_Level_2_English.pdf#page=100
- Malaysian step example, forehand movement to the rear backhand corner: https://www.badmintomania.pl/en/training-at-home
- Example of Malaysian step demonstration and backhand transitions: https://www.youtube.com/watch?v=jcnPx206gaI

These references describe real movement. Use them to understand mechanics, not to copy video frames, assets or exact proprietary artwork. The detailed frame-by-frame Malaysian-step and jump-out variants need manual pose verification against the selected demonstration; names alone are not sufficient animation references.

## 6. Animation taxonomy and asset mapping

Start with reusable clips, then add variants as required. Do not create hundreds of unique sprites for every zone/shot/target combination.

Movement states:
- ready/idle, split_step
- 8 directions of run or shuffle (or the existing 4/8 directional scheme)
- brake/plant, pivot left/right
- forward and diagonal lunge
- lateral lunge
- overhead step/pivot, optional jump and landing
- recovery and return-to-ready

Stroke families:
- forehand/backhand overhead, round-the-head overhead
- forehand/backhand underarm
- forehand/backhand drive
- forehand/backhand net
- forehand/backhand block
- forehand/backhand net kill
- constrained late overhead/recovery variants where assets support them

Overhead may share anticipation between clear, drop and smash, but release/follow-through/power/timing should convey the selected stroke. Choose the animation by family, facing, shot and contact pose. The shot destination itself should be a parameter, not force a new clip in every case.

Registry (example):

```ts
interface StrokeClip {
  id: string;
  family: StrokeFamily;
  supportedShots: ShotType[];
  facing: Facing;
  durationSeconds: number;
  anticipationSeconds: number;
  contactWindow: [number, number]; // seconds relative to clip start
  racketTipTrack: RacketSample[]; // authored local positions across frames
  reachProfile: ReachProfile;
  recoverySeconds: number;
  movementPolicy: 'plant' | 'lunge' | 'airborne';
}
```

Author the racket contact anchor consistently per frame, transform with player root pose, facing and world projection. Preserve the anatomical racket hand across all frames, including backhand. Do not horizontally flip a right-handed stroke into a left-handed character unless the assets and rendering orientation explicitly support it. Use a proper orientation mapping or dedicated poses. Keep feet, racket, arms, torso and head anchored to the same character/root; avoid drifting, broken limbs or mismatched shadow. Pixel-art rendering should use pixel-perfect display settings where existing engine supports them; physics may keep fractional world coordinates.

Do not invent unavailable animations. Inventory existing assets and create a mapping/fallback plan. Only fallback to a physically compatible existing clip; if none, flag the missing asset and either implement a minimal compatible variant in the existing style or disable that stroke until the asset exists.

## 7. Interception, state machine and actual hit

State machine (adapt to existing patterns):

IDLE / READY → TRACK_SHUTTLE → MOVE_TO_INTERCEPT → PLANT / ANTICIPATE → SWING → CONTACT_WINDOW → FOLLOW_THROUGH → RECOVER → READY

Allow explicit transitions for MISS, CANCEL, POINT_END, LANDING (if airborne). Prevent duplicate impulses and stale swing events when restarting a rally.

1. Sample incoming shuttle trajectory for feasible upcoming contact points until net/ground/rally end. Reject unreachable contact time/height.
2. For each candidate time and stroke envelope, calculate possible player root/facing at contact and estimate movement + preparation time. Include acceleration, braking and turn constraints.
3. Filter for reachable candidates and select the best one, prioritising the player's real input or AI intent. Do not choose only the earliest sample if that causes worse/invalid contact.
4. Calculate required animation start = contactTime - clip contact marker time. Start only when preparation/pose can be achieved.
5. On entering the swing, lock the shot plan and facing for the committed phase (cancel according to control rules).
6. During the contact window, sample or sweep the real racket hit volume through actual shuttle position and time. Validate ownership, height, distance, current rally state and local net boundary. Use swept collision or substeps to avoid missed contacts at high speed/low FPS.
7. Only a valid collision triggers the outgoing trajectory. One successful hit max per swing. The contact sprite event and physical hit must agree. If no collision before window ends, play miss/follow-through; leave the shuttle trajectory unchanged.
8. Complete recovery and update readiness. No instant snapping to the base.

A clip event alone is not proof of contact. The racket cannot hit a shuttle on the other side of net before it crosses. A valid hit may follow through over the net, but its contact point must be on the player's own side (within the game's collision tolerance).

Illustrative resolver pipeline:

```ts
function resolveShot(context: ShotContext): ShotPlan | null {
  if (!context.canReach) return null;

  const candidates = enumerateStrokes(context);
  const physicallyValid = candidates.filter(candidate =>
    fitsContactEnvelope(candidate, context) &&
    hasCompatibleAnimation(candidate, context) &&
    canCompletePreparation(candidate, context) &&
    hasFeasibleTrajectory(candidate, context)
  );

  return chooseByInputOrAIScore(physicallyValid, context) ?? null;
}
```

Make all legality tests hard filters. Tactical scores (opponent location, power, risk, consistency, AI difficulty, zone preference) may rank valid candidates but must never override physical reach or animation constraints.

## 8. Shuttle trajectory

Use the existing physics or introduce a 2.5D ballistic/drag-aware solver if needed. Badminton shuttle drag is substantial; straight-line interpolation of screen position is not a realistic trajectory. If arcade simplification is intentional, keep the same contact/landing constraints.

| Shot | Desired flight | Typical landing depth on opponent half |
|---|---|---|
| Clear | High arc, long flight | Rear |
| Attacking clear | Faster, lower arc, above opponent reach when feasible | Rear |
| Drop / fast drop | Downward, short; speed differs | Front |
| Smash / half-smash | Fast downward shot; moderate speed for half-smash | Mid/rear depending angle |
| Lift / attacking lift | Upward trajectory from low contact | Rear |
| Net shot / spinning net | Low net clearance, short landing | Front |
| Net kill | Downward from above net | Front/mid |
| Drive / push | Relatively flat, quick | Mid/rear |
| Block | Absorb incoming speed, short controlled redirection | Front/mid |
| Late drop / recovery lift | Constrained controllable trajectories | Front / rear |

Solve velocity from actual impact position to a valid landing target with the chosen shot profile. Ensure path clears the local net height plus a small appropriate margin where possible, no impossible instant acceleration between hits, ground collision at z=0, proper singles bounds. An intentionally risky/mistimed shot can hit the net or go out if the game supports errors. Do not teleport the shuttle onto the intended landing tile. Render shadow independently from shuttle height.

Serve is a separate state: legal diagonal singles service court, low/high/flick variants, legal contact and service constraints. Use current game rules and controls; don't allow ordinary rally strokes to masquerade as serves. Do not change the scoring system by default.

## 9. Debug overlay (essential during development)

Toggle via existing debug system or a development-only shortcut. Display:
- all 9 cells per side with local zone ID;
- player feet/root, facing, court-forward, dominant hand and movement direction;
- shuttle world xy/z, shadow and trajectory;
- predicted contact sample, target root and path;
- reach envelope and real racket contact volume;
- eligible and rejected shot candidates with rejection reasons;
- selected shot, family, clip, current frame, contact window and state;
- landing target and net crossing height;
- hit/miss reason, one-contact-per-swing counter.
Use debug toggles, not permanent changes to the released UI.

## 10. Tests and acceptance scenarios

Use deterministic inputs and seeded AI decisions. Unit-test pure resolver logic independently from rendering. Integration-test physics, animation events and state transitions. Create a test scene or shot generator so every situation can be reproduced without playing entire matches.

Required matrix:
- 2 court sides × 9 zones × 3 heights × 3 local lateral positions × 3 local longitudinal positions = 486 contact contexts.
- Repeat for both dominant hands if the game supports handedness (972 contexts).
- Test representative reachable and unreachable variants, attack/neutral/defend intents and straight/centre/cross aim.
- It is OK for many cases to return null. Every non-null result must be physically valid and have a compatible clip, with mirrored logic for the opposite side.

High-priority explicit cases:
1. Right-handed player in FL but shuttle locally to their right: should be eligible for a forehand stroke, not forced backhand.
2. Right-handed player in FR but shuttle locally to their left: eligible backhand, not forced forehand.
3. Rear-left high, time to reposition: round-the-head or backhand according to pose/time.
4. Rear-left high, late and turned: constrained appropriate overhead/backhand or miss; no forced full smash.
5. Rear-right, shuttle below waist: no overhead smash.
6. Front-centre shuttle below net: no net kill; choose lift/net if reachable.
7. Front high above net, reachable on own side: kill allowed if trajectory clears net.
8. Mid-court fast incoming smash: legal block/lift/drive as height allows.
9. Shuttle too far, too low, too late or on opponent side: miss; no outgoing velocity reset.
10. Player moving rapidly: compensate for preparation and braking; no pose teleport.
11. Aim changes from straight to cross: changes trajectory but not anatomical racket hand.
12. CPU on opposite end: forward/right and movement direction handled in local frame.
13. Extremely high incoming speed and variable frame rate: deterministic hit window, swept collision as needed.
14. Trigger swing twice before contact: at most one impulse per valid swing.
15. Point ends mid-animation: clear pending callbacks and shot state.
16. Walk/run left, right, forward, backward, diagonal: no limb disconnect, foot sliding while planted, wrong facing or floating shadows.
17. Backhand pose must retain dominant racket hand; arms stay attached to same body, racket matches contact anchor.
18. Zone-boundary jitter: no rapid forehand/backhand or movement toggling; aim and reach are continuous.
19. Human manual control: no forced auto-walking unless assist enabled; NPC and player share legality checks.
20. Net/out/ground handling and rally ownership remain consistent after each stroke.

Visual QA: record/test representative front, mid and rear strokes on both sides. Inspect anticipation, contact frame, follow-through and recovery frame by frame; ensure shuttle, racket and character agree in world space and on screen. Compare existing visuals before/after, especially legs and arms. Do not silently downgrade existing animations.

## 11. Implementation phases and completion requirements

Phase 1: repository audit, coordinate frame and current behaviour baseline. Identify missing assets/physics assumptions.
Phase 2: court model, height/contact context, pure shot resolver and table-driven tests.
Phase 3: prediction + intercept planner + footwork resolver and movement-pattern registry (section 5A); ensure manual controls remain intact. Start with grounded patterns, then add Malaysian step, scissor jump, jump-out, jump smash and defensive variations in tested sub-phases.
Phase 4: map existing animations, contact anchors and state transitions. Add missing compatible clips as agreed.
Phase 5: contact resolver and trajectories, integrate player/CPU.
Phase 6: debug scene, test matrix, visual verification, tuning.
Phase 7: final integration review; remove temporary logging, keep useful optional debug features and document tuning.

Before making broad changes, present the file-level plan and identify which existing modules/assets will be reused. Unless blocked, continue with implementation in small tested increments, not merely a design proposal. Keep changes scoped to gameplay behaviour; avoid unrelated visual redesigns or dependencies. Never claim that a test or visual check passed unless it actually ran successfully.

Definition of done:
- Every reachable shuttle is evaluated from its real relative pose and height, never zone alone.
- Valid shot choices follow the matrix/constraints; invalid choices are rejected.
- Movement and animations are connected to contact timing without snapping or switching racket hand.
- Physical return occurs only after valid racket/shuttle contact.
- Both court sides use the same local-coordinate logic.
- Advanced movement patterns, all 81 origin/destination routes and support-foot/jump transitions are evaluated by the same reach and timing constraints.
- Input and AI integrate through shared rules; existing controls and graphics remain intact.
- Automated tests pass, and representative clips have been inspected.
- Report files changed, animations reused or missing, tuning values, tests performed and known remaining limitations.

## Design decisions / limitations

This is an engine-agnostic target specification, not an inspection of the current code or assets. The matrix is a pragmatic, conservative first implementation for a realistic-looking arcade/simulation hybrid, not an exhaustive biomechanics model. Zone thirds, collision tolerances, animation durations, character reach, power/accuracy, AI preferences and physics constants must be calibrated against the actual sprites and physics. The game's visual orientation may require additional pose variants. Real-world tactics are guidance; fun, responsive controls and believable visual timing remain important.
