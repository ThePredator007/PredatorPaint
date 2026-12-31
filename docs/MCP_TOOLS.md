# PredatorPaint v3.1 — MCP Tools & Schema Reference (`docs/MCP_TOOLS.md`)

PredatorPaint v3.1 exposes **71 MCP tools** and **1 MCP resource** (`predatorpaint://schema`) over `stdio` (`dist-mcp/index.js`), bridged to the local Electron studio over an authenticated `127.0.0.1` WebSocket (`bridge.token` first-message handshake + `Origin` rejection).

> **Backwards Compatibility Guarantee:** Every existing v1/v2/v3.0 MCP tool name and required parameter signature is 100% preserved. All newly added v3.1 parameters are optional.

---

## v3.1 Changes & New Tool Summary

| Tool | New / Updated in v3.1 | Default Behavior |
| --- | --- | --- |
| `paint_over` | Added `respectColorEdges` (`boolean`), `edgeThreshold` (`number`), `lighting: { x, y, strength }`, `colorNoise` (`0..1`), `regenerateNodeId`, and `capped` boolean in response. | `respectColorEdges=true`, `edgeThreshold=26`, `maxStrokes=3500`, `colorNoise=0.08`. Brushes stay at least their own radius away from internal color boundaries & silhouettes; canvas starts from flat source colors so fine details (eyes, windows, pine needles) stay sharp at 100% opacity. |
| `ink_outline` | Added `recursive` (`boolean`), `minSize`, `widthBySize`, `skipTypes`, `breakAtCorners`, `closeGaps` (`0..4`), and `regenerateNodeId`. | `recursive=true`, `skipTypes=['drawing','cel','emitter']`. Passing a group/frame outlines every visible child shape individually while omitting edges occluded by higher-Z shapes. |
| `regenerate_art` | **New v3.1 tool:** `{ nodeIds? }` | Re-runs `paint_over` and/or `ink_outline` in-place using saved `generatorMeta` (`seed` & options) after underlying vector shapes change. |
| `set_ik` | Full 2D affine ancestor matrix solver (`rotation`, `scale`, `skew` on parent torso/groups) + procedural motion (`sway`, `bob`) composition + `endRotation?: 'follow' \| 'target' \| 'fixed'`. | `endRotation='follow'`. Evaluation precedence: `Base -> Keyframe -> Procedural Motion (sway/bob/parallax) -> IK Override`. |
| `manage_story_shot` | Added `projectSubtitleStyle` and per-shot `subtitleStyle`: `fontFamily`, `fontSize`, `fontWeight`, `textColor`, `speakerColor`, `strokeColor`, `strokeWidth`, `shadow*`, `backgroundMode: 'none'\|'bar'\|'box'`, `cornerRadius`, `position: 'top'\|'bottom'`, `margin`, `maxWidth`, `wordWrap`, `typewriter`, `charsPerSecond`, `fadeInFrames`, `fadeOutFrames`. | `position='bottom'`, `backgroundMode='box'`, `typewriter=false`. Identical rendering on live Canvas2D viewport and video/PNG/SVG export. |
| `capture_screenshot` | `frames` + `crop` now work together (each cell in the contact sheet is cropped!); added `columns` and `labels` (`boolean`). | `labels=true`, auto grid columns (`<=4`). |
| `import_svg` | Exact `(0,0)` SVG origin QR matrix decomposition (`translate`, `scale`, `rotate(a cx cy)`, `skewX/Y`, `matrix`, nested `<g>`), real `linearGradient` (`x1/y1/x2/y2`, `gradientUnits`, `gradientTransform`) & `radialGradient` (`cx/cy/r`), `warnings` array for unsupported `<filter>/<clipPath>/<mask>/<symbol>/<use>`, and concise response `{ rootId, nodeCount, revision }`. | Concise response by default; pass `verbose=true` to receive full `createdIds`. |
| `batch_upsert_nodes`, `duplicate_nodes`, `group_nodes`, `ungroup` | Concise summary responses (`{ count, firstId, revision }` / `{ groupId, childCount, revision }`) by default. | Full ID arrays returned only when `verbose=true`. |
| `set_keyframes` | Added `bake?: boolean \| { nodeIds?, range?, sampleEvery? }`, `sampleEvery`, `range`, `bakeNodeIds` (`tracks` is optional when baking). | Evaluates IK + procedural motions at `sampleEvery` intervals and writes explicit `NodeKeyframe` tracks for Unity layered playback. |
| `create_emitter` | Added `bursts?: [{ frame, count, x?, y?, speed?, spreadAngle? }]` (supports `rate=0` for burst-only impact puffs). | Continuous emission when `rate > 0`, plus deterministic one-shot bursts at specified impact frames. |
| `export_video` | Added `crf`, `audioBitrate`, `subtitleStyle`, and returns `encodeDurationMs` and `fileSizeBytes`. | `crf=18` (`mp4`) / `28` (`webm`), `audioBitrate='192k'`. |

---

## 0. MCP Resource

| URI | Type | Description |
| --- | --- | --- |
| `predatorpaint://schema` | `text/markdown` | Complete `SceneNode`, `FillLayer`, `StrokeLayer`, `LayerEffect`, `NodeKeyframe`, `TwoBoneIkConstraint`, `EmitterConfig`, and minimal JSON payload examples. |

---

## 1. New MCP Tools Added in v3.0 (22 New Tools)

### Batching, Jobs & History
| Tool | Parameters | Description |
| --- | --- | --- |
| `begin_batch` | `{}` | Opens an atomic Undo/Redo transaction so subsequent MCP mutations collapse into a single `Ctrl+Z` step. |
| `end_batch` | `{}` | Closes an open `begin_batch` transaction. |
| `transaction` | `{ operations: [{ action, payload? }], expectedRevision? }` | Runs multiple bridge actions in one atomic Undo/Redo step; automatically rolls back the project snapshot if any operation throws. |
| `get_job_status` | `{ jobId? }` | Returns progress (`0..100`), status (`running\|completed\|failed\|canceled`), and result of background jobs (e.g. `export_video({ asyncJob: true })`). |
| `cancel_job` | `{ jobId }` | Cancels an active background render/export job via `AbortController`. |
| `undo` | `{}` | Reverts the most recent project mutation or batch transaction. |
| `redo` | `{}` | Re-applies an undone mutation or batch transaction. |

