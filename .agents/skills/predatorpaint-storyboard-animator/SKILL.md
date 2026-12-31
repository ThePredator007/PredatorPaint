---
name: predatorpaint-storyboard-animator
description: >-
  Creates 2D Cinematics, 2-Bone Inverse Kinematics (IK) character rigs, particle
  emitters, procedural motion, frame-by-frame Cel animation, audio tracks, and
  multi-page sequences in PredatorPaint v3.0 via MCP.
---

# PredatorPaint v3.0 2D Cinematic, IK & Storyboard Animator

Use this skill whenever building animated cutscenes, character rigs, environmental FX, or multi-shot story sequences.

## v3.0 Animation Workflow
1. **Stage & Empty Timeline:**
   - Call `manage_page(op="create", name="Scene 01", withTimeline=true)` (v3 timelines start 100% clean/empty!) and `configure_timeline(fps=24, totalFrames=48..3600)`.
   - Load custom `.ttf`/`.otf` fonts via `load_font(filePath, family)` and `.wav`/`.ogg` soundtrack/SFX via `add_audio_track(filePath, startFrame, volume, fadeInFrames, fadeOutFrames)`.
2. **Hierarchical Rigging, Pivots & 2-Bone IK (`set_ik`):**
   - Build limb hierarchies (`upperArm` → `forearm` → `hand`) with joint pivots (`pivotX: 0, pivotY: 0.5`) via `batch_upsert_nodes`.
   - Attach analytical 2-bone IK via `set_ik(root="upperArm", mid="forearm", end="hand", target="reachTarget", bend=1)`, then keyframe `reachTarget`!
3. **Bulk Keyframes & Curves (`set_keyframes`):**
   - Pass all node tracks in ONE call to `set_keyframes({ tracks: { nodeId: [{ frame, x, y, scaleX, scaleY, skewX, rotation, opacity, fillColor, svgPath, easing }] } })`.
   - Use expressive per-keyframe easing: `'in-out'`, `'out'`, `'back'`, `'elastic'`, `'hold'`, or `'cubic-bezier(x1,y1,x2,y2)'`.
4. **Atmosphere: Particle Emitters, Lighting & Procedural Motion:**
   - Add deterministic particles (`smoke`, `dust`, `rain`, `leaves`, `fireflies`) via `create_emitter`.
   - Add volumetric light cones/glows using `blendMode: "screen"` or `"plus-lighter"` and silhouette masks (`isMask: true` or `maskNodeId`).
   - Attach secondary life (`sway`, `bob`, `flicker`, `boil`, `parallax`) via `set_procedural_motion`.
5. **Lookdev & MP4 Render:**
   - Inspect motion arcs in one shot with `capture_screenshot(frames=[0, 16, 32, 47], maxSize=1280)`.
   - Render frame-accurate H.264 `.mp4` (+audio!), alpha `.webm`, or `.gif` via `export_video`.

