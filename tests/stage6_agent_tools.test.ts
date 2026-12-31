import { describe, expect, it } from 'vitest';
import { parseSvgToSceneNodes } from '../src/renderer/engine/svgImporter';
import {
  extractVisibleInkOutlinesFromIdBuffer,
  generateHertzmannPaintStrokes,
} from '../src/renderer/engine/painterlyEngine';
import { brushStrokeToSvgPath } from '../src/renderer/engine/brushAndStoryEngine';
import { useEditorStore } from '../src/renderer/store/editorStore';
import {
  PREDATORPAINT_SCHEMA_DOC,
  summarizeSceneNode,
  validateSceneNodePatch,
} from '../src/shared/nodeValidation';

describe('Stage 6: Agent Power Tools, SVG Import, Hertzmann Paint-Over, Ink Outlines & Validation', () => {
  it('converts nested SVG groups, transforms, gradients, shapes, and paths into editable SceneNodes', () => {
    const svg = `
      <svg id="CoatOfArms" width="320" height="240" viewBox="0 0 320 240">
        <defs>
          <linearGradient id="goldGrad">
            <stop offset="0%" stop-color="#fde047" />
            <stop offset="100%" stop-color="#b45309" />
          </linearGradient>
        </defs>
        <g id="ShieldGroup" transform="translate(40, 20) rotate(15)">
          <rect id="BasePlate" x="10" y="10" width="120" height="80" rx="12" fill="url(#goldGrad)" stroke="#ffffff" stroke-width="3" />
          <circle id="Gem" cx="70" cy="50" r="18" fill="#38bdf8" />
          <polygon id="CrestStar" points="70,25 80,55 55,38 85,38 60,55" fill="#f43f5e" />
          <path id="Ribbon" d="M 20 110 L 120 110 L 110 130 L 30 130 Z" fill="#0f172a" />
          <text id="BannerTitle" x="24" y="124" font-size="14" fill="#f8fafc">VICTORY</text>
        </g>
      </svg>
    `;

    const parsed = parseSvgToSceneNodes(svg, null, 50, 60);
    expect(parsed.nodes.length).toBeGreaterThanOrEqual(7);

    const root = parsed.nodes.find((n) => n.id === parsed.rootId)!;
    expect(root.type).toBe('frame');
    expect(root.x).toBe(50);
    expect(root.y).toBe(60);
    expect(root.width).toBe(320);

    const group = parsed.nodes.find((n) => n.type === 'group')!;
    expect(group.x).toBe(40);
    expect(group.y).toBe(20);
    expect(group.rotation).toBe(15);

    const rect = parsed.nodes.find((n) => n.type === 'rectangle')!;
    expect(rect.fills?.[0].type).toBe('linear-gradient');
    expect(rect.fills?.[0].stops?.length).toBe(2);
    expect(rect.strokes?.[0].width).toBe(3);

    const gem = parsed.nodes.find((n) => n.type === 'ellipse')!;
    expect(gem.width).toBe(36);
    expect(gem.height).toBe(36);
  });

  it('generates Hertzmann (1998) edge-following curved paint strokes strictly clipped inside shape silhouette', () => {
    const W = 180;
    const H = 180;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const cx = 90;
    const cy = 90;
    const radius = 55;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist <= radius) {
          const i4 = (y * W + x) * 4;
          // Radial warm gradient inside opaque disc
          rgba[i4] = Math.round(250 - dist * 2);
          rgba[i4 + 1] = Math.round(140 + dist);
          rgba[i4 + 2] = 60;
          rgba[i4 + 3] = 255;
        }
      }
    }

    const strokes = generateHertzmannPaintStrokes(rgba, W, H, {
      brushRadii: [10, 5],
      threshold: 22,
      followEdges: true,
      seed: 101,
    });

    expect(strokes.length).toBeGreaterThan(15);

    // Every generated brush point MUST lie strictly inside the opaque circle silhouette!
    for (const st of strokes) {
      expect(st.cap).toBe('round');
      for (const pt of st.points) {
        const d = Math.hypot(pt.x - cx, pt.y - cy);
        expect(d).toBeLessThanOrEqual(radius + 0.5);
      }
    }
  });

  it('generates occlusion-aware hand-inked outlines where occluded lower-Z edges are omitted', () => {
    const W = 160;
    const H = 120;
    const idBuffer = new Uint16Array(W * H);

    // Lower shape #1: x in [20..90], y in [30..90]
    for (let y = 30; y < 90; y++) {
      for (let x = 20; x < 90; x++) {
        idBuffer[y * W + x] = 1;
      }
    }

    // Upper occluding shape #2: x in [60..130], y in [20..100] (completely covers shape #1's right edge x=90!)
    for (let y = 20; y < 100; y++) {
      for (let x = 60; x < 130; x++) {
        idBuffer[y * W + x] = 2;
      }
    }

    const outlines = extractVisibleInkOutlinesFromIdBuffer(idBuffer, W, H, {
      width: 3,
      wobble: 0, // zero wobble for exact geometric verification
      seed: 1,
    });

    expect(outlines.length).toBeGreaterThanOrEqual(2);

    // Shape #1's right vertical segment (x === 90, y in 35..85) is completely buried underneath Shape #2.
    // Verify NO outline point is emitted along that occluded interior segment!
    const occludedHits = outlines.flatMap((s) => s.points).filter(
      (pt) => Math.abs(pt.x - 90) <= 1.5 && pt.y >= 35 && pt.y <= 85
    );
    expect(occludedHits.length).toBe(0);

    // Meanwhile, Shape #1's visible left edge (x === 20) and Shape #2's seam (x === 60) ARE inked!
    const visibleLeftHits = outlines.flatMap((s) => s.points).filter((pt) => Math.abs(pt.x - 20) <= 1.5);
    expect(visibleLeftHits.length).toBeGreaterThan(3);
  });

  it('produces round SVG arc caps (`A`) and respects pressureCurve on brush strokes', () => {
    const roundPath = brushStrokeToSvgPath({
      id: 's1',
      color: '#ffffff',
      width: 12,
      opacity: 1,
      cap: 'round',
      pressureCurve: 2,
      points: [
        { x: 10, y: 20, pressure: 0.5 },
        { x: 90, y: 20, pressure: 1.0 },
      ],
    });
    expect(roundPath).toContain(' A ');

    const buttPath = brushStrokeToSvgPath({
      id: 's2',
      color: '#ffffff',
      width: 12,
      opacity: 1,
      cap: 'butt',
      points: [
        { x: 10, y: 20, pressure: 1 },
        { x: 90, y: 20, pressure: 1 },
      ],
    });
    expect(buttPath).not.toContain(' A ');
  });

  it('supports Z-order, group/ungroup, align/distribute, find, patch, image deduplication, and undo/redo', () => {
    const store = useEditorStore.getState();
    store.newProject('Stage 6 Store Ops');

    store.batchUpsertNodes([
      { id: 'box-a', name: 'Alpha Box', type: 'rectangle', x: 10, y: 20, width: 40, height: 40 },
      { id: 'box-b', name: 'Beta Box', type: 'rectangle', x: 100, y: 80, width: 40, height: 40 },
      { id: 'box-c', name: 'Gamma Box', type: 'rectangle', x: 250, y: 50, width: 40, height: 40 },
      { id: 'box-top', name: 'Inserted At Index 1', type: 'ellipse', x: 50, y: 50, width: 30, height: 30, index: 1 },
    ]);

    const getRootIds = () => useEditorStore.getState().project.pages[0].rootIds;
    expect(getRootIds()).toEqual(['box-a', 'box-top', 'box-b', 'box-c']);

    // Reorder Z-order
    useEditorStore.getState().reorderNodesAdvanced({ ids: ['box-c'], toBack: true });
    expect(getRootIds()[0]).toBe('box-c');

    // Align & Distribute
    useEditorStore.getState().alignNodes(['box-a', 'box-b', 'box-c'], 'top');
    expect(useEditorStore.getState().project.nodes['box-b'].y).toBe(20);
    expect(useEditorStore.getState().project.nodes['box-c'].y).toBe(20);

    useEditorStore.getState().distributeNodes(['box-a', 'box-b', 'box-c'], 'horizontal');
    // Span: 10..(250+40=290) = 280; widths = 120; remaining = 160 => gap = 80 => x = 10, 130, 250
    expect(useEditorStore.getState().project.nodes['box-b'].x).toBeCloseTo(130, 1);

    // Group & Ungroup preserving exact world coordinates
    const grp = useEditorStore.getState().groupNodes(['box-a', 'box-b'], 'Pair Group');
    expect(grp.x).toBe(10);
    expect(useEditorStore.getState().project.nodes['box-b'].x).toBeCloseTo(120, 1); // local to group.x=10

    const released = useEditorStore.getState().ungroupNodes(grp.id);
    expect(released).toEqual(['box-a', 'box-b']);
    expect(useEditorStore.getState().project.nodes['box-b'].x).toBeCloseTo(130, 1); // restored to world!

    // Find & Patch
    const found = useEditorStore.getState().findNodes({ name: 'beta', type: 'rectangle' });
    expect(found.map((n) => n.id)).toEqual(['box-b']);

    useEditorStore.getState().patchNodes([{ id: 'box-b', patch: { opacity: 0.45 } }]);
    expect(useEditorStore.getState().project.nodes['box-b'].opacity).toBe(0.45);

    // Undo / Redo
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().project.nodes['box-b'].opacity).toBe(1);
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().project.nodes['box-b'].opacity).toBe(0.45);

    // Image asset SHA-256 deduplication
    const a1 = useEditorStore.getState().upsertImageAsset({
      name: 'hero.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,AAAA',
      sha256: 'deadbeef1234',
    });
    const a2 = useEditorStore.getState().upsertImageAsset({
      name: 'hero_copy.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,AAAA',
      sha256: 'deadbeef1234',
    });
    expect(a1.deduplicated).toBe(false);
    expect(a2.deduplicated).toBe(true);
    expect(a2.assetId).toBe(a1.assetId);
    expect(Object.keys(useEditorStore.getState().project.assets ?? {}).length).toBe(1);
  });

  it('rejects unknown fields, wrong types, and missing node IDs, and returns concise summaries by default', () => {
    expect(() => validateSceneNodePatch({ x: 10, bogusUnknownProp: true })).toThrow(/unknown field "bogusUnknownProp"/);
    expect(() => validateSceneNodePatch({ x: 'not-a-number' as any })).toThrow(/must be a finite number/);
    expect(() => useEditorStore.getState().updateNode('missing-id-999', { x: 5 })).toThrow(/Node not found/);
    expect(() => useEditorStore.getState().deleteNodes(['missing-id-999'])).toThrow(/Node not found/);

    const drawingNode = useEditorStore.getState().createNode({
      name: 'Heavy Drawing',
      type: 'drawing',
      brushStrokes: [
        { id: 'st-1', color: '#fff', width: 4, opacity: 1, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] },
      ],
    });
    const concise = summarizeSceneNode(drawingNode, 7, false);
    expect(concise.strokeCount).toBe(1);
    expect(concise.brushStrokes).toBeUndefined();

    const full = summarizeSceneNode(drawingNode, 7, true);
    expect(full.brushStrokes.length).toBe(1);
    expect(PREDATORPAINT_SCHEMA_DOC).toContain('predatorpaint://schema');
  });
});
