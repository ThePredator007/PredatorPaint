import { describe, expect, it } from 'vitest';
import { pixelizeRgbaBuffer, pixelizeSpriteSheetRgba } from '../src/renderer/engine/pixelizerEngine';
import { generatePixelCharacterSprite } from '../src/renderer/engine/pixelCharacterGenerator';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';

describe('v4.0 Pixel Studio — Pixelizer & Unity/Aseprite Sprite Sheet Exporter', () => {
  it('removes solid corner backdrop, downscales cleanly to 16x16 with locked palette, and slices sheets', () => {
    const srcW = 64;
    const srcH = 64;
    const rgba = new Uint8ClampedArray(srcW * srcH * 4);
    // Solid magenta chroma-key backdrop (#ff00ff) + crisp cyan square in center
    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const p = (y * srcW + x) * 4;
        const inCenter = x >= 16 && x < 48 && y >= 16 && y < 48;
        rgba[p] = inCenter ? 0 : 255;
        rgba[p + 1] = inCenter ? 229 : 0;
        rgba[p + 2] = inCenter ? 255 : 255;
        rgba[p + 3] = 255;
      }
    }

    const res = pixelizeRgbaBuffer(rgba, srcW, srcH, {
      gridWidth: 16,
      gridHeight: 16,
      lockPalette: 'cyber-neon',
      removeBackground: true,
      outlineStyle: 'black',
    });

    expect(res.gridWidth).toBe(16);
    expect(res.gridHeight).toBe(16);
    // 8x8 center = 64 pixels + 32 outline pixels = 96 non-empty pixels!
    expect(res.nonEmptyPixels).toBeGreaterThanOrEqual(64);
    expect(res.nonEmptyPixels).toBeLessThan(16 * 16);

    const sliced = pixelizeSpriteSheetRgba(rgba, srcW, srcH, 2, 2, {
      gridWidth: 8,
      gridHeight: 8,
      maxColors: 8,
    });
    expect(sliced.frames.length).toBe(4);
  });

  it('builds 1:1 PNG sprite sheet, Aseprite JSON metadata, and Unity 6 FilterMode.Point importer C# script', () => {
    const sprite = generatePixelCharacterSprite({
      archetype: 'rogue',
      gridSize: 32,
      directions: 4,
      animations: ['idle', 'walk'],
    });
    const bundle = buildPixelSpriteSheetBundle('NightRogue', sprite, {
      scale: 2,
      pixelsPerUnit: 32,
    });

    // 4 directions * 2 animations = 8 rows; max cols = 8 (walk has 8 frames); cell = 64x64
    expect(bundle.cellWidth).toBe(64);
    expect(bundle.cellHeight).toBe(64);
    expect(bundle.sheetWidth).toBe(8 * 64);
    expect(bundle.sheetHeight).toBe(8 * 64);
    expect(bundle.frameCount).toBe(4 * 6 + 4 * 8); // 56 frames (6 idle + 8 walk per dir)
    expect(bundle.pngBytes[0]).toBe(0x89);
    expect(bundle.pngBytes[1]).toBe(0x50); // PNG signature

    const ase = JSON.parse(bundle.asepriteJson);
    expect(ase.meta.frameTags.length).toBe(8);
    expect(Object.keys(ase.frames).length).toBe(56);

    expect(bundle.unityImporterCs).toContain('FilterMode.Point');
    expect(bundle.unityImporterCs).toContain('TextureImporterCompression.Uncompressed');
    expect(bundle.unityImporterCs).toContain('SpriteImportMode.Multiple');
    expect(bundle.unityImporterCs).toContain('CreatePixelClip');
  });
});
