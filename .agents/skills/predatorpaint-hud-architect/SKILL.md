---
name: predatorpaint-hud-architect
description: >-
  Designs AAA Game UIs, HUDs, Main Menus, Inventory Grids, Prop Templates (HUD Panel,
  Wooden Board, Parchment Letter), Bound Design Tokens, and 9-Slice panels in PredatorPaint v3.0.
---

# PredatorPaint v3.0 Game UI & HUD Architect

## Whole screens: `create_ui_screen`
- Menu, pause, HUD, inventory, shop, skill tree, dialog, settings, victory, defeat, reward chest: make them with this tool first, in the one style of the game, then adjust single parts. Build by hand only what it does not cover.
- Pass the real names, prices and texts of the game, not the default words. Items with `model` and `characterNodeId` bring their own pictures.
- Look at the returned picture before going on: long names, too many items.

## Before you call a screen finished: `check_ui`
- Run it on every screen, with `target: "phone"` or `"tv"` when the game is for one. Then `fix: true`, then repair by hand what is left (`set_anchor`, `transform_node`, shorter words) and run it again until `pass` is true. Read the warnings too.
- Check once with the longest language of the game.

## Then bring it to life: `create_ui_fx`
- After `check_ui` passes: `create_ui_fx` with the `nodeId` of the screen. It picks effects for the parts and the style. Look at the returned moments.
- Less is more: one shining button per screen, glow only on epic and legendary items, entrances under two seconds (menus that players open often: none, `op: "clear"`, `kinds: ["reveal"]`). The same `transition` way in the whole game.
- Show the result to the user as a film: `export_video` with format `gif` or `mp4`.

## Single parts: `create_ui_kit`
- Choose ONE style for the whole game (stone, wood, gothic, hologram, cartoon, modern). `op: "sheet"` shows it with every widget.
- Build screens with `op: "add"`: first the `window`, then its contents with `parentId` = the window. One main button per screen, the others `second: true`; `accent` only for special ones such as delete.
- Another look for finished screens: `op: "restyle"`. Never repaint kit parts by hand; resize them with `transform_node`.
- Load a font of the project (`load_font`) and pass `titleFont` / `bodyFont`; the default fonts are not shipped to Unity.

## Workflow
1. **Templates & Resolution:** Create a `1920x1080` or `1280x720` root Frame, and leverage `insert_game_preset` (`"hud-panel"`, `"wooden-board"`, `"letter"`, `"slot"`, `"button"`, `"hp-bar"`, `"crest"`) for rapid foundation building.
2. **Bound Design Tokens (`tokenRef` & `fontTokenRef`):** Define project color and font tokens with `manage_design_tokens`, and reference `tokenRef` on `FillLayer` / `StrokeLayer` and `fontTokenRef` on `text` so theme updates propagate instantaneously across every screen.
3. **Precision Layout & Z-Order:** Use `set_auto_layout`, `align`, `distribute`, `group_nodes`, `reorder_nodes`, and `duplicate_nodes` (`cols`, `rows`).
4. **9-Slice & Per-Corner Radii:** Use `cornerRadius: [tl, tr, br, bl]` for sci-fi chamfered/asymmetric panels and enable `nineSlice` on scalable cards/buttons.
5. **Visual QA:** `check_ui`, then look at it yourself with `capture_screenshot(maxSize=1280)` or `compareWith`.
