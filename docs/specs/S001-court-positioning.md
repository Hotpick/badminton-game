# S001 — Court positioning

Status: approved · Touches: src/sim/player.ts, src/sim/shots.ts, src/sim/world.ts, src/ai/aiPlayer.ts, src/render/playerView.ts · Depends on: S003, S004, S007

How position, timing and court zones are meant to matter, the numbers we start from, and the staged
plan to get there. `DESIGN.md` holds the overall intent and `mechanics.md` the current behaviour;
this file is the working spec for the **positional layer** and the **zone mini-games** built on it.
When a stage lands, move its numbers into `mechanics.md` and mark it done in §6.
Process and template: `docs/specs/README.md`. Invariants: §8. History: §9.

Coordinates as everywhere in the sim: `y` along the court, 0 is the net, `+y` is P1's half.
Distances from the net are `|y|`.

---

## 1. The problem (measured 2026-12-17)

Movement barely affects the outcome. A player standing at the net who gets lifted or cleared over
still reaches the rear court in time, stands under the shuttle and hits overhead at near-full
quality. Only flat high shots (attacking clear and attacking lift) punish a player who is out of
position, and a human cannot play an attacking lift from the net: in the front zone, Flat from below
is always a push.

Root causes:
1. **No price for arriving late.** Contact quality reads only where the body is at contact
   (`positionError`), not how long it has been there. A player who arrives 0.05 s before contact
   can smash as well as one who waited a second.
2. **The human has no fast lift from the net** (see above).
3. **The AI does not exploit position.** Against an opponent at the net it prefers the high clear.
4. **Returning to base earns nothing.** The `autoReturn` assist goes to a fixed centre (3.6 m from the
   net) and nothing rewards being there.

## 2. Baseline numbers

Reproduce with the audit (it prints, never asserts, and is skipped in `npm test`):

```bash
POSITIONING_AUDIT=1 npx vitest run src/sim/positioning.audit.test.ts --silent=false
```

**Rear-court reach.** P1 reacts after 0.2 s and runs to the rear corner (2.2, 6.2). The table gives
the window in which the shuttle is reachable overhead (≥ 2.0 m above the feet):

| Opponent's shot | Flight | From the net (y = 1.0) | From the base (y = 3.6) |
|---|---|---|---|
| Lift from the net, apex 6.0 | 2.18 s | 1.77–1.85 s | 1.73–1.85 s |
| Clear from the rear, apex 7.8 | 2.39 s | 1.97–2.07 s | 1.97–2.07 s |
| Attacking lift, apex 3.7 | 1.78 s | **misses** | 1.28–1.42 s |
| Attacking clear from mid, apex 4.5 | 1.68 s | **misses** | 1.20–1.32 s |

Lowering the backwards speed from 3.6 to 2.9 m/s barely changed the AI rallies: the waiting time
stayed about the same, and only position error rose. Slower legs are not the lever.

**AI vs AI rallies** (80 rallies per pairing, working tree of 2026-12-17). *wait* is the median time
the hitter had already been standing within 0.4 m of the contact spot:

| Incoming shot | Pairing | wait | Overhead contacts | Quality |
|---|---|---|---|---|
| All contacts | Medium | 0.49 s | 26% | 0.75 |
| All contacts | Hard | 0.28 s | 26% | 0.77 |
| Clear | Medium / Hard | 0.92 / 1.03 s | 76 / 90% | 0.88 / 0.96 |
| Lift, receiver was in front (< 2.3 m) | Medium / Hard | 0.56 / 0.56 s | 55 / 81% | 0.73 / 0.86 |
| Net shot | Medium / Hard | 0.10 / 0.09 s | 0% | 0.61 / 0.64 (98% lunges) |

So the rear court is where time is wasted, and the net is where it is already tight.

## 3. Agreed design

Agreed with the user on 2026-12-17. The numbers are starting values, to be tuned against the metrics in §5.

### 3.1 Principles
- **Positional layer first, zone mini-games second.** Without a price for position, a zone
  mini-game has no stakes.
