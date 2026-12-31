import { describe, expect, it } from 'vitest';
import { generatePixelVfxSprite, PixelVfxPreset } from '../src/renderer/engine/pixelVfxGenerator';
import { decodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';

const ALL_PRESETS: PixelVfxPreset[] = [
  'explosion',
  'fire',
  'lightning',
  'slash',
  'hit-spark',
  'heal-aura',
  'portal',
  'smoke-puff',
  'splash',
  'level-up',
];

describe('v4.1 Pixel Studio — Standalone Pixel VFX Generator', () => {
  it('generates all 10 animated pixel VFX presets with distinct multi-frame motion and custom element palettes', () => {
    for (const preset of ALL_PRESETS) {
      const sprite = generatePixelVfxSprite({
        preset,
        gridSize: 32,
        element: preset === 'fire' ? 'poison' : 'default',
      });
      const clip = sprite.animations[preset];
      expect(clip).toBeDefined();
      const frames = clip.framesByDirection.S!;
      expect(frames.length).toBeGreaterThanOrEqual(6);

      // Verify frame 0 and mid frame are visually distinct and non-empty
      const midIdx = Math.floor(frames.length / 2);
      expect(frames[0].rleBase64).not.toBe(frames[midIdx].rleBase64);

      const decoded = decodePixelGridRle(frames[midIdx].rleBase64, 32, 32);
      const nonZero = decoded.reduce((acc, v) => acc + (v > 0 ? 1 : 0), 0);
      expect(nonZero).toBeGreaterThan(10);
    }
  });

  it('exports a pixel VFX sprite cleanly into a Unity 6 FilterMode.Point + Aseprite sprite sheet bundle', () => {
    const vfx = generatePixelVfxSprite({
      preset: 'explosion',
      gridSize: 48,
      frameCount: 10,
      element: 'arcane',
    });
    const bundle = buildPixelSpriteSheetBundle('ArcaneExplosion', vfx, { scale: 2, pixelsPerUnit: 48 });
    expect(bundle.frameCount).toBe(10);
    expect(bundle.cellWidth).toBe(96);
    expect(bundle.cellHeight).toBe(96);
    expect(bundle.sheetWidth).toBe(10 * 96);
    expect(bundle.unityImporterCs).toContain('FilterMode.Point');
    expect(bundle.unityImporterCs).toContain('ArcaneExplosion_explosion_S');
  });
});
