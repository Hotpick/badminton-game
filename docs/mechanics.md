# Game mechanics — how it works today

A reader's guide to the gameplay as it is in the code right now (2026-12-17). `DESIGN.md` describes
the intent; this file describes the current behaviour and the real numbers. Every value below comes
from the source file named in its section. If you change a number there, change it here too.

Units: metres, seconds, m/s. Coordinates: `x` across the court (0 is the centre line), `y` along the
court (0 is the net, `+y` is P1's half at the bottom of the screen), `z` is height.

---

## 1. One rally, step by step

1. **Serve.** Both players are locked inside their service boxes: they cannot step, jump or lunge.
   The stick or WASD only aims. The server presses a shot button and the shuttle leaves from a fixed
   point 1.0 m high, beside the body.
2. **Flight.** The shuttle flies with gravity and drag. The game works out the whole path the moment
   the shuttle is hit, so the AI, the assists and the "ideal timing" all read the same future path.
3. **Movement.** The receiver runs with inertia. A well-timed split-step makes the first step faster.
4. **Swing.** The player presses a shot button (*charge*: power builds up), releases it (*swing*: a
   0.16 s contact window opens), then the racket recovers for 0.22 s.
5. **Contact.** On the first simulation tick inside the window where the shuttle is within racket reach,
   the game scores the hit (timing × position × balance × pressure). The button plus the contact
   context decide the shot type. Aim and quality decide where it lands.
6. **The rally ends** when the shuttle lands or hits the net. Body hits don't exist: the shuttle
   flies through players (§8).
   The winner of the rally scores and serves next.

The simulation runs at a fixed 120 Hz (`SIM_DT = 1/120`) and is deterministic for a given random seed.

---

## 2. Court and shuttle — `src/sim/constants.ts`, `src/sim/shuttle.ts`

| Item | Value |
|---|---|
| Half-court length (net → back line) | 6.7 |
| Singles half-width | 2.59 (5.18 wide) |
| Short service line | 1.98 from the net |
| Net height | 1.524 at the centre, 1.55 at the posts (sags towards the middle); posts at x = ±3.05 |
| Lines | count as **in** |
| Shuttle drag | quadratic, terminal velocity 6.8 m/s; 4 integration substeps per tick |

**Net.** When the shuttle crosses `y = 0` below the net height (between the posts), it dies and
drops onto the hitter's side. That rally ends with the reason "net".

---

## 3. Controls — `src/input/keyboard.ts`, `src/input/gamepad.ts`, `src/input/touch.ts`

| Action | Keyboard | Gamepad |
|---|---|---|
| Move; at contact, aim | WASD | left stick |
| High (clear / lift / high serve) | J | A |
| Soft (drop / net / block / short serve) | K | B |
| Power (smash / kill / flick serve) | L | X |
| Flat (drive / push / attacking clear) | I | Y |
| Slice modifier | U | LB |
| Deception (delayed contact) | O | RB |
| Split-step | Space | RT |
| Jump | Shift | LT |
| Pause / menu | Esc / M | Start / Select |

There is no lunge button. The shot button lunges on its own (see §5).
Touch controls exist too. On touch, split-step is always automatic and timing assist is on by default.

---

## 4. Movement — `src/sim/player.ts` (`PLAYER`)

| Parameter | Value |
|---|---|
| Top speed forward (towards the net) / sideways / backwards | 5.0 / 4.0 / 3.6. Diagonals follow an ellipse between these |
| Acceleration / braking | 10 / 16 m/s² |
| Braking hard at > 3 m/s | costs balance (0.5 per second of braking) |
| Limits | 1 m outside the court lines, no closer than 0.25 to the net |
| Base (`PlayerState.base`, `baseAfter`) | 3.6 from the net, centre, at the start of a rally; after your own shot 3.8 (clear, lift, high serves), 3.3 (drive, push), 3.0 (smashes, net kill), 2.6 (drops, net shots, blocks, short serve), shifted sideways by 0.25 × the landing x (at most 0.6). Auto-return, the AI and the base marker all use it |

**Split-step** (Space). A hop of about 5 cm, about 0.2 s in the air. Any landing gives a **loaded first
step**: acceleration 19 instead of 10, for 0.3 s. The timing grade (Perfect within ±0.07 s of the
opponent's hit, Good within ±0.16 s) is shown **only in the training drill**. In a match, every landing
gets the same boost, whatever the timing.

**Jump** (Shift). Rises about 0.45 m (about 0.6 s in the air) and keeps 90% of the run-up speed.
Landing costs 0.15 balance, or 0.30 if moving faster than 2.5 m/s, then a 0.15 s recovery.
An overhead power shot hit in the air becomes a *jump smash*.
At full charge and ideal contact it launches at up to 122 m/s (95 m/s from the ground).
Higher contact also lets it take a steeper path to the opposing court.

**Balance**, from 0 to 1. Lunges cost 0.35, landings and hard braking cost some too. It comes back at
0.9 per second while standing. It scales shot quality (§6).

**Stamina (match prototype).** Lunges and jumps from a run-up cost more than ones from rest.
A jump smash adds fatigue at contact. Other strokes use the cost of the movement leading into
them. Above the fatigue threshold,
the push-off out of a lunge or jump landing loses up to 25% of its usual acceleration during
recovery. Fatigue drops during slower grounded movement in a rally. At the next serve, 65% of
the previous fatigue carries over. A new match starts fresh.

**Readiness** (`readiness`, `READY`), from 0 to 1: how long the player has already been standing
(speed below 1 m/s), reaching 1 after 0.25 s. Running resets it to 0. In the air (split-step, jump)
it is frozen. A lunge counts as fully ready from its start, so net play is not punished. Inside the
contact window (after the release) the threshold is 1.5 m/s, because the stick both aims and moves the
body at that moment. While charging it stays at 1 m/s: walking into the shot while charging is being late.
It caps the overhead power shots and scales quality (§6, §7).

**Recovery after your own shot** (`startShotRecovery`, `SHOT_RECOVERY`). Right after contact,
acceleration drops to 35% (braking does not): 0.25 s after an overhead, 0.4 s after a jump smash
(counted from the landing), 0.1 s after a side or under stroke. A lunge keeps its own 0.4 s recovery.

**Racket reach** (`reachVolume`, `inReach`). A cylinder of radius 1.35 around the body, from 0.25 m up
to shoulder height (1.45 m). Above that, a dome reaching about 2.75 m. During a lunge the reach shifts
0.55 forward and 0.45 lower, grows by 0.15, and the lowest reachable point drops to 0.05 m.

---

## 5. The swing — `src/sim/swing.ts`, `src/sim/world.ts`

| Phase | What happens |
|---|---|
| **charge** (button held) | power goes from 0 to 1 over 0.5 s. Movement drops from 85% of speed (power 0) to 40% (power 1); braking stays at full strength, so a charging player stops rather than slides |
| **swing** (button released) | contact window 0–0.16 s after release. Deception moves the window 0.08 s later |
| **recover** | 0.22 s, no new swing |

If the window closes without contact, it is a **whiff**.

**Stroke type** comes from the predicted contact height relative to the feet (`strokeFor`):
overhead ≥ 2.0 m, side 0.9–2.0 m, under < 0.9 m. A jump counts as 0.3 m lower.
**Forehand or backhand** (`strokeSide`, `SIDE` in `swing.ts`; spec S009) comes from how far the ideal
contact point is to the player's right, in the player's own frame. The edge is the body centre for side
strokes and 0.1 m to the left of it for overhead and under strokes. Within ±0.05 m of the edge the
side doesn't change. The side is otherwise recomputed every tick while charging, except:
- overhead and under: type and side are locked once the button is released or the best point is
  0.2 s away (`SIDE.lockBefore`), through the contact;
- in a lunge the side picked at its start holds;
- side strokes: the actual contact picks the side, unless it is within ±0.05 m of the body centre.
The side doesn't change the shot or its quality yet; the renderer uses it for the pose.
Measured on AI vs AI (120 rallies per level): after the first choice the side changes in 0.2–0.5%
of swings, never twice (before: 8–11% of swings changed side while charging, 22–37 of them twice or more).

**Auto-lunge** (`World.autoLunge`, `AUTO_LUNGE`). The shot button lunges by itself when the shuttle is
out of reach standing but reachable with a lunge:
- *early:* while charging, once contact is 0.26 s away or less, so the front foot plants on the hit;
- *late fallback:* a quick tap with no charge lunges as the swing starts;
- never backwards.

**Timing assist** (`autoTiming`). If the button is released too early, the swing waits until 0.02 s
before the ideal moment.

---

## 6. Contact quality — `src/sim/shots.ts`, `World.tryContact`

```
quality = timing × (1 − 0.45·positionError) × (0.6 + 0.4·balance) × pressure × readiness factor
```

**Readiness factor** (`READINESS`): 1 when readiness ≥ 0.8, 0.85 from 0.4 (*late*), 0.7 below (*rushed*).
Serves always count as ready.

**Timing** (`gradeTiming`): the error is *release time − ideal moment*. With deception, add the
0.08 s delay to the release time. The contact time doesn't count. An early swing that catches the
shuttle later in its window is still Early, because the racket is already on its way out:

| Error | Grade | Factor |
|---|---|---|
| ≤ 35 ms | Perfect | 1.00 |
| ≤ 80 ms | Good | 0.85 |
| ≤ 150 ms | Early / Late | 0.65 |
| more | Early / Late | 0.45 |

**The ideal moment** (`World.idealSwingTime`) is the point of the flight with the smallest position
error that is inside reach. It is worked out **at release** and looks at both parts of the flight:
- **the part already flown** (up to 0.25 s back, `IDEAL_LOOKBACK`): checked against where the player
  actually was at each tick (`trail`), so releasing after the best point has passed counts as **Late**;
- **the part still to come:** checked against where the player stands now.

If no point is in reach standing, the moment comes from the auto-lunge plan
(`World.idealContactTime` combines both). The moment used for the grade is the one visible **at the
start of the release tick**, before the body moves (`seenIdeal`): in a lunge the body still travels
forward during that tick, and the best point could jump from the shuttle coming over the net to a
lower one ~0.3 s later, grading an on-time release as Early. The AI releases using the same
function, so it is graded against the same moment.
In practice: ±30 ms is Perfect, ±60 ms Good, ±120 ms Early/Late.
A release about 0.2 s early on a clear is a whiff.

**Position error** (`positionError`), from 0 to 1. The best distance from the body is 0.4 for overhead
and 0.75 for other strokes. Each 0.7 of difference adds 1. Contact more than 0.25 behind the body
adds 0.4. Contact below 0.6 m over the feet adds up to 0.35.

**Pressure.** The incoming shuttle's speed at contact is mapped from 6.5 m/s (pressure 0) to 13.5 m/s
(pressure 1). A clear arrives at about 6.4 m/s and a full smash at about 13. Quality drops by up to 40%,
and the shot family absorbs part of the drop: soft 75%, flat 45%, high 20%, power 0%.
**Defending an attack** (`DEFENCE`, `defending()`; it applies when pressure is at least 0.5, i.e.
a smash or a net kill). Each reply has its own price:

| Button | Reply | Reward | Risk |
|---|---|---|---|
| Soft (K) | Block to the net | absorbs 75% of the pressure, the safest reply | a loose block floats higher over the net by `0.7·(1 − q)` m, so the attacker can kill it |
| Flat (I) | Counter-drive, from any height below the head | a flat shot at 33 m/s that lands deep (5.8–6.4 m) and pushes the attacker back | absorbs pressure only on **Perfect** (80%); otherwise just 10%. A mistimed counter tilts by `60°/s × timing error`, up to 6°: early → higher and longer (often out), late → lower |
| High (J) | Lift | resets the rally | under pressure it lands shorter by `3·pressure·(1 − q)` m, so it often reaches mid-court for the next smash |
| Power (L) | (no counter-smash from low) | — | absorbs nothing |

The attacker carries a risk too: a smash from a poor contact aims closer to the net, by `1.5·(1 − q)` m.

**Reading a smash** (`TELL` and `World.tell` in `world.ts`). An overhead Power swing shows its
direction `TELL.lead` = 0.18 s before the ideal contact. The court shows it as an orange strip on the
defender's half, `±0.35` m around the x the smash will go to. The defender then has about 0.5 s
instead of 0.3. Drills and lessons draw the same strip for the robot's smash feeds (`smash`,
`smash-jump`): its target is chosen when the windup starts, and the strip shows `TELL.lead` before the
feed until the rally ends. The robot never fakes.
- From that moment the aim is **locked**: moving the stick no longer changes where the smash goes.
  A human commits the stick direction 0.18 s before contact.
- **Deception (O)** leaves the aim free, so the strip may be a fake. The price is the usual
  deception delay: the release has to come 0.08 s earlier.
- **Block stance:** if Soft (K) is held from before the opponent's hit, a block against an attack
  (pressure ≥ 0.5) is graded with timing windows `TELL.stanceWiden` = 1.7× wider. The cost is that
  charging slows movement down to 40%.

**Quality below 0.3 → "Frame!"**: an uncontrolled shot (large scatter, random depth).

---

## 7. Which shot comes out — `resolveShot`, `SHOT_SPECS`, `planShot`

Zone is measured from the net: front < 2.3, mid 2.3–4.6, rear > 4.6.
"Above the net" means the contact is more than 0.15 above the net's height at that point.

| Button | Overhead | Side | Under |
|---|---|---|---|
| High (J) | Clear | Lift in the front zone, otherwise Clear | Lift |
| Flat (I) | Attacking clear | In front: Push from 1.2 m up, Attacking lift below 1.2 m; otherwise Drive | In front: Attacking lift (contact is below 0.9 m); otherwise Attacking lift, or a counter-drive under attack |
| Soft (K) | Drop (power ≤ 0.55) or Fast drop. With slice: Slice drop (aiming cross) or Reverse slice | Net shot or Cross net in front, otherwise Block | same as side; in front below 0.3 m — Lift |
| Power (L) | Net kill (front zone and above the net); rushed → Attacking clear; power < 0.25 → Stick smash; late or power < 0.6 → Half smash; else Smash, or Jump smash in the air | Net kill in front above the net, otherwise Drive | Attacking lift |

**Serve:** J high, K short, L flick, I drive. The direction is always diagonal; the stick moves it
towards the centre line or the side line.

**Where it goes.**
- **Depth:** each shot has a depth range on the opponent's half. Power, plus aim towards or away from
  the net (±0.45 of the range), picks a point in it.
- **Direction:** sideways aim sends the shot towards that line. With no aim it goes roughly
  straight from the contact point. Slice shots force cross-court or straight.
- **Net height ladder (`NET_LADDER`):** a Net shot or Cross net played from more than 0.2 m under
  the tape floats: +0.7 m of net clearance and +0.5 m of depth per metre below that point. From 0.6 m
  it crosses ~0.5 m above the tape and stays above kill height on the far side for ~0.3 s (0.48–0.78 s
  after contact); from tape height it stays tight. The pop-up adds "· низько" from +0.3 m of float
  (contact below ~0.9 m).
- **Scatter:** the target moves randomly by `spread·(1 − q)² + 0.05` (smashes get up to 0.1 more).
- **Low quality** also asks for a lower net clearance (up to 0.35 m less), cuts smash speed
  (down to 80%) and lowers the apex of high shots (down to 85%). The solver only accepts paths
  that land on the target, so a lower clearance request never puts the shuttle into the net.
  Net errors come from scatter, from the counter-drive tilt and from fixed-speed shots.

| Shot | Depth from the net | Trajectory |
|---|---|---|
| Clear / Attacking clear | 5.5–6.4 / 5.8–6.4 | apex 7.8 / 4.8→4.2 m |
| Lift / Attacking lift | 5.3–6.4 / 5.4–6.4 | apex 6.0 / 3.7 m |
| Drop / Fast drop | 0.9–1.9 / 1.9–2.9 | net clearance 0.30 / 0.12 |
| Slice / Reverse slice | 1.3–2.3 | clearance 0.10 |
| Smash / Half / Stick / Jump | 3.6–5.6 / 3.2–4.8 / 2.8–4.2 / 3.2–5.4 | 78→95 / 62 / 64 / 92→110 m/s at launch |
| Drive / Push / Block | 4.0–5.9 / 2.3–3.6 / 0.6–1.5 | clearance 0.15 / 0.12 / 0.08 |
| Net shot / Cross net / Net kill | 0.35–0.9 / 0.4–1.0 / 1.4–3.4 | clearance 0.04 / 0.05; kill 32→42 m/s |

---

## 8. Rules and scoring — `src/sim/rules.ts`, `src/modes/match.ts`

- **Scoring:** rally point. 3×15 (default): a game to 15, win by 2, capped at 21.
  3×21 is an option: to 21, capped at 30. A match is best of 3 games.
- **Serving side:** from the right when the server's score is even, from the left when odd.
  The winner of a game serves first in the next game.
- **Ends:** sides change after each game and at 8 points (or 11 in 3×21) in the deciding game.
  The change is only announced; P1 always stays at the bottom of the screen.
- **Faults:**
  - *out:* lands outside the singles court;
  - *net:* hits the net, or doesn't cross it;
  - *serve-box:* the serve lands outside the diagonal box (from the short service line to the back line).
- **No body hits** (removed on 2026-12-17). The shuttle doesn't collide with players. It flies through
  and the landing decides the rally. A smash at a player who doesn't return it still lands in, so it
  is still a winner. The racket can take the shuttle right up to the torso.
- After each point there is a 1.8 s pause, then both players are placed for the next serve.
  There is no time limit on serving.

---

## 9. AI — `src/ai/aiPlayer.ts`

The AI is just another controller. It "presses" the same buttons as a person and uses no assists.

1. **Reaction:** for the first `reaction` seconds of each flight it doesn't move.
2. **Reading the shot:** it plans from the true path plus a read error that shrinks as the shuttle comes
   closer. It picks the reachable point closest to its preferred height, `2.15 + 0.4·aggression` m
   (2.27 / 2.39 / 2.55 by level), and earlier points win ties. So even Easy tries to take high balls
   overhead, where a smash is possible. If the shuttle will pass through its reach anyway, it hits
   from where it stands.
3. **Shot choice:** made about 0.65 s before contact (`CHOOSE_LEAD`), late enough to see whether the
   opponent has recovered to their base. A weighted pick by stroke, zone and where the opponent stands. Overhead in the
   rear court, Power (a smash) weighs `0.35–0.55·aggression + 0.15`. It is the top option against a
   deep opponent; against an opponent at the net, a clear still comes first. Overhead in mid-court,
   Power weighs `0.6·aggression + 0.3`. Under pressure above 0.3 it adds blocks (`1.6·pressure`); from 0.5
   on, below head height and outside the front zone, it adds counter-drives (`1.2·pressure·aggression`).
   An accurate AI lands more of them on Perfect. With probability
   `1 − tactics` all options weigh the same. It aims away from the opponent.
   **Net height ladder:** in the tactical choice, a contact in front under the net cuts the Soft
   (net shot) weight by up to 70% (fully at 0.8 m below the float point); the random choice ignores it.
   **Punishing position** (`outOfPosition`): the opponent's position 0.5 s ahead (from their current
   speed) is compared with their base. At the net (< 2.4 m) or 1.2 m in front of the base this is 1,
   and from 0.4 m it starts to rise. It adds a Flat option of weight `1.2·punish·out`: an attacking
   clear, attacking lift or drive, aimed as deep as possible. It is not added above the net in front or
   from push height, and only in the tactical choice (with probability `tactics`): in the random choice all
   options weigh the same, so an added option would not depend on `punish`. **Against the run:** with probability `wrongFoot`, if the opponent runs sideways
   faster than 1 m/s, the AI aims at the opposite corner.
   **Smash tell:** the AI shows its real aim (`aimIntent`); with deception (its `deception` chance)
   the smash shows the other side. As a defender, once the opponent's tell appears it shifts its
   base by `0.35·tell.x·tactics` (up to 0.7 m) toward it, so a fake pulls it the wrong way.
   Before the tell existed, the AI's aim often never reached the World (the contact came while its
   swing was still in `charge`), so its smashes went straight. Its deception was never applied
   either: the World reads it at the release, and the AI set it only later.
