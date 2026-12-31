/** Builds widgets of a UI kit as normal nodes: every part can be moved, resized and written over afterwards. */
import type { PredatorProject, SceneNode, StateOverride, TextStyleConfig, UiSkin } from '@shared/types/scene';
import { BAR_COLORS, RARITY, insetOf, isKitStyle, luminance, styleOf } from './uiKit';
import { UI_KIT_STYLES, UiKitStyle } from './uiKitStyles';

export const WIDGETS = ['button', 'round-button', 'panel', 'window', 'slot', 'bar', 'tabs', 'checkbox', 'switch', 'slider', 'tooltip', 'toast', 'input', 'divider', 'icon', 'title', 'text'] as const;
export type WidgetKind = (typeof WIDGETS)[number];

export interface WidgetSpec {
  part: WidgetKind;
  id?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  /** Heading of a tooltip or a message */
  title?: string;
  items?: string[];
  active?: number;
  icon?: string;
  second?: boolean;
  rarity?: keyof typeof RARITY;
  count?: number;
  /** health, mana, stamina, xp, shield or a hex color */
  color?: string;
  accent?: string;
  value?: number;
  max?: number;
  on?: boolean;
  disabled?: boolean;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  /** Window: size of the close button, larger for fingers */
  close?: number;
}
export interface KitOptions { style: UiKitStyle; accent?: string; titleFont?: string; bodyFont?: string }
export type Item = Partial<SceneNode> & { id: string; type: SceneNode['type']; name: string };

export const KIT_NAMES: Record<UiKitStyle, string> = { stone: 'Taş ve altın', wood: 'Ahşap ve parşömen', gothic: 'Gotik demir', hologram: 'Hologram', cartoon: 'Çizgi, neşeli', modern: 'Sade modern' };
/** Used until the project has a font of its own */
const FONTS: Record<UiKitStyle, [string, number, string]> = {
  stone: ['Palatino Linotype, Georgia, serif', 700, 'Palatino Linotype, Georgia, serif'],
  wood: ['Constantia, Georgia, serif', 700, 'Constantia, Georgia, serif'],
  gothic: ['Palatino Linotype, Georgia, serif', 700, 'Palatino Linotype, Georgia, serif'],
  hologram: ['Bahnschrift, Segoe UI, sans-serif', 600, 'Bahnschrift, Segoe UI, sans-serif'],
  cartoon: ['Segoe UI Black, Segoe UI, sans-serif', 900, 'Segoe UI, sans-serif'],
  modern: ['Segoe UI Semibold, Segoe UI, sans-serif', 600, 'Segoe UI, sans-serif'],
};
export type TextRole = 'title' | 'button' | 'button2' | 'body' | 'small' | 'value';

const solid = (color: string) => [{ id: 'fill', type: 'solid' as const, enabled: true, color, opacity: 1 }];

/** Font, color, outline and glow of a text in a style */
export function textLook(role: TextRole, fontSize: number, o: KitOptions): { fills: SceneNode['fills']; text: Partial<TextStyleConfig> } {
  const T = styleOf(o).text;
  const [title, weight, body] = FONTS[o.style];
  const plain = role === 'body' || role === 'small';
  let color = role === 'title' ? T.title : role === 'button' || role === 'button2' ? T.button : plain ? T.body : '#ffffff';
  if (o.style === 'modern' && (role === 'button2' || (role === 'button' && o.accent && luminance(o.accent) < 0.3))) color = '#ffffff';
  // Numbers and names stand on bars and on the game itself, so they need a rim in the flat styles too.
  const rim = role === 'value' ? (o.style === 'modern' ? '#0c1118' : o.style === 'hologram' ? '#04222c' : '') : o.style === 'hologram' && role === 'title' ? '#04222c' : '';
  const outline = T.outline && !plain;
  return {
    fills: solid(color),
    text: {
      fontFamily: (plain ? o.bodyFont : o.titleFont) ?? (plain ? body : title),
      fontWeight: plain ? (o.style === 'cartoon' ? 700 : 600) : weight,
      fontSize,
      strokeColor: outline ? T.outline : rim || undefined,
      strokeWidth: outline ? (o.style === 'cartoon' ? Math.min(3, fontSize * 0.13) : Math.min(1.6, fontSize * 0.08)) : rim ? Math.max(1, Math.min(1.4, fontSize * 0.06)) : undefined,
      shadowColor: outline ? `${T.outline}99` : o.style === 'hologram' && !plain ? '#27c8f0' : undefined,
      shadowBlur: outline ? 2 : o.style === 'hologram' && !plain ? 7 : undefined,
      shadowOffsetX: 0,
      shadowOffsetY: outline ? 1.5 : 0,
    },
  };
}

