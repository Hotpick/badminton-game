# Art direction and appearance

## Reference read

- The current screenshot is at repository path `references/current-character.webp.webp`. The blue back and red front are immediately distinguishable. The blue jersey number, white shoes, dark ink, and pale racket rim read well against the green. The visible athletes have thin or angular limb masses and uniform dark edges. Sleeve, wrist, and shoe pieces can read as separate blocks, with compact tonal patches across the torso and hair.
- The target image at `references/target-character.png` suggests stronger shoulder and thigh masses, a clearer calf taper, more grounded court shoes, layered hair, and defined light and dark planes on the jerseys. In the blue rear view, the trim and number sit on a broader shoulder-to-waist form. In the red front view, the lowered body and separated legs read clearly as a receiving stance.
- Use those visible qualities as direction. The two images show different framing, apparent athlete sizes, and poses. Judge changes against a fresh matched gameplay capture. Preserve the court and camera contract, and avoid copying target pixels or treating the screenshot as a pose template.

## Material priorities

1. **Silhouette.** Establish the head and hair mass, shoulder width, waist taper, bent limbs, shoes, and racket first. Preserve team color recognition under the net and when zoomed out. Save the darkest ink for defining outer edges, overlaps, and contact accents. Ease internal edges with material shadows where a heavy contour divides the body unnecessarily.
2. **Sportswear.** Group each garment into a base color, a broad shade, and a small set of light-facing patches. Attach jersey folds to the collar, armpit, twisting rib cage, and hem. Attach shorts folds to the waist, thigh axis, and hem. Keep trim and the rear number in torso coordinates so they move with the jersey. Limit dark folds across compression to those that help explain the pose.
3. **Shoes and socks.** Use a low court-shoe silhouette with a clear sole and heel, a tapered toe box, and a restrained upper accent. Separate ankle, sock, and shoe by value. Make the sole visible during push-off and stable on a loaded foot. Put lace or panel marks only where a contiguous cluster survives at native scale.
4. **Skin, face, and hair.** Light broad planes across forehead, cheek, upper arm, and thigh. Use warmer/darker skin shadows and small highlights on turned planes. Cluster hair into a few stepped masses with a short highlight band. Keep hairline and nape distinct. Let gaze and view drive a small brow, cheek, or ear cue. Check profile and rear silhouettes.
5. **Hands and racket.** Read the free hand as a compact open or closed shape appropriate to the pose. Use one knuckle light and a thumb shadow where visible, with fingers grouped at gameplay scale. Put grip tape behind the gripping fingers and carry the shaft through the existing `handR` anchor. Preserve rim contrast against jersey and court. Let the string bed suggest a grid with a few marks; check that it stays subordinate to the rim and contact.

Use coherent light-facing patches on the head, clothing, limbs, and shoes. Make highlights read as connected pixel clusters. Remove stray single pixels and alternating bands that shimmer on adjacent frames. Use darker overlap accents under sleeves and at compressed bends, and retain a clear ground shadow to show support and airborne separation.

## Customize through the painter

`PlayerPalette` already exposes `shirt`, `shirtDark`, `skin`, `hair`, `shorts`, and `shoes`. P1 is blue and P2 is red. Add color variants through this data and derive material ramps with the existing tint logic. If the task calls for style variants such as hair, kit accents, or body fullness, give them small explicit painter parameters with defaults that reproduce existing options. Keep cosmetics independent of reach, hitboxes, stance targets, and motion timing. Check skin and hair ramps with different base colors so the same shadow tint preserves feature contrast. Check both player presets in gameplay. Character Lab currently uses the P1 palette, so a Lab capture alone cannot validate a P2-specific variant.
