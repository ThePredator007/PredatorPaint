import { EquipmentAnchor, EquipmentSlot, PixelDirection, PixelEquipmentSpec, PixelSkeletonJoints, PixelSpriteData } from '@shared/types/scene';
import { applyPixelOutline, decodePixelGridRle, encodePixelGridRle, flipPixelGridHorizontal } from './pixelEngine';
import { snapSpriteToPalette } from './artStyle';
import { addCharacterClips, CanvasPad, GROUND_SHADOW_HEX, hasCharacterRecipe, resolveBuiltInWeapon } from './pixelCharacterGenerator';
import { generateRpgEquipmentSprite, RpgEquipmentKind, RpgTier } from './rpgAssetEngine';

const LEFT_FACING: PixelDirection[] = ['W', 'SW', 'NW'];
const UPSCALE = 8;

/** Item length in units of 1/32 of the character canvas (grip to tip, or full height for shields). */
const KIND_LENGTH: Record<RpgEquipmentKind, number> = {
  sword: 11,
  greatsword: 15,
  staff: 13,
  dagger: 6.5,
  axe: 11.5,
  bow: 14,
  shield: 11,
  helmet: 10,
  potion: 5,
};
const CUSTOM_LENGTH = 11;

/** Does the item sit behind the body when the character faces this (right-facing) direction? */
function isBehind(slot: EquipmentSlot, dir: PixelDirection): boolean {
  const back = dir === 'N' || dir === 'NE';
  if (slot === 'back') return !back;
  return back || (slot === 'off-hand' && dir === 'E');
}

function firstFrame(item: PixelSpriteData): Uint8Array {
  const clip = item.animations[item.activeAnimation] ?? Object.values(item.animations)[0];
  const frame = (clip?.framesByDirection[item.activeDirection] ?? Object.values(clip?.framesByDirection ?? {})[0])?.[0];
  if (!frame) throw new Error('Equipment item has no pixels');
  return decodePixelGridRle(frame.rleBase64, item.gridWidth, item.gridHeight);
}

/** Direction (degrees, y down) and distance from the grip to the farthest pixel, i.e. where the item points. */
export function measureItem(item: PixelSpriteData, grip: [number, number]): { angleDeg: number; reach: number; height: number } {
  const g = firstFrame(item);
  let reach = 0;
  let angleDeg = 0;
  let top = item.gridHeight;
  let bottom = -1;
  for (let i = 0; i < g.length; i++) {
    if (!g[i]) continue;
    const x = i % item.gridWidth;
    const y = (i - x) / item.gridWidth;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    const dx = x + 0.5 - grip[0];
    const dy = y + 0.5 - grip[1];
    const d = Math.hypot(dx, dy);
    if (d > reach) {
      reach = d;
      angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }
  if (bottom < 0) throw new Error('Equipment item has no pixels');
  return { angleDeg, reach, height: bottom - top + 1 };
}

const characterUnit = (c: PixelSpriteData) =>
  Math.min(c.gridWidth - (c.canvasPad?.x ?? 0) * 2, c.gridHeight - (c.canvasPad?.top ?? 0) - (c.canvasPad?.bottom ?? 0)) / 32;

/** Built-in item, drawn at the size it is worn so it stays crisp. */
export function builtInItemSpec(character: PixelSpriteData, slot: EquipmentSlot, kind: RpgEquipmentKind, tier: RpgTier, sizeFactor = 1): PixelEquipmentSpec {
  if (kind === 'helmet') throw new Error('Helmets are front views only and would look wrong from behind. Use the "hat" option of create_pixel_character.');
  const target = KIND_LENGTH[kind] * characterUnit(character) * sizeFactor;
  const upright = kind === 'shield' || kind === 'potion';
  const make = (gridSize: number) => {
    const gen = generateRpgEquipmentSprite({ kind, tier, gridSize, outlineStyle: 'none' });
    const size = gen.pixelSprite.gridWidth;
    const grip: [number, number] = [gen.gripPivot.pivotX * size, gen.gripPivot.pivotY * size];
    const m = measureItem(gen.pixelSprite, grip);
    return { item: gen.pixelSprite, grip, m, length: upright || kind === 'bow' ? m.height : m.reach };
  };
  const at = make(Math.round((32 * target) / make(32).length));
  return {
    slot,
    label: `${tier} ${kind}`,
    item: at.item,
    grip: at.grip,
    itemAngleDeg: kind === 'bow' ? 0 : at.m.angleDeg,
    rotate: !upright,
    scale: target / at.length,
    outline: 'selective',
  };
}

/** Any pixel-sprite (AI generated, imported, hand drawn) as an item. */
export function customItemSpec(
  character: PixelSpriteData,
  slot: EquipmentSlot,
  item: PixelSpriteData,
  opts: { label: string; grip: [number, number]; itemAngleDeg?: number; rotate?: boolean; sizeFactor?: number }
): PixelEquipmentSpec {
  const m = measureItem(item, opts.grip);
  const rotate = opts.rotate ?? true;
  const { characterRecipe: _r, ...art } = item;
  return {
    slot,
    label: opts.label,
    item: structuredClone(art),
    grip: opts.grip,
    itemAngleDeg: opts.itemAngleDeg ?? m.angleDeg,
    rotate,
    scale: (CUSTOM_LENGTH * characterUnit(character) * (opts.sizeFactor ?? 1)) / (rotate ? m.reach : m.height),
    outline: item.outlineStyle && item.outlineStyle !== 'none' ? 'none' : 'selective',
  };
}

/** EPX/Scale2x: doubles pixel art without inventing colors, so rotated edges stay clean. */
function scale2x(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = src[y * w + x];
      const a = y > 0 ? src[(y - 1) * w + x] : 0;
      const b = x < w - 1 ? src[y * w + x + 1] : 0;
      const c = x > 0 ? src[y * w + x - 1] : 0;
      const d = y < h - 1 ? src[(y + 1) * w + x] : 0;
      const o = y * 2 * w * 2 + x * 2;
      out[o] = c === a && c !== d && a !== b ? a : p;
      out[o + 1] = a === b && a !== c && b !== d ? b : p;
      out[o + w * 2] = d === c && d !== b && c !== a ? c : p;
      out[o + w * 2 + 1] = b === d && b !== a && d !== c ? d : p;
    }
  }
  return out;
}

