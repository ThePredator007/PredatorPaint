import { describe, expect, it } from 'vitest';
import { PAINTED_VFX_PRESETS, presetRecipe, renderPaintedVfx, vfxGlow } from '../src/renderer/engine/paintedVfx';
import { buildGameCharacterBundle } from '../src/renderer/export/gameCharacterExporter';
import { PaintedVfxLayer, PaintedVfxRecipe, PredatorProject, SceneNode } from '../src/shared/types/scene';

const draw = (layers: PaintedVfxLayer[], more: Partial<PaintedVfxRecipe> = {}) =>
  renderPaintedVfx({ layers, frames: 12, fps: 24, loop: false, gridSize: 64, elevation: 40, directions: 1, ...more }, ['S']);
const colors = ['#ffffff', '#ffcc33', '#ee6611', '#771111'];
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
/** Average brightness of the solid pixels */
const heat = (f: Uint8ClampedArray) => {
  let sum = 0, n = 0;
  for (let i = 0; i < f.length; i += 4) if (f[i + 3] > 200) (sum += f[i] + f[i + 1] + f[i + 2]), n++;
  return sum / n;
};

describe('v8.0 effect quality', () => {
  it('draws the new layer types, as a loop without a jump and once', () => {
    const layers: PaintedVfxLayer[] = [
      { name: 'trails', type: 'trails', colors, size: 0.05, count: 9, spread: 0.8, rise: 0.5, up: 0.2 },
      { name: 'rays', type: 'rays', colors, size: 0.12, count: 9, spread: 0.5, rise: 1.2 },
      { name: 'burst', type: 'rays', plane: 'screen', colors, size: 0.12, count: 9, rise: 0.8, up: 0.5 },
      { name: 'ribbon', type: 'ribbon', colors, size: 0.05, count: 2, spread: 0.5, rise: 1.2, spin: 400 },
    ];
    for (const l of layers) {
      const once = draw([l]);
      expect(once.warnings, l.name).toEqual([]);
      expect(difference(once.frames.S![3], once.frames.S![6]), l.name).toBeGreaterThan(0.05);
      const f = draw([l], { loop: true }).frames.S!;
      const steps = f.map((x, i) => difference(x, f[(i + 1) % f.length]));
      expect(steps.pop()!, l.name).toBeLessThan(Math.max(...steps) * 1.5);
    }
  });

  it('lets a burst of fire cool down', () => {
    const f = draw([{ name: 'fire', type: 'fire', colors, size: 0.3, count: 20, spread: 0.5, rise: 0.2, up: 0.4 }]).frames.S!;
    expect(heat(f[8])).toBeLessThan(heat(f[2]) * 0.85);
  });

  it('knows which effects shine', () => {
    const glow = (name: string, look?: PaintedVfxRecipe['look']) => vfxGlow({ ...presetRecipe(name), look });
    for (const name of ['explosion', 'projectile', 'beam', 'heal', 'lightning-strike']) expect(glow(name), name).toBeGreaterThan(0.9);
    for (const name of ['dust', 'blood-hit', 'poison-cloud', 'earthquake', 'bleeding']) expect(glow(name), name).toBe(0);
    expect(glow('explosion', 'clay')).toBe(0);
    for (const name of Object.keys(PAINTED_VFX_PRESETS)) expect(glow(name)).toBeLessThanOrEqual(1);
  });

  it('gives shining effects a glow shader in Unity, and only those', () => {
    const bundle = (preset: string) => {
      const node = {
        id: 'fx', name: 'My Effect', type: 'slot', visible: true, x: 0, y: 0, width: 50, height: 50, childIds: [],
        spriteClips: { activeClip: 'effect', paintedVfx: { ...presetRecipe(preset), gridSize: 64, elevation: 40, directions: 1 }, clips: { effect: { name: 'effect', fps: 10, loop: false, frames: [{ assetId: 'a', durationFrames: 1 }] } } },
      } as unknown as SceneNode;
      return buildGameCharacterBundle(node, { nodes: { fx: node }, assets: { a: { id: 'a', name: 'a', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA' } } } as unknown as PredatorProject, { includePlayableHtml: false }).files;
    };
    const shader = bundle('explosion').find((f) => f.filename.endsWith('.shader'))!;
    expect(shader.content).toContain('Shader "PredatorPaint/Glow (My_Effect)"');
    expect(bundle('dust').some((f) => f.filename.endsWith('.shader'))).toBe(false);
  });
});
