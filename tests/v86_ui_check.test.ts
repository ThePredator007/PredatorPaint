import { describe, expect, it } from 'vitest';
import type { PredatorProject, SceneNode } from '../src/shared/types/scene';
import { UiCheckTools, UiIssue, checkUiScreen, contrast } from '../src/renderer/engine/uiCheck';
import { SCREENS, buildScreen } from '../src/renderer/engine/uiScreens';
import { UI_KIT_STYLES } from '../src/renderer/engine/uiKitStyles';

type Raw = Partial<SceneNode> & { id: string; parentId?: string | null };
const projectOf = (items: Raw[]): PredatorProject => {
  const nodes: Record<string, SceneNode> = {};
  for (const i of items) nodes[i.id] = { name: i.id, type: 'frame', x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, visible: true, fills: [], strokes: [], effects: [], ...i, childIds: [] } as unknown as SceneNode;
  for (const i of items) if (i.parentId) nodes[i.parentId].childIds.push(i.id);
  return { nodes, tokens: [], pages: [], fonts: [] } as unknown as PredatorProject;
};
const solid = (color: string) => [{ id: 'f', type: 'solid', enabled: true, color, opacity: 1 }] as SceneNode['fills'];
const screen = (more: Partial<Raw> = {}): Raw => ({ id: 'root', width: 1280, height: 720, fills: solid('#203040'), ...more });
const text = (id: string, content: string, x: number, y: number, width: number, height: number, fontSize = 20, more: Partial<Raw> = {}): Raw => ({
  id, type: 'text', parentId: 'root', x, y, width, height, fills: solid('#ffffff'), ...more,
  text: { content, fontFamily: 'Inter', fontSize, fontWeight: 500, letterSpacing: 0, lineHeight: 1.25, textAlign: 'left', verticalAlign: 'middle', wordWrap: false } as SceneNode['text'],
});
const button = (id: string, x: number, y: number, width = 200, height = 56, more: Partial<Raw> = {}): Raw => ({ id, parentId: 'root', x, y, width, height, componentTag: 'button', fills: solid('#806020'), ...more });

/** Every letter is half as wide as it is high; the picture has one color. */
const tools = (r = 32, g = 48, b = 64, a = 255): UiCheckTools => ({
  measure: (line, n) => line.length * n.text!.fontSize * 0.5,
  picture: async (root) => {
    const [width, height] = [Math.ceil(root.width / 4), Math.ceil(root.height / 4)];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i);
    return { data, width, height, scale: 0.25 };
  },
});
const check = (items: Raw[], o = {}, t = tools()) => { const p = projectOf(items); return checkUiScreen(p.nodes.root, p, t, o); };
const codes = (list: UiIssue[]) => list.map((i) => `${i.level}:${i.code}${i.display ? `@${i.display}` : ''}`);
const all = { target: 'desktop' as const };

