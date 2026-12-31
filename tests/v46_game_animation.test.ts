import { describe, expect, it } from 'vitest';
import { PredatorProject, SceneNode, SpriteClipSet } from '../src/shared/types/scene';
import { RgbaBuffer } from '../src/renderer/engine/spriteExtractor';
import {
  resolveSpriteClipFrameAtTimelineFrame,
  sliceAndStabilizeSpriteSheet,
} from '../src/renderer/engine/spriteSheetEngine';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import {
  buildGameCharacterBundle,
  buildPlayablePreviewHtml,
} from '../src/renderer/export/gameCharacterExporter';

function makeNode(overrides: Partial<SceneNode> & { id: string; name: string; type: SceneNode['type'] }): SceneNode {
  return {
    parentId: null,
    childIds: [],
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    width: 240,
    height: 240,
    rotation: 0,
    pivotX: 0.5,
    pivotY: 0.92,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    sizingHorizontal: 'fixed',
    sizingVertical: 'fixed',
    opacity: 1,
    blendMode: 'normal',
    cornerRadius: 0,
    fills: [],
    strokes: [],
    effects: [],
    ...overrides,
  };
}

describe('PredatorPaint v4.6 — Game-Feel Sprite Clips, Stabilizer, Ghost Trail & Playable Exporter', () => {
  it('Core-Mass Scale Stabilization prevents character shrinking when a sword extends high overhead', () => {
    // 2x1 green-screen sheet (240x180 -> two 120x180 cells)
    const w = 240;
    const h = 180;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 0;
      data[i + 1] = 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    const paint = (x0: number, y0: number, rw: number, rh: number, r: number, g: number, b: number) => {
      for (let y = y0; y < y0 + rh; y++) {
        for (let x = x0; x < x0 + rw; x++) {
          const off = (y * w + x) * 4;
          data[off] = r;
          data[off + 1] = g;
          data[off + 2] = b;
          data[off + 3] = 255;
        }
      }
    };

    // Cell 0: Standing warrior torso+legs (44x90)
    paint(38, 70, 44, 90, 140, 150, 170);
    // Cell 1: Identical torso+legs (44x90) PLUS thin 55px sword raised high overhead (4x55)
    paint(158, 70, 44, 90, 140, 150, 170);
    paint(178, 15, 4, 55, 230, 230, 240);

    const buf: RgbaBuffer = { width: w, height: h, data };
    const res = sliceAndStabilizeSpriteSheet(buf, {
      cols: 2,
      rows: 1,
      cellSize: 200,
      targetBodyHeight: 110,
      keyColor: 'green',
    });

    expect(res.frameCount).toBe(2);
    // Core body height stays identical (<2% drift) despite the 55px overhead sword!
    const diffRatio = Math.abs(res.frames[0].coreHeightPx - res.frames[1].coreHeightPx) / res.frames[0].coreHeightPx;
    expect(diffRatio).toBeLessThan(0.02);
    expect(res.frames[0].footAnchorX).toBe(0.5);
    expect(res.frames[1].footAnchorX).toBe(0.5);
    expect(res.strip.width).toBe(400);
    expect(res.strip.height).toBe(200);
  });

  it('resolves variable durationFrames (anticipation/smear/hit-stop) and loop/clamp correctly', () => {
    const clipSet: SpriteClipSet = {
      activeClip: 'attack',
      clips: {
        attack: {
          name: 'attack',
          fps: 24,
          loop: false,
          frames: [
            { assetId: 'a0', durationFrames: 3 }, // ticks 0,1,2
            { assetId: 'a1', durationFrames: 1 }, // tick 3
            { assetId: 'a2', durationFrames: 3, events: [{ type: 'hit' }] }, // ticks 4,5,6
          ],
        },
      },
    };

    expect(resolveSpriteClipFrameAtTimelineFrame(clipSet, 'attack', 0, 24)?.frameIndex).toBe(0);
    expect(resolveSpriteClipFrameAtTimelineFrame(clipSet, 'attack', 2, 24)?.frameIndex).toBe(0);
    expect(resolveSpriteClipFrameAtTimelineFrame(clipSet, 'attack', 3, 24)?.frameIndex).toBe(1);
    const hitRes = resolveSpriteClipFrameAtTimelineFrame(clipSet, 'attack', 4, 24);
    expect(hitRes?.frameIndex).toBe(2);
    expect(hitRes?.frame.events?.[0].type).toBe('hit');
    // Non-looping clamps to final frame
    expect(resolveSpriteClipFrameAtTimelineFrame(clipSet, 'attack', 20, 24)?.frameIndex).toBe(2);
  });

  it('compiles spriteClips squash/stretch and ghostTrail afterimages into CompiledDrawList', () => {
    const stage = makeNode({ id: 'stage', name: 'Stage', type: 'frame', width: 960, height: 620, childIds: ['hero'] });
    const hero = makeNode({
      id: 'hero',
      name: 'Valkor',
      type: 'slot',
      parentId: 'stage',
      x: 100,
      y: 200,
      spriteClips: {
        activeClip: 'attack',
        clips: {
          attack: {
            name: 'attack',
            fps: 24,
            loop: true,
            ghostTrail: { enabled: true, count: 3, stepFrames: 1, tintColor: '#f97316', opacity: 0.45 },
            frames: [
              { assetId: 'asset-0', durationFrames: 2, scaleX: 0.95, scaleY: 1.05 },
              { assetId: 'asset-1', durationFrames: 2, scaleX: 1.12, scaleY: 0.9, events: [{ type: 'hit' }] },
            ],
          },
        },
      },
    });

    const project: PredatorProject = {
      version: '3.0.0',
      revision: 1,
      name: 'v4.6 Test',
      activePageId: 'p1',
      pages: [
        {
          id: 'p1',
          name: 'Stage',
          rootIds: ['stage'],
          background: '#090b12',
          timeline: {
            fps: 24,
            totalFrames: 24,
            currentFrame: 0,
            loop: true,
            stageWidth: 960,
            stageHeight: 620,
            activeCelLayerId: 'c1',
            onionSkin: { enabled: false, prevFrames: 1, nextFrames: 1, opacity: 0.25 },
            celLayers: [],
            cameraKeyframes: [],
            nodeKeyframes: {
              hero: [
                { frame: 0, x: 100, easing: 'linear' },
                { frame: 4, x: 220, easing: 'linear' },
              ],
            },
            shots: [],
          },
        },
      ],
      nodes: { stage, hero },
      tokens: [],
      assets: {
        'asset-0': { id: 'asset-0', name: 'a0.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAA' },
        'asset-1': { id: 'asset-1', name: 'a1.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,BBB' },
      },
      updatedAt: new Date().toISOString(),
    };

    const dl = compileSceneToDrawList(stage, project, { animationFrame: 3 });
    const compiledHero = dl.root.children[0];
    expect(compiledHero.imageUrl).toBe('data:image/png;base64,BBB');
    expect(compiledHero.scaleX).toBeCloseTo(1.12, 2);
    expect(compiledHero.scaleY).toBeCloseTo(0.9, 2);
    expect(compiledHero.ghostTrail?.length).toBe(3);
    expect(compiledHero.ghostTrail![0].tintColor).toBe('#f97316');

    const preview = buildPlayablePreviewHtml(hero, project, { heroName: 'Valkor' });
    expect(preview.html).toContain('VALKOR • v4.6 GAME-FEEL ENGINE');
    expect(preview.clipNames).toEqual(['attack']);

    const bundle = buildGameCharacterBundle(hero, project);
    expect(bundle.clipCount).toBe(1);
    expect(bundle.frameCount).toBe(2);
    expect(bundle.files.some((f) => f.filename === 'character_clips.json')).toBe(true);
    expect(bundle.files.some((f) => f.filename === 'playable_preview.html')).toBe(true);
    expect(bundle.files.some((f) => /^Editor\/PredatorGameCharacterImporter_\w+\.cs$/.test(f.filename))).toBe(true);
  });
});
