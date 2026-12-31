---
name: predatorpaint-designer
description: >-
  Master AI director skill for PredatorPaint v3.0. Coordinates Game UI/HUD design,
  Hertzmann painterly illustration, AI Image/SVG import, 2D IK & Particle Cutscene
  Animation, and frame-accurate FFmpeg MP4 / Unity 6 exports via predatorpaint-mcp.
---

# PredatorPaint v3.0 Master Director Skill

Use this skill first when orchestrating multi-step tasks in **PredatorPaint v3.0** (`predatorpaint-mcp`), and consult the specialist skills alongside it:
- **Game UI / HUD / Menus / Templates:** `predatorpaint-hud-architect`
- **SVG Import & AI Photo/Logo Vectorization:** `predatorpaint-logo-vectorizer`
- **2D IK Rigging, Particles, Audio & Cutscenes:** `predatorpaint-storyboard-animator`
- **Hertzmann Paint-Over, Occlusion Ink Outlines & Comics:** `predatorpaint-comic-illustrator`
- **Frame-Accurate MP4/WebM Video & Unity 6 Importer:** `predatorpaint-unity-bridge`

## Golden Rules (v3.0)
1. Start with `get_studio_status` (check `revision`, `workspaceMode`, `pages`, and `tokens`) and read MCP resource `predatorpaint://schema` whenever constructing complex `SceneNode` payloads.
2. Group multi-step mutations inside `begin_batch` / `end_batch` or `transaction` so `undo` / `redo` stays clean and fast, and use `set_keyframes` for bulk animation tracks instead of per-frame loops.
3. Use `reorder_nodes`, `group_nodes`, `ungroup`, `align`, `distribute`, `find_nodes`, and `patch_nodes` for precise layout & Z-order control.
4. **Visual Lookdev Loop:** Run `capture_screenshot` using `maxSize: 1024`, `crop`, `frames: [0, 24, 48]` (contact sheet!), or `compareWith` to verify results without bloating token context. Always use `save_project(..., saveCopy: true)` when saving temporary checkpoints so you never overwrite the user's active file path.
