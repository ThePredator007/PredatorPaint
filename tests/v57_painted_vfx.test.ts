import { describe, expect, it } from 'vitest';
import { isDirectional, PAINTED_VFX_PRESETS, presetRecipe, renderPaintedVfx } from '../src/renderer/engine/paintedVfx';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { PaintedVfxRecipe } from '../src/shared/types/scene';

const recipe = (preset: string, patch: Partial<PaintedVfxRecipe> = {}): PaintedVfxRecipe => ({
  ...presetRecipe(preset),
  gridSize: 64,
  elevation: 40,
  directions: 1,
  ...patch,
});
const opaque = (f: Uint8ClampedArray) => f.reduce((n, v, i) => n + (i % 4 === 3 && v > 100 ? 1 : 0), 0);
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
/** Average column of the visible pixels relative to the pivot */
const lean = (f: Uint8ClampedArray, w: number, px: number) => {
  let sum = 0;
  let n = 0;
  for (let i = 3; i < f.length; i += 4) if (f[i] > 100) (sum += ((i - 3) / 4) % w), n++;
  return sum / n - px;
};

describe('v5.7 painted effects', () => {
  it.each(Object.keys(PAINTED_VFX_PRESETS))('draws %s without cutting it off', (name) => {
    const r = recipe(name);
    const art = renderPaintedVfx(r, ['SE']);
    expect(art.warnings).toEqual([]);
    expect(art.frames.SE).toHaveLength(r.frames);
    expect(Math.max(...art.frames.SE!.map(opaque))).toBeGreaterThan(40);
    expect(art.pivot.x * 2).toBe(art.width);
  });

  it('draws the same way each time', () => {
    const a = renderPaintedVfx(recipe('explosion'), ['S']).frames.S![4];
    const b = renderPaintedVfx(recipe('explosion'), ['S']).frames.S![4];
    expect(a).toEqual(b);
  });

  it('closes loops without a jump', () => {
    for (const name of ['projectile', 'magic-circle', 'poison-cloud', 'flame']) {
      const f = renderPaintedVfx(recipe(name), ['E']).frames.E!;
      const steps = f.map((x, i) => difference(x, f[(i + 1) % f.length]));
      const seam = steps.pop()!;
      expect(seam, name).toBeLessThan(Math.max(...steps) * 1.5);
    }
  });

  it('turns directional effects with the character', () => {
    expect(isDirectional(recipe('slash').layers)).toBe(true);
    expect(isDirectional(recipe('explosion').layers)).toBe(false);
    const art = renderPaintedVfx(recipe('projectile'), ['E', 'W']);
    // The tail trails behind the head
    expect(lean(art.frames.E![3], art.width, art.pivot.x)).toBeLessThan(-3);
    expect(lean(art.frames.W![3], art.width, art.pivot.x)).toBeGreaterThan(3);
  });

  it('changes only what a layer edit touches', () => {
    const r = recipe('impact');
    const hidden = { ...r, layers: r.layers.map((l) => (l.name === 'star' ? { ...l, hidden: true } : l)) };
    const full = Math.max(...renderPaintedVfx(r, ['S']).frames.S!.map(opaque));
    const less = Math.max(...renderPaintedVfx(hidden, ['S']).frames.S!.map(opaque));
    expect(less).toBeLessThan(full);
    expect(less).toBeGreaterThan(0);
    expect(() => renderPaintedVfx({ ...r, layers: r.layers.map((l) => ({ ...l, hidden: true })) }, ['S'])).toThrow(/empty/);
    expect(() => presetRecipe('nope')).toThrow(/Available/);
  });

  it('shows an attached effect only during its own clip', () => {
    const project = createStarterProject();
    const root = project.pages[0].rootIds[0];
    const base = { ...project.nodes[root], childIds: [] as string[], type: 'slot' as const, fills: [], strokes: [] };
    const clip = (name: string, img: string) => ({ [name]: { name, fps: 24, loop: true, frames: [{ assetId: img, durationFrames: 1 }] } });
    project.nodes.hero = { ...base, id: 'hero', parentId: root, childIds: ['fx'], spriteClips: { activeClip: 'attack_W', clips: { ...clip('idle_S', 'data:i'), ...clip('attack_W', 'data:a') } } };
    project.nodes.fx = { ...base, id: 'fx', parentId: 'hero', spriteClips: { activeClip: 'attack_W', clips: clip('attack_W', 'data:fx'), followsParent: true } };
    project.nodes[root].childIds.push('hero');
    const fx = () =>
      compileSceneToDrawList(project.nodes[root], project, { animationFrame: 0 }).root.children.find((n) => n.id === 'hero')!.children[0]?.imageUrl;
    expect(fx()).toBe('data:fx');
    project.nodes.hero.spriteClips!.activeClip = 'idle_S';
    expect(fx()).toBeUndefined();
  });
});