const STATES = (button = true, off = '#8f959c', cartoon = false): SceneNode['states'] => ({
  hover: { skin: { look: 'hover' }, ...(button ? { scale: 1.03 } : {}) },
  pressed: { skin: { look: 'pressed' }, ...(cartoon ? { offsetY: 3 } : { scale: 0.98, offsetY: 1 }) },
  focused: { skin: { look: 'selected' } },
  disabled: { skin: { look: 'disabled' }, textColor: off },
});
const QUICK = { durationMs: 120, easing: 'ease-out' as const };

const SIZES: Record<WidgetKind, [number, number]> = {
  button: [200, 56], 'round-button': [44, 44], panel: [380, 300], window: [420, 360], slot: [66, 66], bar: [320, 32], tabs: [360, 40], checkbox: [220, 30], switch: [64, 32],
  slider: [260, 20], tooltip: [250, 110], toast: [360, 72], input: [280, 44], divider: [260, 14], icon: [40, 40], title: [250, 46], text: [300, 28],
};

let counter = 0;

/** These two write titles at the left inside a panel, the others wear them on its upper edge. */
export const leftTitle = (style: string) => style === 'modern' || style === 'hologram';
const titleText = (style: string, W: number, H: number) => ({ x: style === 'hologram' ? 38 : leftTitle(style) ? 16 : 24, width: W - (leftTitle(style) ? 44 : 48), height: H - (style === 'cartoon' ? 5 : 0), align: leftTitle(style) ? ('left' as const) : ('center' as const) });
const titlePlace = (style: string, W: number, w: number) => ({ x: leftTitle(style) ? 22 : (W - w) / 2, y: leftTitle(style) ? 20 : -22, height: style === 'modern' ? 34 : 46 });
const closePlace = (style: string, W: number, size = 38) => ({ x: (leftTitle(style) ? W - 35 : W - 9) - size / 2 - (size > 50 ? 10 : 0), y: (leftTitle(style) ? 35 : 7) - size / 2 + (size > 50 && leftTitle(style) ? 4 : 0) });
export const rareText = (style: string, hex: string) => (style === 'wood' || style === 'cartoon' ? darker(hex) : hex === RARITY.epic ? '#c070f5' : hex);

