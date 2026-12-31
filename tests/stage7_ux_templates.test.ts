import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';

describe('Stage 7: Templates, Live Bound Design Tokens & Vector Path Resize Scaling', () => {
  it('creates HUD Panel, Wooden Signboard, Aged Letter, and Inventory Slot templates', () => {
    const store = useEditorStore.getState();
    store.newProject('Stage 7 Templates');

    const hud = useEditorStore.getState().insertGamePreset('hud-panel');
    const wood = useEditorStore.getState().insertGamePreset('wooden-board');
    const letter = useEditorStore.getState().insertGamePreset('letter');
    const slot = useEditorStore.getState().insertGamePreset('slot');

    expect(hud.type).toBe('frame');
    expect(hud.childIds.length).toBeGreaterThanOrEqual(1);
    expect(wood.componentTag).toBe('signboard');
    expect(letter.childIds.length).toBe(2); // Handwritten note + Crimson wax seal
    expect(slot.nineSlice?.enabled).toBe(true);
  });

  it('propagates project color and font token updates (`tokenRef` / `fontTokenRef`) dynamically to all bound nodes', () => {
    const store = useEditorStore.getState();
    store.newProject('Token Binding Test');

    const colorTok = useEditorStore.getState().upsertToken({
      id: 'tok-brand',
      name: 'brand-primary',
      category: 'color',
      value: '#ef4444',
    });
    const fontTok = useEditorStore.getState().upsertToken({
      id: 'tok-heading-font',
      name: 'heading-font',
      category: 'font',
      value: 'Cinzel Decorative',
    });

    useEditorStore.getState().batchUpsertNodes([
      { id: 'stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 800, height: 600 },
      {
        id: 'banner-1',
        name: 'Banner 1',
        type: 'rectangle',
        parentId: 'stage',
        x: 20,
        y: 20,
        width: 200,
        height: 60,
        fills: [{ id: 'f1', type: 'solid', enabled: true, color: '#000000', tokenRef: colorTok.id, opacity: 1 }],
      },
      {
        id: 'title-1',
        name: 'Title 1',
        type: 'text',
        parentId: 'stage',
        x: 20,
        y: 100,
        width: 300,
        height: 50,
        fills: [{ id: 'f2', type: 'solid', enabled: true, color: '#000000', tokenRef: colorTok.id, opacity: 1 }],
        text: {
          content: 'BOUND HEADING',
          fontFamily: 'Arial',
          fontTokenRef: fontTok.id,
          fontSize: 24,
          fontWeight: 700,
          letterSpacing: 1,
          lineHeight: 1.2,
          textAlign: 'left',
          verticalAlign: 'middle',
        },
      },
    ]);

    let proj = useEditorStore.getState().project;
    let dl = compileSceneToDrawList(proj.nodes['stage'], proj);
    expect(dl.root.children[0].fills[0].color).toBe('#ef4444');
    expect(dl.root.children[1].textBlock?.fontFamily).toBe('Cinzel Decorative');

    // Update token values once -> BOTH nodes immediately reflect the new color & font!
    useEditorStore.getState().upsertToken({ id: 'tok-brand', name: 'brand-primary', category: 'color', value: '#10b981' });
    useEditorStore.getState().upsertToken({ id: 'tok-heading-font', name: 'heading-font', category: 'font', value: 'Orbitron' });

    proj = useEditorStore.getState().project;
    dl = compileSceneToDrawList(proj.nodes['stage'], proj);
    expect(dl.root.children[0].fills[0].color).toBe('#10b981');
    expect(dl.root.children[1].textBlock?.fills[0].color).toBe('#10b981');
    expect(dl.root.children[1].textBlock?.fontFamily).toBe('Orbitron');
  });

  it('scales `path` node vector geometry proportionally when width and height are resized', () => {
    const store = useEditorStore.getState();
    store.newProject('Path Resize Scaling Test');

    useEditorStore.getState().batchUpsertNodes([
      { id: 'stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 600, height: 400 },
      {
        id: 'blade',
        name: 'Sword Blade',
        type: 'path',
        parentId: 'stage',
        x: 50,
        y: 50,
        width: 100,
        height: 100,
        intrinsicPathWidth: 100,
        intrinsicPathHeight: 100,
        svgPath: 'M 0 0 L 100 50 L 0 100 Z',
      },
    ]);

    // Resize width 100 -> 250 (2.5x) and height 100 -> 150 (1.5x)
    useEditorStore.getState().updateNode('blade', { width: 250, height: 150 });
    const proj = useEditorStore.getState().project;
    const dl = compileSceneToDrawList(proj.nodes['stage'], proj);
    const bladeDraw = dl.root.children[0];

    expect(bladeDraw.shapeSvgPath).toBe('M 0 0 L 250 75 L 0 150 Z');
  });
});
