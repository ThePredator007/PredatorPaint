import { SceneNode } from './types/scene';

export const ALLOWED_SCENE_NODE_KEYS = new Set<string>([
  'id',
  'index',
  'name',
  'type',
  'parentId',
  'childIds',
  'visible',
  'locked',
  'clipContent',
  'maskNodeId',
  'isMask',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'pivotX',
  'pivotY',
  'scaleX',
  'scaleY',
  'skewX',
  'skewY',
  'sizingHorizontal',
  'sizingVertical',
  'opacity',
  'blendMode',
  'cornerRadius',
  'fills',
  'strokes',
  'effects',
  'autoLayout',
  'nineSlice',
  'anchor',
  'skin',
  'uiFx',
  'polygonSides',
  'starInnerRadius',
  'svgPath',
  'intrinsicPathWidth',
  'intrinsicPathHeight',
  'points',
  'closedPath',
  'brushStrokes',
  'speechBubble',
  'imageUrl',
  'assetId',
  'celFrames',
  'holdPreviousCel',
  'emitter',
  'motions',
  'pixelSprite',
  'boneLength',
  'boneColor',
  'slotAttachments',
  'activeAttachment',
  'mesh',
  'spriteClips',
  'dungeonKit',
  'dungeonRoom',
  'keepWorldPosition',
  'text',
  'states',
  'transition',
  'navigateToFrameId',
  'componentTag',
  'generatorMeta',
]);

const VALID_NODE_TYPES = new Set<string>([
  'frame',
  'group',
  'rectangle',
  'ellipse',
  'polygon',
  'star',
  'path',
  'drawing',
  'speech-bubble',
  'text',
  'image',
  'cel',
  'emitter',
  'pixel-sprite',
  'bone',
  'slot',
]);

const NUMERIC_NODE_KEYS = new Set<string>([
  'index',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'pivotX',
  'pivotY',
  'scaleX',
  'scaleY',
  'skewX',
  'skewY',
  'opacity',
  'polygonSides',
  'starInnerRadius',
  'intrinsicPathWidth',
  'intrinsicPathHeight',
  'boneLength',
]);

export function validateSceneNodePatch(patch: Record<string, unknown>, context = 'SceneNode'): void {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error(`ValidationError in ${context}: expected a node object`);
  }

  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) continue;
    if (!ALLOWED_SCENE_NODE_KEYS.has(key)) {
      throw new Error(
        `ValidationError in ${context}: unknown field "${key}". Read resource predatorpaint://schema for valid SceneNode properties.`
      );
    }
    if (key === 'type' && (typeof val !== 'string' || !VALID_NODE_TYPES.has(val))) {
      throw new Error(`ValidationError in ${context}: invalid node type "${String(val)}"`);
    }
    if (NUMERIC_NODE_KEYS.has(key) && (typeof val !== 'number' || !Number.isFinite(val))) {
      throw new Error(`ValidationError in ${context}: field "${key}" must be a finite number (got ${typeof val})`);
    }
    if ((key === 'visible' || key === 'locked' || key === 'clipContent' || key === 'isMask') && typeof val !== 'boolean') {
      throw new Error(`ValidationError in ${context}: field "${key}" must be a boolean`);
    }
    if ((key === 'fills' || key === 'strokes' || key === 'effects' || key === 'childIds' || key === 'brushStrokes') && !Array.isArray(val)) {
      throw new Error(`ValidationError in ${context}: field "${key}" must be an array`);
    }
  }
}

export function summarizeSceneNode(node: SceneNode, revision?: number, verbose = false): any {
  if (verbose) {
    return revision !== undefined ? { ...node, revision } : node;
  }
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    parentId: node.parentId,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    rotation: node.rotation,
    opacity: node.opacity,
    childCount: node.childIds.length,
    ...(node.brushStrokes ? { strokeCount: node.brushStrokes.length } : {}),
    ...(revision !== undefined ? { revision } : {}),
  };
}

export function formatImportSvgResponse(
  rootId: string,
  createdIds: string[],
  revision: number,
  verbose = false,
  warnings?: string[]
) {
  return {
    rootId,
    nodeCount: createdIds.length,
    revision,
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
    ...(verbose ? { createdIds } : {}),
  };
}

export function formatBatchIdsResponse(
  ids: string[],
  revision: number,
  listFieldName: 'upsertedIds' | 'duplicatedIds' | 'releasedIds',
  verbose = false,
  extra: Record<string, unknown> = {}
) {
  return {
    ...extra,
    count: ids.length,
    firstId: ids[0] ?? null,
    revision,
    ...(verbose ? { [listFieldName]: ids } : {}),
  };
}

