/** The looks of the UI kit. Every style draws the same parts, so that a screen can change its style and keep its layout. */
import {
  Art, ArtLayer, Field, Ramp, both, cells, chamfer, circle, clamp, corners, cut, fbm, grow, line, noise, notched, pointed, polygon, rim, rough, roundRect, scroll, sides, smooth, union,
} from './uiKitArt';

export type UiLook = 'normal' | 'hover' | 'pressed' | 'selected' | 'disabled';
export const UI_KIT_STYLES = ['stone', 'wood', 'gothic', 'hologram', 'cartoon', 'modern'] as const;
export type UiKitStyle = (typeof UI_KIT_STYLES)[number];

export interface StyleParts {
  panel(w: number, h: number): Art;
  title(w: number, h: number): Art;
  button(w: number, h: number, look: UiLook, second?: boolean): Art;
  /** Frame with the empty track */
  bar(w: number, h: number): Art;
  fill(w: number, h: number, ramp: Ramp): Art;
  /** Room between the edge of a bar and its filling */
  barInset: number;
  slot(size: number, rare?: string, look?: UiLook): Art;
  /** Without a ramp it is the red one for closing */
  round(size: number, look?: UiLook, ramp?: Ramp): Art;
  /** Small box for tooltips and messages */
  tip(w: number, h: number): Art;
  /** Color of what is switched on or filled */
  main: string;
  text: { title: string; button: string; body: string; outline: string; off: string };
}

const GOLD: Ramp = ['#231004', '#5e320c', '#ab6d1b', '#e2ad43', '#fff1b8'];
const STEEL: Ramp = ['#0b0d12', '#2a2f39', '#5b6472', '#98a3b1', '#eef4fa'];
const IRON: Ramp = ['#08080b', '#1d1f26', '#434651', '#767a88', '#c6cad6'];
const STONE: Ramp = ['#0e1116', '#2b313b', '#515a67', '#7d8794', '#b9c2cb'];
const NIGHT: Ramp = ['#06080c', '#10151d', '#1c242f', '#2c3643', '#465363'];
const WOOD: Ramp = ['#1d0d05', '#4a260f', '#7d4a21', '#b0763a', '#e2b271'];
const DARKWOOD: Ramp = ['#120703', '#2e160a', '#512c14', '#7a4a24', '#a97643'];
const PAPER: Ramp = ['#6b421c', '#a8793f', '#d6b176', '#eed7a4', '#fbf0cf'];

const LOOKS: Record<UiLook, Parameters<Art['adjust']>[0]> = {
  normal: {}, selected: { light: 1.06 }, hover: { light: 1.2 }, pressed: { light: 0.74 }, disabled: { light: 0.62, color: 0.12 },
};

const stoneBump = (size = 1, seed = 3) => (x: number, y: number) => {
  const c = cells(x / (52 * size) + fbm(x / 18, y / 18, seed + 5, 2) * 0.35, y / (40 * size), seed);
  return fbm(x / 13, y / 13, seed) * 4.5 + fbm(x / 3, y / 3, seed + 2, 2) * 0.9 - (1 - smooth(0, 0.035, c.edge)) * 1.5;
};
const stoneTone = (base: number, seed = 3) => (x: number, y: number) => base + (fbm(x / 34, y / 26, seed + 8, 3) - 0.5) * 0.42;
const grain = (x: number, y: number, seed: number) => {
  const bend = (fbm(x / 90, y / 34, seed + 3, 2) - 0.5) * 26;
  return fbm(x / 58, (y + bend) / 2.4, seed, 3);
};
const planks = (step: number, seed = 5) => {
  const at = (y: number) => {
    const row = Math.floor(y / step);
    return { row, gap: Math.min(y - row * step, (row + 1) * step - y) };
  };
  return {
    bump: (x: number, y: number) => grain(x, y, seed + at(y).row) * 2.6 - (1 - smooth(0, 2.2, at(y).gap)) * 2.6,
    tone: (base: number) => (x: number, y: number) => base + (noise(at(y).row * 7.3, 2.5, seed) - 0.5) * 0.2 + (grain(x, y, seed + at(y).row) - 0.5) * 0.55 - (1 - smooth(0, 1.6, at(y).gap)) * 0.4,
  };
};
const hammered = (x: number, y: number) => cells(x / 7, y / 7, 4).near * 1.1 + fbm(x / 3, y / 3, 6, 2) * 0.5;
const down = (h: number, a: number, b: number) => (_x: number, y: number) => a + (b - a) * clamp(y / h);

const metal = (d: Field, ramp: Ramp = GOLD, more: Partial<ArtLayer> = {}): ArtLayer => ({
  d, ramp, tone: 0.46, bevel: 2, shape: 'round', light: 0.62, gloss: 0.55, sharp: 18, ink: { width: 0.7, color: '#120803', alpha: 0.75 }, shadow: { y: 1.2, blur: 1.8, alpha: 0.6 }, ...more,
});
const gem = (art: Art, x: number, y: number, r: number, ramp: Ramp, setting: Ramp = GOLD) => {
  art.add(metal(circle(x, y, r + 2), setting, { bevel: 2 }));
  art.add({ d: circle(x, y, r), ramp, tone: (px, py) => 0.42 + clamp((py - y) / r, -1, 1) * 0.22, bevel: r * 0.8, lift: r * 0.55, light: 0.35, gloss: 0.9, sharp: 40, ink: { width: 0.7, color: ramp[0] } });
};
const diamond = (x: number, y: number, a: number, b = a): Field => polygon([[x, y - b], [x + a, y], [x, y + b], [x - a, y]]);
const RED: Ramp = ['#2a0208', '#7c0a1c', '#c81f30', '#f25b50', '#ffd0b8'];
const BLUE: Ramp = ['#030f2c', '#0c357a', '#1f6cc8', '#4faaf4', '#d2f0ff'];

/** A leafy corner in a metal, for the top left; the others are its mirror pictures */
const curls = (at: number, size: number): Field => {
  const a = line(scroll(at, at, 0.02, size * 1.9, 1.5, 2.6), size * 0.075, size * 0.03);
  const leaf = line(scroll(at + size * 0.32, at + size * 0.05, 0.75, size * 0.75, -1.6, 1.7), size * 0.06, size * 0.018);
  const half = union(a, leaf);
  return (x, y) => Math.min(half(x, y), half(y, x));
};

