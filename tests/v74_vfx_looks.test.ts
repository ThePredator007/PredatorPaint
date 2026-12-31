import { describe, expect, it } from 'vitest';
import { PAINTED_VFX_PRESETS, presetRecipe, renderPaintedVfx } from '../src/renderer/engine/paintedVfx';
import { checkNodeStyle, styleDefaults } from '../src/renderer/engine/artStyle';
import { renderDrawNodeToCanvas2D } from '../src/renderer/engine/canvas2dRenderer';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { DrawingLook, PaintedVfxRecipe } from '../src/shared/types/scene';

const LOOKS: DrawingLook[] = ['soft', 'lowpoly', 'anime', 'comic', 'clay', 'flat', 'rendered'];
const make = (preset: string, look?: DrawingLook): PaintedVfxRecipe => ({ ...presetRecipe(preset), gridSize: 64, elevation: 40, directions: 1, look });
const solid = (f: Uint8ClampedArray) => f.reduce((n, v, i) => n + (i % 4 === 3 && v > 100 ? 1 : 0), 0);
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

describe('v7.4 effect styles and new effects', () => {
  it.each(['projectile', 'poison-cloud', 'tornado', 'shield'])('draws %s differently in every style, in the same size', (preset) => {
    const art = LOOKS.map((look) => renderPaintedVfx(make(preset, look), ['E']));
    const size = art.map((a) => Math.max(...a.frames.E!.map(solid)));
    // The shield is see-through, so its solid pixels say nothing about its size.
    if (preset !== 'shield') for (const s of size) {
      expect(s).toBeGreaterThan(size[0] * 0.6);
      expect(s).toBeLessThan(size[0] * 1.5);
    }
    const seen = art.map((a) => a.frames.E![2].join());
    expect(new Set(seen).size).toBe(LOOKS.length);
  });

  it('leaves no part of an earlier layer in a low poly one', () => {
    const r = make('water-splash', 'lowpoly');
    const pool = r.layers.find((l) => l.name === 'pool')!;
    const far = { ...pool, name: 'far', side: 1.2, size: 0.4 };
    const small = { ...pool, name: 'small', side: -1.2, size: 0.1 };
    const alone = renderPaintedVfx({ ...r, layers: [far] }, ['S']);
    const both = renderPaintedVfx({ ...r, layers: [far, { ...small, colors: ['#ff0000', '#ff0000'] }] }, ['S']);
    let red = 0;
    const f = both.frames.S![5];
    for (let i = 0; i < f.length; i += 4) if (f[i] > 180 && f[i + 1] < 40 && f[i + 3] > 100) red++;
    expect(red).toBeGreaterThan(0);
    expect(red).toBeLessThan(solid(alone.frames.S![5]) * 0.4);
  });

  it.each(Object.keys(PAINTED_VFX_PRESETS).filter((n) => PAINTED_VFX_PRESETS[n].loop))('closes the loop of %s without a jump', (name) => {
    const f = renderPaintedVfx(make(name), ['E']).frames.E!;
    const steps = f.map((x, i) => difference(x, f[(i + 1) % f.length]));
    const seam = steps.pop()!;
    expect(seam).toBeLessThan(Math.max(...steps) * 1.5);
  });

  it('takes the style from the art style and reports others', () => {
    const style = { name: 'x', medium: 'painted' as const, camera: { elevation: 40, look: 'lowpoly' as const } };
    expect(styleDefaults('create_painted_vfx', style as any).look).toBe('lowpoly');
    const node = { id: 'n', name: 'fx', spriteClips: { activeClip: 'effect', clips: {}, paintedVfx: make('flame') } };
    expect(JSON.stringify(checkNodeStyle(node as any, style as any))).toContain('Look');
  });

  it('draws what lies on the ground behind the character', () => {
    const project = createStarterProject();
    const root = project.pages[0].rootIds[0];
    const base = { ...project.nodes[root], childIds: [] as string[], type: 'slot' as const, fills: [], strokes: [] };
    const clips = (img: string) => ({ idle_S: { name: 'idle_S', fps: 24, loop: true, frames: [{ assetId: img, durationFrames: 1 }] } });
    project.nodes.hero = { ...base, id: 'hero', parentId: root, childIds: ['front', 'back'], spriteClips: { activeClip: 'idle_S', clips: clips('data:hero') } };
    project.nodes.front = { ...base, id: 'front', parentId: 'hero', spriteClips: { activeClip: 'idle_S', clips: clips('data:f'), followsParent: true } };
    project.nodes.back = { ...base, id: 'back', parentId: 'hero', spriteClips: { activeClip: 'idle_S', clips: clips('data:b'), followsParent: true, behindParent: true } };
    project.nodes[root].childIds.push('hero');
    const hero = compileSceneToDrawList(project.nodes[root], project, { animationFrame: 0 }).root.children.find((n) => n.id === 'hero')!;
    const order: string[] = [];
    // Every node sets its opacity once when its turn comes; the parent paints after the nodes behind it.
    for (const c of hero.children) Object.defineProperty(c, 'opacity', { get: () => (order.push(c.id), 1) });
    Object.defineProperty(hero, 'shapeSvgPath', { get: () => (order.push('hero'), undefined) });
    const ctx = new Proxy({} as any, { get: (t, k) => t[k] ?? (() => ({})), set: (t, k, v) => ((t[k] = v), true) });
    renderDrawNodeToCanvas2D(ctx, hero);
    const first = order.filter((x, i) => order.indexOf(x) === i);
    expect(first).toEqual(['back', 'hero', 'front']);
  });
});
