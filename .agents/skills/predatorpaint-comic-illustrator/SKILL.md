---
name: predatorpaint-comic-illustrator
description: >-
  Creates Hertzmann (1998) painterly brush illustrations (`paint_over`), occlusion-aware
  hand-inked outlines (`ink_outline`), textured brush art, and comic speech bubbles
  in PredatorPaint v3.0 via MCP.
---

# PredatorPaint v3.0 Painterly & Comic Illustrator Skill

Use this skill for painterly background/prop rendering, hand-inked outlines, visual novel panels, and comic dialogue staging.

## v3.0 Illustration Techniques
1. **Painterly Rendering (`paint_over`):**
   - Block out clean vector silhouettes/gradients first (`batch_upsert_nodes` or `import_svg`), then call `paint_over(nodeIds=[...], brushRadii=[14, 7, 3.5], followEdges=true, texture="gouache")`!
   - `paint_over` follows Sobel isophote tangents and strictly clips strokes inside alpha silhouettes so paint never bleeds outside shapes.
2. **Occlusion-Aware Hand-Inked Outlines (`ink_outline`):**
   - Pass overlapping scene shapes to `ink_outline(nodeIds=[...], width=4, taper=0.45, wobble=1.1)`.
   - Upper Z-order shapes automatically occlude lower shapes so hidden interior edges are never drawn!
3. **Textured Calligraphic Strokes (`create_ink_drawing`):**
   - Use `cap: "round"`, `pressureCurve`, `closedFill: true`, and `texture` (`"gouache"`, `"dry"`, `"pencil"`, `"paper"`, `"polygon-fill"`).
4. **Comic Dialogue (`create_speech_bubble`):**
   - Stage `"speech"`, `"shout"`, or `"narration"` bubbles in negative space and verify via `capture_screenshot`.