// ---------------------------------------------------------------- stone and gold
const stone: StyleParts = {
  main: '#2f7cc8',
  barInset: 5,
  text: { title: '#ffe7a6', button: '#fff3cf', body: '#cfd6dd', outline: '#1a0d04', off: '#8f959c' },
  panel(w, h) {
    const a = new Art(w, h, 18);
    const body = rough(chamfer(0, 0, w, h, 12), 0.9, 9);
    a.add({ d: body, ramp: STONE, tone: stoneTone(0.48), bump: stoneBump(), bevel: 5, lift: 5, shape: 'chisel', light: 0.6, ink: { width: 1.2, color: '#07090c' }, shadow: { y: 6, blur: 11, alpha: 0.6 } });
    const well = chamfer(17, 17, w - 34, h - 34, 8);
    a.add({ d: well, ramp: NIGHT, tone: stoneTone(0.42, 9), bump: (x, y) => stoneBump(1.5, 9)(x, y) * 0.45, light: 0.5, inset: { y: 4, blur: 15, alpha: 0.75 } });
    a.add(metal(rim(well, -3.6, 3.6)));
    const plate = corners(w, h, cut(polygon([[-3, 9], [9, -3], [50, -3], [42, 7], [22, 12], [12, 22], [7, 42], [-3, 50]]), circle(33, 33, 13)));
    a.add(metal(plate, GOLD, { bevel: 3, lift: 2.4, bump: (x, y) => fbm(x / 3, y / 3, 8, 2) * 0.7 }));
    for (const [x, y] of [[12.5, 12.5], [w - 12.5, 12.5], [12.5, h - 12.5], [w - 12.5, h - 12.5]]) gem(a, x, y, 4.6, RED);
    return a;
  },
  title(w, h) {
    const a = new Art(w, h, 18);
    const plate = pointed(0, 0, w, h, h * 0.42);
    a.add(metal(plate, GOLD, { bevel: 3.5, lift: 3, shadow: { y: 4, blur: 6, alpha: 0.65 } }));
    const inner = grow(plate, -5);
    a.add({ d: inner, ramp: ['#17040a', '#3c0a16', '#6d1424', '#a32a34', '#d8604f'], tone: down(h, 0.5, 0.26), bump: (x, y) => fbm(x / 4, y / 4, 3, 2) * 0.5, inset: { y: 2, blur: 6, alpha: 0.6 }, ink: { width: 0.8, color: '#120204' } });
    a.add(metal(sides(w, diamond(h * 0.52, h / 2, 4.5, 4.5)), GOLD));
    return a;
  },
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const edge = chamfer(0, 0, w, h, 9);
    const heart: Ramp = second ? ['#0c1015', '#232b35', '#3d4855', '#647280', '#a2afba'] : ['#04142c', '#0c3160', '#1c5796', '#3f8cc8', '#a5dcf4'];
    a.add(metal(edge, GOLD, { bevel: 3.4, lift: 3, shadow: { y: 4, blur: 5, alpha: 0.6 }, glow: look === 'hover' || look === 'selected' ? { size: 14, alpha: 0.75, color: '#ffcf5e' } : undefined }));
    a.add({ d: grow(edge, -4.5), ramp: heart, tone: down(h, 0.64, 0.3), bump: (x, y) => stoneBump(0.8, 12)(x, y) * 0.32, bevel: 3, shape: 'soft', lift: 2, light: 0.45, inset: { y: look === 'pressed' ? 4 : 0, blur: look === 'pressed' ? 9 : 4, alpha: look === 'pressed' ? 0.75 : 0.4 }, ink: { width: 1, color: '#140a03' } });
    a.add(metal(sides(w, diamond(4, h / 2, 6, 8)), GOLD, { bevel: 3, lift: 3 }));
    return a.adjust(LOOKS[look]);
  },
  bar(w, h) {
    const a = new Art(w, h, 14);
    const edge = chamfer(0, 0, w, h, 6);
    a.add(metal(edge, GOLD, { bevel: 2.5, shadow: { y: 3, blur: 4, alpha: 0.6 } }));
    a.add({ d: chamfer(4, 4, w - 8, h - 8, 4), ramp: NIGHT, tone: 0.2, inset: { y: 3, blur: 5, alpha: 0.8 } });
    return a;
  },
  fill: (w, h, ramp) => new Art(w, h, 6).add({ d: chamfer(0, 0, w, h, 3), ramp, tone: down(h, 0.52, 0.24), bump: (x, y) => fbm(x / 12, y / 5, 4, 3) * 1.3, bevel: 2.5, light: 0.4, gloss: 0.18, sharp: 14 }),
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    const edge = chamfer(0, 0, s, s, 7);
    a.add({ d: edge, ramp: STONE, tone: 0.5, bump: stoneBump(0.7, 21), bevel: 3, shape: 'chisel', ink: { width: 1, color: '#07090c' }, shadow: { y: 3, blur: 4, alpha: 0.55 }, glow: rare ? { size: 10, alpha: 0.6, color: rare } : undefined });
    const well = chamfer(6, 6, s - 12, s - 12, 4);
    a.add({ d: well, ramp: rare ? ['#05070a', '#10151d', rare, rare, '#ffffff'] : NIGHT, tone: rare ? (x, y) => 0.1 + 0.28 * clamp(1 - Math.hypot(x - s / 2, y - s / 2) / (s * 0.5)) : 0.3, inset: { y: 3, blur: 7, alpha: 0.75 } });
    a.add(metal(rim(well, -2, 2), rare ? ['#0a0a0a', rare, rare, '#ffffff', '#ffffff'] : GOLD, { bevel: 1, light: 0.4 }));
    return a.adjust(LOOKS[look]);
  },
  round(s, look = 'normal', ramp) {
    const a = new Art(s, s, 12);
    a.add(metal(circle(s / 2, s / 2, s / 2), GOLD, { bevel: 4, lift: 3.4, shadow: { y: 3, blur: 4, alpha: 0.6 } }));
    a.add({ d: circle(s / 2, s / 2, s / 2 - 5), ramp: ramp ?? RED, tone: down(s, 0.46, 0.2), bevel: 6, lift: 3, gloss: 0.3, inset: { blur: 3, alpha: 0.5 }, ink: { width: 0.8, color: '#160205' } });
    return a.adjust(LOOKS[look]);
  },
  tip(w, h) {
    const a = new Art(w, h, 14);
    const body = chamfer(0, 0, w, h, 8);
    a.add({ d: body, ramp: NIGHT, tone: stoneTone(0.4, 9), bump: (x, y) => stoneBump(1.2, 9)(x, y) * 0.4, light: 0.5, inset: { blur: 12, alpha: 0.6 }, shadow: { y: 4, blur: 7, alpha: 0.6 } });
    return a.add(metal(rim(body, 0, 3.4), GOLD, { shadow: undefined }));
  },
};