function anchorFromJoints(slot: EquipmentSlot, sk: PixelSkeletonJoints): EquipmentAnchor {
  const angleDeg = sk.weaponAngleDeg ?? -20;
  if (slot === 'main-hand') return { x: (sk.grip ?? sk.rightHand)[0], y: (sk.grip ?? sk.rightHand)[1], angleDeg };
  // Second weapons point the other way, like a dual-wield stance.
  if (slot === 'off-hand') return { x: (sk.offGrip ?? sk.leftHand)[0], y: (sk.offGrip ?? sk.leftHand)[1], angleDeg: sk.offAngleDeg ?? 180 - angleDeg };
  // Stowed: grip at the hip, tip over the shoulder, turning with the spine.
  const spine = (Math.atan2(sk.neck[1] - sk.hips[1], sk.neck[0] - sk.hips[0]) * 180) / Math.PI;
  return { x: sk.hips[0], y: sk.hips[1], angleDeg: spine + 35 };
}

const mirrorAnchor = (a: EquipmentAnchor, w: number): EquipmentAnchor => ({ x: w - 1 - a.x, y: a.y, angleDeg: 180 - a.angleDeg });

/**
 * Builds an item layer that matches the character frame by frame. Pixels hidden by the body are
 * already removed, so a game can always draw the layer on top of the character. World scale and
 * pivot equal the character's even when a long weapon needs a larger canvas.
 */