4. **Timing:** it starts charging only when it is in place (within 0.45 of the stand point) or in the
   last 0.14 s. It releases at the ideal moment plus Gaussian noise `timingSigma`.
   It lunges (by script) when it can't run to a ball lower than 1.7 m.
   **Net lunge** (`AI_LUNGE`): a ball below 1.55 m and closer than 2.0 m to the net is taken with a
   lunge, not by walking up to the net. The AI stops 2.0 m short of the contact point (on the line from
   the contact to itself, tilted back), or stays put if it is already closer, and lunges toward the
   shuttle 0.22 s before contact. The lunge carries the body about 1.1 m, so at contact it is about
   0.8 m from the shuttle. In general the AI never aims to stand closer than 0.7 m to the net.
5. It leaves balls going clearly out. After its own shot it goes back to the same base a human
   player has (§4, `PlayerState.base`), but first waits `returnDelay`, and aims at a base off by a
   random error (σ `returnError`, 60% of it in depth).

| Level | Reaction | Timing σ | Read error | Speed | Split-step | Tactics | Aggression | Punish | Against the run | Return delay / error |
|---|---|---|---|---|---|---|---|---|---|---|
| Easy | 0.30 s | 65 ms | 0.45 | 78% | 20% | 35% | 0.3 | 0.15 | 0 | 0.35 s / 0.5 m |
| Medium | 0.22 s | 40 ms | 0.25 | 90% | 60% | 65% | 0.6 | 0.6 | 0 | 0.1 s / 0.2 m |
| Hard | 0.15 s | 22 ms | 0.10 | 100% | 95% | 90% | 1.0 | 0.9 | 60% | 0 / 0 |