- **Lateness is a gradient, not a miss.** Being late takes away options and initiative, not the point.
  A miss stays reserved for a shuttle that is truly out of reach.
- **Movement stays light.** Difficulty comes from decisions (where to stand, when to go), not from
  sluggish controls.
- **Same rules for human and AI.**

### 3.2 Readiness (stage E1)
- `readiness` goes from 0 to 1 over **0.25 s**, counted from the moment the player's speed falls
  below **1 m/s**. A lunge counts as fully ready from its start: it is correct net technique and has
  its own costs (balance, recovery). *(Implemented from the lunge start rather than the foot plant,
  so a late auto-lunge is not double-punished.)*
- Inside the contact window (after the release) the speed threshold is 1.5 m/s: the stick aims and
  moves the body at once, and aiming must not cost readiness. While charging it stays 1 m/s.
- Overhead strokes:

  | Readiness | Effect |
  |---|---|
  | ≥ 0.8 | everything available, jump smash included |
  | 0.4–0.8 | Power gives a half smash at most; quality −15% |
  | < 0.4 | Power becomes a flat clear; clears come out shorter and lower; quality −30% |

- Side and under strokes lose quality only (−15% / −30%), and no shot is substituted. *(Assumption,
  not yet confirmed.)*
- Feedback: the shot pop-up shows the downgrade, e.g. "Smash → Half smash · late". A stretched
  pose can come later.

### 3.3 Recovery after your own shot (stage E1)
Reduced acceleration after contact:

| Shot | Recovery |
|---|---|
| Overhead with a landing | ~0.25 s |
| Jump smash | ~0.4 s |
| Side or under, no lunge | ~0.1 s |
| Lunge | 0.4 s, as now |

This makes a jump smash a commitment and a high clear a way to buy time.

### 3.4 Dynamic base (stage E2)
- The base depends on your own last shot, as coaches teach. It is one shared value
  (`PlayerState.base`, set by `World` through `baseAfter` / `BASE_DEPTH` in `shots.ts`), used by
  auto-return, the AI and the marker:

  | Your last shot | Base (from the net) |
  |---|---|
  | Clear, lift, high or flick serve | 3.8 m |
  | Drive, push, drive serve | 3.3 m |
  | Smash, net kill | 3.0 m |
  | Drop, net shot, block, short serve | **2.6 m** (agreed ~2.2; see below) |

  It also shifts sideways by 0.25 × the landing x, at most 0.6 m. At the start of a rally the base
  is the centre, 3.6 m.
- *Why 2.6 and not 2.2:* at 2.2 every lift over the player decided the rally and the AI levels
  merged (Hard beat Medium 275/400 instead of 304). Over 400 rallies per pairing:

  | Short / deep base | Medium–Easy | Hard–Easy | Hard–Medium |
  |---|---|---|---|
  | 2.2 / 3.8 | 293 | 361 | 275 |
  | 2.2 / 3.5 | 289 | 362 | 285 |
  | **2.6 / 3.8** | **301** | **366** | **298** |
  | 2.9 / 3.8 | 310 | 355 | 288 |
  | 2.9 / 3.5 (old AI base) | 312 | 356 | 298 |
- A faint **base marker** on the court. `autoReturn` steers to this base, not to the fixed centre.
- **No explicit bonus.** The reward is that readiness comes easily from the base. On touch devices
  `autoReturn` is on by default; on desktop it stays off.

### 3.5 Shots and AI (stage E3)
- **Attacking lift from the net.** In the front zone, Flat with contact below **~1.2 m** (about 0.3 m
  under the tape) gives an attacking lift (apex 3.7). Between 1.2 m and the tape it stays a push.
  The lift gets extra scatter when readiness is low. Its natural risk is interception by an opponent
  who is centred.
  *(Implemented: the scatter grows with the readiness tier, late or rushed; a ready lift has none extra.)*
