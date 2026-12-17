# Animation, IK, and badminton poses

## Trace the pose

The hierarchy is procedural data in `src/render/athletePose.ts`, with no retained visual bone tree. L/R names refer to the athlete. Racket ownership stays with the right hand for either court side and for both forehand and backhand.

```text
interpolated player base
└─ pelvis midpoint → hipL / hipR → kneeL / kneeR → footL / footR
   └─ torso lean and chest yaw → shoulder midpoint → head and gaze
      ├─ shL → elbowL → handL (balance, guidance, or serve)
      └─ shR → elbowR → handR → racketHead
```

This is a landmark dependency map. Foot targets persist in court coordinates during stance. Visual neck, clothes, and joints are drawn around the emitted points. The overlay's `BONES` list in `src/characterLab/preview.ts` traces these points for diagnosis.

- `sample()` blends speed and step phase, brake, receiving stance, pivot and lunge, split and jump, landing, and reaction. Separate pelvis and chest yaw carry the turn. The rig lowers pelvis height for reachable supports and limits its rise. Planted feet retain their position and heading until lift or transfer. Inspect those behaviors before changing a shoe or waist contour.
- `joint()` places two-segment elbows and knees using the root-to-target vector, the segment lengths, and the pole projected perpendicular to that vector. It clamps the distance along the axis and has a fallback for a nearly parallel pole. Knees use toe direction. Elbows use separate action-dependent poles. `poseArm()` reconstructs the arms from bounded segment turns and lengths; reach and impact have their own corrections.
- `anticipate()` chooses the likely stroke from swing state and setup. Contact uses the confirmed shot. `FINISH` sets shot-dependent coil, follow-through length in time, hand, and shaft offsets. Keep the visual trajectory readable from preparation through contact, follow-through, and recovery. The pose puts `racketHead` on `hit.point` on hit age zero. `PlayerView` starts the visual hit on the first rendered contact frame and uses `contactFramePosition()` for the displayed shuttle catch-up. Do not move the grip, shaft endpoint, or strings center away from that contract when repainting.
- The solver has history for steps, aim, racket, and smoothing. Match pause behavior and use the Lab's precomputed clip for isolated or out-of-order frames. Diagnose a pose by toggling bones and joints before adjusting contour. Keep solver rates, phase timing, feet, and physics intact during art work.

## Review each action in its strongest view

| Action | What to see |
| --- | --- |
| Ready and split step | Flexed knees and hips, racket available in front or up, with an active stance that looks ready to push in either direction. A split-step landing should read as loading into the floor. |
| Run, chassé, and braking | Distinguishable support and swing legs, stable planted sole, and coherent pelvis travel. Check that a chassé keeps the legs from appearing crossed and that the upper body reads as a counterbalance. |
| Lunge and recovery | The lead heel reaches before loading, then the knee and toes track together. Keep the trailing toes, racket arm, and free-arm counterbalance readable. Inspect plant and push-off in a side view. |
| Overhead clear and smash | Side-on loading, pelvis and chest turning into an elbow-led action, high contact, then a recognizable finish. For jump or scissors, inspect the difference between flight, landing and recovery in gameplay. |
| Backhand | Keep the load across the body and the elbow-led delivery visible. Distinguish rear-court backhand from round-the-head forehand in gameplay. Check the right grip through chest crossings from both side views. |
| Short serve and compact net actions | Make the free hand near the shuttle and the racket hand clearly separate during setup. Read the compact preparation and recovery in small silhouettes. Check lift, block, and net shots outside the fixed Lab clips as needed. |

Use `docs/athlete-model.md` for the detailed sample sequence and Shot Lab controls. When a drawing hides a valid pose, restore the readable contour, joint overlap, or depth relationship at the painter. If a repeatable fault is present in the overlay, capture the failing frame and solver symptom as a separate finding.
