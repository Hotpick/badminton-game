# Spec registry

Read this before changing gameplay in `src/sim` or `src/ai`. Process: `README.md`.
Statuses: `planned`, `approved`, `done`, `superseded by Sxxx`, `dropped`.

| Id | Mechanic | Status | Touches | Spec |
|---|---|---|---|---|
| S001 | Court positioning: readiness, recovery, dynamic base, zone roles (E1–E4) | approved | src/sim/player.ts, src/sim/shots.ts, src/sim/world.ts, src/ai/aiPlayer.ts, src/render/playerView.ts | [S001-court-positioning.md](S001-court-positioning.md) |
| S002 | Shuttle physics and court | done | src/sim/shuttle.ts, src/sim/trajectory.ts, src/sim/constants.ts | legacy: `DESIGN.md` §Реалізм, `mechanics.md` §2 |
| S003 | Movement and footwork: speeds, lunge, split step, reach | done | src/sim/player.ts | legacy: `DESIGN.md` §Футворк, `mechanics.md` §4 |
| S004 | Swing, timing, contact quality, shot choice | done | src/sim/swing.ts, src/sim/shots.ts, src/sim/shotPresets.ts, src/sim/world.ts | legacy: `DESIGN.md` §Удари, `mechanics.md` §5–7 |
| S005 | Rules, serve, scoring, match | done | src/sim/rules.ts, src/modes/match.ts | legacy: `DESIGN.md` §Матч, `mechanics.md` §8 |
| S006 | Two human players | done | src/modes, src/input | legacy: `DESIGN.md` §Гра вдвох |
| S007 | AI: reaction, movement, shot weights, levels | done | src/ai/aiPlayer.ts | legacy: `DESIGN.md` §AI, `mechanics.md` §9, §11 |