- **The AI punishes position.** It plays the attacking clear or lift when the opponent is well in
  front of their base: rarely on Easy, often on Medium. Hard also plays **against the run**, to the
  corner opposite the opponent's movement.
  *(Implemented as follows. "Out of position" (`outOfPosition`) is judged from where the opponent will
  be a moment later, not where they stand. It is 0 on or behind their base and 1 at the net. An
  opponent already running back counts as less out of position. It adds a deep Flat option on top
  of the usual choice; it never removes one. The AI decides about 0.65 s before contact
  (`CHOOSE_LEAD`). Otherwise the opponent always looked out of position, since they had just played.
  The option is never added above the net in the front zone, where a kill is right, nor from push
  height at the net, where Flat would only be a push. Only Hard plays against the run.)*
- **AI return discipline by level.** Easy returns late and imprecisely; Hard always returns.
  This gives a human a visible lesson: pull Easy to the net, then go deep.
  *(Implemented: after its own shot the AI waits `returnDelay` and aims at its base with an error
  `returnError`; both shrink from Easy to zero on Hard. A smash tell from the opponent cuts the wait.)*

### 3.6 Zone roles

| Zone (from the net) | Core decision now | Planned |
|---|---|---|
| Front, < 2.3 m (`zoneOf`) | auto-lunge; the button picks the shot | E4: a height ladder by contact height relative to the tape. Above the tape: kill or brush. Just below: net shot. Well below: lift only. Take it early and high. Research in `.claude/skills/sports-biomechanics/references/front-court.md` |
| Mid, 2.3–4.6 m | drive, push, smash defence (pressure model) | Not planned yet, after E4 |
| Rear, > 4.6 m | overhead choice | E1: readiness decides which overhead shots are on |

## 4. Interactions to watch
- Readiness and auto-lunge: a lunge must not count as "late", or net play breaks.
- Readiness and timing assist: the assist fixes the release time, not the footwork. Readiness still applies.
- Recovery after a shot and the base marker: together they create the "I played at the net, now I am
  stuck there" moment. Tune them together.
- The gap between AI levels (`mechanics.md` §11) must survive each stage. Re-measure it.

## 5. Metrics and targets
Measure after **every** stage with the audit (§2), plus the level matchups from `mechanics.md` §11.

| Metric | Now | Target |
|---|---|---|
| Overhead contacts after a lift on a receiver who was in front | 55–81% | ≤ 50% |
| Median wait under a high clear | ~1.0 s | **~1 s, keep it** (decided after E3): the high clear is the shot that buys time; attacking clears and lifts are what make players late |
| Winners by zone (from where, to where) | not measured | each zone produces winners |
| Gap between AI levels | Medium beats Easy 98/120 | keep the order and a clear gap |

The final judge is the user's own match against Medium.

## 6. Stages

```mermaid
graph LR
  E1["E1: readiness + recovery + 'late' tag"] --> E2["E2: dynamic base + marker + autoReturn"]
  E2 --> E3["E3: attacking lift + AI punishes position + AI discipline"]
  E3 --> E4["E4: net height ladder"]
```

Each stage ends with metrics, a demo, a commit of only its own files, and a question before the next.

| Stage | Status |
|---|---|
| E1 | done 2026-12-17 (`readiness`, `startShotRecovery`, `READINESS`, `shotCaption`/`lateTag`) |
| E2 | done 2026-12-17 (`PlayerState.base`, `baseAfter`, `BASE_DEPTH`, `PlayerView.showBase`) |
| E3 | done 2026-12-17 (`ATTACK_LIFT`, `outOfPosition`, `CHOOSE_LEAD`, AI `punish` / `wrongFoot` / `returnDelay` / `returnError`) |
| E4 | planned |
| Mid-court mini-game | not planned |

### E1 results (2026-12-17)

| Metric | Before | After E1 |
|---|---|---|
| Overhead after a lift on a receiver in front, Medium / Hard | 52% / 85% | **35%** / 86% |
| Late / rushed contacts there, Medium / Hard | — | 48 / 19%, 35 / 14% |
| Late contacts overall | — | 6–7% (rushed 2–3%) |
| Wait under a clear | 0.92–1.03 s | unchanged |
| Medium–Easy / Hard–Easy / Hard–Medium (400 rallies) | 296 / 368 / 314 | 311 / 364 / 304 |

