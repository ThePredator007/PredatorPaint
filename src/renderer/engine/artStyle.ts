import { ArtStyle, PixelDirection, PixelSpriteData, SceneNode } from '@shared/types/scene';
import { GROUND_SHADOW_HEX, hasCharacterRecipe } from './pixelCharacterGenerator';
import { decodePixelGridRle, encodePixelGridRle, hexToRgb, PIXEL_PALETTES } from './pixelEngine';
import { quantizeColorsKMeans } from './pixelizerEngine';
import { checkPixelSpriteQuality } from './pixelQuality';

type Lab = [number, number, number];

function toOklab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459085 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const labDistance = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function resolvePalette(palette: string | string[]): string[] {
  if (typeof palette === 'string') {
    const named = PIXEL_PALETTES[palette];
    if (!named) throw new Error(`Unknown palette "${palette}". Available: ${Object.keys(PIXEL_PALETTES).join(', ')}`);
    return [...new Set(named)];
  }
  const bad = palette.filter((c) => !/^#[0-9a-f]{6}$/i.test(c));
  if (bad.length) throw new Error(`Palette colors must look like #a1b2c3. Wrong: ${bad.slice(0, 5).join(', ')}`);
  const clean = [...new Set(palette.map((c) => c.toLowerCase()))];
  if (clean.length < 2 || clean.length > 200) throw new Error('A palette needs 2 to 200 different colors.');
  return clean;
}

/** Reduces a color list to at most `max` colors, for palettes taken from existing art. */
export function condensePalette(colors: string[], max: number): string[] {
  const unique = [...new Set(colors.map((c) => c.toLowerCase()))];
  if (unique.length <= max) return unique;
  return [...new Set(quantizeColorsKMeans(unique.map(hexToRgb), max).map((c) => c.toLowerCase()))];
}

/**
 * Moves every color of a sprite to the closest palette color and drops unused ones. Returns the same
 * object when nothing has to change. The ground shadow keeps its marker color.
 */
export function snapSpriteToPalette(sprite: PixelSpriteData, palette: string[]): PixelSpriteData {
  const allowed = new Set(palette);
  const last = sprite.styleLocks?.at(-1);
  const locked = last?.length === palette.length && last.every((c) => allowed.has(c));
  const free = (c: string) => c === GROUND_SHADOW_HEX || allowed.has(c);
  if (locked && sprite.palette.every((c) => free(c.toLowerCase()))) return sprite;

  const labs = palette.map(toOklab);
  const next: string[] = [];
  const target = new Map<number, number>();
  const mapIndex = (v: number): number => {
    let to = target.get(v);
    if (to === undefined) {
      let hex = (sprite.palette[v - 1] ?? '#000000').toLowerCase();
      if (!free(hex)) {
        const lab = toOklab(hex);
        let best = 0;
        for (let i = 1; i < labs.length; i++) if (labDistance(lab, labs[i]) < labDistance(lab, labs[best])) best = i;
        hex = palette[best];
      }
      to = next.indexOf(hex) + 1 || next.push(hex);
      target.set(v, to);
    }
    return to;
  };
  const animations = Object.fromEntries(
    Object.entries(sprite.animations).map(([name, clip]) => [
      name,
      {
        ...clip,
        framesByDirection: Object.fromEntries(
          (Object.entries(clip.framesByDirection) as Array<[PixelDirection, Array<{ rleBase64: string }>]>).map(([dir, frames]) => [
            dir,
            frames.map((f) => ({
              ...f,
              rleBase64: encodePixelGridRle(decodePixelGridRle(f.rleBase64, sprite.gridWidth, sprite.gridHeight).map((v) => (v ? mapIndex(v) : 0))),
            })),
          ])
        ),
      },
    ])
  ) as PixelSpriteData['animations'];
  return { ...sprite, animations, palette: next, styleLocks: locked ? sprite.styleLocks : [...(sprite.styleLocks ?? []), [...palette]] };
}

/** Values a generator uses when the caller leaves them out. */
export function styleDefaults(action: string, style: ArtStyle | undefined): Record<string, unknown> {
  if (!style) return {};
  const { perspective, directions, outline: outlineStyle, shading: shadingStyle, displayScale, palette: lockPalette, sizes } = style;
  const all: Record<string, Record<string, unknown>> = {
    create_pixel_character: { gridSize: sizes?.character, perspective, directions, outlineStyle, shadingStyle, displayScale },
    generate_pixel_ai: { gridSize: sizes?.character, perspective, directions, outlineStyle, lockPalette, displayScale },
    pixelize_image: { perspective, outlineStyle, lockPalette, displayScale },
    create_pixel_vfx: { gridSize: sizes?.vfx, displayScale },
    create_rpg_equipment: { gridSize: sizes?.item, outlineStyle, displayScale },
    create_dungeon_tileset: { tileSize: sizes?.tile, displayScale },
    import_rendered_sprites: { lockPalette },
    create_painted_vfx: { look: style.camera?.look, gridSize: sizes?.painted, elevation: style.camera?.elevation, directions, noOutline: outlineStyle === 'none' || undefined },
    create_vfx_skill: { look: style.camera?.look, gridSize: sizes?.painted, elevation: style.camera?.elevation, directions, noOutline: outlineStyle === 'none' || undefined },
  };
  return Object.fromEntries(Object.entries(all[action] ?? {}).filter(([, v]) => v !== undefined));
}

/** Sentence added to AI image prompts. */
export function stylePrompt(style: ArtStyle | undefined): string {
  if (!style) return '';
  const parts = [style.notes?.trim(), style.palette && style.palette.length <= 40 ? `Use only these colors: ${style.palette.join(' ')}.` : ''].filter(Boolean);
  return parts.length ? ` Art style: ${parts.join(' ')}` : '';
}

export interface ArtStyleIssue {
  nodeId: string;
  name: string;
  check: 'palette' | 'size' | 'pixel-scale' | 'outline' | 'shading' | 'perspective' | 'directions' | 'camera' | 'look' | 'medium';
  message: string;
}

/** Compares one asset with the locked style. Nodes that are not game sprites return nothing. */
export function checkNodeStyle(node: SceneNode, style: ArtStyle): ArtStyleIssue[] {
  const issues: ArtStyleIssue[] = [];
  const add = (check: ArtStyleIssue['check'], message: string) => issues.push({ nodeId: node.id, name: node.name, check, message });
  const expect = (check: ArtStyleIssue['check'], label: string, actual: unknown, wanted: unknown) => {
    if (wanted !== undefined && actual !== undefined && actual !== wanted) add(check, `${label} is ${actual}, the style says ${wanted}.`);
  };
  const sprite = node.pixelSprite;
  const source = sprite?.render3d ?? node.spriteClips?.render3d;
  const kit = node.dungeonKit;
  if (kit) {
    expect('medium', 'Medium', 'painted', style.medium);
    expect('camera', 'Camera elevation', kit.elevation, style.camera?.elevation);
    expect('size', 'Base size', kit.gridSize, style.sizes?.painted);
    return issues;
  }
  const vfx = node.spriteClips?.paintedVfx;
  if (vfx) {
    expect('medium', 'Medium', 'painted', style.medium);
    expect('camera', 'Camera elevation', vfx.elevation, style.camera?.elevation);
    expect('camera', 'Look', vfx.look ?? 'soft', style.camera?.look);
    expect('size', 'Base size', vfx.gridSize, style.sizes?.painted);
    return issues;
  }
  if (!sprite && !source) return issues;
  if (source) {
    expect('medium', 'Medium', source.style, style.medium);
    expect('camera', 'Camera elevation', source.job.cameraElevation, style.camera?.elevation);
    expect('look', 'Lighting look', source.job.look, style.camera?.look);
    if (!sprite) {
      expect('size', 'Base size', source.job.gridSize, style.sizes?.painted);
      expect('directions', 'Direction count', source.job.directions.length, style.directions);
      if (style.outline) expect('outline', 'Outline', source.job.outline3d > 0, style.outline !== 'none');
    }
  }
  if (!sprite) return issues;

  if (style.palette) {
    const extra = checkPixelSpriteQuality(sprite, { allowedPalette: style.palette }).issues.find((i) => i.check === 'off-palette');
    if (extra) add('palette', extra.message);
  }
  // Layers copy scale and size from the character they are attached to.
  if (sprite.equipment || sprite.equipment3d) return issues;

  const scale = node.width / sprite.gridWidth;
  if (style.displayScale !== undefined && Math.abs(scale - style.displayScale) > 0.01) {
    add('pixel-scale', `One pixel is drawn ${+scale.toFixed(2)} wide, the style says ${style.displayScale}. Mixed pixel sizes look wrong next to each other.`);
  }
  const base = sprite.gridWidth - (sprite.canvasPad?.x ?? 0) * 2;
  const profile = checkPixelSpriteQuality(sprite).profile;
  if (profile === 'vfx') return issues;
  if (profile === 'tile') {
    expect('size', 'Tile size', base, style.sizes?.tile);
    return issues;
  }
  // Chests, portals and other dungeon props are drawn without an outline on purpose.
  if (profile !== 'prop' || sprite.outlineStyle !== 'none') expect('outline', 'Outline', sprite.outlineStyle, style.outline);
  if (profile === 'character') {
    expect('size', 'Character base size', base, style.sizes?.character);
    expect('perspective', 'Perspective', sprite.perspective, style.perspective);
    expect('directions', 'Direction count', sprite.directions.length, style.directions);
    if (hasCharacterRecipe(sprite)) expect('shading', 'Shading', sprite.shadingStyle, style.shading);
  }
  return issues;
}

/** Problems that make a palette hard to draw with. */
export function paletteAdvice(palette: string[]): string[] {
  const light = palette.map((c) => toOklab(c)[0]);
  const out: string[] = [];
  if (palette.length < 12) out.push(`Only ${palette.length} colors: shades may merge into flat areas.`);
  if (Math.min(...light) > 0.35) out.push('No dark color for outlines and shadows.');
  if (Math.max(...light) < 0.85) out.push('No light color for highlights.');
  return out;
}