/** One widget: its nodes, the first one holds the others. */
export function buildWidget(w: WidgetSpec, o: KitOptions, parentId: string | null): Item[] {
  const id = w.id ?? `ui_${w.part.replace('-', '_')}_${Date.now().toString(36)}${(counter++).toString(36)}`;
  const accent = w.accent ?? o.accent;
  const opt = { ...o, accent };
  const [dw, dh] = SIZES[w.part];
  const W = w.width ?? (w.part === 'round-button' || w.part === 'slot' || w.part === 'icon' ? (w.height ?? dw) : dw);
  const H = w.height ?? (w.part === 'round-button' || w.part === 'slot' || w.part === 'icon' ? W : dh);
  const T = styleOf(o).text;
  const lip = o.style === 'cartoon' ? 6 : 0;
  const out: Item[] = [];
  const add = (key: string, name: string, type: SceneNode['type'], x: number, y: number, width: number, height: number, more: Partial<SceneNode> = {}) => {
    const root = out.length === 0;
    const node: Item = { id: root ? id : `${id}_${key}`, name: root ? (w.name ?? name) : name, type, parentId: root ? parentId : id, x: root ? (w.x ?? 0) : x, y: root ? (w.y ?? 0) : y, width, height, fills: [], strokes: [], effects: [], clipContent: false, ...more };
    out.push(node);
    return node.id;
  };
  const skin = (part: string, more: Partial<UiSkin> = {}): UiSkin => ({ style: o.style, part, ...(accent ? { accent } : {}), ...more });
  const write = (key: string, name: string, content: string, role: TextRole, size: number, x: number, y: number, width: number, height: number, align: 'left' | 'center' | 'right' = 'center', more: Partial<TextStyleConfig> = {}, parent?: string) => {
    const l = textLook(role, size, opt);
    add(key, name, 'text', x, y, width, height, {
      ...l, ...(parent ? { parentId: parent } : {}), skin: { style: o.style, part: 'text', role },
      text: { content, letterSpacing: 0, lineHeight: 1.25, textAlign: align, verticalAlign: 'middle', ...l.text, ...more } as TextStyleConfig,
    });
  };
  const picture = (key: string, icon: string, x: number, y: number, size: number, more: Partial<SceneNode> = {}, color?: string) =>
    add(key, 'Icon', 'rectangle', x, y, size, size, { skin: { style: o.style, part: 'icon', icon, ...(color ? { color } : {}) }, ...more });
  const barColor = w.color ? (BAR_COLORS[w.color as keyof typeof BAR_COLORS] ?? w.color) : undefined;
  const states = (button = true) => ({ states: STATES(button, T.off, o.style === 'cartoon'), transition: QUICK });

  switch (w.part) {
    case 'button': {
      const size = w.fontSize ?? Math.round(Math.min(24, H * 0.4));
      const words = w.text ?? 'OYNA';
      add('', w.text ? `Button ${w.text}` : 'Button', 'frame', 0, 0, W, H, { componentTag: 'button', skin: skin('button', w.second ? { second: true } : {}), ...states() });
      const pic = w.icon ? Math.round(H * 0.5) : 0;
      if (w.icon) picture('icon', w.icon, words ? 20 : (W - pic) / 2, (H - lip - pic) / 2, pic, {}, o.style === 'modern' ? (textLook(w.second ? 'button2' : 'button', 10, opt).fills[0].color as string) : undefined);
      if (words) write('label', 'Label', words, w.second ? 'button2' : 'button', size, pic ? pic + 26 : 0, 0, pic ? W - pic - 40 : W, H - lip);
      break;
    }
    case 'round-button': {
      const pic = Math.round(W * 0.56);
      const close = !w.icon || w.icon === 'close';
      add('', close ? 'Close' : `Round ${w.icon}`, 'frame', 0, 0, W, W, { componentTag: 'button', skin: skin('round', close && !w.accent ? { accent: undefined } : { second: !w.accent }), ...states() });
      picture('icon', w.icon ?? 'close', (W - pic) / 2, (W - pic) / 2 - (lip ? 2 : 0), pic);
      break;
    }
    case 'panel':
      add('', 'Panel', 'frame', 0, 0, W, H, { skin: skin('panel') });
      break;
    case 'title': {
      const at = titleText(o.style, W, H);
      add('', 'Title', 'frame', 0, 0, W, H, { skin: skin('title') });
      write('text', 'Title Text', w.text ?? 'ENVANTER', 'title', w.fontSize ?? Math.round(H * 0.47), at.x, 0, at.width, at.height, at.align);
      break;
    }
    case 'window': {
      add('', w.text ? `Window ${w.text}` : 'Window', 'frame', 0, 0, W, H, { skin: skin('panel') });
      const tw = Math.min(W - 110, Math.max(200, (w.text ?? 'ENVANTER').length * 15 + 96));
      out.push(...buildWidget({ part: 'title', id: `${id}_title`, text: w.text ?? 'ENVANTER', width: tw, ...titlePlace(o.style, W, tw) }, opt, id));
      out.push(...buildWidget({ part: 'round-button', id: `${id}_close`, icon: 'close', width: w.close ?? 38, ...closePlace(o.style, W, w.close ?? 38) }, { ...opt, accent: undefined }, id));
      if (w.title) write('body', 'Body', w.title, 'body', 16, 34, 44, W - 68, H - 84, w.align ?? 'center', { verticalAlign: 'top', wordWrap: true });
      break;
    }
    case 'slot': {
      const rare = w.rarity ? RARITY[w.rarity] : undefined;
      add('', w.icon ? `Slot ${w.icon}` : 'Slot', 'frame', 0, 0, W, W, { componentTag: 'slot', skin: skin('slot', { color: rare }), ...states() });
      const pic = Math.round(W * 0.62);
      if (w.icon) picture('icon', w.icon, (W - pic) / 2, (W - pic) / 2, pic);
      if (w.count !== undefined) write('count', 'Count', String(w.count), 'value', Math.max(12, Math.round(W * 0.22)), W * 0.3, W * 0.66, W * 0.6, W * 0.26, 'right');
      break;
    }
    case 'bar':
    case 'slider': {
      const max = w.max ?? 100;
      const share = Math.max(0, Math.min(1, (w.value ?? max * 0.7) / max));
      const n = insetOf(o.style, H);
      const color = barColor ?? (w.part === 'bar' ? BAR_COLORS.health : undefined);
      add('', w.part === 'bar' ? `Bar ${w.color ?? 'health'}` : 'Slider', 'frame', 0, 0, W, H, { componentTag: w.part === 'bar' ? 'progress-bar' : 'slider', skin: skin('bar') });
      add('fill', 'Fill', 'rectangle', n, n, Math.max(1, (W - 2 * n) * share), H - 2 * n, { componentTag: 'bar-fill', skin: skin('fill', color ? { color } : {}) });
      if (w.part === 'slider') {
        const k = Math.round(H * 1.7);
        add('knob', 'Knob', 'rectangle', n + (W - 2 * n) * share - k / 2, (H - k) / 2, k, k, { componentTag: 'knob', skin: skin('knob') });
      } else if (w.max !== undefined || w.text) write('label', 'Value', w.text ?? `${Math.round(max * share)} / ${max}`, 'value', w.fontSize ?? Math.max(12, Math.round(H * 0.46)), 0, 0, W, H);
      break;
    }
    case 'tabs': {
      const names = w.items ?? ['Eşya', 'Zırh', 'Görev'];
      add('', 'Tabs', 'group', 0, 0, W, H);
      const each = (W - (names.length - 1) * 6) / names.length;
      names.forEach((label, i) => {
        const tab = add(`tab${i}`, `Tab ${label}`, 'frame', i * (each + 6), 0, each, H, {
          componentTag: 'tab', skin: skin('tab', { on: i === (w.active ?? 0) }), transition: QUICK,
          states: { on: { skin: { look: 'selected' }, ...(o.style === 'modern' ? { textColor: textLook('button', 10, opt).fills[0].color } : {}) } as StateOverride, hover: { skin: { look: 'hover' } }, disabled: { opacity: 0.45 } },
        });
        write(`text${i}`, 'Label', label, 'button2', w.fontSize ?? Math.round(H * 0.42), 0, 0, each, H, 'center', {}, tab);
      });
      break;
    }
    case 'checkbox': {
      add('', w.text ? `Checkbox ${w.text}` : 'Checkbox', 'frame', 0, 0, W, H, { componentTag: 'checkbox', skin: skin('text', { on: w.on ?? false }), states: { on: {}, disabled: { opacity: 0.45 } }, transition: QUICK });
      add('box', 'Box', 'rectangle', 0, 0, H, H, { skin: skin('box') });
      picture('mark', 'check', H * 0.1, H * 0.06, H * 0.84, { componentTag: 'check-mark', name: 'Check Mark' });
      write('label', 'Label', w.text ?? 'Tam ekran', 'body', w.fontSize ?? Math.round(H * 0.56), H + 12, 0, W - H - 12, H, 'left');
      break;
    }
    case 'switch': {
      const k = Math.round(H * 0.86);
      add('', w.text ? `Switch ${w.text}` : 'Switch', 'frame', 0, 0, W, H, { componentTag: 'toggle', skin: skin('switch', { on: w.on ?? false }), states: { on: { skin: { look: 'selected' } }, disabled: { opacity: 0.45 } }, transition: QUICK });
      add('knob', 'Knob', 'rectangle', H * 0.07, (H - k) / 2, k, k, { componentTag: 'knob', skin: { style: o.style, part: 'round', second: true } });
      break;
    }
    case 'tooltip': {
      add('', 'Tooltip', 'frame', 0, 0, W, H, { skin: skin('tip') });
      const l = textLook('body', 17, opt);
      write('title', 'Heading', w.title ?? 'Ejder Kılıcı', 'body', 18, 16, 12, W - 32, 24, 'left', { fontFamily: textLook('title', 18, opt).text.fontFamily, fontWeight: 700 });
      const rare = w.rarity ? RARITY[w.rarity] : undefined;
      if (rare) out[out.length - 1].fills = solid(rareText(o.style, rare));
      else out[out.length - 1].fills = l.fills;
      write('body', 'Body', w.text ?? '+24 hasar. Vuruşlar 3 sn boyunca yakar.', 'body', w.fontSize ?? 14, 16, 40, W - 32, H - 54, 'left', { verticalAlign: 'top', wordWrap: true });
      break;
    }
    case 'toast': {
      add('', 'Toast', 'frame', 0, 0, W, H, { skin: skin('tip') });
      const pic = Math.round(H * 0.6);
      picture('icon', w.icon ?? 'trophy', 16, (H - pic) / 2, pic);
      write('title', 'Heading', w.title ?? 'Başarım açıldı', 'body', 17, pic + 30, H * 0.16, W - pic - 46, H * 0.34, 'left', { fontWeight: 700 });
      write('body', 'Body', w.text ?? 'Muhafızı yaralanmadan yendin', 'small', w.fontSize ?? 13, pic + 30, H * 0.5, W - pic - 46, H * 0.32, 'left', { wordWrap: false });
      break;
    }
    case 'input':
      add('', 'Input', 'frame', 0, 0, W, H, { skin: skin('bar'), componentTag: 'input' });
      write('text', 'Placeholder', w.text ?? 'Karakter adı', 'value', w.fontSize ?? Math.round(H * 0.38), 18, 0, W - 36, H, 'left', { fontFamily: textLook('body', 10, opt).text.fontFamily, fontWeight: 500, strokeWidth: undefined, strokeColor: undefined, shadowColor: undefined });
      out[out.length - 1].opacity = 0.7;
      break;
    case 'divider':
      add('', 'Divider', 'rectangle', 0, 0, W, H, { skin: skin('divider') });
      break;
    case 'icon':
      add('', `Icon ${w.icon ?? 'star'}`, 'rectangle', 0, 0, W, W, { skin: { style: o.style, part: 'icon', icon: w.icon ?? 'star', ...(w.color ? { color: w.color } : {}) } });
      break;
    case 'text':
      write('', 'Text', w.text ?? 'Metin', 'body', w.fontSize ?? 16, 0, 0, W, H, w.align ?? 'left', { wordWrap: true });
      break;
  }
  if (w.disabled && out[0].states?.disabled) {
    const off = out[0].states.disabled;
    out[0] = { ...out[0], skin: { ...out[0].skin!, ...off.skin }, opacity: off.opacity ?? 1 };
    for (const n of out.slice(1)) if (n.type === 'text' && off.textColor) n.fills = solid(off.textColor);
  }
  return out;
}