// ---------------------------------------------------------------- wood and parchment
const nail = (a: Art, x: number, y: number, r = 3.4) => a.add(metal(circle(x, y, r), IRON, { tone: 0.5, bevel: r, lift: r * 0.8 }));
const wood: StyleParts = {
  main: '#7fae35',
  barInset: 6,
  text: { title: '#fff0c4', button: '#fff2d0', body: '#54331a', outline: '#2a1206', off: '#b3a48f' },
  panel(w, h) {
    const a = new Art(w, h, 18);
    const p = planks(26);
    a.add({ d: rough(roundRect(0, 0, w, h, 9), 1.5, 12, 4), ramp: WOOD, tone: p.tone(0.46), bump: p.bump, bevel: 5, lift: 4, light: 0.6, ink: { width: 1.4, color: '#1a0a03' }, shadow: { y: 6, blur: 10, alpha: 0.5 } });
    const sheet = rough(roundRect(17, 17, w - 34, h - 34, 4), 2.4, 9, 11);
    a.add({ d: sheet, ramp: PAPER, tone: (x, y, d) => 0.8 + (fbm(x / 46, y / 38, 2) - 0.5) * 0.5 + (noise(x / 1.6, y / 1.6, 4) - 0.5) * 0.05 - smooth(-20, 0, d) * 0.42, bump: (x, y) => fbm(x / 26, y / 26, 7, 3) * 5, bevel: 1, light: 0.28, ink: { width: 1, color: '#5a3212', alpha: 0.7 }, shadow: { y: 3, blur: 4, alpha: 0.65 } });
    const strap = corners(w, h, polygon([[-3, -3], [42, -3], [48, 5], [42, 13], [16, 13], [13, 16], [13, 42], [5, 48], [-3, 42]]));
    a.add(metal(strap, IRON, { tone: 0.42, bevel: 2.4, bump: hammered, gloss: 0.3 }));
    for (const [x, y] of [[5, 5], [35, 5], [5, 35]]) for (const [u, v] of [[x, y], [w - x, y], [x, h - y], [w - x, h - y]]) nail(a, u, v, 2.7);
    return a;
  },
  title(w, h) {
    const a = new Art(w, h, 18);
    const cloth: Ramp = ['#2b0705', '#6a1510', '#a82c1c', '#d65634', '#f6a06c'];
    const tail = polygon([[-12, 9], [34, 9], [34, h + 8], [-12, h + 8], [2, h / 2 + 8]]);
    a.add({ d: sides(w, tail), ramp: cloth, tone: 0.26, bevel: 1.5, bump: (x) => Math.sin(x / 5) * 1.2, ink: { width: 1.2, color: '#200403' }, shadow: { y: 3, blur: 4, alpha: 0.5 } });
    const front = roundRect(16, 0, w - 32, h, 3);
    a.add({ d: front, ramp: cloth, tone: down(h, 0.6, 0.42), bump: (x, y) => noise(x / 1.3, y / 1.3, 3) * 0.5 + Math.sin(x / 26 + 1) * 2.4, bevel: 2, ink: { width: 1.2, color: '#200403' }, shadow: { y: 3, blur: 5, alpha: 0.6 } });
    a.add({ d: both(front, (_x, y) => Math.abs(Math.abs(y - h / 2) - h / 2 + 5.5) - 0.9), ramp: GOLD, tone: 0.72, bevel: 0.8, light: 0.3 });
    return a;
  },
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const edge = rough(roundRect(0, 0, w, h, 8), 1, 10, 8);
    a.add({ d: edge, ramp: DARKWOOD, tone: 0.42, bump: (x, y) => grain(x, y, 31) * 2, bevel: 4, lift: 3.4, ink: { width: 1.3, color: '#160803' }, shadow: { y: 4, blur: 4, alpha: 0.55 }, glow: look === 'hover' || look === 'selected' ? { size: 13, alpha: 0.75, color: '#ffc65c' } : undefined });
    const green: Ramp = ['#142207', '#335012', '#5f8a22', '#95ba42', '#d9ea90'];
    a.add({ d: rough(roundRect(6, 6, w - 12, h - 12, 4), 0.7, 8, 9), ramp: second ? WOOD : green, tone: (x, y) => 0.68 - (y / h) * 0.3 + (grain(x, y, 40) - 0.5) * 0.6, bump: (x, y) => grain(x, y, 40) * 2.6, bevel: 3, light: 0.5, ink: { width: 1, color: '#1c0d04' }, inset: look === 'pressed' ? { y: 4, blur: 9, alpha: 0.7 } : undefined });
    for (const x of [13, w - 13]) nail(a, x, h / 2, 3);
    return a.adjust(LOOKS[look]);
  },
  bar(w, h) {
    const a = new Art(w, h, 14);
    a.add({ d: rough(roundRect(0, 0, w, h, 8), 0.8, 9, 2), ramp: WOOD, tone: 0.44, bump: (x, y) => grain(x, y, 17) * 2.4, bevel: 3.5, lift: 3, ink: { width: 1.2, color: '#1a0a03' }, shadow: { y: 3, blur: 4, alpha: 0.5 } });
    a.add({ d: roundRect(5, 5, w - 10, h - 10, 4), ramp: DARKWOOD, tone: 0.12, inset: { y: 3, blur: 5, alpha: 0.7 }, ink: { width: 0.8, color: '#140702' } });
    return a;
  },
  fill: (w, h, ramp) => new Art(w, h, 6).add({ d: roundRect(0, 0, w, h, 3.5), ramp, tone: (x, y) => 0.56 - (y / h) * 0.28 + (fbm(x / 20, y / 3, 6) - 0.5) * 0.25, bevel: 2, light: 0.4 }),
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    a.add({ d: rough(roundRect(0, 0, s, s, 7), 1, 9, 13), ramp: WOOD, tone: 0.44, bump: (x, y) => grain(x, y, 51) * 2.4, bevel: 3, ink: { width: 1.2, color: '#1a0a03' }, shadow: { y: 2.5, blur: 3, alpha: 0.5 }, glow: rare ? { size: 9, alpha: 0.75, color: rare } : undefined });
    const well = roundRect(6, 6, s - 12, s - 12, 4);
    a.add({ d: well, ramp: DARKWOOD, tone: (x, y) => 0.3 + (grain(x, y, 60) - 0.5) * 0.4, inset: { y: 3, blur: 7, alpha: 0.65 }, ink: { width: rare ? 1.8 : 0.8, color: rare ?? '#140702' } });
    return a.adjust(LOOKS[look]);
  },
  round(s, look = 'normal', ramp) {
    const a = new Art(s, s, 12);
    a.add({ d: rough(circle(s / 2, s / 2, s / 2), 0.8, 8), ramp: WOOD, tone: 0.42, bump: (x, y) => grain(x, y, 71) * 2.4, bevel: 4, ink: { width: 1.2, color: '#1a0a03' }, shadow: { y: 3, blur: 3, alpha: 0.5 } });
    a.add({ d: circle(s / 2, s / 2, s / 2 - 5.5), ramp: ramp ?? ['#2b0705', '#7a1a12', '#b93422', '#e2673f', '#ffb98a'], tone: down(s, 0.6, 0.36), bevel: 3, ink: { width: 1, color: '#200403' } });
    return a.adjust(LOOKS[look]);
  },
  tip(w, h) {
    const a = new Art(w, h, 14);
    a.add({ d: rough(roundRect(0, 0, w, h, 6), 1, 10, 4), ramp: DARKWOOD, tone: 0.42, bump: (x, y) => grain(x, y, 81) * 2.2, bevel: 3.5, ink: { width: 1.2, color: '#160803' }, shadow: { y: 4, blur: 6, alpha: 0.5 } });
    return a.add({ d: rough(roundRect(6, 6, w - 12, h - 12, 3), 1.2, 8, 6), ramp: PAPER, tone: (x, y, d) => 0.8 + (fbm(x / 40, y / 30, 12) - 0.5) * 0.45 - smooth(-12, 0, d) * 0.35, bump: (x, y) => fbm(x / 22, y / 22, 7, 3) * 3, light: 0.28, ink: { width: 0.9, color: '#5a3212', alpha: 0.8 } });
  },
};

