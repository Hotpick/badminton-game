# Character Renderer V2 (experimental)

Status: **prototype for visual review.** It renders one blue male athlete correctly in the `ready` stance.
It consumes the unchanged `Pose` from `AthletePose.sample()`, so every Character Lab clip plays through it.
Only `ready` has been tuned and reviewed.

**Gameplay toggle:** Settings → «Рендер гравців: класичний / V2 (експеримент)», stored in
`Settings.renderer` (default classic). `PlayerView` reads `athleteRendering.renderer` every frame, so the
switch applies live. In V2 mode `AthleteSpriteV2` renders each athlete's screen box at the canvas's device
resolution through one shared WebGL2 context and shows it as a nearest-filtered Pixi sprite. The perspective
court camera is approximated per athlete by its local Jacobian at the pelvis (an affine camera). Without
WebGL2 it falls back to the classic painter.

- Renderer: `src/render/v2/` (`rigV2.ts` → `shadersV2.ts` → `characterRendererV2.ts`).
- Comparison: Character Lab → **Renderer: compare** (`src/characterLab/compare/`).
- Frozen baseline: `src/characterLab/compare/originalPainter.ts` is `paintAthlete` from `7ce32a7`, the
  last version before the art improvement phases. Only the comparison uses it.
- Sheets: `node scripts/capture-renderer-compare.mjs [out-dir] [views] [frame]` writes Original | Current |
  V2 | Target PNGs for three pixel densities. It also prints the V2 frame time.

## 1. Audit: why incremental work on the current painter plateaued

| Area | Current implementation | Limitation |
|---|---|---|
| Internal resolution | Game canvas: 400×240 logical px, `resolution: 2`, nearest-neighbour upscale (`main.ts`). | The near athlete (P1) is about **43 logical / 86 device px** tall at ≈24.5 px/m. The far athlete (P2) is about **30 / 60 px**. The target art shows its blue athlete at ≈264 px. That is **about 3× the linear pixel budget (≈9× area)**. No painter can draw calf heads, knuckles, or layered hair locks in 86 px. Section 3 shows this directly: the *target itself*, reduced to game density, loses most of its detail. |
| Pixelation and downsampling | No downsampling stage. Polygons rasterize directly at device resolution with `antialias: false`. Every vertex snaps to the half-logical-pixel grid (`snap`). | The result is aliased vector art. It does not get a controlled pixel-art reduction. Sub-pixel parts (fingers, laces, trims) appear and disappear from frame to frame. Snapping moves shapes independently, so seams open and close. The outline width is a fixed `u` multiple, not a deliberate 1-px pixel-art line. |
| Geometry complexity | Each part is a 4–12-vertex 2D polygon (`limb`, `tube`, `polygon`). Limbs have 5 width samples along 2 straight segments (`paintAthlete.ts:101`). | Organic contours are impossible. A calf bulge must lie on one *side* of the limb, and a 2D tube has no side that stays fixed under rotation. Every new detail is another hand-placed polygon that has to stay correct in every view. That is why the art phases converged on the same look. |
| Skeletal deformation | None. Each segment is rebuilt from projected joints every frame. Bends use a 4-point arc and a "folded" special case (`limb`). | A joint cannot blend volumes (knee, elbow, shoulder–deltoid, crotch). Sleeves, shorts, and socks are separate overlays and cannot wrap the limb. |
| Perspective projection | Joints are projected. Widths are screen-space constants (`u = max(0.65, ppm/26)`) that ignore view direction. | Cross-sections do not foreshorten. The torso is a 2D section built transverse to the projected spine. Back, front, and profile need heuristics (`back`, `profile`, `surfaceShift`). The Character Lab orbit projection is also not rigid. Its screen tilt (`+rotY·0.26`) looks from slightly *below*, while its depth (`−z·0.26`) assumes a view from *above*. The comparison mode uses a rigid camera at the court camera's elevation instead. |
| Depth sorting | A painter's algorithm per part with heuristic keys: legs by a foot/knee/hip blend, arms by `armLayer`, racket by the grip/rim mean, and a head-crossing test (`paintAthlete.ts:662`). | Interpenetration cannot be resolved per pixel. A wrist across the chest, a racket through the head, or crossed legs need more special cases. The diagonal sheet shows the original painter drawing the racket over the face. |
| Lighting and shading | One screen-space light vector (`projectArenaLight`). Shading consists of offset "light patch" polygons and 3 tones per material (`buildRamp`). | Without surface normals, a patch cannot follow form. Light patches are hand-placed shapes, so they slide when the limb rotates. The painter cannot produce cast or contact shadows, such as the head on the shoulders or the arm on the torso. |
| Mesh rendering | Pixi `Graphics` only, re-tessellated every frame. No `Mesh`, shaders, textures, or filters. | Every visual feature costs CPU tessellation and draw commands. Normals, depth, and texture coordinates are not available. |

**Conclusion.** The ceiling is architectural: per-part 2D polygons, screen-space widths, and a heuristic depth
order. A higher pixel budget alone would only enlarge those polygons. A larger visual jump needs volumetric
geometry with real normals and per-pixel depth, and more pixels per athlete.

## 2. What V2 does