export function buildEquipmentLayer(character: PixelSpriteData, spec: PixelEquipmentSpec): PixelSpriteData {
  const { item, slot } = spec;
  const cw = character.gridWidth;
  const ch = character.gridHeight;
  const charPad: CanvasPad = character.canvasPad ?? { x: 0, top: 0, bottom: 0 };
  const shadowIdx = character.palette.findIndex((c) => c.toLowerCase() === GROUND_SHADOW_HEX) + 1;

  let art = firstFrame(item);
  for (let k = 1; k < UPSCALE; k *= 2) art = scale2x(art, item.gridWidth * k, item.gridHeight * k);
  const artW = item.gridWidth * UPSCALE;
  const artH = item.gridHeight * UPSCALE;

  // Distance from the grip to the farthest canvas corner bounds every rotation.
  const reach = Math.ceil(
    Math.hypot(Math.max(spec.grip[0], item.gridWidth - spec.grip[0]), Math.max(spec.grip[1], item.gridHeight - spec.grip[1])) * spec.scale + 2
  );
  const m = reach + Math.max(cw, ch);
  const w = cw + m * 2;
  const h = ch + m * 2;
  const palette = [...item.palette];

  const draw = (anchor: EquipmentAnchor, dir: PixelDirection, body: Uint8Array, behind?: boolean): Uint8Array => {
    const mirrored = LEFT_FACING.includes(dir);
    const facing = (mirrored ? ({ W: 'E', SW: 'SE', NW: 'NE' } as const)[dir as 'W' | 'SW' | 'NW'] : dir) as PixelDirection;
    const a = mirrored ? mirrorAnchor(anchor, cw) : anchor;
    const rad = spec.rotate ? ((a.angleDeg - spec.itemAngleDeg) * Math.PI) / 180 : 0;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const ox = a.x + m + 0.5;
    const oy = a.y + m + 0.5;
    let grid: Uint8Array = new Uint8Array(w * h);
    for (let y = Math.max(0, Math.floor(oy - reach)); y <= Math.min(h - 1, Math.ceil(oy + reach)); y++) {
      for (let x = Math.max(0, Math.floor(ox - reach)); x <= Math.min(w - 1, Math.ceil(ox + reach)); x++) {
        const dx = (x + 0.5 - ox) / spec.scale;
        const dy = (y + 0.5 - oy) / spec.scale;
        const ax = Math.floor((spec.grip[0] + dx * cos + dy * sin) * UPSCALE);
        const ay = Math.floor((spec.grip[1] - dx * sin + dy * cos) * UPSCALE);
        if (ax >= 0 && ax < artW && ay >= 0 && ay < artH) grid[y * w + x] = art[ay * artW + ax];
      }
    }
    if (spec.outline !== 'none') grid = applyPixelOutline(grid, w, h, palette, spec.outline);
    if (mirrored) grid = flipPixelGridHorizontal(grid, w, h);
    if (behind ?? isBehind(slot, facing)) {
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const v = body[y * cw + x];
          if (v && v !== shadowIdx) grid[(y + m) * w + x + m] = 0;
        }
      }
    }
    return grid;
  };

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  const clips = Object.entries(character.animations).map(([name, clip]) => ({
    name,
    clip,
    dirs: (Object.entries(clip.framesByDirection) as Array<[PixelDirection, NonNullable<(typeof clip.framesByDirection)['S']>]>).map(([dir, frames]) => ({
      dir,
      frames: frames.map((f, i) => {
        const anchor = spec.anchors?.[dir] ?? (f.skeleton && anchorFromJoints(slot, f.skeleton));
        if (!anchor) {
          throw new Error(
            `Character has no hand position for ${name}/${dir}. Sprites from create_pixel_character, or from create_sprite_from_3d with a recognized rig, have a skeleton; for others pass anchors, e.g. { "${dir}": { "x": 40, "y": 50, "angleDeg": -30 } } in grid pixels.`
          );
        }
        const behind = slot === 'main-hand' ? f.skeleton?.gripBehind : slot === 'off-hand' ? f.skeleton?.offGripBehind : undefined;
        const grid = draw(anchor, dir, decodePixelGridRle(f.rleBase64, cw, ch), behind);
        for (let k = 0; k < grid.length; k++) {
          if (!grid[k]) continue;
          const x = k % w;
          const y = (k - x) / w;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        return { grid, durationMs: f.durationMs, index: i };
      }),
    })),
  }));
  if (maxX < 0) throw new Error('The item is completely hidden behind the body in every frame.');

  // Same canvas as the character whenever the item fits, otherwise grow around the same pivot.
  const growX = Math.max(0, m - minX + 1, maxX + 1 - (m + cw - 1));
  const growTop = Math.max(0, m - minY + 1);
  const growBottom = Math.max(0, maxY + 1 - (m + ch - 1));
  const outW = cw + growX * 2;
  const outH = ch + growTop + growBottom;
  const crop = (grid: Uint8Array) => {
    const out = new Uint8Array(outW * outH);
    for (let y = 0; y < outH; y++) {
      const from = (y + m - growTop) * w + m - growX;
      out.set(grid.subarray(from, from + outW), y * outW);
    }
    return encodePixelGridRle(out);
  };

  return {
    gridWidth: outW,
    gridHeight: outH,
    perspective: character.perspective,
    directions: [...character.directions],
    palette,
    activeAnimation: character.activeAnimation,
    activeDirection: character.activeDirection,
    outlineStyle: spec.outline,
    shadingStyle: item.shadingStyle,
    canvasPad: { x: charPad.x + growX, top: charPad.top + growTop, bottom: charPad.bottom + growBottom },
    equipment: spec,
    animations: Object.fromEntries(
      clips.map(({ name, clip, dirs }) => [
        name,
        {
          name,
          fps: clip.fps,
          loop: clip.loop,
          framesByDirection: Object.fromEntries(
            dirs.map(({ dir, frames }) => [
              dir,
              frames.map((f) => ({ rleBase64: crop(f.grid), ...(f.durationMs ? { durationMs: f.durationMs } : {}) })),
            ])
          ),
        },
      ])
    ),
  };
}