Only Medium and Hard use jump smash, slice and deception (Hard does so 15–30% of the time).

---

## 10. Modes and settings

- **Match vs AI** (3 levels), **2 players** (P2 on a gamepad), **AI vs AI** (spectator mode,
  restarts itself after the match; `T` toggles slow motion).
- **Tutorial** (`src/modes/tutorial.ts`, lessons in `src/modes/lessons.ts`, spec S008): a course of lessons
  with a goal per step, and a practice mode per lesson. It runs on top of the training drill with the same
  physics. Each lesson sets its own assists while it runs (auto-return is always off) and never touches the saved settings. Attempts in
  slow motion (T) do not count. Progress is saved in localStorage (`badminton.tutorial.v1`). The first launch
  asks «Вперше граєш?». Ready lessons so far: 1 Movement (4 floor markers, back to the base after each),
  2 Swing and timing (3 hits at 80%+ power, then Good+ timing on 5 of the last 8), 3 Shot families
  (3 in-court shots per button; judged by `ContactEvent.family`), 4 Aim (2 landings in each of three
  floor zones: left deep, right deep, short), 5 Serve and receive (3 high and 3 short serves diagonally
  into the receiving box, then return 3 robot serves). After lesson 5 the menu offers an easy match once.
  6 Split-step (Good+ on 5 of the last 8; hidden on touch), 7 Reach (4 returns from a lunge, then 3 jump
  smashes in the court), 8 Defence (3 blocks, 3 counter-drives, 3 lifts against smashes).
  An AI demo (Hard `AiPlayer` at 0.5×, 3 feeds, buttons highlighted) plays a step for the player: on its
  own before the first try of each step in lessons 6–8, otherwise from the pause menu. Any button stops it,
  and demo shots never count.
  9 Slice & deception (3 slice drops, then 3 deceptive shots in the court), 10 Positional play (8 in a
  row in the court without "не встиг", robot pause 0.4 s instead of 1 s), 11 Final (real rallies against
  the Easy AI on a normal match: win 3 before the AI wins 5, otherwise the count restarts at 0:0).
  After 3 identical mistakes in a row a targeted tip shows until the next success. After 20 attempts or
  3 minutes on a step the pause menu offers «Пропустити урок» (status skipped).
  On touch, lessons 6 and 9 are hidden (no split-step, slice or deception buttons). The step's on-screen
  buttons pulse, and a «тягни тут» ring shows in the stick zone when the step is about moving or aiming.
  The AI demo lights the buttons it holds and moves the stick. Lessons 1 and 4 have touch-specific text.
