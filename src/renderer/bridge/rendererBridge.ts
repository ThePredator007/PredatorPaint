import { BridgeRequest, BridgeResponse, PredatorProject, SceneNode } from '@shared/types/scene';
import { makeId, useEditorStore } from '../store/editorStore';
import { exportNodeToSvg } from '../export/svgExporter';
import { renderNodeToRasterDataUrl } from '../export/rasterExporter';
import { exportNodeToWebHtmlCss } from '../export/webCssExporter';
import { exportNodeToUnityBundle, unityBundleFiles } from '../export/unityExporter';
import { exportTimelineToSpriteSheetBundle } from '../export/animationExporter';
import { exportStageAsLayeredBundle } from '../export/layeredExporter';
import { vectorizeImageDataUrl } from '../engine/imageVectorizer';
import { BooleanOperationType } from '../engine/booleanEngine';
import { parseSvgToSceneNodes } from '../engine/svgImporter';
import {
  collectInkableLeafNodes,
  extractVisibleInkOutlinesFromIdBuffer,
  generateHertzmannPaintStrokesWithMeta,
} from '../engine/painterlyEngine';
import { bakeEvaluatedKeyframes, compileSceneToDrawList, computeWorldMatricesAtFrame } from '../engine/sceneDrawList';
import { buildSkeletonTemplate } from '../engine/rigEngine';
import { buildSkinnedGridMesh } from '../engine/meshEngine';
import {
  analyzeOpaqueJointAnchors,
  extractConnectedSpriteParts,
  loadImageToRgbaBuffer,
  removeBackgroundChromaKey,
  rgbaBufferToPngDataUrl,
} from '../engine/spriteExtractor';
import { exportRigBundle } from '../export/rigExporter';
import { sliceAndStabilizeSpriteSheet } from '../engine/spriteSheetEngine';
import { withWornItems } from '../export/wornItems';
import { buildGameCharacterBundle, buildPlayablePreviewHtml, buildVfx3dBundle, buildVfxSkillBundle, skillStages, Vfx3dOptions } from '../export/gameCharacterExporter';
import { segmentHumanoidImageToLimbs } from '../engine/autoRigHuman';
import {
  generateBiomechanicalClip,
  resolveBoneMapFromPrefix,
  SkeletalClipType,
  SkeletalStyle,
} from '../engine/skeletalMotionEngine';
import { buildSkeletalPlayableHtml } from '../export/skeletalPlayableExporter';
import {
  DungeonBiome,
  generateDungeonTileset,
  generateRpgEquipmentSprite,
  remapPixelSpriteToTier,
  RpgEquipmentKind,
  RpgTier,
} from '../engine/rpgAssetEngine';
import { renderDrawNodeToCanvas2D } from '../engine/canvas2dRenderer';
import { encodeCanvasToFastPngDataUrl } from '../export/fastPngEncoder';
import { computeContactSheetLayout } from '../export/contactSheetLayout';
import {
  formatBatchIdsResponse,
  formatImportSvgResponse,
  summarizeSceneNode,
  validateSceneNodePatch,
} from '@shared/nodeValidation';
import { studioJobManager } from './jobManager';
import {
  ALL_8_DIRECTIONS,
  applyAsciiGridPatch,
  applyPixelOutline,
  autoShadePixels,
  decodePixelGridRle,
  deorphanPixels,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelRect,
  encodePixelGridRle,
  findOrAddPaletteColor,
  flipPixelGridHorizontal,
  floodFillPixels,
  FOUR_DIRECTIONS,
  PIXEL_PALETTES,
  pixelGridToRgba,
  serializeGridToAscii,
  setPixel,
} from '../engine/pixelEngine';
import {
  addCharacterClips,
  generatePixelCharacterSprite,
  hasCharacterRecipe,
  PixelCharacterRecipe,
  resizeForCanvasPad,
  resolveDirections,
} from '../engine/pixelCharacterGenerator';
import { generatePixelVfxSprite, PixelVfxPreset, PixelVfxElement } from '../engine/pixelVfxGenerator';
import { pixelizeImageDataUrl } from '../engine/pixelizerEngine';
import { runUiCheck } from './uiCheckCommands';
import { runUiFx } from './uiFxCommands';
import { runUiKit, runUiScreen } from './uiKitCommands';
import { cutRenderFrame, pixelSpriteFromRender, RenderedItem, RenderManifest, RgbaImage } from '../engine/renderedSprites';
import { checkPixelSpriteQuality } from '../engine/pixelQuality';
import { dungeonManifest, safeName, UNITY_RUNTIME, unityDungeonImporter } from '../export/dungeonExporter';
import { layOutShots, type LaidShot, type StoryLayer, type StoryShotPlan } from '../engine/storyScene';
import { drawRoom, layoutRoom, padSheet, Picture } from '../engine/dungeonKit';
import { isDirectional, moveLayers, PAINTED_VFX_PRESETS, presetRecipe, vfxUnit, renderPaintedVfx, VFX_ELEMENTS, VfxElement } from '../engine/paintedVfx';
import { skillRecipe, SkillKind } from '../engine/vfxSkill';
import { checkPaintedVfx } from '../engine/vfxQuality';
import { composePaintedVfxFromPrompt } from './vfxCommands';
import { checkNodeStyle, condensePalette, paletteAdvice, resolvePalette, snapSpriteToPalette, styleDefaults, stylePrompt } from '../engine/artStyle';
import { buildEquipmentLayer, builtInItemSpec, customItemSpec, equipmentLayerBox, removeBuiltInWeapon } from '../engine/pixelEquipment';
import {
  buildDirectionSheetPrompt,
  PixelAiProvider,
  planDirectionSheet,
  resolvePixelAiProvider,
  sliceDirectionSheet,
} from '../engine/aiDirectionSheet';
import { buildPixelSpriteSheetBundle } from '../export/pixelExporter';
import { ArtStyle, NodeKeyframe, SpriteClipEvent, DungeonKitData, DungeonRoomData, EquipmentSlot, PaintedVfxLayer, PaintedVfxRecipe, PixelDirection, PixelEquipmentSpec, PixelSpriteData } from '@shared/types/scene';

/** The single pictures of an acting person. */
async function cutSheet(url: string, { columns, count, box: [, , w, h] }: NonNullable<StoryLayer['sheet']>): Promise<string[]> {
  const img = await loadImageFromDataUrl(url);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return Array.from({ length: count }, (_, i) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, -(i % columns) * w, -Math.floor(i / columns) * h);
    return canvas.toDataURL('image/png');
  });
}

async function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image data URL'));
    img.src = dataUrl;
  });
}

const BYPASS_MUTEX_ACTIONS = new Set<string>(['get_job_status', 'cancel_job', 'get_studio_status']);
const READ_ONLY_ACTIONS = new Set<string>([
  'get_job_status',
  'get_studio_status',
  'get_selection',
  'get_node_tree',
  'get_nodes',
  'find_nodes',
  'get_reference_image',
  'get_keyframes',
  'get_timeline_info',
  'capture_screenshot',
  'compare_screen_vs_export',
  'analyze_joint_anchors',
  'check_pixel_quality',
  'check_vfx_quality',
]);

/** Short quality verdict attached to generator results; check_pixel_quality returns the details. */
function summarizeQuality(sprite: PixelSpriteData, animation?: string) {
  const { pass, score, issues } = checkPixelSpriteQuality(sprite, animation ? { animations: [animation] } : {});
  return { pass, score, issues: issues.slice(0, 6).map((i) => `${i.severity}: ${[i.check, i.animation, i.directions?.join(',')].filter(Boolean).join('/')} - ${i.message}`), issueCount: issues.length };
}

/** These replace or restore whole scenes, so they must not recolor what they load. */
const STYLE_EXEMPT_ACTIONS = new Set<string>(['undo', 'redo', 'open_project', 'new_project', 'transaction', 'manage_art_style']);

/** Moves every pixel sprite the action just touched to the locked palette. */
function enforcePalette(action: string, before: Record<string, SceneNode>): string[] {
  if (READ_ONLY_ACTIONS.has(action) || STYLE_EXEMPT_ACTIONS.has(action)) return [];
  const store = useEditorStore.getState();
  const locked = store.project.artStyle?.palette;
  // Clips added after the lock was removed still have to match the clips drawn under it.
  const redraws = action === 'animate_pixel_character' || action === 'rotate_pixel_character';
  const changed: string[] = [];
  for (const node of Object.values(store.project.nodes)) {
    if (!node.pixelSprite || before[node.id]?.pixelSprite === node.pixelSprite) continue;
    const palette = locked ?? (redraws ? node.pixelSprite.styleLocks?.at(-1) : undefined);
    if (!palette) continue;
    const pixelSprite = snapSpriteToPalette(node.pixelSprite, palette);
    if (pixelSprite === node.pixelSprite) continue;
    store.updateNode(node.id, { pixelSprite }, false);
    changed.push(node.id);
  }
  return changed;
}

function checkVfxLayers(layers: PaintedVfxLayer[]) {
  if (!layers.length) throw new Error('An effect needs at least one layer.');
  const names = layers.map((l) => l.name);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`Layer names must be unique: "${twice}" is used twice.`);
}

/** Renders a recipe into sprite clips, placed so that its ground point stays where it belongs. */
/** Tip or muzzle of what a character holds in a clip, in sprite pixels. */
function weaponTip(character: SceneNode, slot: string, clip: string) {
  const { nodes } = useEditorStore.getState().project;
  return character.childIds.map((id) => nodes[id]?.spriteClips?.equipment3d).find((e) => e?.slot === slot)?.tips?.[clip]
    // Machines carry their guns themselves: the first is at the main hand, the second at the off hand.
    ?? character.spriteClips?.render3d?.timing?.[clip]?.muzzles?.[slot === 'off-hand' ? 1 : 0];
}

/** Draws the effects at the tip of an item again after that item changed. */
function followWeapon(characterId: string): string[] {
  const store = useEditorStore.getState();
  const character = store.project.nodes[characterId];
  const warnings: string[] = [];
  for (const id of character?.childIds ?? []) {
    const child = store.project.nodes[id];
    const recipe = child?.spriteClips?.paintedVfx;
    if (!recipe?.at) continue;
    try {
      const made = buildPaintedVfx({ ...recipe }, character);
      const before = Object.values(child.spriteClips!.clips).flatMap((c) => c.frames.map((f) => f.assetId));
      store.updateNode(id, { spriteClips: made.spriteClips });
      dropUnusedAssets(before);
    } catch (err) {
      warnings.push(`Effect "${child.name}" no longer fits the character: ${err instanceof Error ? err.message : err}`);
    }
  }
  return warnings;
}

function buildPaintedVfx(given: PaintedVfxRecipe, character?: SceneNode) {
  const recipe = { ...given }; // recipes that are already in the project are frozen
  const store = useEditorStore.getState();
  const ALL: PixelDirection[] = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];
  const source = character?.spriteClips?.render3d;
  let names = recipe.directions === 8 ? ALL : recipe.directions === 4 ? FOUR_DIRECTIONS : (['S'] as PixelDirection[]);
  if (character) {
    names = ALL.filter((d) => character.spriteClips?.clips[`${recipe.clip}_${d}`]);
    if (!source || !names.length) {
      const have = [...new Set(Object.keys(character.spriteClips?.clips ?? {}).map((n) => n.replace(/_[A-Z]+$/, '')))];
      throw new Error(`"${character.name}" has no painted clip "${recipe.clip}". Available: ${have.join(', ') || 'none'}`);
    }
  }
  let placed = recipe;
  if (character && recipe.at) {
    const tip = weaponTip(character, recipe.at, recipe.clip!);
    if (!tip) throw new Error(`"${character.name}" holds nothing in the ${recipe.at} whose tip is known. Equip it with equip_3d_item, give a machine a gun, or leave out at.`);
    placed = { ...recipe, layers: moveLayers(recipe.layers, tip, vfxUnit(recipe.gridSize, recipe.elevation)) };
  }
  const turns = isDirectional(placed.layers.filter((l) => !l.hidden));
  const art = renderPaintedVfx(placed, turns ? names : [names[0]]);
  recipe.width = art.width;
  const label = recipe.clip ?? 'effect';
  const store1 = (data: Uint8ClampedArray, name: string) =>
    store.upsertImageAsset({ name, mimeType: 'image/png', dataUrl: rgbaBufferToPngDataUrl({ width: art.width, height: art.height, data }) }).assetId;
  const ids = Object.fromEntries(
    Object.entries(art.frames).map(([d, frames]) => [d, frames!.map((f, i) => store1(f, `${label}_${d}_${i}.png`))])
  );
  const warnings = [...art.warnings];
  const wait = Math.round((recipe.delay ?? 0) * recipe.fps);
  const clips: NonNullable<SceneNode['spriteClips']>['clips'] = {};
  let blank = '';
  const empty = (ticks: number) => {
    blank ||= store1(new Uint8ClampedArray(art.width * art.height * 4), `${label}_blank.png`);
    return { assetId: blank, durationFrames: ticks, events: [] };
  };
  for (const d of names) {
    const name = character || names.length > 1 ? `${label}_${d}` : label;
    const frames = (ids[d] ?? ids[names[0]]).map((assetId) => ({ assetId, durationFrames: 1, events: [] as never[] }));
    const all = [...(wait > 0 ? [empty(wait)] : []), ...frames];
    let loop = recipe.loop;
    const host = character?.spriteClips?.clips[name];
    if (host && host.loop && !recipe.loop) {
      // A one-shot effect on a looping clip repeats with every round of that clip.
      const seconds = host.frames.reduce((n, f) => n + Math.max(1, Math.round(f.durationFrames || 1)), 0) / host.fps;
      const rest = Math.round(seconds * recipe.fps) - wait - frames.length;
      loop = true;
      if (rest > 0) all.push(empty(rest));
      else if (rest < 0 && !warnings.length) warnings.push(`The effect is longer than one round of "${recipe.clip}" (${seconds.toFixed(2)} s) and drifts out of step. Use fewer frames or a higher fps.`);
    }
    clips[name] = { name, fps: recipe.fps, loop, frames: all };
  }
  const active = character?.spriteClips?.activeClip;
  const spriteClips: NonNullable<SceneNode['spriteClips']> = {
    activeClip: active && clips[active] ? active : Object.keys(clips)[0],
    clips,
    pixelsPerUnit: recipe.gridSize,
    paintedVfx: recipe,
    ...(character ? { followsParent: true } : {}),
    ...(character && recipe.behind ? { behindParent: true } : {}),
  };
  return { art, spriteClips, turns, warnings, clipNames: Object.keys(clips) };
}

/** Removes images of an effect that nothing uses any more after it was drawn again. */
function dropUnusedAssets(ids: string[]) {
  useEditorStore.setState((s) => {
    const used = new Set<string>();
    for (const n of Object.values(s.project.nodes)) {
      if (n.assetId) used.add(n.assetId);
      for (const c of Object.values(n.spriteClips?.clips ?? {})) for (const f of c.frames) used.add(f.assetId);
      for (const a of Object.values(n.slotAttachments ?? {})) used.add(a);
      for (const sheet of n.dungeonKit?.sheets ?? []) {
        used.add(sheet.assetId);
        if (sheet.normalAssetId) used.add(sheet.normalAssetId);
      }
      for (const f of n.dungeonKit?.flame?.frames ?? []) used.add(f);
    }
    const gone = new Set(ids.filter((id) => !used.has(id)));
    if (!gone.size || !s.project.assets) return s;
    return { project: { ...s.project, assets: Object.fromEntries(Object.entries(s.project.assets).filter(([id]) => !gone.has(id))) } };
  });
}

const assetPicture = async (assetId: string): Promise<Picture> => {
  const asset = useEditorStore.getState().project.assets?.[assetId];
  if (!asset) throw new Error(`Image ${assetId} of the dungeon kit is missing.`);
  return loadImageToRgbaBuffer(asset.dataUrl);
};

function findDungeonKit(id?: unknown): SceneNode & { dungeonKit: DungeonKitData } {
  const nodes = Object.values(useEditorStore.getState().project.nodes).filter((n) => n.dungeonKit);
  const kit = id ? nodes.find((n) => n.id === id) : nodes.length === 1 ? nodes[0] : undefined;
  if (kit) return kit as SceneNode & { dungeonKit: DungeonKitData };
  const list = nodes.map((n) => `${n.id} (${n.dungeonKit!.name})`).join(', ');
  throw new Error(nodes.length ? `${id ? `No dungeon kit "${id}".` : 'Give kitId.'} Kits: ${list}` : 'There is no dungeon kit yet. Make one with create_dungeon_kit.');
}

/** Draws a room, or draws it again in place. Everything that can fail happens before the scene changes. */
async function buildDungeonRoom(
  data: Omit<DungeonRoomData, 'parts'>,
  make: { id?: string; name?: string; x?: number; y?: number; parentId?: string | null },
  old?: SceneNode
) {
  const store = useEditorStore.getState();
  const kitNode = findDungeonKit(data.kitId);
  const kit = kitNode.dungeonKit;
  const layout = layoutRoom(kit, data);
  const roomId = old?.id ?? make.id ?? `room_${Date.now().toString(36)}`;
  if (!old && store.project.nodes[roomId]) throw new Error(`Node id already exists: ${roomId}`);
  for (const p of data.placed) {
    if (!store.project.nodes[p.nodeId]) throw new Error(`Node not found: ${p.nodeId}`);
    let up: string | null | undefined = roomId;
    while (up) {
      if (up === p.nodeId) throw new Error(`${p.nodeId} contains the room and cannot stand in it.`);
      up = store.project.nodes[up]?.parentId;
    }
  }
  const sheets = Object.fromEntries(await Promise.all(kit.sheets.map(async (s) => [s.name, await assetPicture(s.assetId)] as const)));
  const art = drawRoom(kit, layout, sheets);
  const { tileWidth: W, tileHeight: H } = kit;
  const s = data.scale;
  const image = (pic: Picture, name: string) => store.upsertImageAsset({ name, mimeType: 'image/png', dataUrl: rgbaBufferToPngDataUrl(pic) }).assetId;
  const box = (x: number, y: number, width: number, height: number) => ({ x: x * s, y: y * s, width: width * s, height: height * s });
  const propArt = new Map<string, string>();
  for (const name of new Set(layout.props.map((p) => p.name))) {
    const p = kit.props.find((k) => k.name === name)!;
    const pic = { width: p.width, height: p.height, data: new Uint8ClampedArray(p.width * p.height * 4) };
    for (let y = 0; y < p.height; y++) {
      const from = ((p.y + y) * sheets.props.width + p.x) * 4;
      pic.data.set(sheets.props.data.subarray(from, from + p.width * 4), y * p.width * 4);
    }
    propArt.set(name, image(pic, `prop_${name}.png`));
  }

  // order = how far down the thing stands, in map rows
  type Part = { order: number; node: Partial<SceneNode> & Pick<SceneNode, 'type' | 'id' | 'name'>; flame?: Partial<SceneNode> & Pick<SceneNode, 'type' | 'id' | 'name'> };
  const plain = { fills: [], strokes: [] };
  const parts: Part[] = [
    { order: -2, node: { id: `${roomId}-floor`, type: 'image', name: 'Floor', assetId: image(art.ground, 'room_floor.png'), ...box(0, 0, art.width, art.height), ...plain } },
    ...art.strips.map((strip) => ({
      order: strip.row + 1,
      node: {
        id: `${roomId}-wall-${strip.row}`,
        type: 'image' as const,
        name: `Wall row ${strip.row}`,
        assetId: image(strip.picture, `room_wall_${strip.row}.png`),
        ...box(strip.x, strip.y, strip.picture.width, strip.picture.height),
        ...plain,
      },
    })),
    ...layout.props.map((p, i): Part => {
      const k = kit.props.find((q) => q.name === p.name)!;
      const id = `${roomId}-${p.name}-${p.cx}-${p.cy}`;
      const rect = box(p.x * W - k.width / 2, kit.wallRise + p.y * H - k.height + k.foot, k.width, k.height);
      const order = p.layer === 'flat' ? -1 : p.layer === 'wall' ? p.y + 0.001 : k.door ? p.cy + 1.0005 : p.y;
      const node = { id, type: 'image' as const, name: p.name, assetId: propArt.get(p.name)!, pivotX: 0.5, pivotY: 1 - k.foot / k.height, ...rect, ...plain };
      if (!k.flame || !kit.flame || !data.flames) return { order, node };
      const f = kit.flame;
      const size = s * (k.flameScale ?? 1);
      const e = (kit.elevation * Math.PI) / 180;
      const rise = (k.flame[1] * Math.sin(e) + k.flame[2] * Math.cos(e)) * kit.gridSize;
      const turned = f.frames.map((_, n) => f.frames[(n + i * 5) % f.frames.length]); // not all in step
      const flame = {
        id: `${id}-flame`,
        type: 'slot' as const,
        name: 'flame',
        x: (k.width / 2 + k.flame[0] * kit.gridSize) * s - f.pivotX * f.width * size,
        y: (k.height - k.foot - rise) * s - f.pivotY * f.height * size,
        width: f.width * size,
        height: f.height * size,
        pivotX: f.pivotX,
        pivotY: f.pivotY,
        spriteClips: { activeClip: 'effect', clips: { effect: { name: 'effect', fps: f.fps, loop: true, frames: turned.map((assetId) => ({ assetId, durationFrames: 1, events: [] })) } }, pixelsPerUnit: kit.gridSize },
        ...plain,
      };
      return { order, node, flame };
    }),
  ];

  store.beginBatch();
  try {
    const kept = new Set(data.placed.map((p) => p.nodeId));
    const oldParts = (old?.dungeonRoom?.parts ?? []).filter((id) => useEditorStore.getState().project.nodes[id]);
    const oldAssets = oldParts.flatMap((id) => store.project.nodes[id]?.assetId ?? []);
    if (oldParts.length) store.deleteNodes(oldParts, { keepKeyframes: true });
    const frame = {
      width: art.width * s,
      height: art.height * s,
      dungeonRoom: { ...data, kitId: kitNode.id, parts: parts.map((p) => p.node.id) },
    };
    if (old) store.updateNode(roomId, frame);
    else {
      store.createNode({
        type: 'frame',
        id: roomId,
        name: make.name ?? 'Dungeon room',
        parentId: make.parentId ?? null,
        x: make.x ?? 80,
        y: make.y ?? 80,
        fills: [{ type: 'solid', color: '#100d16', opacity: 1, visible: true } as never],
        strokes: [],
        clipContent: false,
        ...frame,
      });
    }
    for (const p of parts) {
      store.createNode({ ...p.node, parentId: roomId });
      if (p.flame) store.createNode({ ...p.flame, parentId: p.node.id });
    }
    const order = new Map(parts.map((p) => [p.node.id, p.order]));
    useEditorStore.setState((state) => {
      const nodes = { ...state.project.nodes };
      const pages = state.project.pages.map((page) => ({ ...page, rootIds: page.rootIds.filter((id) => !kept.has(id)) }));
      for (const p of data.placed) {
        const n = nodes[p.nodeId];
        if (n.parentId && nodes[n.parentId]) nodes[n.parentId] = { ...nodes[n.parentId], childIds: nodes[n.parentId].childIds.filter((id) => id !== n.id) };
        const size = n.spriteClips?.render3d ? (n.spriteClips.render3d.gridWidth * s) / n.width : 1;
        const width = n.width * size;
        const height = n.height * size;
        nodes[n.id] = {
          ...n,
          parentId: roomId,
          width,
          height,
          x: (p.x + 0.5) * W * s - (n.pivotX ?? 0.5) * width,
          y: (kit.wallRise + (p.y + 0.5) * H) * s - (n.pivotY ?? 1) * height,
        };
        // Items and effects worn by a painted character are its children and grow with it.
        if (size !== 1) {
          for (const id of n.childIds) {
            const k = nodes[id];
            if (k) nodes[id] = { ...k, x: k.x * size, y: k.y * size, width: k.width * size, height: k.height * size };
          }
        }
        order.set(n.id, p.y + 0.5);
      }
      const room = nodes[roomId];
      const childIds = [...new Set([...room.childIds, ...kept])];
      // Nodes added by hand stay on top.
      nodes[roomId] = { ...room, childIds: childIds.sort((a, b) => (order.get(a) ?? 1e6) - (order.get(b) ?? 1e6)) };
      return { project: { ...state.project, nodes, pages, revision: (state.project.revision ?? 1) + 1 } };
    });
    dropUnusedAssets(oldAssets);
  } finally {
    store.endBatch();
  }
  const count: Record<string, number> = {};
  for (const p of layout.props) count[p.name] = (count[p.name] ?? 0) + 1;
  return {
    nodeId: roomId,
    kitId: kitNode.id,
    columns: layout.columns,
    rows: layout.rows,
    width: art.width * s,
    height: art.height * s,
    props: count,
    markers: layout.markers,
    colliders: layout.colliders.length,
    warnings: layout.warnings,
    revision: useEditorStore.getState().project.revision,
  };
}

/** Colors of a pixel sprite, painted sprite or image node. */
async function collectNodeColors(node: SceneNode): Promise<string[]> {
  if (node.pixelSprite) return node.pixelSprite.palette;
  const assets = useEditorStore.getState().project.assets;
  const frame = Object.values(node.spriteClips?.clips ?? {})[0]?.frames[0];
  const url = node.imageUrl ?? assets?.[node.assetId ?? frame?.assetId ?? '']?.dataUrl;
  if (!url) throw new Error(`Node ${node.id} has no colors to read. Use a sprite or image node.`);
  return collectImageColors(url);
}

async function collectImageColors(url: string): Promise<string[]> {
  const { width, height, data } = await loadImageToRgbaBuffer(url);
  const hist = new Map<number, number>();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 60000)));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 200) continue;
      const key = ((data[i] & 0xf0) << 16) | ((data[i + 1] & 0xf0) << 8) | (data[i + 2] & 0xf0);
      hist.set(key, (hist.get(key) ?? 0) + 1);
    }
  }
  const total = [...hist.values()].reduce((a, b) => a + b, 0);
  // Single stray pixels and compression noise are not part of the design.
  return [...hist].filter(([, n]) => n >= total * 0.0005).map(([k]) => `#${(k + 0x080808).toString(16).padStart(6, '0')}`);
}

