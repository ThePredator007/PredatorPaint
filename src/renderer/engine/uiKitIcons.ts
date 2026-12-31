/** Icons for the UI kit on a 40 x 40 grid. Painted styles get materials, hologram and modern one clean color. */
import { Art, Field, Ramp, both, circle, cut, grow, line, polygon, rim, roundRect, union } from './uiKitArt';
import type { UiKitStyle } from './uiKitStyles';

export const UI_ICONS = [
  'sword', 'potion', 'shield', 'gem', 'coin', 'heart', 'star', 'bolt', 'flame', 'drop', 'skull', 'bag', 'book', 'map', 'key', 'lock', 'trophy',
  'gear', 'home', 'sound', 'play', 'pause', 'check', 'close', 'plus', 'minus', 'left', 'right', 'info', 'warning',
  'user', 'helmet', 'armor', 'boots', 'ring', 'chest', 'chest-open',
] as const;
export type UiIcon = (typeof UI_ICONS)[number];

const GOLD: Ramp = ['#3a1a04', '#8a5212', '#d0922c', '#f6cc62', '#fff6c8'];
const STEEL: Ramp = ['#10131a', '#39414e', '#76818f', '#b4bec9', '#f4f8fc'];
const WOOD: Ramp = ['#1d0d05', '#4a260f', '#7d4a21', '#b0763a', '#e2b271'];
const PAPER: Ramp = ['#6b421c', '#a8793f', '#d6b176', '#eed7a4', '#fbf0cf'];
const RED: Ramp = ['#3a0410', '#9a1226', '#dc2f42', '#ff7468', '#ffdccc'];
const BLUE: Ramp = ['#04133a', '#114492', '#2b7fe0', '#6ab8ff', '#dcf3ff'];
const GREEN: Ramp = ['#0a2c10', '#1d6a2a', '#3fa844', '#86d86a', '#e2ffc4'];
const VIOLET: Ramp = ['#22063e', '#5b1a94', '#9b3fe0', '#cf8cff', '#fbe8ff'];
const FIRE: Ramp = ['#7a1404', '#d63c08', '#ff7a14', '#ffb92e', '#fff2a6'];

type Shape = [Field, Ramp, number?];
/** Whole shapes in materials; `cuts` are taken out of them where an icon has only one color. */
interface Drawing { parts: Shape[]; cuts?: Field[]; plain?: Field; sign?: boolean }

const turn = (f: Field): Field => (x, y) => f(20 + (x - 20) * 0.7071 + (y - 20) * 0.7071, 20 - (x - 20) * 0.7071 + (y - 20) * 0.7071);
const box = roundRect;
const star = (cx: number, cy: number, r: number, inner: number, n = 5): Field =>
  polygon(Array.from({ length: n * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const q = i % 2 ? inner : r;
    return [cx + Math.cos(a) * q, cy + Math.sin(a) * q] as [number, number];
  }));
const heart: Field = union(circle(13, 15, 8.6), circle(27, 15, 8.6), polygon([[6, 20], [13, 12], [20, 13], [27, 12], [34, 20], [20, 35.5]]));
const drop = (k = 1): Field => union(circle(20, 25, 9.6 * k), polygon([[20, 25 - 22 * k], [20 + 9 * k, 25 - 4 * k], [20, 25 + 2 * k], [20 - 9 * k, 25 - 4 * k]]));
const flameOut = polygon([[20, 2], [24, 9], [25, 14], [29, 10], [33, 18], [34, 25], [31, 32], [25, 37], [15, 37], [9, 32], [6, 25], [8, 17], [12, 20], [14, 12]]);
const flameIn = polygon([[20, 17], [25, 24], [26, 30], [23, 35], [17, 35], [14, 30], [15, 25]]);
const crest = polygon([[20, 3], [27, 6.5], [35, 7], [34, 20], [29, 30], [20, 37], [11, 30], [6, 20], [5, 7], [13, 6.5]]);
const flask = union(circle(20, 25, 11), box(16, 6, 8, 12, 1));