- **Training** (`src/modes/hitDrill.ts`): a robot feeds and you return. Drills: mixed, rear, front,
  defence, serve (switch with F). The assist toggles and the reach-zone view are there too.
  This is the only place where split-step timing is graded.
- **Shot lab:** shuttle flight physics.
- **Settings per player** (saved in localStorage): timing assist, auto-return to the base, auto split-step.
  All are **off** by default on desktop. Timing assist and auto-return are on by default on touch devices.
- **Base marker:** a faint ring with a cross on the floor at the human player's base (§4), brighter the
  further the player is from it. Shown in matches and in training, not for the AI.
  P2 can steer relative to the screen or relative to the player.

**Feedback during play:** a pop-up with the shot name and timing grade (human players only).
When the player was not ready, it adds "· не встиг", and a downgraded shot reads like
"Smash → Half smash" (`shotCaption`, `lateTag`). Also:
the shuttle trail coloured by shot family; a recorded racket sound; a landing mark coloured
in / net / out; and the scoreboard.

---

## 11. Behaviour measured on 2026-12-17

Measured with headless Vitest runs: 60 rallies per pairing, plus a sweep of release times.
These describe the current numbers, not the design intent.

- **Timing grade (fixed on 2026-12-17).** Before the fix, the ideal moment was taken only from the path
  still ahead and graded at contact. That made every late release Perfect: on a clear, anything from
  180 ms early to 180 ms late was Perfect, and 70–80% of all hits were Perfect at every level.
  After the fix: a proxy "novice" (0.4 s reaction, 110 ms timing noise, no tactics, no split-step)
  gets Perfect on 34% of hits and wins 20/60 rallies against Easy (it was 31/60).
  A proxy "casual" player wins 30/60 against Easy and 10/60 against Medium.