// ---------------------------------------------------------------- gothic iron
const spikes = (w: number, h: number): Field => corners(w, h, union(
  polygon([[-15, -15], [16, -3], [9, 9], [-3, 16]]),
  line([[8, 3], [34, 2.6], [56, -4]], 4, 0.3), line([[3, 8], [2.6, 34], [-4, 56]], 4, 0.3),
));
const rust = (x: number, y: number) => 0.4 + (fbm(x / 22, y / 22, 14) - 0.5) * 0.5;
const gothic: StyleParts = {
  main: '#b32630',
  barInset: 5,
  text: { title: '#e9d9c8', button: '#eadfd4', body: '#a9a0a0', outline: '#000000', off: '#77757a' },
  panel(w, h) {
    const a = new Art(w, h, 20);
    a.add({ d: notched(0, 0, w, h, 9), ramp: IRON, tone: rust, bump: hammered, bevel: 5, lift: 4.4, light: 0.62, gloss: 0.22, ink: { width: 1.2, color: '#000000' }, shadow: { y: 5, blur: 13, alpha: 0.75 } });
    const well = notched(10, 10, w - 20, h - 20, 13);
    a.add({ d: well, ramp: ['#030304', '#0c0a0e', '#1a1318', '#2e1a20', '#4b2229'], tone: (x, y) => 0.36 + (fbm(x / 60, y / 80, 31) - 0.5) * 0.7, bump: (x, y) => fbm(x / 7, y / 7, 33) * 1.8, light: 0.4, inset: { blur: 32, alpha: 0.9 } });
    a.add(metal(rim(well, 6, 1.4), ['#120406', '#4c0f16', '#8d1c25', '#c8433c', '#f0a080'], { bevel: 0.7, gloss: 0.1, shadow: undefined, ink: undefined }));
    a.add(metal(spikes(w, h), STEEL, { tone: 0.36, bevel: 5, lift: 4, shape: 'chisel', bump: (x, y) => fbm(x / 4, y / 4, 9, 2) * 0.8 }));
    a.add(metal(corners(w, h, line(scroll(18, 18, 0.12, 62, 1.3, 2.5), 2.1, 0.5)), STEEL, { tone: 0.34, bevel: 1.6 }));
    a.add(metal(corners(w, h, line(scroll(18, 18, Math.PI / 2 - 0.12, 62, -1.3, 2.5), 2.1, 0.5)), STEEL, { tone: 0.34, bevel: 1.6 }));
    return a;
  },
  title(w, h) {
    const a = new Art(w, h, 20);
    const wing = sides(w, union(line([[30, h * 0.5], [10, h * 0.42], [-14, h * 0.1]], 6, 0.3), line([[30, h * 0.5], [8, h * 0.66], [-12, h * 0.95]], 5, 0.3)));
    a.add(metal(wing, STEEL, { tone: 0.34, bevel: 4, shape: 'chisel' }));
    const plate = pointed(14, 0, w - 28, h, 15);
    a.add({ d: plate, ramp: IRON, tone: rust, bump: hammered, bevel: 4, lift: 3.6, gloss: 0.25, ink: { width: 1, color: '#000000' }, shadow: { y: 4, blur: 7, alpha: 0.75 } });
    a.add({ d: grow(plate, -5), ramp: ['#060203', '#1e0508', '#430b11', '#6f1a1c', '#a84034'], tone: down(h, 0.46, 0.14), inset: { y: 2, blur: 7, alpha: 0.7 } });
    a.add(metal(union(diamond(w / 2, 0, 9, 7), diamond(w / 2, h, 7, 5)), STEEL, { tone: 0.4, bevel: 4, shape: 'chisel' }));
    gem(a, w / 2, 0, 2.6, RED, STEEL);
    return a;
  },
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const edge = pointed(0, 0, w, h, 11);
    const lit = look === 'hover' || look === 'selected';
    a.add({ d: edge, ramp: IRON, tone: rust, bump: hammered, bevel: 3.6, lift: 3.4, gloss: 0.28, ink: { width: 1, color: '#000000' }, shadow: { y: 4, blur: 6, alpha: 0.7 }, glow: lit ? { size: 16, alpha: 0.8, color: '#e02a2a' } : undefined });
    a.add({ d: grow(edge, -5), ramp: second ? IRON : ['#0a0203', '#33060b', '#6b1018', '#a32626', '#e0664c'], tone: (x, y) => (second ? 0.3 : 0.52) - (y / h) * 0.3 + (fbm(x / 14, y / 9, 41) - 0.5) * 0.4, bump: (x, y) => fbm(x / 5, y / 5, 43) * 1.6, inset: { y: look === 'pressed' ? 4 : 1, blur: 9, alpha: 0.75 }, ink: { width: 0.8, color: '#000000' } });
    a.add(metal(sides(w, line([[2, h / 2], [16, h / 2], [30, h / 2]], 3.4, 0.4)), STEEL, { tone: 0.44, bevel: 2.4, shape: 'chisel' }));
    return a.adjust(LOOKS[look]);
  },
  bar(w, h) {
    const a = new Art(w, h, 18);
    a.add(metal(sides(w, polygon([[-14, h / 2], [8, h * 0.16], [8, h * 0.84]])), STEEL, { tone: 0.36, bevel: 5, shape: 'chisel' }));
    a.add({ d: roundRect(0, 0, w, h, 2), ramp: IRON, tone: rust, bump: hammered, bevel: 3, gloss: 0.25, ink: { width: 1, color: '#000000' }, shadow: { y: 3, blur: 5, alpha: 0.7 } });
    a.add({ d: roundRect(4, 4, w - 8, h - 8, 1), ramp: IRON, tone: 0.06, inset: { y: 3, blur: 5, alpha: 0.8 } });
    return a;
  },
  fill: (w, h, ramp) => new Art(w, h, 6).add({ d: roundRect(0, 0, w, h, 1), ramp, tone: (x, y) => 0.44 - Math.abs(y / h - 0.35) * 0.45 + (fbm(x / 18, y / 6, 47) - 0.5) * 0.5, bevel: 1.5, light: 0.4 }),
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    a.add({ d: notched(0, 0, s, s, 5), ramp: IRON, tone: rust, bump: hammered, bevel: 3, lift: 2.6, gloss: 0.22, ink: { width: 1, color: '#000000' }, shadow: { y: 3, blur: 5, alpha: 0.7 }, glow: rare ? { size: 9, alpha: 0.6, color: rare } : undefined });
    const well = notched(6, 6, s - 12, s - 12, 5);
    a.add({ d: well, ramp: ['#020203', '#0c0a0e', rare ?? '#1c161b', rare ?? '#33272d', '#ffffff'], tone: (x, y) => 0.12 + 0.24 * clamp(1 - Math.hypot(x - s / 2, y - s / 2) / (s * 0.5)), inset: { blur: 8, alpha: 0.7 }, ink: rare ? { width: 1.2, color: rare, alpha: 0.85 } : undefined });
    return a.adjust(LOOKS[look]);
  },
  round(s, look = 'normal', ramp) {
    const a = new Art(s, s, 14);
    const c = s / 2;
    a.add(metal(union(diamond(c, c, c + 7, 6), diamond(c, c, 6, c + 7)), STEEL, { tone: 0.36, bevel: 4, shape: 'chisel' }));
    a.add({ d: circle(c, c, c - 1), ramp: IRON, tone: rust, bump: hammered, bevel: 4, gloss: 0.25, ink: { width: 1, color: '#000000' }, shadow: { y: 3, blur: 4, alpha: 0.7 } });
    a.add({ d: circle(c, c, c - 6), ramp: ramp ?? ['#060203', '#2a0509', '#5a0e15', '#93211f', '#d0523f'], tone: down(s, 0.5, 0.2), inset: { blur: 6, alpha: 0.7 } });
    return a.adjust(LOOKS[look]);
  },
  tip(w, h) {
    const a = new Art(w, h, 14);
    a.add({ d: notched(0, 0, w, h, 6), ramp: IRON, tone: rust, bump: hammered, bevel: 3, gloss: 0.22, ink: { width: 1, color: '#000000' }, shadow: { y: 4, blur: 9, alpha: 0.75 } });
    const well = notched(5, 5, w - 10, h - 10, 7);
    a.add({ d: well, ramp: ['#030304', '#0c0a0e', '#1a1318', '#2e1a20', '#4b2229'], tone: (x, y) => 0.36 + (fbm(x / 50, y / 50, 31) - 0.5) * 0.6, inset: { blur: 16, alpha: 0.85 } });
    return a.add({ d: rim(well, 4, 1), ramp: ['#8d1c25', '#8d1c25'], light: 0, alpha: 0.8 });
  },
};

