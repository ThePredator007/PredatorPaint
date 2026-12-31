import { describe, expect, it } from 'vitest';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { exportNodeToSvg } from '../src/renderer/export/svgExporter';
import { PredatorProject, SceneNode } from '../src/shared/types/scene';

function makeEmptyStageProject(pageId = 'hospital-corridor-page'): { project: PredatorProject; stage: SceneNode } {
  const stage: SceneNode = {
    id: 'stage-1',
    name: 'Hospital Stage',
    type: 'frame',
    parentId: null,
    childIds: [],
    visible: true,
    locked: false,
    clipContent: true,
    x: 0,
    y: 0,
    width: 640,
    height: 360,
    rotation: 0,
    sizingHorizontal: 'fixed',
    sizingVertical: 'fixed',
    opacity: 1,
    blendMode: 'normal',
    cornerRadius: 0,
    fills: [{ id: 'bg', type: 'solid', enabled: true, color: '#0b1020', opacity: 1 }],
    strokes: [],
    effects: [],
  };

  const project: PredatorProject = {
    version: '3.0.0',
    revision: 1,
    name: 'Stage 2 Test Suite',
    activePageId: pageId,
    pages: [{ id: pageId, name: 'Hospital Scene', rootIds: [stage.id], background: '#05070e' }],
    nodes: { [stage.id]: stage },
    tokens: [{ id: 'tok-lantern', name: 'lantern-amber', category: 'color', value: '#fbbf24' }],
    fonts: [
      {
        id: 'fnt-1',
        family: 'DemoSerif',
        dataUrl: 'data:font/ttf;base64,AAEAAAALAIAAAwAwT1MvMg==',
      },
    ],
    updatedAt: new Date().toISOString(),
  };

  return { project, stage };
}