## v7.9 Story Scenes from a Description (`create_story_scene`) - use this first for cutscenes
1. **Write the shots before the scene.** For each: what must be understood, what must be felt. Tell with things (a hat on the ground, an empty chair) instead of showing everything. Three different sizes in a row are better than three wide pictures.
2. **Build one place** for all shots: `place`, `things` (the game's own model files where they exist), `people` (a character that exists in the game is ALWAYS its own `model` file, never a new design that only resembles it; faces with `shapes` and `bones`), `lights`. Put things where the cameras need them: something near the lens (post, chair, shoulder, branch) gives depth.
3. **Draft** (`draft: true`), look, correct. Check: is the important thing in a clear gap and not behind something? Is there room for the subtitle (`camera.place`)? Is the face lit? `notes` in the answer tell when the camera stands inside a thing.
4. **Life**: `act` for people who speak or walk, `travel` for vehicles, `blink` for sirens and fire, `weather`, a slow `cameraMove` of 0.04-0.08. `push-in` = attention, `pull-out` = loneliness, end.
5. **Finish** with `draft: false`, then look at `capture_screenshot(targetNodeId=stage, frames=[...])` in the middle of each shot and at each transition. Correct one shot with `only: ["name"]` and the same `stageNodeId`.
6. `load_font`, `add_audio_track`, `manage_story_shot` for the subtitle style, `export_video`.
7. **Writing in the picture** (`label`): banner = `parts` of `plate` pieces plus a `label` whose `path` follows the cloth. Rain in a room (`inside`) falls behind the window.
8. **On a field or road** `scatter` needs `onPaths: true`, or wheat stays away from it. Backs of people in the light and faces in the shade: turn `place.sun`, or raise `air` to 1.3.

## v4.5 High-Detail 2.5D Character Rigging, Skinned Mesh & Spring Physics Workflow
1. **In-App Sprite Part Extraction (`extract_sprite_parts`):**
   - Import a flat chroma-key puppet sheet (`#00FF00` / `#FF00FF` / `#FFFFFF`) with `extract_sprite_parts({ imagePath, keyColor: "auto", despill: true, scale: 0.5 })` to automatically strip backgrounds, remove color spill, split connected limbs/cape/weapons into transparent PNG layers, and receive exact `anchors`!
2. **Precision Joint Anchors & World-Locked Pivots:**
   - Call `analyze_joint_anchors({ nodeId })` to inspect exact opaque pixel bounds & normalized anchor candidates (`topLeft`, `topRight`, `topCenter`, `bottomCenter`).
   - Update pivots without shifting visuals using `patch_nodes` with `keepWorldPosition: true`!
3. **Hierarchical Skeletons, Angle-Limited IK & Constraints:**
   - Call `create_skeleton({ template: "humanoid-2.5d" | "cape-chain" | "quadruped" | "custom", parentId, originX, originY })`.
   - Use `set_ik` with `minRootAngle / maxRootAngle / minMidAngle / maxMidAngle` and `mix` (`0..1`) to prevent elbow/knee popping.
   - Use `set_rig_constraint` (`type: "transform"` for pauldrons following arm rotation; `type: "aim"` for head look-at tracking).
4. **2D Skinned Mesh Deformation & Deterministic Spring Bone Physics:**
   - Bind high-detail painted PNG capes, arms, or torsos to multi-bone chains via `bind_mesh_weights({ nodeId, boneIds: ["cape_1", "cape_2", "cape_3"], cols: 6, rows: 6 })` for smooth S-wave bending with zero rigid cardboard artifacts!
   - Attach deterministic cloth/hair inertia physics via `set_spring_bone({ boneIds, stiffness: 0.28, damping: 0.78, gravity: 0.4, windAmp: 1.4 })`.
   - Swap weapons/expressions mid-animation using `type: "slot"` + `activeAttachment` keyframes, and dynamically flip Z-order with `set_draw_order_keyframe`.
5. **Runtime Engine Export (`export_rig_bundle`):**
   - Export Spine-compatible `character_rig.json` (bones, slots, skinned meshes, baked animations), transparent part PNGs, and Unity 6 `Editor/PredatorRigImporter.cs` in one call!

## v4.6 Game-Feel Multi-Clip Sprite Animation Workflow (Zero External Scripts!)
1. **In-App Stabilized Grid Import (`import_sprite_sheet`):**
   - Import 3x2 / 4x2 chroma-key sprite sheets directly with `import_sprite_sheet({ imagePath, nodeId, clipName: "run" | "attack" | "idle", cols: 3, rows: 2 })` — uses **Core-Mass Scale Stabilization** (character torso never shrinks when swords extend!) and **Foot-Mass Centroid Locking** (zero foot-sliding!).
2. **Game-Feel Polish (`configure_sprite_clip`):**
   - Set variable per-frame `durationFrames` (e.g., anticipation `3`, strike `1`, impact hold `3`, recovery `2`), per-frame squash & stretch (`scaleX/scaleY`), `AnimationEvents` (`footstep`, `hit`, `vfx`), and glowing `ghostTrail` afterimages!
3. **Instant Playtest & Unity Export (`export_playable_preview`, `export_game_character_bundle`):**
   - Call `export_playable_preview({ nodeId, outputPath })` to generate a standalone 60 FPS WASD + Space + Shift playable 2.5D Dungeon Test Arena, or `export_game_character_bundle` for Unity 6 multi-clip import!

## v5.0 60 FPS Biomechanical Auto-Rig & FFmpeg Video-to-Sprite Workflow
1. **1-Call 10-Limb Auto-Rig (`auto_rig_humanoid`):**
   - Feed an A-Pose / T-Pose character image into `auto_rig_humanoid({ imagePath, prefix: "hero", height: 380 })` to auto-segment 10 anatomical limbs with circular joint-overlap rounding and build the full hierarchical skeleton!
2. **True 60 FPS Biomechanical Clips (`generate_skeletal_animation`):**
   - Call `generate_skeletal_animation({ prefix: "hero", clip: "run" | "idle" | "walk" | "melee_combo" | "cast" | "dash" | "hurt" | "death", style: "heroic" | "heavy" | "agile" })` for 180-degree alternating leg strides, knee flexion, double-frequency pelvis bounce, and torso counter-rotation!
3. **FFmpeg 3D/Video-to-Sprite (`import_video_to_sprite_clip`):**
   - Convert any Blender 3D / Mixamo / AI video `.mp4`/`.webm` into a 16–24 FPS Core-Mass Foot-Locked game sprite clip in one call!
4. **60 FPS Cross-Fade Blending Playable Arena (`export_skeletal_playable`):**
   - Export a standalone 60 FPS skeletal HTML5 playable demo with 0.12s smooth cross-fade pose blending across `idle`, `run`, `melee_combo`, and `dash`!