### Scene Graph Query, Layout & Z-Order
| Tool | Parameters | Description |
| --- | --- | --- |
| `reorder_nodes` | `{ ids, before?, after?, toFront?, toBack?, expectedRevision? }` | Reorders Z-index of nodes inside their parent (`childIds` or `page.rootIds`). |
| `group_nodes` | `{ ids, name?, verbose?, expectedRevision? }` | Wraps nodes into a new `group` container while preserving exact world positions. |
| `ungroup` | `{ groupId, expectedRevision? }` | Dissolves a `group` node and restores children to the parent container in world coordinates. |
| `align` | `{ ids, mode: 'left'\|'center-x'\|'right'\|'top'\|'center-y'\|'bottom', expectedRevision? }` | Aligns 2+ nodes along their collective bounding box. |
| `distribute` | `{ ids, axis: 'horizontal'\|'vertical', expectedRevision? }` | Distributes 3+ nodes with equal gap spacing. |
| `find_nodes` | `{ name?, type?, pageId?, verbose? }` | Case-insensitive search by node name/ID substring and/or `NodeType`. |
| `get_nodes` | `{ ids, verbose? }` | Fetches exact node IDs (throws an explicit error if any ID is missing). |
| `patch_nodes` | `{ patches: [{ id, patch }], expectedRevision? }` | Applies strict Zod-validated partial updates across many nodes in one atomic call. |

### SVG/Image Import & Hertzmann Painterly / Ink Illustration
| Tool | Parameters | Description |
| --- | --- | --- |
| `import_svg` | `{ svg?, path?, name?, parentId?, x?, y? }` | Parses `<svg>`, nested `<g transform>`, `<linearGradient>`, `<radialGradient>`, strokes, `<path>`, `<rect>`, `<circle>`, `<polygon>`, and `<text>` into editable `SceneNode`s. |
| `import_image` | `{ imagePath, id?, name?, parentId?, x?, y?, width?, height? }` | Imports a local raster file as an `image` node, deduplicating binary data in `project.assets` via SHA-256 (`assetId`). |
| `paint_over` | `{ nodeIds? \| imagePath?, id?, name?, parentId?, brushRadii?, threshold?, jitter?, followEdges?, seed?, texture?, maxStrokes? }` | Multi-pass **Hertzmann (SIGGRAPH 1998)** curved brush stroke generator following Sobel image isophotes and strictly clipped inside shape alpha silhouettes. |
| `ink_outline` | `{ nodeIds, id?, name?, parentId?, width?, color?, taper?, wobble?, seed? }` | Occlusion-aware hand-inked silhouette contour generator — edges covered by higher-Z shapes are automatically excluded. |

### Bulk Animation, Rigging, Emitters, Audio & Fonts
| Tool | Parameters | Description |
| --- | --- | --- |
| `set_keyframes` | `{ tracks: Record<nodeId, NodeKeyframe[]>, replace?, nodes?, expectedRevision? }` | Sets hundreds/thousands of keyframes across multiple tracks in one fast call (`< 35 ms` for 1,000 keyframes). Accepts not-yet-created `nodeId`s or inline `nodes`. Supports per-keyframe `easing` (`linear`, `in`, `out`, `in-out`, `back`, `elastic`, `hold`, `cubic-bezier(x1,y1,x2,y2)`), `scaleX/scaleY`, `skewX/skewY`, `fillColor`, and `svgPath` morphing. |
| `get_keyframes` | `{ nodeIds? }` | Reads keyframe tracks for specified `nodeIds` (or all animated nodes on the active page). |
| `delete_keyframes` | `{ nodeIds?, frames?, frameRange? }` | Removes keyframes by node ID, frame list, or `[start, end]` range. |
| `set_ik` | `{ root, mid, end, target, id?, bend?: 1\|-1, enabled? }` | Analytical 2-bone Inverse Kinematics solver (`root -> mid -> end` reaching `target`, where `target` itself can be keyframed). |
| `create_emitter` | `{ preset: 'smoke'\|'dust'\|'rain'\|'leaves'\|'fireflies'\|'custom', seed?, rate?, lifetimeFrames?, speed?, spreadAngle?, directionAngle?, gravityY?, windX?, startSize?, endSize?, startOpacity?, endOpacity?, color?, endColor?, stampPath?, ... }` | Creates a deterministic frame-accurate `emitter` node in the scene tree. |
| `set_procedural_motion` | `{ nodeId, motions: [{ type: 'sway'\|'bob'\|'flicker'\|'boil'\|'parallax', enabled, amplitude?, speed?, depth?, seed? }] }` | Attaches procedural secondary motion and automatic camera parallax depth. |
| `add_audio_track` | `{ filePath, id?, name?, startFrame?, durationFrames?, volume?, fadeInFrames?, fadeOutFrames? }` | Attaches a `.wav`/`.ogg` clip to the timeline and extracts waveform peaks. |
| `set_sequence` | `{ entries: [{ id, pageId, startFrame?, endFrame?, transition: 'cut'\|'dissolve'\|'fade-black', transitionFrames }] }` | Configures multi-page cinematic scene sequencing. |
| `load_font` | `{ filePath, family?, embed? }` | Loads a `.ttf`/`.otf` font into the project (embedded inside `.ppaint` by default). |

### Video, Frame Sequence & Layered Export
| Tool | Parameters | Description |
| --- | --- | --- |
| `export_video` | `{ outputPath, format?: 'mp4'\|'webm'\|'gif', fps?, range?, scale?, transparent?, includeSubtitles?, bakeCamera?, useSequence?, asyncJob?, nodeId?, pageId? }` | Offline frame-by-frame FFmpeg video encoder (`H.264 mp4` + mixed audio tracks, alpha `VP9 webm`, palette-optimized `gif`). |
| `export_frames` | `{ outputDir, range?, scale?, format?: 'png'\|'webp', includeSubtitles?, bakeCamera?, nodeId? }` | Renders and writes an entire animation frame range in a single batch call. |
| `export_layers` | `{ outputDir, nodeId?, scale?, frame? }` | Exports every child layer as an isolated transparent PNG + `layers_manifest.json` (bounds, Z-order, pivots, blendModes, keyframes) for layered playback in Unity. |