export const PREDATORPAINT_SCHEMA_DOC = `# PredatorPaint v4.5 Scene, 2.5D Rigging & Animation Schema (\`predatorpaint://schema\`)

## 1. SceneNode Properties
- \`id\`: \`string\` (unique node identifier)
- \`index\`: \`number\` (optional Z-order index inside \`parent.childIds\` or \`page.rootIds\` during \`batch_upsert_nodes\`)
- \`name\`: \`string\`
- \`type\`: \`'frame' | 'group' | 'rectangle' | 'ellipse' | 'polygon' | 'star' | 'path' | 'drawing' | 'speech-bubble' | 'text' | 'image' | 'cel' | 'emitter' | 'pixel-sprite' | 'bone' | 'slot'\`
- \`parentId\`: \`string | null\`
- \`x, y, width, height\`: \`number\` (parent-local coordinates)
- \`rotation\`: \`number\` (degrees)
- \`pivotX, pivotY\`: \`number\` (\`0..1\`, default \`0.5\`; e.g. \`0, 0.5\` for shoulder/elbow joint! Pass \`keepWorldPosition: true\` in \`patch_nodes\` to move pivot without shifting visual position!)
- \`boneLength, boneColor\`: bone display length & color for \`type: 'bone'\`
- \`slotAttachments, activeAttachment\`: swappable attachment map for \`type: 'slot'\` (keyframeable!)
- \`mesh\`: \`SkinnedMeshData\` (2D triangle cage mesh with per-vertex bone weights & bindPoseMatrices for smooth organic bending/cloth!)
- \`spriteClips\`: \`SpriteClipSet\` (multi-clip game animations: \`idle\`, \`run\`, \`attack\`, variable \`durationFrames\`, per-frame squash/stretch, \`AnimationEvents\`, and \`ghostTrail\` afterimages!)
- \`scaleX, scaleY\`: \`number\` (default \`1\`)
- \`skewX, skewY\`: \`number\` (degrees, default \`0\`)
- \`opacity\`: \`number\` (\`0..1\`)
- \`blendMode\`: \`'normal' | 'multiply' | 'screen' | 'overlay' | 'plus-lighter'\`
- \`cornerRadius\`: \`number | [topLeft, topRight, bottomRight, bottomLeft]\`
- \`isMask\`: \`boolean\` (clips all subsequent siblings inside the same parent)
- \`maskNodeId\`: \`string\` (explicitly clips this node by another node's silhouette)
- \`fills\`: \`FillLayer[]\` — \`{ id, type: 'solid'|'linear-gradient'|'radial-gradient', enabled, color?, tokenRef?, opacity, angle?, centerX?, centerY?, radius?, stops?: [{ offset, color, opacity?, tokenRef? }] }\`
- \`strokes\`: \`StrokeLayer[]\` — \`{ id, enabled, color, tokenRef?, width, opacity, align: 'inside'|'center'|'outside', lineCap?: 'round'|'butt'|'square', lineJoin?: 'round'|'miter'|'bevel', dashArray?: number[] }\`
- \`effects\`: \`LayerEffect[]\` — \`{ id, type: 'drop-shadow'|'inner-shadow'|'outer-glow'|'inner-glow'|'layer-blur'|'bevel', enabled, color?, x?, y?, blur }\`
- \`text\`: \`{ content, fontFamily, fontTokenRef?, fontSize, fontWeight, letterSpacing, lineHeight, textAlign: 'left'|'center'|'right', verticalAlign: 'top'|'middle'|'bottom', wordWrap? }\`
- \`emitter\`: \`{ preset: 'smoke'|'dust'|'rain'|'leaves'|'fireflies'|'custom', seed, rate, lifetimeFrames, speed, spreadAngle, directionAngle, gravityY, windX, startSize, endSize, startOpacity, endOpacity, color, endColor?, stampPath? }\`
- \`motions\`: \`Array<{ type: 'sway'|'bob'|'flicker'|'boil'|'parallax', enabled, amplitude?, speed?, depth?, seed? }>\`

## 2. Minimal Examples

### Batch Upsert Hierarchy with Mask, Screen Light & 2-Bone IK Limb
\`\`\`json
{
  "nodes": [
    { "id": "stage", "name": "1080p Stage", "type": "frame", "x": 0, "y": 0, "width": 1920, "height": 1080 },
    { "id": "upper-arm", "name": "Upper Arm", "type": "rectangle", "parentId": "stage", "x": 400, "y": 500, "width": 140, "height": 28, "pivotX": 0, "pivotY": 0.5 },
    { "id": "forearm", "name": "Forearm", "type": "rectangle", "parentId": "upper-arm", "x": 140, "y": 0, "width": 120, "height": 24, "pivotX": 0, "pivotY": 0.5 },
    { "id": "hand", "name": "Hand Tip", "type": "ellipse", "parentId": "forearm", "x": 120, "y": 2, "width": 20, "height": 20, "pivotX": 0, "pivotY": 0.5 },
    { "id": "ik-target", "name": "Reach Target", "type": "ellipse", "parentId": "stage", "x": 620, "y": 440, "width": 16, "height": 16, "visible": false },
    {
      "id": "lantern-glow",
      "name": "Lantern Beam",
      "type": "ellipse",
      "parentId": "stage",
      "x": 520,
      "y": 320,
      "width": 360,
      "height": 360,
      "blendMode": "screen",
      "fills": [{ "id": "fg", "type": "radial-gradient", "enabled": true, "opacity": 0.85, "stops": [{ "offset": 0, "color": "#fde047", "opacity": 1 }, { "offset": 1, "color": "#ca8a04", "opacity": 0 }] }]
    }
  ]
}
\`\`\`

### Bulk Keyframes (\`set_keyframes\`)
\`\`\`json
{
  "tracks": {
    "ik-target": [
      { "frame": 0, "x": 560, "y": 580, "easing": "in-out" },
      { "frame": 48, "x": 640, "y": 420, "easing": "out" }
    ]
  }
}
\`\`\`
`;