export const DRAWINGS: Record<UiIcon, Drawing> = {
  sword: { parts: [[turn(polygon([[20, 0], [23.4, 5], [23.4, 27], [16.6, 27], [16.6, 5]])), STEEL, 3.2], [turn(box(11, 27, 18, 4, 1.6)), GOLD, 2], [turn(union(box(18, 31, 4, 7, 1), circle(20, 39, 2.8))), WOOD, 2]] },
  potion: { parts: [[flask, ['#26343c', '#4b6470', '#8aa8b4', '#c4dde4', '#ffffff']], [both(circle(20, 25, 8.4), (x, y) => 21.5 + Math.sin(x / 2) * 0.6 - y), RED, 4], [box(15, 3, 10, 4.4, 1.4), WOOD, 1.6]], plain: union(rim(flask, 0, 2.4), both(circle(20, 25, 6.4), (_x, y) => 22 - y), box(15, 3, 10, 4.4, 1.4)) },
  shield: { parts: [[crest, GOLD, 3], [grow(crest, -4), BLUE, 5], [polygon([[20, 11], [25, 19], [20, 27], [15, 19]]), GOLD, 3]], plain: union(rim(crest, 0, 2.6), grow(crest, -5.4)) },
  gem: { parts: [[polygon([[12, 7], [28, 7], [36, 17], [20, 36], [4, 17]]), VIOLET, 5], [polygon([[14, 9.5], [26, 9.5], [28.5, 16], [11.5, 16]]), ['#7a2cc0', '#a84cf0', '#cf8cff', '#ecc8ff', '#ffffff'], 1.5]], plain: union(rim(polygon([[12, 7], [28, 7], [36, 17], [20, 36], [4, 17]]), 0, 2.4), line([[4, 17], [36, 17]], 1), line([[13, 17], [20, 35]], 1), line([[27, 17], [20, 35]], 1)) },
  coin: { parts: [[circle(20, 20, 16), GOLD, 3], [rim(circle(20, 20, 16), 4, 1.4), ['#5e320c', '#8a5212'], 0], [star(20, 20.5, 8, 3.8), GOLD, 2]], cuts: [cut(rim(circle(20, 20, 16), 3, 1.8), () => 1), star(20, 20.5, 8, 3.8)] },
  heart: { parts: [[heart, RED, 6]] },
  star: { parts: [[star(20, 21, 18, 8), GOLD, 5]] },
  bolt: { parts: [[polygon([[23, 2], [7, 23], [18, 23], [15, 38], [33, 15], [22, 15]]), ['#8a4a04', '#e09010', '#ffc42e', '#ffe97a', '#ffffe0'], 3]] },
  flame: { parts: [[flameOut, FIRE, 5], [flameIn, ['#e07010', '#ffb020', '#ffe060', '#fff6b0', '#ffffff'], 3]], cuts: [flameIn] },
  drop: { parts: [[drop(), BLUE, 6]], cuts: [line([[14, 25], [15.4, 29], [19, 31]], 1.4)] },
  skull: { parts: [[union(circle(20, 17, 13), box(12.5, 24, 15, 11, 3)), ['#4a4238', '#8f8474', '#c9beaa', '#ece4d2', '#ffffff'], 5], [union(circle(14.6, 18.5, 3.9), circle(25.4, 18.5, 3.9), polygon([[20, 22], [22.4, 26.5], [17.6, 26.5]]), box(16.2, 30, 1.4, 5, 0.4), box(22.4, 30, 1.4, 5, 0.4)), ['#120c0a', '#2a1e1a'], 0]], cuts: [union(circle(14.6, 18.5, 3.9), circle(25.4, 18.5, 3.9), polygon([[20, 22], [22.4, 26.5], [17.6, 26.5]]), box(16.2, 30, 1.4, 5, 0.4), box(22.4, 30, 1.4, 5, 0.4))] },
  bag: { parts: [[rim(circle(20, 11, 7.5), 0, 2.6), WOOD, 1.3], [polygon([[9, 13], [31, 13], [35, 31], [31, 36], [9, 36], [5, 31]]), WOOD, 5], [polygon([[8, 13], [32, 13], [30, 23], [20, 27], [10, 23]]), ['#2a1206', '#5e3014', '#96592a', '#c98d50', '#f0c890'], 2.4], [box(17.5, 22, 5, 7, 1.4), GOLD, 1.6]], cuts: [rim(polygon([[4, 10], [36, 10], [30, 23], [20, 27], [10, 23]]), -1.6, 1.6)] },
  book: { parts: [[box(6, 5, 28, 31, 3), RED, 3], [box(10, 29.5, 24, 4, 1), PAPER, 1], [box(6, 5, 5, 31, 2), ['#2a0208', '#6a0e1c', '#a82434', '#d85850', '#ffc0b0'], 2], [star(22.5, 17, 6.4, 3), GOLD, 2]], cuts: [box(11, 29, 23, 3.4, 0.6), star(22.5, 17, 6.4, 3), box(10, 5, 1.5, 24, 0.2)] },
  map: { parts: [[polygon([[4, 9], [15, 5], [25, 9], [36, 5], [36, 31], [25, 35], [15, 31], [4, 35]]), PAPER, 2], [union(line([[8, 27], [13, 21], [19, 24], [24, 17]], 1)), ['#7a3a14', '#a85a24'], 0], [union(line([[26, 11], [32, 17]], 1.4), line([[32, 11], [26, 17]], 1.4)), RED, 0]], cuts: [box(14.4, 5, 1.4, 30, 0), box(24.4, 5, 1.4, 30, 0), line([[27.5, 11.5], [33, 17]], 1.2), line([[33, 11.5], [27.5, 17]], 1.2)] },
  key: { parts: [[turn(cut(circle(20, 9, 8), circle(20, 9, 3.4))), GOLD, 3], [turn(union(box(18, 16, 4, 23, 1), box(21, 28, 6, 3.4, 0.6), box(21, 34, 7.5, 3.6, 0.6))), GOLD, 2]] },
  lock: { parts: [[both(rim(union(circle(20, 14, 9), box(11, 14, 18, 9, 0)), 0, 4), (_x, y) => y - 21), STEEL, 2], [box(7, 18, 26, 19, 4), GOLD, 3.5], [union(circle(20, 26, 3.2), box(18.4, 26, 3.2, 6.5, 0.8)), ['#1a0c04', '#3a1c08'], 0]], cuts: [union(circle(20, 26, 3.2), box(18.4, 26, 3.2, 6.5, 0.8))] },
  chest: {
    parts: [[box(4, 17, 32, 19, 2.5), WOOD, 4], [both(box(4, 5, 32, 26, 9), (_x, y) => y - 18), WOOD, 5], [box(8, 5.6, 4.6, 30, 1), GOLD, 1.6], [box(27.4, 5.6, 4.6, 30, 1), GOLD, 1.6], [box(3, 16, 34, 4.4, 1.2), GOLD, 1.6], [box(16, 14.4, 8, 10, 1.8), GOLD, 2.4], [union(circle(20, 18.6, 1.5), box(19.2, 18.6, 1.6, 3.6, 0.5)), ['#1a0a02', '#1a0a02'], 0]],
    cuts: [box(3, 19.6, 13, 1.6, 0), box(24, 19.6, 13, 1.6, 0), rim(box(16, 14.4, 8, 10, 1.8), 0, 1.2)],
  },
  'chest-open': {
    parts: [[both(box(5, 0.5, 30, 24, 8), (_x, y) => y - 11), WOOD, 4], [box(8.6, 1, 4.2, 10, 1), GOLD, 1.5], [box(27.2, 1, 4.2, 10, 1), GOLD, 1.5], [box(5, 10, 30, 9, 1), ['#2a1002', '#5a2606', '#9a4c0c'], 0], [union(circle(11, 17, 4.6), circle(18, 15, 5), circle(25, 16, 4.8), circle(30.4, 17.6, 3.8)), GOLD, 2.4], [box(4, 18.6, 32, 17.4, 2.5), WOOD, 4], [box(8, 18, 4.6, 18, 1), GOLD, 1.6], [box(27.4, 18, 4.6, 18, 1), GOLD, 1.6], [box(3, 17.6, 34, 4.2, 1.2), GOLD, 1.6], [box(16, 18, 8, 8.4, 1.8), GOLD, 2.2]],
    plain: union(both(box(5, 0.5, 30, 22, 8), (_x, y) => y - 8.5), both(union(circle(11, 17.5, 4), circle(19, 15.2, 4.4), circle(28, 16.8, 4.4)), (_x, y) => y - 18.6), cut(box(4, 20.4, 32, 15.6, 2.5), rim(box(16, 20.4, 8, 7, 1.8), 0, 1.4))),
  },
  trophy: { parts: [[union(rim(circle(9.5, 12, 6.5), 0, 2.6), rim(circle(30.5, 12, 6.5), 0, 2.6)), GOLD, 1.3], [polygon([[9, 4], [31, 4], [29, 18], [23, 24], [17, 24], [11, 18]]), GOLD, 4], [box(17.6, 23, 4.8, 8, 1), GOLD, 2], [box(11, 30.5, 18, 5.5, 1.6), WOOD, 2]] },
  gear: { parts: [[cut(union(circle(20, 20, 12), ...[0, 1, 2, 3].map((i): Field => { const a = (i * Math.PI) / 4; const c = Math.cos(a); const s = Math.sin(a); const bar = box(1.5, 16.2, 37, 7.6, 1.6); return (x, y) => bar(20 + (x - 20) * c + (y - 20) * s, 20 - (x - 20) * s + (y - 20) * c); })), circle(20, 20, 5.4)), STEEL, 3]] },
  home: { parts: [[box(8.5, 17, 23, 18.5, 1), PAPER, 2], [polygon([[20, 3], [38, 20], [34, 23], [20, 10.5], [6, 23], [2, 20]]), RED, 2.4], [box(16.4, 24, 7.2, 11.5, 0.6), WOOD, 1.4]], cuts: [box(16.4, 24, 7.2, 12.5, 0.6)] },
  sound: { sign: true, parts: [[polygon([[4, 14.5], [10, 14.5], [19, 6], [19, 34], [10, 25.5], [4, 25.5]]), PAPER, 2], [union(both(rim(circle(17, 20, 10), 0, 3), (x) => 22.6 - x), both(rim(circle(17, 20, 18), 0, 3), (x) => 27 - x)), PAPER, 1.4]] },
  play: { sign: true, parts: [[grow(polygon([[13, 9], [31, 20], [13, 31]]), 2.4), PAPER, 2.4]] },
  pause: { sign: true, parts: [[union(box(9, 7, 8, 26, 2), box(23, 7, 8, 26, 2)), PAPER, 2.4]] },
  check: { sign: true, parts: [[line([[8, 21], [16.5, 29.5], [32, 11]], 3.6), GREEN, 2.4]] },
  close: { sign: true, parts: [[union(line([[10, 10], [30, 30]], 3.4), line([[30, 10], [10, 30]], 3.4)), PAPER, 2.4]] },
  plus: { sign: true, parts: [[union(box(6, 16.4, 28, 7.2, 2), box(16.4, 6, 7.2, 28, 2)), PAPER, 2.4]] },
  minus: { sign: true, parts: [[box(6, 16.4, 28, 7.2, 2), PAPER, 2.4]] },
  left: { sign: true, parts: [[line([[26, 7], [13, 20], [26, 33]], 3.6), PAPER, 2.4]] },
  right: { sign: true, parts: [[line([[14, 7], [27, 20], [14, 33]], 3.6), PAPER, 2.4]] },
  info: { parts: [[circle(20, 20, 16), BLUE, 3], [union(circle(20, 12.4, 2.7), box(17.6, 17.4, 4.8, 13, 1.4)), ['#dcefff', '#ffffff'], 0]], cuts: [union(circle(20, 12.4, 2.7), box(17.6, 17.4, 4.8, 13, 1.4))] },
  user: { parts: [[both(circle(20, 39, 16), (_x, y) => y - 37), BLUE, 4], [circle(20, 13.5, 8.6), ['#5a2c18', '#a86644', '#dca07a', '#f6cba8', '#fff0e0'], 4]], plain: union(both(circle(20, 39, 15), (_x, y) => y - 37), circle(20, 12.5, 8.4)) },
  helmet: { parts: [[polygon([[20, 1], [24, 4], [24, 12], [16, 12], [16, 4]]), RED, 2], [both(union(circle(20, 19, 14), box(6, 19, 28, 17, 4)), cut(box(0, 0, 40, 40, 0), box(17.6, 24, 4.8, 16, 1))), STEEL, 4], [box(9.5, 18.5, 21, 4.6, 1.6), ['#05060a', '#141821'], 0], [box(18.2, 5, 3.6, 14, 1.2), GOLD, 1.4]], cuts: [box(9.5, 18.5, 21, 4.6, 1.6)] },
  armor: { parts: [[polygon([[8, 5], [14, 4], [20, 10], [26, 4], [32, 5], [38, 14], [32, 19], [31, 34], [20, 38], [9, 34], [8, 19], [2, 14]]), STEEL, 4], [polygon([[20, 15], [25, 20], [20, 28], [15, 20]]), GOLD, 2], [box(9.4, 29, 21.2, 3.4, 0.6), WOOD, 1.2]], cuts: [polygon([[20, 15], [25, 20], [20, 28], [15, 20]])] },
  boots: { parts: [[union(box(11, 4, 13, 24, 2), box(11, 22, 24, 12, 5)), WOOD, 4], [box(9.6, 4, 15.8, 6, 2), PAPER, 2], [box(10, 32.4, 26, 3.8, 1.4), ['#120a06', '#2a1a10', '#4a3220'], 1.2], [box(10.6, 18, 13.8, 3.4, 0.8), GOLD, 1.2]], cuts: [box(9, 11.4, 17, 1.8, 0)] },
  ring: { parts: [[rim(circle(20, 25, 12.5), 0, 4), GOLD, 2], [polygon([[14, 3], [26, 3], [30, 9], [20, 18], [10, 9]]), RED, 3]], plain: union(rim(circle(20, 25, 12.5), 0, 4), polygon([[14, 3], [26, 3], [30, 9], [20, 17], [10, 9]])) },
  warning: { parts: [[grow(polygon([[20, 7], [34, 32], [6, 32]]), 3), GOLD, 3], [union(box(17.8, 13, 4.4, 11.5, 1.6), circle(20, 29, 2.6)), ['#2a1404', '#3a1c08'], 0]], cuts: [union(box(17.8, 13, 4.4, 11.5, 1.6), circle(20, 29, 2.6))] },
};