// ---------------------------------------------------------------- hologram
const CYAN: Ramp = ['#04202e', '#0b5f7c', '#22b8dc', '#7ff0ff', '#ffffff'];
const glass = (d: Field, h: number, more: Partial<ArtLayer> = {}): ArtLayer => ({
  d, ramp: ['#020910', '#06202f', '#0d4a63', '#1f8eb0', '#8df2ff'], tone: (x, y, e) => 0.3 - (y / h) * 0.13 + 0.2 * smooth(-26, 0, e) + (((y % 3) + 3) % 3 < 1 ? 0.035 : 0), alpha: 0.86, light: 0, ...more,
});
const wire = (d: Field, color = '#5fe6ff', width = 1.3, size = 9): ArtLayer => ({ d: rim(d, 0, width), ramp: [color, color], light: 0, glow: { size, alpha: 0.55, color } });
const hologram: StyleParts = {
  main: '#22b8dc',
  barInset: 5,
  text: { title: '#e6fcff', button: '#e8fdff', body: '#93cfdf', outline: '', off: '#5e7c88' },
  panel(w, h) {
    const a = new Art(w, h, 18);
    const body = chamfer(0, 0, w, h, [22, 6, 22, 6]);
    a.add(glass(body, h, { glow: { size: 16, alpha: 0.35, color: '#1fb6e0' } }));
    a.add({ d: both(grow(body, -9), (x, y) => Math.min(Math.abs(((x % 22) + 22) % 22 - 11), Math.abs(((y % 22) + 22) % 22 - 11)) - 0.3), ramp: ['#5fe6ff', '#5fe6ff'], light: 0, alpha: (x, y) => 0.2 * clamp(1 - Math.hypot(x - w * 0.8, y - h * 0.9) / (w * 0.6)) });
    a.add(wire(body, '#3fcdea', 1.1, 8));
    const thick = both(rim(body, -1, 4), union(roundRect(-6, -6, 74, 52, 0), roundRect(w - 68, h - 46, 74, 52, 0)));
    a.add({ d: thick, ramp: CYAN, tone: 0.72, light: 0, glow: { size: 11, alpha: 0.65, color: '#33d6ff' } });
    a.add({ d: union(...[0, 1, 2, 3].map((i) => polygon([[w - 62 + i * 11, 9], [w - 56 + i * 11, 9], [w - 60 + i * 11, 14], [w - 66 + i * 11, 14]]))), ramp: ['#ffb547', '#ffb547'], light: 0, glow: { size: 6, alpha: 0.4, color: '#ffa62b' } });
    return a;
  },
  title(w, h) {
    const a = new Art(w, h, 18);
    const plate = polygon([[12, 0], [w, 0], [w - 12, h], [0, h]]);
    a.add({ d: plate, ramp: ['#04202e', '#0a4a63', '#1488ac', '#35c8ea', '#a8f6ff'], tone: (x) => 0.62 - (x / w) * 0.46, light: 0, alpha: 0.95, glow: { size: 12, alpha: 0.5, color: '#1fb6e0' } });
    a.add(wire(plate, '#7ff0ff', 1.2, 6));
    a.add({ d: polygon([[20, 5], [25, 5], [17, h - 5], [12, h - 5]]), ramp: ['#ffb547', '#ffb547'], light: 0, glow: { size: 6, alpha: 0.5, color: '#ffa62b' } });
    return a;
  },
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const edge = chamfer(0, 0, w, h, [12, 0, 12, 0]);
    const lit = look === 'hover' || look === 'selected';
    a.add({ d: edge, ramp: second ? ['#020a10', '#07202d', '#0c3c50', '#166a86', '#3fb8d6'] : ['#04202e', '#08536e', '#1192b8', '#3ad0ef', '#c4faff'], tone: (_x, y, d) => (second ? 0.22 : 0.4) + (lit ? 0.16 : 0) + 0.2 * smooth(-9, 0, d) - (y / h) * 0.16 - (look === 'pressed' ? 0.16 : 0), light: 0, alpha: 0.94, glow: { size: lit ? 17 : 9, alpha: lit ? 0.8 : 0.32, color: '#1fc4f0' } });
    a.add(wire(edge, look === 'disabled' ? '#5b7680' : '#8df4ff', lit ? 1.8 : 1.2, 5));
    a.add({ d: union(polygon([[-3, 15], [2.5, 12], [2.5, h - 4], [-3, h - 4]]), polygon([[w - 2.5, 4], [w + 3, 4], [w + 3, h - 15], [w - 2.5, h - 12]])), ramp: CYAN, tone: 0.75, light: 0 });
    return a.adjust(look === 'hover' ? {} : LOOKS[look]);
  },
  bar(w, h) {
    const a = new Art(w, h, 14);
    const edge = polygon([[8, 0], [w, 0], [w - 8, h], [0, h]]);
    a.add(glass(edge, h, { tone: 0.12 }));
    a.add(wire(edge, '#3fcdea', 1.2, 7));
    return a;
  },
  fill(w, h, ramp) {
    const edge = polygon([[6, 0], [w, 0], [w - 6, h], [0, h]]);
    // cut into cells
    const gaps: Field = (x, y) => 0.8 - Math.abs(((((x + (y * 6) / h) % 13) + 13) % 13) - 6.5);
    return new Art(w, h, 12).add({ d: both(edge, (x, y) => -Math.abs(gaps(x, y) - 0.8) + 0.8), ramp, tone: (_x, y) => 0.72 - Math.abs(y / h - 0.4) * 0.35, light: 0, glow: { size: 8, alpha: 0.45, color: ramp[2] } });
  },
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    const edge = chamfer(0, 0, s, s, [10, 0, 10, 0]);
    a.add(glass(edge, s, { glow: rare ? { size: 10, alpha: 0.55, color: rare } : undefined, ...(rare ? { ramp: ['#020910', '#06202f', rare, rare, '#ffffff'] } : {}), tone: (_x, y) => (rare ? 0.12 + (y / s) * 0.24 : 0.2) }));
    a.add(wire(edge, rare ?? '#2f9db6', 1.2, rare ? 6 : 2));
    return a.adjust(LOOKS[look]);
  },
  round(s, look = 'normal', ramp) {
    const a = new Art(s, s, 12);
    const edge = chamfer(0, 0, s, s, s * 0.29);
    a.add(glass(edge, s, { ramp: ramp ?? ['#160507', '#3a0c12', '#7d1d28', '#c93c45', '#ff9c94'], tone: 0.42, alpha: ramp ? 1 : 0.86 }));
    a.add(wire(edge, ramp ? ramp[3] : '#ff6d6d', 1.4, 7));
    return a.adjust(LOOKS[look]);
  },
  tip(w, h) {
    const edge = chamfer(0, 0, w, h, [10, 0, 10, 0]);
    return new Art(w, h, 14).add(glass(edge, h, { alpha: 0.94, glow: { size: 11, alpha: 0.35, color: '#1fb6e0' } })).add(wire(edge, '#3fcdea', 1.2, 6)).add({ d: polygon([[0, 14], [3, 11], [3, h - 14], [0, h - 11]]), ramp: CYAN, tone: 0.75, light: 0 });
  },
};

