import { describe, expect, it } from 'vitest';
import { computeBooleanOperation } from '../src/renderer/engine/booleanEngine';
import {
  brushStrokeToSvgPath,
  evaluateCameraAtFrame,
  speechBubbleSvgPath,
} from '../src/renderer/engine/brushAndStoryEngine';
import { traceRgbaToVectorLayers } from '../src/renderer/engine/imageVectorizer';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { exportNodeToSvg } from '../src/renderer/export/svgExporter';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { buildUnityCutsceneManifest } from '../src/renderer/export/animationExporter';
import { SceneNode } from '../src/shared/types/scene';

function mockRect(id: string, x: number, y: number, w: number, h: number): SceneNode {
  return {
    id,
    name: id,
    type: 'rectangle',
    parentId: null,
    childIds: [],
    visible: true,
    locked: false,
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    sizingHorizontal: 'fixed',
    sizingVertical: 'fixed',
    opacity: 1,
    blendMode: 'normal',
    cornerRadius: 0,
    fills: [{ id: 'f', type: 'solid', enabled: true, color: '#38bdf8', opacity: 1 }],
    strokes: [],
    effects: [],
  };
}

describe('PredatorPaint v2.0 Core Engines', () => {
  it('computes Paper.js vector boolean union & subtract accurately', () => {
    const a = mockRect('a', 0, 0, 100, 100);
    const b = mockRect('b', 50, 50, 100, 100);

    const united = computeBooleanOperation([a, b], 'union');
    expect(united).not.toBeNull();
    expect(united!.width).toBeCloseTo(150, 0);
    expect(united!.height).toBeCloseTo(150, 0);

    const subtracted = computeBooleanOperation([a, b], 'subtract');
    expect(subtracted).not.toBeNull();
    expect(subtracted!.svgPath.length).toBeGreaterThan(10);
  });

  it('supports batchUpsertNodes, grid duplication, and Undo/Redo in editorStore', () => {
    const store = useEditorStore.getState();
    store.newProject('Test HUD');

    const upserted = useEditorStore.getState().batchUpsertNodes([
      { id: 'hud-root', name: 'HUD Frame', type: 'frame', x: 0, y: 0, width: 800, height: 600 },
      { id: 'slot-1', name: 'Slot', type: 'rectangle', parentId: 'hud-root', x: 20, y: 20, width: 64, height: 64 },
    ]);
    expect(upserted).toEqual(['hud-root', 'slot-1']);

    const dupes = useEditorStore.getState().duplicateNodes(['slot-1'], { cols: 2, rows: 2, gapX: 12, gapY: 12 });
    expect(dupes).toHaveLength(3);
    expect(useEditorStore.getState().project.nodes['hud-root'].childIds).toHaveLength(4);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().project.nodes['hud-root'].childIds).toHaveLength(1);
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().project.nodes['hud-root'].childIds).toHaveLength(4);
  });

  it('exports valid standalone SVG and Unity UXML/USS/9-Slice/uGUI bundle', () => {
    const starterMenuId = 'hud-root';
    useEditorStore.getState().updateNode(starterMenuId, {
      nineSlice: { enabled: true, top: 16, right: 16, bottom: 16, left: 16 },
      states: { hover: { scale: 1.05 } },
      componentTag: 'button',
    });

    const latest = useEditorStore.getState().project;
    const root = latest.nodes[starterMenuId];
    const svg = exportNodeToSvg(root, latest);
    expect(svg).toContain('<svg');

    const unity = exportNodeToUnityBundle(root, latest);
    expect(unity.uxml).toContain('<ui:Button');
    expect(unity.uss).toContain('-unity-slice-top: 16;');
    expect(unity.nineSliceManifest).toHaveLength(1);
  });

  it('generates tapered calligraphic ink brush paths, speech bubbles, and camera keyframes', () => {
    const inkPath = brushStrokeToSvgPath({
      id: 'st-1',
      color: '#38bdf8',
      width: 8,
      opacity: 1,
      taperStart: 0.4,
      taperEnd: 0.7,
      points: [
        { x: 10, y: 10 },
        { x: 60, y: 25 },
        { x: 120, y: 80 },
      ],
    });
    expect(inkPath).toContain('M');
    expect(inkPath).toContain('Z');

    const shoutBubble = speechBubbleSvgPath(280, 110, {
      style: 'shout',
      tailPosition: 'bottom-left',
      tailOffset: 0.3,
    });
    expect(shoutBubble).toContain('M');

    const camMid = evaluateCameraAtFrame(
      [
        { frame: 0, x: 0, y: 0, zoom: 1, rotation: 0, easing: 'linear' },
        { frame: 10, x: 100, y: 40, zoom: 1.5, rotation: 2, easing: 'linear' },
      ],
      5
    );
    expect(camMid.x).toBeCloseTo(50, 1);
    expect(camMid.zoom).toBeCloseTo(1.25, 2);
  });

  it('strips solid background and traces multi-color RGBA pixels into clean SVG vector layers', () => {
    const w = 32;
    const h = 32;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        // Dark background (#0a0e1a)
        rgba[idx] = 10;
        rgba[idx + 1] = 14;
        rgba[idx + 2] = 26;
        rgba[idx + 3] = 255;

        // Gold outer square (6..25)
        if (x >= 6 && x <= 25 && y >= 6 && y <= 25) {
          rgba[idx] = 245;
          rgba[idx + 1] = 158;
          rgba[idx + 2] = 11;
        }
        // Cyan inner core (12..19)
        if (x >= 12 && x <= 19 && y >= 12 && y <= 19) {
          rgba[idx] = 34;
          rgba[idx + 1] = 211;
          rgba[idx + 2] = 238;
        }
      }
    }

    const traced = traceRgbaToVectorLayers(rgba, w, h, {
      colorCount: 2,
      removeBackground: true,
      bgTolerance: 35,
    });
    expect(traced.length).toBe(2);
    expect(traced[0].svgPath).toMatch(/[LQ]/);
    expect(traced[1].svgPath).toContain('Z');
  });

  it('manages 2D Cel Animation frames and builds Unity Cutscene Sprite Sheet manifest', () => {
    const store = useEditorStore.getState();
    store.ensureTimeline();
    store.addBrushStrokesToCel(
      [
        {
          id: 'slash-0',
          color: '#f8fafc',
          width: 6,
          opacity: 1,
          points: [
            { x: 100, y: 100 },
            { x: 220, y: 180 },
          ],
        },
      ],
      0
    );
    const nextF = useEditorStore.getState().duplicateCelToNextFrame(0);
    expect(nextF).toBe(1);

    useEditorStore.getState().upsertStoryShot({
      name: 'Intro Cutscene',
      startFrame: 0,
      endFrame: 5,
      speaker: 'KAEL',
      subtitle: 'Karanlık yaklaşıyor!',
    });

    const page = useEditorStore.getState().project.pages.find((p) => p.id === useEditorStore.getState().project.activePageId)!;
    const stageNode = useEditorStore.getState().project.nodes['hud-root'];
    const manifestJson = buildUnityCutsceneManifest(stageNode, page.timeline!, 4, 6, 400, 300);
    const parsed = JSON.parse(manifestJson);
    expect(parsed.shots).toHaveLength(1);
    expect(parsed.shots[0].speaker).toBe('KAEL');
    expect(parsed.spriteSheet.columns).toBe(4);
  });
});
