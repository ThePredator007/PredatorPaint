import {
  DrawingLook,
  EmitterConfig,
  EmitterPresetName,
  PaintedVfxLayer,
  PaintedVfxRecipe,
  PixelDirection,
  PixelSpriteData,
  SceneNode,
} from '@shared/types/scene';
import { FOUR_DIRECTIONS } from '../engine/pixelEngine';
import {
  isDirectional,
  moveLayers,
  PAINTED_VFX_PRESETS,
  presetRecipe,
  renderPaintedVfx,
  VFX_ELEMENTS,
  VfxElement,
  vfxUnit,
} from '../engine/paintedVfx';
import { skillRecipe, SkillKind } from '../engine/vfxSkill';
import { checkPaintedVfx } from '../engine/vfxQuality';
import { encodeRgbaToFastPngBytes, uint8ToBase64 } from '../export/fastPngEncoder';
import {
  generatePixelVfxSprite,
  PixelVfxElement,
  PixelVfxPreset,
} from '../engine/pixelVfxGenerator';
import { pixelizeImageDataUrl } from '../engine/pixelizerEngine';
import { getEmitterPresetConfig } from '../engine/emitterPresets';
import { useEditorStore } from '../store/editorStore';

export const VFX_LOOKS: DrawingLook[] = [
  'soft',
  'cel',
  'anime',
  'comic',
  'rendered',
  'lowpoly',
  'clay',
  'flat',
  'original',
];

export const PAINTED_LAYER_TYPES: PaintedVfxLayer['type'][] = [
  'fire',
  'smoke',
  'sparks',
  'ring',
  'slash',
  'flash',
  'bolt',
  'shards',
  'sigil',
  'glow',
  'comet',
  'beam',
  'vortex',
  'dome',
  'pool',
  'crack',
  'orbit',
  'trails',
  'rays',
  'ribbon',
  'thrust',
  'fall',
  'mist',
  'portal',
];

export const PAINTED_VFX_CATEGORIES: Array<{
  id: string;
  labelTr: string;
  labelEn: string;
  presets: string[];
}> = [
  {
    id: 'combat',
    labelTr: 'Dövüş & Silah İzleri',
    labelEn: 'Combat & Weapon Trails',
    presets: [
      'slash',
      'dagger-slash',
      'axe-cleave',
      'spear-thrust',
      'claw-swipe',
      'combo',
      'impact',
      'blood-hit',
      'muzzle-flash',
    ],
  },
  {
    id: 'spells',
    labelTr: 'Büyü, Patlama & Saldırı',
    labelEn: 'Spells & Explosions',
    presets: [
      'explosion',
      'meteor',
      'beam',
      'projectile',
      'ice-burst',
      'lightning-strike',
      'chain-lightning',
      'tornado',
      'water-splash',
      'earthquake',
      'blizzard',
      'heal',
      'magic-circle',
      'teleport',
      'level-up',
    ],
  },
  {
    id: 'status',
    labelTr: 'Kalkan, Aura & Durumlar',
    labelEn: 'Shields, Auras & Status',
    presets: [
      'shield',
      'aura',
      'poison-cloud',
      'burning',
      'frozen',
      'poisoned',
      'bleeding',
      'stunned',
      'sleeping',
      'buff',
      'debuff',
    ],
  },
  {
    id: 'env',
    labelTr: 'Çevre & Atmosfer',
    labelEn: 'Environment & Atmosphere',
    presets: ['flame', 'torch', 'waterfall', 'fog', 'snow', 'ash', 'dust', 'portal'],
  },
];

function weaponTip(character: SceneNode, slot: string, clip: string) {
  const { nodes } = useEditorStore.getState().project;
  return (
    character.childIds
      .map((id) => nodes[id]?.spriteClips?.equipment3d)
      .find((e) => e?.slot === slot)?.tips?.[clip] ??
    character.spriteClips?.render3d?.timing?.[clip]?.muzzles?.[slot === 'off-hand' ? 1 : 0]
  );
}

function dropUnusedAssets(ids: string[]) {
  useEditorStore.setState((s) => {
    const used = new Set<string>();
    for (const n of Object.values(s.project.nodes)) {
      if (n.assetId) used.add(n.assetId);
      for (const c of Object.values(n.spriteClips?.clips ?? {})) {
        for (const f of c.frames) used.add(f.assetId);
      }
      for (const a of Object.values(n.slotAttachments ?? {})) used.add(a);
      for (const sheet of n.dungeonKit?.sheets ?? []) {
        used.add(sheet.assetId);
        if (sheet.normalAssetId) used.add(sheet.normalAssetId);
      }
      for (const f of n.dungeonKit?.flame?.frames ?? []) used.add(f);
    }
    const gone = new Set(ids.filter((id) => !used.has(id)));
    if (!gone.size || !s.project.assets) return s;
    return {
      project: {
        ...s.project,
        assets: Object.fromEntries(Object.entries(s.project.assets).filter(([id]) => !gone.has(id))),
      },
    };
  });
}