// ---------------------------------------------------------------- cartoon
const candy = (a: Art, d: Field, low: Field, ramp: Ramp, h: number, lit = false, dark = '#2b1a4a') => {
  a.add({ d: grow(low, 3), ramp: [dark, dark], light: 0, shadow: { y: 4, blur: 3, alpha: 0.28, color: '#1a0f3a' }, glow: lit ? { size: 14, alpha: 0.8, color: '#fff2a0' } : undefined });
  a.add({ d: low, ramp, tone: 0.16, light: 0 });
  a.add({ d, ramp, tone: (_x, y) => 0.66 - 0.2 * smooth(0, h, y), bevel: 5, lift: 2.6, shape: 'soft', light: 0.35 });
};
const LEAF: Ramp = ['#0e6b34', '#1f9c48', '#4cc95c', '#8bea72', '#e2ffb8'];
const cartoon: StyleParts = {
  main: '#4cc95c',
  barInset: 6,
  text: { title: '#ffffff', button: '#ffffff', body: '#6a4a8a', outline: '#2b1a4a', off: '#e6e2ee' },
  panel(w, h) {
    const a = new Art(w, h, 18);
    const violet: Ramp = ['#33207a', '#4d34ab', '#7050dc', '#9c80ff', '#d9ccff'];
    candy(a, roundRect(0, 0, w, h - 7, 26), roundRect(0, 0, w, h, 26), violet, h);
    a.add({ d: both(rim(roundRect(0, 0, w, h - 7, 26), 3.5, 3), (_x, y) => y - 22), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: 0.5 });
    const well = roundRect(14, 14, w - 28, h - 36, 17);
    a.add({ d: grow(well, 2.5), ramp: ['#33207a', '#33207a'], light: 0, alpha: 0.75 });
    a.add({ d: well, ramp: ['#d9b98c', '#f3dcb2', '#fdf0d0', '#fffaea'], tone: down(h, 0.85, 0.62), light: 0, inset: { y: 5, blur: 1, alpha: 0.16, color: '#8a5a2a' } });
    a.add({ d: both(grow(well, -6), (x, y) => Math.hypot((((x + (Math.floor(y / 22) % 2) * 22) % 44) + 44) % 44 - 22, ((y % 22) + 22) % 22 - 11) - 3.4), ramp: ['#e9c792', '#e9c792'], light: 0, alpha: 0.32 });
    return a;
  },
  title(w, h) {
    const a = new Art(w, h, 18);
    const sun: Ramp = ['#a84a08', '#e07a12', '#ffa92a', '#ffd25a', '#fff6c0'];
    const tail = sides(w, polygon([[-10, 11], [30, 11], [30, h + 9], [-10, h + 9], [1, h / 2 + 10]]));
    a.add({ d: grow(tail, 3), ramp: ['#2b1a4a', '#2b1a4a'], light: 0 });
    a.add({ d: tail, ramp: sun, tone: 0.18, light: 0 });
    candy(a, roundRect(14, 0, w - 28, h - 5, 13), roundRect(14, 0, w - 28, h, 13), sun, h);
    a.add({ d: roundRect(24, 4, w - 48, 6, 3), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: 0.6 });
    return a;
  },
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const ramp: Ramp = second ? ['#1450a8', '#2475dc', '#3fa2ff', '#7fcbff', '#dcf4ff'] : LEAF;
    // Pressed, the button sinks by 3 pixels (its state moves it) onto a shorter lip.
    const low = look === 'pressed' ? 3 : 0;
    const face = roundRect(0, 0, w, h - 6, 16);
    candy(a, face, roundRect(0, 0, w, h - low, 16), ramp, h, look === 'hover' || look === 'selected');
    a.add({ d: roundRect(9, 4, w - 18, h * 0.27, h * 0.135), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: (_x, y) => 0.62 - 0.4 * clamp((y - 4) / (h * 0.27)) });
    return a.adjust(look === 'pressed' ? { light: 0.9 } : look === 'hover' ? { light: 1.07 } : look === 'disabled' ? { color: 0.08, light: 0.92 } : {});
  },
  bar(w, h) {
    const a = new Art(w, h, 14);
    a.add({ d: roundRect(0, 0, w, h, h / 2), ramp: ['#2b1a4a', '#2b1a4a'], light: 0, shadow: { y: 3, blur: 2, alpha: 0.28, color: '#1a0f3a' } });
    a.add({ d: roundRect(3.5, 3.5, w - 7, h - 7, h / 2 - 3.5), ramp: ['#433070', '#5b4594'], tone: down(h, 0, 1), light: 0 });
    return a;
  },
  fill(w, h, ramp) {
    const a = new Art(w, h, 6);
    a.add({ d: roundRect(0, 0, w, h, h / 2), ramp, tone: (_x, y) => (y > h * 0.66 ? 0.42 : 0.62), light: 0 });
    a.add({ d: roundRect(h * 0.4, h * 0.14, w - h * 0.8, h * 0.22, h * 0.11), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: 0.65 });
    return a;
  },
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    a.add({ d: roundRect(0, 0, s, s, 14), ramp: ['#2b1a4a', '#2b1a4a'], light: 0, shadow: { y: 3, blur: 1.5, alpha: 0.25, color: '#1a0f3a' } });
    a.add({ d: roundRect(3, 3, s - 6, s - 6, 11), ramp: rare ? [rare, rare] : ['#b99be0', '#d6c0f2'], tone: down(s, 1, 0), light: 0 });
    a.add({ d: roundRect(7, 7, s - 14, s - 14, 8), ramp: ['#ffffff', '#ffffff'], alpha: (_x, y) => (rare ? 0.5 : 0.4) - 0.28 * (y / s), light: 0 });
    return a.adjust(LOOKS[look]);
  },
  round(s, look = 'normal', ramp) {
    const a = new Art(s, s, 12);
    candy(a, circle(s / 2, s / 2 - 2, s / 2 - 2), circle(s / 2, s / 2, s / 2), ramp ?? ['#a81432', '#dc2a48', '#ff5268', '#ff8c94', '#ffe0dc'], s);
    a.add({ d: both(circle(s / 2, s / 2 - 2, s / 2 - 6), (x, y) => 0.5 - Math.hypot(x - s / 2, y - s * 0.92) + s * 0.52), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: 0.42 });
    return a.adjust(LOOKS[look]);
  },
  tip(w, h) {
    const a = new Art(w, h, 14);
    a.add({ d: roundRect(0, 0, w, h, 14), ramp: ['#2b1a4a', '#2b1a4a'], light: 0, shadow: { y: 4, blur: 3, alpha: 0.28, color: '#1a0f3a' } });
    return a.add({ d: roundRect(3, 3, w - 6, h - 6, 11), ramp: ['#e9d3a6', '#fdf0d0', '#fffaea'], tone: down(h, 0.95, 0.55), light: 0, inset: { y: -4, blur: 1, alpha: 0.12, color: '#8a5a2a' } });
  },
};