### v4.0 Pixel Studio (PixelLab-Grade Characters, Animations & Unity Export)
| Tool | Parameters | Description |
| --- | --- | --- |
| `create_pixel_character` | `{ archetype, gridSize?, perspective?, directions?: 1\|4\|8\|string[], animations?, bodyType?, weapon?, hat?, cape?, outlineStyle?, shadingStyle?, colors?, displayScale? }` | Generates a crisp `16×16`–`128×128` 1/4/8-direction animated `pixel-sprite` character locally (zero API key required). |
| `animate_pixel_character` | `{ nodeId, animation: 'idle'\|'walk'\|'run'\|'attack'\|'jump'\|'cast'\|'hurt'\|'death', frameCount?, fps?, loop?, directions?, setActive? }` | Adds or regenerates a skeleton-driven pixel animation clip across all active directions. |
| `rotate_pixel_character` | `{ nodeId, directions: 4\|8\|string[] }` | Expands a pixel character to 4 or 8 directions across all animation clips. |
| `create_dungeon_kit` | `{ theme?, colors?, moss?, pit?, props?, models?, wallHeight?, seed?, ... }` | Dungeon set rendered from 3D for painted characters: 47-piece walls and pits, floors, shadows, props, normal maps. |
| `build_dungeon_room` | `{ map, legend?, kitId?, place?, cutaway?, flames?, seed?, ... }` | Room from a text map; walls join by themselves, characters can stand between walls and props. |
| `edit_dungeon_room` | `{ nodeId, setCells?, map?, legend?, place?, kitId?, ... }` | Changes map cells or the kit and redraws the room in place. |
| `export_dungeon_bundle` | `{ kitId?, outputDir }` | Unity tiles, prop prefabs with colliders, and one prefab per room. |
| `create_painted_vfx` | `{ preset? \| layers?, element?, look?, attachTo?, clip?, delay?, frames?, fps?, loop?, ... }` | Layered animated effect in the look and camera of painted characters, free or tied to a character animation. |
| `edit_painted_vfx` | `{ nodeId, updateLayers?, addLayers?, removeLayers?, order?, element?, look?, behind?, frames?, fps?, ... }` | Changes single layers of a painted effect and redraws it in place. |
| `manage_art_style` | `{ op: get \| set \| check \| apply \| clear, style?, nodeIds? }` | Locks palette, sizes, outline, shading, camera and AI notes for the whole project. Generators use it as defaults, every pixel sprite is moved to the palette, `check` lists art that differs. |
| `create_character` | `{ design: { build?, proportions?, headSize?, gender?, height?, legLength?, armLength?, body?, skin?, eyes?, nose?, mouth?, ears?, horns?, hair?, beard?, facePaint?, outfit: [{ type, color?, accent?, style?, size?, length?, sleeves?, ... }], seed? }, clips?: (motion \| { name, motion? \| keys? \| path?, action?, frames?, seconds?, speed?, loop?, hold?, exaggerate?, adjust?, base?, stance?, hit?, face?, blink? })[], items?, style?, directions?, gridSize?, ... }` | Builds an original animated character from a description, without model or animation files. 31 built-in motions, own key poses, or animation files from another humanoid skeleton. Needs Blender 4.2+. |
| `create_portraits` | `{ characterNodeId? \| design?, expressions?: (name \| { name, face })[], size?, turn?, place?, x?, y?, outputDir? }` | Head-and-shoulders pictures with facial expressions for dialogs and menus. 15 expressions (`neutral`, `happy`, `laugh`, `angry`, `shout`, `effort`, `determined`, `sad`, `surprised`, `afraid`, `pain`, `sleepy`, `closed`, `dizzy`, `dead`) or your own from brow, eye and mouth values. The same `face` works on clips and key poses of `create_character`; built-in motions already use it. |
| `create_character_family` | `{ characterNodeId? \| design? \| creature? \| machine?, items?, name?, count?, roles?: { name, count?, design? \| creature?, items? }[], options?: { design? \| creature?, items? }[][], amount?, keep?, seed?, create?, make?, clips?, direction?, size?, style?, directions?, ... }` | Up to 24 characters or creatures from one design, alike but not the same. Without `create` it only returns a numbered picture; the same call with `create: true` adds them side by side as one undo step, `make: [2, 5]` only some. |
| `create_item_icons` | `{ items: { kind?, tier?, design?, path?, name? }[], size?, outline?, place?, x?, y?, outputDir? }` | Pictures of up to 40 weapons, shields and other items for inventories, shops and skill trees: the same item the character holds. Quickest way to try item designs. |
| `create_creature` | `{ creature: { species, size?, color?, bellyColor?, accent?, build?, legLength?, legPairs?, neckLength?, bodyLength?, headSize?, snoutLength?, ears?, eyes?, teeth?, horns?, mane?, spikes?, tail?, wings?, pattern?, seed? }, clips?: (motion \| { name, motion? \| keys?, frames?, seconds?, speed?, loop?, exaggerate?, adjust?, base?, hit? })[], style?, directions?, gridSize?, ... }` | Builds an original animated animal or monster from one of 25 species and changes to it, without model files. 21 built-in motions plus `attack` (the species' own), or key poses. `edit_3d_character`, `preview_character` (both with `creature`), effects and `export_character_model` work on it. No hand items. Needs Blender 4.2+. |
| `create_machine` | `{ machine: { machine, size?, color?, accent?, dark?, light?, glass?, material?, pattern?, wear?, stretch?, gun?, fly?, floats?, without?, joints?, parts? }, clips?: (motion \| { name, motion? \| keys?, frames?, seconds?, speed?, loop?, exaggerate?, adjust?, base?, hit? })[], style?, directions?, gridSize?, ... }` | Builds an original animated vehicle, robot or other machine: 17 ready ones, or `own` out of shapes on moving joints. 28 built-in motions plus `move` and `attack` (what this machine does best), or key poses. `edit_3d_character`, `preview_character`, `create_character_family`, `compare_reference` (all with `machine`), effects and `export_character_model` work on it. No hand items. Needs Blender 4.2+. |
| `preview_character` | `{ characterNodeId? \| design? \| creature? \| machine?, clips?, items?, directions?, size?, check? }` | Returns one picture with all frames, without touching the project. For trying designs and correcting key poses. Also measures every frame: problems are listed with a fix and marked by a red or yellow bar. |
| `check_motion` | `{ characterNodeId, clips? }` | Measures the clips of a character, creature or machine with its weapons, without drawing: sliding feet, weapon, hands, legs or cape through the body, floor contact, loop jumps, flips, shakes, two-handed grip, wind-up, hit time. Lists frames, times and the pose field to change. `create_character`, `create_creature`, `create_sprite_from_3d` and `edit_3d_character` do the same for key poses and files and return it as `motionCheck`. |
| `edit_3d_character` | `{ characterNodeId, design?: { ...fields, wear?, takeOff? }, setClips?, removeClips?, hold?, tints?, brightness? }` | Redraws a 3D-rendered character in place; items, attached effects, position and size stay. |
| `export_character_model` | `{ characterNodeId, filePath: .glb\|.fbx\|.blend, triangles? }` | Saves the character and all its clips as a 3D model. |
| `create_sprite_from_3d` | `{ clips: [{ name, path, action?, frames?, fps?, loop? }], model?: { path, parts? }, tints?, items?, style?: 'pixel'\|'painted', directions?, gridSize?, bodyHeight?, cameraElevation?, frontYaw?, look?, brightness?, maxColors?, lockPalette?, outline?, boneMap?, name?, id?, parentId?, x?, y?, displayScale? }` | Renders an animated 3D model (FBX/GLB/BLEND) into sprites with a background Blender. Needs Blender 4.2+ (`BLENDER_PATH` overrides detection). |
| `equip_3d_item` | `{ characterNodeId, slot?, kind?, tier?, design?, path?, axis?, gripAt?, length?, sizeFactor?, name? }` | Renders a 3D item as a layer for a character made by `create_sprite_from_3d`, pixel or painted. Same slot again swaps it. |
| `equip_pixel_item` | `{ characterNodeId, slot?: 'main-hand'\|'off-hand'\|'back', kind?, tier?, itemNodeId?, gripX?, gripY?, itemAngleDeg?, rotate?, sizeFactor?, anchors?, allowRegenerate? }` | Attaches an item as its own layer that follows the hand in every frame and direction. Same slot again swaps it; delete the layer node to unequip. Export the layer like the character and draw it on top. |
| `check_pixel_quality` | `{ nodeId, animations?, profile?: 'character'\|'vfx'\|'prop'\|'tile', allowedPalette? }` | Finds cut-off frames, foot sliding, jitter, missing/duplicate directions, empty/static frames and palette errors. Returns `pass`, `score` and issues with clip, directions and frame numbers. |
| `get_pixel_grid` | `{ nodeId, animation?, direction?, frameIndex? }` | Returns a token-efficient ASCII pixel grid + color legend for direct pixel inspection. |
| `draw_pixels` | `{ nodeId, animation?, direction?, frameIndex?, clear?, mirrorX?, asciiPatch?, pixels?, lines?, rects?, ellipses?, floodFill? }` | Sculpts pixels directly on any frame with Bresenham lines, shapes, flood-fill, ASCII patches, and X-mirror symmetry. |
| `pixel_postprocess` | `{ nodeId, animation?, direction?, outline?: 'none'\|'black'\|'selective', outlineColor?, deorphan?, autoShade?, swapPalette? }` | Applies 1px selective/black outlines, de-orphan cleanup, directional auto-shading, and live palette swaps. |
| `pixelize_image` | `{ filePath?\|sourceNodeId?, gridWidth?, gridHeight?, maxColors?, lockPalette?, removeBackground?, outlineStyle?, sheetCols?, sheetRows? }` | Converts an image or sprite sheet into a crisp mixel-free `pixel-sprite` with corner backdrop removal & palette locking. |
| `generate_pixel_ai` | `{ prompt, provider?: 'auto'\|'local'\|'gemini'\|'pixellab', gridSize?, perspective?, directions?: 1\|4\|8, mirrorLeft?, referenceImagePath?, referenceNodeId?, maxColors?, lockPalette?, outlineStyle? }` | Gemini turnaround cut into real 4/8 directions with shared scale, ground line and palette; optional reference image. Failed AI requests return an error. `auto` without a Gemini key uses a template and reports it in `warnings`. PixelLab is single-direction. |
| `create_pixel_vfx` | `{ preset: 'explosion'\|'fire'\|'lightning'\|'slash'\|'hit-spark'\|'heal-aura'\|'portal'\|'smoke-puff'\|'splash'\|'level-up', element?, gridSize?, frameCount?, fps?, loop?, primaryColor?, secondaryColor?, coreColor?, outlineStyle?, blendMode? }` | Creates a standalone animated pixel-art VFX sprite ready for timeline playback, GIF/MP4, or Unity/Aseprite sprite sheet export. |
| `export_pixel_spritesheet` | `{ nodeId, outputDir, baseName?, scale?, padding?, animations?, directions?, pixelsPerUnit?, includeUnityImporter? }` | Exports a nearest-neighbor PNG sprite sheet, Aseprite `.json`, and Unity 6 `Editor/PredatorPixelImporter_*.cs` (`FilterMode.Point` + `.anim` clips). |

`manner` in a character design, or in a single clip, says how the character carries itself in all written motions: 14 names (`plain`, `heavy`, `proud`, `old`, `drunk`, ...) or `{ like?, energy?, tempo?, weight?, posture?, stance?, arms?, swagger?, sway?, breath?, restless?, unsteady?, limp? }`. Length and `moveSpeed` of clips follow it.

Characters without `figure` and `headShape` share one mould. `figure` sets the body type (`v-shape`, `barrel`, `pear`, `block`, `lanky`, `gaunt`, `hourglass`, `hulking`, or `{ like?, shoulders?, chest?, waist?, hips?, arms?, legs?, hands?, feet?, neck?, belly?, muscle?, hunch? }`), `headShape` the skull (`round`, `square`, `long`, `heart`, `gaunt`, `brutish`, or `{ like?, width?, jaw?, chin?, cheeks?, brow? }`) and `eyes.shape` the eyes (`round`, `narrow`, `slanted`, `droopy`, `tall`). `edit_3d_character` changes them later.

Outfit pieces take `material` (17 kinds, e.g. `silk`, `leather`, `steel`, `scales`, `glow`), `accentMaterial`, `pattern` (`stripes`, `vertical-stripes`, `checks`, `plaid`, `diamonds`, `dots`, `zigzag`, `camo`, or `{ type, color?, size? }`) and `wear` 0-1. Creatures take `material` and `wear`. In exported 3D models the shine becomes up to four materials (matte, glossy, metal, glow); patterns are vertex colors and need enough `triangles`.

**Own parts.** Clothes: outfit type `custom` with `name`, `parts` and optionally `on`, `side`, `color`, `accent`, `material`, `pattern`, `wear`, `hidesHair`. Items: `parts` instead of `kind`, with `hold` and `design` colors. Shapes: `box`, `cylinder`, `ball`, `dome`, `pill`, `ring`, `tube` (`points`, `radius`), `plate` (outline in `plane`), and for clothes `cover` (a skin around head, body, arm, leg, hand or foot that bends with it; `puff`, `from`, `to`, `flare`, `rigid`). All take `at`, `size`, `rotate`, `color`, `material`, `mirror`, `copies`; worn shapes also `open` (hollow shell with openings). Worn shapes are measured in body parts, so they fit every build; items in cm next to a person of 180 cm, hand at the origin, tip up, gun barrel forward. Single shapes are stiff and follow one bone; only covers bend. Skin under closed covers is left out. `create_character_family` leaves own pieces unchanged.

**Painted effects.** 32 presets: hits and spells (`explosion`, `slash`, `impact`, `projectile`, `ice-burst`, `lightning-strike`, `chain-lightning`, `meteor`, `beam`, `muzzle-flash`, `tornado`, `water-splash`, `earthquake`, `blizzard`, `teleport`, `blood-hit`, `poison-cloud`, `flame`, `dust`), help and magic (`heal`, `level-up`, `magic-circle`, `aura`, `shield`) and looping states of a character (`burning`, `frozen`, `poisoned`, `bleeding`, `stunned`, `sleeping`, `buff`, `debuff`). 12 elements recolor them. With `attachTo` and `at: 'main-hand'` (or `'off-hand'`) an effect sits at the tip or muzzle of the held item and starts at the hit of the clip; `muzzle-flash` does so by itself, and it follows when the item is swapped. An attached effect is drawn in the `look` of its character and follows it when that changes. Layers with `behind: true` (circles, puddles and light on the ground) become a second node behind the character, returned as `behindNodeId`; edit, export or delete both nodes.

**Machines (`create_machine`).** Ready machines: `car`, `truck`, `jeep`, `motorcycle`, `tank`, `helicopter`, `plane`, `boat`, `spaceship`, `drone`, `turret`, `mech`, `robot`, `robot-dog`, `spider-bot`, `crawler-bot`, `hover-bot`. Change them with colors, `pattern: "camo"`, `wear`, `stretch`, `gun`, `without`, or your own `joints` and `parts`. `own` starts empty.

- *Joints* are what moves: `wheel` and `track` (stand on the floor and roll as far as the machine drives), `leg` (steps), `arm` (with claw, fist, hammer, drill, saw or blade), `turret`, `head`, `gun` (cannon, machine-gun, gatling, laser, rockets, flamethrower), `rotor` (always turning) and `joint` (moved only by key poses). `at` is in cm, [right, forward, up], from the joint it sits on (`on`). `mirror: true` makes a pair, `<name>-right` and `<name>-left`; for pairs right means outwards.
- *Parts* are the shapes of own armor and items (`box`, `cylinder`, `ball`, `dome`, `pill`, `ring`, `tube`, `plate`), placed `on` a joint, or on `arm/upper`, `arm/fore`, `arm/hand`, `leg/thigh`, `leg/shin`, `leg/foot`. Colors: `#rrggbb` or `color`, `accent`, `dark`, `light`, `glass`.
- *Motions*: `idle`, `drive`, `boost`, `reverse`, `turn-left`, `turn-right`, `walk`, `run`, `fly`, `hover`, `takeoff`, `landing`, `jump`, `aim`, `shoot`, `burst`, `ram`, `punch`, `slam`, `grab`, `work`, `scan`, `hurt`, `stunned`, `start`, `shutdown`, `death`, `explode`. A machine only offers what its joints can do; the error lists it.
- *Key poses* name the joints: `{ at: 0.4, turn: { boom: [24, 0, 0], cabin: [0, 50, 0] }, arms: { arm: [90, 0, 0, 1] }, drive: [1, 1] }`. A tank that drives and looks left: `{ name: "patrol", motion: "drive", adjust: { turn: { turret: [0, 90, 0] } } }`.
- Effect layers `trails` (glowing pieces in arcs with tails), `rays` (shafts of light, `plane: "screen"` = out of one point) and `ribbon` (bands winding up around the body, `spin` = degrees).
- In Unity, effects that shine get the material `Glow_*.mat` with `Shaders/PredatorPaintGlow.shader`: bright parts add light, smoke still covers. `_Boost` above 1 feeds Bloom when the camera uses HDR. Dust, blood, water and the `flat` and `clay` looks do not shine.
- Weapon trails: `slash`, `dagger-slash`, `axe-cleave`, `spear-thrust`, `claw-swipe`, `combo`. Surroundings (loops): `torch`, `waterfall`, `fog`, `snow`, `ash`, `portal`. Layers `thrust`, `fall`, `mist`, `portal`; `inward: true` pulls `ring` and `trails` to the middle.
- `create_vfx_skill({ kind, element, name })` makes cast, travel, impact and residue at once (`projectile`, `beam`, `sky`, `nova`). Export the group with `export_game_character_bundle`; in Unity Tools > PredatorPaint > Import Skill makes one prefab: `GetComponent<PredatorSkill_Fireball>().Cast(from, target)`, damage in `onImpact`.
- `check_vfx_quality({ nodeId })` measures an effect, a skill or all effects on a character. Fix `error` lines; `look` lines are hints.
- `feel: { at, shake, stop, light }` says what the game does at the hit. In Unity the component `PredatorEffect_<name>` shakes the main camera, stops time for a moment, lights `lamp` (or calls `onLight`, for a Light2D) and plays `startSound` and `hitSound`; the amounts are yours to tune and survive another import. Effects of their own do it by themselves and are removed at the end; on characters call `Play("effect name")` when the blow lands.
- **3D games:** `export_game_character_bundle({ nodeId, outputDir, space: "3d", characterHeight: 1.8 })` for an effect or a skill. Same menu in Unity. What lies on the ground becomes a flat plane, a swing a plane that never turns edge-on, beams and projectiles a card along their direction, the rest cards that face the camera; `sparks`, `trails` and smoke without outline become particle systems (`particles`: `auto`, `none`, `all`). Turn it with `Instantiate(prefab, place, Quaternion.LookRotation(direction))`; `PredatorFacing_<name>` needs a camera tagged MainCamera or its field `viewer`. A particle system belongs to you after the first import: delete the object to get it new.
- `create_painted_vfx` with `preset: "muzzle-flash"` finds the muzzle by itself in every direction; `at: "off-hand"` is the second gun.
- Edits with `edit_3d_character { machine: ... }`: joints are changed by name, `parts` replaces your own list of parts.

**Into Unity 6.** Copy the folder written by an export into `Assets` and run its menu entry once. Checked in Unity 6000.6.

| Export | Menu | Makes |
| --- | --- | --- |
| `export_game_character_bundle` | Tools > PredatorPaint > Import Game Character | prefab, sprite atlas, clips, attached painted effects as layers, animator, events |
| `export_pixel_spritesheet` | PredatorPaint > Import Pixel Sprite | sliced sheet, clips, prefab, animator, events |
| `export_rig_bundle` | Tools > PredatorPaint > Import 2.5D Rig | prefab of joints, clip, animator (meshes stay stiff) |
| `export_unity_bundle` | Tools > PredatorPaint > Import uGUI Prefab | canvas prefab: images, texts with outline and shadow, buttons with all looks (`PredatorButton`), filling bars (`PredatorBar.Set(35, 100)`), anchors for 21:9, phones and tablets, notch (`PredatorSafeArea`). Needs TMP Essential Resources. Keep all screens in one folder: they share the scripts |
| `export_dungeon_bundle` | Tools > PredatorPaint > Import Dungeon | tiles, props as prefabs, rooms |

The animator has one state for each motion: `SetFloat("DirX", 1)`, `SetFloat("DirY", 0)`, `Play("walk")`; (0, -1) looks towards the camera. Give it only directions that were drawn, else two clips play at once and events come twice. One-shots return to `idle`; `death`, `explode` and `shutdown` stay on their last picture. Hits call `OnHit(string motion)` on scripts of the prefab. `moveSpeed` in `unity_character.json` is the ground speed in units per second. Importing again after changes keeps the prefab, its links and what was added to it. Other engines read `character_clips.json`.

**Drawing styles (`look`).** One design can be drawn as `soft` (hand painted, default), `cel`, `lowpoly`, `anime`, `comic`, `clay`, `flat`, `rendered` (realistic, like pre-rendered isometric RPGs) or `original`. Works in `create_character`, `create_creature`, `create_character_family`, `create_sprite_from_3d`, `preview_character`, `create_portraits` and `create_item_icons`, with `style: 'pixel'` too. `edit_3d_character` with `look` redraws an existing character and its items. Set `manage_art_style` `camera.look` once for the whole game. The dark line belongs to the style unless `outline` is given. `export_character_model` of a lowpoly character writes a real low poly model. Painted effects follow the look of their character or of the art style; dungeon kits are always drawn in the soft look.

In the painted look every material has its own surface texture, drawn for each pixel: folds and threads on cloth, knitting on wool, rings on chain, plates on scales, grain on wood, tufts on fur, brushed and scratched metal, cracked stone. Weapons and creatures have it too; a creature without `material` gets scales, a coat or plain hide by species. It sticks to the body in motion, and details too small for the picture fade out, so a larger `gridSize` (256-384), portraits and icons show more of it. `texture` (0-2, default 1; also in `edit_3d_character`) sets its strength, 0 turns it off. The first picture with a material takes some seconds longer, once, while the graphics card prepares it. When a tunic and chainmail are worn together, the one later in `outfit` is on top. Pixel style, the `cel` look and exported 3D models keep plain surfaces.

`study_reference` (`imagePath`, `box?`, `figure?`, `points?`) cuts a figure out of a picture and returns it with height lines and its colors; `compare_reference` (same picture, plus `design`, `creature`, `machine` or `characterNodeId`, `items?`, `direction?`, `elevation?`, `clip?`, `zoom?`) shows character and picture side by side with both outlines laid over each other and lists what differs. Plain or transparent backgrounds work best. Both run locally and change nothing in the project.

Families (`create_character_family`): by itself it varies `body` (height, build, limbs), `gender`, `skin`, `hair` (with beard), `face`, `clothes` (colors, lengths, sleeves), `wear` and `manner` (pace of walking), as much as `amount` says and except for what `keep` lists. Human skin and hair stay human, other skins change only a little in tone, metal stays metal, skeletons get no hair. What a `role` or `option` sets is never changed by chance. `options` are dealt like cards, so weapons and clothes are spread evenly. The same recipe and `seed` give the same members, also when `count` grows. If one member cannot be drawn, none is added. Rendering takes as long as making the characters one by one with three Blenders at a time; take larger families in parts with `make`. For example 4 armed villagers with 2 clips in 4 directions take about 45 s; one call makes at most 3000 pictures (frames x directions x layers).

Items, wherever `items` are taken (and in `equip_3d_item`, `create_item_icons`): `kind` is one of `sword`, `greatsword`, `dagger`, `katana`, `rapier`, `scimitar`, `cleaver`, `axe`, `greataxe`, `halberd`, `pickaxe`, `mace`, `hammer`, `warhammer`, `club`, `spear`, `trident`, `scythe`, `staff`, `wand`, `torch`, `bow`, `crossbow`, `shield`, `book`, `orb`, `lantern`, or a gun: `pistol`, `revolver`, `smg`, `rifle`, `shotgun`, `sniper`, `blaster`, `launcher`. `tier` gives ready colors, `design` changes the rest: `{ style?, length?, width?, guard?, blade?, tassel?, emblem?, color?, accent?, handle?, gem?, material?, accentMaterial?, handleMaterial?, wear?, glow?, runes? }`. A style or field that the kind does not have is refused with a list of what it has. Grip and hand follow the kind: greatsword, greataxe, warhammer, halberd and scythe are held with both hands, spear and trident like a staff, guns by their grip (`pistol`, `dual`, `rifle`), with the motions `aim`, `shoot`, `burst` and `reload`; set `hold` on a clip to differ. The pose belongs to the character, so swapping a sword for a greataxe with `equip_3d_item` needs `edit_3d_character { hold: "two-hand" }` as well. `shoot` draws a bow, and with a crossbow or wand it aims at arm's length. `glow`, `runes` or `gem` color the weapon trail. `export_character_model` writes the character without items.

Blended clips, wherever clips are taken: `{ name, from, to, fromAt?, toAt?, seconds? }` (passage), `{ name, chain: [2-6 motions] }` (combo, all hits marked), `{ name, legs, upper }` (attack while running or jumping; characters only). `hitStop` (seconds) freezes the picture on each hit, `trail` (`true` or `{ color?, length? }`) draws a streak behind weapon, fist or foot. Names mean other clips of the character or built-in motions.

---

### Story scenes (`create_story_scene`)

Describe one place and any number of camera shots of it. Every shot is drawn like a painting by a background Blender, free and on this computer, and laid on the timeline.

- **`place`**: `time` (day, golden, sunset, dusk, night, storm, dawn), fog, clouds, sun, moon, and either `ground` (colors, hills, paths) or `inside` (a room with window and door).
- **`things`**: a `prop` of the kit, your own `parts` in centimeters, or a `model` file of the game (with `texture` if it does not find its picture). The file is only read. `copies` makes rows. `scatter` fills an area with trees, grass or wheat.
- **`people`**: `characterNodeId`, or a `design` / `creature` / `machine` as in the create tools, or a rigged `model`; with `motion` + `moment` or `pose`, and `face`. A `model` can be the character of the game itself (the file is only read): `texture` another color picture, `without` meshes to leave out (first-person arms), `colors` for single meshes (eyes, lids), `wear` hats and beards on a bone, `shapes` its blend shapes and `bones` jaw, eyes and lids; the last two also per shot in `move` and `act`.
- **`label`** on a `prop` or `parts`: writing on signs, banners and letters, with a font file of the game, a slope (`lean`) or along a `path`.
- **`lights`**: lamps and beams, also fixed to a thing (`on`). `blink` = siren, flash or flicker.
- **`shots`**: `camera.on` + `size` / `side` / `above` frames something by itself; `from` + `at` + `lens` is free. Per shot: `move`, `hide`, `act` (people really move), `travel` (things drive away), `cameraMove`, `blur`, `weather`, `subtitle`, `transition`.

Units are meters: x to the right, y away from the viewer, z up. `turn` 0 looks at the viewer, 90 to the right.

1. `draft: true` (default) shows all shots in one small picture and changes nothing in the project. Correct and repeat.
2. `draft: false` draws in full size and creates a page with a stage frame, one group per shot, keyframes and subtitles.
3. The same `stageNodeId` again adds shots behind, or replaces shots that have the same name; a replaced shot keeps its time.
4. `export_video` gives an MP4, which Unity plays with a VideoPlayer. `outputDir` saves the finished pictures and all layers as PNG.

Limits: `travel` moves one drawn view of the thing, so it does not turn on the way. People in `act` are lit by steady lamps, not by blinking ones, and have a soft shadow under them instead of a long one.

## 2. Upgraded Existing MCP Tools (Backwards-Compatible Enhancements)

| Tool | What Changed in v3.0 |
| --- | --- |
| `get_studio_status` | Now also includes `version: "3.0.0"` and `revision` counter for optimistic concurrency. |
| `batch_upsert_nodes` | Replaced loose `z.record(z.any())` with strict Zod `SceneNodeUpsertZod`; added optional `index` per node for exact Z-order insertion and optional `expectedRevision`. Unknown fields now throw an explicit `ValidationError`. |
| `capture_screenshot` | Added optional `crop: { x, y, width, height }`, `maxSize: number`, `frames: number[]` (renders a multi-frame labeled contact sheet in 1 image!), and `compareWith: string` (renders current + reference + diff heatmap and returns `diffPercent`). Throws if an explicit `targetNodeId` does not exist. |
| `create_ink_drawing` | Added optional `cap: 'round' \| 'butt'` (default `'round'`), `texture: 'solid' \| 'dry' \| 'pencil' \| 'gouache' \| 'paper' \| 'polygon-fill'`, `pressureCurve`, `closedFill`, and `verbose`. |
| `insert_game_preset` | Added `'hud-panel'`, `'wooden-board'`, and `'letter'` presets alongside `'button'`, `'slot'`, `'hp-bar'`, `'crest'`; returns concise summary unless `verbose: true`. |
| `transform_node` | Added optional `pivotX`, `pivotY` (`0..1`), `scaleX`, `scaleY`, `skewX`, `skewY`. Resizing a `path` node now proportionally scales its vector geometry. |
| `delete_nodes` | Added optional `keepKeyframes: boolean` (deletes node keyframes by default when a node is deleted; preserves them when `keepKeyframes: true`). Throws an error if a target `nodeId` does not exist. |
| `configure_timeline` | Raised `totalFrames` cap from `240` to **`14,400`** (10 minutes @ 24fps). Returns a concise `{ fps, totalFrames, currentFrame, loop }` summary instead of dumping all cel stroke arrays. New timelines start completely empty (no sample stick-figure). |
| `save_project` | Uses atomic temp-file + `fsync` + `rename` writes and ZIP + binary `strokes.bin` v3 compression (`13.1 MB` → `0.46 MB` on 20k strokes). Added optional `saveCopy: true` so agents can export snapshots without altering the user's active `project.filePath`. |
| `open_project` | Automatically migrates legacy v1.0 / v2.0 JSON `.ppaint` files and v3.0 ZIP `.ppaint` packages cleanly. |
| `export_asset` | Added optional `includeSubtitles: boolean`. Throws an explicit `Node not found` error instead of silently falling back to another node. Screen Canvas2D and PNG/WebP/SVG exports share the unified `compileSceneToDrawList` pipeline (`0.00%` pixel difference across 12 test scenes). |
| `export_unity_bundle` | Exports multi-stop gradients, per-corner radii, vertical/horizontal text alignment, pre-baked `sprites/<id>.png` for complex effect/brush nodes, and Unity 6 **`Editor/PredatorPaintImporter.cs`** (`Tools -> PredatorPaint -> Import uGUI Prefab`). |
| `export_cutscene_bundle` | Automatically partitions large animations across multiple GPU-safe `<= 4096x4096` sprite sheet atlas pages (`*_spritesheet.png` or `*_spritesheet_p0.png`, `p1.png`, ...). |

---

### `create_ui_kit`: game UI in six drawn styles

Styles: `stone`, `wood`, `gothic`, `hologram`, `cartoon`, `modern`.

| `op` | Needs | Does |
| --- | --- | --- |
| `sheet` | `style` | a new page with every widget once |
| `add` | `style`, `widgets`, `parentId?` | puts widgets into a frame or window, returns the ids of parts and texts |
| `restyle` | `nodeIds`, `style?`, `accent?` | another style, main color or font for finished screens; sizes, words and values stay, parts with a color of their own (a red delete button) keep it |

Widgets: button, round-button, panel, window, slot, bar, tabs, checkbox, switch, slider, tooltip, toast, input, divider, icon, title, text. `input` is only a drawing: it is not a text field in Unity.
Parts are a recipe on the node (`skin`), drawn at the exact size of the node, so they stay sharp when resized. In Unity: `PredatorButton`, `PredatorBar`, `PredatorToggle` (`On`, `onChanged(bool)`, `page` for tabs), `PredatorSlider` (`Value`, `onChanged(float)`). The default fonts are Windows fonts and are not shipped: load one with `load_font` and pass `titleFont` / `bodyFont`.

### `create_ui_screen`: finished game screens

`{ screen, style }` is enough: `main-menu`, `pause`, `hud`, `inventory`, `shop`, `skill-tree`, `dialog`, `settings`, `victory`, `defeat`, `reward` (a chest and what comes out of it), each on a page of its own, 1280 x 720 or `upright: true` for 540 x 960. Default words are Turkish, `language: "en"` for English. Then pass the real content: `title`, `buttons`, `items`, `stats`, `tabs`, `quest`, `boss`, `choices` ...

- **Pictures place themselves.** An item takes `icon` (kit icon), `picture` (layer id or absolute file path) or `model` (3D item as in `create_item_icons`, drawn on the spot). `characterNodeId` draws the portrait of a character of `create_character`; `portrait` takes any layer or file. Empty borders are cut off. 3D pictures need Blender, about 5-10 s.
- **Skill tree:** give each skill `needs: ["name of the skill before"]`; places, lines, locks and lit paths follow from `needs`, `level` and `max`.
- **Settings:** `tabs: [{ name, rows: [{ label, kind: "switch" | "slider" | "choice", on?, value? }] }]`.
- **Background:** `scene` (painted place in the style), `dim`, `none`, or a picture.
- Returns `nodeId`, `idPrefix` and the clickable `parts`. All parts are kit widgets: change them with `patch_nodes`, add with `create_ui_kit` `parentId`, restyle with `op: "restyle"`.

In Unity (`export_unity_bundle`): tabs of the settings show their page, the background covers every display without being squeezed (`componentTag: "cover"`), `dim` stops clicks on the game behind. The arrows of `choice` rows, the tabs of inventory and shop, and buttons need your game code; the minimap is a frame with an icon.

### `check_ui`: what is wrong with a screen

Without arguments it checks every screen of the project. Answer: `pass` (no errors), and per screen a list of `issues` with `code`, `level`, `message` (what is wrong and what helps) and `nodes`, plus a picture on which every finding carries its number (red = error, yellow = warning).

| Check | Codes |
|---|---|
| `text` | `text-overflow`, `text-overlap`, `text-covered`, `overlap` (two controls) |
| `contrast` | `low-contrast`: against the pixels really drawn behind the text. Where the frame is empty, the game shows through, so the text has to stand on black and on white: give it an outline |
| `size` | `small-button`, `small-text`. Buttons 36 px and texts 18 px on a 1080p monitor; 44 and 11 dp on a phone; 48 and 28 px on `tv` |
| `alignment` | `crooked`, `uneven-gaps`, `uneven-size`: small slips only, meant offsets are left alone |
| `safe-area` | `off-screen`, `near-edge`, and on phones `under-notch` |
| `displays` | `collides`, `drifts`, `off-screen` on 16:9, 16:10, 21:9, 4:3 and phones, with the anchors as Unity uses them |

- `target`: `phone` for upright screens, else `desktop`. Pass `phone` for games held sideways and `tv` for consoles.
- `fix: true` repairs sizes and colors of texts and small slips in one undo step, keeps only what makes the screen better, and lists it in `fixed`. Buttons, anchors and overlaps are yours: the message says what to do.
- Closed pages of tabs are checked too (`page`). Turned parts are left out. Texts are measured with the font the studio has: load the font of the game first.

### `create_ui_fx`: a screen that lives

`{ nodeId }` of a screen is enough (`op: "auto"`): the effects follow from its parts and its style, and come back as a row of moments. `op: "add"` with `effects: [{ nodeId, kind, ... }]` for single layers, also of own art; `op: "clear"` with optional `kinds`.

| `kind` | What | In Unity |
|---|---|---|
| `shine` | light runs over the main button every 4 s | `PredatorGlint`, by itself |
| `glow` | breathing border, glints and dust on rare items, in the color of the rarity | `PredatorGlint`, by itself |
| `reveal` | the part comes in: `pop`, `stamp`, `rise`, `unfold`, `fly` (from `fromNodeId`), `chest`, `count` | `PredatorReveal`: `Play()`, `Skip()`, `PredatorReveal.SkipAll(screen)`, `onDone` |
| `melt` | the lost part of a bar waits, then melts; sparks, shake, red beat below 30 % | `PredatorBar.Set(now, max)` |
| `cooldown` | clock, seconds, flash when ready | `PredatorCooldown`: a click uses it, or `Use(5)`; `Ready`, `onUse`, `onReady` |
| `damage` | numbers: hit, crit, heal, miss, on a layer of their own | `PredatorDamageNumbers.ShowAt(enemy.position, 148, PredatorDamageNumbers.Kind.Crit)` |
| `transition` | `fade`, `wipe`, `iris`, `slices`, `burn`, `tiles` over the whole display | `PredatorTransition`: opens by itself; `Go(() => ...)`, `Load("Level 2")` |

- Effects are recipes on the layer (`uiFx`), functions of the timeline. A picture without a frame shows the finished screen; look at moments with `capture_screenshot` `frames`, film with `export_video` (mp4, gif).
- The timeline shows an example (a hit, a used skill). In Unity the game decides.
- Change the look of the damage numbers on the four text layers in "Damage Numbers"; they are hidden in the finished screen.
- Works in the built-in render pipeline and URP. The UXML output has no effects.

## 3. Complete Tool Index (All 54 Tools)

1. `get_studio_status`
2. `begin_batch`
3. `end_batch`
4. `transaction`
5. `get_job_status`
6. `cancel_job`
7. `undo`
8. `redo`
9. `set_workspace_mode`
10. `get_selection`
11. `get_node_tree`
12. `manage_page`
13. `capture_screenshot`
14. `set_reference_image`
15. `get_reference_image`
16. `trace_image_to_vectors`
17. `generate_ai_image`
18. `batch_upsert_nodes`
19. `create_frame`
20. `create_shape`
21. `create_vector_path`
22. `create_ink_drawing`
23. `create_speech_bubble`
24. `boolean_operation`
25. `create_text`
26. `insert_game_preset`
27. `reorder_nodes`
28. `group_nodes`
29. `ungroup`
30. `align`
31. `distribute`
32. `find_nodes`
33. `get_nodes`
34. `patch_nodes`
35. `import_svg`
36. `import_image`
37. `paint_over`
38. `ink_outline`
39. `set_style`
40. `set_auto_layout`
41. `set_nine_slice`
42. `set_interactive_states`
43. `transform_node`
44. `duplicate_nodes`
45. `delete_nodes`
46. `manage_design_tokens`
47. `get_timeline_info`
48. `configure_timeline`
49. `set_keyframes`
50. `get_keyframes`
51. `delete_keyframes`
52. `set_ik`
53. `create_emitter`
54. `set_procedural_motion`
55. `add_audio_track`
56. `set_sequence`
57. `load_font`
58. `manage_cel_layer`
59. `draw_cel_strokes`
60. `set_camera_keyframe`
61. `set_node_keyframe`
62. `manage_story_shot`
63. `save_project`
64. `open_project`
65. `export_asset`
66. `export_frames`
67. `export_layers`
68. `export_video`
69. `export_unity_bundle`
70. `export_cutscene_bundle`

*(Total: **70 registered MCP tools** + `predatorpaint://schema` resource!)*