```
Pose (unchanged) ──► rigV2.ts: orthonormal frames (pelvis, waist, chest, head, feet, hands, racket),
                     ankle/wrist landmarks, anterior/lateral muscle directions
                ──► Pass 1 (WebGL2 fragment shader): ray-march an implicit body
                     · ~60 profiled volumes: ellipsoids, variable-radius limbs with Gaussian muscle bellies,
                       round cones (quadriceps, two calf heads, vastus medialis), round boxes (fists, soles)
                     · smooth-minimum joins = weighted blending at knee, elbow, shoulder, crotch, neck
                     · garments are offset shells (sleeves, shorts, socks) with hem planes
                     · surface decoration in part space: raglan piping, collar, side panels, back number,
                       shorts stripes, sock bands, shoe accents and laces
                     · lighting from real normals: world key + camera fill, hard cast shadows,
                       ambient occlusion, rim band, concave-crease accent lines → 4 cel bands per material
                     · writes colour + G-buffer (depth, body part, material)
                ──► Pass 2: ink from the G-buffer
                     · outer silhouette 1–4 px (≈1.6 cm, scales with density)
                     · occlusion contours on the far side of depth steps (across parts > 3.5 cm,
                       within a part > 10 cm, which covers folds)
                     · contact shade where skin meets a garment hem
```

- It runs in its own WebGL2 context into an offscreen canvas at any pixel density. The Lab draws that canvas
  into a 2D canvas. A gameplay path would upload it as a Pixi texture.
- Palette ramps are derived from the existing `CharacterAppearance` (`buildRampV2`). Customization data
  carries over.
- Pixel art comes from point sampling at the target density, with pixel-exact ink lines, instead of from
  snapping polygon vertices.

## 3. Comparison mode

Character Lab → *Renderer: compare*. It opens on `ready`, frame 60, the back view, and the blue appearance.
All three renderers get the same pose, the same rigid orthographic camera (orbit = the View setting, elevation =
the court camera's angle to the player, ≈38.6° at the base), and the same floor shadow. The target crop is
scaled so its head-to-floor height equals the pose's, with head above head. Its pose and camera are fixed by
the image.

*Pixel density* rasterizes **every column, including the target**, into a bitmap of that density and
enlarges it with nearest-neighbour scaling:

| Density | px/m | Meaning |
|---|---|---|
| game | 52 | the near player's real budget in a match (canvas resolution 2) |
| 2x game | 104 | the budget the target art implies (≈3× the current linear budget needs ~150 px/m) |
| lab 4x | 208 | inspection, same as Lab 4× zoom |

## 4. Trade-offs

| | Current 2D painter | V2 implicit surfaces |
|---|---|---|
| Visual ceiling | Reached. More polygons give diminishing returns. | Organic silhouettes, real form shading, and cast shadows. Detail scales with density. |
| View robustness | Heuristics per view. Known depth-crossing failures. | Exact per-pixel occlusion in any view, with no special cases. |
| Cost (Apple GPU, medians incl. GPU sync) | CPU tessellation, ≈0.1–0.3 ms/athlete | **≈2.8 ms** at 88×122 px, **3.8 ms** at 177×244, **6.9 ms** at 354×489 (each includes ≈2 ms `readPixels` sync, so real frame cost is lower). Two athletes at 2× density fit a 60 Hz budget only with headroom work. |
| Scaling | Cost ∝ number of shapes | Cost ∝ pixels × volumes evaluated. Group bounding already skips far groups. Still to do: per-tile culling, lower step counts, rendering only the athlete's screen box. |
| Authoring | Per-view hand placement of patches | Volumes are authored once in 3D. Tuning is numeric, with no visual editor. Hair and cloth folds are still procedural approximations. |
| Platform | Any Pixi backend | Needs WebGL2 (one extra context). A WebGPU or Pixi-native port would need the shader re-hosted (`Filter`/`Mesh` with `GlProgram`). |
| Pixel stability | Vertex snapping, so shapes jitter independently | Point sampling of a smooth surface. Edges can still crawl by 1 px during motion. A temporal check under animation is still needed. |

### Alternatives considered

- **Skinned triangle mesh** (lofted rings with linear-blend weights, inverted-hull outline). This is the standard
  production path and cheaper per pixel than ray marching. It needs a mesh generator and weight authoring,
  and joint blends need corrective shapes. It would take longer to reach the same visual quality. V2's volume
  definitions could later be polygonized into such a mesh.
- **Textured meshes / sprite atlases.** These would only make sense for the number and fabric patterns. V2
  draws those procedurally in part space, so textures were not needed.
- **Supersample + downsample.** It gives smoother art but blurrier pixels. The `game` column of the target
  shows what box-filtered downsampling does. V2 keeps crisp, single-sample pixels and draws its own lines.

## 5. Known gaps (deliberately out of scope)

- Only `ready` is tuned. Lunges, jumps, and swings run but are unreviewed. Deep folds may need extra volumes.
- The face is minimal (eyes, brows, mouth decals) and only visible in front views.
- The floor shadow still comes from the shared 2D `paintAthleteShadow`.
- P2 and the other presets render, but only blue was tuned. Hair style variants are ignored.
- In gameplay the sprite is minified with nearest filtering when `CameraRig` zooms out. Classic `Graphics` re-rasterize instead.
- The light is world-fixed from the camera end of the hall (−0.75, 0.45, 0.8). The 2D painter's key leans
  toward the net. Unifying hall lighting is a gameplay decision.