// ---------------------------------------------------------------- modern
const INK: Ramp = ['#0d1118', '#151b25', '#1f2733', '#2d3746', '#485467'];
const modern: StyleParts = {
  main: '#ffa52e',
  barInset: 3,
  text: { title: '#ffffff', button: '#14100a', body: '#a5b0c0', outline: '', off: '#6d7786' },
  panel(w, h) {
    const a = new Art(w, h, 22);
    const body = roundRect(0, 0, w, h, 14);
    a.add({ d: body, ramp: INK, tone: down(h, 0.42, 0.22), light: 0, alpha: 0.96, shadow: { y: 9, blur: 16, alpha: 0.42 } });
    a.add({ d: rim(body, 0, 1), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: (_x, y) => 0.22 - 0.15 * (y / h) });
    a.add({ d: both(body, (_x, y) => y - 3), ramp: ['#ff9d2e', '#ffc65c'], tone: (x) => x / w, light: 0 });
    return a;
  },
  title: (w, h) => new Art(w, h, 18).add({ d: roundRect(0, h * 0.2, 4, h * 0.6, 2), ramp: ['#ffb03a', '#ffb03a'], light: 0 }),
  button(w, h, look, second) {
    const a = new Art(w, h, 18);
    const body = roundRect(0, 0, w, h, 10);
    const lit = look === 'hover' || look === 'selected';
    a.add({ d: body, ramp: second ? INK : ['#c96a0c', '#f09020', '#ffb03a', '#ffcf6e', '#ffe7ae'], tone: (_x, y) => (second ? 0.66 : 0.56) - (y / h) * 0.16 + (lit ? 0.14 : 0) - (look === 'pressed' ? 0.2 : 0), light: 0, shadow: { y: look === 'pressed' ? 1 : 4, blur: look === 'pressed' ? 2 : 7, alpha: 0.35 }, glow: lit && !second ? { size: 14, alpha: 0.4, color: '#ffb03a' } : undefined });
    a.add({ d: rim(body, 0, 1), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: (_x, y) => 0.45 * (1 - y / h) });
    if (look === 'selected') a.add({ d: rim(grow(body, 4), 0, 2), ramp: ['#ffb03a', '#ffb03a'], light: 0 });
    return a.adjust(look === 'disabled' ? { color: 0, light: 0.34 } : {});
  },
  bar: (w, h) => new Art(w, h, 14).add({ d: roundRect(0, 0, w, h, h / 2), ramp: INK, tone: 0.1, light: 0, alpha: 0.92, inset: { y: 1.5, blur: 3, alpha: 0.5 } }).add({ d: rim(roundRect(0, 0, w, h, h / 2), 0, 1), ramp: ['#ffffff', '#ffffff'], alpha: 0.13, light: 0 }),
  fill: (w, h, ramp) => new Art(w, h, 6).add({ d: roundRect(0, 0, w, h, h / 2), ramp, tone: (x) => 0.42 + 0.24 * (x / w), light: 0 }),
  slot(s, rare, look = 'normal') {
    const a = new Art(s, s, 12);
    const body = roundRect(0, 0, s, s, 10);
    a.add({ d: body, ramp: rare ? ['#151b25', '#151b25', rare] : INK, tone: (_x, y) => (rare ? 0.25 + 0.6 * (y / s) ** 2 : 0.52), light: 0, shadow: { y: 3, blur: 5, alpha: 0.25 } });
    a.add({ d: rim(body, 0, rare ? 1.6 : 1), ramp: [rare ?? '#ffffff', rare ?? '#ffffff'], light: 0, alpha: rare ? 0.95 : 0.14 });
    return a.adjust(LOOKS[look]);
  },
  round: (s, look = 'normal', ramp) => new Art(s, s, 12).add({ d: circle(s / 2, s / 2, s / 2), ramp: ramp ?? INK, tone: ramp ? 0.55 : 0.72, light: 0, shadow: { y: 3, blur: 5, alpha: 0.35 } }).add({ d: rim(circle(s / 2, s / 2, s / 2), 0, 1), ramp: ['#ffffff', '#ffffff'], alpha: 0.2, light: 0 }).adjust(LOOKS[look]),
  tip: (w, h) => new Art(w, h, 16).add({ d: roundRect(0, 0, w, h, 10), ramp: INK, tone: 0.4, light: 0, alpha: 0.98, shadow: { y: 5, blur: 10, alpha: 0.4 } }).add({ d: rim(roundRect(0, 0, w, h, 10), 0, 1), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: 0.18 }),
};

export const STYLE_PARTS: Record<UiKitStyle, StyleParts> = { stone, wood, gothic, hologram, cartoon, modern };
