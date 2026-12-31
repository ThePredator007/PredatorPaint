import { describe, expect, it } from 'vitest';
import {
  generateDungeonTileset,
  generateRpgEquipmentSprite,
  remapPixelSpriteToTier,
} from '../src/renderer/engine/rpgAssetEngine';
import { generatePixelCharacterSprite } from '../src/renderer/engine/pixelCharacterGenerator';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';

describe('PredatorPaint v5.1 — Modular 2D RPG Factory (Hand-Sockets, Equipment, Palette Tiers & Dungeon Tiles)', () => {
  it('exports per-frame hand, offHand, and head sockets in Aseprite JSON for unlimited Paper-Doll weapons', () => {
    const knight = generatePixelCharacterSprite({
      archetype: 'knight',
      gridWidth: 32,
      gridHeight: 32,
      directions: ['S', 'N', 'E'],
      animations: ['idle', 'attack'],
      weapon: 'sword',
    });

    const bundle = buildPixelSpriteSheetBundle('hero_base', knight, { scale: 2 });
    const parsed = JSON.parse(bundle.asepriteJson);
    const sKey = 'hero_base_attack_S_0';
    const nKey = 'hero_base_attack_N_0';

    expect(parsed.frames[sKey]?.sockets?.hand).toBeDefined();
    expect(parsed.frames[sKey].sockets.hand.behindBody).toBe(false);
    expect(parsed.frames[nKey].sockets.hand.behindBody).toBe(true);
    expect(typeof parsed.frames[sKey].sockets.hand.angleDeg).toBe('number');
    expect(parsed.frames[sKey].sockets.head.y).toBeGreaterThan(0);
  });

  it('generates all 9 RPG equipment kinds with grip pivots and remaps any pixel-sprite into tier variants', () => {
    const kinds = ['sword', 'greatsword', 'bow', 'staff', 'dagger', 'axe', 'shield', 'helmet', 'potion'] as const;
    for (const kind of kinds) {
      const res = generateRpgEquipmentSprite({ kind, tier: 'fire', gridSize: 32 });
      expect(res.pixelSprite.gridWidth).toBe(32);
      expect(res.pixelSprite.palette.length).toBeGreaterThanOrEqual(4);
      expect(res.gripPivot.pivotX).toBeGreaterThan(0);
      expect(res.gripPivot.pivotY).toBeGreaterThan(0);
    }

    const baseSword = generateRpgEquipmentSprite({ kind: 'greatsword', tier: 'steel', gridSize: 32 }).pixelSprite;
    const iceVariant = remapPixelSpriteToTier(baseSword, 'ice');
    const goldVariant = remapPixelSpriteToTier(baseSword, 'gold');

    expect(iceVariant.palette.length).toBe(baseSword.palette.length);
    expect(iceVariant.palette).not.toEqual(baseSword.palette);
    expect(goldVariant.palette).not.toEqual(iceVariant.palette);
  });

  it('generates cohesive 5-tile procedural dungeon tilesets across all 5 biomes', () => {
    for (const biome of ['crypt', 'lava', 'ice', 'arcane', 'forest'] as const) {
      const tiles = generateDungeonTileset({ biome, tileSize: 32, seed: 99 });
      expect(tiles.length).toBe(5);
      expect(tiles.map((t) => t.name)).toEqual([
        `${biome}_floor`,
        `${biome}_wall`,
        `${biome}_chest`,
        `${biome}_spikes`,
        `${biome}_boss_portal`,
      ]);
      expect(tiles[0].pixelSprite.gridWidth).toBe(32);
    }
  });
});
