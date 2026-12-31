import { describe, expect, it } from 'vitest';
import { checkNodeStyle, condensePalette, resolvePalette, snapSpriteToPalette, styleDefaults, stylePrompt } from '../src/renderer/engine/artStyle';
import { addCharacterClips, generatePixelCharacterSprite, GROUND_SHADOW_HEX } from '../src/renderer/engine/pixelCharacterGenerator';
import { removeBuiltInWeapon } from '../src/renderer/engine/pixelEquipment';
import { decodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { generateDungeonTileset } from '../src/renderer/engine/rpgAssetEngine';
import { checkPixelSpriteQuality } from '../src/renderer/engine/pixelQuality';
import { migrateProjectToV3 } from '../src/shared/migration';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { ArtStyle, PixelSpriteData, SceneNode } from '../src/shared/types/scene';

const palette = resolvePalette('endesga32');
const knight = () => generatePixelCharacterSprite({ archetype: 'knight', gridSize: 32, directions: 4, animations: ['idle', 'walk'], canvasFit: 'expand' });
const colorsOf = (s: PixelSpriteData) => s.palette.filter((c) => c !== GROUND_SHADOW_HEX);
const silhouette = (s: PixelSpriteData) =>
  Array.from(decodePixelGridRle(s.animations.walk.framesByDirection.E![1].rleBase64, s.gridWidth, s.gridHeight), (v) => (v ? 1 : 0)).join('');

describe('v5.6 art style lock', () => {
  it('moves a sprite to the palette without changing its shape', () => {
    const before = knight();
    const after = snapSpriteToPalette(before, palette);
    expect(colorsOf(before).some((c) => !palette.includes(c))).toBe(true);
    expect(colorsOf(after).every((c) => palette.includes(c))).toBe(true);
    expect(colorsOf(after).length).toBeGreaterThan(5);
    expect(silhouette(after)).toBe(silhouette(before));
    expect(checkPixelSpriteQuality(after, { allowedPalette: palette }).issues).toEqual([]);
    expect(snapSpriteToPalette(after, palette)).toBe(after);
  });

  it('keeps a locked character able to gain clips and swap its built-in weapon', () => {
    const locked = structuredClone(snapSpriteToPalette(knight(), palette));
    addCharacterClips(locked, [{ name: 'attack' }]);
    const again = snapSpriteToPalette(locked, palette);
    expect(again.styleLocks).toHaveLength(1);
    expect(colorsOf(again).every((c) => palette.includes(c))).toBe(true);
    const bare = removeBuiltInWeapon(again)!;
    expect(bare.characterRecipe!.weapon).toBe('none');
    expect(colorsOf(bare).every((c) => palette.includes(c))).toBe(true);
  });

  it('still protects manual edits on a locked character', () => {
    const locked = structuredClone(snapSpriteToPalette(knight(), palette));
    locked.animations.idle.framesByDirection.S![0] = locked.animations.walk.framesByDirection.S![1];
    expect(() => removeBuiltInWeapon(locked)).toThrow(/edited/);
  });

  it('gives generators only the values the style defines', () => {
    const style: ArtStyle = { name: 'x', palette, outline: 'black', displayScale: 4, sizes: { character: 48, item: 24 }, notes: 'dark fantasy' };
    expect(styleDefaults('create_pixel_character', style)).toEqual({ gridSize: 48, outlineStyle: 'black', displayScale: 4 });
    expect(styleDefaults('create_rpg_equipment', style)).toEqual({ gridSize: 24, outlineStyle: 'black', displayScale: 4 });
    expect(styleDefaults('create_frame', style)).toEqual({});
    expect(styleDefaults('create_pixel_character', undefined)).toEqual({});
    expect(stylePrompt(style)).toContain('dark fantasy');
    expect(stylePrompt(undefined)).toBe('');
  });

  it('lists how an asset differs from the style', () => {
    const project = createStarterProject();
    const base = project.nodes[project.pages[0].rootIds[0]];
    const sprite = knight();
    const node: SceneNode = { ...base, type: 'pixel-sprite', width: sprite.gridWidth * 8, height: sprite.gridHeight * 8, pixelSprite: sprite };
    const style: ArtStyle = { name: 'x', palette, outline: 'black', displayScale: 4, directions: 8, sizes: { character: 48 } };
    expect(checkNodeStyle(node, style).map((i) => i.check).sort()).toEqual(['directions', 'outline', 'palette', 'pixel-scale', 'size']);
    const good: ArtStyle = { name: 'x', palette, outline: 'selective', displayScale: 8, directions: 4, sizes: { character: 32 } };
    expect(checkNodeStyle({ ...node, pixelSprite: snapSpriteToPalette(sprite, palette) }, good)).toEqual([]);
    expect(checkNodeStyle(base, style)).toEqual([]);
    for (const tile of generateDungeonTileset({ biome: 'crypt', tileSize: 32, seed: 1 })) {
      const tileNode: SceneNode = { ...base, type: 'pixel-sprite', width: 256, height: 256, pixelSprite: snapSpriteToPalette(tile.pixelSprite, palette) };
      expect(checkNodeStyle(tileNode, good)).toEqual([]);
    }
  });

  it('validates palettes and keeps the style when a project is opened', () => {
    expect(() => resolvePalette('nope')).toThrow(/Available/);
    expect(() => resolvePalette(['red', '#000000'])).toThrow(/red/);
    expect(condensePalette(palette, 8).length).toBeLessThanOrEqual(8);
    const artStyle: ArtStyle = { name: 'Dungeon', palette };
    expect(migrateProjectToV3({ ...createStarterProject(), artStyle }).artStyle).toEqual(artStyle);
  });
});