function renderRecipeToSpriteClips(given: PaintedVfxRecipe, character?: SceneNode) {
  const recipe = { ...given };
  const store = useEditorStore.getState();
  const ALL: PixelDirection[] = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];
  const source = character?.spriteClips?.render3d;
  let names =
    recipe.directions === 8 ? ALL : recipe.directions === 4 ? FOUR_DIRECTIONS : (['S'] as PixelDirection[]);
  if (character) {
    names = ALL.filter((d) => character.spriteClips?.clips[`${recipe.clip}_${d}`]);
    if (!source || !names.length) {
      const have = [
        ...new Set(Object.keys(character.spriteClips?.clips ?? {}).map((n) => n.replace(/_[A-Z]+$/, ''))),
      ];
      throw new Error(
        `"${character.name}" has no painted clip "${recipe.clip}". Available: ${have.join(', ') || 'none'}`
      );
    }
  }
  let placed = recipe;
  if (character && recipe.at) {
    const tip = weaponTip(character, recipe.at, recipe.clip!);
    if (tip) {
      placed = {
        ...recipe,
        layers: moveLayers(recipe.layers, tip, vfxUnit(recipe.gridSize, recipe.elevation)),
      };
    }
  }
  const turns = isDirectional(placed.layers.filter((l) => !l.hidden));
  const art = renderPaintedVfx(placed, turns ? names : [names[0]]);
  recipe.width = art.width;
  const label = recipe.clip ?? 'effect';
  const store1 = (data: Uint8ClampedArray, name: string) =>
    store.upsertImageAsset({
      name,
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${uint8ToBase64(encodeRgbaToFastPngBytes(data, art.width, art.height))}`,
    }).assetId;
  const ids = Object.fromEntries(
    Object.entries(art.frames).map(([d, frames]) => [
      d,
      frames!.map((f, i) => store1(f, `${label}_${d}_${i}.png`)),
    ])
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
    const frames = (ids[d] ?? ids[names[0]]).map((assetId) => ({
      assetId,
      durationFrames: 1,
      events: [] as never[],
    }));
    const all = [...(wait > 0 ? [empty(wait)] : []), ...frames];
    let loop = recipe.loop;
    const host = character?.spriteClips?.clips[name];
    if (host && host.loop && !recipe.loop) {
      const seconds =
        host.frames.reduce((n, f) => n + Math.max(1, Math.round(f.durationFrames || 1)), 0) / host.fps;
      const rest = Math.round(seconds * recipe.fps) - wait - frames.length;
      loop = true;
      if (rest > 0) all.push(empty(rest));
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

/** Finds the best target container frame on the current page when placing an effect from the Studio UI. */
export function resolveStudioTargetPlacement(): {
  parentId: string | null;
  centerX: number;
  centerY: number;
} {
  const store = useEditorStore.getState();
  const { project, selectedIds } = store;
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];

  // If user selected a frame without auto-layout, place inside it!
  if (selectedIds[0]) {
    const sel = project.nodes[selectedIds[0]];
    if (sel?.type === 'frame' && !sel.autoLayout?.enabled) {
      return { parentId: sel.id, centerX: Math.round(sel.width * 0.5), centerY: Math.round(sel.height * 0.58) };
    }
    if (sel?.parentId && project.nodes[sel.parentId]?.type === 'frame' && !project.nodes[sel.parentId]?.autoLayout?.enabled) {
      const pf = project.nodes[sel.parentId];
      return { parentId: pf.id, centerX: Math.round(pf.width * 0.5), centerY: Math.round(pf.height * 0.58) };
    }
  }

  // Or if first root is a stage frame without auto-layout, place inside it so stage exports include the effect!
  const firstRoot = page?.rootIds[0] ? project.nodes[page.rootIds[0]] : undefined;
  if (firstRoot?.type === 'frame' && !firstRoot.autoLayout?.enabled) {
    return {
      parentId: firstRoot.id,
      centerX: Math.round(firstRoot.width * 0.5),
      centerY: Math.round(firstRoot.height * 0.58),
    };
  }

  return { parentId: null, centerX: 420, centerY: 360 };
}

function ensureAndPlayEffectTimeline(minFrames: number, fps = 24, autoPlay = true) {
  const store = useEditorStore.getState();
  const tl = store.ensureTimeline();
  const needed = Math.max(tl.totalFrames, Math.max(24, minFrames));
  store.updateTimelineConfig({
    totalFrames: needed,
    fps: tl.fps || fps,
    loop: true,
  });
  store.setCurrentFrame(0);
  if (autoPlay) {
    store.setIsPlayingAnimation(true);
  }
}

export interface CreatePaintedVfxOptions {
  preset?: string;
  layers?: PaintedVfxLayer[];
  element?: VfxElement;
  look?: DrawingLook;
  name?: string;
  frames?: number;
  fps?: number;
  loop?: boolean;
  gridSize?: number;
  elevation?: number;
  directions?: 1 | 4 | 8;
  displayScale?: number;
  blendMode?: SceneNode['blendMode'];
  attachTo?: string;
  clip?: string;
  parentId?: string | null;
  x?: number;
  y?: number;
  seed?: number;
  autoPlay?: boolean;
}

export function createPaintedVfxInStudio(opts: CreatePaintedVfxOptions): SceneNode {
  const store = useEditorStore.getState();
  const character = opts.attachTo ? store.project.nodes[opts.attachTo] : undefined;
  const base = opts.layers?.length
    ? { layers: opts.layers, frames: opts.frames ?? 18, fps: opts.fps ?? 22, loop: opts.loop ?? false }
    : presetRecipe(opts.preset ?? 'explosion', opts.element);

  const elPalette = VFX_ELEMENTS[opts.element ?? 'fire'];
  const layers = base.layers.map((l, idx) => ({
    ...l,
    name: l.name || `layer-${idx + 1}`,
    colors: l.colors?.length ? [...l.colors] : [...(l.type === 'smoke' ? elPalette.smoke : elPalette.colors)],
  }));

  const job = character?.spriteClips?.render3d?.job;
  const recipe: PaintedVfxRecipe = {
    layers,
    look: job?.look ?? opts.look ?? store.project.artStyle?.camera?.look ?? 'soft',
    frames: opts.frames ?? base.frames,
    fps: opts.fps ?? base.fps,
    loop: opts.loop ?? base.loop,
    gridSize: job?.gridSize ?? opts.gridSize ?? 192,
    elevation: job?.cameraElevation ?? opts.elevation ?? 40,
    directions: isDirectional(layers) ? (opts.directions ?? 1) : 1,
    seed: opts.seed ?? 1,
    ...(character && opts.clip ? { clip: opts.clip, delay: 0 } : {}),
    ...('feel' in base && base.feel ? { feel: base.feel } : {}),
  };

  const placement = resolveStudioTargetPlacement();
  const targetParentId = character ? character.id : opts.parentId !== undefined ? opts.parentId : placement.parentId;
  const scale = character
    ? character.width / (character.spriteClips?.render3d?.gridWidth || recipe.gridSize)
    : (opts.displayScale ?? 1);

  const ground = character
    ? { x: (character.pivotX ?? 0.5) * character.width, y: (character.pivotY ?? 0.5) * character.height }
    : { x: opts.x ?? placement.centerX, y: opts.y ?? placement.centerY };

  const made = renderRecipeToSpriteClips(recipe, character);
  const { art, spriteClips } = made;

  const created = store.createNode({
    type: 'slot',
    name: opts.name ?? `VFX ${opts.preset ?? 'Custom'} (${opts.element ?? 'fire'})`,
    parentId: targetParentId,
    x: Math.round(ground.x - art.pivot.x * scale),
    y: Math.round(ground.y - art.pivot.y * scale),
    width: Math.round(art.width * scale),
    height: Math.round(art.height * scale),
    pivotX: art.pivot.x / art.width,
    pivotY: art.pivot.y / art.height,
    blendMode: opts.blendMode ?? 'normal',
    fills: [],
    strokes: [],
    // loop in studio preview when standalone so user sees continuous replay on timeline!
    spriteClips: !character && !recipe.loop
      ? {
          ...spriteClips,
          clips: Object.fromEntries(
            Object.entries(spriteClips.clips).map(([k, c]) => [k, { ...c, loop: true }])
          ),
        }
      : spriteClips,
  });

  ensureAndPlayEffectTimeline(Math.ceil((recipe.frames * 24) / Math.max(1, recipe.fps)), recipe.fps, opts.autoPlay !== false);
  return created;
}

export function updatePaintedVfxInStudio(
  nodeId: string,
  updater: {
    layers?: PaintedVfxLayer[];
    element?: VfxElement;
    look?: DrawingLook;
    frames?: number;
    fps?: number;
    loop?: boolean;
    seed?: number;
    directions?: 1 | 4 | 8;
  }
): SceneNode {
  const store = useEditorStore.getState();
  const node = store.project.nodes[nodeId];
  const old = node?.spriteClips?.paintedVfx;
  if (!node || !old) throw new Error(`Seçili katman bir Boyalı VFX düğümü değil: ${nodeId}`);

  let layers = structuredClone(updater.layers ?? old.layers);
  if (updater.element) {
    const pal = VFX_ELEMENTS[updater.element];
    layers = layers.map((l) => ({
      ...l,
      colors: [...(l.type === 'smoke' || l.type === 'mist' ? pal.smoke : pal.colors)],
    }));
  }
  // Ensure unique layer names
  const seen = new Set<string>();
  layers = layers.map((l, idx) => {
    let nm = (l.name || `layer-${idx + 1}`).trim();
    while (seen.has(nm)) nm = `${nm}_${idx + 1}`;
    seen.add(nm);
    return { ...l, name: nm };
  });

  const recipe: PaintedVfxRecipe = {
    ...old,
    layers,
    look: updater.look !== undefined ? updater.look : old.look,
    frames: updater.frames ?? old.frames,
    fps: updater.fps ?? old.fps,
    loop: updater.loop ?? old.loop,
    seed: updater.seed ?? old.seed,
    directions: updater.directions ?? old.directions,
  };

  const character = recipe.clip && node.parentId ? store.project.nodes[node.parentId] : undefined;
  const made = renderRecipeToSpriteClips(recipe, character);
  const { art } = made;
  const oldAssets = Object.values(node.spriteClips!.clips).flatMap((c) => c.frames.map((f) => f.assetId));
  const scale = node.width / (old.width ?? art.width);

  const previewClips =
    !character && !recipe.loop
      ? {
          ...made.spriteClips,
          clips: Object.fromEntries(
            Object.entries(made.spriteClips.clips).map(([k, c]) => [k, { ...c, loop: true }])
          ),
        }
      : made.spriteClips;

  store.updateNode(node.id, {
    spriteClips: previewClips,
    x: Math.round(node.x + (node.pivotX ?? 0.5) * node.width - art.pivot.x * scale),
    y: Math.round(node.y + (node.pivotY ?? 0.5) * node.height - art.pivot.y * scale),
    width: Math.round(art.width * scale),
    height: Math.round(art.height * scale),
    pivotX: art.pivot.x / art.width,
    pivotY: art.pivot.y / art.height,
  });
  dropUnusedAssets(oldAssets);
  return useEditorStore.getState().project.nodes[node.id];
}

export function createVfxSkillInStudio(opts: {
  kind: SkillKind;
  element: VfxElement;
  look?: DrawingLook;
  name?: string;
  size?: number;
  gridSize?: number;
  displayScale?: number;
}): SceneNode {
  const store = useEditorStore.getState();
  const skillName = opts.name?.trim() || `${opts.element.toUpperCase()} ${opts.kind.toUpperCase()}`;
  const stages = skillRecipe(opts.kind, opts.element, skillName, opts.size ?? 1);
  const drawn = stages.map((s) => {
    const recipe: PaintedVfxRecipe = {
      ...s,
      look: opts.look ?? 'soft',
      gridSize: opts.gridSize ?? 160,
      elevation: 40,
      directions: 1,
      seed: 1,
    };
    return { recipe, made: renderRecipeToSpriteClips(recipe) };
  });

  const placement = resolveStudioTargetPlacement();
  const scale = opts.displayScale ?? 0.85;
  const gap = 18;
  const above = Math.max(...drawn.map((d) => d.made.art.pivot.y)) * scale;
  const below = Math.max(...drawn.map((d) => d.made.art.height - d.made.art.pivot.y)) * scale;
  const totalW = drawn.reduce((n, d) => n + d.made.art.width * scale + gap, -gap);
  const totalH = above + below;

  store.beginBatch();
  let groupNode!: SceneNode;
  try {
    groupNode = store.createNode({
      type: 'group',
      name: skillName,
      parentId: placement.parentId,
      x: Math.max(20, Math.round(placement.centerX - totalW * 0.5)),
      y: Math.max(20, Math.round(placement.centerY - totalH * 0.5)),
      width: Math.round(totalW),
      height: Math.round(totalH),
      fills: [],
      strokes: [],
    });

    let curX = 0;
    for (const { recipe, made } of drawn) {
      const { stage } = recipe.skill!;
      const previewClips = !recipe.loop
        ? {
            ...made.spriteClips,
            clips: Object.fromEntries(
              Object.entries(made.spriteClips.clips).map(([k, c]) => [k, { ...c, loop: true }])
            ),
          }
        : made.spriteClips;
      store.createNode({
        type: 'slot',
        name: `${skillName} ${stage}`,
        parentId: groupNode.id,
        x: Math.round(curX),
        y: Math.round(above - made.art.pivot.y * scale),
        width: Math.round(made.art.width * scale),
        height: Math.round(made.art.height * scale),
        pivotX: made.art.pivot.x / made.art.width,
        pivotY: made.art.pivot.y / made.art.height,
        fills: [],
        strokes: [],
        spriteClips: previewClips,
      });
      curX += made.art.width * scale + gap;
    }
  } finally {
    store.endBatch();
  }

  const maxFrames = Math.max(...drawn.map((d) => d.recipe.frames));
  ensureAndPlayEffectTimeline(maxFrames + 6, 24, true);
  store.setSelectedIds([groupNode.id]);
  return useEditorStore.getState().project.nodes[groupNode.id];
}

/**
 * Natural-language Turkish & English Custom VFX Composer!
 * Synthesizes multi-layer PaintedVfxRecipe from any combination of keywords so users can build
 * bespoke effects not limited to fixed single presets.
 */
export function composePaintedVfxFromPrompt(
  promptText: string,
  fallbackElement: VfxElement = 'arcane'
): {
  element: VfxElement;
  frames: number;
  fps: number;
  loop: boolean;
  layers: PaintedVfxLayer[];
  summary: string;
} {
  const q = promptText.toLowerCase();

  // 1. Detect Element / Palette (using letter-boundary helper so e.g. "çember" doesn't match "ember", "koruma" doesn't match "kor")
  let element: VfxElement = fallbackElement;
  const hasWord = (words: string[]) =>
    words.some((w) => new RegExp(`(?:^|[^a-zçğıöşü])${w}(?:[a-zçğıöşü]{0,2})?(?:$|[^a-zçğıöşü])`).test(q));
  const elementWords: Array<[string[], VfxElement]> = [
    [['yıldırım', 'şimşek', 'elektrik', 'volt', 'lightning', 'thunder', 'electric', 'spark'], 'lightning'],
    [['ateş', 'alev', 'yanan', 'volkan', 'magma', 'fire', 'flame', 'blaze', 'ember', 'inferno'], 'fire'],
    [['buz', 'ayaz', 'kar', 'kristal', 'soğuk', 'ice', 'frost', 'freeze', 'cryo', 'blizzard'], 'ice'],
    [['zehir', 'asit', 'toksik', 'poison', 'acid', 'toxic', 'venom'], 'poison'],
    [['kutsal', 'altın', 'melek', 'iyileş', 'şifa', 'holy', 'divine', 'gold', 'heal', 'radiant', 'solar'], 'holy'],
    [['gölge', 'karanlık', 'lanet', 'hiçlik', 'shadow', 'dark', 'void', 'curse', 'abyss'], 'shadow'],
    [['büyü', 'mor', 'arkan', 'mistik', 'arcane', 'magic', 'mystic', 'purple', 'mana', 'cosmic'], 'arcane'],
    [['kan', 'kanlı', 'vahşi', 'blood', 'crimson', 'bleed', 'gore'], 'blood'],
    [['su', 'dalga', 'okyanus', 'yağmur', 'water', 'aqua', 'splash', 'ocean', 'tide'], 'water'],
    [['toprak', 'kaya', 'taş', 'deprem', 'kum', 'earth', 'rock', 'stone', 'quake'], 'earth'],
    [['doğa', 'yaprak', 'rüzgar', 'orman', 'nature', 'wind', 'leaf', 'emerald'], 'nature'],
    [['çelik', 'metal', 'demir', 'gümüş', 'bıçak', 'steel', 'iron', 'silver', 'blade'], 'steel'],
  ];
  for (const [words, el] of elementWords) {
    if (hasWord(words)) {
      element = el;
      break;
    }
  }

  const pal = VFX_ELEMENTS[element];
  const layers: PaintedVfxLayer[] = [];
  const loop = /döngü|sürekli|aura|kalkan|portal|sis|yağmur|kar|meşale|loop|continuous|idle|ambient/.test(q);

  const pushLayer = (layer: Omit<PaintedVfxLayer, 'colors'> & { smoke?: boolean; colors?: string[] }) => {
    const { smoke, ...rest } = layer;
    let name = rest.name;
    let suffix = 2;
    while (layers.some((x) => x.name === name)) {
      name = `${rest.name}-${suffix++}`;
    }
    layers.push({
      ...rest,
      name,
      colors: rest.colors ?? [...(smoke ? pal.smoke : pal.colors)],
    });
  };

  // Ground glow / base illumination
  pushLayer({
    name: 'taban-isik',
    type: 'glow',
    plane: 'ground',
    size: 1.05,
    opacity: 0.5,
    behind: true,
    ...(loop ? {} : { end: 0.8 }),
  });

  // Ground Crack / Crater
  if (/çatlak|krater|yarık|deprem|crack|crater|shatter|scorch/.test(q)) {
    pushLayer({
      name: 'zemin-catlak',
      type: 'crack',
      size: 0.9,
      count: 8,
      thickness: 0.045,
      up: 0.01,
      behind: true,
    });
  }

  // Pool / Puddle / Frost floor
  if (/havuz|birikinti|asit|lav|zemin|pool|puddle|lava|liquid/.test(q)) {
    pushLayer({
      name: 'sivi-havuz',
      type: 'pool',
      size: 0.78,
      up: 0.01,
      opacity: 0.82,
      behind: true,
    });
  }

  // Magic Circle / Rune Sigil
  if (/çember|rün|mühür|tılsım|sigil|rune|circle|ritual/.test(q)) {
    pushLayer({
      name: 'buyu-cemberi',
      type: 'sigil',
      plane: 'ground',
      size: 0.76,
      count: 6,
      thickness: 0.024,
      spin: loop ? 60 : 90,
      halo: 0.7,
      behind: true,
    });
  }

  // Shockwave / Ring
  if (/halka|şok|dalga|ring|shockwave|nova|pulse/.test(q)) {
    const inward = /içeri|şarj|toplan|inward|charge|gather/.test(q);
    pushLayer({
      name: 'sok-halkasi',
      type: 'ring',
      plane: /ekran|dikey|screen/.test(q) ? 'screen' : 'ground',
      inward,
      size: 1.15,
      thickness: 0.12,
      up: 0.03,
      ...(loop ? {} : { end: 0.65 }),
      behind: true,
    });
  }

  // Slash / Claw / Cleave / Weapon Swing
  if (/kılıç|kesik|pençe|darbe|balta|hançer|kombo|slash|claw|cleave|blade|swing|cut/.test(q)) {
    if (/pençe|üçlü|claw|triple/.test(q)) {
      pushLayer({ name: 'pence-1', type: 'slash', size: 0.7, thickness: 0.14, angle: 78, arc: -155, tilt: 8, up: 0.68, halo: 0.4 });
      pushLayer({ name: 'pence-2', type: 'slash', size: 0.9, thickness: 0.17, angle: 82, arc: -165, tilt: 8, up: 0.54, start: 0.04, halo: 0.5 });
      pushLayer({ name: 'pence-3', type: 'slash', size: 1.06, thickness: 0.14, angle: 78, arc: -155, tilt: 8, up: 0.4, start: 0.08, halo: 0.4 });
    } else {
      pushLayer({ name: 'ruzgar-izi', type: 'slash', size: 1.12, thickness: 0.09, angle: 105, arc: -205, tilt: 12, up: 0.5, opacity: 0.55, roughness: 1.3 });
      pushLayer({ name: 'kilic-izi', type: 'slash', size: 0.98, thickness: 0.38, angle: 110, arc: -215, tilt: 12, up: 0.5, halo: 0.6, roughness: 0.85 });
    }
  }

  // Thrust / Spear / Pierce
  if (/mızrak|saplama|delici|ok|thrust|pierce|lance|spear/.test(q)) {
    pushLayer({ name: 'saplama-ucu', type: 'thrust', size: 0.12, drift: 1.55, forward: 0.15, up: 0.52, halo: 0.7 });
  }

  // Beam / Pillar / Laser
  if (/ışın|lazer|sütun|kolon|beam|laser|pillar|column/.test(q)) {
    const isPillar = /sütun|kolon|dikey|gök|pillar|column|vertical|sky/.test(q);
    pushLayer(
      isPillar
        ? { name: 'enerji-sutunu', type: 'beam', size: 0.2, rise: 1.9, up: 0, halo: 1.3, ...(loop ? {} : { end: 0.82 }) }
        : { name: 'lazer-isini', type: 'beam', size: 0.18, drift: 1.5, forward: 0.2, up: 0.52, halo: 1.3 }
    );
  }

  // Lightning Bolt / Arcs
  if (/yıldırım|şimşek|ark|elektrik|lightning|bolt|thunder|arc/.test(q)) {
    pushLayer({
      name: 'yildirim-ana',
      type: 'bolt',
      size: 2.0,
      thickness: 0.095,
      count: 6,
      spread: 0.42,
      ...(loop ? {} : { end: 0.8 }),
      halo: 1.0,
    });
    pushLayer({
      name: 'yildirim-yan',
      type: 'bolt',
      size: 1.9,
      thickness: 0.035,
      count: 4,
      spread: 0.68,
      ...(loop ? {} : { start: 0.1, end: 0.9 }),
      halo: 0.7,
      seed: 5,
    });
  }

  // Vortex / Tornado / Whirlwind
  if (/hortum|girdap|kasırga|fırtına|tornado|vortex|whirlwind|cyclone/.test(q)) {
    pushLayer({
      name: 'girdap',
      type: 'vortex',
      size: 1.55,
      spread: 0.52,
      thickness: 0.13,
      outline: true,
      halo: 0.4,
    });
  }

  // Shield / Dome / Barrier
  if (/kalkan|kubbe|bariyer|koruma|shield|dome|barrier|bubble/.test(q)) {
    pushLayer({
      name: 'koruma-kubbesi',
      type: 'dome',
      size: 0.76,
      up: 0.5,
      halo: 0.75,
    });
  }

  // Portal / Gate
  if (/portal|geçit|kapı|boyut|gate|rift|wormhole/.test(q)) {
    pushLayer({
      name: 'boyut-kapisi',
      type: 'portal',
      size: 0.86,
      up: 0.92,
      roughness: 0.75,
      halo: 1.2,
    });
  }

  // Shards / Crystals / Rocks / Spikes
  if (/kristal|diken|parça|buzul|kaya|shard|crystal|spike|icicle|rock/.test(q)) {
    pushLayer({
      name: 'kristal-dikenler',
      type: 'shards',
      size: 0.66,
      count: 11,
      spread: 0.58,
      thickness: 0.1,
      outline: true,
      halo: 0.35,
    });
  }

  // Comet / Meteor / Fireball Projectile
  if (/meteor|kuyruklu|mermi|topu|küre|comet|fireball|orb|projectile/.test(q)) {
    const fromSky = /meteor|gök|yağmur|sky|fall/.test(q);
    pushLayer(
      fromSky
        ? { name: 'meteor-cekirdek', type: 'comet', size: 0.28, rise: 1.1, up: 0.15, ...(loop ? {} : { end: 0.55 }), roughness: 0.85, halo: 0.8, outline: true }
        : { name: 'enerji-kuresi', type: 'comet', size: 0.24, drift: -1.35, up: 0.5, roughness: 0.9, halo: 0.9, outline: true }
    );
  }

  // Fire / Explosion Core
  if (/patlama|ateş|alev|infaz|boom|explosion|blast|fire|flame|burst/.test(q) || layers.length <= 1) {
    pushLayer({
      name: 'ana-alev',
      type: 'fire',
      size: loop ? 0.18 : 0.28,
      count: 28,
      spread: loop ? 0.26 : 0.62,
      rise: loop ? 1.15 : 0.42,
      up: loop ? 0.1 : 0.34,
      ...(loop ? {} : { end: 0.76 }),
      roughness: 0.9,
      halo: 0.6,
      outline: true,
    });
  }

  // Smoke / Mist / Cloud
  if (/duman|sis|bulut|toz|pus|smoke|mist|fog|cloud|dust/.test(q)) {
    pushLayer({
      name: 'duman-bulutu',
      type: /sis|pus|fog|mist/.test(q) ? 'mist' : 'smoke',
      smoke: true,
      size: /sis|pus|fog|mist/.test(q) ? 1.35 : 0.26,
      count: 13,
      spread: 0.58,
      rise: 0.45,
      up: 0.22,
      ...(loop ? {} : { start: 0.1 }),
      opacity: 0.8,
      outline: !/sis|pus|fog|mist/.test(q),
    });
  }

  // Ribbons / Spirals / Swirls
  if (/şerit|sarmal|dönen|spiral|kurdele|ribbon|helix|swirl/.test(q)) {
    pushLayer({
      name: 'sarmal-serit',
      type: 'ribbon',
      size: 0.04,
      count: 3,
      spread: 0.5,
      rise: 1.4,
      spin: 420,
      halo: 0.7,
    });
  }

  // Light Rays / God-rays
  if (/huzme|ışık|şua|güneş|aura|rays|godray|shine|radiance/.test(q)) {
    pushLayer({
      name: 'isik-huzmeleri',
      type: 'rays',
      size: 0.13,
      count: 12,
      spread: 0.54,
      rise: 1.55,
      opacity: 0.62,
    });
  }

  // Orbiting stars / spheres
  if (/yörünge|etrafında|yıldız|sersem|orbit|stars/.test(q)) {
    pushLayer({
      name: 'yorunge-parcacik',
      type: 'orbit',
      shape: 'star',
      size: 0.055,
      count: 6,
      spread: 0.52,
      up: 0.45,
      rise: loop ? 0 : 0.9,
      halo: 0.5,
    });
  }

  // Flash & Flying Sparks / Trails
  if (!loop) {
    pushLayer({
      name: 'merkez-parlama',
      type: 'flash',
      size: 0.9,
      count: 12,
      up: 0.38,
      end: 0.24,
      halo: 0.9,
    });
  }

  if (/iz|parçacık|şarapnel|kıvılcım|kor|trail|debris|spark|ember/.test(q) || layers.length < 5) {
    if (!loop) {
      pushLayer({
        name: 'izli-parcalar',
        type: 'trails',
        size: 0.032,
        count: 11,
        spread: 1.05,
        up: 0.32,
        rise: 0.48,
        end: 0.82,
        halo: 0.4,
      });
    }
    pushLayer({
      name: 'kivilcimlar',
      type: 'sparks',
      shape: /yıldız|star/.test(q) ? 'star' : /artı|şifa|heal|plus/.test(q) ? 'plus' : /damla|su|kan|drop/.test(q) ? 'drop' : 'dot',
      size: 0.032,
      count: 14,
      spread: 0.75,
      up: 0.2,
      rise: 0.95,
      halo: 0.45,
    });
  }

  const finalLayers = layers.slice(0, 12);
  return {
    element,
    frames: loop ? 16 : 20,
    fps: loop ? 16 : 24,
    loop,
    layers: finalLayers,
    summary: `${element.toUpperCase()} • ${finalLayers.length} katman (${finalLayers.map((l) => l.type).join(' + ')})`,
  };
}

export function createPixelVfxInStudio(opts: {
  preset: PixelVfxPreset;
  element?: PixelVfxElement;
  gridSize?: number;
  frameCount?: number;
  fps?: number;
  loop?: boolean;
  primaryColor?: string;
  secondaryColor?: string;
  coreColor?: string;
  outlineStyle?: 'none' | 'black' | 'selective';
  blendMode?: SceneNode['blendMode'];
  name?: string;
}): SceneNode {
  const store = useEditorStore.getState();
  const gridSize = opts.gridSize ?? 48;
  const sprite: PixelSpriteData = generatePixelVfxSprite({
    preset: opts.preset,
    element: opts.element ?? 'default',
    gridSize,
    frameCount: opts.frameCount,
    fps: opts.fps,
    loop: opts.loop ?? true, // default loop in studio so user sees continuous animation!
    primaryColor: opts.primaryColor,
    secondaryColor: opts.secondaryColor,
    coreColor: opts.coreColor,
    outlineStyle: opts.outlineStyle ?? 'none',
  });
  const placement = resolveStudioTargetPlacement();
  const scale = Math.max(3, Math.round(220 / gridSize));
  const w = sprite.gridWidth * scale;
  const h = sprite.gridHeight * scale;

  const created = store.createNode({
    type: 'pixel-sprite',
    name: opts.name ?? `Pixel VFX • ${opts.preset} (${gridSize}px)`,
    parentId: placement.parentId,
    x: Math.round(placement.centerX - w * 0.5),
    y: Math.round(placement.centerY - h * 0.5),
    width: w,
    height: h,
    blendMode: opts.blendMode ?? 'normal',
    fills: [],
    strokes: [],
    pixelSprite: sprite,
  });

  const clip = sprite.animations[opts.preset];
  const fCount = clip?.framesByDirection.S?.length ?? 10;
  ensureAndPlayEffectTimeline(Math.max(24, fCount * 2), clip?.fps ?? 14, true);
  return created;
}

export function createEmitterInStudio(
  preset: EmitterPresetName,
  overrides: Partial<EmitterConfig> = {},
  name?: string
): SceneNode {
  const store = useEditorStore.getState();
  const { project, selectedIds } = store;
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const cfg = getEmitterPresetConfig(preset, overrides);

  // Full-frame weather effects cover the whole target frame; localized emitters cover a 420x420 zone
  const isFullFrame = preset === 'rain' || preset === 'snow' || preset === 'leaves' || preset === 'dust' || preset === 'ash' || preset === 'fireflies';
  const selFrame =
    selectedIds[0] && project.nodes[selectedIds[0]]?.type === 'frame'
      ? project.nodes[selectedIds[0]]
      : page?.rootIds[0] && project.nodes[page.rootIds[0]]?.type === 'frame'
        ? project.nodes[page.rootIds[0]]
        : undefined;

  const parentId = selFrame && !selFrame.autoLayout?.enabled ? selFrame.id : null;
  const w = selFrame && isFullFrame ? selFrame.width : 420;
  const h = selFrame && isFullFrame ? selFrame.height : 420;
  const x = selFrame && isFullFrame ? 0 : selFrame ? Math.round((selFrame.width - w) * 0.5) : 260;
  const y = selFrame && isFullFrame ? 0 : selFrame ? Math.round((selFrame.height - h) * 0.5) : 180;

  const created = store.createNode({
    type: 'emitter',
    name: name ?? `Emitter • ${preset}`,
    parentId,
    x,
    y,
    width: w,
    height: h,
    fills: [],
    strokes: [],
    emitter: cfg,
  });

  ensureAndPlayEffectTimeline(Math.max(48, cfg.lifetimeFrames), 24, true);
  return created;
}

/**
 * Generates an animated 4-frame AI Pixel VFX Sprite Sheet via Gemini Image Generation,
 * slices the 4 horizontal frames, quantizes onto a unified crisp pixel palette, and places it on stage!
 */
export async function generateAiPixelVfxInStudio(opts: {
  prompt: string;
  gridSize?: number;
  fps?: number;
  loop?: boolean;
  outlineStyle?: 'none' | 'black' | 'selective';
  blendMode?: SceneNode['blendMode'];
}): Promise<SceneNode> {
  if (!window.predatorDesktop?.generateAiImage) {
    throw new Error('AI üretimi masaüstü uygulamasında (Gemini API anahtarı ile) kullanılabilir.');
  }
  const gridSize = opts.gridSize ?? 48;
  const aiRes = await window.predatorDesktop.generateAiImage({
    prompt: `2D game VFX sprite sheet, horizontal strip of 4 sequential animation frames (left to right: start, expand, peak climax, dissipate) of: ${opts.prompt}. Crisp 2D pixel art visual effect, solid pure black background (#000000), centered in each of the 4 equal square cells, vibrant glowing colors, no text, no borders.`,
  });
  if (!aiRes?.ok || !aiRes.dataUrl) {
    throw new Error(aiRes?.error ?? 'Gemini AI VFX görseli üretilemedi (API anahtarını kontrol edin).');
  }

  // Load strip and slice into 4 equal frames (or fallback 1 frame if square)
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('AI VFX görseli çözümlenemedi.'));
    el.src = aiRes.dataUrl!;
  });

  const frameCount = img.width >= img.height * 1.8 ? 4 : 1;
  const cellW = Math.floor(img.width / frameCount);
  const cellH = img.height;

  const stripCanvas = document.createElement('canvas');
  stripCanvas.width = gridSize * frameCount;
  stripCanvas.height = gridSize;
  const sctx = stripCanvas.getContext('2d')!;
  for (let i = 0; i < frameCount; i++) {
    sctx.drawImage(img, i * cellW, 0, cellW, cellH, i * gridSize, 0, gridSize, gridSize);
  }

  // Quantize unified strip so all frames share 1 consistent palette, then split frames
  const pix = await pixelizeImageDataUrl(stripCanvas.toDataURL('image/png'), {
    gridWidth: gridSize,
    gridHeight: gridSize,
    sheetCols: frameCount,
    sheetRows: 1,
    maxColors: 16,
    removeBackground: true,
    outlineStyle: opts.outlineStyle ?? 'none',
    deorphan: true,
  });

  const fps = opts.fps ?? 12;
  const sprite: PixelSpriteData = {
    gridWidth: gridSize,
    gridHeight: gridSize,
    perspective: 'side-view',
    directions: ['S'],
    palette: pix.palette,
    activeAnimation: 'ai-vfx',
    activeDirection: 'S',
    outlineStyle: opts.outlineStyle ?? 'none',
    shadingStyle: 'cel',
    animations: {
      'ai-vfx': {
        name: 'ai-vfx',
        fps,
        loop: opts.loop ?? true,
        framesByDirection: {
          S: pix.frames.map((rleBase64) => ({ rleBase64, durationMs: Math.round(1000 / fps) })),
        },
      },
    },
  };

  const store = useEditorStore.getState();
  const placement = resolveStudioTargetPlacement();
  const scale = Math.max(3, Math.round(220 / gridSize));
  const w = gridSize * scale;
  const h = gridSize * scale;

  const created = store.createNode({
    type: 'pixel-sprite',
    name: `AI VFX • ${opts.prompt.slice(0, 22)}`,
    parentId: placement.parentId,
    x: Math.round(placement.centerX - w * 0.5),
    y: Math.round(placement.centerY - h * 0.5),
    width: w,
    height: h,
    blendMode: opts.blendMode ?? 'screen',
    fills: [],
    strokes: [],
    pixelSprite: sprite,
  });

  ensureAndPlayEffectTimeline(Math.max(24, pix.frames.length * 4), fps, true);
  return created;
}

export { checkPaintedVfx, PAINTED_VFX_PRESETS, VFX_ELEMENTS };
