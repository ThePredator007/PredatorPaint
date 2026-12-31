/** Draws the part of a UI kit that a node wears (`node.skin`), at the size of the node. */
import { drawBackdrop } from './uiKitScenes';
import type { UiSkin } from '@shared/types/scene';
import { Art, Picture, Ramp, circle, drawWith, grow, line, polygon, roundRect, union } from './uiKitArt';
import { STYLE_PARTS, StyleParts, UI_KIT_STYLES, UiKitStyle } from './uiKitStyles';
import { UI_ICONS, UiIcon, drawIcon } from './uiKitIcons';

export const UI_PARTS = ['panel', 'title', 'button', 'tab', 'slot', 'bar', 'fill', 'round', 'box', 'switch', 'knob', 'tip', 'divider', 'link', 'backdrop', 'icon', 'text'] as const;
export const RARITY = { common: undefined, uncommon: '#3fae4c', rare: '#3f8cf0', epic: '#b04cf0', legendary: '#f0a020' } as const;
export const BAR_COLORS = { health: '#d8263a', mana: '#2178dc', stamina: '#5aa832', xp: '#e0a020', shield: '#7fa4c0' } as const;

export const isKitStyle = (s: string): s is UiKitStyle => (UI_KIT_STYLES as readonly string[]).includes(s);
export const styleOf = (skin: Pick<UiSkin, 'style'>): StyleParts => STYLE_PARTS[isKitStyle(skin.style) ? skin.style : 'modern'];

