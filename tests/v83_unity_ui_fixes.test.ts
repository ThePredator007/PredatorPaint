import { describe, expect, it } from 'vitest';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { bleedOf, unityColor } from '../src/renderer/export/unityUiParts';
import { canvasFor, fitScreen, resolveAnchors } from '../src/renderer/engine/uiAnchors';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { validateSceneNodePatch } from '../src/shared/nodeValidation';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { SceneNode } from '../src/shared/types/scene';

const fill = (color: string, opacity = 1) => [{ id: 'f', type: 'solid' as const, enabled: true, color, opacity }];
const stroke = (color: string, width: number) => [{ id: 's', enabled: true, color, width, opacity: 1, align: 'inside' as const }];
const glow = (blur: number) => [{ id: 'e', type: 'outer-glow' as const, enabled: true, color: '#ff0000', blur }];
const text = (content: string) => ({ content, fontFamily: 'Cinzel, serif', fontSize: 20, fontWeight: 700, letterSpacing: 1, lineHeight: 1.2, textAlign: 'center' as const, verticalAlign: 'middle' as const });

function scene(nodes: Array<Partial<SceneNode> & { id: string }>) {
  const project = createStarterProject();
  const base = { type: 'rectangle', parentId: 'root', childIds: [], visible: true, locked: false, x: 0, y: 0, width: 100, height: 40, rotation: 0, sizingHorizontal: 'fixed', sizingVertical: 'fixed', opacity: 1, blendMode: 'normal', cornerRadius: 0, fills: [], strokes: [], effects: [] };
  project.nodes = {};
  for (const n of [{ id: 'root', type: 'frame' as const, parentId: null, width: 1280, height: 720 }, ...nodes]) project.nodes[n.id] = { ...base, childIds: [] as string[], name: n.id, ...n } as SceneNode;
  for (const n of Object.values(project.nodes)) if (n.parentId) project.nodes[n.parentId].childIds.push(n.id);
  const make = (id = 'root', scale = 2) => {
    const bundle = exportNodeToUnityBundle(project.nodes[id], project, scale);
    const json = JSON.parse(bundle.uguiJson);
    return { bundle, json, of: (name: string) => json.nodes.find((n: any) => n.id === name) };
  };
  return { project, make };
}

