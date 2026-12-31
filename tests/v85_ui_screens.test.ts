import { describe, expect, it } from 'vitest';
import { drawSkin } from '../src/renderer/engine/uiKit';
import { SCREENS, ScreenOptions, buildScreen } from '../src/renderer/engine/uiScreens';
import { UI_KIT_STYLES } from '../src/renderer/engine/uiKitStyles';
import { fitScreen } from '../src/renderer/engine/uiAnchors';
import { wrapTextLines } from '../src/renderer/engine/sceneDrawList';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { SceneNode } from '../src/shared/types/scene';

const base = { childIds: [], visible: true, locked: false, rotation: 0, sizingHorizontal: 'fixed', sizingVertical: 'fixed', opacity: 1, blendMode: 'normal', cornerRadius: 0 };
type Nodes = ReturnType<typeof buildScreen>;
function projectOf(items: Nodes) {
  const project = createStarterProject();
  project.nodes = {};
  for (const n of items) project.nodes[n.id] = { ...base, childIds: [] as string[], ...n } as SceneNode;
  for (const n of Object.values(project.nodes)) if (n.parentId) project.nodes[n.parentId].childIds.push(n.id);
  return project;
}
/** Place on the screen */
function placed(nodes: Nodes) {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const at = (n: Nodes[number]): [number, number] => {
    const p = n.parentId ? by.get(n.parentId) : undefined;
    const [x, y] = p && p.parentId ? at(p) : [0, 0];
    return n.parentId ? [x + (n.x ?? 0), y + (n.y ?? 0)] : [0, 0];
  };
  return nodes.map((n) => ({ n, x: at(n)[0], y: at(n)[1], w: n.width ?? 0, h: n.height ?? 0 }));
}
const make = (o: Partial<ScreenOptions> & Pick<ScreenOptions, 'screen'>) => buildScreen({ style: 'stone', ...o }, 's');

describe('UI screens', () => {
  for (const upright of [false, true])
    it(`keeps every part on the display in every style, ${upright ? 'upright' : 'wide'}`, () => {
      for (const style of UI_KIT_STYLES)
        for (const screen of SCREENS) {
          const nodes = make({ screen, style, upright });
          expect(new Set(nodes.map((n) => n.id)).size, screen).toBe(nodes.length);
          for (const { n, x, y, w, h } of placed(nodes)) {
            if (n.type === 'text' || !n.skin) continue;
            const where = `${style} ${screen} ${n.name} ${n.id}`;
            expect(Math.min(x, y), where).toBeGreaterThanOrEqual(-1);
            expect(x + w, where).toBeLessThanOrEqual((upright ? 540 : 1280) + 1);
            expect(y + h, where).toBeLessThanOrEqual((upright ? 960 : 720) + 1);
          }
          // Buttons that can be clicked never lie on each other
          const hit = placed(nodes).filter(({ n }) => ['button', 'slot', 'round', 'tab'].includes(n.skin?.part ?? '') && n.componentTag && n.visible !== false && !String(n.parentId).includes('page'));
          hit.forEach((a, i) => hit.slice(i + 1).forEach((b) => {
            const over = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 3 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 3;
            expect(over, `${style} ${screen}: ${a.n.id} on ${b.n.id}`).toBe(false);
          }));
        }
    });

  it('uses the words, items and pictures it is given', () => {
    const portrait = { assetId: 'face', width: 300, height: 200 };
    const nodes = make({ screen: 'shop', language: 'en', content: { title: 'ARMS', portrait, name: 'Mira', text: 'Hi', items: [{ name: 'Axe', picture: { assetId: 'axe', width: 50, height: 100 }, price: 12500 }, { name: 'Gem', icon: 'gem' }] } });
    const texts = nodes.map((n) => n.text?.content);
    for (const t of ['ARMS', 'Mira', 'Hi', 'Axe', 'Gem', '12,500']) expect(texts).toContain(t);
    const axe = nodes.find((n) => n.assetId === 'axe')!;
    expect(axe.height! / axe.width!).toBeCloseTo(2);
    const face = nodes.find((n) => n.assetId === 'face')!;
    expect(face.width! / face.height!).toBeCloseTo(1.5); // wide pictures fill the frame, which cuts them
    expect(nodes.find((n) => n.id === face.parentId)!.clipContent).toBe(true);
  });

  it('lays out a skill tree by what a skill needs', () => {
    const items = [{ name: 'End', needs: ['L', 'R'] }, { name: 'L', needs: ['Root'], level: 1 }, { name: 'R', needs: ['Root'] }, { name: 'Root', level: 1 }];
    const nodes = make({ screen: 'skill-tree', content: { items } });
    const y = (i: number) => nodes.find((n) => n.id === `s_skill${i}`)!.y!;
    expect(y(4)).toBeLessThan(y(2));
    expect(y(2)).toBe(y(3));
    expect(y(3)).toBeLessThan(y(1));
    expect(nodes.filter((n) => n.name === 'Link On').length).toBeGreaterThan(0);
    expect(nodes.some((n) => n.id === 's_skill1_lock')).toBe(true);
    expect(() => make({ screen: 'skill-tree', content: { items: [{ name: 'A', needs: ['B'] }, { name: 'B', needs: ['A'] }] } })).toThrow(/circle/);
    expect(() => make({ screen: 'skill-tree', content: { items: [{ name: 'A', needs: ['X'] }] } })).toThrow(/not in the list/);
  });

  it('brings the closed pages of the settings and the background rules to Unity', () => {
    const project = projectOf(make({ screen: 'settings', content: { background: 'scene' } }));
    const { uguiJson } = exportNodeToUnityBundle(project.nodes.s, project, 1);
    const nodes = JSON.parse(uguiJson).nodes;
    expect(nodes.filter((n: any) => n.componentTag === 'tab-page')).toHaveLength(3);
    expect(nodes.filter((n: any) => n.componentTag === 'tab').map((n: any) => n.on)).toEqual([true, false, false]);
    expect(nodes.find((n: any) => n.componentTag === 'cover').image.nineSliceBorder).toBeNull();
    expect(nodes.some((n: any) => n.componentTag === 'dim')).toBe(true);
  });

  it('fills other displays with the background without squeezing it', () => {
    const project = projectOf(make({ screen: 'main-menu' }));
    const now = fitScreen(project.nodes.s, project, 960, 720);
    const bg = now.project.nodes['s_background'];
    expect(bg.width / bg.height).toBeCloseTo(1280 / 720);
    expect(bg.width).toBeGreaterThanOrEqual(960);
    expect(bg.height).toBeCloseTo(720);
  });

  it('paints a place in every style and leaves the text wrapping of old projects alone', () => {
    for (const style of UI_KIT_STYLES) {
      const p = drawSkin({ style, part: 'backdrop' }, 160, 90, 1);
      expect([p.width, p.height]).toEqual([160, 90]);
      expect(p.data[3]).toBe(255);
      expect(new Set(p.data).size, style).toBeGreaterThan(20);
    }
    const text = 'illi illi illi illi';
    expect(wrapTextLines(text, 80, 10)).toHaveLength(2);
    expect(wrapTextLines(text, 80, 10, 0, true, true)).toEqual([text]);
  });
});
