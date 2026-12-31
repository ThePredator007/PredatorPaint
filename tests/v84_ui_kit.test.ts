import { describe, expect, it } from 'vitest';
import { drawSkin, insetOf, skinReach, skinSlice } from '../src/renderer/engine/uiKit';
import { buildKitSheet, buildWidget, restyleKit, WIDGETS } from '../src/renderer/engine/uiKitBuilder';
import { UI_KIT_STYLES } from '../src/renderer/engine/uiKitStyles';
import { UI_ICONS } from '../src/renderer/engine/uiKitIcons';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { UNITY_UI_RUNTIME } from '../src/renderer/export/unityUiRuntime';
import { validateSceneNodePatch } from '../src/shared/nodeValidation';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { SceneNode } from '../src/shared/types/scene';

const base = { childIds: [], visible: true, locked: false, rotation: 0, sizingHorizontal: 'fixed', sizingVertical: 'fixed', opacity: 1, blendMode: 'normal', cornerRadius: 0 };
function projectOf(items: Array<Partial<SceneNode> & { id: string }>) {
  const project = createStarterProject();
  project.nodes = {};
  for (const n of items) project.nodes[n.id] = { ...base, childIds: [] as string[], ...n } as SceneNode;
  for (const n of Object.values(project.nodes)) if (n.parentId) project.nodes[n.parentId].childIds.push(n.id);
  return project;
}
/** Average color of the middle of a picture */
function middle(p: ReturnType<typeof drawSkin>) {
  const at = (Math.floor(p.height * 0.35) * p.width + Math.floor(p.width * 0.4)) * 4;
  return [...p.data.slice(at, at + 4)];
}
const solidPixels = (p: ReturnType<typeof drawSkin>) => p.data.filter((v, i) => i % 4 === 3 && v > 15).length;