const darker = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0')).join('')}`;

const BACKDROP: Record<UiKitStyle, [string, string]> = { stone: ['#3b4659', '#161c28'], wood: ['#93b083', '#456550'], gothic: ['#33262b', '#0c090c'], hologram: ['#103044', '#040a12'], cartoon: ['#8fdcff', '#c9f3e4'], modern: ['#46586e', '#232c3a'] };

/** A screen with every widget once, to look at, copy from and export. */
export function buildKitSheet(o: KitOptions, id = `ui_kit_${o.style}_${Date.now().toString(36)}`): Item[] {
  const [a, b] = BACKDROP[o.style];
  const out: Item[] = [{
    id, name: `UI Kit ${KIT_NAMES[o.style]}`, type: 'frame', parentId: null, x: 0, y: 0, width: 1280, height: 720, strokes: [], effects: [],
    fills: [{ id: 'fill', type: 'linear-gradient', enabled: true, opacity: 1, angle: 180, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] }],
  }];
  const left = leftTitle(o.style);
  let n = 0;
  const put = (w: WidgetSpec, parent = id) => {
    const made = buildWidget({ ...w, id: `${id}_${n++}` }, o, parent);
    out.push(...made);
    return made[0].id;
  };
  const win = put({ part: 'window', text: 'ENVANTER', x: 40, y: 52, width: 400, height: 400 });
  const items: Array<Partial<WidgetSpec>> = [{ icon: 'sword' }, { icon: 'potion', rarity: 'uncommon', count: 12 }, { icon: 'shield', rarity: 'rare' }, { icon: 'gem', rarity: 'epic' }, { icon: 'key', rarity: 'legendary' }, { icon: 'book' }, {}, {}];
  items.forEach((s, i) => put({ part: 'slot', x: 47 + (i % 4) * 80, y: 86 + Math.floor(i / 4) * 80, ...s }, win));
  put({ part: 'divider', x: 60, y: 256, width: 280 }, win);
  put({ part: 'text', text: 'Kuzey kapısını bul ve muhafızı yen', x: 40, y: 282, width: 320, height: 26, align: 'center' }, win);
  put({ part: 'button', text: 'KUŞAN', x: 105, y: 318, width: 190, height: 50 }, win);

  put({ part: 'button', text: 'OYNA', x: 490, y: 52 });
  put({ part: 'button', text: 'AYARLAR', second: true, x: 490, y: 126 });
  put({ part: 'button', text: 'KİLİTLİ', disabled: true, x: 490, y: 200 });
  put({ part: 'button', text: 'MAĞAZA', icon: 'bag', x: 716, y: 52 });
  put({ part: 'button', text: 'SİL', accent: '#c02a3a', x: 716, y: 126 });
  (['gear', 'sound', 'home', 'info'] as const).forEach((icon, i) => put({ part: 'round-button', icon, x: 716 + i * 52, y: 206 }));

  put({ part: 'bar', color: 'health', value: 720, max: 1000, x: 490, y: 290, width: 426 });
  put({ part: 'bar', color: 'mana', value: 45, x: 490, y: 338, width: 300, height: 22 });
  put({ part: 'bar', color: 'xp', value: 60, x: 490, y: 376, width: 426, height: 12 });
  put({ part: 'slider', value: 60, x: 490, y: 426, width: 240 });
  put({ part: 'switch', on: true, x: 766, y: 420 });
  put({ part: 'switch', x: 850, y: 420 });

  const sheet = put({ part: 'panel', x: 40, y: 536, width: 400, height: 150 });
  put({ part: 'tabs', x: 66, y: 498, width: 348, height: 40, items: ['Görüntü', 'Ses', 'Oyun'] });
  put({ part: 'checkbox', text: 'Tam ekran', on: true, x: 36, y: 36, width: 300 }, sheet);
  put({ part: 'checkbox', text: 'Dikey eşitleme', x: 36, y: 82, width: 300 }, sheet);

  put({ part: 'tooltip', rarity: 'legendary', x: 966, y: 52, width: 274 });
  put({ part: 'toast', x: 966, y: 190, width: 274 });
  put({ part: 'input', x: 966, y: 290, width: 274 });
  const side = put({ part: 'panel', x: 966, y: 360, width: 274, height: 326 });
  put({ part: 'title', text: 'GÖREVLER', width: 190, height: o.style === 'modern' ? 34 : 42, x: left ? 20 : 42, y: left ? 18 : -18 }, side);
  ['Kapıyı aç', 'Köprüyü geç', 'Ejderi yen'].forEach((text, i) => put({ part: 'checkbox', text, on: i === 0, x: 32, y: 76 + i * 46, width: 210, height: 28 }, side));
  put({ part: 'button', text: 'TAKİP ET', x: 42, y: 236, width: 190, height: 50, fontSize: 18 }, side);
  const names = ['sword', 'shield', 'potion', 'gem', 'coin', 'heart', 'star', 'bolt', 'flame', 'skull', 'bag', 'book', 'map', 'key', 'lock', 'trophy'];
  names.forEach((icon, i) => put({ part: 'icon', icon, x: 494 + (i % 8) * 54, y: 500 + Math.floor(i / 8) * 54, width: 40 }));
  put({ part: 'button', text: 'DEVAM ET', x: 490, y: 622, width: 426, height: 64 });
  return out;
}