// ---------------------------------------------------------------- colors
const toHsl = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) / 2;
  if (hi === lo) return [0, 0, l];
  const c = hi - lo;
  const h = hi === r ? ((g - b) / c + 6) % 6 : hi === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [h * 60, c / (1 - Math.abs(2 * l - 1)), l];
};
const toHex = (h: number, s: number, l: number): string => {
  const a = Math.min(1, s) * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * Math.max(0, Math.min(1, l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};
export const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Dark to light around one color; shadows lean to blue, lights to yellow, as painters do. */
export function rampOf(hex: string): Ramp {
  const [h, s, l] = toHsl(hex);
  const lean = (to: number, by: number) => (h + (((to - h + 540) % 360) - 180) * by + 360) % 360;
  return [toHex(lean(250, 0.12), s, l * 0.18), toHex(lean(250, 0.06), s, l * 0.55), hex.slice(0, 7), toHex(lean(50, 0.05), s, l + (1 - l) * 0.38), toHex(lean(50, 0.1), s, l + (1 - l) * 0.82)];
}

/** Hues that belong to the main color of a style, as [from, to] */
const MAIN_HUES: Record<UiKitStyle, [number, number]> = { stone: [190, 235], wood: [62, 112], gothic: [335, 385], hologram: [165, 216], cartoon: [80, 152], modern: [22, 48] };
const TINTED = ['link', 'panel', 'title', 'button', 'tab', 'tip', 'divider', 'bar'];

function accentFilter(skin: UiSkin, style: UiKitStyle): ((hex: string) => string) | undefined {
  if (!skin.accent || !/^#[0-9a-f]{6}/i.test(skin.accent)) return undefined;
  const whole = style === 'hologram' && !skin.color; // everything there is made of light in the main color
  if (!whole && !TINTED.includes(skin.part)) return undefined;
  const [from, to] = MAIN_HUES[style];
  const [h, s, l] = toHsl(skin.accent);
  const base = toHsl(STYLE_PARTS[style].main);
  return (hex) => {
    const [ch, cs, cl] = toHsl(hex);
    // Blue-grey stone and ink stay as they are.
    const mine = (ch >= from && ch <= to) || (ch + 360 >= from && ch + 360 <= to);
    if (!mine || cs < (style === 'stone' ? 0.45 : 0.25)) return hex;
    return toHex(h, Math.min(1, (cs * s) / Math.max(0.3, base[1])), Math.max(0, Math.min(1, cl + (l - base[2]) * 0.6 * (1 - Math.abs(2 * cl - 1)))));
  };
}

// ---------------------------------------------------------------- drawing
export const insetOf = (style: string, barHeight: number) => styleOf({ style }).barInset * Math.min(1, barHeight / 24);

function draw(skin: UiSkin, w: number, h: number): Art | [Art, number] {
  const style: UiKitStyle = isKitStyle(skin.style) ? skin.style : 'modern';
  const P = STYLE_PARTS[style];
  const look = skin.look ?? 'normal';
  const main = rampOf(skin.accent ?? P.main);
  /** Drawn larger and made smaller, so that frames get thinner on small parts */
  const small = (k: number, make: () => Art): Art | [Art, number] => (k >= 1 ? make() : [drawWith(scaleNow * k, filterNow, make), k]);
  switch (skin.part) {
    case 'panel': return P.panel(w, h);
    case 'title': return P.title(w, h);
    case 'button': return small(Math.min(1, h / 40), () => { const k = Math.min(1, h / 40); return P.button(w / k, h / k, look, skin.second); });
    case 'tab': {
      // A button that grows out of the panel below it
      const on = look === 'selected';
      const a = P.button(w, h + 12, on ? 'normal' : look, !on);
      if (!on) a.adjust({ light: look === 'hover' ? 1 : 0.78 });
      return new Art(w, h, a.pad).put(a, 0, 0).erase((_x, y) => h - y);
    }
    case 'bar': return small(Math.min(1, h / 24), () => { const k = Math.min(1, h / 24); return P.bar(w / k, h / k); });
    case 'fill': {
      const k = Math.min(1, h / (24 - 2 * P.barInset));
      return small(k, () => P.fill(w / k, h / k, rampOf(skin.color ?? skin.accent ?? P.main)));
    }
    case 'slot': return small(Math.min(1, w / 56), () => P.slot(w / Math.min(1, w / 56), skin.color, look));
    case 'box': return small(w / 44, () => P.slot(44, undefined, look));
    case 'round': return P.round(w, look, skin.accent || skin.second ? (skin.second ? undefinedRamp(style) : main) : undefined);
    case 'knob': return small(w / 40, () => P.round(40, look, main));
    case 'switch': return small(Math.min(1, h / 28), () => {
      const k = Math.min(1, h / 28);
      const n = P.barInset;
      const a = P.bar(w / k, h / k);
      return look === 'selected' ? a.put(P.fill(w / k - 2 * n, h / k - 2 * n, main), n, n) : a;
    });
    case 'tip': return P.tip(w, h);
    case 'link': return link(style, w, h, main, look === 'selected');
    case 'divider': return divider(style, w, h, main);
    case 'icon': return drawIcon(style, (UI_ICONS as readonly string[]).includes(skin.icon ?? '') ? (skin.icon as UiIcon) : 'star', w, skin.color);
    default: return new Art(w, h, 0);
  }
}

const undefinedRamp = (style: UiKitStyle): Ramp => (style === 'cartoon' ? ['#1450a8', '#2475dc', '#3fa2ff', '#7fcbff', '#dcf4ff'] : style === 'wood' ? ['#1d0d05', '#4a260f', '#7d4a21', '#b0763a', '#e2b271'] : ['#0d1118', '#1f2733', '#3a4556', '#6b7a90', '#c4d0de']);

/** Line between two skills; glows once it leads to one that is learned */
function link(style: UiKitStyle, w: number, h: number, main: Ramp, lit: boolean): Art {
  const a = new Art(w, h, 8);
  const d = roundRect(0, 0, w, h, Math.min(w, h) / (style === 'cartoon' || style === 'modern' ? 2 : 4));
  const thin = grow(d, -1.4);
  const off: Ramp = style === 'cartoon' ? ['#8d78b8', '#a893d0', '#bba8de'] : style === 'wood' ? ['#4a2c14', '#6b4522', '#8a6236'] : style === 'modern' ? ['#39455a', '#39455a'] : style === 'hologram' ? ['#1c5468', '#1c5468'] : ['#1b212b', '#343d4b', '#525e70'];
  a.add({ d, ramp: ['#07090d', '#07090d'], light: 0, alpha: style === 'hologram' || style === 'modern' ? 0 : 0.85 });
  if (!lit) return a.add({ d: thin, ramp: off, light: 0, tone: 0.5 });
  return a.add({ d: style === 'cartoon' ? grow(d, -0.6) : thin, ramp: [main[style === 'cartoon' ? 2 : 3], main[style === 'cartoon' ? 2 : 3]], light: 0, glow: { size: 6, alpha: style === 'cartoon' ? 0.2 : 0.6, color: main[3] } });
}

function divider(style: UiKitStyle, w: number, h: number, main: Ramp): Art {
  const m = h / 2;
  const c = w / 2;
  const a = new Art(w, h, 8);
  const gold: Ramp = style === 'wood' ? ['#2a1206', '#5a3212', '#8a5a2a', '#b98a4e', '#e8c890'] : style === 'gothic' ? ['#0b0d12', '#2a2f39', '#5b6472', '#98a3b1', '#eef4fa'] : ['#231004', '#5e320c', '#ab6d1b', '#e2ad43', '#fff1b8'];
  const gap = Math.min(16, w / 6);
  const rays = union(line([[c - gap, m], [0, m]], 1.5, 0.3), line([[c + gap, m], [w, m]], 1.5, 0.3));
  if (style === 'modern') return a.add({ d: (x, y) => Math.max(Math.abs(y - m) - 0.6, -x, x - w), ramp: ['#ffffff', '#ffffff'], light: 0, alpha: (x) => 0.25 * (1 - Math.abs(x / c - 1) ** 3) });
  if (style === 'cartoon') return a.add({ d: (x, y) => Math.hypot(x - (Math.floor(x / 14) * 14 + 7), y - m) - 2.4, ramp: ['#b99be0', '#b99be0'], light: 0, alpha: (x) => (x > 0 && x < w ? 1 : 0) });
  if (style === 'hologram') return a.add({ d: rays, ramp: ['#5fe6ff', '#5fe6ff'], light: 0, glow: { size: 6, alpha: 0.5, color: '#5fe6ff' } }).add({ d: union(polygon([[c - 9, m + 3], [c - 5, m - 3], [c - 1, m - 3], [c - 5, m + 3]]), polygon([[c + 1, m + 3], [c + 5, m - 3], [c + 9, m - 3], [c + 5, m + 3]])), ramp: ['#ffb547', '#ffb547'], light: 0 });
  a.add({ d: rays, ramp: gold, tone: 0.6, bevel: 1.4, light: 0.5, shadow: { y: 1, blur: 1, alpha: 0.5 } });
  const mid = polygon([[c, m - 6], [c + 7, m], [c, m + 6], [c - 7, m]]);
  a.add({ d: mid, ramp: gold, tone: 0.5, bevel: 2, light: 0.6, ink: { width: 0.7, color: '#120803' }, shadow: { y: 1, blur: 1.5, alpha: 0.6 } });
  a.add({ d: grow(circle(c, m, 2.4), 0), ramp: main, tone: 0.6, bevel: 2, light: 0.5 });
  return a;
}

let scaleNow = 2;
let filterNow: ((hex: string) => string) | undefined;

/** pad: free room around the box, in design pixels */
export function drawSkin(skin: UiSkin, width: number, height: number, scale = 2): Picture {
  const w = Math.max(4, width);
  const h = Math.max(4, height);
  const style: UiKitStyle = isKitStyle(skin.style) ? skin.style : 'modern';
  if (skin.part === 'backdrop') return drawBackdrop(style, w, h, rampOf(skin.accent ?? STYLE_PARTS[style].main), scale);
  scaleNow = scale;
  filterNow = accentFilter(skin, style);
  const made = drawWith(scale, filterNow, () => draw(skin, w, h));
  const [art, k] = Array.isArray(made) ? made : [made, 1];
  const p = art.picture();
  return { ...p, pad: p.pad * k, scale };
}

export const skinKey = (skin: UiSkin, w: number, h: number, scale: number) => {
  const { style, part, look = 'normal', second, accent, color, icon } = skin;
  const free = part !== 'icon' && part !== 'fill' && part !== 'slot' ? undefined : color;
  return [style, part, look, second ? 2 : 1, accent, free, icon, Math.round(w * 4) / 4, Math.round(h * 4) / 4, scale].join('|');
};

/** Free room a part needs around its box for shadow, spikes and glow */
export const skinReach = (skin: UiSkin) => ({ panel: 22, title: 20, tip: 16, button: 18, tab: 18, bar: 18, switch: 18, fill: 12, round: 14, knob: 10, slot: 12, box: 8, icon: 5, divider: 8, link: 7 })[skin.part as 'panel'] ?? 0;

/** Borders that must not be stretched when a part gets longer */
export function skinSlice(skin: UiSkin, w: number, h: number) {
  const [x, y] = ({ panel: [72, 72], title: [58, 40], tip: [20, 20], button: [36, 24], tab: [26, 20], bar: [16, 12], fill: [12, 8], switch: [18, 12], slot: [18, 18] } as Record<string, [number, number]>)[skin.part] ?? [0, 0];
  const side = (b: number, size: number) => Math.min(b, Math.max(0, Math.floor(size / 2) - 1));
  return { left: side(x, w), right: side(x, w), top: side(y, h), bottom: side(y, h) };
}