describe('UI kit', () => {
  for (const style of UI_KIT_STYLES) {
    it(`draws every part in ${style}, inside the room it asks for`, () => {
      const sizes: Record<string, [number, number]> = { panel: [160, 120], title: [160, 40], tip: [120, 60], button: [130, 46], tab: [90, 34], bar: [140, 24], fill: [90, 14], switch: [52, 26], slot: [50, 50], round: [36, 36], knob: [28, 28], box: [26, 26], divider: [120, 12], icon: [32, 32] };
      for (const [part, [w, h]] of Object.entries(sizes)) {
        const skin = { style, part };
        const p = drawSkin(skin, w, h, 1);
        expect(solidPixels(p), part).toBeGreaterThan(part === 'divider' || (part === 'title' && style === 'modern') ? 10 : w * h * 0.12);
        // Nothing worth seeing lies outside the margin of the Unity picture
        const out = p.pad - skinReach(skin);
        let lost = 0;
        for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (x < out || y < out || x >= p.width - out || y >= p.height - out) lost = Math.max(lost, p.data[(y * p.width + x) * 4 + 3]);
        expect(lost, `${part} is cut`).toBeLessThan(40);
      }
      const looks = (['normal', 'hover', 'pressed', 'disabled', 'selected'] as const).map((look) => drawSkin({ style, part: 'button', look }, 130, 46, 1).data.join());
      expect(new Set(looks).size).toBe(5);
    });
  }

  it('has every icon in both ways of drawing', () => {
    for (const style of ['stone', 'modern'] as const) for (const icon of UI_ICONS) expect(solidPixels(drawSkin({ style, part: 'icon', icon }, 32, 32, 1)), icon).toBeGreaterThan(60);
  });

  it('takes another main color without coloring the frame', () => {
    const [r, g, b] = middle(drawSkin({ style: 'modern', part: 'button', accent: '#2050e0' }, 130, 46, 1));
    expect(b).toBeGreaterThan(r + 60);
    expect(b).toBeGreaterThan(g + 60);
    expect(middle(drawSkin({ style: 'stone', part: 'panel', accent: '#ff0000' }, 160, 120, 1))).toEqual(middle(drawSkin({ style: 'stone', part: 'panel' }, 160, 120, 1)));
  });

  it('builds every widget from nodes the studio accepts', () => {
    for (const style of UI_KIT_STYLES)
      for (const part of WIDGETS) {
        const nodes = buildWidget({ part, id: 'w', icon: part === 'button' ? 'sword' : undefined }, { style }, null);
        expect(nodes[0]).toMatchObject({ id: 'w', parentId: null });
        expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
        for (const { id: _id, parentId: _p, ...patch } of nodes) expect(() => validateSceneNodePatch(patch as any), `${style} ${part}`).not.toThrow();
      }
    const sheet = buildKitSheet({ style: 'stone' }, 'kit');
    const ids = new Set(sheet.map((n) => n.id));
    expect(ids.size).toBe(sheet.length);
    expect(sheet.every((n) => !n.parentId || ids.has(n.parentId))).toBe(true);
  });

  it('shows ticks, knobs and tabs as they are switched', () => {
    const items = [
      { id: 'root', type: 'frame' as const, name: 'root', parentId: null, x: 0, y: 0, width: 600, height: 400, fills: [], strokes: [], effects: [] },
      ...buildWidget({ part: 'checkbox', id: 'c', on: true }, { style: 'wood' }, 'root'),
      ...buildWidget({ part: 'checkbox', id: 'd' }, { style: 'wood' }, 'root'),
      ...buildWidget({ part: 'switch', id: 's', on: true, width: 64, height: 32 }, { style: 'wood' }, 'root'),
      ...buildWidget({ part: 'tabs', id: 't', active: 1 }, { style: 'wood' }, 'root'),
    ];
    const project = projectOf(items);
    const [c, d, s, t] = compileSceneToDrawList(project.nodes.root, project).root.children;
    expect(c.children.some((n) => n.id === 'c_mark')).toBe(true);
    expect(d.children.some((n) => n.id === 'd_mark')).toBe(false);
    expect(s.skin?.look).toBe('selected');
    expect(s.children[0].x).toBeGreaterThan(32);
    expect(t.children.map((n) => n.skin?.look)).toEqual([undefined, 'selected', undefined]);
  });

  it('changes the style of a screen and keeps sizes, words and values', () => {
    const items = [...buildWidget({ part: 'bar', id: 'b', value: 25, width: 200, height: 30, text: 'CAN' }, { style: 'stone' }, null), ...buildWidget({ part: 'button', id: 'k', text: 'GİT' }, { style: 'stone' }, null)];
    const project = projectOf(items);
    const patches = Object.fromEntries(restyleKit(['b', 'k'], { style: 'cartoon', accent: '#ff00aa' }, project).map((p) => [p.id, p.patch]));
    expect(patches.b.skin).toMatchObject({ style: 'cartoon', part: 'bar' });
    const n = insetOf('cartoon', 30);
    expect(patches.b_fill).toMatchObject({ x: n, y: n, height: 30 - 2 * n });
    expect(patches.b_fill.width).toBeCloseTo((200 - 2 * n) / 4);
    expect(patches.k.skin!.accent).toBe('#ff00aa');
    expect(patches.k.width).toBeUndefined();
    expect(patches.k.states!.pressed!.offsetY).toBe(3);
    expect(patches.k_label.text).toMatchObject({ content: 'GİT', fontFamily: expect.stringContaining('Black') });
    expect(restyleKit(['k'], { accent: '' }, project)[0].patch.skin!.accent).toBeUndefined();
  });

  it('moves titles where the new style has them and leaves a red button red', () => {
    const items = [
      ...buildWidget({ part: 'window', id: 'w', text: 'ÇANTA', width: 400 }, { style: 'stone' }, null),
      ...buildWidget({ part: 'button', id: 'yes', icon: 'bag' }, { style: 'stone' }, 'w'),
      ...buildWidget({ part: 'button', id: 'yes2' }, { style: 'stone' }, 'w'),
      ...buildWidget({ part: 'button', id: 'del', accent: '#c02a3a' }, { style: 'stone' }, 'w'),
      ...buildWidget({ part: 'tooltip', id: 'tip', rarity: 'legendary' }, { style: 'stone' }, 'w'),
    ];
    const at = (style: any) => Object.fromEntries(restyleKit(['w'], { style, accent: '#3060ff' }, projectOf(items)).map((p) => [p.id, p.patch]));
    const modern = at('modern');
    expect(() => restyleKit(['p'], { style: 'wood' }, projectOf(buildWidget({ part: 'tooltip', id: 'p' }, { style: 'cartoon' }, null)))).not.toThrow();
    const own = projectOf(buildWidget({ part: 'tooltip', id: 'p' }, { style: 'wood' }, null));
    own.nodes.p_title.fills = [{ ...own.nodes.p_title.fills[0], color: '#123456' }];
    expect(restyleKit(['p'], { style: 'modern' }, own).find((x) => x.id === 'p_title')!.patch.fills).toBeUndefined();
    const fresh = Object.fromEntries(buildWidget({ part: 'window', id: 'w', text: 'ÇANTA', width: 400 }, { style: 'modern' }, null).map((n) => [n.id, n]));
    for (const id of ['w_title', 'w_close']) expect(modern[id]).toMatchObject({ x: fresh[id].x, y: fresh[id].y });
    expect(modern.w_title_text).toMatchObject({ x: 16, text: { textAlign: 'left' } });
    expect([modern.yes.skin!.accent, modern.del.skin!.accent]).toEqual(['#3060ff', '#c02a3a']);
    expect(modern.yes_icon.skin!.color).toBe('#ffffff');
    expect(at('wood').tip_title.fills![0].color).not.toBe(modern.tip_title.fills![0].color);
  });

  it('goes to Unity with working parts and one picture for equal parts', () => {
    const items = [
      { id: 'root', type: 'frame' as const, name: 'root', parentId: null, x: 0, y: 0, width: 1280, height: 720, fills: [], strokes: [], effects: [] },
      ...['a', 'b'].flatMap((id) => buildWidget({ part: 'button', id, text: id }, { style: 'stone' }, 'root')),
      ...buildWidget({ part: 'slider', id: 's', value: 40 }, { style: 'stone' }, 'root'),
      ...buildWidget({ part: 'checkbox', id: 'c' }, { style: 'stone' }, 'root'),
      ...buildWidget({ part: 'tabs', id: 't' }, { style: 'stone' }, 'root'),
    ];
    const project = projectOf(items);
    const bundle = exportNodeToUnityBundle(project.nodes.root, project, 2);
    const nodes = JSON.parse(bundle.uguiJson).nodes;
    const of = (id: string) => nodes.find((n: any) => n.id === id);
    expect(of('a').image.spritePath).toBe(of('b').image.spritePath);
    const files = bundle.spriteBakeTargets.map((s) => s.spriteFilename);
    expect(new Set(files).size).toBe(files.length);
    expect(of('a').looks.map((l: any) => l.state).sort()).toEqual(['disabled', 'focused', 'hover', 'pressed']);
    expect(new Set(of('a').looks.map((l: any) => l.spritePath)).size).toBe(4);
    expect(of('a').image.nineSliceBorder.left).toBe(skinSlice({ style: 'stone', part: 'button' }, 200, 56)!.left + of('a').image.bleed);
    expect(of('s').bar).toMatchObject({ fillId: 's_fill', clip: true });
    expect(of('s').bar.value).toBeCloseTo(0.4);
    expect(of('c')).toMatchObject({ on: false, componentTag: 'checkbox' });
    expect(of('c_mark')).toBeTruthy();
    expect([of('t_tab0').on, of('t_tab1').on]).toEqual([true, false]);
    // The picture of a tab that is on at the start is still the one for "off"
    expect(of('t_tab0').image.spritePath).toBe(of('t_tab1').image.spritePath);
    const tab = bundle.spriteBakeTargets.find((s) => s.spriteFilename === of('t_tab0').image.spritePath)!;
    expect(tab.node.skin!.on).toBeUndefined();
    expect(tab.node.states).toBeUndefined();
  });

  it('ships scripts for toggles and sliders', () => {
    for (const name of ['PredatorToggle', 'PredatorSlider']) {
      const file = UNITY_UI_RUNTIME.find((f) => f.filename === `Runtime/${name}.cs`)!;
      expect(file.content).toContain(`class ${name}`);
      expect(file.content).not.toMatch(/undefined|\$\{/);
    }
  });
});
