# Anatomy and athletic shape

## Measure around the existing rig

`AthletePose.sample()` emits world-space landmarks in metres. Use a neutral pose plus a loaded stance, a side view, and a deep bend to judge proportions. The dimensions below describe the current rig. Projected width and height change with pose and camera.

| Landmark | Existing dimensions | Art application |
| --- | --- | --- |
| Pelvis and shoulder sockets | 0.121 m and 0.205 m half spans | Build volume around the sockets. Keep the rib cage broader than the jersey waist in neutral views and leave room for sleeve overlap. |
| Hip-to-shoulder construction | 0.555 m upright contribution | Define shoulder cap, rib cage, waist, and waistband as successive cross-sections through the posed torso. Keep the chest and pelvis readable through twist. |
| Upper arm and forearm | 0.325 m and 0.348 m | Put muscle mass toward the shoulder and upper forearm. Narrow the wrist while keeping the grip readable. |
| Thigh and shin | 0.47 m and 0.50 m | Give the thigh and calf distinct masses. Put calf fullness below the knee and taper toward the ankle and shoe. |
| Head and neck | `head` point and a neck drawn from the shoulder midpoint | Fit the jaw, nape, and hair around the head anchor. Check that the hair silhouette still reads without the facial pixels. |

- Favor a mobile court athlete. Shape a supported shoulder girdle, a trim torso, substantial upper thighs, and tapered forearms and lower legs. Compare head against torso, hips against shoulders, and shoes against calves in the same pose and camera before adjusting widths.
- Preserve the existing landmarks and segment lengths. For a build variant, vary the visible contours, garment ease, and relative masses within the same silhouette envelope needed for sport readability. Recheck armpit, inner thigh, and racket clearance.
- Keep the shoulder-to-sleeve, shorts-to-thigh, ankle-to-shoe, and jaw-to-neck connections visible through compression and foreshortening. Preserve negative space between the free arm and torso and between the legs where the pose allows it.
- Treat apparent imbalance as a diagnostic. At lunge plant, compare pelvis and knee to the support foot in the side view. Inspect the skeleton overlay to tell whether a heavy outline or shoe placement creates the apparent shift. Keep the shoe heel, toe, and sole aligned with the existing support pose.