- **Frames at the net (fixed on 2026-12-18).** The AI released by its own plan's time, and a lunge
  moved the ideal moment by 0.2–0.5 s between the decision and the grade. Near-net contacts (tape
  height to 0.4 m below) ended in a frame 7–9% of the time, all graded Early. Now the AI and the
  grade use the same moment, seen before the body step: 2 frames in ~250 such contacts per level.
  Level balance over 400 rallies: 334 / 377 / 321.
- **AI levels (120 rallies each, after the fix):** Medium beats Easy 98/120, Hard beats Easy 110/120,
  Hard beats Medium 93/120. Before the fix these were 79, 97 and 78.
- **Rally length:** about 12–13 shots on average between AIs (was 9–10 before the timing fix).
- **How rallies end:** before body hits were removed, 17–30% of rallies ended on the body; after the
  timing fix it was 14%, mostly smashes and net kills at a player with no swing. Now about 80% are
  winners that land in and 15–25% are out or net (120 rallies per pairing). The most common last shots
  are net kills, blocks, net shots and lifts. Between AIs, rallies average 11–15 shots, and a few run
  past 40 shots.
- **Smashes:** at first they were rare: per about 600 shots, Easy 1, Medium 8, Hard 18. After the
  timing fix and the AI tuning (higher preferred contact, heavier smash weights), smashes are
  7% / 8% / 10% of shots for Easy / Medium / Hard. A smash ends the rally with a winner 7–28% of
  the time (the weaker the defender, the more often). Smashes almost never go out or into the net.
