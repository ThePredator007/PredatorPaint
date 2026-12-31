import { describe, expect, it } from 'vitest';
import { blit, drawRoom, emptyPicture, floorVariant, layoutRoom, mergeCells, padSheet, reduceMask } from '../src/renderer/engine/dungeonKit';
import { dungeonManifest, UNITY_RUNTIME, unityDungeonImporter } from '../src/renderer/export/dungeonExporter';
import { DungeonKitData, DungeonPropData } from '../src/shared/types/scene';

const masks = [...new Set(Array.from({ length: 256 }, (_, m) => reduceMask(m)))].sort((a, b) => a - b);
const prop = (name: string, patch: Partial<DungeonPropData> = {}): DungeonPropData => ({ name, x: 0, y: 0, width: 4, height: 4, foot: 1, mount: 'floor', footprint: [0.4, 0.4], ...patch });
const W = 8;
const H = 5;
const cells = (name: 'floor' | 'wall' | 'low' | 'pit' | 'shadow', count: number, cellHeight: number) => ({ name, assetId: name, columns: 8, count, cellWidth: W, cellHeight });
const kit: DungeonKitData = {
  name: 'Test kit',
  gridSize: W,
  elevation: 40,
  tileWidth: W,
  tileHeight: H,
  wallRise: 6,
  lowRise: 1,
  floorVariants: 8,
  blobMasks: masks,
  sheets: [cells('floor', 8, H), cells('wall', 47, H + 6), cells('low', 47, H + 1), cells('pit', 47, H), cells('shadow', 47, H), { name: 'props', assetId: 'props' }],
  props: [
    prop('barrel'),
    prop('torch', { mount: 'wall', footprint: null, flame: [0, -0.1, 0.8] }),
    prop('door-closed', { mount: 'cell', door: true, footprint: [1, 1] }),
    prop('door-open', { mount: 'cell', door: true, footprint: null, boxes: [[-0.5, -0.5, 0.2, 1]] }),
    prop('spikes', { footprint: null, trigger: [0.8, 0.8] }),
  ],
};
const room = (map: string[], patch = {}) => layoutRoom(kit, { map, seed: 1, cutaway: true, ...patch });
const mask = (l: ReturnType<typeof room>, x: number, y: number) => masks[l.walls.find((w) => w.x === x && w.y === y)!.index];