/** Swaps the art of a rendered character and keeps its place, size, layers and attached effects. */
function redrawCharacter(node: SceneNode, art: Partial<SceneNode>, body: RenderManifest): string[] {
  const store = useEditorStore.getState();
  const old = node.pixelSprite?.render3d ?? node.spriteClips?.render3d;
  if (!old) throw new Error(`Node ${node.id} was not rendered from 3D.`);
  const warnings: string[] = [];
  const scale = node.width / old.gridWidth;
  const width = body.gridWidth * scale;
  const height = body.gridHeight * scale;
  const dx = (art.pivotX ?? 0.5) * width - (node.pivotX ?? 0.5) * node.width;
  const dy = (art.pivotY ?? 0.5) * height - (node.pivotY ?? 0.5) * node.height;
  const oldAssets = Object.values(node.spriteClips?.clips ?? {}).flatMap((c) => c.frames.map((f) => f.assetId));
  if (art.spriteClips && node.spriteClips) {
    const shown = node.spriteClips.activeClip;
    art.spriteClips = { ...node.spriteClips, ...art.spriteClips, ...(art.spriteClips.clips[shown] ? { activeClip: shown } : {}) };
  }
  if (art.pixelSprite && node.pixelSprite) {
    const { activeAnimation, activeDirection } = node.pixelSprite;
    if (art.pixelSprite.animations[activeAnimation]) art.pixelSprite.activeAnimation = activeAnimation;
    if (art.pixelSprite.directions.includes(activeDirection)) art.pixelSprite.activeDirection = activeDirection;
  }
  store.updateNode(node.id, { ...art, x: node.x - dx, y: node.y - dy, width, height });
  dropUnusedAssets(oldAssets);
  refreshEquipmentLayers(node.id);
  for (const id of node.childIds) {
    const child = useEditorStore.getState().project.nodes[id];
    if (!child || child.pixelSprite?.equipment || child.pixelSprite?.equipment3d || child.spriteClips?.equipment3d) continue;
    store.updateNode(id, { x: child.x + dx, y: child.y + dy });
    const recipe = child.spriteClips?.paintedVfx;
    if (!recipe?.clip) continue;
    try {
      // The clip may have more frames or another speed now, so the effect is timed again.
      const wearer = useEditorStore.getState().project.nodes[node.id];
      // An effect follows the style of its character when that changes.
      const now = wearer.spriteClips?.render3d?.job.look;
      const made = buildPaintedVfx(now === old.job.look ? recipe : { ...recipe, look: now }, wearer);
      const before = Object.values(child.spriteClips!.clips).flatMap((c) => c.frames.map((f) => f.assetId));
      store.updateNode(id, { spriteClips: made.spriteClips });
      dropUnusedAssets(before);
    } catch (err) {
      warnings.push(`Effect "${child.name}" no longer fits the character: ${err instanceof Error ? err.message : err}`);
    }
  }
  return warnings;
}

/** Rebuilds every equipment layer of a character after its clips, directions or canvas changed. */
function refreshEquipmentLayers(characterId: string): string[] {
  const store = useEditorStore.getState();
  const node = store.project.nodes[characterId];
  if (!node?.pixelSprite) return [];
  const refreshed: string[] = [];
  for (const id of node.childIds) {
    const spec = store.project.nodes[id]?.pixelSprite?.equipment;
    if (!spec) continue;
    const layer = buildEquipmentLayer(node.pixelSprite, spec);
    store.updateNode(id, { pixelSprite: layer, ...equipmentLayerBox(node, node.pixelSprite, layer) });
    refreshed.push(id);
  }
  return refreshed;
}