E1 adds the price of being late; it does not make anyone late. Hard still gets back in time, and
clears still leave a second to spare. Making players late is the job of E2 (base) and E3 (AI that
plays attacking clears and lifts against a player who is out of position).

### E2 results (2026-12-17)

| Metric | After E1 | After E2 |
|---|---|---|
| Overhead after a lift on a receiver in front, Medium / Hard | 35% / 86% | 44% / **69%** |
| Late contacts there, Medium / Hard | 48% / 36% | 53% / 50% |
| Rushed contacts there, Medium / Hard | 19% / 14% | 35% / 19% |
| How often that situation happens (contacts per 80 rallies), Medium / Hard | 31 / 36 | 43 / 16 |
| Wait under a clear | 0.93–1.03 s | 1.00–1.12 s |
| Medium–Easy / Hard–Easy / Hard–Medium (400 rallies) | 311 / 364 / 304 | 301 / 366 / 298 |

Hard is now caught out too: half of those contacts are late. For Medium the situation comes up more
often (43 contacts instead of 31) and a third of them are rushed, although its overhead share there
rose from 35% to 44%. Clears still leave a second to spare, because the AI does not yet send
attacking clears at a player who is out of position (E3).

### E3 results (2026-12-17)

What was built:
- Flat in the front zone below 1.2 m gives an attacking lift. Its scatter grows by 0.3 m when late
  and by 0.6 m when rushed (`ATTACK_LIFT`).
- The AI now picks its shot about 0.65 s before contact (`CHOOSE_LEAD`), not right after the
  opponent's hit. Before, the opponent always looked out of position, because they had only just played.
- `outOfPosition` compares the opponent's position 0.5 s ahead with their base. It adds a deep Flat
  option weighted `1.2·punish·out`.
- Hard plays against the run in 60% of the cases where the opponent runs sideways faster than 1 m/s.
- Return discipline: Easy waits 0.35 s after its own shot and aims at a base about 0.5 m off;
  Medium waits 0.1 s and aims about 0.2 m off; Hard returns at once and exactly.

| Metric | After E2 | After E3 |
|---|---|---|
| Attacking clears + lifts per 80 rallies, Medium / Hard | rare (< 15 each) | 132 / 109 |
| Late replies to them, Medium / Hard | — | 40–43% / 19–46% |
| Hard vs an attacking lift while standing in front: late / rushed / overhead | — | 69% / 50% / 50% |
| Wait under a high clear | 1.00–1.12 s | 1.01–1.12 s (the high clear is still the "buy time" shot) |
| Medium–Easy / Hard–Easy / Hard–Medium (400 rallies) | 301 / 366 / 298 | **324 / 377 / 327** |

The levels now differ more than before the whole plan (296 / 368 / 314). The high clear still leaves
a second, which is right: it is the shot that buys time. Position is now punished by the flat
shots, and these are what the human can now use too.

## 7. Code map

| Piece | Where |
|---|---|
| Movement, recovery modes, reach, readiness | `src/sim/player.ts` (`PLAYER`, `READY`, `SHOT_RECOVERY`, `readiness`, `startShotRecovery`, `stepPlayer`, `inReach`) |
| Contact quality, zones, shot choice | `src/sim/shots.ts` (`positionError`, `contactQuality`, `READINESS`, `readinessTier`, `zoneOf`, `resolveShot`, `shotCaption`, `lateTag`) |
| Contact, auto-lunge, ideal timing | `src/sim/world.ts` (`tryContact`, `autoLunge`, `idealSwingTime`) |
| Base | `src/sim/shots.ts` (`BASE_DEPTH`, `BASE_SHIFT`, `baseAfter`), `PlayerState.base`, set in `World.tryContact` and reset in `giveServe` |
| Base marker | `src/render/playerView.ts` (`showBase`), enabled in `match.ts` and `hitDrill.ts` |
| AI shot weights, reaction, punishing position | `src/ai/aiPlayer.ts` (`chooseShot`, `outOfPosition`, `CHOOSE_LEAD`, `AI_LEVELS`; its `base` reads `PlayerState.base` plus `returnError`) |
| Attacking lift from the net | `src/sim/shots.ts` (`ATTACK_LIFT`, `resolveShot`, `planShot`) |
| Audit | `src/sim/positioning.audit.test.ts` |