describe('v5.8 dungeon kit', () => {
  it('has 47 autotile masks', () => {
    expect(masks).toHaveLength(47);
    expect(reduceMask(255)).toBe(255);
    expect(reduceMask(2)).toBe(0);
  });

  it('joins walls and lowers the ones that hide floor', () => {
    const l = room(['#####', '#...#', '#...#', '#####']);
    expect(l.walls).toHaveLength(14);
    const kind = (x: number, y: number) => l.walls.find((w) => w.x === x && w.y === y)!.kind;
    expect([kind(2, 0), kind(0, 1), kind(2, 3), kind(0, 3)]).toEqual(['wall', 'wall', 'low', 'wall']);
    // Back wall: neighbors left and right only
    expect(mask(l, 2, 0)).toBe(4 | 64);
    // Side wall: above and below
    expect(mask(l, 0, 1)).toBe(1 | 16);
    // The tall corner ends beside the low wall, the low wall joins it
    expect(mask(l, 0, 3)).toBe(1);
    expect(mask(l, 1, 3)).toBe(4 | 64);
    expect(room(['#####', '#...#', '#...#', '#####'], { cutaway: false }).walls.every((w) => w.kind === 'wall')).toBe(true);
    expect(l.colliders.filter((c) => c.kind === 'wall').reduce((n, c) => n + c.w * c.h, 0)).toBe(14);
    expect(l.warnings).toEqual([]);
  });

  it('leaves out rock that touches no floor and warns about gaps', () => {
    const l = room(['######', '######', '##..##', '######']);
    expect(l.walls.some((w) => w.y === 0)).toBe(false);
    expect(room(['###', '#. ', '###']).warnings[0]).toMatch(/empty space/);
    expect(() => room(['###', '###', '###'])).toThrow(/no floor/);
    expect(() => room(['###', '#%#', '###'])).toThrow(/Unknown map characters: %/);
    expect(() => room(['###', '#A#', '###'])).toThrow(/without it/);
  });

  it('places props, doors, triggers and markers', () => {
    const l = room(['##D##', '#T.b#', '#^~G#', '#####'], { legend: { G: 'marker:goblin' } });
    expect(l.warnings).toEqual([]);
    expect(mask(l, 1, 0) & 4).toBe(4); // wall joins the door
    expect(l.props.find((p) => p.name === 'torch')).toMatchObject({ layer: 'wall', y: 1 });
    expect(l.markers).toEqual([{ name: 'goblin', x: 3.5, y: 2.5 }]);
    expect(l.triggers).toHaveLength(1);
    expect(l.colliders.map((c) => c.kind)).toContain('pit');
    expect(room(['###', '#.#', '#T#', '###']).warnings[0]).toMatch(/tall wall/);
    expect(room(['###', '#.#', 'D.#', '###']).warnings.some((w) => /left and right/.test(w))).toBe(true);
  });

  it('merges cells into few rectangles', () => {
    const block = [0, 1, 2].flatMap((y) => [0, 1].map((x) => ({ x, y })));
    expect(mergeCells([...block, { x: 5, y: 1 }])).toEqual([
      { x: 0, y: 0, w: 2, h: 3 },
      { x: 5, y: 1, w: 1, h: 1 },
    ]);
  });

  it('draws rows separately so characters can stand between them', () => {
    const sheets = Object.fromEntries(
      kit.sheets.map((s, i) => {
        const pic = emptyPicture(s.columns ? 8 * W : 4, s.columns ? Math.ceil(s.count! / 8) * s.cellHeight! : 4);
        for (let k = 0; k < pic.data.length; k += 4) pic.data.set([i * 40, 0, 0, s.name === 'shadow' ? 0 : 255], k);
        return [s.name, pic];
      })
    );
    const l = room(['####', '#..#', '####']);
    const art = drawRoom(kit, l, sheets);
    expect([art.width, art.height]).toEqual([4 * W, 3 * H + 6]);
    expect(art.strips.map((s) => s.row)).toEqual([0, 1, 2]);
    for (const s of art.strips) expect(s.y + s.picture.height).toBe(6 + (s.row + 1) * H);
    const half = emptyPicture(1, 1);
    half.data.set([100, 0, 0, 255]);
    const over = emptyPicture(1, 1);
    over.data.set([200, 0, 0, 128]);
    blit(half, over, 0, 0, 1, 1, 0, 0);
    expect(half.data[0]).toBeGreaterThan(145);
    expect(half.data[3]).toBe(255);
  });

  it('repeats edge pixels around every exported tile', () => {
    const sheet = { name: 'floor' as const, assetId: 'x', columns: 2, count: 2, cellWidth: 2, cellHeight: 2 };
    const src = emptyPicture(4, 2);
    for (let i = 0; i < 8; i++) src.data.set([i * 10, 0, 0, 255], i * 4);
    const out = padSheet(sheet, src, 1);
    expect([out.width, out.height]).toEqual([8, 4]);
    expect(Array.from({ length: 8 }, (_, x) => out.data[x * 4])).toEqual([0, 0, 10, 10, 20, 20, 30, 30]);
  });

  it('writes a Unity manifest with y pointing up', () => {
    const l = room(['##D##', '#T.b#', '#..@#', '#####']);
    const m = dungeonManifest(kit, [{ name: 'Hall', layout: l, seed: 1 }], 2);
    const r = m.rooms[0];
    expect(r.cells.find((c) => c.kind === 'door')).toMatchObject({ x: 2, y: 3 });
    expect(r.cells.filter((c) => c.kind === 'low').every((c) => c.y === 0)).toBe(true);
    const depth = H / W;
    expect(r.markers[0]).toMatchObject({ name: 'player', x: 3.5, y: 1.5 * depth });
    expect(r.props.find((p) => p.name === 'torch')!.y).toBeCloseTo(3 * depth);
    expect(new Set(Array.from({ length: 200 }, (_, i) => floorVariant(i, 3, 1, 8))).size).toBeGreaterThan(5);
    expect(unityDungeonImporter('My crypt!')).toContain('class PaintedDungeonImporter_My_crypt');
    expect(Object.keys(UNITY_RUNTIME)).toHaveLength(3);
  });
});