- **Smash defence.** A smash takes about 0.3 s to reach the defender.
  - *Before the defence rules:* any button returned a shuttle near the body if released within
    about 120 ms early to 30 ms late, and every reply landed in. The choice of button didn't matter.
  - *Now* (12 seeds, smash near the body):
    - Block: in every time, q 0.4–0.85, lands 0.7 m from the net.
    - Counter-drive: Perfect lands in deep every time; Good-early lands out 10–11 times out of 12;
      later than +40 ms it is a frame or a miss.
    - Lift: lands 3.5–4.3 m deep instead of 5.6.
  - *AI vs AI* (120 rallies per pairing): replies to a smash are about 50% blocks, 20–40%
    counter-drives and about 15% lifts. Within the next two shots:
    - a block loses 1–8 times and wins 7–12 times per 35–75 blocks (loose blocks get killed by
      stronger attackers);
    - a counter-drive loses 1–7 times and wins 0–3 times per 14–56;
    - a lift loses 2–5 times and never wins.
  - *Smash reading* (200 AI rallies per pairing; "won" and "lost" count rallies that end within the
    next two shots after the smash):
    - With the tell, smashes reach the lines, and 25–40% of smashes are winners (7–28% before).
      Level balance holds: Medium–Easy 89/120, Hard–Easy 112, Hard–Medium 93, Hard–Hard 61.
    - An honest smash wins 29–38% and loses 4–5%. A fake one wins 43–64%.
    - With the AI defender not reading the tell, an honest smash wins 42–49% and a fake one 36–38%.
      So reading the tell helps against honest smashes and backfires against fakes.
  - A wide smash (1.5–2.3 m away) is reached only by auto-lunge. The release has to come
    0.15–0.2 s after the smash is hit, which is faster than human reaction, and quality is only
    0.3–0.6.
