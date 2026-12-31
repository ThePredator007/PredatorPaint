import { DungeonKitData, DungeonRoomData } from '../../shared/types/scene';

/** Neighbor bits, clockwise from north. */
const OFFSETS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
] as const;

/** Corners only matter between two joined sides; this leaves 47 different masks. */
export function reduceMask(mask: number): number {
  let m = mask;
  for (const [corner, a, b] of [
    [2, 1, 4],
    [8, 16, 4],
    [32, 16, 64],
    [128, 1, 64],
  ]) {
    if (!(m & a && m & b)) m &= ~corner;
  }
  return m;
}

/** Characters of a room map. Props and markers can be added or replaced per room. */
export const DEFAULT_LEGEND: Record<string, string> = {
  D: 'door-closed',
  d: 'door-open',
  '>': 'stairs-down',
  '<': 'stairs-up',
  T: 'torch',
  F: 'banner',
  b: 'barrel',
  c: 'crate',
  C: 'chest',
  o: 'chest-open',
  u: 'urn',
  P: 'pillar',
  p: 'pillar-broken',
  B: 'brazier',
  r: 'rubble',
  '^': 'spikes',
  A: 'altar',
  S: 'bookshelf',
  K: 'coffin',
  t: 'table',
  '@': 'marker:player',
};

/** Weights of the floor variants: plain slabs, then cracked, cobbles and grate as rare accents. */
const FLOOR_WEIGHTS = [6, 6, 3, 6, 6, 2, 1, 1];

/** The Unity tiles use the same numbers, so both show the same floor. y counts from the bottom. */
export function floorVariant(x: number, y: number, seed: number, count: number): number {
  let h = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(seed + 1, 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822519 | 0);
  h = (h ^ (h >>> 13)) >>> 0;
  const weights = FLOOR_WEIGHTS.slice(0, count);
  let left = h % weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    left -= weights[i];
    if (left < 0) return i;
  }
  return 0;
}

export type RoomRect = { x: number; y: number; w: number; h: number };
export type RoomProp = {
  name: string;
  /** Map cell */
  cx: number;
  cy: number;
  /** Ground point in tiles from the top left of the map */
  x: number;
  y: number;
  layer: 'wall' | 'flat' | 'object';
};
export type RoomLayout = {
  columns: number;
  rows: number;
  floors: Array<{ x: number; y: number; variant: number }>;
  pits: Array<{ x: number; y: number; index: number }>;
  shadows: Array<{ x: number; y: number; index: number }>;
  walls: Array<{ x: number; y: number; kind: 'wall' | 'low'; index: number }>;
  props: RoomProp[];
  markers: Array<{ name: string; x: number; y: number }>;
  /** Solid areas in tiles: walls, pits and props */
  colliders: Array<RoomRect & { kind: 'wall' | 'pit' | 'prop'; prop?: string }>;
  triggers: Array<RoomRect & { prop: string }>;
  warnings: string[];
};

/** Joins cells into few rectangles: first along rows, then equal rows below each other. */
export function mergeCells(cells: Array<{ x: number; y: number }>): RoomRect[] {
  const rows = new Map<number, number[]>();
  for (const c of cells) rows.set(c.y, [...(rows.get(c.y) ?? []), c.x]);
  const done: RoomRect[] = [];
  let open: RoomRect[] = [];
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = [...new Set(rows.get(y)!)].sort((a, b) => a - b);
    const runs: RoomRect[] = [];
    for (const x of xs) {
      const last = runs.at(-1);
      if (last && last.x + last.w === x) last.w++;
      else runs.push({ x, y, w: 1, h: 1 });
    }
    const next: RoomRect[] = [];
    for (const run of runs) {
      const above = open.find((r) => r.x === run.x && r.w === run.w && r.y + r.h === y);
      if (above) {
        above.h++;
        next.push(above);
      } else {
        done.push(run);
        next.push(run);
      }
    }
    open = next;
  }
  return done;
}

