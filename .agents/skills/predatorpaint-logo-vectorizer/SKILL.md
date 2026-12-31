---
name: predatorpaint-logo-vectorizer
description: >-
  Imports editable SVGs (`import_svg`), deduplicated images (`import_image`), converts
  AI photos/logos into multi-layer vectors (`trace_image_to_vectors`), and authors
  emblems in PredatorPaint v3.0 via MCP.
---

# PredatorPaint v3.0 SVG, Image & AI Logo Vectorizer

## Workflows
1. **Direct Editable SVG & Image Import:**
   - Call `import_svg({ path })` or `import_svg({ svg })` to convert `<g transform>`, linear/radial gradients, strokes, paths, and shapes directly into editable `SceneNode` hierarchies!
   - Call `import_image({ imagePath })` to place raster assets deduplicated by SHA-256 inside `project.assets`.
2. **AI Photo-to-Vector Reconstruction:**
   - Call `set_reference_image(imagePath, mode="side-by-side")` + `trace_image_to_vectors(imagePath, colorCount=4..6, removeBackground=true)`.
   - Refine geometry with `boolean_operation` (`union`, `subtract`, `intersect`, `exclude`) and verify accuracy via `capture_screenshot(compareWith=imagePath)` (inspects `diffPercent` + diff heatmap!).
