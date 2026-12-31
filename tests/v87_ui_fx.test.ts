import { describe, expect, it } from 'vitest';
import {
  DAMAGE_KINDS, DICE, Quad, REVEAL_WAYS, TRANSITION_WAYS, burst, cooldownAt, countText, fxAtlas, glowAt, meltAt, numberAt, revealAt, shineAt, veilMap,
} from '../src/renderer/engine/uiFx';
import { amountText, isFxPart } from '../src/renderer/engine/uiFxNode';
import { SCREENS, buildScreen } from '../src/renderer/engine/uiScreens';
import { UI_KIT_STYLES } from '../src/renderer/engine/uiKitStyles';
import { CompiledDrawNode, compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { runUiFx } from '../src/renderer/bridge/uiFxCommands';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { UNITY_UI_RUNTIME } from '../src/renderer/export/unityUiRuntime';
import { createStarterProject } from '../src/shared/presets/starterProject';
import type { SceneNode } from '../src/shared/types/scene';

const base = { childIds: [], visible: true, locked: false, rotation: 0, sizingHorizontal: 'fixed', sizingVertical: 'fixed', opacity: 1, blendMode: 'normal', cornerRadius: 0 };
function open(screen: (typeof SCREENS)[number], style: (typeof UI_KIT_STYLES)[number] = 'stone', upright = false) {
  const project = createStarterProject();
  project.nodes = {};
  for (const n of buildScreen({ screen, style, upright }, 's')) project.nodes[n.id] = { ...base, childIds: [] as string[], ...n } as SceneNode;
  const all = Object.values(project.nodes);
  for (const n of all) if (n.parentId) project.nodes[n.parentId].childIds.push(n.id);
  const root = all.find((n) => !n.parentId)!.id;
  project.pages = [{ ...project.pages[0], rootIds: [root], timeline: undefined }];
  project.activePageId = project.pages[0].id;
  useEditorStore.getState().loadProject(project);
  return root;
}
const project = () => useEditorStore.getState().project;
const flat = (n: CompiledDrawNode): CompiledDrawNode[] => [n, ...n.children.flatMap(flat)];
const drawn = (root: string, frame?: number) => flat(compileSceneToDrawList(project().nodes[root], project(), frame === undefined ? {} : { animationFrame: frame }).root);
const fx = (kind: 'shine' | 'glow' | 'reveal' | 'cooldown' | 'melt', more = {}) => ({ kind, style: 'stone', ...more }) as never;

describe('UI effects', () => {
  it('are functions of time: the same moment gives the same picture, and nothing runs away', () => {
    for (const style of UI_KIT_STYLES) for (const t of [0, 0.1, 0.5, 1.3, 7.7]) {
      const lists = [shineAt(fx('shine', { style }), t, 200, 60), glowAt(fx('glow', { style }), t, 80, 80), ...REVEAL_WAYS.map((way) => revealAt(fx('reveal', { style, way, strength: 1 }), t, 100, 80).overlay)];
      const quads = lists.flatMap((o) => [...o.back, ...o.front, ...o.masked]);
      for (const q of quads) for (const v of [q.x, q.y, q.w, q.h, q.rot, q.a]) expect(Number.isFinite(v)).toBe(true);
      expect(glowAt(fx('glow', { style }), t, 80, 80)).toEqual(glowAt(fx('glow', { style }), t, 80, 80));
    }
    const late: Quad[] = [];
    burst(late, 2, 50, '#ffffff', 'soft');
    expect(late).toEqual([]);
  });

  it('end where the finished screen stands', () => {
    for (const way of REVEAL_WAYS) {
      const { pose } = revealAt(fx('reveal', { way, fromX: 80, fromY: 200 }), 6, 100, 80);
      for (const k of ['scaleX', 'scaleY', 'a'] as const) expect(pose[k], `${way} ${k}`).toBeCloseTo(1, 2);
      for (const k of ['dx', 'dy', 'rot'] as const) expect(pose[k], `${way} ${k}`).toBeCloseTo(0, 2);
    }
    expect(cooldownAt(fx('cooldown', { seconds: 5 }), 6.5, 60, 60).left).toBe(0);
    for (const kind of DAMAGE_KINDS) expect(numberAt(kind, 3, 1).a).toBe(0);
  });

  it('count numbers up in the way they are written, and leave times and words alone', () => {
    expect(countText('1.250', 1)).toBe('1.250');
    expect(countText('1.250', 0)).toBe('0');
    expect(countText('+12.500 XP', 0.5)).toMatch(/^\+1\d\.\d{3} XP$/);
    for (const text of ['04:32', 'ZAFER', '2,5']) expect(countText(text, 0.3)).toBe(text);
    expect(amountText('1.000 / 1.200', 0.5)).toBe('500 / 1.200');
  });

  it('let the lost part of a bar wait, then melt', () => {
    const at = (t: number) => meltAt(fx('melt'), t, 0.8);
    const cut = Array.from({ length: 100 }, (_, i) => at(i / 30)).filter((m) => m.ghost > m.value + 0.01);
    expect(cut.length).toBeGreaterThan(5);
    for (const m of cut) expect(m.ghost).toBeLessThanOrEqual(0.8001);
    expect(at(30).ghost).toBeGreaterThanOrEqual(at(30).value);
  });

  it('cover the whole display on every way of changing screens', () => {
    for (const way of TRANSITION_WAYS.filter((w) => w !== 'fade')) {
      const map = veilMap(way, 96, 54);
      expect(map.length).toBe(96 * 54);
      expect(Math.max(...map) - Math.min(...map), way).toBeGreaterThan(180);
    }
  });

  it.each([...UI_KIT_STYLES])('come to a ready screen by themselves in %s, and undo in one step', (style) => {
    for (const [screen, kinds] of [['reward', ['reveal', 'glow', 'shine', 'transition']], ['hud', ['melt', 'cooldown', 'damage']], ['main-menu', ['shine', 'reveal', 'transition']]] as const) {
      const root = open(screen, style);
      const before = JSON.stringify(project().nodes);
      const made = runUiFx({ nodeId: root }) as { effects: Array<{ kind: string }>; frames: number[]; totalFrames: number };
      for (const kind of kinds) expect(made.effects.some((e) => e.kind === kind), `${screen} ${kind}`).toBe(true);
      expect(made.frames.length).toBeGreaterThan(0);
      for (const f of made.frames) expect(f >= 0 && f < made.totalFrames).toBe(true);
      useEditorStore.getState().undo();
      expect(JSON.stringify(project().nodes)).toBe(before);
    }
  });

  it('change nothing on a picture without a time', () => {
    const root = open('reward');
    const names = drawn(root).map((n) => n.name);
    runUiFx({ nodeId: root });
    const still = drawn(root);
    expect(still.filter((n) => n.fx)).toEqual([]);
    expect(still.map((n) => n.name)).toEqual([...names, 'Transition']);
    const parts = Object.values(project().nodes).filter(isFxPart).map((n) => n.id);
    expect(parts.length).toBeGreaterThan(0);
    expect(still.some((n) => parts.includes(n.id))).toBe(false);
    expect(drawn(root, 20).some((n) => n.fx)).toBe(true);
  });

  it('replace the effect of the same kind, clear it, and say what is missing', () => {
    const root = open('main-menu');
    const button = Object.values(project().nodes).find((n) => n.skin?.part === 'button')!.id;
    runUiFx({ effects: [{ nodeId: button, kind: 'shine', every: 3 }] });
    runUiFx({ effects: [{ nodeId: button, kind: 'shine', every: 6 }, { nodeId: root, kind: 'damage', x: 200, y: 200 }] });
    expect(project().nodes[button].uiFx).toMatchObject([{ kind: 'shine', every: 6 }]);
    expect(Object.values(project().nodes).filter((n) => n.name === 'Damage Numbers')).toHaveLength(1);
    runUiFx({ op: 'clear', nodeId: root });
    expect(Object.values(project().nodes).some((n) => n.uiFx || n.name === 'Damage Numbers')).toBe(false);
    expect(() => runUiFx({ effects: [{ nodeId: 'nobody', kind: 'glow' }] })).toThrow('nobody');
    expect(() => runUiFx({ effects: [{ nodeId: button, kind: 'melt' }] })).toThrow();
  });

  it('travel to Unity with their numbers, shapes and pictures', () => {
    const root = open('hud', 'gothic');
    runUiFx({ nodeId: root });
    const bundle = exportNodeToUnityBundle(project().nodes[root], project());
    const nodes = JSON.parse(bundle.uguiJson).nodes as Array<{ name: string; fx: Array<Record<string, unknown>> }>;
    const all = nodes.flatMap((n) => n.fx);
    const melt = all.find((f) => f.kind === 'melt')!;
    expect(melt.ghost).toBeTruthy();
    expect(nodes.some((n) => (n as { image?: { spritePath?: string } }).image?.spritePath === melt.ghost)).toBe(false);
    const files = bundle.spriteBakeTargets.map((b) => b.spriteFilename);
    for (const f of all) for (const file of [f.shape, f.ghost]) if (file) expect(files).toContain(file);
    expect(all.find((f) => f.kind === 'transition')!.map).toMatch(/^Fx\/veil_/);
    expect(bundle.uxml).not.toContain('Damage Numbers');
    expect(new Set(files).size).toBe(files.length);
  });

  it('use the same dice and the same sheet of pictures in Unity', () => {
    const math = UNITY_UI_RUNTIME.find((f) => f.filename.endsWith('PredatorFx.cs'))!.content;
    expect(math).toContain(DICE.map((v) => `${v}f`).join(', '));
    const names = UNITY_UI_RUNTIME.map((f) => f.filename);
    expect(new Set(names).size).toBe(names.length);
    for (const f of UNITY_UI_RUNTIME) expect(f.content.split('{').length, f.filename).toBe(f.content.split('}').length);
    const sheet = fxAtlas('soft');
    expect(sheet.data.length).toBe(sheet.size ** 2 * 4);
  });
});