describe('Unity UI', () => {
  it('takes every look of a button along, with its own picture where it changes', () => {
    const { make } = scene([
      { id: 'b', type: 'frame', componentTag: 'button', fills: fill('#112233'), effects: glow(10), states: { hover: { scale: 1.1, offsetY: -4, effects: glow(30) }, pressed: { fills: fill('#000000') }, focused: { opacity: 0.8, textColor: '#ff0' } } },
    ]);
    const { of, bundle } = make();
    const looks = Object.fromEntries(of('b').looks.map((l: any) => [l.state, l]));
    expect(looks.hover).toMatchObject({ scale: 1.1, y: 4, spritePath: 'sprites/b_ui_hover.png' });
    expect(looks.pressed.spritePath).toBe('sprites/b_ui_pressed.png');
    expect(looks.focused).toMatchObject({ spritePath: '', opacity: 0.8, recolorText: true, textColor: '#ffff00' });
    expect(looks.disabled.opacity).toBe(0.45);
    // all pictures have the same room, or the button would jump
    const baked = bundle.spriteBakeTargets.filter((s) => s.spriteFilename.startsWith('sprites/b_ui'));
    expect(baked).toHaveLength(3);
    expect(new Set(baked.map((s) => s.bleed))).toEqual(new Set([bleedOf([{ effects: glow(30), strokes: [] }])]));
    expect(of('b').image.bleed).toBe(39);
  });

  it('colors the text on a button in the studio as in Unity', () => {
    const { project } = scene([{ id: 'b', type: 'frame', states: { disabled: { textColor: '#123456' } } }, { id: 't', type: 'text', parentId: 'b', text: text('A') }]);
    const list = compileSceneToDrawList(project.nodes.root, project, { interactiveStateMap: { b: 'disabled' } });
    expect(list.root.children[0].children[0].textBlock!.fills[0].color).toBe('#123456');
  });

  it('fills a framed bar from its drawn length', () => {
    const { make } = scene([
      { id: 'hp', type: 'frame', componentTag: 'progress-bar', width: 210, height: 30 },
      { id: 'inner', parentId: 'hp', componentTag: 'bar-fill', x: 5, y: 5, width: 50, height: 20, cornerRadius: 6, fills: fill('#f00') },
      { id: 'label', parentId: 'hp', type: 'text', width: 210, height: 30, text: text('25 / 100') },
    ]);
    const { of } = make();
    expect(of('hp').bar).toEqual({ fillId: 'inner', labelId: 'label', vertical: false, clip: false, value: 0.25, before: 5, after: 5, least: 12 });
    expect(of('inner').rectTransform.sizeDelta.x).toBe(200);
    expect(of('inner').image).toMatchObject({ imageType: 'Sliced', nineSliceBorder: { left: 6, right: 6, top: 6, bottom: 6 } });
  });

  it('makes a bar out of one shape, and a globe that fills upwards', () => {
    const { make } = scene([
      { id: 'mana', componentTag: 'progress-bar', cornerRadius: 10, fills: fill('#00f'), strokes: stroke('#fff', 2) },
      { id: 'orb', type: 'ellipse', componentTag: 'progress-bar', width: 100, height: 100, fills: fill('#f00'), effects: glow(10) },
    ]);
    const { json, of, bundle } = make();
    expect(of('mana').bar).toMatchObject({ fillId: 'mana_fill', value: 1, clip: false });
    const at = json.nodes.indexOf(of('mana'));
    expect(json.nodes.filter((n: any) => n.parent === at).map((n: any) => n.name)).toEqual(['Fill', 'Frame']);
    const pic = (n: string) => bundle.spriteBakeTargets.find((s) => s.spriteFilename === `sprites/${n}.png`)!.node;
    expect(pic('mana_ui_fill').strokes).toEqual([]);
    expect(pic('mana_ui_frame').fills).toEqual([]);
    expect(of('orb').bar).toMatchObject({ vertical: true, clip: true });
    expect(pic('orb_ui_fill').effects).toEqual([]);
    expect(pic('orb_ui_track').effects).toHaveLength(1);
  });

  it('hangs things where they belong on other screens', () => {
    const { project, make } = scene([
      { id: 'back', width: 1280, height: 720 },
      { id: 'map', x: 1100, y: 20, width: 160, height: 160 },
      { id: 'menu', x: 440, y: 260, width: 400, height: 200 },
      { id: 'xp', x: 0, y: 710, width: 1280, height: 10 },
      { id: 'own', x: 20, y: 20, anchor: { horizontal: 'right' } },
    ]);
    const box = (w: number, h: number) => fitScreen(project.nodes.root, project, w, h).project.nodes;
    const wide = box(1680, 720);
    expect(wide.back.width).toBe(1680);
    expect(wide.map.x).toBe(1500);
    expect(wide.menu.x).toBe(640);
    expect(wide.xp).toMatchObject({ width: 1680, y: 710 });
    expect(wide.own.x).toBe(420);
    expect(box(1280, 960).xp.y).toBe(950);
    expect(canvasFor({ width: 1280, height: 720 }, 4 / 3)).toEqual({ width: 1280, height: 960 });
    // the numbers Unity gets rebuild the design at its own size
    for (const id of ['map', 'menu', 'xp', 'own']) {
      const r = make().of(id).rectTransform;
      const n = project.nodes[id];
      expect(r.anchorMin.x * 1280 + r.offsetMin.x).toBeCloseTo(n.x);
      expect(720 - (r.anchorMax.y * 720 + r.offsetMax.y)).toBeCloseTo(n.y);
      expect((r.anchorMax.x - r.anchorMin.x) * 1280 + r.offsetMax.x - r.offsetMin.x).toBeCloseTo(n.width);
    }
  });

  it('spreads children of a layout by its rules', () => {
    const { project } = scene([
      { id: 'row', type: 'frame', width: 600, autoLayout: { enabled: true, direction: 'horizontal', gap: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 }, justifyContent: 'space-between', alignItems: 'stretch' } },
      { id: 'a', parentId: 'row' }, { id: 'b', parentId: 'row' }, { id: 'c', parentId: 'row' },
    ]);
    const x = ['a', 'b', 'c'].map((id) => resolveAnchors(project.nodes[id], project.nodes[id], project.nodes.row, { width: 600, height: 40 }, project));
    expect(x.map((a) => a.x.min)).toEqual([0, 0.5, 1]);
    expect(x[0].y).toEqual({ min: 0, max: 1 });
  });

  it('keeps the size of 9-slice borders at twice the pixels', () => {
    const { make } = scene([{ id: 'p', type: 'frame', fills: fill('#111'), nineSlice: { enabled: true, top: 12, right: 12, bottom: 12, left: 12 } }]);
    const { bundle, json, of } = make();
    expect(json.spriteScale).toBe(2);
    expect(of('p').image.nineSliceBorder.left).toBe(12);
    expect(bundle.uss).toContain('-unity-slice-left: 24;');
    expect(bundle.uss).toContain('-unity-slice-scale: 0.5px;');
    expect(bundle.editorScriptCs).toContain('spritePixelsPerUnit = 100 * px');
  });

  it('hands outline, shadow and gradient of a text over', () => {
    const { make } = scene([
      { id: 't', type: 'text', width: 600, text: { ...text('Kale'), strokeColor: '#102030', strokeWidth: 3, shadowColor: 'rgba(0,0,0,0.5)', shadowOffsetY: 4 }, fills: [{ id: 'g', type: 'linear-gradient', enabled: true, opacity: 1, angle: 180, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#ff0000' }] }] },
    ]);
    expect(make().of('t').textMeshPro).toMatchObject({ outlineColor: '#102030', outlineWidth: 3, shadowColor: '#00000080', shadowY: 4, gradient: true, topColor: '#ffffff', bottomColor: '#ff0000', oneLine: true });
  });

  it('keeps a single button at the size it has on its screen', () => {
    const { make } = scene([{ id: 'b', type: 'frame', componentTag: 'button' }]);
    const { json } = make('b');
    expect(json).toMatchObject({ isScreen: false, canvasResolution: { width: 1280, height: 720 } });
    expect(json.nodes[0].rectTransform.anchorMin).toEqual({ x: 0.5, y: 0.5 });
  });

  it('sends loaded fonts, knows colors and the new field', () => {
    const { project, make } = scene([]);
    project.fonts = [{ id: '1', family: 'Cinzel', dataUrl: 'data:font/ttf;base64,AA' }, { id: '2', family: 'Web', dataUrl: 'data:font/woff2;base64,AA' }];
    expect(make().json.fonts.map((f: any) => f.file)).toEqual(['Fonts/Cinzel.ttf', '']);
    expect(unityColor('#abc', 0.5)).toBe('#aabbcc80');
    expect(() => validateSceneNodePatch({ anchor: { horizontal: 'left' } })).not.toThrow();
  });
});