/** color: one color for the whole icon, for signs such as arrows on a button */
export function drawIcon(style: UiKitStyle, icon: UiIcon, size: number, color?: string): Art {
  const a = new Art(size, size, 5);
  const k = size / 40;
  const at = (f: Field): Field => (x, y) => f(x / k, y / k) * k;
  const d = DRAWINGS[icon];
  const flat = style === 'hologram' ? '#dffbff' : style === 'modern' ? '#ffffff' : undefined;
  const ink = style === 'cartoon' ? '#2b1a4a' : '#0a0604';
  if (flat) {
    const shape = d.plain ? at(d.plain) : at(union(...d.parts.map(([f]) => f)));
    const c = color ?? flat;
    a.add({ d: shape, ramp: [c, c], light: 0 });
    if (!d.plain) for (const f of d.cuts ?? []) a.erase(at(f));
    if (style === 'hologram') return new Art(size, size, 5).add({ d: shape, ramp: [c, c], light: 0, alpha: 0, glow: { size: 5, alpha: 0.4, color: color ?? '#3fd6ff' } }).put(a, 0, 0);
    return a;
  }
  for (const [f, own, bevel = 3] of d.parts) {
    const ramp = color ? [color, color] : style === 'cartoon' && d.sign && own !== GREEN ? ['#e8e0ff', '#ffffff'] : own;
    const s = at(f);
    if (style === 'cartoon') {
      if (bevel) a.add({ d: grow(s, Math.max(1.2, 1.8 * k)), ramp: [ink, ink], light: 0 });
      a.add({ d: s, ramp, tone: (x, y) => (x + y > size * 1.02 ? 0.46 : 0.66), light: bevel ? 0.12 : 0, bevel: bevel * k });
    } else if (!bevel || color) a.add({ d: s, ramp, light: 0, shadow: color ? { y: 1, blur: 1.2, alpha: 0.6 } : undefined });
    else a.add({ d: s, ramp, tone: 0.5, bevel: bevel * k, lift: bevel * k * 0.8, light: 0.6, gloss: 0.35, ink: { width: 0.9, color: ink }, shadow: { y: 1.5, blur: 2, alpha: 0.6 } });
  }
  return a;
}
