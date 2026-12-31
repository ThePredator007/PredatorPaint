---
name: predatorpaint-unity-bridge
description: >-
  Exports PredatorPaint v3.0 Cinematics (FFmpeg H.264 MP4 + Audio, Alpha VP9 WebM,
  Layered PNGs + JSON, GPU-safe Multi-Atlas Sprite Sheets) and Unity 6 UI Bundles
  (`PredatorPaintImporter.cs`, UXML/USS, uGUI JSON, baked complex sprites).
---

# PredatorPaint v3.0 Video & Unity 6 Export Bridge

## 1. Frame-Accurate Video & Layered Cinematic Export
- **MP4 / Alpha WebM / GIF (`export_video`):** Call `export_video(outputPath=".../intro.mp4", format="mp4", fps=24)` for offline frame-by-frame FFmpeg H.264 encoding with mixed `.wav`/`.ogg` timeline audio tracks (or `format="webm", transparent=true` for VP9 alpha overlays; pass `asyncJob=true` + `get_job_status` for very long renders).
- **Layered Unity Playback (`export_layers`):** Call `export_layers(outputDir="...")` to export each child layer as an individual transparent PNG plus `layers_manifest.json` (positions, pivots, blendModes, and keyframes).
- **Frame Sequence (`export_frames`) & Multi-Page Sprite Atlas (`export_cutscene_bundle`):** Automatically splits large frame counts across multiple `<= 4096x4096` GPU-safe atlas pages!

## 2. Unity 6 UI Bundle (`export_unity_bundle`)
- Generates `<Screen>.uxml`, `<Screen>.uss` (multi-stop gradients, per-corner radii, vertical/horizontal text alignment), `<Screen>.ugui.json`, pre-baked `sprites/<nodeId>.png` for complex glowing/effect nodes, and **`Editor/PredatorPaintImporter.cs`** (`Tools -> PredatorPaint -> Import uGUI Prefab`) for 1-click Unity 6 Canvas + TextMeshPro prefab assembly!

### What reaches the uGUI prefab
- **Buttons:** `set_interactive_states` with `hover`, `pressed`, `focused` (selected) and `disabled`; each may change fills, strokes, effects, scale, offset, opacity and `textColor`. Without `disabled` the button is shown faded.
- **Bars:** `componentTag: "progress-bar"`. Best as a frame with a child tagged `bar-fill`: draw the filling at its current length, with the same distance to the frame on both ends. A single shape works too: track, filling and outline are taken from it. Ellipses fill from the bottom like a globe. A text like `850 / 1000` in the frame is updated by `PredatorBar.Set(now, max)`.
- **Checkboxes, switches, tabs, sliders:** made by `create_ui_kit` and work at once: `PredatorToggle` (`On`, `onChanged`, `Set(value, false)` for loading settings, `page` = object shown while a tab is on) and `PredatorSlider` (`Value` 0..1, `onChanged`). Equal kit parts share one 9-slice picture and can be resized in Unity.
- **Before export:** `check_ui` must pass; it tries the anchors on the displays of the target.
- **Effects of `create_ui_fx`:** shine, glow and entrances play by themselves. The game calls the rest: `PredatorBar.Set(35, 100)`, `PredatorCooldown.Use(5)`, `PredatorDamageNumbers.ShowAt(enemy.position, 148)`, `PredatorTransition.Load("Level 2")` or `.Go(() => ...)`. A click by the player during a reward: `PredatorReveal.SkipAll(screen)`. Parts with an entrance sit in an object "<name> (Reveal)".
- **Screens of `create_ui_screen`:** `cover` = background that fills every display, `dim` = veil that stops clicks behind a window, `tab-page` = page that the tab with the same number shows. Pages of closed tabs are exported too.
- **Other screens:** look at `previews/16x9.png`, `21x9.png`, `phone.png`, `tablet.png` in the export folder; they follow the same rules as Unity. Correct with `set_anchor`.
- **Texts:** outline (`strokeColor`, `strokeWidth`), shadow and gradients from top to bottom become TextMeshPro materials. Load the font with `load_font` (ttf or otf), then it travels along; otherwise Unity uses its own font.
- **Panels:** give every panel and button `set_nine_slice` with borders at least as wide as its corners.
- Export all screens of a game into the same folder: two folders with the same scripts do not compile in Unity.