/** Another style, color or font for everything of the kit below these nodes. Sizes and places stay. */
export function restyleKit(rootIds: string[], o: Partial<KitOptions>, project: PredatorProject): Array<{ id: string; patch: Partial<SceneNode> }> {
  const patches: Array<{ id: string; patch: Partial<SceneNode> }> = [];
  const seen = new Set<string>();
  // A red delete button stays red: only parts in the color most of them have get the new one.
  const colored = (n: SceneNode) => n.skin && !['icon', 'text', 'slot', 'panel', 'title', 'tip', 'divider', 'box'].includes(n.skin.part) && !(n.skin.part === 'round' && !n.skin.second && !n.skin.accent);
  const votes = new Map<string, number>();
  const count = (id: string) => {
    const n = project.nodes[id];
    if (!n) return;
    if (colored(n)) votes.set(n.skin!.accent ?? '', (votes.get(n.skin!.accent ?? '') ?? 0) + 1);
    n.childIds.forEach(count);
  };
  rootIds.forEach(count);
  const usual = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const walk = (nid: string, accent?: string) => {
    const n = project.nodes[nid];
    if (!n || seen.has(nid)) return;
    seen.add(nid);
    let mine = accent;
    if (n.skin) {
      const was = n.skin.style;
      const style = o.style ?? (isKitStyle(was) ? was : UI_KIT_STYLES[0]);
      const patch: Partial<SceneNode> = { skin: { ...n.skin, style } };
      if (n.skin.accent) mine = n.skin.accent;
      if (o.accent !== undefined && (n.skin.accent ?? '') === usual && (colored(n) || n.skin.accent)) {
        patch.skin!.accent = o.accent || undefined;
        mine = o.accent || undefined;
      }
      if (/^number-/.test(n.componentTag ?? '') && n.text) {
        // Damage numbers keep their colors; only letters and rim follow the style.
        const l = textLook('title', n.text.fontSize, { titleFont: undefined, ...o, style }).text;
        patch.text = { ...n.text, fontFamily: l.fontFamily!, strokeColor: styleOf({ style }).text.outline || '#0b0f16' };
      } else if (n.type === 'text' && n.text) {
        const role = (n.skin.role ?? 'body') as TextRole;
        const l = textLook(role, n.text.fontSize, { titleFont: undefined, bodyFont: undefined, ...o, style, accent: mine });
        const faded = n.parentId && project.nodes[n.parentId]?.skin?.look === 'disabled';
        const own = n.name === 'Heading' && n.fills[0]?.color !== textLook('body', 10, { style: was as UiKitStyle }).fills[0].color;
        patch.text = { ...n.text, ...l.text, ...(n.parentId && project.nodes[n.parentId]?.componentTag === 'input' ? { strokeColor: undefined, strokeWidth: undefined, shadowColor: undefined } : {}) };
        const rare = own ? Object.values(RARITY).find((hex) => hex && rareText(was, hex) === n.fills[0]?.color) : undefined;
        if (rare) patch.fills = solid(rareText(style, rare));
        if (!own) patch.fills = faded ? solid(styleOf({ style }).text.off) : l.fills;
      }
      const parent = n.parentId ? project.nodes[n.parentId] : undefined;
      if (n.skin.part === 'icon' && parent?.skin?.part === 'button' && (was === 'modern' || style === 'modern')) {
        patch.skin!.color = style === 'modern' ? (textLook(parent.skin.second ? 'button2' : 'button', 10, { style, accent: mine }).fills[0].color as string) : undefined;
      }
      if (style !== was && n.skin.part === 'title') {
        if (parent?.skin?.part === 'panel') Object.assign(patch, leftTitle(style) !== leftTitle(was) ? titlePlace(style, parent.width, n.width) : { height: titlePlace(style, 0, 0).height });
      }
      if (style !== was && n.type === 'text' && parent?.skin?.part === 'title') {
        const { align, ...at } = titleText(style, parent.width, project.nodes[parent.parentId ?? '']?.skin?.part === 'panel' ? titlePlace(style, 0, 0).height : parent.height);
        Object.assign(patch, at);
        patch.text = { ...patch.text!, textAlign: align };
      }
      if (n.skin.part === 'round' && parent?.skin?.part === 'panel' && leftTitle(style) !== leftTitle(was)) {
        const old = closePlace(was, parent.width);
        if (n.x === old.x && n.y === old.y) Object.assign(patch, closePlace(style, parent.width));
      }
      if (n.skin.part === 'fill' && parent?.skin?.part === 'bar') {
        const before = insetOf(was, parent.height);
        const after = insetOf(style, parent.height);
        const share = n.width / Math.max(1, parent.width - 2 * before);
        Object.assign(patch, { x: after, y: after, width: share * (parent.width - 2 * after), height: parent.height - 2 * after });
      }
      if (n.states) {
        const cartoon = style === 'cartoon';
        if (n.states.pressed?.skin && (n.skin.part === 'button' || n.skin.part === 'round' || n.skin.part === 'slot')) patch.states = STATES(true, styleOf({ style }).text.off, cartoon);
        if (n.skin.part === 'tab') patch.states = { ...n.states, on: { ...n.states.on, textColor: style === 'modern' ? textLook('button', 10, { style, accent: mine }).fills[0].color : undefined } };
      }
      patches.push({ id: nid, patch });
    }
    for (const c of n.childIds) walk(c, mine);
  };
  rootIds.forEach((r) => walk(r));
  return patches;
}