## 8. Invariants

What this spec guarantees. Do not break or change these without the user's OK; a change goes into §9.
Each one has a test whose name carries its id, unless marked `(manual)`.

- **S001-I1** Readiness builds from 0 to 1 while the player stands (speed under the threshold) and
  drops to 0 while running.
- **S001-I2** A lunge counts as fully ready from its start: net play is never "late" because of a lunge.
- **S001-I3** An overhead Power stroke is downgraded by readiness: full readiness gives the smash
  (or jump smash), a late player gets a half smash at most, a rushed one only an attacking clear.
- **S001-I4** Readiness never changes the shot in the front zone or for non-Power families; there it
  costs quality only.
- **S001-I5** Recovery after your own shot slows the first step: overhead costs more than side or
  under, a jump smash costs the most.
- **S001-I6** A lunge keeps its own recovery; shot recovery does not stack on top of it.
- **S001-I7** The base follows your own last shot: deep after a clear, forward after a net shot,
  in between after a smash, mirrored for the other side, shifted sideways within a limit.
- **S001-I8** There is one base (`PlayerState.base`): `World` sets it on contact, and auto-return
  steers to it, not to the fixed centre.
- **S001-I9** (manual) The order of AI levels survives every stage: Hard beats Medium beats Easy
  with a clear gap (`mechanics.md` §11, re-measured with the audit).
- **S001-I10** (manual) The same rules apply to the human and the AI.
- **S001-I11** Flat in the front zone with contact below `ATTACK_LIFT.belowZ` is an attacking lift; from
  tape height it stays a push. Readiness changes only its scatter, never the shot.
- **S001-I12** The AI judges position from where the opponent will be: 0 on or behind their base, 1 at
  the net, and an opponent already running back counts as less out of position.
- **S001-I13** Stronger AI levels punish position more and return to their base more strictly
  (`punish` grows, `returnDelay` and `returnError` shrink from Easy to Hard), and an opponent out of
  position changes the shot of a weaker level less.
- **S001-I14** An opponent out of position draws deep Flat shots from the AI, but the punishment
  never replaces a kill above the net in the front zone, nor a push from push height at the net.
- **S001-I15** Only Hard plays against the run.

## 9. Changelog

- 2026-12-17 — Design agreed with the user (§3).
- 2026-12-17 — E1 done: readiness, recovery after your own shot, "late" caption.
- 2026-12-17 — E2 done: shared dynamic base, marker, auto-return to the base.
- 2026-12-17 — Moved from `docs/court-positioning.md` into the spec registry as S001; invariants
  I1–I10 written for E1–E2. E3 invariants are added when E3 lands.
- 2026-12-17 — E3 done: attacking lift from the net, the AI chooses its shot ~0.65 s before contact,
  punishes an opponent out of position, Hard plays against the run, return discipline by level.
  Invariants I11–I13 added.
- 2026-12-17 — §3.5 now records how E3 was built (`outOfPosition`, `CHOOSE_LEAD`, no punishing
  above the net or from push height, return discipline). Invariants I14–I15 added.
- 2026-12-17 — User's decision: the wait under a high clear stays about 1 s (§5 target was 0.3–0.5 s).
  The high clear buys time; lateness comes from attacking clears and lifts (E3).
- 2026-12-17 — Fix: punishing position is added only in the AI's tactical choice. In the random choice
  every option weighs the same, so Easy punished as often as Hard (+23% Flat at the net with the
  opponent 0.6 m in front of the base). I13 now also has a behaviour test. Balance 321 / 380 / 324.
