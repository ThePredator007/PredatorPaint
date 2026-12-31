import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/renderer/store/editorStore';
import {
  bakeEvaluatedKeyframes,
  evaluateParticlesAtFrame,
} from '../src/renderer/engine/sceneDrawList';
import { generateHertzmannPaintStrokesWithMeta } from '../src/renderer/engine/painterlyEngine';

describe('v3.1 Item 8: Bake Keyframes, Emitter Bursts, Video CRF/Stats & Deterministic Regenerate', () => {
  it('bakes IK and procedural motion into explicit sampled keyframes via sampleEvery', () => {
    const store = useEditorStore.getState();
    store.newProject('Bake Test');
    store.ensureTimeline();
    store.updateTimelineConfig({ fps: 24, totalFrames: 25 });

    store.batchUpsertNodes([
      { id: 'stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 1280, height: 720 },
      { id: 'upper', name: 'Upper', type: 'rectangle', parentId: 'stage', x: 200, y: 300, width: 120, height: 20, pivotX: 0, pivotY: 0.5 },
      { id: 'fore', name: 'Fore', type: 'rectangle', parentId: 'upper', x: 120, y: 0, width: 100, height: 18, pivotX: 0, pivotY: 0.5 },
      { id: 'hand', name: 'Hand', type: 'ellipse', parentId: 'fore', x: 100, y: 0, width: 16, height: 16 },
      { id: 'target', name: 'Target', type: 'ellipse', parentId: 'stage', x: 350, y: 400, width: 14, height: 14 },
      {
        id: 'banner',
        name: 'Sway Banner',
        type: 'rectangle',
        parentId: 'stage',
        x: 500,
        y: 100,
        width: 80,
        height: 160,
        motions: [{ type: 'sway', enabled: true, amplitude: 10, speed: 1 }],
      },
    ]);

    store.setKeyframesBatch({
      target: [
        { frame: 0, x: 320, y: 440 },
        { frame: 24, x: 400, y: 260 },
      ],
    });
    store.setTwoBoneIk({ rootNodeId: 'upper', midNodeId: 'fore', endNodeId: 'hand', targetNodeId: 'target' });

    const baked = bakeEvaluatedKeyframes(useEditorStore.getState().project, {
      range: [0, 24],
      sampleEvery: 4,
    });

    expect(baked.upper.map((k) => k.frame)).toEqual([0, 4, 8, 12, 16, 20, 24]);
    expect(baked.fore.length).toBe(7);
    expect(baked.banner.length).toBe(7);
    expect(baked.upper[0].rotation).not.toBe(baked.upper[6].rotation);
  });

  it('triggers one-shot emitter bursts at exact impact frames while staying silent before burst', () => {
    const cfg = {
      preset: 'dust' as const,
      seed: 12,
      rate: 0, // burst-only!
      lifetimeFrames: 16,
      speed: 4,
      spreadAngle: 120,
      directionAngle: -90,
      gravityY: 0.15,
      windX: 0,
      startSize: 8,
      endSize: 22,
      startOpacity: 0.85,
      endOpacity: 0,
      color: '#a8a29e',
      bursts: [{ frame: 10, count: 24, x: 200, y: 300 }],
    };

    expect(evaluateParticlesAtFrame(cfg, 9, 400, 400).length).toBe(0);
    expect(evaluateParticlesAtFrame(cfg, 10, 400, 400).length).toBe(24);
    expect(evaluateParticlesAtFrame(cfg, 18, 400, 400).length).toBe(24);
    expect(evaluateParticlesAtFrame(cfg, 26, 400, 400).length).toBe(0);
  });

  it('produces 100% identical deterministic paint_over strokes for the same seed and updates when pixels change', () => {
    const W = 80;
    const H = 80;
    const rgbaA = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      rgbaA[i * 4] = 40;
      rgbaA[i * 4 + 1] = 120;
      rgbaA[i * 4 + 2] = 60;
      rgbaA[i * 4 + 3] = 255;
    }

    const r1 = generateHertzmannPaintStrokesWithMeta(rgbaA, W, H, { seed: 777, brushRadii: [8, 4] });
    const r2 = generateHertzmannPaintStrokesWithMeta(rgbaA, W, H, { seed: 777, brushRadii: [8, 4] });
    expect(r1.strokes).toEqual(r2.strokes);

    // Change color -> regenerated strokes reflect new source color
    for (let i = 0; i < W * H; i++) rgbaA[i * 4] = 210;
    const r3 = generateHertzmannPaintStrokesWithMeta(rgbaA, W, H, { seed: 777, brushRadii: [8, 4] });
    expect(r3.strokes[0].color).not.toBe(r1.strokes[0].color);
  });
});