describe('Stage 2: Unified Scene-to-Draw-List Compiler & SVG Parity', () => {
  it('bakes cameraKeyframes, evaluates NodeKeyframe.scale/pivot/skew, and renders cel on ANY page ID', () => {
    const { project, stage } = makeEmptyStageProject('arbitrary-non-story-page-id');
    project.nodes['lamp'] = {
      id: 'lamp',
      name: 'Hallway Lamp',
      type: 'ellipse',
      parentId: stage.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 200,
      y: 100,
      width: 80,
      height: 80,
      rotation: 0,
      pivotX: 0.5,
      pivotY: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'plus-lighter',
      cornerRadius: 0,
      fills: [{ id: 'fl', type: 'solid', enabled: true, tokenRef: 'lantern-amber', opacity: 0.9 }],
      strokes: [],
      effects: [{ id: 'ef-blur', type: 'layer-blur', enabled: true, blur: 12 }],
    };
    stage.childIds.push('lamp');

    project.pages[0].timeline = {
      fps: 24,
      totalFrames: 20,
      currentFrame: 10,
      loop: true,
      stageWidth: 640,
      stageHeight: 360,
      activeCelLayerId: 'cel-rain',
      onionSkin: { enabled: false, prevFrames: 1, nextFrames: 1, opacity: 0.2 },
      celLayers: [
        {
          id: 'cel-rain',
          name: 'Rain Cel',
          visible: true,
          locked: false,
          opacity: 0.85,
          holdPreviousCel: true,
          frames: {
            0: [{ id: 'r1', color: '#93c5fd', width: 3, opacity: 1, points: [{ x: 50, y: 20 }, { x: 40, y: 90 }] }],
          },
        },
      ],
      cameraKeyframes: [
        { frame: 0, x: 0, y: 0, zoom: 1, rotation: 0, easing: 'linear' },
        { frame: 10, x: 40, y: 20, zoom: 1.4, rotation: -2, easing: 'linear' },
      ],
      nodeKeyframes: {
        lamp: [
          { frame: 0, scaleX: 1, scaleY: 1, rotation: -10, easing: 'linear' },
          { frame: 10, scaleX: 1.5, scaleY: 2.0, rotation: 10, easing: 'linear' },
        ],
      },
      shots: [
        {
          id: 'sh-1',
          name: 'Corridor',
          startFrame: 0,
          endFrame: 15,
          speaker: 'DR. ELIF',
          subtitle: 'Işıklar titriyor...',
          style: { textColor: '#fef08a', speakerColor: '#f87171', fontFamily: 'DemoSerif', fontSize: 19 },
        },
      ],
    };

    const dl = compileSceneToDrawList(stage, project, { animationFrame: 10, bakeCamera: true, includeSubtitles: true });
    expect(dl.camera.baked).toBe(true);
    expect(dl.camera.zoom).toBeCloseTo(1.4, 2);
    expect(dl.camera.x).toBeCloseTo(40, 1);

    const lampNode = dl.root.children[0];
    expect(lampNode.scaleX).toBeCloseTo(1.5, 2);
    expect(lampNode.scaleY).toBeCloseTo(2.0, 2);
    expect(lampNode.pivotY).toBe(0);
    expect(lampNode.blendMode).toBe('plus-lighter');
    expect(lampNode.fills[0].color).toBe('#fbbf24'); // Resolved from DesignToken!

    // Cel strokes rendered even though page ID is NOT 'page-story-anim'
    expect(dl.legacyCelStrokes).toHaveLength(1);
    expect(dl.subtitle?.textColor).toBe('#fef08a');

    const svg = exportNodeToSvg(stage, project, { animationFrame: 10, bakeCamera: true, includeSubtitles: true });
    expect(svg).toContain('id="baked-camera"');
    expect(svg).toContain('DemoSerif');
    expect(svg).toContain('feGaussianBlur');
    expect(svg).toContain('#fef08a');
  });

  it('compiles multi-fills (angled gradients), multi-strokes (inside/outside/dash), masks, multi-line text, and cel nodes in Z-order', () => {
    const { project, stage } = makeEmptyStageProject();

    project.nodes['mask-star'] = {
      id: 'mask-star',
      name: 'Star Mask',
      type: 'star',
      isMask: true,
      parentId: stage.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 40,
      y: 40,
      width: 200,
      height: 200,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'normal',
      cornerRadius: 0,
      fills: [],
      strokes: [],
      effects: [],
    };

    project.nodes['multi-panel'] = {
      id: 'multi-panel',
      name: 'Multi Styled Panel',
      type: 'rectangle',
      parentId: stage.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 40,
      y: 40,
      width: 200,
      height: 200,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'screen',
      cornerRadius: 14,
      fills: [
        {
          id: 'f1',
          type: 'linear-gradient',
          enabled: true,
          angle: 45,
          opacity: 1,
          stops: [{ offset: 0, color: '#0ea5e9' }, { offset: 1, color: '#6366f1' }],
        },
        {
          id: 'f2',
          type: 'radial-gradient',
          enabled: true,
          centerX: 0.3,
          centerY: 0.3,
          radius: 0.6,
          opacity: 0.5,
          stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#000000', opacity: 0 }],
        },
      ],
      strokes: [
        { id: 's1', enabled: true, color: '#fbbf24', width: 4, opacity: 1, align: 'inside', lineCap: 'round', lineJoin: 'round' },
        { id: 's2', enabled: true, color: '#38bdf8', width: 2, opacity: 0.8, align: 'outside', dashArray: [6, 4] },
      ],
      effects: [
        { id: 'e1', type: 'inner-glow', enabled: true, color: '#ffffff', blur: 10 },
        { id: 'e2', type: 'bevel', enabled: true, blur: 3 },
      ],
    };

    project.nodes['cel-in-tree'] = {
      id: 'cel-in-tree',
      name: 'Midground Ink Cel Node',
      type: 'cel',
      parentId: stage.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'normal',
      cornerRadius: 0,
      fills: [],
      strokes: [],
      effects: [],
      holdPreviousCel: true,
      celFrames: {
        0: [{ id: 'c-st', color: '#f43f5e', width: 6, opacity: 1, points: [{ x: 80, y: 80 }, { x: 180, y: 160 }] }],
      },
    };

    project.nodes['multiline-txt'] = {
      id: 'multiline-txt',
      name: 'Note Text',
      type: 'text',
      parentId: stage.id,
      childIds: [],
      visible: true,
      locked: false,
      x: 280,
      y: 50,
      width: 180,
      height: 120,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'normal',
      cornerRadius: 0,
      fills: [{ id: 'tf', type: 'solid', enabled: true, color: '#ffffff', opacity: 1 }],
      strokes: [],
      effects: [],
      text: {
        content: 'Line One\nSecond longer wrapped sentence inside hospital logbook',
        fontFamily: 'Segoe UI',
        fontSize: 16,
        fontWeight: 700,
        letterSpacing: 0.5,
        lineHeight: 1.4,
        textAlign: 'left',
        verticalAlign: 'top',
        strokeColor: '#000000',
        strokeWidth: 2,
      },
    };

    stage.childIds.push('mask-star', 'multi-panel', 'cel-in-tree', 'multiline-txt');

    const dl = compileSceneToDrawList(stage, project, { animationFrame: 2 });
    // mask-star consumed as mask for subsequent siblings -> 3 rendered children
    expect(dl.root.children).toHaveLength(3);
    expect(dl.root.children[0].maskSvgPath).toBeTruthy();
    expect(dl.root.children[0].fills).toHaveLength(2);
    expect(dl.root.children[0].strokes).toHaveLength(2);
    expect(dl.root.children[1].strokesBatch).toHaveLength(1); // cel node held from frame 0!
    expect(dl.root.children[2].textBlock!.lines.length).toBeGreaterThanOrEqual(3);

    const svg = exportNodeToSvg(stage, project, { animationFrame: 2 });
    expect(svg).toContain('stroke-dasharray="6 4"');
    expect(svg).toContain('<tspan');
    expect(svg).toContain('mix-blend-mode:screen');
  });
});