type LayerCanvas = Pick<PixelSpriteData, 'gridWidth' | 'gridHeight' | 'canvasPad'>;

/** Position of a layer inside its character node so that both canvases line up. */
export function equipmentLayerBox(characterNode: { width: number; height: number }, character: LayerCanvas, layer: LayerCanvas) {
  const sx = characterNode.width / character.gridWidth;
  const sy = characterNode.height / character.gridHeight;
  return {
    x: ((character.canvasPad?.x ?? 0) - (layer.canvasPad?.x ?? 0)) * sx,
    y: ((character.canvasPad?.top ?? 0) - (layer.canvasPad?.top ?? 0)) * sy,
    width: layer.gridWidth * sx,
    height: layer.gridHeight * sy,
  };
}

function rebuild(sprite: PixelSpriteData, recipePatch: Record<string, unknown>): PixelSpriteData {
  const pad = sprite.canvasPad ?? { x: 0, top: 0, bottom: 0 };
  const next: PixelSpriteData = {
    ...structuredClone(sprite),
    gridWidth: sprite.gridWidth - pad.x * 2,
    gridHeight: sprite.gridHeight - pad.top - pad.bottom,
    canvasPad: undefined,
    palette: [],
    animations: {},
    characterRecipe: { ...sprite.characterRecipe, ...recipePatch },
  };
  // One call per clip repeats how clips were added, which keeps palettes comparable.
  for (const [name, clip] of Object.entries(sprite.animations)) {
    addCharacterClips(next, [{ name, frameCount: Object.values(clip.framesByDirection)[0]?.length, fps: clip.fps, loop: clip.loop }]);
  }
  // Style-locked characters are redrawn in their locked colors.
  const { styleLocks, ...plain } = next;
  return (styleLocks ?? []).reduce<PixelSpriteData>(snapSpriteToPalette, plain);
}

/** Frame pixels as colors, trimmed to content, so palette order and padding do not matter. */
function fingerprint(sprite: PixelSpriteData): string {
  const pad = sprite.canvasPad ?? { x: 0, top: 0, bottom: 0 };
  const parts: string[] = [];
  for (const [name, clip] of Object.entries(sprite.animations)) {
    for (const [dir, frames] of Object.entries(clip.framesByDirection)) {
      (frames ?? []).forEach((f, i) => {
        const g = decodePixelGridRle(f.rleBase64, sprite.gridWidth, sprite.gridHeight);
        let hash = 0;
        for (let k = 0; k < g.length; k++) {
          if (!g[k]) continue;
          const x = (k % sprite.gridWidth) - pad.x;
          const y = Math.floor(k / sprite.gridWidth) - pad.top;
          const color = parseInt((sprite.palette[g[k] - 1] ?? '#0').slice(1), 16);
          hash = (hash + Math.imul(color ^ Math.imul(x + 977, 73856093) ^ Math.imul(y + 977, 19349663), 0x5bd1e995)) | 0;
        }
        parts.push(`${name}/${dir}/${i}:${hash}`);
      });
    }
  }
  return parts.sort().join('|');
}

/**
 * Template characters are drawn with a weapon in hand. Returns the same character empty-handed, or
 * null when there is nothing to remove. Refuses to discard manual pixel edits unless allowed.
 */
export function removeBuiltInWeapon(sprite: PixelSpriteData, allowRegenerate = false): PixelSpriteData | null {
  if (!hasCharacterRecipe(sprite) || resolveBuiltInWeapon(sprite) === 'none') return null;
  if (!allowRegenerate && fingerprint(rebuild(sprite, {})) !== fingerprint(sprite)) {
    throw new Error(
      'This character has a drawn-in weapon, and its pixels were edited or made by an older version. Removing the weapon would redraw it and lose those edits. Pass allowRegenerate: true to accept that, or create the character with weapon: "none".'
    );
  }
  return rebuild(sprite, { weapon: 'none' });
}