export function layoutRoom(kit: DungeonKitData, room: Pick<DungeonRoomData, 'map' | 'legend' | 'seed' | 'cutaway'>): RoomLayout {
  const rows = room.map.length;
  const columns = Math.max(0, ...room.map.map((r) => r.length));
  const legend = { ...DEFAULT_LEGEND, ...room.legend };
  const propByName = new Map(kit.props.map((p) => [p.name, p]));
  const at = (x: number, y: number) => room.map[y]?.[x] ?? ' ';
  const known = (c: string) => '#Ww.~ '.includes(c) || legend[c];
  const bad = new Set(room.map.join('').split('').filter((c) => !known(c)));
  if (bad.size) throw new Error(`Unknown map characters: ${[...bad].join(' ')}. Known: # W w . ~ space ${Object.keys(legend).join(' ')}`);
  for (const name of Object.values(legend)) {
    if (!name.startsWith('marker:') && room.legend && Object.values(room.legend).includes(name) && !propByName.has(name)) {
      throw new Error(`The kit has no prop "${name}". Props: ${kit.props.map((p) => p.name).join(', ')}`);
    }
  }
  const used = new Set(room.map.join('').split(''));
  for (const c of used) {
    const name = legend[c];
    if (name && !name.startsWith('marker:') && !propByName.has(name)) {
      throw new Error(`"${c}" means ${name}, but the kit was made without it. Props: ${kit.props.map((p) => p.name).join(', ')}`);
    }
  }
  const propAt = (x: number, y: number) => propByName.get(legend[at(x, y)] ?? '');
  const isWall = (x: number, y: number) => '#Ww'.includes(at(x, y));
  const isPit = (x: number, y: number) => at(x, y) === '~';
  const isDoor = (x: number, y: number) => !!propAt(x, y)?.door;
  const isOpen = (x: number, y: number) => at(x, y) !== ' ' && !isWall(x, y);
  const out: RoomLayout = { columns, rows, floors: [], pits: [], shadows: [], walls: [], props: [], markers: [], colliders: [], triggers: [], warnings: [] };

  const height = new Map<string, 'wall' | 'low'>();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      if (!isWall(x, y) || !OFFSETS.some(([dx, dy]) => isOpen(x + dx, y + dy))) continue;
      const c = at(x, y);
      // A tall wall hides the tile behind it, so walls in front of floor are cut down.
      const hides = room.cutaway && (isOpen(x, y - 1) || isOpen(x, y - 2));
      height.set(`${x},${y}`, c === 'W' ? 'wall' : c === 'w' || hides ? 'low' : 'wall');
    }
  }
  const heightAt = (x: number, y: number) => height.get(`${x},${y}`);
  const index = (x: number, y: number, joins: (x: number, y: number) => boolean) => {
    let m = 0;
    OFFSETS.forEach(([dx, dy], i) => {
      if (joins(x + dx, y + dy)) m |= 1 << i;
    });
    return kit.blobMasks.indexOf(reduceMask(m));
  };
  const solidProps: RoomLayout['colliders'] = [];
  let leaks = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const kind = heightAt(x, y);
      if (kind) {
        out.walls.push({ x, y, kind, index: index(x, y, (a, b) => isDoor(a, b) || (kind === 'wall' ? heightAt(a, b) === 'wall' : !!heightAt(a, b))) });
        continue;
      }
      if (!isOpen(x, y)) continue;
      if (OFFSETS.some(([dx, dy]) => at(x + dx, y + dy) === ' ') && !isDoor(x, y)) leaks++;
      if (isPit(x, y)) out.pits.push({ x, y, index: index(x, y, isPit) });
      else out.floors.push({ x, y, variant: floorVariant(x, rows - 1 - y, room.seed, kit.floorVariants) });
      out.shadows.push({ x, y, index: index(x, y, isOpen) });
      const meaning = legend[at(x, y)];
      if (!meaning) continue;
      if (meaning.startsWith('marker:')) {
        out.markers.push({ name: meaning.slice(7), x: x + 0.5, y: y + 0.5 });
        continue;
      }
      const prop = propByName.get(meaning)!;
      const ratio = kit.tileHeight / kit.gridSize; // tile depth on the ground plane, as drawn
      const depth = ratio / Math.sin((kit.elevation * Math.PI) / 180);
      let py = y + 0.5;
      if (prop.mount === 'wall') {
        if (heightAt(x, y - 1) !== 'wall') {
          out.warnings.push(`${prop.name} at ${x},${y} needs a tall wall in the cell above it and was left out.`);
          continue;
        }
        py = y;
      } else if (prop.door) {
        const joined = (a: number) => isWall(a, y) || isDoor(a, y);
        if (!joined(x - 1) || !joined(x + 1)) out.warnings.push(`${prop.name} at ${x},${y} faces the viewer and needs walls to its left and right. For a passage in a side wall use an open cell.`);
      } else if (prop.backToWall && isWall(x, y - 1) && prop.footprint) {
        py = y + prop.footprint[1] / 2 / depth + 0.03;
      }
      out.props.push({ name: prop.name, cx: x, cy: y, x: x + 0.5, y: py, layer: prop.mount === 'wall' ? 'wall' : prop.flat ? 'flat' : 'object' });
      const rect = (w: number, d: number, ox = 0, oy = 0) => ({ x: x + 0.5 + ox - w / 2, y: py - oy / depth - d / depth / 2, w, h: d / depth });
      if (prop.footprint) solidProps.push({ ...rect(...prop.footprint), kind: 'prop', prop: prop.name });
      for (const [bx, by, bw, bd] of prop.boxes ?? []) solidProps.push({ ...rect(bw, bd, bx + bw / 2, by + bd / 2), kind: 'prop', prop: prop.name });
      if (prop.trigger) out.triggers.push({ ...rect(...prop.trigger), prop: prop.name });
    }
  }
  if (leaks) out.warnings.push(`${leaks} floor cells touch empty space instead of a wall.`);
  if (!out.floors.length) throw new Error('The map has no floor. Use . for floor and # for walls.');
  out.colliders = [
    ...mergeCells(out.walls).map((r) => ({ ...r, kind: 'wall' as const })),
    ...mergeCells(out.pits).map((r) => ({ ...r, kind: 'pit' as const })),
    ...solidProps,
  ];
  return out;
}

