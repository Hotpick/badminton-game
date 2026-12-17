---
name: badminton-character-art
description: Guide visual improvements and reviews of this project's procedural PixiJS badminton athletes. Use for anatomy, silhouettes, joint contours, sportswear, hair, hands and racket grip, palette or appearance variants, pose readability, Character Lab comparisons, and athlete rendering performance.
---

# Badminton character art

Preserve the procedural skeleton, animation architecture, gameplay, and physics. Improve the existing painter in small increments. Keep the rig as the source of joint positions, foot support, and racket attachment. Do not introduce raster sprite sheets or external animation engines. Treat the target image as art direction.

## Find the owner of the change

- Start in `src/render/paintAthlete.ts` for shapes, materials, and body-part ordering. Appearance starts with `PlayerPalette` and the P1/P2 presets in `src/render/playerView.ts`.
- Trace motion and contact through `src/render/athletePose.ts` and `src/render/playerView.ts`. If a skeleton overlay shows an existing pose fault, record it separately from the art change.
- Check match projection in `src/render/view.ts` and `cameraRig.ts`. Check isolated poses in `src/characterLab/`. Both paths call `paintAthlete`.
- Use the installed PixiJS skill for the affected Graphics, Container, or performance behavior. Use 2D Character Rig Animation for overlap, attachment, stable pivots, and frame-by-frame checks within this project's rig.

## Read the relevant reference

- [Anatomy](anatomy.md) for body construction and joint landmarks.
- [Rendering](rendering.md) for projection, geometry, draw order, and performance.
- [Art direction](art-direction.md) for the reference comparison, materials, and customization.
- [Animation](animation.md) for pose inputs, IK, foot support, and stroke readability.
- [Visual testing](visual-testing.md) for the required capture and review workflow.

For every visual improvement, capture matched **before and after** screenshots in the actual game at native gameplay scale and in Character Lab at **4×**. Take the baseline before editing. Review both sets before calling the visual change complete. Use Lab 1× as an additional isolation check.