describe('check_ui', () => {
  it('has nothing to say about a tidy screen', async () => {
    expect(await check([screen(), button('a', 540, 200), button('b', 540, 270), button('c', 540, 340), text('t', 'Ayarlar', 540, 100, 200, 40)], all)).toEqual([]);
  });

  it('finds text that leaves its button, overlaps or is covered, and the size that fits', async () => {
    const cut = await check([screen(), button('a', 100, 100), text('t', 'Karakter ve ekipman', 0, 0, 200, 56, 24, { parentId: 'a' })], all);
    expect(codes(cut)).toEqual(['error:text-overflow']);
    const size = cut[0].fix![0].patch.text!.fontSize;
    expect(size).toBeLessThan(24);
    expect(19 * size * 0.5).toBeLessThanOrEqual(200);
    const two = text('t', 'HEMEN KUŞAN VE KULLAN', 0, 0, 200, 46, 20, { parentId: 'a' });
    const tight = await check([screen(), button('a', 100, 100, 200, 46), { ...two, text: { ...two.text!, wordWrap: true } }], all);
    expect(tight[0].message).toContain('from rim to rim');
    expect(tight[0].fix![0].patch.text!.fontSize).toBeLessThan(20);
    expect(codes(await check([screen(), text('a', 'Birinci yazı', 100, 100, 200, 40), text('b', 'İkinci yazı', 130, 105, 200, 40)], all))).toEqual(['error:text-overlap']);
    expect(codes(await check([screen(), text('a', 'Birinci yazı', 100, 100, 200, 40), { id: 'p', parentId: 'root', x: 150, y: 80, width: 200, height: 90, fills: solid('#111111') }], all))).toEqual(['error:text-covered']);
    expect(codes(await check([screen(), button('a', 100, 100), button('b', 220, 130)], { ...all, checks: ['text'] }))).toEqual(['error:overlap']);
  });

  it('measures contrast against what is drawn, and proposes a color that is enough', async () => {
    const dim = [screen(), text('t', 'Harita', 100, 100, 200, 40, 14, { fills: solid('#3a4c5c') })];
    const [found] = await check(dim, { ...all, checks: ['contrast'] });
    expect(found).toMatchObject({ level: 'error', code: 'low-contrast' });
    const fixed = await check([dim[0], { ...dim[1], ...found.fix![0].patch } as Raw], { ...all, checks: ['contrast'] });
    expect(fixed).toEqual([]);
    expect(contrast(1, 0)).toBeCloseTo(21);
  });

  it('knows that a game shows through where a HUD is empty', async () => {
    const open = tools(0, 0, 0, 0);
    const [found] = await check([screen({ fills: [] }), text('t', '2.450', 100, 100, 200, 40)], { ...all, checks: ['contrast'] }, open);
    expect(found.code).toBe('low-contrast');
    const outlined = found.fix![0].patch;
    expect(outlined.text?.strokeColor).toBeTruthy();
    expect(await check([screen({ fills: [] }), { ...text('t', '2.450', 100, 100, 200, 40), ...outlined } as Raw], { ...all, checks: ['contrast'] }, open)).toEqual([]);
  });

  it('asks for larger buttons and letters on a phone than on a monitor', async () => {
    const items = [screen(), button('a', 100, 100, 120, 40), text('t', 'Oyuna başla', 300, 100, 300, 40, 16)];
    expect(await check(items, all)).toEqual([]);
    const phone = await check(items, { target: 'phone', checks: ['size'] });
    expect(codes(phone).sort()).toEqual(['error:small-button', 'error:small-text']);
    expect(phone.find((i) => i.code === 'small-text')!.fix![0].patch.text!.fontSize).toBeGreaterThanOrEqual(20);
    expect(await check([items[0], button('a', 100, 100, 120, 40, { skin: { style: 'stone', part: 'button', look: 'disabled' } })], { target: 'phone', checks: ['size'] })).toEqual([]);
  });

  it('straightens crooked columns and uneven gaps, but leaves meant offsets alone', async () => {
    const [crooked] = await check([screen(), button('a', 100, 100), button('b', 103, 180), button('c', 100, 260)], { ...all, checks: ['alignment'] });
    expect(crooked).toMatchObject({ code: 'crooked', fix: [{ id: 'b', patch: { x: 100 } }] });
    const [gaps] = await check([screen(), button('a', 100, 100), button('b', 100, 170), button('c', 100, 245), button('d', 100, 315)], { ...all, checks: ['alignment'] });
    expect(gaps).toMatchObject({ code: 'uneven-gaps', fix: [{ id: 'c', patch: { y: 240 } }, { id: 'd', patch: { y: 310 } }] });
    expect(await check([screen(), button('a', 100, 100), button('b', 140, 180), button('c', 180, 260)], { ...all, checks: ['alignment'] })).toEqual([]);
  });

  it('watches the edges, the notch, and the wider room of a television', async () => {
    expect(codes(await check([screen(), button('a', 1200, 100), button('b', 3, 300)], { ...all, checks: ['safe-area'] })).sort()).toEqual(['error:off-screen', 'warning:near-edge']);
    const near = [screen(), button('a', 20, 20)];
    expect(await check(near, { ...all, checks: ['safe-area'] })).toEqual([]);
    expect(codes(await check(near, { target: 'tv', checks: ['safe-area'] }))).toEqual(['warning:near-edge']);
    // Hung on the edge it moves away from the notch; hung on the middle it stays under it.
    const side = (horizontal: 'left' | 'center') => [screen(), button('a', horizontal === 'left' ? 20 : 540, horizontal === 'left' ? 300 : 650, 200, 60, { anchor: { horizontal, vertical: 'middle' } })];
    expect(await check(side('left'), { target: 'phone', checks: ['safe-area'] })).toEqual([]);
  });

  it('sees what collides or drifts apart on another display', async () => {
    const stats = { id: 'stats', name: 'Stats', parentId: 'root', x: 1000, y: 200, width: 240, height: 200, fills: solid('#111111'), anchor: { horizontal: 'right', vertical: 'middle' } } as Raw;
    const line = text('t', 'Güç 148', 1010, 220, 200, 30, 20, { anchor: { horizontal: 'left', vertical: 'middle' } });
    const found = await check([screen(), stats, line], { ...all, checks: ['displays'] });
    expect(found.some((i) => i.code === 'drifts' && i.display === '21:9' && i.nodes[0].id === 't')).toBe(true);
    expect(await check([screen(), stats, { ...line, anchor: stats.anchor }], { ...all, checks: ['displays'] })).toEqual([]);
  });

  it('looks at the closed pages of tabs too', async () => {
    const page = (id: string, visible: boolean): Raw => ({ id, name: id, parentId: 'root', x: 100, y: 100, width: 600, height: 400, componentTag: 'tab-page', visible });
    const [found] = await check([screen(), page('Görüntü', true), page('Ses', false), text('t', 'x', 0, 0, 100, 30, 6, { parentId: 'Ses' })], { ...all, checks: ['size'] });
    expect(found).toMatchObject({ code: 'small-text', page: 'Ses' });
  });

  it.each([...UI_KIT_STYLES])('finds no error in the ready screens in %s', async (style) => {
    for (const upright of [false, true]) for (const name of SCREENS) {
      const items = buildScreen({ screen: name, style, upright }, 'root') as Raw[];
      const found = await check(items, { checks: ['text', 'size', 'alignment', 'safe-area', 'displays'] });
      expect(found.filter((i) => i.level === 'error').map((i) => `${name} ${i.code} ${i.display ?? ''} ${i.message} ${i.nodes[0].name}`)).toEqual([]);
    }
  });
});
