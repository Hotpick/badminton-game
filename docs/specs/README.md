# Gameplay specs

A small spec-driven process for gameplay mechanics, so that work already done or planned is visible
and one feature does not silently break another.

**Scope:** any change of gameplay behaviour in `src/sim` and `src/ai` (movement, shots, contact,
rules, AI). Not covered: rendering and the athlete model (`docs/athlete-model.md` has its own rule),
UI, menus, assets, and refactors that keep behaviour.

## Files
- `INDEX.md` — the registry: one row per mechanic with id, status, the code it touches and a link.
  Read it first.
- `Sxxx-name.md` — one spec per mechanic. Older mechanics (stages 1–6) have only an INDEX row that
  links into `DESIGN.md` / `mechanics.md`; their spec file is written the first time someone changes
  that area.
- `docs/mechanics.md` stays the only place for numbers (speeds, timings, weights). Specs state the
  intent and the invariants and point there for numbers. `docs/DESIGN.md` stays the overall vision.

## Statuses

```mermaid
stateDiagram-v2
  [*] --> planned
  planned --> approved: user's OK in chat
  planned --> dropped
  approved --> done
  approved --> dropped
  done --> superseded: a newer spec replaces it
```

`superseded` is written as `superseded by Sxxx`. A spec with stages stays `approved` until its last
planned stage is done.

## Workflow for an agent

```mermaid
flowchart TD
  T[Task in src/sim or src/ai] --> I[Read INDEX.md]
  I --> M{Does a row's Touches overlap the files?}
  M -->|no, new mechanic| P[Write spec: planned → ask the user → approved]
  M -->|no, small fix or refactor| G0[Do it]
  M -->|yes| R[Read that spec's Invariants and Stages]
  R --> X{Breaks an invariant or contradicts<br/>a planned/approved spec?}
  X -->|no| G[Do it + a Changelog line]
  X -->|yes| Q[Stop and ask the user]
  P --> C[Code + tests named with invariant ids]
  C --> D[Status, Changelog, commit 'Sxxx/Ey: …']
  G --> D
```

Rules:
1. **Never change or delete an invariant on your own.** Only with the user's OK, and the change gets
   a Changelog line.
2. A new mechanic starts as `planned`. Code starts only after the user's OK (`approved`).
3. A bug fix or tweak in an area with a spec: no new spec, one Changelog line.
4. A legacy row (no spec file) whose area you change in behaviour: write its spec file first, with
   the invariants the current tests already guarantee.
5. Commit messages start with the spec id: `S001/E3: attacking lift`.

## Invariants and tests
Invariants are numbered `Sxxx-In`. Each one has a test that carries the id in its name or its
`describe`, e.g. `it('S001-I2: a lunge counts as ready', …)`, so `grep S001-I2` finds it.
An invariant checked only by eye or by an audit is marked `(manual)`.

`src/sim/specs.test.ts` (part of `npm test`) fails when:
- a spec file is not in `INDEX.md`, or an INDEX row links to a missing file;
- a status is not one of the allowed ones;
- an invariant without `(manual)` has no test with its id;
- a test names an invariant id that no spec defines.

## Template

```markdown
# Sxxx — Name

Status: planned · Touches: src/sim/x.ts, src/ai/y.ts · Depends on: Sxxx

## Problem
2–5 lines: what is wrong or missing.

## Design
The behaviour in words. Numbers live in `docs/mechanics.md`.

## Invariants
- **Sxxx-I1** A checkable statement about behaviour.
- **Sxxx-I2** (manual) One checked by eye or by an audit.

## Stages
Optional, for larger work (E1, E2, …), each with its status.

## Changelog
- YYYY-MM-DD — what changed and why.
```