- **Time to react** (time from one hit to the next): after a drive about 0.51 s on median
  (0.25 s at least), after a push 0.72, a short serve 0.75, a net shot 0.93, a clear 2.2, a smash about 0.33.
- **Readiness and recovery (E1, measured with `src/sim/positioning.audit.test.ts`).** Between AIs,
  6–7% of all contacts are late and 2–3% rushed, and about 1% of shots get downgraded. The price shows up
  where it should: after a lift on a receiver who was in front, 35–48% of contacts are late and 14–19%
  rushed. Medium's overhead share there fell from 52% to 35%; Hard still reaches 86% of them overhead.
  Clears stay calm (0% late, about 1 s of waiting). Level balance over 400 rallies: Medium beats Easy
  311/400 (296 before), Hard beats Easy 364 (368), Hard beats Medium 304 (314).
- **Shared base (E2).** With the base after a net shot at 2.6 m, lifts over a receiver who was in
  front leave Medium 44% overhead (53% of those contacts late) and Hard 69% (was 86%). Level balance
  over 400 rallies: 301 / 366 / 298. With the base at 2.2 m the gap between Hard and Medium shrank to
  275/400, so 2.6 was chosen.
- **AI punishes position (E3).** Per 80 rallies Medium now plays about 130 attacking clears and lifts,
  Hard about 110, and 40–46% of the replies to them are late. Against an attacking lift while standing
  in front, Hard is late on 69% and rushed on 50%. Level balance over 400 rallies: Medium beats Easy
  324, Hard beats Easy 377, Hard beats Medium 327 (301 / 366 / 298 after E2). After the fix that keeps
  punishing to the tactical choice (Easy had punished as often as Hard): 321 / 380 / 324.
- **Net height ladder (E4).** Before E4 a net shot won the rally about as often from 0.4 m as from
  1.4 m. Now (150 rallies, AI vs itself) a net shot from 1.2 m up wins 58–59%, from 0.6–0.9 m 35–44%,
  and Hard kills 30% of those low ones. Level balance over 400 rallies: 330 / 378 / 314.