export function attachRendererBridge() {
  if (!window.predatorDesktop) return () => {};

  const unsubscribeClients = window.predatorDesktop.onMcpClientsChanged((count) => {
    useEditorStore.getState().setMcpClients(count);
  });

  let bridgeMutex: Promise<void> = Promise.resolve();

  const runBridgeAction = async (action: string, rawPayload: Record<string, any>): Promise<unknown> => {
    const store = useEditorStore.getState();
    const artStyle = store.project.artStyle;
    const nodesBefore = store.project.nodes;
    const given = Object.fromEntries(Object.entries(rawPayload ?? {}).filter(([, v]) => v !== undefined));
    const p: Record<string, any> = { ...styleDefaults(action, artStyle), ...given };
    const payload = p;

    if (p.expectedRevision !== undefined && !READ_ONLY_ACTIONS.has(action)) {
      const currentRev = store.project.revision ?? 1;
      if (Number(p.expectedRevision) !== currentRev) {
        throw new Error(
          `RevisionConflictError: expectedRevision=${p.expectedRevision} does not match current project revision=${currentRev}`
        );
      }
    }

    let result: unknown;
    switch (action) {
        case 'begin_batch': {
          store.beginBatch();
          result = { batchDepth: useEditorStore.getState().batchDepth, revision: useEditorStore.getState().project.revision };
          break;
        }

        case 'end_batch': {
          store.endBatch();
          result = { batchDepth: useEditorStore.getState().batchDepth, revision: useEditorStore.getState().project.revision };
          break;
        }

        case 'get_job_status': {
          if (p.jobId) {
            const job = studioJobManager.getJob(p.jobId);
            if (!job) throw new Error(`Job not found: ${p.jobId}`);
            result = job;
          } else {
            result = studioJobManager.listJobs();
          }
          break;
        }

        case 'cancel_job': {
          const ok = studioJobManager.cancelJob(p.jobId);
          if (!ok) throw new Error(`Job not found: ${p.jobId}`);
          result = { canceled: p.jobId };
          break;
        }

        case 'benchmark_stage3_canvas': {
          const st = useEditorStore.getState();
          st.newProject('Live 20k Canvas Benchmark');
          const tl = st.ensureTimeline();
          st.updateTimelineConfig({ totalFrames: 48, fps: 24 });

          const nodesList: any[] = [
            { id: 'bench-stage', name: '1080p Stage', type: 'frame', x: 0, y: 0, width: 1920, height: 1080 },
          ];
          for (let i = 1; i < 400; i++) {
            nodesList.push({
              id: `bnode-${i}`,
              name: `Prop ${i}`,
              type: 'rectangle',
              parentId: 'bench-stage',
              x: (i * 29) % 1820,
              y: (i * 19) % 990,
              width: 52,
              height: 52,
            });
          }
          useEditorStore.getState().batchUpsertNodes(nodesList);

          const strokes: any[] = [];
          for (let s = 0; s < 20000; s++) {
            strokes.push({
              id: `bst-${s}`,
              color: '#38bdf8',
              width: 3.5,
              opacity: 0.85,
              points: [
                { x: (s * 11) % 1880, y: (s * 7) % 1040, pressure: 1 },
                { x: ((s * 11) % 1880) + 16, y: ((s * 7) % 1040) + 10, pressure: 0.8 },
                { x: ((s * 11) % 1880) + 30, y: ((s * 7) % 1040) + 2, pressure: 0.5 },
              ],
            });
          }
          useEditorStore.getState().updateCelLayer(tl.celLayers[0].id, { holdPreviousCel: true });
          useEditorStore.getState().addBrushStrokesToCel(strokes, 0);

          const proj = useEditorStore.getState().project;
          const stageNode = proj.nodes['bench-stage'];

          // Warm bitmap cache on initial frame, then measure full 1920x1080 PNG export (render + PNG encode)!
          await renderNodeToRasterDataUrl(stageNode, proj, 'png', 1, '#070a12', { animationFrame: 0 });

          const tExport0 = performance.now();
          const pngDataUrl = await renderNodeToRasterDataUrl(stageNode, proj, 'png', 1, '#070a12', { animationFrame: 1 });
          const export1080pMs = Number((performance.now() - tExport0).toFixed(2));
          if (!pngDataUrl.startsWith('data:image/png;base64,')) throw new Error('Invalid PNG output');

          // Measure 30 consecutive viewport frame renders (with moving node keyframe!)
          useEditorStore.getState().setKeyframesBatch({
            'bnode-1': [
              { frame: 0, x: 100, y: 100 },
              { frame: 30, x: 900, y: 600, rotation: 90 },
            ],
          });
          const { compileSceneToDrawList } = await import('../engine/sceneDrawList');
          const { renderDrawListToCanvas2D } = await import('../engine/canvas2dRenderer');
          const latestProj = useEditorStore.getState().project;
          const vpCanvas = document.createElement('canvas');
          vpCanvas.width = 1920;
          vpCanvas.height = 1080;
          const vpCtx = vpCanvas.getContext('2d')!;

          const tPlay0 = performance.now();
          const framesRendered = 30;
          for (let f = 0; f < framesRendered; f++) {
            const dl = compileSceneToDrawList(latestProj.nodes['bench-stage'], latestProj, {
              animationFrame: f,
              bakeCamera: true,
            });
            vpCtx.clearRect(0, 0, 1920, 1080);
            renderDrawListToCanvas2D(vpCtx, dl, 1);
          }
          const playTotalMs = performance.now() - tPlay0;
          const measuredFps = Number(((framesRendered * 1000) / Math.max(1, playTotalMs)).toFixed(1));

          result = { export1080pMs, measuredFps, totalNodes: 400, totalStrokes: 20000 };
          break;
        }

        case 'get_studio_status': {
          result = {
            version: store.project.version,
            revision: store.project.revision ?? 1,
            projectName: store.project.name,
            filePath: store.project.filePath ?? null,
            workspaceMode: store.workspaceMode,
            activePageId: store.project.activePageId,
            pages: store.project.pages.map((pg) => ({
              id: pg.id,
              name: pg.name,
              rootIds: pg.rootIds,
              hasTimeline: Boolean(pg.timeline),
              hasReference: Boolean(pg.reference?.imageDataUrl),
            })),
            selectedIds: store.selectedIds,
            totalNodes: Object.keys(store.project.nodes).length,
            tokens: store.project.tokens,
            artStyle: store.project.artStyle ?? null,
          };
          break;
        }

        case 'set_workspace_mode': {
          const mode =
            p.mode === 'animation' || p.mode === 'vfx' || p.mode === 'pixel' ? p.mode : 'design';
          store.setWorkspaceMode(mode);
          result = { workspaceMode: useEditorStore.getState().workspaceMode };
          break;
        }

        case 'get_selection': {
          result = store.selectedIds.map((id) => store.project.nodes[id]).filter(Boolean);
          break;
        }

        case 'get_node_tree': {
          const targetPageId = p.pageId ?? store.project.activePageId;
          const page = store.project.pages.find((pg) => pg.id === targetPageId) ?? store.project.pages[0];
          const rootNodeId = p.nodeId as string | undefined;

          const summarize = (nodeId: string): any => {
            const n = store.project.nodes[nodeId];
            if (!n) return null;
            if (p.detailed) {
              return { ...n, children: n.childIds.map((cid) => summarize(cid)).filter(Boolean) };
            }
            return {
              id: n.id,
              name: n.name,
              type: n.type,
              x: n.x,
              y: n.y,
              width: n.width,
              height: n.height,
              componentTag: n.componentTag,
              autoLayout: n.autoLayout?.enabled ? n.autoLayout.direction : false,
              nineSlice: Boolean(n.nineSlice?.enabled),
              ...(n.anchor ? { anchor: n.anchor } : {}),
              text: n.text?.content,
              children: n.childIds.map((cid) => summarize(cid)).filter(Boolean),
            };
          };

          result = rootNodeId
            ? summarize(rootNodeId)
            : (page?.rootIds ?? []).map((rid) => summarize(rid)).filter(Boolean);
          break;
        }

        case 'manage_page': {
          if (p.op === 'create') {
            const id = store.addPage(p.name ?? 'New Page', p.background ?? '#070a12', Boolean(p.withTimeline));
            result = { pageId: id };
          } else if (p.op === 'select' && p.pageId) {
            store.selectPage(p.pageId);
            result = { activePageId: p.pageId };
          } else if (p.op === 'rename' && p.pageId && p.name) {
            store.renamePage(p.pageId, p.name);
            result = { pageId: p.pageId, name: p.name };
          } else if (p.op === 'delete' && p.pageId) {
            store.deletePage(p.pageId);
            result = { deleted: p.pageId };
          }
          break;
        }

        case 'set_reference_image': {
          let dataUrl = p.imageDataUrl as string | undefined;
          if (!dataUrl && p.imagePath) {
            const loaded = await window.predatorDesktop!.readImageAsDataUrl(p.imagePath);
            dataUrl = loaded.dataUrl;
          }
          if (!dataUrl) throw new Error('Provide either imagePath or imageDataUrl');
          store.setPageReference({
            enabled: p.enabled ?? true,
            imageDataUrl: dataUrl,
            name: p.name ?? 'AI Reference',
            mode: p.mode ?? 'side-by-side',
            x: p.x ?? -480,
            y: p.y ?? 100,
            width: p.width ?? 420,
            height: p.height ?? 420,
            opacity: p.opacity ?? 0.9,
          });
          result = { placed: true };
          break;
        }

        case 'get_reference_image': {
          const page = store.project.pages.find((pg) => pg.id === store.project.activePageId);
          const ref = page?.reference;
          if (!ref?.imageDataUrl) throw new Error('No active reference image set on current page.');
          const base64 = ref.imageDataUrl.replace(/^data:[^;]+;base64,/, '');
          result = { name: ref.name, width: ref.width, height: ref.height, base64 };
          break;
        }

        case 'trace_image_to_vectors': {
          let dataUrl = p.imageDataUrl as string | undefined;
          if (!dataUrl && p.imagePath) {
            const loaded = await window.predatorDesktop!.readImageAsDataUrl(p.imagePath);
            dataUrl = loaded.dataUrl;
          }
          if (!dataUrl) {
            const page = store.project.pages.find((pg) => pg.id === store.project.activePageId);
            dataUrl = page?.reference?.imageDataUrl;
          }
          if (!dataUrl) throw new Error('Provide imagePath, imageDataUrl, or set a reference image first.');

          // Preserve natural image aspect ratio automatically when width or height is omitted!
          const naturalImg = await loadImageFromDataUrl(dataUrl);
          const natW = Math.max(1, naturalImg.naturalWidth || naturalImg.width);
          const natH = Math.max(1, naturalImg.naturalHeight || naturalImg.height);
          let boxW: number;
          let boxH: number;
          if (p.width && p.height) {
            boxW = Number(p.width);
            boxH = Number(p.height);
          } else if (p.width) {
            boxW = Number(p.width);
            boxH = Math.round((boxW * natH) / natW);
          } else if (p.height) {
            boxH = Number(p.height);
            boxW = Math.round((boxH * natW) / natH);
          } else {
            const maxDim = p.highFidelity ? 1024 : 512;
            const sc = Math.min(maxDim / natW, maxDim / natH, 1);
            boxW = Math.round(natW * sc);
            boxH = Math.round(natH * sc);
          }

          const hiFi = Boolean(p.highFidelity);
          const seamBleed = p.seamBleed ?? hiFi;
          const traced = await vectorizeImageDataUrl(dataUrl, boxW, boxH, {
            highFidelity: hiFi,
            colorCount: p.colorCount ?? (hiFi ? 32 : 8),
            removeBackground: p.removeBackground ?? true,
            bgTolerance: p.bgTolerance ?? (hiFi ? 24 : 36),
            simplifyEpsilon: p.simplifyEpsilon ?? (hiFi ? 0.55 : 0.95),
            maxResolution: p.maxResolution ?? (hiFi ? 1024 : 512),
            cornerAngleDeg: p.cornerAngleDeg ?? 38,
            minRegionPixels: p.minRegionPixels ?? (hiFi ? 4 : 6),
            splitComponents: Boolean(p.splitComponents),
          });

          const groupId = p.groupId ?? makeId('traced-logo');
          const nodesPayload: Array<Record<string, any>> = [
            {
              id: groupId,
              name: p.name ?? 'AI Vectorized Logo',
              type: 'frame',
              parentId: p.parentId ?? null,
              x: p.x ?? 80,
              y: p.y ?? 60,
              width: boxW,
              height: boxH,
              fills: [],
              strokes: [],
              clipContent: false,
            },
          ];

          traced.layers.forEach((ly, idx) => {
            nodesPayload.push({
              id: `${groupId}-layer-${idx + 1}`,
              name: `Color Layer ${idx + 1} (${ly.colorHex})`,
              type: 'path',
              parentId: groupId,
              x: 0,
              y: 0,
              width: boxW,
              height: boxH,
              intrinsicPathWidth: boxW,
              intrinsicPathHeight: boxH,
              svgPath: ly.svgPath,
              fills: [{ id: makeId('f'), type: 'solid', enabled: true, color: ly.colorHex, opacity: 1 }],
              strokes: seamBleed
                ? [
                    {
                      id: makeId('s'),
                      enabled: true,
                      color: ly.colorHex,
                      width: 0.8,
                      opacity: 1,
                      align: 'center',
                      lineJoin: 'round',
                      lineCap: 'round',
                    },
                  ]
                : [],
            });
          });

          const ids = store.batchUpsertNodes(nodesPayload as any);
          result = {
            groupId,
            width: boxW,
            height: boxH,
            sampleWidth: traced.sampleWidth,
            sampleHeight: traced.sampleHeight,
            layerCount: traced.layers.length,
            colors: traced.layers.slice(0, 64).map((l) => l.colorHex),
            ...(p.verbose ? { createdIds: ids } : {}),
          };
          break;
        }

        case 'generate_ai_image': {
          const gen = await window.predatorDesktop!.generateAiImage({
            apiKey: p.apiKey ?? '',
            model: p.model,
            prompt: `${p.prompt}${stylePrompt(artStyle)}`,
          });
          if (!gen.ok || !gen.dataUrl) throw new Error(gen.error ?? 'AI image generation failed');
          if (p.vectorize) {
            const boxW = Number(p.width ?? 420);
            const boxH = Number(p.height ?? 420);
            const traced = await vectorizeImageDataUrl(gen.dataUrl, boxW, boxH, {
              colorCount: p.colorCount ?? 4,
              removeBackground: true,
            });
            const groupId = makeId('ai-gen-vec');
            const nodesPayload: Array<Record<string, any>> = [
              {
                id: groupId,
                name: 'Generated AI Vector Logo',
                type: 'frame',
                x: p.x ?? 160,
                y: p.y ?? 120,
                width: boxW,
                height: boxH,
                fills: [],
                strokes: [],
                clipContent: false,
              },
            ];
            traced.layers.forEach((ly, idx) => {
              nodesPayload.push({
                id: `${groupId}-l-${idx + 1}`,
                name: `Vector ${ly.colorHex}`,
                type: 'path',
                parentId: groupId,
                x: 0,
                y: 0,
                width: boxW,
                height: boxH,
                svgPath: ly.svgPath,
                fills: [{ id: makeId('f'), type: 'solid', enabled: true, color: ly.colorHex, opacity: 1 }],
                strokes: [],
              });
            });
            store.batchUpsertNodes(nodesPayload as any);
            result = { groupId, vectorLayers: traced.layers.length };
          } else {
            const created = store.createNode({
              type: 'image',
              name: 'Generated AI Image',
              x: p.x ?? 160,
              y: p.y ?? 120,
              width: p.width ?? 420,
              height: p.height ?? 420,
              imageUrl: gen.dataUrl,
              fills: [],
              strokes: [],
            });
            result = { nodeId: created.id };
          }
          break;
        }

        case 'batch_upsert_nodes': {
          if (!Array.isArray(p.nodes)) throw new Error('ValidationError: nodes must be an array');
          for (let i = 0; i < p.nodes.length; i++) {
            validateSceneNodePatch(p.nodes[i], `batch_upsert_nodes.nodes[${i}]`);
          }
          const ids = store.batchUpsertNodes(p.nodes, p.pageId);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = formatBatchIdsResponse(ids, rev, 'upsertedIds', Boolean(p.verbose));
          break;
        }

        case 'create_node': {
          validateSceneNodePatch(p.node ?? {}, 'create_node');
          const created = store.createNode(p.node as Partial<SceneNode> & Pick<SceneNode, 'type' | 'name'>, p.parentId);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = summarizeSceneNode(created, rev, Boolean(p.verbose));
          break;
        }

        case 'create_ui_fx': {
          result = { ...runUiFx(p as any), revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'check_ui': {
          result = { ...(await runUiCheck(p as any)), revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'create_ui_screen': {
          result = { ...(await runUiScreen(p as any)), revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'create_ui_kit': {
          result = { ...runUiKit(p), revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'insert_game_preset': {
          const created = store.insertGamePreset(p.preset);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = summarizeSceneNode(created, rev, Boolean(p.verbose));
          break;
        }

        case 'update_node': {
          validateSceneNodePatch(p.patch ?? {}, 'update_node');
          store.updateNode(p.nodeId, p.patch ?? {});
          const updated = useEditorStore.getState().project.nodes[p.nodeId];
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = summarizeSceneNode(updated, rev, Boolean(p.verbose));
          break;
        }

        case 'patch_nodes': {
          const patches = p.patches ?? [];
          if (!Array.isArray(patches)) throw new Error('ValidationError: patches must be an array');
          for (let i = 0; i < patches.length; i++) {
            validateSceneNodePatch(patches[i]?.patch ?? {}, `patch_nodes[${i}]`);
          }
          const count = store.patchNodes(patches);
          result = { patchedCount: count, revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'undo': {
          store.undo();
          result = {
            revision: useEditorStore.getState().project.revision ?? 1,
            undoRemaining: useEditorStore.getState().past.length,
            redoAvailable: useEditorStore.getState().future.length,
          };
          break;
        }

        case 'redo': {
          store.redo();
          result = {
            revision: useEditorStore.getState().project.revision ?? 1,
            undoRemaining: useEditorStore.getState().past.length,
            redoAvailable: useEditorStore.getState().future.length,
          };
          break;
        }

        case 'reorder_nodes': {
          store.reorderNodesAdvanced({
            ids: p.ids ?? [],
            before: p.before,
            after: p.after,
            toFront: p.toFront,
            toBack: p.toBack,
          });
          result = { reordered: p.ids ?? [], revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'group_nodes': {
          const grp = store.groupNodes(p.ids ?? [], p.name);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = {
            groupId: grp.id,
            ...summarizeSceneNode(grp, rev, Boolean(p.verbose)),
          };
          break;
        }

        case 'ungroup': {
          const releasedIds = store.ungroupNodes(p.groupId);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = formatBatchIdsResponse(releasedIds, rev, 'releasedIds', Boolean(p.verbose), {
            ungrouped: p.groupId,
          });
          break;
        }

        case 'align_nodes': {
          store.alignNodes(p.ids ?? [], p.mode);
          result = { aligned: p.ids ?? [], mode: p.mode, revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'distribute_nodes': {
          store.distributeNodes(p.ids ?? [], p.axis);
          result = { distributed: p.ids ?? [], axis: p.axis, revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'find_nodes': {
          const matches = store.findNodes({ name: p.name, type: p.type, pageId: p.pageId });
          result = matches.map((n) => summarizeSceneNode(n, undefined, Boolean(p.verbose)));
          break;
        }

        case 'get_nodes': {
          const ids: string[] = p.ids ?? [];
          const out: any[] = [];
          for (const id of ids) {
            const n = store.project.nodes[id];
            if (!n) throw new Error(`Node not found in get_nodes: "${id}"`);
            out.push(summarizeSceneNode(n, undefined, p.verbose ?? true));
          }
          result = out;
          break;
        }

        case 'import_svg': {
          let svgText = p.svg as string | undefined;
          let baseName = p.name as string | undefined;
          if (!svgText && p.path) {
            if (!window.predatorDesktop?.readTextFileDirect) {
              throw new Error('readTextFileDirect IPC unavailable');
            }
            const fileLoaded = await window.predatorDesktop.readTextFileDirect(p.path);
            svgText = fileLoaded.content;
            if (!baseName) baseName = fileLoaded.name.replace(/\.svg$/i, '');
          }
          if (!svgText) throw new Error('Provide either svg string or path to .svg file in import_svg');
          const parsed = parseSvgToSceneNodes(svgText, p.parentId ?? null, p.x ?? 0, p.y ?? 0);
          if (baseName && parsed.nodes[0]) {
            parsed.nodes[0].name = baseName;
          }
          const createdIds = store.batchUpsertNodes(parsed.nodes);
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = formatImportSvgResponse(
            parsed.rootId,
            createdIds,
            rev,
            Boolean(p.verbose),
            (parsed as any).warnings
          );
          break;
        }

        case 'import_image': {
          let dataUrl = p.imageDataUrl as string | undefined;
          let sha256: string | undefined;
          let mimeType = 'image/png';
          let fileName = p.name ?? 'Imported Image';

          if (!dataUrl && p.imagePath) {
            const loaded = await window.predatorDesktop!.readImageAsDataUrl(p.imagePath);
            dataUrl = loaded.dataUrl;
            sha256 = loaded.sha256;
            if (loaded.mimeType) mimeType = loaded.mimeType;
            if (!p.name && loaded.name) fileName = loaded.name;
          }
          if (!dataUrl) throw new Error('Provide imagePath or imageDataUrl in import_image');

          let imgW = p.width as number | undefined;
          let imgH = p.height as number | undefined;
          if (!imgW || !imgH) {
            try {
              const decoded = await loadImageFromDataUrl(dataUrl);
              imgW = imgW ?? (decoded.naturalWidth || 400);
              imgH = imgH ?? (decoded.naturalHeight || 400);
            } catch {
              imgW = imgW ?? 400;
              imgH = imgH ?? 400;
            }
          }

          const { assetId, deduplicated } = store.upsertImageAsset({
            name: fileName,
            mimeType,
            dataUrl,
            sha256,
          });

          const created = useEditorStore.getState().createNode(
            {
              id: p.id,
              name: fileName,
              type: 'image',
              x: p.x ?? 100,
              y: p.y ?? 100,
              width: imgW,
              height: imgH,
              assetId,
              fills: [],
              strokes: [],
            },
            p.parentId ?? null
          );
          result = {
            nodeId: created.id,
            assetId,
            deduplicated,
            width: imgW,
            height: imgH,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'paint_over': {
          const latest = useEditorStore.getState().project;
          const regenId = p.regenerateNodeId as string | undefined;
          const regenNode = regenId ? latest.nodes[regenId] : undefined;
          if (regenId && !regenNode) throw new Error(`Node not found for regenerateNodeId: "${regenId}"`);
          const eff = regenNode?.generatorMeta?.kind === 'paint_over'
            ? { ...regenNode.generatorMeta.params, ...p, id: regenId }
            : p;

          let canvasW = 512;
          let canvasH = 512;
          let originX = Number(eff.x ?? 0);
          let originY = Number(eff.y ?? 0);
          let parentId: string | null = eff.parentId ?? null;
          let rgbaData: Uint8ClampedArray;

          if (Array.isArray(eff.nodeIds) && eff.nodeIds.length > 0) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            const expandBounds = (nid: string, ox: number, oy: number) => {
              const n = latest.nodes[nid];
              if (!n || !n.visible || n.generatorMeta) return;
              const wx = ox + n.x;
              const wy = oy + n.y;
              if (n.type !== 'group' || (n.width > 4 && n.height > 4)) {
                minX = Math.min(minX, wx);
                minY = Math.min(minY, wy);
                maxX = Math.max(maxX, wx + n.width);
                maxY = Math.max(maxY, wy + n.height);
              }
              if ((n.type === 'group' && n.width <= 4 && n.height <= 4) || (n.type === 'group' && n.childIds.length > 0)) {
                for (const c of n.childIds) expandBounds(c, wx, wy);
              }
            };
            for (const nid of eff.nodeIds) {
              const n = latest.nodes[nid];
              if (!n) throw new Error(`Node not found in paint_over: "${nid}"`);
              if (parentId === null && eff.parentId === undefined) parentId = n.parentId;
              expandBounds(nid, 0, 0);
            }
            if (!Number.isFinite(minX)) {
              minX = 0; minY = 0; maxX = 512; maxY = 512;
            }
            originX = minX;
            originY = minY;
            canvasW = Math.max(8, Math.ceil(maxX - minX));
            canvasH = Math.max(8, Math.ceil(maxY - minY));

            const tempFrameId = '__paintover_tmp__';
            const clonedChildren: Record<string, SceneNode> = {};
            const childIds: string[] = [];
            for (const nid of eff.nodeIds) {
              const src = latest.nodes[nid];
              // Temporarily hide any existing generated paint/ink child inside the source group so regeneration reads pure source vectors!
              const cid = `__po_${nid}`;
              clonedChildren[cid] = {
                ...src,
                id: cid,
                parentId: tempFrameId,
                x: src.x - minX,
                y: src.y - minY,
                childIds: src.childIds.filter((k) => !latest.nodes[k]?.generatorMeta && k !== regenId && k !== eff.id),
              };
              childIds.push(cid);
            }
            const tempFrame: SceneNode = {
              id: tempFrameId,
              name: 'PaintOver Scratch',
              type: 'frame',
              parentId: null,
              childIds,
              visible: true,
              locked: false,
              clipContent: true,
              x: 0,
              y: 0,
              width: canvasW,
              height: canvasH,
              rotation: 0,
              sizingHorizontal: 'fixed',
              sizingVertical: 'fixed',
              opacity: 1,
              blendMode: 'normal',
              cornerRadius: 0,
              fills: [],
              strokes: [],
              effects: [],
            };
            const tempProj: PredatorProject = {
              ...latest,
              nodes: { ...latest.nodes, ...clonedChildren, [tempFrameId]: tempFrame },
            };
            const pngUrl = await renderNodeToRasterDataUrl(tempFrame, tempProj, 'png', 1);
            const img = await loadImageFromDataUrl(pngUrl);
            const c = document.createElement('canvas');
            c.width = canvasW;
            c.height = canvasH;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0, canvasW, canvasH);
            rgbaData = ctx.getImageData(0, 0, canvasW, canvasH).data;
          } else if (eff.imagePath || eff.imageDataUrl) {
            const url = eff.imageDataUrl ?? (await window.predatorDesktop!.readImageAsDataUrl(eff.imagePath)).dataUrl;
            const img = await loadImageFromDataUrl(url);
            canvasW = Number(eff.width ?? (img.naturalWidth || 512));
            canvasH = Number(eff.height ?? (img.naturalHeight || 512));
            const c = document.createElement('canvas');
            c.width = canvasW;
            c.height = canvasH;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0, canvasW, canvasH);
            rgbaData = ctx.getImageData(0, 0, canvasW, canvasH).data;
          } else {
            throw new Error('Provide either nodeIds, imagePath, or regenerateNodeId in paint_over');
          }

          const savedParams = {
            nodeIds: eff.nodeIds,
            imagePath: eff.imagePath,
            brushRadii: eff.brushRadii,
            threshold: eff.threshold,
            edgeThreshold: eff.edgeThreshold ?? 26,
            respectColorEdges: eff.respectColorEdges ?? true,
            lighting: eff.lighting,
            colorNoise: eff.colorNoise,
            jitter: eff.jitter,
            followEdges: eff.followEdges ?? true,
            seed: eff.seed ?? 42,
            texture: eff.texture ?? 'gouache',
            maxStrokes: eff.maxStrokes ?? 3500,
          };

          const { strokes, capped } = generateHertzmannPaintStrokesWithMeta(rgbaData, canvasW, canvasH, savedParams);
          const generatorMeta = { kind: 'paint_over' as const, params: savedParams };

          let outNodeId: string;
          if (regenNode || (eff.id && latest.nodes[eff.id])) {
            outNodeId = regenNode?.id ?? eff.id;
            store.updateNode(outNodeId, {
              x: originX,
              y: originY,
              width: canvasW,
              height: canvasH,
              brushStrokes: strokes,
              generatorMeta,
            });
          } else {
            const created = store.createNode(
              {
                id: eff.id,
                name: eff.name ?? 'Painterly Layer',
                type: 'drawing',
                x: originX,
                y: originY,
                width: canvasW,
                height: canvasH,
                fills: [],
                strokes: [],
                brushStrokes: strokes,
                generatorMeta,
              },
              parentId
            );
            outNodeId = created.id;
          }

          result = {
            nodeId: outNodeId,
            strokeCount: strokes.length,
            capped,
            seed: savedParams.seed,
            regenerated: Boolean(regenNode),
            x: originX,
            y: originY,
            width: canvasW,
            height: canvasH,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'ink_outline': {
          const latest = useEditorStore.getState().project;
          const regenId = p.regenerateNodeId as string | undefined;
          const regenNode = regenId ? latest.nodes[regenId] : undefined;
          if (regenId && !regenNode) throw new Error(`Node not found for regenerateNodeId: "${regenId}"`);
          const eff = regenNode?.generatorMeta?.kind === 'ink_outline'
            ? { ...regenNode.generatorMeta.params, ...p, id: regenId }
            : p;

          const nodeIds: string[] = eff.nodeIds ?? [];
          if (!nodeIds.length) throw new Error('ink_outline requires non-empty nodeIds');

          const activePage = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const targets = collectInkableLeafNodes(nodeIds, latest.nodes, activePage?.rootIds ?? [], {
            recursive: eff.recursive ?? true,
            minSize: eff.minSize,
            skipTypes: eff.skipTypes,
          });
          if (!targets.length) throw new Error('No visible inkable shapes matched ink_outline filter');

          // Default parentId to common parent of top-level requested nodeIds
          let parentId: string | null = eff.parentId !== undefined ? eff.parentId : (latest.nodes[nodeIds[0]]?.parentId ?? null);
          let parentWorldX = 0;
          let parentWorldY = 0;
          let curP = parentId;
          while (curP && latest.nodes[curP]) {
            parentWorldX += latest.nodes[curP].x;
            parentWorldY += latest.nodes[curP].y;
            curP = latest.nodes[curP].parentId;
          }

          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const tItem of targets) {
            minX = Math.min(minX, tItem.worldX);
            minY = Math.min(minY, tItem.worldY);
            maxX = Math.max(maxX, tItem.worldX + tItem.node.width);
            maxY = Math.max(maxY, tItem.worldY + tItem.node.height);
          }

          const pad = 8;
          const worldOriginX = minX - pad;
          const worldOriginY = minY - pad;
          const canvasW = Math.max(16, Math.ceil(maxX - minX + pad * 2));
          const canvasH = Math.max(16, Math.ceil(maxY - minY + pad * 2));
          const idBuffer = new Uint16Array(canvasW * canvasH);
          const shapeDiagByCode: Record<number, number> = {};

          const c = document.createElement('canvas');
          c.width = canvasW;
          c.height = canvasH;
          const ctx = c.getContext('2d', { willReadFrequently: true })!;

          for (let idx = 0; idx < targets.length; idx++) {
            const tItem = targets[idx];
            const src = tItem.node;
            const shapeCode = idx + 1;
            shapeDiagByCode[shapeCode] = tItem.diag;

            const isolated: SceneNode = {
              ...src,
              x: Math.round(tItem.worldX - worldOriginX),
              y: Math.round(tItem.worldY - worldOriginY),
              childIds: eff.recursive === false ? src.childIds : [],
            };
            const dl = compileSceneToDrawList(isolated, latest, { bakeCamera: false });
            dl.root.x = isolated.x;
            dl.root.y = isolated.y;

            const bx0 = Math.max(0, Math.floor(isolated.x - 4));
            const by0 = Math.max(0, Math.floor(isolated.y - 4));
            const bx1 = Math.min(canvasW, Math.ceil(isolated.x + isolated.width + 4));
            const by1 = Math.min(canvasH, Math.ceil(isolated.y + isolated.height + 4));
            const bw = Math.max(1, bx1 - bx0);
            const bh = Math.max(1, by1 - by0);

            ctx.clearRect(bx0, by0, bw, bh);
            renderDrawNodeToCanvas2D(ctx, dl.root);
            const subData = ctx.getImageData(bx0, by0, bw, bh).data;
            for (let ly = 0; ly < bh; ly++) {
              const dstRow = (by0 + ly) * canvasW + bx0;
              const srcRow = ly * bw;
              for (let lx = 0; lx < bw; lx++) {
                if (subData[(srcRow + lx) * 4 + 3] >= 96) {
                  idBuffer[dstRow + lx] = shapeCode;
                }
              }
            }
          }

          const savedParams = {
            nodeIds,
            recursive: eff.recursive ?? true,
            minSize: eff.minSize,
            skipTypes: eff.skipTypes,
            width: eff.width ?? 4,
            color: eff.color ?? '#090d16',
            taper: eff.taper ?? 0.45,
            wobble: eff.wobble ?? 1.1,
            seed: eff.seed ?? 77,
            widthBySize: eff.widthBySize,
            breakAtCorners: eff.breakAtCorners,
            closeGaps: eff.closeGaps,
          };

          const strokes = extractVisibleInkOutlinesFromIdBuffer(idBuffer, canvasW, canvasH, {
            ...savedParams,
            shapeDiagByCode,
          });
          const generatorMeta = { kind: 'ink_outline' as const, params: savedParams };

          const localX = worldOriginX - parentWorldX;
          const localY = worldOriginY - parentWorldY;
          let outNodeId: string;
          if (regenNode || (eff.id && latest.nodes[eff.id])) {
            outNodeId = regenNode?.id ?? eff.id;
            store.updateNode(outNodeId, {
              x: localX,
              y: localY,
              width: canvasW,
              height: canvasH,
              brushStrokes: strokes,
              generatorMeta,
            });
          } else {
            const created = store.createNode(
              {
                id: eff.id,
                name: eff.name ?? 'Hand-Inked Outlines',
                type: 'drawing',
                x: localX,
                y: localY,
                width: canvasW,
                height: canvasH,
                fills: [],
                strokes: [],
                brushStrokes: strokes,
                generatorMeta,
              },
              parentId
            );
            outNodeId = created.id;
          }

          result = {
            nodeId: outNodeId,
            strokeCount: strokes.length,
            shapesOutlined: targets.length,
            seed: savedParams.seed,
            regenerated: Boolean(regenNode),
            x: localX,
            y: localY,
            width: canvasW,
            height: canvasH,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'regenerate_art': {
          const latest = useEditorStore.getState().project;
          const ids: string[] =
            Array.isArray(p.nodeIds) && p.nodeIds.length > 0
              ? p.nodeIds
              : Object.values(latest.nodes)
                  .filter((n) => Boolean(n.generatorMeta))
                  .map((n) => n.id);
          const results: any[] = [];
          store.beginBatch();
          try {
            for (const nid of ids) {
              const target = useEditorStore.getState().project.nodes[nid];
              if (!target?.generatorMeta) throw new Error(`Node "${nid}" has no saved paint_over/ink_outline generatorMeta`);
              const sub = await runBridgeAction(target.generatorMeta.kind, { regenerateNodeId: nid });
              results.push(sub);
            }
          } finally {
            useEditorStore.getState().endBatch();
          }
          result = {
            regeneratedCount: results.length,
            results,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'transaction': {
          const ops: Array<{ action: string; payload?: Record<string, any> }> = p.operations ?? [];
          if (!Array.isArray(ops) || ops.length === 0) {
            throw new Error('transaction requires a non-empty operations array');
          }
          const snapshotBefore = useEditorStore.getState().project;
          store.beginBatch();
          const results: unknown[] = [];
          try {
            for (const op of ops) {
              if (op.action === 'transaction') throw new Error('Nested transactions are not allowed');
              const subRes = await runBridgeAction(op.action, op.payload ?? {});
              results.push(subRes);
            }
            useEditorStore.getState().endBatch();
          } catch (txErr) {
            useEditorStore.getState().endBatch();
            useEditorStore.getState().loadProject(snapshotBefore);
            throw txErr;
          }
          result = {
            completedOperations: results.length,
            results,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'boolean_operation': {
          const resNode = store.performBooleanOp(p.operation as BooleanOperationType, p.nodeIds);
          if (!resNode) throw new Error('Boolean operation failed (need at least 2 valid vector/shape nodes).');
          result = resNode;
          break;
        }

        case 'delete_nodes': {
          store.deleteNodes(p.nodeIds ?? [], { keepKeyframes: Boolean(p.keepKeyframes) });
          result = { deleted: p.nodeIds, keptKeyframes: Boolean(p.keepKeyframes) };
          break;
        }

        case 'set_keyframes': {
          store.beginBatch();
          try {
            if (Array.isArray(p.nodes) && p.nodes.length > 0) {
              useEditorStore.getState().batchUpsertNodes(p.nodes, p.pageId);
            }
            let mergedTracks: Record<string, any[]> = { ...(p.tracks ?? {}) };
            if (p.bake) {
              const bakeCfg = typeof p.bake === 'object' ? p.bake : {};
              const baked = bakeEvaluatedKeyframes(useEditorStore.getState().project, {
                nodeIds: bakeCfg.nodeIds ?? p.bakeNodeIds,
                range: bakeCfg.range ?? p.range,
                sampleEvery: bakeCfg.sampleEvery ?? p.sampleEvery ?? 1,
              });
              mergedTracks = { ...mergedTracks, ...baked };
            }
            const count = useEditorStore.getState().setKeyframesBatch(mergedTracks, Boolean(p.replace));
            result = {
              tracksUpdated: Object.keys(mergedTracks).length,
              keyframesSet: count,
              baked: Boolean(p.bake),
            };
          } finally {
            useEditorStore.getState().endBatch();
          }
          break;
        }

        case 'get_keyframes': {
          result = store.getKeyframes(p.nodeIds);
          break;
        }

        case 'delete_keyframes': {
          const removed = store.deleteKeyframes({
            nodeIds: p.nodeIds,
            frames: p.frames,
            frameRange: p.frameRange,
          });
          result = { deletedCount: removed };
          break;
        }

        case 'set_ik': {
          store.setTwoBoneIk({
            id: p.id,
            rootNodeId: p.root,
            midNodeId: p.mid,
            endNodeId: p.end,
            targetNodeId: p.target,
            bendDirection: p.bend ?? 1,
            endRotation: p.endRotation ?? 'follow',
            minRootAngle: p.minRootAngle,
            maxRootAngle: p.maxRootAngle,
            minMidAngle: p.minMidAngle,
            maxMidAngle: p.maxMidAngle,
            mix: p.mix,
            enabled: p.enabled ?? true,
          });
          result = {
            root: p.root,
            mid: p.mid,
            end: p.end,
            target: p.target,
            endRotation: p.endRotation ?? 'follow',
            mix: p.mix ?? 1,
          };
          break;
        }

        case 'create_skeleton': {
          const tpl = buildSkeletonTemplate({
            template: p.template ?? 'humanoid-2.5d',
            parentId: p.parentId ?? null,
            prefix: p.prefix ?? 'skel',
            originX: p.originX ?? 400,
            originY: p.originY ?? 420,
            scale: p.scale ?? 1,
            customBones: p.customBones,
          });
          const upserted = store.batchUpsertNodes(tpl.nodes as any, p.pageId);
          if (p.applyRecommendedConstraints !== false) {
            for (const ik of tpl.recommendedIk) store.setTwoBoneIk(ik);
            for (const sp of tpl.recommendedSprings) store.setSpringBoneChain(sp);
          }
          result = {
            template: p.template ?? 'humanoid-2.5d',
            boneIds: upserted,
            ikCount: p.applyRecommendedConstraints !== false ? tpl.recommendedIk.length : 0,
            springCount: p.applyRecommendedConstraints !== false ? tpl.recommendedSprings.length : 0,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'bind_mesh_weights': {
          const targetId = String(p.nodeId ?? '');
          const curProject = useEditorStore.getState().project;
          const targetNode = curProject.nodes[targetId];
          if (!targetNode) throw new Error(`bind_mesh_weights: node "${targetId}" not found`);
          const boneIds: string[] = Array.isArray(p.boneIds) ? p.boneIds.map(String) : [];
          if (boneIds.length === 0) throw new Error('bind_mesh_weights: boneIds must be a non-empty array');

          const activePage =
            curProject.pages.find((pg) => pg.id === curProject.activePageId) ?? curProject.pages[0];
          const stageRootId = activePage?.rootIds?.[0];
          const worldMats = computeWorldMatricesAtFrame(curProject, p.bindFrame ?? 0, stageRootId);
          const nodeWorld = worldMats[targetId];
          if (!nodeWorld) throw new Error(`bind_mesh_weights: failed to resolve world matrix for "${targetId}"`);

          const mesh = buildSkinnedGridMesh({
            node: targetNode,
            nodeWorldMatrix: nodeWorld,
            boneIds,
            boneWorldMatrices: worldMats,
            project: curProject,
            cols: p.cols ?? 6,
            rows: p.rows ?? 6,
            falloff: p.falloff,
          });
          store.patchNodes([{ id: targetId, patch: { mesh } }]);
          result = {
            nodeId: targetId,
            vertexCount: mesh.vertices.length,
            triangleCount: mesh.triangles.length / 3,
            boundBones: Object.keys(mesh.bindPoseMatrices),
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'set_spring_bone': {
          const boneIds: string[] = Array.isArray(p.boneIds) ? p.boneIds.map(String) : [];
          if (boneIds.length === 0) throw new Error('set_spring_bone: boneIds must be non-empty');
          const id = String(p.id ?? `spring-${boneIds[0]}`);
          store.setSpringBoneChain({
            id,
            boneIds,
            stiffness: p.stiffness ?? 0.3,
            damping: p.damping ?? 0.78,
            gravity: p.gravity ?? 0.4,
            windX: p.windX ?? -0.4,
            windAmp: p.windAmp ?? 1.2,
            windFreq: p.windFreq ?? 1.4,
            seed: p.seed ?? 17,
            enabled: p.enabled ?? true,
          });
          result = { id, boneIds, enabled: p.enabled ?? true, revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'set_rig_constraint': {
          const id = String(p.id ?? `rc-${p.sourceNodeId}-${p.targetNodeId}`);
          store.setRigConstraint({
            id,
            type: p.type === 'aim' ? 'aim' : 'transform',
            sourceNodeId: String(p.sourceNodeId),
            targetNodeId: String(p.targetNodeId),
            rotateMix: p.rotateMix ?? 0.5,
            translateMix: p.translateMix ?? 0,
            scaleMix: p.scaleMix ?? 0,
            offsetRotation: p.offsetRotation ?? 0,
            minAngle: p.minAngle,
            maxAngle: p.maxAngle,
            enabled: p.enabled ?? true,
          });
          result = { id, type: p.type ?? 'transform', sourceNodeId: p.sourceNodeId, targetNodeId: p.targetNodeId, revision: useEditorStore.getState().project.revision ?? 1 };
          break;
        }

        case 'set_draw_order_keyframe': {
          store.setDrawOrderKeyframe({
            frame: Math.max(0, Math.round(Number(p.frame ?? 0))),
            parentId: String(p.parentId),
            childOrder: Array.isArray(p.childOrder) ? p.childOrder.map(String) : [],
          });
          result = {
            frame: Math.max(0, Math.round(Number(p.frame ?? 0))),
            parentId: p.parentId,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'extract_sprite_parts': {
          let sourceDataUrl: string | undefined;
          if (p.imagePath && window.predatorDesktop?.readImageAsDataUrl) {
            const loaded = await window.predatorDesktop.readImageAsDataUrl(String(p.imagePath));
            sourceDataUrl = loaded.dataUrl;
          } else if (p.sourceNodeId) {
            const sn = useEditorStore.getState().project.nodes[String(p.sourceNodeId)];
            sourceDataUrl = (sn?.assetId && useEditorStore.getState().project.assets?.[sn.assetId]?.dataUrl) || sn?.imageUrl;
          }
          if (!sourceDataUrl) throw new Error('extract_sprite_parts: provide a valid imagePath or sourceNodeId');

          const rawBuf = await loadImageToRgbaBuffer(sourceDataUrl);
          const keyedBuf = p.removeBackground === false
            ? rawBuf
            : removeBackgroundChromaKey(rawBuf, {
                keyColor: p.keyColor ?? 'auto',
                tolerance: p.tolerance ?? 55,
                feather: p.feather ?? 35,
                despill: p.despill !== false,
              });
          const parts = extractConnectedSpriteParts(keyedBuf, {
            minAreaPx: p.minAreaPx ?? 160,
            padding: p.padding ?? 2,
            maxParts: p.maxParts ?? 12,
          });

          const scale = Number(p.scale ?? 0.5);
          const created: Array<{ id: string; name: string; width: number; height: number; areaPx: number; anchors: any }> = [];
          const basePrefix = String(p.prefix ?? 'part');
          let cursorX = Number(p.x ?? 120);
          const startY = Number(p.y ?? 120);

          for (const part of parts) {
            const pngUrl = rgbaBufferToPngDataUrl(part.rgba);
            const asset = store.upsertImageAsset({
              name: `${basePrefix}_${part.index}.png`,
              mimeType: 'image/png',
              dataUrl: pngUrl,
            });
            const nodeId = `${basePrefix}_${part.index}`;
            const dispW = Math.max(8, Math.round(part.width * scale));
            const dispH = Math.max(8, Math.round(part.height * scale));
            const anchors = analyzeOpaqueJointAnchors(part.rgba);

            store.batchUpsertNodes([
              {
                id: nodeId,
                name: `${basePrefix} #${part.index}`,
                type: 'image',
                parentId: p.parentId ?? null,
                x: cursorX,
                y: startY,
                width: dispW,
                height: dispH,
                assetId: asset.assetId,
                opacity: 1,
                fills: [],
                strokes: [],
                effects: [],
              },
            ]);
            cursorX += dispW + 24;
            created.push({
              id: nodeId,
              name: `${basePrefix} #${part.index}`,
              width: dispW,
              height: dispH,
              areaPx: part.areaPx,
              anchors: anchors.anchors,
            });
          }

          result = {
            partCount: created.length,
            parts: created,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'analyze_joint_anchors': {
          const curProject = useEditorStore.getState().project;
          const node = curProject.nodes[String(p.nodeId ?? '')];
          if (!node) throw new Error(`analyze_joint_anchors: node "${p.nodeId}" not found`);
          const url = (node.assetId && curProject.assets?.[node.assetId]?.dataUrl) || node.imageUrl;
          if (!url) throw new Error(`analyze_joint_anchors: node "${node.id}" has no image data`);
          const buf = await loadImageToRgbaBuffer(url);
          result = {
            nodeId: node.id,
            ...analyzeOpaqueJointAnchors(buf, p.alphaThreshold ?? 24),
          };
          break;
        }

        case 'export_rig_bundle': {
          const curProject = useEditorStore.getState().project;
          const activePage = curProject.pages.find((pg) => pg.id === curProject.activePageId) ?? curProject.pages[0];
          const rootId = String(p.rootNodeId ?? activePage?.rootIds?.[0] ?? '');
          const rootNode = curProject.nodes[rootId];
          if (!rootNode) throw new Error(`export_rig_bundle: rootNode "${rootId}" not found`);

          const bundle = await exportRigBundle(rootNode, curProject, {
            clipName: p.clipName ?? 'combat_clip',
            scale: p.scale ?? 1,
            sampleEvery: p.sampleEvery ?? 1,
            includeUnityImporter: p.includeUnityImporter !== false,
          });

          if (p.outputDir && window.predatorDesktop?.writeMultipleFilesDirect) {
            const written = await window.predatorDesktop.writeMultipleFilesDirect(String(p.outputDir), bundle.files);
            result = {
              outputDir: written.outputDir,
              files: written.files,
              boneCount: bundle.boneCount,
              slotCount: bundle.slotCount,
              meshCount: bundle.meshCount,
            };
          } else {
            result = {
              files: bundle.files.map((f) => f.filename),
              boneCount: bundle.boneCount,
              slotCount: bundle.slotCount,
              meshCount: bundle.meshCount,
            };
          }
          break;
        }

        case 'import_sprite_sheet': {
          let sourceDataUrl: string | undefined;
          if (p.imagePath && window.predatorDesktop?.readImageAsDataUrl) {
            const loaded = await window.predatorDesktop.readImageAsDataUrl(String(p.imagePath));
            sourceDataUrl = loaded.dataUrl;
          } else if (p.sourceNodeId) {
            const sn = useEditorStore.getState().project.nodes[String(p.sourceNodeId)];
            sourceDataUrl = (sn?.assetId && useEditorStore.getState().project.assets?.[sn.assetId]?.dataUrl) || sn?.imageUrl;
          }
          if (!sourceDataUrl) throw new Error('import_sprite_sheet: provide a valid imagePath or sourceNodeId');

          const rawBuf = await loadImageToRgbaBuffer(sourceDataUrl);
          const stabilized = sliceAndStabilizeSpriteSheet(rawBuf, {
            cols: Number(p.cols ?? 3),
            rows: Number(p.rows ?? 2),
            frameCount: p.frameCount !== undefined ? Number(p.frameCount) : undefined,
            cellSize: Number(p.cellSize ?? 320),
            targetBodyHeight: p.targetBodyHeight !== undefined ? Number(p.targetBodyHeight) : undefined,
            bottomMargin: p.bottomMargin !== undefined ? Number(p.bottomMargin) : undefined,
            removeBackground: p.removeBackground !== false,
            keyColor: p.keyColor ?? 'auto',
            tolerance: p.tolerance ?? 58,
            feather: p.feather ?? 36,
            despill: p.despill !== false,
          });

          const clipName = String(p.clipName ?? 'run');
          const durations: number[] = Array.isArray(p.frameDurations) ? p.frameDurations.map(Number) : [];
          const clipFrames = stabilized.frames.map((fr, idx) => {
            const pngUrl = rgbaBufferToPngDataUrl(fr.rgba);
            const asset = store.upsertImageAsset({
              name: `${clipName}_${idx}.png`,
              mimeType: 'image/png',
              dataUrl: pngUrl,
            });
            return {
              assetId: asset.assetId,
              durationFrames: Math.max(1, Math.round(durations[idx] ?? Number(p.defaultFrameDuration ?? 2))),
              scaleX: 1,
              scaleY: 1,
              events: [],
            };
          });

          const nodeId = String(p.nodeId ?? makeId('hero-clip'));
          const existing = useEditorStore.getState().project.nodes[nodeId];
          const nextClip = {
            name: clipName,
            fps: Number(p.fps ?? 24),
            loop: p.loop !== false,
            frames: clipFrames,
            ...(p.ghostTrail ? { ghostTrail: p.ghostTrail } : {}),
          };

          if (existing) {
            const prevClips = existing.spriteClips?.clips ?? {};
            store.patchNodes([
              {
                id: nodeId,
                patch: {
                  spriteClips: {
                    activeClip: p.setActive !== false ? clipName : (existing.spriteClips?.activeClip ?? clipName),
                    clips: { ...prevClips, [clipName]: nextClip },
                    ghostTrail: existing.spriteClips?.ghostTrail,
                  },
                },
              },
            ]);
          } else {
            const dispSize = Number(p.displaySize ?? 280);
            store.batchUpsertNodes([
              {
                id: nodeId,
                name: String(p.name ?? `Game Character (${clipName})`),
                type: 'slot',
                parentId: p.parentId ?? null,
                x: Number(p.x ?? 220),
                y: Number(p.y ?? 200),
                width: dispSize,
                height: dispSize,
                pivotX: 0.5,
                pivotY: 0.92,
                opacity: 1,
                fills: [],
                strokes: [],
                effects: [],
                spriteClips: {
                  activeClip: clipName,
                  clips: { [clipName]: nextClip },
                },
              },
            ]);
          }

          result = {
            nodeId,
            clipName,
            frameCount: clipFrames.length,
            cellSize: stabilized.cellSize,
            medianCoreHeightPx: stabilized.medianCoreHeightPx,
            appliedScale: stabilized.appliedScale,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'configure_sprite_clip': {
          const nodeId = String(p.nodeId ?? '');
          const clipName = String(p.clipName ?? '');
          const node = useEditorStore.getState().project.nodes[nodeId];
          if (!node?.spriteClips?.clips[clipName]) {
            throw new Error(`configure_sprite_clip: clip "${clipName}" not found on node "${nodeId}"`);
          }
          const origClip = node.spriteClips.clips[clipName];
          const updatedFrames = origClip.frames.map((fr, idx) => {
            const patch = Array.isArray(p.frames) ? p.frames[idx] : undefined;
            if (!patch) return fr;
            return {
              ...fr,
              ...(patch.durationFrames !== undefined ? { durationFrames: Math.max(1, Math.round(Number(patch.durationFrames))) } : {}),
              ...(patch.offsetX !== undefined ? { offsetX: Number(patch.offsetX) } : {}),
              ...(patch.offsetY !== undefined ? { offsetY: Number(patch.offsetY) } : {}),
              ...(patch.scaleX !== undefined ? { scaleX: Number(patch.scaleX) } : {}),
              ...(patch.scaleY !== undefined ? { scaleY: Number(patch.scaleY) } : {}),
              ...(Array.isArray(patch.events) ? { events: patch.events } : {}),
            };
          });
          const nextClip = {
            ...origClip,
            ...(p.fps !== undefined ? { fps: Number(p.fps) } : {}),
            ...(p.loop !== undefined ? { loop: Boolean(p.loop) } : {}),
            ...(p.ghostTrail !== undefined ? { ghostTrail: p.ghostTrail } : {}),
            frames: updatedFrames,
          };
          store.patchNodes([
            {
              id: nodeId,
              patch: {
                spriteClips: {
                  ...node.spriteClips,
                  activeClip: p.setActive ? clipName : node.spriteClips.activeClip,
                  clips: { ...node.spriteClips.clips, [clipName]: nextClip },
                },
              },
            },
          ]);
          result = {
            nodeId,
            clipName,
            frameCount: updatedFrames.length,
            ghostTrailEnabled: Boolean(nextClip.ghostTrail?.enabled),
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'export_playable_preview': {
          const curProject = useEditorStore.getState().project;
          const node = curProject.nodes[String(p.nodeId ?? '')];
          if (!node) throw new Error(`export_playable_preview: node "${p.nodeId}" not found`);
          const dressed = await withWornItems(node, curProject);
          const preview = buildPlayablePreviewHtml(dressed.node, dressed.project, {
            title: p.title,
            heroName: p.heroName ?? node.name,
          });
          if (p.outputPath && window.predatorDesktop?.writeExportDirect) {
            const written = await window.predatorDesktop.writeExportDirect(String(p.outputPath), {
              content: preview.html,
            });
            result = {
              filePath: written.filePath,
              clipNames: preview.clipNames,
              totalFrames: preview.totalFrames,
            };
          } else {
            result = {
              clipNames: preview.clipNames,
              totalFrames: preview.totalFrames,
              htmlLength: preview.html.length,
            };
          }
          break;
        }

        case 'export_game_character_bundle': {
          const curProject = useEditorStore.getState().project;
          const node = curProject.nodes[String(p.nodeId ?? '')];
          if (!node) throw new Error(`export_game_character_bundle: node "${p.nodeId}" not found`);
          const threeD: Vfx3dOptions | undefined = p.space === '3d' ? { height: p.characterHeight, particles: p.particles, toPng: rgbaBufferToPngDataUrl } : undefined;
          if (threeD && !skillStages(node, curProject).length) {
            const made = buildVfx3dBundle(node, threeD);
            const written = p.outputDir && window.predatorDesktop?.writeMultipleFilesDirect ? await window.predatorDesktop.writeMultipleFilesDirect(String(p.outputDir), made.files) : undefined;
            result = {
              ...(written ? { outputDir: written.outputDir } : {}),
              files: made.files.map((f) => f.filename).filter((f) => !f.startsWith('effects/')),
              pictures: made.frameCount,
              parts: made.parts,
              ...(made.warnings.length ? { warnings: made.warnings } : {}),
            };
            break;
          }
          if (skillStages(node, curProject).length) {
            const skill = buildVfxSkillBundle(node, curProject, { includeUnityImporter: p.includeUnityImporter !== false, threeD });
            const written = p.outputDir && window.predatorDesktop?.writeMultipleFilesDirect ? await window.predatorDesktop.writeMultipleFilesDirect(String(p.outputDir), skill.files) : undefined;
            result = {
              ...(written ? { outputDir: written.outputDir } : {}),
              files: skill.files.map((f) => f.filename).filter((f) => !/\/(sprites|effects)\//.test(f)),
              effects: skill.effects,
              clipCount: skill.clipCount,
              frameCount: skill.frameCount,
            };
            break;
          }
          const dressed = p.wornItems === false ? { node, project: curProject, items: [] } : await withWornItems(node, curProject);
          const bundle = buildGameCharacterBundle(dressed.node, dressed.project, {
            includeUnityImporter: p.includeUnityImporter !== false,
            includePlayableHtml: p.includePlayableHtml !== false,
            source: node,
          });
          if (p.outputDir && window.predatorDesktop?.writeMultipleFilesDirect) {
            const written = await window.predatorDesktop.writeMultipleFilesDirect(String(p.outputDir), bundle.files);
            result = {
              outputDir: written.outputDir,
              files: written.files.length > 40 ? written.files.filter((f: string) => !/[\\/](sprites|effects)[\\/]/.test(f)) : written.files,
              pictures: `${bundle.frameCount} in sprites/`,
              wornItems: dressed.items,
              effects: bundle.effects,
              clipCount: bundle.clipCount,
              frameCount: bundle.frameCount,
            };
          } else {
            result = {
              files: bundle.files.map((f) => f.filename),
              clipCount: bundle.clipCount,
              frameCount: bundle.frameCount,
            };
          }
          break;
        }

        case 'auto_rig_humanoid': {
          let sourceDataUrl: string | undefined;
          if (p.imagePath && window.predatorDesktop?.readImageAsDataUrl) {
            const loaded = await window.predatorDesktop.readImageAsDataUrl(String(p.imagePath));
            sourceDataUrl = loaded.dataUrl;
          } else if (p.sourceNodeId) {
            const sn = useEditorStore.getState().project.nodes[String(p.sourceNodeId)];
            sourceDataUrl = (sn?.assetId && useEditorStore.getState().project.assets?.[sn.assetId]?.dataUrl) || sn?.imageUrl;
          }
          if (!sourceDataUrl) throw new Error('auto_rig_humanoid: provide a valid imagePath or sourceNodeId');

          const rawBuf = await loadImageToRgbaBuffer(sourceDataUrl);
          const seg = segmentHumanoidImageToLimbs(rawBuf, {
            removeBackground: p.removeBackground !== false,
            keyColor: p.keyColor ?? 'auto',
            tolerance: p.tolerance ?? 58,
            feather: p.feather ?? 36,
            despill: p.despill !== false,
          });

          const prefix = String(p.prefix ?? 'hero');
          const targetHeight = Number(p.height ?? 380);
          const scale = targetHeight / Math.max(1, seg.charHeight);
          const rootW = Math.round(seg.charWidth * scale);
          const rootH = Math.round(seg.charHeight * scale);
          const rootId = `${prefix}_root`;
          const pelvisId = `${prefix}_pelvis`;

          const pelvisX = Math.round(seg.pelvisAnchorX * scale);
          const pelvisY = Math.round(seg.pelvisAnchorY * scale);

          // Store scaled world-local box per limb so child limbs compute exact parent-relative offsets
          const limbByName = new Map(seg.limbs.map((l) => [l.limb, l]));
          const limbOriginInRoot = new Map<string, { x: number; y: number }>();
          limbOriginInRoot.set('pelvis', { x: pelvisX, y: pelvisY });

          const nodesToUpsert: any[] = [
            {
              id: rootId,
              name: String(p.name ?? `${prefix} 2.5D Skeletal Rig`),
              type: 'group',
              parentId: p.parentId ?? null,
              x: Number(p.x ?? 320),
              y: Number(p.y ?? 160),
              width: rootW,
              height: rootH,
              pivotX: 0.5,
              pivotY: 0.94,
              opacity: 1,
              fills: [],
              strokes: [],
              effects: [],
            },
            {
              id: pelvisId,
              name: 'Pelvis Root',
              type: 'group',
              parentId: rootId,
              x: pelvisX,
              y: pelvisY,
              width: 24,
              height: 24,
              pivotX: 0,
              pivotY: 0,
              opacity: 1,
              fills: [],
              strokes: [],
              effects: [],
            },
          ];

          // Resolve in topological parent-first order while preserving 2.5D zOrder
          const resolvedOrder: typeof seg.limbs = [];
          const added = new Set<string>(['pelvis']);
          let guard = 0;
          while (resolvedOrder.length < seg.limbs.length && guard < 20) {
            guard++;
            for (const limb of seg.limbs) {
              if (added.has(limb.limb)) continue;
              if (added.has(limb.parentLimb) || !limbByName.has(limb.parentLimb as any)) {
                resolvedOrder.push(limb);
                added.add(limb.limb);
              }
            }
          }

          for (const limb of resolvedOrder) {
            const pngUrl = rgbaBufferToPngDataUrl(limb.rgba);
            const asset = store.upsertImageAsset({
              name: `${prefix}_${limb.limb}.png`,
              mimeType: 'image/png',
              dataUrl: pngUrl,
            });
            const lx = Math.round(limb.x * scale);
            const ly = Math.round(limb.y * scale);
            const lw = Math.max(8, Math.round(limb.width * scale));
            const lh = Math.max(8, Math.round(limb.height * scale));
            limbOriginInRoot.set(limb.limb, { x: lx, y: ly });

            const pOrigin = limbOriginInRoot.get(limb.parentLimb) ?? { x: pelvisX, y: pelvisY };
            const parentNodeId = limb.parentLimb === 'pelvis' ? pelvisId : `${prefix}_${limb.parentLimb}`;

            nodesToUpsert.push({
              id: `${prefix}_${limb.limb}`,
              name: limb.limb,
              type: 'image',
              parentId: parentNodeId,
              x: lx - pOrigin.x,
              y: ly - pOrigin.y,
              width: lw,
              height: lh,
              pivotX: limb.pivotX,
              pivotY: limb.pivotY,
              assetId: asset.assetId,
              opacity: 1,
              fills: [],
              strokes: [],
              effects: [],
            });
          }

          store.batchUpsertNodes(nodesToUpsert);
          result = {
            rootId,
            pelvisId,
            prefix,
            limbCount: resolvedOrder.length,
            limbs: resolvedOrder.map((l) => `${prefix}_${l.limb}`),
            bones: resolveBoneMapFromPrefix(prefix),
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'generate_skeletal_animation': {
          const prefix = String(p.prefix ?? 'hero');
          const bones = p.bones ?? resolveBoneMapFromPrefix(prefix);
          const curNodes = useEditorStore.getState().project.nodes;
          const pelvisNode = curNodes[bones.pelvis];
          const clipType = (p.clip ?? 'run') as SkeletalClipType;
          const style = (p.style ?? 'heroic') as SkeletalStyle;
          const fps = Number(p.fps ?? useEditorStore.getState().project.pages.find((pg) => pg.id === useEditorStore.getState().project.activePageId)?.timeline?.fps ?? 24);

          const gen = generateBiomechanicalClip({
            clip: clipType,
            bones,
            style,
            fps,
            totalFrames: p.totalFrames !== undefined ? Number(p.totalFrames) : undefined,
            basePelvisX: pelvisNode?.x ?? 0,
            basePelvisY: pelvisNode?.y ?? 0,
            sampleStep: Number(p.sampleStep ?? 1),
          });

          // Filter tracks to existing nodes in project
          const validTracks: Record<string, any[]> = {};
          for (const [nid, kfs] of Object.entries(gen.tracks)) {
            if (curNodes[nid]) validTracks[nid] = kfs;
          }
          if (p.configureTimeline !== false) {
            store.updateTimelineConfig({ fps: gen.fps, totalFrames: gen.totalFrames, loop: gen.loop });
          }
          const setCount = store.setKeyframesBatch(validTracks, p.replace !== false);
          result = {
            clip: gen.clipName,
            fps: gen.fps,
            totalFrames: gen.totalFrames,
            loop: gen.loop,
            animatedBones: Object.keys(validTracks),
            keyframesSet: setCount,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'import_video_to_sprite_clip': {
          if (!p.videoPath || !window.predatorDesktop?.extractVideoFramesWithFfmpeg) {
            throw new Error('import_video_to_sprite_clip requires a valid videoPath in Electron desktop mode');
          }
          const extracted = await window.predatorDesktop.extractVideoFramesWithFfmpeg({
            videoPath: String(p.videoPath),
            fps: Number(p.fps ?? 16),
            maxFrames: Number(p.maxFrames ?? 24),
            startSec: p.startSec !== undefined ? Number(p.startSec) : undefined,
            durationSec: p.durationSec !== undefined ? Number(p.durationSec) : undefined,
          });
          if (!extracted.frameDataUrls.length) {
            throw new Error('import_video_to_sprite_clip: no frames extracted from video');
          }

          // Assemble extracted video frames into a temporary 1-row horizontal sheet and run Core-Mass Foot-Lock stabilization!
          const firstBuf = await loadImageToRgbaBuffer(extracted.frameDataUrls[0]);
          const fw = firstBuf.width;
          const fh = firstBuf.height;
          const nFrames = extracted.frameDataUrls.length;
          const sheetData = new Uint8ClampedArray(fw * nFrames * fh * 4);
          for (let fi = 0; fi < nFrames; fi++) {
            const fBuf = fi === 0 ? firstBuf : await loadImageToRgbaBuffer(extracted.frameDataUrls[fi]);
            const copyW = Math.min(fw, fBuf.width);
            const copyH = Math.min(fh, fBuf.height);
            for (let y = 0; y < copyH; y++) {
              for (let x = 0; x < copyW; x++) {
                const si = (y * fBuf.width + x) * 4;
                const di = (y * (fw * nFrames) + (fi * fw + x)) * 4;
                sheetData[di] = fBuf.data[si];
                sheetData[di + 1] = fBuf.data[si + 1];
                sheetData[di + 2] = fBuf.data[si + 2];
                sheetData[di + 3] = fBuf.data[si + 3];
              }
            }
          }

          const stabilized = sliceAndStabilizeSpriteSheet(
            { width: fw * nFrames, height: fh, data: sheetData },
            {
              cols: nFrames,
              rows: 1,
              frameCount: nFrames,
              cellSize: Number(p.cellSize ?? 320),
              targetBodyHeight: p.targetBodyHeight !== undefined ? Number(p.targetBodyHeight) : undefined,
              removeBackground: p.removeBackground !== false,
              keyColor: p.keyColor ?? 'auto',
              despill: p.despill !== false,
            }
          );

          const clipName = String(p.clipName ?? 'video_clip');
          const clipFrames = stabilized.frames.map((fr, idx) => {
            const pngUrl = rgbaBufferToPngDataUrl(fr.rgba);
            const asset = store.upsertImageAsset({
              name: `${clipName}_v${idx}.png`,
              mimeType: 'image/png',
              dataUrl: pngUrl,
            });
            return { assetId: asset.assetId, durationFrames: 1, scaleX: 1, scaleY: 1, events: [] };
          });

          const nodeId = String(p.nodeId ?? makeId('vid-hero'));
          const existing = useEditorStore.getState().project.nodes[nodeId];
          const nextClip = { name: clipName, fps: extracted.fps, loop: p.loop !== false, frames: clipFrames };

          if (existing) {
            store.patchNodes([
              {
                id: nodeId,
                patch: {
                  spriteClips: {
                    activeClip: p.setActive !== false ? clipName : (existing.spriteClips?.activeClip ?? clipName),
                    clips: { ...(existing.spriteClips?.clips ?? {}), [clipName]: nextClip },
                    ghostTrail: existing.spriteClips?.ghostTrail,
                  },
                },
              },
            ]);
          } else {
            const disp = Number(p.displaySize ?? 280);
            store.batchUpsertNodes([
              {
                id: nodeId,
                name: String(p.name ?? `Video Sprite (${clipName})`),
                type: 'slot',
                parentId: p.parentId ?? null,
                x: Number(p.x ?? 220),
                y: Number(p.y ?? 200),
                width: disp,
                height: disp,
                pivotX: 0.5,
                pivotY: 0.92,
                opacity: 1,
                fills: [],
                strokes: [],
                effects: [],
                spriteClips: { activeClip: clipName, clips: { [clipName]: nextClip } },
              },
            ]);
          }

          result = {
            nodeId,
            clipName,
            extractedFrames: clipFrames.length,
            fps: extracted.fps,
            cellSize: stabilized.cellSize,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'export_skeletal_playable': {
          const curProject = useEditorStore.getState().project;
          const prefix = String(p.prefix ?? 'hero');
          const rootId = String(p.rootNodeId ?? `${prefix}_root`);
          const rootNode = curProject.nodes[rootId];
          if (!rootNode) throw new Error(`export_skeletal_playable: rootNode "${rootId}" not found`);

          const preview = buildSkeletalPlayableHtml({
            rootNode,
            project: curProject,
            bones: p.bones ?? resolveBoneMapFromPrefix(prefix),
            style: (p.style ?? 'heroic') as SkeletalStyle,
            heroName: p.heroName ?? rootNode.name,
            title: p.title,
          });

          if (p.outputPath && window.predatorDesktop?.writeExportDirect) {
            const written = await window.predatorDesktop.writeExportDirect(String(p.outputPath), {
              content: preview.html,
            });
            result = {
              filePath: written.filePath,
              nodeCount: preview.nodeCount,
              clipNames: preview.clipNames,
            };
          } else {
            result = {
              nodeCount: preview.nodeCount,
              clipNames: preview.clipNames,
              htmlLength: preview.html.length,
            };
          }
          break;
        }

        case 'create_rpg_equipment': {
          const kind = (p.kind ?? 'sword') as RpgEquipmentKind;
          const tier = (p.tier ?? 'steel') as RpgTier;
          const gridSize = Number(p.gridSize ?? 32);
          const displayScale = Number(p.displayScale ?? 4);
          const gen = generateRpgEquipmentSprite({
            kind,
            tier,
            gridSize,
            outlineStyle: p.outlineStyle ?? 'selective',
          });
          const nodeId = String(p.id ?? makeId(`eq-${tier}-${kind}`));
          store.batchUpsertNodes([
            {
              id: nodeId,
              name: String(p.name ?? `${tier.toUpperCase()} ${kind}`),
              type: 'pixel-sprite',
              parentId: p.parentId ?? null,
              x: Number(p.x ?? 120),
              y: Number(p.y ?? 120),
              width: gridSize * displayScale,
              height: gridSize * displayScale,
              pivotX: gen.gripPivot.pivotX,
              pivotY: gen.gripPivot.pivotY,
              pixelSprite: gen.pixelSprite,
              opacity: 1,
              fills: [],
              strokes: [],
              effects: [],
            },
          ]);
          result = {
            nodeId,
            kind,
            tier,
            gridSize,
            gripPivot: gen.gripPivot,
            paletteSize: gen.pixelSprite.palette.length,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'generate_palette_variants': {
          const sourceId = String(p.sourceNodeId ?? '');
          const curProject = useEditorStore.getState().project;
          const srcNode = curProject.nodes[sourceId];
          if (!srcNode || srcNode.type !== 'pixel-sprite' || !srcNode.pixelSprite) {
            throw new Error(`generate_palette_variants: pixel-sprite node "${sourceId}" not found`);
          }
          const tiers: Array<RpgTier | 'holy'> = Array.isArray(p.tiers) && p.tiers.length > 0
            ? p.tiers
            : ['fire', 'ice', 'poison', 'shadow', 'gold'];
          const gap = Number(p.gap ?? 24);
          const created: Array<{ nodeId: string; tier: string }> = [];
          const nodesToUpsert: any[] = [];

          tiers.forEach((tier, idx) => {
            const remapped = remapPixelSpriteToTier(srcNode.pixelSprite!, tier);
            const vid = `${sourceId}_${tier}`;
            nodesToUpsert.push({
              id: vid,
              name: `${srcNode.name} (${tier.toUpperCase()})`,
              type: 'pixel-sprite',
              parentId: p.parentId !== undefined ? p.parentId : srcNode.parentId,
              x: Math.round((p.x ?? srcNode.x) + (idx + 1) * (srcNode.width + gap)),
              y: Math.round(p.y ?? srcNode.y),
              width: srcNode.width,
              height: srcNode.height,
              pivotX: srcNode.pivotX ?? 0.5,
              pivotY: srcNode.pivotY ?? 0.5,
              pixelSprite: remapped,
              opacity: 1,
              fills: [],
              strokes: [],
              effects: [],
            });
            created.push({ nodeId: vid, tier });
          });

          store.batchUpsertNodes(nodesToUpsert);
          result = {
            sourceNodeId: sourceId,
            variantCount: created.length,
            variants: created,
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'create_dungeon_tileset': {
          const biome = (p.biome ?? 'crypt') as DungeonBiome;
          const tileSize = Number(p.tileSize ?? 32);
          const displayScale = Number(p.displayScale ?? 3);
          const tiles = generateDungeonTileset({ biome, tileSize, seed: Number(p.seed ?? 42) });
          const startX = Number(p.x ?? 80);
          const startY = Number(p.y ?? 80);
          const disp = tileSize * displayScale;
          const gap = Number(p.gap ?? 16);

          const nodesToUpsert = tiles.map((t, idx) => ({
            id: `${p.prefix ?? 'tile'}_${t.name}`,
            name: t.name,
            type: 'pixel-sprite' as const,
            parentId: p.parentId ?? null,
            x: startX + idx * (disp + gap),
            y: startY,
            width: disp,
            height: disp,
            pixelSprite: t.pixelSprite,
            opacity: 1,
            fills: [],
            strokes: [],
            effects: [],
          }));
          store.batchUpsertNodes(nodesToUpsert);
          result = {
            biome,
            tileSize,
            tileCount: tiles.length,
            tileIds: nodesToUpsert.map((n) => n.id),
            revision: useEditorStore.getState().project.revision ?? 1,
          };
          break;
        }

        case 'add_audio_track': {
          const tl = store.ensureTimeline();
          let peaks = p.waveformPeaks as number[] | undefined;
          let durationFrames = p.durationFrames as number | undefined;
          if (p.filePath && window.predatorDesktop?.analyzeAudioFile) {
            const info = await window.predatorDesktop.analyzeAudioFile(p.filePath);
            peaks = info.waveformPeaks;
            if (!durationFrames) {
              durationFrames = Math.max(1, Math.round(info.durationSec * tl.fps));
            }
          }
          const id = p.id ?? makeId('audio');
          store.upsertAudioTrack({
            id,
            name: p.name ?? (p.filePath ? p.filePath.split(/[\\/]/).pop() : 'Audio Clip'),
            filePath: p.filePath,
            startFrame: p.startFrame ?? 0,
            durationFrames,
            volume: p.volume ?? 1,
            fadeInFrames: p.fadeInFrames ?? 0,
            fadeOutFrames: p.fadeOutFrames ?? 0,
            waveformPeaks: peaks,
          });
          result = { id, durationFrames, peaksCount: peaks?.length ?? 0 };
          break;
        }

        case 'set_sequence': {
          store.setProjectSequence(p.entries ?? []);
          result = { sequenceLength: (p.entries ?? []).length };
          break;
        }

        case 'load_font': {
          if (!p.filePath) throw new Error('filePath is required for load_font');
          const loaded = await window.predatorDesktop!.readFontAsDataUrl!(p.filePath);
          const family = p.family ?? loaded.family;
          const fontId = p.id ?? makeId('font');
          store.upsertProjectFont({
            id: fontId,
            family,
            filePath: p.embed === false ? p.filePath : undefined,
            dataUrl: p.embed === false ? undefined : loaded.dataUrl,
          });
          result = { id: fontId, family, embedded: p.embed !== false };
          break;
        }

        case 'duplicate_nodes': {
          const newIds = store.duplicateNodes(p.nodeIds ?? [], {
            cols: p.cols,
            rows: p.rows,
            gapX: p.gapX,
            gapY: p.gapY,
          });
          const rev = useEditorStore.getState().project.revision ?? 1;
          result = formatBatchIdsResponse(newIds, rev, 'duplicatedIds', Boolean(p.verbose));
          break;
        }

        case 'manage_art_style': {
          const op = String(p.op ?? 'get');
          const nodes = store.project.nodes;
          const pick = (ids?: string[]): SceneNode[] =>
            ids?.length
              ? ids.map((id) => {
                  if (!nodes[id]) throw new Error(`Node not found: ${id}`);
                  return nodes[id];
                })
              : Object.values(nodes);
          const report = (style: ArtStyle, ids?: string[]) => {
            const all = pick(ids).filter((n) => n.pixelSprite || n.spriteClips?.render3d || n.spriteClips?.paintedVfx || n.dungeonKit);
            const issues = all.flatMap((n) => checkNodeStyle(n, style));
            return { spritesChecked: all.length, matching: all.length - new Set(issues.map((i) => i.nodeId)).size, issueCount: issues.length, issues: issues.slice(0, 60) };
          };
          const requireStyle = (): ArtStyle => {
            if (!artStyle) throw new Error('No art style is set. Use op "set" first.');
            return artStyle;
          };

          if (op === 'get') {
            result = { artStyle: artStyle ?? null };
          } else if (op === 'clear') {
            store.setArtStyle(undefined);
            result = { artStyle: null, note: 'Existing art keeps its colors.' };
          } else if (op === 'check') {
            result = report(requireStyle(), p.nodeIds);
          } else if (op === 'apply') {
            const { palette } = requireStyle();
            if (!palette) throw new Error('The art style has no palette to apply.');
            const recolored: string[] = [];
            const targets = pick(p.nodeIds);
            store.beginBatch();
            try {
              for (const node of targets) {
                if (!node.pixelSprite) continue;
                const pixelSprite = snapSpriteToPalette(node.pixelSprite, palette);
                if (pixelSprite === node.pixelSprite) continue;
                store.updateNode(node.id, { pixelSprite });
                recolored.push(node.id);
              }
            } finally {
              useEditorStore.getState().endBatch();
            }
            const after = useEditorStore.getState().project;
            const left = recolored.concat(p.nodeIds ?? []).flatMap((id) => checkNodeStyle(after.nodes[id], requireStyle()));
            result = { recolored, remainingIssues: left.filter((i, n) => left.findIndex((o) => o.nodeId === i.nodeId && o.check === i.check) === n).slice(0, 60), revision: after.revision };
          } else if (op === 'set') {
            const { palette, paletteFromNodeIds, paletteImagePath, maxColors = 32, ...patch } = (p.style ?? {}) as Record<string, any>;
            if ([palette, paletteFromNodeIds, paletteImagePath].filter(Boolean).length > 1) {
              throw new Error('Give only one of palette, paletteFromNodeIds and paletteImagePath.');
            }
            let colors: string[] | undefined = palette ? resolvePalette(palette) : undefined;
            if (paletteFromNodeIds?.length) {
              const found: string[] = [];
              for (const node of pick(paletteFromNodeIds)) found.push(...(await collectNodeColors(node)));
              colors = resolvePalette(condensePalette(found, maxColors));
            } else if (paletteImagePath) {
              const loaded = await window.predatorDesktop?.readImageAsDataUrl(String(paletteImagePath));
              if (!loaded?.dataUrl) throw new Error(`Could not read image: ${paletteImagePath}`);
              colors = resolvePalette(condensePalette(await collectImageColors(loaded.dataUrl), maxColors));
            }
            const next: ArtStyle = {
              ...(artStyle ?? { name: 'Game style' }),
              ...patch,
              ...(patch.sizes ? { sizes: { ...artStyle?.sizes, ...patch.sizes } } : {}),
              ...(patch.camera ? { camera: { ...artStyle?.camera, ...patch.camera } } : {}),
              ...(colors ? { palette: colors } : {}),
            };
            store.setArtStyle(next);
            const { issues: _all, ...existing } = report(next);
            result = {
              artStyle: next,
              ...(colors ? { paletteAdvice: paletteAdvice(colors) } : {}),
              existingArt: existing,
              note: existing.issueCount ? 'Existing art was not changed. op "check" lists the differences, op "apply" recolors it.' : undefined,
              revision: useEditorStore.getState().project.revision,
            };
          } else {
            throw new Error(`Unknown op "${op}". Use get, set, clear, check or apply.`);
          }
          break;
        }

        case 'manage_design_tokens': {
          if (p.op === 'delete' && p.tokenId) {
            store.deleteToken(p.tokenId);
            result = { deleted: p.tokenId };
          } else {
            result = store.upsertToken(p.token);
          }
          break;
        }

        // ===================================================================
        // 2D LINE ANIMATION & STORYBOARD BRIDGE HANDLERS
        // ===================================================================
        case 'get_timeline_info': {
          const tl = store.ensureTimeline(p.pageId);
          result = {
            fps: tl.fps,
            totalFrames: tl.totalFrames,
            currentFrame: tl.currentFrame,
            loop: tl.loop,
            onionSkin: tl.onionSkin,
            activeCelLayerId: tl.activeCelLayerId,
            celLayers: tl.celLayers.map((l) => ({
              id: l.id,
              name: l.name,
              visible: l.visible,
              holdPreviousCel: l.holdPreviousCel,
              populatedFrames: Object.keys(l.frames).map(Number),
            })),
            cameraKeyframes: tl.cameraKeyframes,
            shots: tl.shots,
          };
          break;
        }

        case 'configure_timeline': {
          store.ensureTimeline();
          if (p.currentFrame !== undefined) store.setCurrentFrame(p.currentFrame);
          store.updateTimelineConfig({
            ...(p.fps !== undefined ? { fps: p.fps } : {}),
            ...(p.totalFrames !== undefined ? { totalFrames: p.totalFrames } : {}),
            ...(p.loop !== undefined ? { loop: p.loop } : {}),
          });
          if (p.onionSkin) store.updateOnionSkin(p.onionSkin);
          result = useEditorStore.getState().project.pages.find((pg) => pg.id === store.project.activePageId)?.timeline;
          break;
        }

        case 'manage_cel_layer': {
          if (p.op === 'create') {
            result = store.addCelLayer(p.name ?? 'New Cel Layer', Boolean(p.holdPreviousCel));
          } else if (p.op === 'select' && p.layerId) {
            store.selectCelLayer(p.layerId);
            result = { activeCelLayerId: p.layerId };
          } else if (p.op === 'clear' && p.frame !== undefined) {
            store.clearCelFrame(p.frame, p.layerId);
            result = { clearedFrame: p.frame };
          } else if (p.op === 'update' && p.layerId) {
            store.updateCelLayer(p.layerId, p.patch ?? {});
            result = { updated: p.layerId };
          }
          break;
        }

        case 'draw_cel_strokes': {
          store.setWorkspaceMode('animation');
          if (p.framesMap && typeof p.framesMap === 'object') {
            let totalAdded = 0;
            for (const [frameStr, strokesArr] of Object.entries(p.framesMap)) {
              const fIdx = Number(frameStr);
              const normalized = (strokesArr as any[]).map((s) => ({
                id: s.id ?? makeId('ink'),
                points: s.points,
                color: s.color ?? '#f8fafc',
                width: s.width ?? 5,
                opacity: s.opacity ?? 1,
                taperStart: s.taperStart ?? 0.3,
                taperEnd: s.taperEnd ?? 0.5,
                smoothing: s.smoothing ?? 0.5,
              }));
              store.addBrushStrokesToCel(normalized, fIdx, p.layerId);
              totalAdded += normalized.length;
            }
            result = { framesUpdated: Object.keys(p.framesMap).length, strokesAdded: totalAdded };
          } else {
            const normalized = (p.strokes ?? []).map((s: any) => ({
              id: s.id ?? makeId('ink'),
              points: s.points,
              color: s.color ?? '#f8fafc',
              width: s.width ?? 5,
              opacity: s.opacity ?? 1,
              taperStart: s.taperStart ?? 0.3,
              taperEnd: s.taperEnd ?? 0.5,
              smoothing: s.smoothing ?? 0.5,
            }));
            store.addBrushStrokesToCel(normalized, p.frame, p.layerId);
            result = { frame: p.frame ?? store.ensureTimeline().currentFrame, strokesAdded: normalized.length };
          }
          break;
        }

        case 'set_camera_keyframe': {
          store.upsertCameraKeyframe({
            frame: p.frame,
            x: p.x ?? 0,
            y: p.y ?? 0,
            zoom: p.zoom ?? 1,
            rotation: p.rotation ?? 0,
            shake: p.shake ?? 0,
            easing: p.easing ?? 'ease-in-out',
          });
          result = { frame: p.frame };
          break;
        }

        case 'set_node_keyframe': {
          store.upsertNodeKeyframe(p.nodeId, {
            frame: p.frame,
            x: p.x,
            y: p.y,
            scale: p.scale,
            rotation: p.rotation,
            opacity: p.opacity,
          });
          result = { nodeId: p.nodeId, frame: p.frame };
          break;
        }

        case 'manage_story_shot': {
          if (p.projectSubtitleStyle) {
            store.setProjectSubtitleStyle(p.projectSubtitleStyle);
          }
          if (p.op === 'delete' && p.shotId) {
            store.deleteStoryShot(p.shotId);
            result = { deleted: p.shotId };
          } else if (p.shot) {
            const shotPayload = {
              ...p.shot,
              style: p.shot.subtitleStyle ?? p.shot.style,
            };
            result = store.upsertStoryShot(shotPayload);
          } else {
            result = { subtitleStyleUpdated: Boolean(p.projectSubtitleStyle) };
          }
          break;
        }

        case 'capture_screenshot': {
          const latest = useEditorStore.getState().project;
          const targetId = p.targetNodeId as string | undefined;
          if (targetId && !latest.nodes[targetId]) {
            throw new Error(`Node not found for capture_screenshot: "${targetId}"`);
          }
          const scale = Number(p.scale ?? 1);
          const page = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const targetNode =
            (targetId ? latest.nodes[targetId] : undefined) ??
            (page?.rootIds[0] ? latest.nodes[page.rootIds[0]] : undefined);

          if (!targetNode) throw new Error('No target node or root frame available on active page to capture.');

          // 1. Multi-frame contact sheet mode (`frames: [0, 12, 24, ...]` + `crop`, `columns`, `labels`)
          if (Array.isArray(p.frames) && p.frames.length > 0) {
            const frameIndices: number[] = p.frames.map(Number);
            const layout = computeContactSheetLayout({
              frameCount: frameIndices.length,
              sourceWidth: targetNode.width,
              sourceHeight: targetNode.height,
              crop: p.crop,
              columns: p.columns,
              scale,
              maxSize: p.maxSize,
              labels: p.labels,
            });

            const sheet = document.createElement('canvas');
            sheet.width = layout.sheetW;
            sheet.height = layout.sheetH;
            const sctx = sheet.getContext('2d')!;
            sctx.fillStyle = '#050811';
            sctx.fillRect(0, 0, sheet.width, sheet.height);

            // Render at >= layout.renderScale (or 1x when cropping small regions for crispness)
            const frameRenderScale = p.crop ? Math.max(layout.renderScale, Math.min(2, scale)) : layout.renderScale;

            for (let i = 0; i < frameIndices.length; i++) {
              const fIdx = frameIndices[i];
              const fUrl = await renderNodeToRasterDataUrl(
                targetNode,
                latest,
                'png',
                frameRenderScale,
                p.background ?? page?.background,
                { animationFrame: fIdx, includeSubtitles: p.includeSubtitles ?? true }
              );
              const fImg = await loadImageFromDataUrl(fUrl);
              const sx = Math.round(layout.cropX * frameRenderScale);
              const sy = Math.round(layout.cropY * frameRenderScale);
              const sw = Math.max(1, Math.round(layout.cropW * frameRenderScale));
              const sh = Math.max(1, Math.round(layout.cropH * frameRenderScale));

              const col = i % layout.cols;
              const row = Math.floor(i / layout.cols);
              const ox = col * layout.cellW;
              const oy = row * layout.cellH;
              sctx.drawImage(fImg, sx, sy, sw, sh, ox, oy, layout.cellW, layout.cellH);

              if (layout.showLabels) {
                sctx.fillStyle = 'rgba(6, 10, 20, 0.78)';
                sctx.fillRect(ox + 6, oy + 6, 72, 22);
                sctx.fillStyle = '#38bdf8';
                sctx.font = 'bold 12px monospace';
                sctx.fillText(`F#${fIdx}`, ox + 12, oy + 21);
              }
            }

            const outUrl = encodeCanvasToFastPngDataUrl(sheet);
            result = {
              nodeId: targetNode.id,
              name: `${targetNode.name} (Contact Sheet: ${frameIndices.length} frames)`,
              animationFrame: null,
              frames: frameIndices,
              columns: layout.cols,
              cropped: Boolean(p.crop),
              width: sheet.width,
              height: sheet.height,
              mimeType: 'image/png',
              base64: outUrl.replace(/^data:image\/png;base64,/, ''),
            };
            break;
          }

          // 2. Single frame render (+ optional crop, compareWith, maxSize)
          const rawUrl = await renderNodeToRasterDataUrl(
            targetNode,
            latest,
            'png',
            scale,
            p.background ?? page?.background,
            {
              animationFrame: p.animationFrame,
              includeSubtitles: p.includeSubtitles ?? true,
            }
          );

          let workCanvas: HTMLCanvasElement | null = null;
          let outW = Math.round(targetNode.width * scale);
          let outH = Math.round(targetNode.height * scale);
          let diffPercent: number | undefined;

          if (p.crop || p.compareWith || p.maxSize) {
            const baseImg = await loadImageFromDataUrl(rawUrl);
            const sx = p.crop ? Math.max(0, Math.round(p.crop.x * scale)) : 0;
            const sy = p.crop ? Math.max(0, Math.round(p.crop.y * scale)) : 0;
            const sw = p.crop ? Math.max(1, Math.round(p.crop.width * scale)) : baseImg.width;
            const sh = p.crop ? Math.max(1, Math.round(p.crop.height * scale)) : baseImg.height;

            const cropped = document.createElement('canvas');
            cropped.width = sw;
            cropped.height = sh;
            cropped.getContext('2d')!.drawImage(baseImg, sx, sy, sw, sh, 0, 0, sw, sh);
            workCanvas = cropped;
            outW = sw;
            outH = sh;

            if (p.compareWith) {
              const refUrl = String(p.compareWith).startsWith('data:')
                ? String(p.compareWith)
                : (await window.predatorDesktop!.readImageAsDataUrl(String(p.compareWith))).dataUrl;
              const refImg = await loadImageFromDataUrl(refUrl);
              const refCanvas = document.createElement('canvas');
              refCanvas.width = sw;
              refCanvas.height = sh;
              const rctx = refCanvas.getContext('2d')!;
              rctx.drawImage(refImg, 0, 0, sw, sh);

              const curPixels = workCanvas.getContext('2d')!.getImageData(0, 0, sw, sh).data;
              const refPixels = rctx.getImageData(0, 0, sw, sh).data;
              const diffCanvas = document.createElement('canvas');
              diffCanvas.width = sw;
              diffCanvas.height = sh;
              const dctx = diffCanvas.getContext('2d')!;
              const diffImgData = dctx.createImageData(sw, sh);
              let diffCount = 0;
              for (let i = 0; i < curPixels.length; i += 4) {
                const delta =
                  Math.abs(curPixels[i] - refPixels[i]) +
                  Math.abs(curPixels[i + 1] - refPixels[i + 1]) +
                  Math.abs(curPixels[i + 2] - refPixels[i + 2]);
                if (delta > 18) {
                  diffCount++;
                  diffImgData.data[i] = 244;
                  diffImgData.data[i + 1] = 63;
                  diffImgData.data[i + 2] = 94;
                  diffImgData.data[i + 3] = 255;
                } else {
                  diffImgData.data[i] = Math.round(curPixels[i] * 0.25);
                  diffImgData.data[i + 1] = Math.round(curPixels[i + 1] * 0.25);
                  diffImgData.data[i + 2] = Math.round(curPixels[i + 2] * 0.25);
                  diffImgData.data[i + 3] = 255;
                }
              }
              dctx.putImageData(diffImgData, 0, 0);
              diffPercent = Number(((diffCount / Math.max(1, sw * sh)) * 100).toFixed(3));

              const sideBySide = document.createElement('canvas');
              sideBySide.width = sw * 3;
              sideBySide.height = sh;
              const sbCtx = sideBySide.getContext('2d')!;
              sbCtx.drawImage(workCanvas, 0, 0);
              sbCtx.drawImage(refCanvas, sw, 0);
              sbCtx.drawImage(diffCanvas, sw * 2, 0);
              workCanvas = sideBySide;
              outW = sideBySide.width;
              outH = sideBySide.height;
            }

            if (p.maxSize && Math.max(outW, outH) > Number(p.maxSize)) {
              const ratio = Number(p.maxSize) / Math.max(outW, outH);
              const nw = Math.max(1, Math.round(outW * ratio));
              const nh = Math.max(1, Math.round(outH * ratio));
              const resized = document.createElement('canvas');
              resized.width = nw;
              resized.height = nh;
              resized.getContext('2d')!.drawImage(workCanvas, 0, 0, nw, nh);
              workCanvas = resized;
              outW = nw;
              outH = nh;
            }
          }

          const finalUrl = workCanvas ? encodeCanvasToFastPngDataUrl(workCanvas) : rawUrl;
          const base64 = finalUrl.replace(/^data:image\/png;base64,/, '');
          result = {
            nodeId: targetNode.id,
            name: targetNode.name,
            animationFrame: p.animationFrame ?? page?.timeline?.currentFrame ?? null,
            width: outW,
            height: outH,
            ...(diffPercent !== undefined ? { diffPercent } : {}),
            mimeType: 'image/png',
            base64,
          };
          break;
        }

        case 'export_asset': {
          const latest = useEditorStore.getState().project;
          if (!p.nodeId || !latest.nodes[p.nodeId]) {
            throw new Error(`Node not found for export_asset: "${p.nodeId}"`);
          }
          const node = latest.nodes[p.nodeId];
          const format = (p.format ?? 'png') as 'png' | 'svg' | 'webp' | 'pdf' | 'html-css';
          const scale = Number(p.scale ?? 2);
          const includeSubtitles = Boolean(p.includeSubtitles);

          if (format === 'svg') {
            const svg = exportNodeToSvg(node, latest, { animationFrame: p.animationFrame, includeSubtitles });
            result = await window.predatorDesktop!.writeExportDirect(p.outputPath, { content: svg });
          } else if (format === 'html-css') {
            const web = exportNodeToWebHtmlCss(node, latest);
            const savedHtml = await window.predatorDesktop!.writeExportDirect(p.outputPath, { content: web.html });
            const cssPath = String(p.outputPath).replace(/\.html?$/i, '') + '.css';
            await window.predatorDesktop!.writeExportDirect(cssPath, { content: web.css });
            result = { htmlPath: savedHtml.filePath, cssPath };
          } else if (format === 'pdf') {
            const svg = exportNodeToSvg(node, latest, { animationFrame: p.animationFrame, includeSubtitles });
            result = await window.predatorDesktop!.exportSvgToPdf(p.outputPath, svg, node.width, node.height, true);
          } else {
            const dataUrl = await renderNodeToRasterDataUrl(node, latest, format, scale, undefined, {
              animationFrame: p.animationFrame,
              includeSubtitles,
            });
            result = await window.predatorDesktop!.writeExportDirect(p.outputPath, { base64DataUrl: dataUrl });
          }
          break;
        }

        case 'export_frames': {
          const latest = useEditorStore.getState().project;
          const page = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const tl = store.ensureTimeline();
          const stage = (p.nodeId ? latest.nodes[p.nodeId] : undefined) ?? latest.nodes[page.rootIds[0]];
          if (!stage) throw new Error('Stage frame not found for export_frames');

          const startF = Math.max(0, p.range?.[0] ?? 0);
          const endF = Math.min(tl.totalFrames - 1, p.range?.[1] ?? tl.totalFrames - 1);
          const scale = Number(p.scale ?? 1);
          const format = (p.format ?? 'png') as 'png' | 'webp';
          const includeSubtitles = Boolean(p.includeSubtitles ?? true);
          const bakeCamera = Boolean(p.bakeCamera ?? true);

          const files: Array<{ filename: string; base64DataUrl: string }> = [];
          for (let f = startF; f <= endF; f++) {
            const dataUrl = await renderNodeToRasterDataUrl(stage, latest, format, scale, page.background, {
              animationFrame: f,
              bakeCamera,
              includeSubtitles,
            });
            files.push({
              filename: `frame_${String(f).padStart(4, '0')}.${format}`,
              base64DataUrl: dataUrl,
            });
          }

          const saved = await window.predatorDesktop!.writeMultipleFilesDirect(p.outputDir, files);
          result = { outputDir: saved.outputDir, frameCount: files.length, range: [startF, endF] };
          break;
        }

        case 'export_layers': {
          const latest = useEditorStore.getState().project;
          const page = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const stage = (p.nodeId ? latest.nodes[p.nodeId] : undefined) ?? latest.nodes[page.rootIds[0]];
          if (!stage) throw new Error('Stage frame not found for export_layers');

          const bundle = await exportStageAsLayeredBundle(
            stage,
            latest,
            Number(p.scale ?? 1),
            Number(p.frame ?? 0)
          );
          const saved = await window.predatorDesktop!.writeMultipleFilesDirect(p.outputDir, bundle.files);
          result = { outputDir: saved.outputDir, layerCount: bundle.layerCount, files: saved.files };
          break;
        }

        case 'export_video': {
          const runEncode = async (signal?: AbortSignal, reportProgress?: (pct: number, msg: string) => void) => {
            const latest = useEditorStore.getState().project;
            const format = (p.format ?? 'mp4') as 'mp4' | 'webm' | 'gif';
            const scale = Number(p.scale ?? 1);
            const includeSubtitles = Boolean(p.includeSubtitles ?? true);
            const bakeCamera = Boolean(p.bakeCamera ?? true);

            const frameBase64List: string[] = [];
            let fps = 24;
            const audioSpecs: Array<{ filePath: string; startSec: number; volume: number; fadeInSec?: number; fadeOutSec?: number; durationSec?: number }> = [];

            // Support multi-page sequence OR single active page timeline!
            if (p.useSequence && latest.sequence?.length) {
              let globalFrameOffset = 0;
              for (const seqEntry of latest.sequence) {
                const pg = latest.pages.find((x) => x.id === seqEntry.pageId);
                if (!pg) continue;
                const tl = pg.timeline;
                fps = p.fps ?? tl?.fps ?? 24;
                const stage = latest.nodes[pg.rootIds[0]];
                if (!stage) continue;

                const sStart = seqEntry.startFrame ?? 0;
                const sEnd = seqEntry.endFrame ?? (tl ? tl.totalFrames - 1 : 0);
                for (let f = sStart; f <= sEnd; f++) {
                  if (signal?.aborted) throw new Error('Video export canceled');
                  const bg = format === 'webm' && p.transparent ? undefined : pg.background;
                  const projForPage = { ...latest, activePageId: pg.id };
                  const dataUrl = await renderNodeToRasterDataUrl(stage, projForPage, 'png', scale, bg, {
                    animationFrame: f,
                    bakeCamera,
                    includeSubtitles,
                    subtitleStyleOverride: p.subtitleStyle,
                  });
                  frameBase64List.push(dataUrl);
                }

                for (const aud of tl?.audioTracks ?? []) {
                  if (aud.filePath) {
                    audioSpecs.push({
                      filePath: aud.filePath,
                      startSec: (globalFrameOffset + aud.startFrame) / fps,
                      volume: aud.volume,
                      fadeInSec: aud.fadeInFrames ? aud.fadeInFrames / fps : undefined,
                      fadeOutSec: aud.fadeOutFrames ? aud.fadeOutFrames / fps : undefined,
                      durationSec: aud.durationFrames ? aud.durationFrames / fps : undefined,
                    });
                  }
                }
                globalFrameOffset += sEnd - sStart + 1;
              }
            } else {
              const page = latest.pages.find((pg) => pg.id === (p.pageId ?? latest.activePageId)) ?? latest.pages[0];
              const tl = store.ensureTimeline(page.id);
              fps = Number(p.fps ?? tl.fps ?? 24);
              const stage = (p.nodeId ? latest.nodes[p.nodeId] : undefined) ?? latest.nodes[page.rootIds[0]];
              if (!stage) throw new Error('Stage frame not found for export_video');

              const startF = Math.max(0, p.range?.[0] ?? 0);
              const endF = Math.min(tl.totalFrames - 1, p.range?.[1] ?? tl.totalFrames - 1);
              const total = Math.max(1, endF - startF + 1);

              for (let f = startF; f <= endF; f++) {
                if (signal?.aborted) throw new Error('Video export canceled');
                reportProgress?.(((f - startF) / total) * 80, `Rendering frame ${f + 1}/${endF + 1}`);
                const bg = format === 'webm' && p.transparent ? undefined : page.background;
                const projForPage = { ...latest, activePageId: page.id };
                const dataUrl = await renderNodeToRasterDataUrl(stage, projForPage, 'png', scale, bg, {
                  animationFrame: f,
                  bakeCamera,
                  includeSubtitles,
                  subtitleStyleOverride: p.subtitleStyle,
                });
                frameBase64List.push(dataUrl);
              }

              for (const aud of tl.audioTracks ?? []) {
                if (aud.filePath) {
                  audioSpecs.push({
                    filePath: aud.filePath,
                    startSec: Math.max(0, aud.startFrame - startF) / fps,
                    volume: aud.volume,
                    fadeInSec: aud.fadeInFrames ? aud.fadeInFrames / fps : undefined,
                    fadeOutSec: aud.fadeOutFrames ? aud.fadeOutFrames / fps : undefined,
                    durationSec: aud.durationFrames ? aud.durationFrames / fps : undefined,
                  });
                }
              }
            }

            const tTotal0 = performance.now();
            reportProgress?.(85, `Encoding ${format.toUpperCase()} with FFmpeg...`);
            const encoded = await window.predatorDesktop!.encodeVideoWithFfmpeg!({
              frameBase64List,
              fps,
              format,
              outputPath: p.outputPath,
              crf: p.crf,
              audioBitrate: p.audioBitrate,
              audioTracks: audioSpecs,
            });
            return {
              filePath: encoded.filePath,
              format: encoded.format,
              fps,
              framesEncoded: frameBase64List.length,
              audioTracksMixed: audioSpecs.length,
              encodeDurationMs: encoded.encodeDurationMs ?? Math.round(performance.now() - tTotal0),
              fileSizeBytes: encoded.fileSizeBytes ?? null,
            };
          };

          if (p.asyncJob) {
            const job = studioJobManager.startJob('export_video', ({ signal, reportProgress }) =>
              runEncode(signal, reportProgress)
            );
            result = { jobId: job.jobId, status: job.status };
          } else {
            result = await runEncode();
          }
          break;
        }

        case 'export_unity_bundle': {
          const latest = useEditorStore.getState().project;
          if (!p.nodeId || !latest.nodes[p.nodeId]) {
            throw new Error(`Node not found for export_unity_bundle: "${p.nodeId}"`);
          }
          const node = latest.nodes[p.nodeId];
          const scale = Number(p.scale ?? 2);
          const bundle = exportNodeToUnityBundle(node, latest, scale);
          const pngDataUrl = await renderNodeToRasterDataUrl(node, latest, 'png', scale);

          const extraFiles = await unityBundleFiles(bundle, node, latest, scale);
          const safeBase = node.name.replace(/[^a-zA-Z0-9_-]/g, '_') || node.id;
          result = await window.predatorDesktop!.writeUnityBundleDirect(p.outputDir, safeBase, {
            uxml: bundle.uxml,
            uss: bundle.uss,
            uguiJson: bundle.uguiJson,
            previewDataUrl: pngDataUrl,
            extraFiles,
          });
          break;
        }

        case 'export_cutscene_bundle': {
          const latest = useEditorStore.getState().project;
          const page = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const tl = store.ensureTimeline();
          const stage = (p.nodeId ? latest.nodes[p.nodeId] : undefined) ?? latest.nodes[page.rootIds[0]];
          if (!stage) throw new Error('No stage frame found on active page for cutscene export.');
          const safeBase = stage.name.replace(/[^a-zA-Z0-9_-]/g, '_') || stage.id;
          const bundle = await exportTimelineToSpriteSheetBundle(
            stage,
            latest,
            tl,
            Number(p.scale ?? 0.5),
            Boolean(p.includeSubtitles ?? true)
          );
          const atlasFiles = bundle.atlasPages.map((ap) => ({
            filename: `${safeBase}_${ap.filename}`,
            base64DataUrl: ap.base64DataUrl,
          }));
          result = await window.predatorDesktop!.writeMultipleFilesDirect(p.outputDir, [
            ...atlasFiles,
            { filename: `${safeBase}_cutscene_unity.json`, content: bundle.unityCutsceneJson },
            ...bundle.framePngs,
          ]);
          break;
        }

        case 'save_project': {
          const latest = useEditorStore.getState().project;
          const filePath = p.filePath ?? latest.filePath;
          if (!filePath) throw new Error('filePath is required when project has not been saved yet.');
          const saveCopy = Boolean(p.saveCopy);
          const payloadProject = saveCopy
            ? { ...latest, filePath: latest.filePath }
            : { ...latest, filePath };
          const saved = await window.predatorDesktop!.writeProjectDirect(filePath, payloadProject);
          if (!saveCopy) {
            store.setProjectFilePath(saved.filePath);
          }
          result = { filePath: saved.filePath, saveCopy };
          break;
        }

        case 'open_project': {
          const loaded: { project: PredatorProject } = await window.predatorDesktop!.readProjectDirect(p.filePath);
          store.loadProject(loaded.project);
          result = { name: loaded.project.name, pages: loaded.project.pages.length };
          break;
        }

        case 'compare_screen_vs_export': {
          // Wait one animation frame for React CanvasArtboard useEffect to finish painting
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const latest = useEditorStore.getState().project;
          const page = latest.pages.find((pg) => pg.id === latest.activePageId) ?? latest.pages[0];
          const node = (p.nodeId ? latest.nodes[p.nodeId] : undefined) ?? latest.nodes[page.rootIds[0]];
          if (!node) throw new Error('Target node not found for screen-vs-export comparison');

          const domCanvas = document.querySelector(`[data-node-id="${node.id}"] canvas`) as HTMLCanvasElement | null;
          if (!domCanvas) throw new Error(`Live screen canvas element not mounted for ${node.id}`);

          const w = node.width;
          const h = node.height;

          // Sample live screen canvas scaled to 1x logical pixels
          const cScreen = document.createElement('canvas');
          cScreen.width = w;
          cScreen.height = h;
          const ctxScreen = cScreen.getContext('2d')!;
          ctxScreen.drawImage(domCanvas, 0, 0, w, h);
          const screenData = ctxScreen.getImageData(0, 0, w, h).data;

          // Render actual PNG export and decode back
          const exportedPngUrl = await renderNodeToRasterDataUrl(node, latest, 'png', 1, undefined, {
            animationFrame: page.timeline ? page.timeline.currentFrame : undefined,
            bakeCamera: Boolean(page.timeline),
            includeSubtitles: Boolean(page.timeline && useEditorStore.getState().workspaceMode === 'animation'),
          });

          const expImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = exportedPngUrl;
          });

          const cExp = document.createElement('canvas');
          cExp.width = w;
          cExp.height = h;
          const ctxExp = cExp.getContext('2d')!;
          ctxExp.drawImage(expImg, 0, 0, w, h);
          const expData = ctxExp.getImageData(0, 0, w, h).data;

          const totalPixels = w * h;
          let diffPixels = 0;
          for (let i = 0; i < screenData.length; i += 4) {
            const dr = Math.abs(screenData[i] - expData[i]);
            const dg = Math.abs(screenData[i + 1] - expData[i + 1]);
            const db = Math.abs(screenData[i + 2] - expData[i + 2]);
            const da = Math.abs(screenData[i + 3] - expData[i + 3]);
            if (dr > 3 || dg > 3 || db > 3 || da > 3) {
              diffPixels++;
            }
          }
          const diffPercent = Number(((diffPixels / Math.max(1, totalPixels)) * 100).toFixed(4));
          result = { nodeId: node.id, width: w, height: h, totalPixels, diffPixels, diffPercent };
          break;
        }

        // =====================================================================
        // v4.0 PIXEL STUDIO (PIXELLAB-GRADE CHARACTERS, ANIMATIONS & EXPORT)
        // =====================================================================
        case 'create_pixel_character': {
          const recipe: PixelCharacterRecipe = {
            name: payload.name,
            archetype: payload.archetype ?? 'knight',
            bodyType: payload.bodyType,
            gridSize: payload.gridSize ?? 32,
            gridWidth: payload.gridWidth,
            gridHeight: payload.gridHeight,
            perspective: payload.perspective ?? '3/4-top-down',
            directions: payload.directions ?? 4,
            animations: payload.animations ?? ['idle', 'walk', 'attack'],
            outlineStyle: payload.outlineStyle ?? 'selective',
            shadingStyle: payload.shadingStyle ?? 'hue-shifted',
            weapon: payload.weapon,
            hat: payload.hat,
            cape: payload.cape,
            colors: payload.colors,
            seed: payload.seed ?? 1,
            canvasFit: payload.canvasFit ?? 'expand',
          };
          const pixelSprite = generatePixelCharacterSprite(recipe);
          const displayScale = Math.max(1, Number(payload.displayScale ?? 8));
          const created = store.createNode({
            type: 'pixel-sprite',
            id: payload.id,
            name: payload.name ?? `Pixel ${recipe.archetype}`,
            parentId: payload.parentId ?? null,
            x: payload.x ?? 80,
            y: payload.y ?? 80,
            width: payload.width ?? pixelSprite.gridWidth * displayScale,
            height: payload.height ?? pixelSprite.gridHeight * displayScale,
            fills: [],
            strokes: [],
            pixelSprite,
          });
          result = {
            nodeId: created.id,
            name: created.name,
            gridWidth: pixelSprite.gridWidth,
            gridHeight: pixelSprite.gridHeight,
            perspective: pixelSprite.perspective,
            directions: pixelSprite.directions,
            animations: Object.keys(pixelSprite.animations),
            canvasPad: pixelSprite.canvasPad,
            paletteSize: pixelSprite.palette.length,
            quality: summarizeQuality(pixelSprite),
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'animate_pixel_character': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          if (!hasCharacterRecipe(node.pixelSprite)) {
            // Without a recipe the generator would draw its default knight over imported/AI art.
            throw new Error(
              'animate_pixel_character only works on characters made with create_pixel_character. This sprite is an effect, AI-generated or imported and has no skeleton.'
            );
          }
          const ps: PixelSpriteData = structuredClone(node.pixelSprite);
          const animName = String(payload.animation ?? 'walk');
          addCharacterClips(
            ps,
            [{ name: animName, frameCount: payload.frameCount, fps: payload.fps, loop: payload.loop }],
            payload.directions ?? ps.directions
          );
          const clip = ps.animations[animName];
          if (payload.setActive !== false) {
            ps.activeAnimation = animName;
          }
          store.updateNode(node.id, { pixelSprite: ps, ...resizeForCanvasPad(node, node.pixelSprite, ps) });
          result = {
            nodeId: node.id,
            animation: animName,
            fps: clip.fps,
            loop: clip.loop,
            directions: Object.keys(clip.framesByDirection),
            gridWidth: ps.gridWidth,
            gridHeight: ps.gridHeight,
            quality: summarizeQuality(ps, animName),
            refreshedEquipment: refreshEquipmentLayers(node.id),
            frameCount: Object.values(clip.framesByDirection)[0]?.length ?? 0,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'rotate_pixel_character': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          const ps: PixelSpriteData = structuredClone(node.pixelSprite);
          const targetDirs: PixelDirection[] = Array.isArray(payload.directions)
            ? payload.directions
            : payload.directions === 8
              ? [...ALL_8_DIRECTIONS]
              : [...FOUR_DIRECTIONS];

          ps.directions = targetDirs;
          if (hasCharacterRecipe(ps)) {
            addCharacterClips(
              ps,
              Object.entries(ps.animations).map(([name, clip]) => ({
                name,
                frameCount: Object.values(clip.framesByDirection)[0]?.length ?? 4,
                fps: clip.fps,
                loop: clip.loop,
              })),
              targetDirs
            );
          } else {
            for (const existingClip of Object.values(ps.animations)) {
              // Mirror / propagate existing frames for custom raster-pixelized sprites
              const baseFrames =
                existingClip.framesByDirection[ps.activeDirection] ??
                Object.values(existingClip.framesByDirection)[0] ??
                [];
              for (const d of targetDirs) {
                if (!existingClip.framesByDirection[d]) {
                  const shouldFlip = d === 'W' || d === 'SW' || d === 'NW';
                  existingClip.framesByDirection[d] = baseFrames.map((f) => {
                    if (!shouldFlip) return { ...f };
                    const g = decodePixelGridRle(f.rleBase64, ps.gridWidth, ps.gridHeight);
                    return { ...f, rleBase64: encodePixelGridRle(flipPixelGridHorizontal(g, ps.gridWidth, ps.gridHeight)) };
                  });
                }
              }
            }
          }
          if (!targetDirs.includes(ps.activeDirection)) {
            ps.activeDirection = targetDirs[0];
          }
          store.updateNode(node.id, { pixelSprite: ps, ...resizeForCanvasPad(node, node.pixelSprite, ps) });
          result = {
            nodeId: node.id,
            directions: ps.directions,
            refreshedEquipment: refreshEquipmentLayers(node.id),
            animations: Object.keys(ps.animations),
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'get_render_source': {
          const node = store.project.nodes[String(payload.nodeId)];
          const source = node?.pixelSprite?.render3d ?? node?.spriteClips?.render3d;
          if (!source) throw new Error(`Node ${payload.nodeId} was not made by create_character or create_sprite_from_3d. Use equip_pixel_item for other pixel characters.`);
          const worn = node!.childIds.map((id) => store.project.nodes[id]).flatMap((n) => n?.pixelSprite?.equipment3d ?? n?.spriteClips?.equipment3d ?? []);
          result = { ...source, worn: worn.flatMap((e) => e.spec ?? []), wornWithoutSpec: worn.filter((e) => !e.spec).map((e) => e.label) };
          break;
        }

        case 'import_rendered_sprites': {
          const { style, gridSize } = payload as { style: 'pixel' | 'painted'; gridSize: number };
          const body = payload.body as RenderManifest | null;
          const items = (payload.items ?? []) as RenderedItem[];
          const readAtlases = (m: RenderManifest): Promise<RgbaImage[]> =>
            Promise.all(
              m.clips.map(async (clip) => {
                const loaded = await window.predatorDesktop?.readImageAsDataUrl(`${payload.dir}/${clip.file}`);
                if (!loaded?.dataUrl) throw new Error(`Could not read rendered atlas ${clip.file}`);
                return loadImageToRgbaBuffer(loaded.dataUrl);
              })
            );
          // Convert everything before touching the scene, so a failure leaves nothing half done.
          const buildArt = async (m: RenderManifest): Promise<Partial<SceneNode> & Pick<SceneNode, 'type'>> => {
            const atlases = await readAtlases(m);
            const pivot = { pivotX: 0.5, pivotY: 1 - m.pivotFromBottom / m.gridHeight, fills: [], strokes: [] };
            if (style === 'pixel') {
              const pixelSprite = pixelSpriteFromRender(m, atlases, {
                maxColors: payload.maxColors,
                lockPalette: payload.lockPalette,
                outlineStyle: payload.outlineStyle,
              });
              return { ...pivot, type: 'pixel-sprite', pixelSprite };
            }
            const clips: NonNullable<SceneNode['spriteClips']>['clips'] = {};
            m.clips.forEach((clip, c) => {
              m.directions.forEach((dir, row) => {
                const name = `${clip.name}_${dir}`;
                const frames = Array.from({ length: clip.frames }, (_f, col) => {
                  const { assetId } = store.upsertImageAsset({
                    name: `${name}_${col}.png`,
                    mimeType: 'image/png',
                    dataUrl: rgbaBufferToPngDataUrl(cutRenderFrame(m, c, atlases[c], row, col)),
                  });
                  const events: SpriteClipEvent[] = (clip.hitFrames ?? [clip.hitFrame]).includes(col) ? [{ type: 'hit' }] : [];
                  return { assetId, durationFrames: Math.max(1, Math.round(60 * (clip.durations?.[col] ?? 1 / clip.fps))), events };
                });
                clips[name] = { name, fps: 60, loop: clip.loop, frames }; // fine enough for short freezes
              });
            });
            return { ...pivot, type: 'slot', spriteClips: { activeClip: Object.keys(clips)[0], clips, pixelsPerUnit: gridSize } };
          };
          const bodyArt = body && (await buildArt(body));
          const itemArt: Array<Awaited<ReturnType<typeof buildArt>>> = [];
          for (const item of items) itemArt.push(await buildArt(item));

          const replaced = payload.replaceNodeId ? store.project.nodes[String(payload.replaceNodeId)] : undefined;
          if (payload.replaceNodeId && !replaced) throw new Error(`Character not found any more: ${payload.replaceNodeId}`);
          const warnings: string[] = [];
          let characterId = String(payload.characterNodeId ?? '');
          store.beginBatch();
          try {
            if (body && bodyArt) {
              const timing = Object.fromEntries(
                body.clips
                  .filter((cl) => cl.hitFrame != null || cl.moveSpeed || cl.muzzles)
                  .map((cl) => [cl.name, { ...(cl.hitFrame != null ? { hitFrame: cl.hitFrame } : {}), ...((cl.hitFrames?.length ?? 0) > 1 ? { hitFrames: cl.hitFrames } : {}), ...(cl.moveSpeed ? { moveSpeed: cl.moveSpeed } : {}), ...(cl.muzzles ? { muzzles: cl.muzzles } : {}) }])
              );
              const render3d = {
                job: payload.job,
                style,
                gridWidth: body.gridWidth,
                gridHeight: body.gridHeight,
                canvasPad: body.canvasPad,
                timing,
                ...(style === 'pixel' ? { maxColors: payload.maxColors, lockPalette: payload.lockPalette } : {}),
              };
              if (bodyArt.pixelSprite) bodyArt.pixelSprite.render3d = render3d;
              if (bodyArt.spriteClips) bodyArt.spriteClips.render3d = render3d;
              const scale = payload.displayScale ?? 1;
              if (replaced) {
                characterId = replaced.id;
                warnings.push(...redrawCharacter(replaced, bodyArt, body));
              } else characterId = store.createNode({
                ...bodyArt,
                id: payload.id,
                name: String(payload.name ?? '3D character'),
                parentId: payload.parentId ?? null,
                x: payload.x ?? 80,
                y: payload.y ?? 80,
                width: body.gridWidth * scale,
                height: body.gridHeight * scale,
              }).id;
            }

            const layers = items.map((item, i) => {
              const project = useEditorStore.getState().project;
              const character = project.nodes[characterId];
              const source = character?.pixelSprite?.render3d ?? character?.spriteClips?.render3d;
              if (!character || !source) throw new Error(`3D character not found: ${characterId}`);
              const known = character.childIds.map((id) => project.nodes[id]?.spriteClips?.equipment3d).find((e) => e?.slot === item.slot)?.tips;
              const tips = { ...known, ...Object.fromEntries(item.clips.filter((cl) => cl.tip).map((cl) => [cl.name, cl.tip!])) };
              const equipment3d = { slot: item.slot, label: item.name, spec: item.spec, tips };
              const art = itemArt[i];
              if (art.pixelSprite) art.pixelSprite.equipment3d = equipment3d;
              if (art.spriteClips) art.spriteClips.equipment3d = equipment3d;
              const patch = { ...art, name: `${character.name} - ${item.name}`, ...equipmentLayerBox(character, source, item) };
              const old = character.childIds.find((id) => {
                const child = project.nodes[id];
                return (child?.pixelSprite?.equipment ?? child?.pixelSprite?.equipment3d ?? child?.spriteClips?.equipment3d)?.slot === item.slot;
              });
              if (old) {
                const oldAssets = Object.values(project.nodes[old].spriteClips?.clips ?? {}).flatMap((cl) => cl.frames.map((f) => f.assetId));
                useEditorStore.getState().updateNode(old, patch);
                dropUnusedAssets(oldAssets);
              }
              const nodeId = old ?? useEditorStore.getState().createNode({ ...patch, parentId: characterId }).id;
              return { nodeId, slot: item.slot, item: item.name, replacedPrevious: Boolean(old), gridWidth: item.gridWidth, gridHeight: item.gridHeight };
            });

            if (layers.length) warnings.push(...followWeapon(characterId));

            result = {
              nodeId: characterId,
              style,
              ...(body && bodyArt
                ? {
                    gridWidth: body.gridWidth,
                    gridHeight: body.gridHeight,
                    directions: body.directions,
                    clips: body.clips.map((cl) => (style === 'pixel' ? cl.name : `${cl.name}_<direction>`)),
                    frameCount: body.clips.reduce((n, cl) => n + cl.frames, 0) * body.directions.length,
                    hasSkeleton: body.clips.every((cl) => Boolean(cl.skeleton)),
                    timing: useEditorStore.getState().project.nodes[characterId]?.[style === 'pixel' ? 'pixelSprite' : 'spriteClips']?.render3d?.timing,
                    ...(bodyArt.pixelSprite ? { paletteSize: bodyArt.pixelSprite.palette.length, quality: summarizeQuality(bodyArt.pixelSprite) } : {}),
                  }
                : {}),
              items: layers,
              ...(warnings.length ? { warnings } : {}),
              revision: useEditorStore.getState().project.revision,
            };
          } finally {
            useEditorStore.getState().endBatch();
          }
          break;
        }

        case 'equip_pixel_item': {
          const node = store.project.nodes[String(payload.characterNodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Character pixel-sprite not found: ${payload.characterNodeId}`);
          }
          if (node.pixelSprite.equipment || node.pixelSprite.equipment3d || node.pixelSprite.characterRecipe?.kind === 'vfx') {
            throw new Error('Items can only be equipped on a character, not on an effect or another item.');
          }
          const slot = (payload.slot ?? 'main-hand') as EquipmentSlot;
          if (Boolean(payload.itemNodeId) === Boolean(payload.kind)) throw new Error('Pass either kind (built-in item) or itemNodeId (your own art).');

          const bare = slot === 'main-hand' ? removeBuiltInWeapon(node.pixelSprite, Boolean(payload.allowRegenerate)) : null;
          const character = bare ?? node.pixelSprite;

          let spec: PixelEquipmentSpec;
          if (payload.kind) {
            spec = builtInItemSpec(character, slot, payload.kind as RpgEquipmentKind, (payload.tier ?? 'steel') as RpgTier, payload.sizeFactor);
          } else {
            const itemNode = store.project.nodes[String(payload.itemNodeId)];
            if (!itemNode?.pixelSprite) throw new Error(`Item pixel-sprite not found: ${payload.itemNodeId}`);
            const item = itemNode.pixelSprite;
            spec = customItemSpec(character, slot, item, {
              label: itemNode.name,
              grip: [payload.gripX ?? (itemNode.pivotX ?? 0.5) * item.gridWidth, payload.gripY ?? (itemNode.pivotY ?? 0.5) * item.gridHeight],
              itemAngleDeg: payload.itemAngleDeg,
              rotate: payload.rotate,
              sizeFactor: payload.sizeFactor,
            });
          }
          if (payload.anchors) spec.anchors = payload.anchors;

          // Build first: a failure must leave the character untouched.
          const layer = buildEquipmentLayer(character, spec);
          if (bare) {
            store.updateNode(node.id, { pixelSprite: bare, ...resizeForCanvasPad(node, node.pixelSprite, bare) });
            refreshEquipmentLayers(node.id);
          }
          const worn = useEditorStore.getState().project.nodes[node.id];
          const old = worn.childIds.find((id) => {
            const sprite = useEditorStore.getState().project.nodes[id]?.pixelSprite;
            return (sprite?.equipment ?? sprite?.equipment3d)?.slot === slot;
          });
          const box = equipmentLayerBox(worn, character, layer);
          const name = `${node.name} - ${spec.label}`;
          let layerId = old;
          if (old) {
            useEditorStore.getState().updateNode(old, { name, pixelSprite: layer, ...box });
          } else {
            layerId = useEditorStore.getState().createNode({
              type: 'pixel-sprite',
              name,
              parentId: node.id,
              ...box,
              fills: [],
              strokes: [],
              pixelSprite: layer,
            }).id;
          }
          result = {
            layerNodeId: layerId,
            characterNodeId: node.id,
            slot,
            item: spec.label,
            replacedPrevious: Boolean(old),
            removedBuiltInWeapon: Boolean(bare),
            sameCanvasAsCharacter: layer.gridWidth === character.gridWidth && layer.gridHeight === character.gridHeight,
            gridWidth: layer.gridWidth,
            gridHeight: layer.gridHeight,
            quality: summarizeQuality(layer),
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'check_pixel_quality': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          let allowedPalette: string[] | undefined;
          if (typeof payload.allowedPalette === 'string') {
            allowedPalette = PIXEL_PALETTES[payload.allowedPalette];
            if (!allowedPalette) throw new Error(`Unknown palette "${payload.allowedPalette}". Available: ${Object.keys(PIXEL_PALETTES).join(', ')}`);
          } else if (Array.isArray(payload.allowedPalette)) {
            allowedPalette = payload.allowedPalette;
          } else {
            allowedPalette = artStyle?.palette;
          }
          for (const a of payload.animations ?? []) {
            if (!node.pixelSprite.animations[a]) throw new Error(`Animation "${a}" not found on ${node.id}`);
          }
          result = {
            nodeId: node.id,
            ...checkPixelSpriteQuality(node.pixelSprite, { profile: payload.profile, animations: payload.animations, allowedPalette }),
          };
          break;
        }

        case 'get_pixel_grid': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          const ps = node.pixelSprite;
          const animName = String(payload.animation ?? ps.activeAnimation);
          const dir = (payload.direction ?? ps.activeDirection) as PixelDirection;
          const clip = ps.animations[animName];
          if (!clip) throw new Error(`Animation "${animName}" not found on ${node.id}`);
          const frames = clip.framesByDirection[dir] ?? [];
          const fIdx = Math.max(0, Math.min(frames.length - 1, Number(payload.frameIndex ?? 0)));
          if (!frames[fIdx]) throw new Error(`Frame ${fIdx} not found for ${animName}/${dir}`);
          const grid = decodePixelGridRle(frames[fIdx].rleBase64, ps.gridWidth, ps.gridHeight);
          const ascii = serializeGridToAscii(grid, ps.gridWidth, ps.gridHeight, ps.palette);
          result = {
            nodeId: node.id,
            animation: animName,
            direction: dir,
            frameIndex: fIdx,
            gridWidth: ps.gridWidth,
            gridHeight: ps.gridHeight,
            legend: ascii.legend,
            rows: ascii.rows,
          };
          break;
        }

        case 'draw_pixels': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          const ps: PixelSpriteData = structuredClone(node.pixelSprite);
          const animName = String(payload.animation ?? ps.activeAnimation);
          const dir = (payload.direction ?? ps.activeDirection) as PixelDirection;
          if (!ps.animations[animName]) {
            ps.animations[animName] = { name: animName, fps: 8, loop: true, framesByDirection: {} };
          }
          if (!ps.animations[animName].framesByDirection[dir]) {
            ps.animations[animName].framesByDirection[dir] = [
              { rleBase64: encodePixelGridRle(new Uint8Array(ps.gridWidth * ps.gridHeight)) },
            ];
          }
          const frames = ps.animations[animName].framesByDirection[dir]!;
          const fIdx = Math.max(0, Number(payload.frameIndex ?? 0));
          while (frames.length <= fIdx) {
            frames.push({ rleBase64: encodePixelGridRle(new Uint8Array(ps.gridWidth * ps.gridHeight)) });
          }
          const grid = payload.clear
            ? new Uint8Array(ps.gridWidth * ps.gridHeight)
            : decodePixelGridRle(frames[fIdx].rleBase64, ps.gridWidth, ps.gridHeight);

          const mirrorX = Boolean(payload.mirrorX);
          const resolveColor = (c?: string | number): number => {
            if (c === undefined || c === null || c === 0 || c === 'transparent' || c === 'none') return 0;
            if (typeof c === 'number') return Math.max(0, Math.min(ps.palette.length, Math.round(c)));
            return findOrAddPaletteColor(ps.palette, c);
          };

          if (payload.asciiPatch?.rows && payload.asciiPatch?.legend) {
            applyAsciiGridPatch(
              grid,
              ps.gridWidth,
              ps.gridHeight,
              ps.palette,
              payload.asciiPatch.rows,
              payload.asciiPatch.legend,
              payload.asciiPatch.offsetX ?? 0,
              payload.asciiPatch.offsetY ?? 0
            );
          }
          if (Array.isArray(payload.pixels)) {
            for (const p of payload.pixels) {
              setPixel(grid, ps.gridWidth, ps.gridHeight, p.x, p.y, resolveColor(p.color), mirrorX);
            }
          }
          if (Array.isArray(payload.lines)) {
            for (const ln of payload.lines) {
              drawPixelLine(grid, ps.gridWidth, ps.gridHeight, ln.x0, ln.y0, ln.x1, ln.y1, resolveColor(ln.color), mirrorX, ln.size ?? 1);
            }
          }
          if (Array.isArray(payload.rects)) {
            for (const r of payload.rects) {
              drawPixelRect(grid, ps.gridWidth, ps.gridHeight, r.x, r.y, r.width, r.height, resolveColor(r.color), r.filled !== false, mirrorX);
            }
          }
          if (Array.isArray(payload.ellipses)) {
            for (const el of payload.ellipses) {
              drawPixelEllipse(grid, ps.gridWidth, ps.gridHeight, el.cx, el.cy, el.rx, el.ry, resolveColor(el.color), el.filled !== false, mirrorX);
            }
          }
          if (payload.floodFill) {
            floodFillPixels(grid, ps.gridWidth, ps.gridHeight, payload.floodFill.x, payload.floodFill.y, resolveColor(payload.floodFill.color));
          }

          frames[fIdx] = { ...frames[fIdx], rleBase64: encodePixelGridRle(grid) };
          store.updateNode(node.id, { pixelSprite: ps });
          result = {
            nodeId: node.id,
            animation: animName,
            direction: dir,
            frameIndex: fIdx,
            paletteSize: ps.palette.length,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'pixel_postprocess': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          const ps: PixelSpriteData = structuredClone(node.pixelSprite);

          // Live palette swap
          if (payload.swapPalette && typeof payload.swapPalette === 'object') {
            for (let i = 0; i < ps.palette.length; i++) {
              const curr = ps.palette[i].toLowerCase();
              for (const [fromHex, toHex] of Object.entries(payload.swapPalette as Record<string, string>)) {
                if (curr === fromHex.toLowerCase()) {
                  ps.palette[i] = toHex.toLowerCase();
                }
              }
            }
          }

          const targetAnims = payload.animation ? [String(payload.animation)] : Object.keys(ps.animations);
          let framesProcessed = 0;
          for (const animName of targetAnims) {
            const clip = ps.animations[animName];
            if (!clip) continue;
            const targetDirs = payload.direction ? [payload.direction as PixelDirection] : (Object.keys(clip.framesByDirection) as PixelDirection[]);
            for (const dir of targetDirs) {
              const fArr = clip.framesByDirection[dir];
              if (!fArr) continue;
              clip.framesByDirection[dir] = fArr.map((f) => {
                let g = decodePixelGridRle(f.rleBase64, ps.gridWidth, ps.gridHeight);
                if (payload.deorphan) g = deorphanPixels(g, ps.gridWidth, ps.gridHeight).grid;
                if (payload.autoShade) g = autoShadePixels(g, ps.gridWidth, ps.gridHeight, ps.palette);
                if (payload.outline && payload.outline !== 'none') {
                  g = applyPixelOutline(g, ps.gridWidth, ps.gridHeight, ps.palette, payload.outline, payload.outlineColor);
                  ps.outlineStyle = payload.outline;
                }
                framesProcessed++;
                return { ...f, rleBase64: encodePixelGridRle(g) };
              });
            }
          }

          store.updateNode(node.id, { pixelSprite: ps });
          result = {
            nodeId: node.id,
            framesProcessed,
            paletteSize: ps.palette.length,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'pixelize_image': {
          let dataUrl = String(payload.dataUrl ?? '');
          if (!dataUrl && payload.filePath) {
            const loaded = await window.predatorDesktop?.readImageAsDataUrl(String(payload.filePath));
            if (!loaded?.dataUrl) throw new Error(`Could not read image: ${payload.filePath}`);
            dataUrl = loaded.dataUrl;
          }
          if (!dataUrl && payload.sourceNodeId) {
            const srcNode = store.project.nodes[String(payload.sourceNodeId)];
            if (srcNode?.imageUrl) dataUrl = srcNode.imageUrl;
            else if (srcNode?.assetId && store.project.assets?.[srcNode.assetId]?.dataUrl) {
              dataUrl = store.project.assets[srcNode.assetId].dataUrl;
            }
          }
          if (!dataUrl) throw new Error('pixelize_image requires filePath, dataUrl, or sourceNodeId');

          const gw = Math.max(8, Math.min(128, Number(payload.gridWidth ?? 32)));
          const gh = Math.max(8, Math.min(128, Number(payload.gridHeight ?? 32)));
          const pix = await pixelizeImageDataUrl(dataUrl, {
            gridWidth: gw,
            gridHeight: gh,
            maxColors: payload.maxColors ?? 16,
            lockPalette: payload.lockPalette,
            removeBackground: payload.removeBackground !== false,
            bgTolerance: payload.bgTolerance ?? 38,
            outlineStyle: payload.outlineStyle ?? 'none',
            deorphan: payload.deorphan !== false,
            sheetCols: payload.sheetCols,
            sheetRows: payload.sheetRows,
          });

          const animName = String(payload.animation ?? 'idle');
          const dir = (payload.direction ?? 'S') as PixelDirection;
          const ps: PixelSpriteData = {
            gridWidth: pix.gridWidth,
            gridHeight: pix.gridHeight,
            perspective: payload.perspective ?? '3/4-top-down',
            directions: [dir],
            palette: pix.palette,
            activeAnimation: animName,
            activeDirection: dir,
            outlineStyle: payload.outlineStyle ?? 'none',
            shadingStyle: 'cel',
            animations: {
              [animName]: {
                name: animName,
                fps: payload.fps ?? 8,
                loop: true,
                framesByDirection: {
                  [dir]: pix.frames.map((rleBase64) => ({ rleBase64 })),
                },
              },
            },
          };

          const displayScale = Math.max(1, Number(payload.displayScale ?? 8));
          const created = store.createNode({
            type: 'pixel-sprite',
            id: payload.id,
            name: payload.name ?? 'Pixelized Sprite',
            parentId: payload.parentId ?? null,
            x: payload.x ?? 80,
            y: payload.y ?? 80,
            width: payload.width ?? ps.gridWidth * displayScale,
            height: payload.height ?? ps.gridHeight * displayScale,
            fills: [],
            strokes: [],
            pixelSprite: ps,
          });
          result = {
            nodeId: created.id,
            gridWidth: ps.gridWidth,
            gridHeight: ps.gridHeight,
            frameCount: pix.frames.length,
            paletteSize: ps.palette.length,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'generate_pixel_ai': {
          const requested = (payload.provider ?? 'auto') as PixelAiProvider;
          const gw = Math.max(16, Math.min(128, Number(payload.gridWidth ?? payload.gridSize ?? 32)));
          const gh = Math.max(16, Math.min(128, Number(payload.gridHeight ?? payload.gridSize ?? 32)));
          const promptText = String(payload.prompt ?? 'fantasy pixel art knight character');
          const perspective: PixelSpriteData['perspective'] = payload.perspective ?? '3/4-top-down';
          const directions = resolveDirections(payload.directions ?? (requested === 'pixellab' ? 1 : undefined), perspective);

          let referenceUrl = payload.referenceImageDataUrl ? String(payload.referenceImageDataUrl) : '';
          if (!referenceUrl && payload.referenceImagePath) {
            const loaded = await window.predatorDesktop?.readImageAsDataUrl(String(payload.referenceImagePath));
            if (!loaded?.dataUrl) throw new Error(`Could not read reference image: ${payload.referenceImagePath}`);
            referenceUrl = loaded.dataUrl;
          }
          if (!referenceUrl && payload.referenceNodeId) {
            const refNode = store.project.nodes[String(payload.referenceNodeId)];
            if (!refNode) throw new Error(`Reference node not found: ${payload.referenceNodeId}`);
            const refSprite = refNode.pixelSprite;
            if (refSprite) {
              const clip = refSprite.animations[refSprite.activeAnimation] ?? Object.values(refSprite.animations)[0];
              const frame = (clip?.framesByDirection.S ?? Object.values(clip?.framesByDirection ?? {})[0])?.[0];
              if (!frame) throw new Error(`Reference sprite has no frames: ${payload.referenceNodeId}`);
              const { gridWidth: rw, gridHeight: rh } = refSprite;
              const small = pixelGridToRgba(decodePixelGridRle(frame.rleBase64, rw, rh), rw, rh, refSprite.palette);
              // Upscale so the model sees clean pixel blocks instead of a thumbnail
              const k = Math.max(1, Math.floor(768 / Math.max(rw, rh)));
              const big = new Uint8ClampedArray(rw * k * rh * k * 4);
              for (let y = 0; y < rh * k; y++) {
                for (let x = 0; x < rw * k; x++) {
                  const si = (Math.floor(y / k) * rw + Math.floor(x / k)) * 4;
                  big.set(small.subarray(si, si + 4), (y * rw * k + x) * 4);
                }
              }
              referenceUrl = rgbaBufferToPngDataUrl({ width: rw * k, height: rh * k, data: big });
            } else {
              referenceUrl = refNode.imageUrl ?? (refNode.assetId ? store.project.assets?.[refNode.assetId]?.dataUrl : undefined) ?? '';
              if (!referenceUrl) throw new Error(`Reference node is not an image or pixel sprite: ${payload.referenceNodeId}`);
            }
          }
          if (referenceUrl && !referenceUrl.startsWith('data:')) {
            referenceUrl = rgbaBufferToPngDataUrl(await loadImageToRgbaBuffer(referenceUrl));
          }

          const choice = resolvePixelAiProvider({
            provider: requested,
            hasGeminiKey: requested === 'auto' && Boolean((await window.predatorDesktop?.hasSavedApiKey?.())?.hasKey),
            hasReference: Boolean(referenceUrl),
            directionCount: directions.length,
          });

          if (choice.provider === 'pixellab') {
            const res = await window.predatorDesktop?.callPixelLabApi?.({
              endpoint: payload.endpoint ?? '/v1/generate-image-pixflux',
              body: {
                description: promptText + stylePrompt(artStyle),
                image_size: { width: gw, height: gh },
                no_background: true,
                ...(payload.extraBody ?? {}),
              },
            });
            if (!res?.ok) throw new Error(res?.error ?? 'PixelLab API request failed');
            const imgB64 = res.data?.image?.base64 ?? res.data?.images?.[0]?.base64;
            if (!imgB64) throw new Error('PixelLab response contained no image base64');
            const made = (await runBridgeAction('pixelize_image', {
              ...payload,
              dataUrl: `data:image/png;base64,${imgB64}`,
              outlineStyle: payload.outlineStyle ?? 'selective',
              direction: directions[0],
              gridWidth: gw,
              gridHeight: gh,
              removeBackground: false,
            })) as Record<string, any>;
            result = { ...made, provider: 'pixellab', directions, warnings: choice.warnings };
            break;
          }

          if (choice.provider === 'gemini') {
            const plan = planDirectionSheet(directions, payload.mirrorLeft !== false);
            const gemRes = await window.predatorDesktop?.generateAiImage({
              prompt: buildDirectionSheetPrompt(promptText, plan, perspective, Boolean(referenceUrl)) + stylePrompt(artStyle),
              referenceImageDataUrl: referenceUrl || undefined,
            });
            if (!gemRes?.ok || !gemRes.dataUrl) {
              throw new Error(
                `Gemini pixel generation failed: ${gemRes?.error ?? 'no image returned'}. Nothing was created. Use provider "local" if you want a built-in template character.`
              );
            }
            const outlineStyle = payload.outlineStyle ?? 'selective';
            const cut = sliceDirectionSheet(await loadImageToRgbaBuffer(gemRes.dataUrl), plan, {
              gridWidth: gw,
              gridHeight: gh,
              maxColors: payload.maxColors,
              lockPalette: payload.lockPalette,
              outlineStyle,
            });
            const displayScale = Math.max(1, Number(payload.displayScale ?? 8));
            const created = useEditorStore.getState().createNode({
              type: 'pixel-sprite',
              id: payload.id,
              name: payload.name ?? 'AI Pixel Sprite',
              parentId: payload.parentId ?? null,
              x: payload.x ?? 80,
              y: payload.y ?? 80,
              width: gw * displayScale,
              height: gh * displayScale,
              fills: [],
              strokes: [],
              pixelSprite: {
                gridWidth: gw,
                gridHeight: gh,
                perspective,
                directions,
                palette: cut.palette,
                activeAnimation: 'idle',
                activeDirection: directions[0],
                outlineStyle,
                shadingStyle: 'cel',
                animations: {
                  idle: {
                    name: 'idle',
                    fps: 8,
                    loop: true,
                    framesByDirection: Object.fromEntries(
                      directions.map((d) => [d, [{ rleBase64: cut.framesByDirection[d]! }]])
                    ),
                  },
                },
              },
            });
            result = {
              nodeId: created.id,
              provider: 'gemini',
              gridWidth: gw,
              gridHeight: gh,
              directions,
              mirroredDirections: plan.mirrored.map((m) => m.dir),
              usedReference: Boolean(referenceUrl),
              paletteSize: cut.palette.length,
              quality: summarizeQuality(created.pixelSprite!),
              warnings: [...choice.warnings, ...cut.warnings],
              revision: useEditorStore.getState().project.revision,
            };
            break;
          }

          // Template generator (infers the archetype from prompt keywords)
          const low = promptText.toLowerCase();
          const inferredArchetype =
            /mage|wizard|witch|sorcerer|büyücü/.test(low)
              ? 'mage'
              : /rogue|ninja|assassin|thief|suikast/.test(low)
                ? 'rogue'
                : /archer|ranger|hunter|okçu/.test(low)
                  ? 'archer'
                  : /robot|mech|cyber|android/.test(low)
                    ? 'robot'
                    : /slime|blob|goo/.test(low)
                      ? 'slime'
                      : /skeleton|undead|iskelet/.test(low)
                        ? 'skeleton'
                        : /villager|farmer|npc|köylü/.test(low)
                          ? 'villager'
                          : 'knight';
          const made = (await runBridgeAction('create_pixel_character', {
            ...payload,
            archetype: payload.archetype ?? inferredArchetype,
            gridWidth: gw,
            gridHeight: gh,
          })) as Record<string, any>;
          result = { ...made, provider: 'local', archetype: payload.archetype ?? inferredArchetype, warnings: choice.warnings };
          break;
        }

        case 'import_dungeon_kit': {
          const m = payload.manifest as Omit<DungeonKitData, 'name' | 'sheets' | 'job'> & {
            sheets: Array<Omit<DungeonKitData['sheets'][number], 'assetId' | 'normalAssetId'> & { file: string; normal?: string }>;
          };
          const read = async (file: string) => {
            const loaded = await window.predatorDesktop?.readImageAsDataUrl(`${payload.dir}/${file}`);
            if (!loaded?.dataUrl) throw new Error(`Could not read rendered picture ${file}`);
            return loaded.dataUrl;
          };
          const pictures = await Promise.all(m.sheets.map(async (sheet) => ({ color: await read(sheet.file), normal: sheet.normal ? await read(sheet.normal) : undefined })));
          const name = String(payload.name ?? 'Dungeon kit');
          const flame = buildPaintedVfx({ ...presetRecipe('flame', undefined), gridSize: m.gridSize, elevation: m.elevation, directions: 1, seed: 1 });
          const add = (n: string, dataUrl: string) => store.upsertImageAsset({ name: `${safeName(name)}_${n}.png`, mimeType: 'image/png', dataUrl }).assetId;
          const kit: DungeonKitData = {
            name,
            gridSize: m.gridSize,
            elevation: m.elevation,
            tileWidth: m.tileWidth,
            tileHeight: m.tileHeight,
            wallRise: m.wallRise,
            lowRise: m.lowRise,
            floorVariants: m.sheets.find((x) => x.name === 'floor')!.count!,
            blobMasks: m.blobMasks,
            sheets: m.sheets.map(({ file: _file, normal: _normal, ...sheet }, i) => ({
              ...sheet,
              assetId: add(sheet.name, pictures[i].color),
              ...(pictures[i].normal ? { normalAssetId: add(`${sheet.name}_n`, pictures[i].normal!) } : {}),
            })),
            props: m.props,
            flame: {
              width: flame.art.width,
              height: flame.art.height,
              pivotX: flame.art.pivot.x / flame.art.width,
              pivotY: flame.art.pivot.y / flame.art.height,
              fps: flame.spriteClips.clips.effect.fps,
              frames: flame.spriteClips.clips.effect.frames.map((f) => f.assetId),
            },
            job: payload.job,
          };
          const shown = await loadImageToRgbaBuffer(pictures[m.sheets.findIndex((x) => x.name === 'props')].color);
          const node = store.createNode({
            type: 'image',
            id: payload.id,
            name,
            parentId: payload.parentId ?? null,
            x: payload.x ?? 80,
            y: payload.y ?? 80,
            width: shown.width,
            height: shown.height,
            assetId: kit.sheets.find((x) => x.name === 'props')!.assetId,
            fills: [],
            strokes: [],
            dungeonKit: kit,
          });
          result = {
            kitId: node.id,
            tile: [kit.tileWidth, kit.tileHeight],
            props: kit.props.map((p) => p.name),
            autotiles: kit.blobMasks.length,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'build_dungeon_room': {
          result = await buildDungeonRoom(
            {
              kitId: findDungeonKit(payload.kitId).id,
              map: payload.map,
              legend: payload.legend,
              seed: payload.seed ?? 1,
              cutaway: payload.cutaway ?? true,
              flames: payload.flames ?? true,
              scale: payload.displayScale ?? 1,
              placed: payload.place ?? [],
            },
            payload
          );
          break;
        }

        case 'edit_dungeon_room': {
          const node = store.project.nodes[String(payload.nodeId)];
          const room = node?.dungeonRoom;
          if (!room) throw new Error(`Node ${payload.nodeId} was not made by build_dungeon_room.`);
          const map = (payload.map ?? room.map).map((r: string) => [...r]) as string[][];
          for (const { x, y, w = 1, h = 1, char } of payload.setCells ?? []) {
            for (let cy = y; cy < y + h; cy++) {
              while (map.length <= cy) map.push([]);
              for (let cx = x; cx < x + w; cx++) {
                while (map[cy].length <= cx) map[cy].push(' ');
                map[cy][cx] = char;
              }
            }
          }
          const { parts: _parts, ...data } = room;
          const moved = new Map(data.placed.filter((p) => store.project.nodes[p.nodeId]?.parentId === node.id).map((p) => [p.nodeId, p]));
          for (const p of payload.place ?? []) moved.set(p.nodeId, p);
          result = await buildDungeonRoom(
            {
              ...data,
              map: map.map((r) => r.join('')),
              kitId: payload.kitId ?? data.kitId,
              legend: payload.legend ? { ...data.legend, ...payload.legend } : data.legend,
              seed: payload.seed ?? data.seed,
              cutaway: payload.cutaway ?? data.cutaway,
              flames: payload.flames ?? data.flames,
              placed: [...moved.values()],
            },
            {},
            node
          );
          (result as Record<string, unknown>).map = useEditorStore.getState().project.nodes[node.id].dungeonRoom!.map;
          break;
        }

        case 'export_dungeon_bundle': {
          const kitNode = findDungeonKit(payload.kitId);
          const kit = kitNode.dungeonKit;
          const rooms = Object.values(store.project.nodes).filter((n) => n.dungeonRoom?.kitId === kitNode.id);
          const taken = new Set<string>();
          const named = rooms.map((n) => {
            const base = safeName(n.name);
            let name = base;
            for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
            taken.add(name);
            return { name, seed: n.dungeonRoom!.seed, layout: layoutRoom(kit, n.dungeonRoom!) };
          });
          const pad = 2;
          const files: Array<{ filename: string; content?: string; base64DataUrl?: string }> = [];
          for (const sheet of kit.sheets) {
            for (const [suffix, assetId] of [['', sheet.assetId], ['_n', sheet.normalAssetId]] as const) {
              if (!assetId) continue;
              const pic = await assetPicture(assetId);
              files.push({ filename: `Textures/${sheet.name}${suffix}.png`, base64DataUrl: rgbaBufferToPngDataUrl(sheet.columns ? padSheet(sheet, pic, pad) : pic) });
            }
          }
          if (kit.flame) {
            const f = kit.flame;
            const strip: Picture = { width: f.width * f.frames.length, height: f.height, data: new Uint8ClampedArray(f.width * f.frames.length * f.height * 4) };
            for (const [i, id] of f.frames.entries()) {
              const pic = await assetPicture(id);
              for (let y = 0; y < f.height; y++) strip.data.set(pic.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), (y * strip.width + i * f.width) * 4);
            }
            files.push({ filename: 'Textures/flame.png', base64DataUrl: rgbaBufferToPngDataUrl(strip) });
          }
          files.push({ filename: 'dungeon.json', content: JSON.stringify(dungeonManifest(kit, named, pad)) });
          for (const [filename, content] of Object.entries(UNITY_RUNTIME)) files.push({ filename, content });
          files.push({ filename: `Editor/PaintedDungeonImporter_${safeName(kit.name)}.cs`, content: unityDungeonImporter(kit.name) });
          if (!window.predatorDesktop?.writeMultipleFilesDirect) throw new Error('Export needs the desktop app.');
          const written = await window.predatorDesktop.writeMultipleFilesDirect(String(payload.outputDir), files as never);
          result = {
            outputDir: written.outputDir,
            files: files.map((f) => f.filename),
            rooms: named.map((r) => r.name),
            unity: `Copy the folder into Assets, then run Tools > PredatorPaint > Import Dungeon (${safeName(kit.name)}). Put PaintedDepthCamera on the camera.`,
          };
          break;
        }

        case 'place_story_scene': {
          const plans = payload.shots as StoryShotPlan[];
          const read = async (file: string) => (await window.predatorDesktop!.readImageAsDataUrl(`${payload.dir}/${file}`)).dataUrl;
          // Read everything first, so a failure leaves nothing half done.
          const pictures = new Map<string, { url: string; width: number; height: number }>();
          const cells = new Map<string, string[]>();
          for (const l of plans.flatMap((s) => s.layers)) {
            if (pictures.has(l.file) || cells.has(l.file)) continue;
            const url = await read(l.file);
            if (l.sheet) cells.set(l.file, await cutSheet(url, l.sheet));
            else {
              const img = await loadImageFromDataUrl(url);
              pictures.set(l.file, { url, width: img.naturalWidth, height: img.naturalHeight });
            }
          }
          const sky = pictures.get(plans[0].layers[0].file)!;
          store.beginBatch();
          try {
            const now = () => useEditorStore.getState();
            let stage = payload.stageNodeId ? now().project.nodes[payload.stageNodeId] : undefined;
            if (stage) {
              const page = now().project.pages.find((pg) => pg.rootIds.includes(stage!.id));
              if (page && page.id !== now().project.activePageId) store.selectPage(page.id);
            } else {
              store.addPage(payload.name, '#000000', true);
              stage = store.createNode({
                type: 'frame', name: payload.name, x: 0, y: 0, width: payload.width, height: payload.height, clipContent: true, cornerRadius: 0, strokes: [], effects: [],
                fills: [{ id: 'story-black', type: 'solid', enabled: true, color: '#000000', opacity: 1 }],
              });
              store.updateTimelineConfig({ fps: payload.fps, totalFrames: 1, stageWidth: payload.width, stageHeight: payload.height, loop: true });
            }
            const stageId = stage.id;
            const timeline = store.ensureTimeline();
            const size = { width: stage.width, height: stage.height, renderWidth: sky.width, renderHeight: sky.height, fps: timeline.fps };
            const known = new Map(timeline.shots.map((s) => [s.name, s]));
            const warnings: string[] = [];
            const laid: LaidShot[] = [];
            const fresh: StoryShotPlan[] = [];
            for (const plan of plans) {
              const old = known.get(plan.name);
              if (!old) {
                fresh.push(plan);
                continue;
              }
              // A shot drawn again keeps its time, so that sound and the shots after it still fit.
              const seconds = (old.endFrame + 1 - old.startFrame) / size.fps;
              if (Math.abs(seconds - plan.seconds) > 1 / size.fps) warnings.push(`${plan.name} keeps its ${Number(seconds.toFixed(2))} s; a replaced shot cannot change its length.`);
              const after = timeline.shots.filter((s) => s.startFrame > old.startFrame).sort((a, b) => a.startFrame - b.startFrame)[0];
              const group = now().project.nodes[stageId].childIds.map((id) => now().project.nodes[id]).find((n) => n?.name === `Shot ${plan.name}`);
              const next = after && (after.transition === 'fade' || after.transition === 'black' ? after.transition : 'cut');
              const [one] = layOutShots([{ ...plan, seconds }, ...(next ? [{ name: '', seconds: 1, layers: [], transition: next } as StoryShotPlan] : [])], { ...size, start: old.startFrame, laterShots: Boolean(after) });
              laid.push(one);
              if (group) store.deleteNodes([group.id]);
              store.deleteStoryShot(old.id);
            }
            if (fresh.length) {
              const start = timeline.shots.length ? Math.max(...timeline.shots.map((s) => s.endFrame)) + 1 : 0;
              const added = layOutShots(fresh, { ...size, start });
              laid.push(...added);
              const before = timeline.shots.find((s) => s.endFrame === start - 1);
              const group = before && now().project.nodes[stageId].childIds.map((id) => now().project.nodes[id]).find((n) => n?.name === `Shot ${before.name}`);
              if (group) {
                // The shot that was the last one so far now has to end.
                const over = Math.round(0.6 * size.fps);
                const how = fresh[0].transition;
                const end = how === 'fade' ? [{ frame: start + over - 1, opacity: 1 }, { frame: start + over, opacity: 0 }] : how === 'black' ? [{ frame: start - over, opacity: 1 }, { frame: start, opacity: 0 }] : [{ frame: start - 1, opacity: 1 }, { frame: start, opacity: 0 }];
                store.setKeyframesBatch({ [group.id]: end.map((e) => ({ ...e, x: 0, y: 0, easing: 'linear' as const })) });
              }
              store.updateTimelineConfig({ totalFrames: added[added.length - 1].end });
            }
            const made: Record<string, { groupId: string; frames: [number, number]; layers: Record<string, string> }> = {};
            for (const shot of laid) {
              const group = store.createNode({ type: 'group', name: `Shot ${shot.name}`, x: 0, y: 0, width: size.width, height: size.height, fills: [], strokes: [] }, stageId);
              const tracks: Record<string, NodeKeyframe[]> = { [group.id]: shot.group };
              const ids: Record<string, string> = {};
              for (const { layer, box, keyframes } of shot.layers) {
                const base = {
                  name: layer.layer, ...box, pivotX: 0.5, pivotY: 0.5, fills: [], strokes: [], blendMode: layer.blend,
                  ...(layer.blink === 'flicker' ? { motions: [{ type: 'flicker' as const, enabled: true, speed: 1, seed: Object.keys(ids).length }] } : {}),
                };
                const node = layer.sheet
                  ? store.createNode({
                      ...base, type: 'slot',
                      spriteClips: {
                        activeClip: 'act',
                        clips: { act: { name: 'act', fps: layer.sheet.fps, loop: layer.sheet.loop, frames: cells.get(layer.file)!.map((dataUrl, i) => ({ assetId: store.upsertImageAsset({ name: `${shot.name}_${layer.layer}_${i}.png`, mimeType: 'image/png', dataUrl }).assetId, durationFrames: 1 })) } },
                      },
                    }, group.id)
                  : store.createNode({ ...base, type: 'image', assetId: store.upsertImageAsset({ name: layer.file, mimeType: 'image/png', dataUrl: pictures.get(layer.file)!.url }).assetId }, group.id);
                ids[layer.layer] = node.id;
                tracks[node.id] = keyframes;
              }
              store.setKeyframesBatch(tracks, true);
              store.upsertStoryShot(shot.shot);
              made[shot.name] = { groupId: group.id, frames: [shot.start, shot.end - 1], layers: ids };
            }
            // Later shots lie on top, so that they can fade in over the ones before.
            const stageNow = now().project.nodes[stageId];
            const starts = new Map(store.ensureTimeline().shots.map((s) => [`Shot ${s.name}`, s.startFrame]));
            const startOf = (id: string) => starts.get(now().project.nodes[id]?.name) ?? 1e9; // texts and other additions stay on top
            const sorted = [...stageNow.childIds].sort((a, b) => startOf(a) - startOf(b));
            if (sorted.some((id, i) => id !== stageNow.childIds[i])) store.updateNode(stageId, (draft) => void (draft.childIds = sorted), false);
            if (payload.subtitleStyle) store.setProjectSubtitleStyle({ ...now().project.subtitleStyle, ...payload.subtitleStyle });
            store.setCurrentFrame(laid[0].start);
            const tl = store.ensureTimeline();
            result = { stageNodeId: stageId, fps: tl.fps, totalFrames: tl.totalFrames, made, ...(warnings.length ? { warnings } : {}), revision: now().project.revision };
          } finally {
            useEditorStore.getState().endBatch();
          }
          break;
        }

        case 'create_painted_vfx': {
          const character = payload.attachTo ? store.project.nodes[String(payload.attachTo)] : undefined;
          if (payload.attachTo && !character) throw new Error(`Character not found: ${payload.attachTo}`);
          if (character && !payload.clip) throw new Error('attachTo needs clip: the character animation the effect belongs to, e.g. "attack".');
          const givenWays = [Boolean(payload.preset), Boolean(payload.layers), Boolean(payload.prompt)].filter(Boolean).length;
          if (givenWays !== 1) throw new Error('Give one of preset, layers, or prompt.');
          const composed = payload.prompt
            ? composePaintedVfxFromPrompt(String(payload.prompt), (payload.element ?? 'arcane') as VfxElement)
            : undefined;
          const resolvedElement = (payload.element ?? composed?.element ?? 'fire') as VfxElement;
          const base: ReturnType<typeof presetRecipe> = payload.preset
            ? presetRecipe(String(payload.preset), payload.element as VfxElement | undefined)
            : composed
              ? { layers: composed.layers, frames: composed.frames, fps: composed.fps, loop: composed.loop }
              : { layers: payload.layers as PaintedVfxLayer[], frames: 12, fps: 16, loop: false };
          const feel = payload.feel ?? base.feel;
          const look = VFX_ELEMENTS[resolvedElement];
          const clip = String(payload.clip ?? '');
          const byItself = Boolean(payload.preset && PAINTED_VFX_PRESETS[String(payload.preset)]?.atWeapon);
          const at: PaintedVfxRecipe['at'] = !character || payload.at === 'ground' ? undefined : (payload.at ?? (byItself && weaponTip(character, 'main-hand', clip) ? 'main-hand' : undefined));
          // Without a known muzzle, about where a gun ends when it is aimed.
          const raw = byItself && character && !at ? moveLayers(base.layers, [0.45, 0, 0.7], 1) : base.layers;
          let delay: number = payload.delay ?? 0;
          // One-shots start at the hit of an attack; a swing begins just before, so that it passes the target then.
          if (character && payload.delay === undefined && (at || !(payload.loop ?? base.loop))) {
            const hit = character!.spriteClips?.render3d?.timing?.[clip]?.hitFrame ?? 0;
            const host = Object.entries(character!.spriteClips?.clips ?? {}).find(([name]) => name.replace(/_[A-Z]+$/, '') === clip)?.[1];
            delay = host ? host.frames.slice(0, hit).reduce((n, f) => n + Math.max(1, f.durationFrames || 1), 0) / host.fps : 0;
            if (!at && base.layers.some((l) => l.type === 'slash')) delay = Math.max(0, delay - 0.12);
          }
          const layers = raw.map((l) => ({
            ...l,
            colors: l.colors?.length ? l.colors : [...(l.type === 'smoke' ? look.smoke : look.colors)],
            ...(payload.noOutline ? { outline: false } : {}),
          }));
          checkVfxLayers(layers);
          const job = character?.spriteClips?.render3d?.job;
          const recipe: PaintedVfxRecipe = {
            layers,
            look: job?.look ?? payload.look,
            frames: payload.frames ?? base.frames,
            fps: payload.fps ?? base.fps,
            loop: payload.loop ?? base.loop,
            gridSize: job?.gridSize ?? payload.gridSize ?? 192,
            elevation: job?.cameraElevation ?? payload.elevation ?? 40,
            directions: isDirectional(layers) ? (payload.directions ?? 8) : 1,
            seed: payload.seed ?? 1,
            ...(character ? { clip, delay, ...(at ? { at } : {}) } : {}),
            ...(feel ? { feel } : {}),
          };
          const scale = character ? character.width / character.spriteClips!.render3d!.gridWidth : (payload.displayScale ?? 1);
          // x and y are the ground point of a free effect; an attached one stands on the character's.
          const ground = character
            ? { x: (character.pivotX ?? 0.5) * character.width, y: (character.pivotY ?? 0.5) * character.height }
            : { x: payload.x ?? 300, y: payload.y ?? 300 };
          // What lies on the ground around a character must not cover its feet, so it becomes a node of its own behind it.
          const back = character ? layers.filter((l) => l.behind) : [];
          const front = layers.filter((l) => !back.includes(l));
          const parts = [front, back].filter((part) => part.some((l) => !l.hidden));
          if (!parts.length) throw new Error('The effect is empty: every layer is hidden.');
          const drawable = parts.length;
          const drawn = parts.map((part) => {
            const own: PaintedVfxRecipe = { ...recipe, layers: part, ...(part === back ? { behind: true } : {}) };
            if (part === back && drawable > 1) delete own.feel; // the front part already says it
            return { own, made: buildPaintedVfx(own, character) };
          });
          const nodes = drawn.map(({ own, made: { art, spriteClips } }, i) => store.createNode({
            type: 'slot',
            id: payload.id && i ? `${payload.id}_behind` : payload.id,
            name: `${payload.name ?? `${character ? `${character.name} - ` : ''}${payload.preset ?? 'effect'}`}${own.behind ? ' (behind)' : ''}`,
            parentId: character?.id ?? payload.parentId ?? null,
            x: ground.x - art.pivot.x * scale,
            y: ground.y - art.pivot.y * scale,
            width: art.width * scale,
            height: art.height * scale,
            pivotX: art.pivot.x / art.width,
            pivotY: art.pivot.y / art.height,
            fills: [],
            strokes: [],
            spriteClips,
          }));
          const { made } = drawn[0];
          const { art } = made;
          result = {
            nodeId: nodes[0].id,
            ...(nodes[1] ? { behindNodeId: nodes[1].id } : {}),
            look: recipe.look ?? 'soft',
            frameWidth: art.width,
            frameHeight: art.height,
            frames: recipe.frames,
            fps: recipe.fps,
            loop: recipe.loop,
            ...(feel ? { feel } : {}),
            directional: drawn.some((d) => d.made.turns),
            clips: made.clipNames,
            layers,
            warnings: [...new Set(drawn.flatMap((d) => d.made.warnings))],
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'create_vfx_skill': {
          const name = String(payload.name ?? `${payload.element ?? 'fire'} ${payload.kind ?? 'projectile'}`);
          const wanted = payload.stages as string[] | undefined;
          const stages = skillRecipe((payload.kind ?? 'projectile') as SkillKind, (payload.element ?? 'fire') as VfxElement, name, payload.size ?? 1)
            .filter((s) => !wanted || wanted.includes(s.skill.stage));
          if (!stages.length) throw new Error(`A ${payload.kind} has none of these stages: ${wanted!.join(', ')}`);
          // Drawn first, so that an error leaves nothing half made in the project.
          const drawn = stages.map((s) => {
            const recipe: PaintedVfxRecipe = {
              ...s,
              layers: payload.noOutline ? s.layers.map((l) => ({ ...l, outline: false })) : s.layers,
              look: payload.look,
              gridSize: payload.gridSize ?? 192,
              elevation: payload.elevation ?? 40,
              directions: isDirectional(s.layers) ? (payload.directions ?? 8) : 1,
              seed: payload.seed ?? 1,
            };
            return { recipe, made: buildPaintedVfx(recipe) };
          });
          const scale = payload.displayScale ?? 1;
          const gap = 24;
          const above = Math.max(...drawn.map((d) => d.made.art.pivot.y)) * scale;
          const below = Math.max(...drawn.map((d) => d.made.art.height - d.made.art.pivot.y)) * scale;
          const width = drawn.reduce((n, d) => n + d.made.art.width * scale + gap, -gap);
          store.beginBatch();
          try {
            const group = store.createNode({ type: 'group', id: payload.id, name, parentId: payload.parentId ?? null, x: payload.x ?? 100, y: payload.y ?? 100, width, height: above + below, fills: [], strokes: [] });
            let x = 0;
            const effects = drawn.map(({ recipe, made: { art, spriteClips, warnings } }) => {
              const { stage } = recipe.skill!;
              const node = store.createNode({
                type: 'slot', ...(payload.id ? { id: `${payload.id}_${stage}` } : {}), name: `${name} ${stage}`, parentId: group.id,
                x, y: above - art.pivot.y * scale, width: art.width * scale, height: art.height * scale,
                pivotX: art.pivot.x / art.width, pivotY: art.pivot.y / art.height, fills: [], strokes: [], spriteClips,
              });
              x += art.width * scale + gap;
              const { pass, score, issues } = checkPaintedVfx(recipe);
              return { stage, nodeId: node.id, frames: recipe.frames, fps: recipe.fps, loop: recipe.loop, next: recipe.skill!.next, layers: recipe.layers.map((l) => l.name), quality: { pass, score, issues }, ...(warnings.length ? { warnings } : {}) };
            });
            result = { nodeId: group.id, name, kind: stages[0].skill.kind, effects, revision: useEditorStore.getState().project.revision };
          } finally {
            useEditorStore.getState().endBatch();
          }
          break;
        }

        case 'check_vfx_quality': {
          const { nodes } = store.project;
          const ids: string[] = payload.nodeIds ?? [payload.nodeId];
          const found = ids.flatMap((id) => {
            const node = nodes[String(id)];
            if (!node) throw new Error(`Node not found: ${id}`);
            const own = node.spriteClips?.paintedVfx ? [node] : (node.childIds ?? []).map((c) => nodes[c]).filter((n) => n?.spriteClips?.paintedVfx);
            if (!own.length) throw new Error(`"${node.name}" is no painted effect and has none.`);
            return own;
          });
          const effects = found.map((n) => ({ nodeId: n.id, name: n.name, ...checkPaintedVfx(n.spriteClips!.paintedVfx!) }));
          result = { pass: effects.every((e) => e.pass), effects };
          break;
        }

        case 'edit_painted_vfx': {
          const node = store.project.nodes[String(payload.nodeId)];
          const old = node?.spriteClips?.paintedVfx;
          if (!old) throw new Error(`Node ${payload.nodeId} was not made by create_painted_vfx.`);
          let layers = structuredClone(old.layers) as PaintedVfxLayer[];
          const known = (name: string) => {
            const at = layers.findIndex((l) => l.name === name);
            if (at < 0) throw new Error(`No layer "${name}". Layers: ${layers.map((l) => l.name).join(', ')}`);
            return at;
          };
          if (payload.element) {
            const look = VFX_ELEMENTS[payload.element as VfxElement];
            layers = layers.map((l) => ({ ...l, colors: [...(l.type === 'smoke' ? look.smoke : look.colors)] }));
          }
          for (const { name, newName, ...patch } of payload.updateLayers ?? []) {
            const at = known(name);
            layers[at] = { ...layers[at], ...patch, name: newName ?? name };
          }
          for (const name of payload.removeLayers ?? []) layers.splice(known(name), 1);
          const look = VFX_ELEMENTS[(payload.element ?? 'fire') as VfxElement];
          for (const l of payload.addLayers ?? []) {
            layers.push({ ...l, colors: l.colors?.length ? l.colors : [...(l.type === 'smoke' ? look.smoke : (layers[0]?.colors ?? look.colors))] });
          }
          if (payload.order) {
            const order = payload.order as string[];
            order.forEach(known);
            layers.sort((a, b) => (order.indexOf(a.name) + 1 || 999) - (order.indexOf(b.name) + 1 || 999));
          }
          checkVfxLayers(layers);
          const recipe: PaintedVfxRecipe = { ...old, layers };
          for (const key of ['frames', 'fps', 'loop', 'seed', 'delay', 'look', 'behind', 'feel'] as const) if (payload[key] !== undefined) (recipe as any)[key] = payload[key];
          if (isDirectional(layers) && recipe.directions === 1 && !recipe.clip) recipe.directions = payload.directions ?? artStyle?.directions ?? 8;
          const character = recipe.clip && node.parentId ? store.project.nodes[node.parentId] : undefined;
          const made = buildPaintedVfx(recipe, character);
          const { art } = made;
          const oldAssets = Object.values(node.spriteClips!.clips).flatMap((c) => c.frames.map((f) => f.assetId));
          const scale = node.width / (old.width ?? node.width);
          store.updateNode(node.id, {
            spriteClips: made.spriteClips,
            x: node.x + (node.pivotX ?? 0.5) * node.width - art.pivot.x * scale,
            y: node.y + (node.pivotY ?? 0.5) * node.height - art.pivot.y * scale,
            width: art.width * scale,
            height: art.height * scale,
            pivotX: art.pivot.x / art.width,
            pivotY: art.pivot.y / art.height,
          });
          dropUnusedAssets(oldAssets);
          result = {
            nodeId: node.id,
            frameWidth: art.width,
            frameHeight: art.height,
            frames: recipe.frames,
            fps: recipe.fps,
            loop: recipe.loop,
            clips: made.clipNames,
            layers,
            warnings: made.warnings,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'create_pixel_vfx': {
          const preset = (payload.preset ?? 'explosion') as PixelVfxPreset;
          const pixelSprite = generatePixelVfxSprite({
            preset,
            name: payload.name,
            gridSize: payload.gridSize ?? 32,
            gridWidth: payload.gridWidth,
            gridHeight: payload.gridHeight,
            frameCount: payload.frameCount,
            fps: payload.fps,
            loop: payload.loop,
            element: (payload.element ?? 'default') as PixelVfxElement,
            primaryColor: payload.primaryColor,
            secondaryColor: payload.secondaryColor,
            coreColor: payload.coreColor,
            outlineStyle: payload.outlineStyle ?? 'none',
            seed: payload.seed ?? 1,
          });
          const displayScale = Math.max(1, Number(payload.displayScale ?? 6));
          const created = store.createNode({
            type: 'pixel-sprite',
            id: payload.id,
            name: payload.name ?? `Pixel VFX (${preset})`,
            parentId: payload.parentId ?? null,
            x: payload.x ?? 120,
            y: payload.y ?? 120,
            width: payload.width ?? pixelSprite.gridWidth * displayScale,
            height: payload.height ?? pixelSprite.gridHeight * displayScale,
            blendMode: payload.blendMode ?? 'normal',
            fills: [],
            strokes: [],
            pixelSprite,
          });
          const clip = pixelSprite.animations[preset];
          result = {
            nodeId: created.id,
            name: created.name,
            preset,
            gridWidth: pixelSprite.gridWidth,
            gridHeight: pixelSprite.gridHeight,
            frameCount: clip?.framesByDirection.S?.length ?? 0,
            fps: clip?.fps ?? 12,
            loop: clip?.loop ?? false,
            paletteSize: pixelSprite.palette.length,
            revision: useEditorStore.getState().project.revision,
          };
          break;
        }

        case 'export_pixel_spritesheet': {
          const node = store.project.nodes[String(payload.nodeId)];
          if (!node || node.type !== 'pixel-sprite' || !node.pixelSprite) {
            throw new Error(`Pixel sprite node not found: ${payload.nodeId}`);
          }
          const safeBase = (payload.baseName ?? node.name ?? node.id).replace(/[^a-zA-Z0-9_-]/g, '_');
          const bundle = buildPixelSpriteSheetBundle(safeBase, node.pixelSprite, {
            scale: payload.scale ?? 1,
            padding: payload.padding ?? 0,
            animations: payload.animations,
            directions: payload.directions,
            pixelsPerUnit: payload.pixelsPerUnit,
          });

          const outputDir = String(payload.outputDir ?? '');
          if (!outputDir) throw new Error('export_pixel_spritesheet requires outputDir');

          const filesToWrite: Array<{ filename: string; content?: string; base64DataUrl?: string }> = [
            { filename: `${safeBase}_sheet.png`, base64DataUrl: bundle.pngDataUrl },
            { filename: `${safeBase}_aseprite.json`, content: bundle.asepriteJson },
          ];
          if (payload.includeUnityImporter !== false) {
            filesToWrite.push({
              filename: `Editor/PredatorPixelImporter_${safeBase}.cs`,
              content: bundle.unityImporterCs,
            });
          }

          const saved = await window.predatorDesktop?.writeMultipleFilesDirect(outputDir, filesToWrite);
          result = {
            nodeId: node.id,
            outputDir,
            sheetWidth: bundle.sheetWidth,
            sheetHeight: bundle.sheetHeight,
            cellWidth: bundle.cellWidth,
            cellHeight: bundle.cellHeight,
            frameCount: bundle.frameCount,
            files: saved?.files ?? filesToWrite.map((f) => f.filename),
          };
          break;
        }

        default:
          throw new Error(`Unknown bridge action: ${action}`);
      }
      const recolored = enforcePalette(action, nodesBefore);
      if (recolored.length && result && typeof result === 'object' && !Array.isArray(result)) {
        const res = result as Record<string, any>;
        if ('revision' in res) res.revision = useEditorStore.getState().project.revision;
        const sprite = useEditorStore.getState().project.nodes[res.nodeId]?.pixelSprite;
        if (sprite && 'paletteSize' in res) res.paletteSize = sprite.palette.length;
        res.artStyle = `Colors moved to the locked palette of "${useEditorStore.getState().project.artStyle?.name ?? 'the sprite'}".`;
      }
      return result;
  };

  const unsubscribeRequests = window.predatorDesktop.onBridgeRequest((req: BridgeRequest) => {
    const respond = (res: Omit<BridgeResponse, 'requestId'>) => {
      window.predatorDesktop?.sendBridgeResponse({ requestId: req.requestId, ...res });
    };

    const executeAndRespond = async () => {
      try {
        const result = await runBridgeAction(req.action, (req.payload ?? {}) as Record<string, any>);
        const safeLogPayload = JSON.stringify(req.payload ?? {}, (key, val) => {
          if (/apikey|api_key|token|secret|password|authorization/i.test(key)) return '[REDACTED]';
          if (typeof val === 'string' && val.length > 100) return `${val.slice(0, 40)}...(${val.length})`;
          return val;
        }).slice(0, 110);

        useEditorStore.getState().pushMcpLog({
          tool: req.action,
          summary: safeLogPayload,
          status: 'ok',
        });
        respond({ ok: true, data: result });
      } catch (err: any) {
        const message = err?.message ?? String(err);
        useEditorStore.getState().pushMcpLog({ tool: req.action, summary: message, status: 'error' });
        respond({ ok: false, error: message });
      }
    };

    if (BYPASS_MUTEX_ACTIONS.has(req.action)) {
      void executeAndRespond();
    } else {
      bridgeMutex = bridgeMutex.then(executeAndRespond, executeAndRespond);
    }
  });

  // Notify Electron main process that the renderer bridge listener is mounted (eliminates cold-start timeouts!)
  window.predatorDesktop.notifyRendererReady?.();

  return () => {
    unsubscribeClients();
    unsubscribeRequests();
  };
}