export type Picture = { width: number; height: number; data: Uint8ClampedArray };

export const emptyPicture = (width: number, height: number): Picture => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** Draws part of a picture over another one. */
export function blit(dst: Picture, src: Picture, sx: number, sy: number, w: number, h: number, dx: number, dy: number) {
  for (let y = 0; y < h; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height || sy + y >= src.height) continue;
    for (let x = 0; x < w; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const s = ((sy + y) * src.width + sx + x) * 4;
      const a = src.data[s + 3];
      if (!a) continue;
      const d = (ty * dst.width + tx) * 4;
      const below = dst.data[d + 3];
      if (a === 255 || !below) {
        for (let k = 0; k < 4; k++) dst.data[d + k] = src.data[s + k];
        continue;
      }
      const sa = a / 255;
      const ba = (below / 255) * (1 - sa);
      const oa = sa + ba;
      for (let k = 0; k < 3; k++) dst.data[d + k] = (src.data[s + k] * sa + dst.data[d + k] * ba) / oa;
      dst.data[d + 3] = oa * 255;
    }
  }
}

export function cutCell(sheet: DungeonKitData['sheets'][number], i: number): [number, number, number, number] {
  const w = sheet.cellWidth!;
  const h = sheet.cellHeight!;
  return [(i % sheet.columns!) * w, Math.floor(i / sheet.columns!) * h, w, h];
}

export type RoomPictures = {
  width: number;
  height: number;
  ground: Picture;
  /** One strip per map row with walls, so characters can stand between the rows. Bottom = lower edge of that row. */
  strips: Array<{ row: number; x: number; y: number; picture: Picture }>;
};

/** Draws floor and wall rows of a room. The map starts below `wallRise` pixels of headroom. */
export function drawRoom(kit: DungeonKitData, layout: RoomLayout, sheets: Record<string, Picture>): RoomPictures {
  const { tileWidth: W, tileHeight: H } = kit;
  const top = kit.wallRise;
  const sheet = (name: string) => kit.sheets.find((s) => s.name === name)!;
  const put = (dst: Picture, name: string, i: number, x: number, y: number) => {
    const [sx, sy, w, h] = cutCell(sheet(name), i);
    blit(dst, sheets[name], sx, sy, w, h, x, y);
  };
  const width = layout.columns * W;
  const height = layout.rows * H + top;
  const ground = emptyPicture(width, height);
  for (const f of layout.floors) put(ground, 'floor', f.variant, f.x * W, top + f.y * H);
  for (const p of layout.pits) put(ground, 'pit', p.index, p.x * W, top + p.y * H);
  for (const s of layout.shadows) put(ground, 'shadow', s.index, s.x * W, top + s.y * H);
  const strips: RoomPictures['strips'] = [];
  for (let row = 0; row < layout.rows; row++) {
    const cells = layout.walls.filter((w) => w.y === row);
    if (!cells.length) continue;
    const x0 = Math.min(...cells.map((c) => c.x));
    const x1 = Math.max(...cells.map((c) => c.x)) + 1;
    const h = H + (cells.some((c) => c.kind === 'wall') ? kit.wallRise : kit.lowRise);
    const picture = emptyPicture((x1 - x0) * W, h);
    for (const c of cells) put(picture, c.kind, c.index, (c.x - x0) * W, h - sheet(c.kind).cellHeight!);
    strips.push({ row, x: x0 * W, y: top + (row + 1) * H - h, picture });
  }
  return { width, height, ground, strips };
}

/** Same sheet with the edge pixels of every cell repeated around it, so filtering shows no seams. */
export function padSheet(sheet: DungeonKitData['sheets'][number], src: Picture, pad = 2): Picture {
  const w = sheet.cellWidth!;
  const h = sheet.cellHeight!;
  const rows = Math.ceil(sheet.count! / sheet.columns!);
  const out = emptyPicture(sheet.columns! * (w + 2 * pad), rows * (h + 2 * pad));
  for (let i = 0; i < sheet.count!; i++) {
    const [sx, sy] = cutCell(sheet, i);
    const ox = (i % sheet.columns!) * (w + 2 * pad);
    const oy = Math.floor(i / sheet.columns!) * (h + 2 * pad);
    for (let y = 0; y < h + 2 * pad; y++) {
      const fy = sy + Math.max(0, Math.min(h - 1, y - pad));
      for (let x = 0; x < w + 2 * pad; x++) {
        const s = (fy * src.width + sx + Math.max(0, Math.min(w - 1, x - pad))) * 4;
        const d = ((oy + y) * out.width + ox + x) * 4;
        for (let k = 0; k < 4; k++) out.data[d + k] = src.data[s + k];
      }
    }
  }
  return out;
}
