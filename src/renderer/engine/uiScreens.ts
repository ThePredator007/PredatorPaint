/** Whole game screens put together from the widgets of the UI kit. 1280 x 720, or 540 x 960 for phones held upright: there the same letters and buttons are larger for the hand. */
import type { SceneNode, TextStyleConfig, UiAnchor } from '@shared/types/scene';
import { RARITY } from './uiKit';
import { Item, KitOptions, TextRole, WidgetSpec, buildWidget, leftTitle, rareText, textLook } from './uiKitBuilder';

export const SCREENS = ['main-menu', 'pause', 'hud', 'inventory', 'shop', 'skill-tree', 'dialog', 'settings', 'victory', 'defeat', 'reward'] as const;
export type ScreenKind = (typeof SCREENS)[number];

/** A picture that is already in the project, with its own size */
export interface ScreenPicture { assetId?: string; imageUrl?: string; width: number; height: number }
export interface ScreenItem {
  name?: string;
  /** One of the kit icons */
  icon?: string;
  picture?: ScreenPicture;
  rarity?: keyof typeof RARITY;
  count?: number;
  price?: number;
  text?: string;
  /** HUD: the key that uses it */
  key?: string;
  /** Skill tree */
  level?: number;
  max?: number;
  needs?: string[];
}
export interface SettingRow { label: string; kind: 'switch' | 'slider' | 'choice'; on?: boolean; value?: number | string }
export interface ScreenContent {
  title?: string;
  subtitle?: string;
  text?: string;
  buttons?: string[];
  portrait?: ScreenPicture;
  logo?: ScreenPicture;
  background?: 'scene' | 'dim' | 'none' | ScreenPicture;
  name?: string;
  level?: number;
  health?: { value: number; max: number };
  mana?: { value: number; max: number };
  xp?: number;
  money?: number;
  /** null = no boss bar */
  boss?: { name: string; value: number } | null;
  quest?: { title: string; steps: Array<{ text: string; done?: boolean }> };
  items?: ScreenItem[];
  equipment?: ScreenItem[];
  stats?: Array<{ label: string; value: string }>;
  tabs?: Array<string | { name: string; rows: SettingRow[] }>;
  selected?: number;
  points?: number;
  choices?: string[];
  stars?: number;
}
export interface ScreenOptions extends KitOptions { screen: ScreenKind; upright?: boolean; language?: 'tr' | 'en'; content?: ScreenContent }

const WORDS = {
  tr: {
    game: 'EJDER VADİSİ', sub: 'Son muhafızın yolculuğu', menu: ['OYNA', 'YÜKLE', 'AYARLAR', 'ÇIKIŞ'], paused: 'DURAKLATILDI', pause: ['DEVAM ET', 'AYARLAR', 'ANA MENÜ'],
    hero: 'Valkor', level: 'Sv.', quest: 'Kuzey kapısı', steps: ['Anahtarı bul', 'Kapıyı aç', 'Muhafızı yen'], boss: 'Demir Muhafız',
    bag: 'ENVANTER', bagTabs: ['Hepsi', 'Silah', 'Zırh', 'İksir'], equip: 'KUŞAN', drop: 'BIRAK', stats: ['Hasar', 'Zırh', 'Can', 'Hız'], shop: 'MAĞAZA', shopTabs: ['Silahlar', 'İksirler', 'Özel'], buy: 'SATIN AL',
    skills: 'YETENEKLER', points: 'Yetenek puanı', learn: 'ÖĞREN', needs: 'Gerekli', who: 'Yaşlı Bilge', say: 'Kapının ardında ne olduğunu kimse bilmiyor. Gidenlerin hiçbiri dönmedi. Yine de gitmek istiyor musun?', choices: ['Hazırım.', 'Bana daha fazlasını anlat.', 'Şimdi değil.'],
    settings: 'AYARLAR', apply: 'UYGULA', reset: 'VARSAYILAN', reward: 'ÖDÜL KAZANDIN', take: 'TOPLA', won: 'ZAFER', wonSub: 'Demir Muhafız yenildi', lost: 'YENİLDİN', lostSub: 'Karanlık bu kez kazandı', rewards: 'Ödüller', wonStats: [['Süre', '04:32'], ['Yenilen düşman', '27'], ['Kazanılan deneyim', '1.250']], lostStats: [['Süre', '02:18'], ['Yenilen düşman', '11'], ['Düşmanın kalan canı', '%18']], next: 'DEVAM ET', again: 'TEKRAR DENE', home: 'ANA MENÜ',
  },
  en: {
    game: 'DRAGON VALE', sub: 'Journey of the last guardian', menu: ['PLAY', 'LOAD GAME', 'SETTINGS', 'QUIT'], paused: 'PAUSED', pause: ['RESUME', 'SETTINGS', 'MAIN MENU'],
    hero: 'Valkor', level: 'Lv.', quest: 'The north gate', steps: ['Find the key', 'Open the gate', 'Defeat the guardian'], boss: 'Iron Guardian',
    bag: 'INVENTORY', bagTabs: ['All', 'Weapons', 'Armor', 'Potions'], equip: 'EQUIP', drop: 'DROP', stats: ['Damage', 'Armor', 'Health', 'Speed'], shop: 'SHOP', shopTabs: ['Weapons', 'Potions', 'Special'], buy: 'BUY',
    skills: 'SKILLS', points: 'Skill points', learn: 'LEARN', needs: 'Needs', who: 'Old Sage', say: 'Nobody knows what lies behind the gate. None of those who went came back. Do you still want to go?', choices: ['I am ready.', 'Tell me more.', 'Not now.'],
    settings: 'SETTINGS', apply: 'APPLY', reset: 'DEFAULTS', reward: 'YOU GOT A REWARD', take: 'COLLECT', won: 'VICTORY', wonSub: 'The Iron Guardian has fallen', lost: 'DEFEAT', lostSub: 'Darkness won this time', rewards: 'Rewards', wonStats: [['Time', '04:32'], ['Enemies defeated', '27'], ['Experience', '1,250']], lostStats: [['Time', '02:18'], ['Enemies defeated', '11'], ['Enemy health left', '18%']], next: 'CONTINUE', again: 'TRY AGAIN', home: 'MAIN MENU',
  },
};
type Lang = 'tr' | 'en';
const say = (l: Lang, tr: string, en: string) => (l === 'tr' ? tr : en);

const goods = (l: Lang): ScreenItem[] => [
  { name: say(l, 'Ejder Kılıcı', 'Dragon Blade'), icon: 'sword', rarity: 'legendary', price: 1200, text: say(l, '+24 hasar. Vuruşlar 3 sn boyunca yakar.', '+24 damage. Hits burn for 3 s.') },
  { name: say(l, 'Can İksiri', 'Health Potion'), icon: 'potion', count: 12, price: 45, text: say(l, '50 can yeniler.', 'Restores 50 health.') },
  { name: say(l, 'Mavi Kalkan', 'Blue Shield'), icon: 'shield', rarity: 'rare', price: 640, text: say(l, '+18 zırh.', '+18 armor.') },
  { name: say(l, 'Mor Mücevher', 'Violet Gem'), icon: 'gem', rarity: 'epic', count: 3, price: 900, text: say(l, 'Silahlara takılır.', 'Fits into weapons.') },
  { name: say(l, 'Çelik Miğfer', 'Steel Helmet'), icon: 'helmet', rarity: 'uncommon', price: 320, text: say(l, '+9 zırh.', '+9 armor.') },
  { name: say(l, 'Büyü Kitabı', 'Spell Book'), icon: 'book', rarity: 'rare', price: 750, text: say(l, 'Ateş topu öğretir.', 'Teaches the fireball.') },
  { name: say(l, 'Altın Anahtar', 'Golden Key'), icon: 'key', price: 150, text: say(l, 'Kuzey kapısını açar.', 'Opens the north gate.') },
  { name: say(l, 'Hız Çizmesi', 'Swift Boots'), icon: 'boots', rarity: 'uncommon', price: 280, text: say(l, '+6 hız.', '+6 speed.') },
  { name: say(l, 'Harita', 'Map'), icon: 'map', price: 60, text: say(l, 'Gizli odaları gösterir.', 'Shows hidden rooms.') },
  { name: say(l, 'Güç Yüzüğü', 'Ring of Power'), icon: 'ring', rarity: 'epic', price: 1100, text: say(l, '+5 bütün özellikler.', '+5 to everything.') },
];
const skills = (l: Lang): ScreenItem[] => [
  { name: say(l, 'Kılıç ustalığı', 'Swordplay'), icon: 'sword', level: 3, max: 3, text: say(l, 'Kılıç hasarı artar.', 'More sword damage.') },
  { name: say(l, 'Güçlü vuruş', 'Heavy strike'), icon: 'bolt', level: 2, max: 3, needs: ['0'], text: say(l, 'Sersemleten ağır bir darbe.', 'A heavy blow that stuns.') },
  { name: say(l, 'Kalkan duvarı', 'Shield wall'), icon: 'shield', level: 1, max: 3, needs: ['0'], text: say(l, 'Önden gelen hasarı keser.', 'Stops damage from the front.') },
  { name: say(l, 'Çeviklik', 'Agility'), icon: 'boots', level: 0, max: 3, needs: ['0'], text: say(l, 'Daha hızlı koşarsın.', 'You run faster.') },
  { name: say(l, 'Alev kılıcı', 'Flame blade'), icon: 'flame', level: 1, max: 5, needs: ['1'], text: say(l, 'Vuruşlar düşmanı 3 sn yakar.', 'Hits burn the enemy for 3 s.') },
  { name: say(l, 'Kan emme', 'Life drain'), icon: 'drop', level: 0, max: 3, needs: ['1'], text: say(l, 'Hasarın bir kısmı can olur.', 'Part of the damage heals you.') },
  { name: say(l, 'Demir irade', 'Iron will'), icon: 'heart', level: 0, max: 3, needs: ['2'], text: say(l, 'En yüksek can artar.', 'More maximum health.') },
  { name: say(l, 'Gölge adımı', 'Shadow step'), icon: 'star', level: 0, max: 1, needs: ['3'], text: say(l, 'Düşmanın arkasına geçersin.', 'Appear behind the enemy.') },
  { name: say(l, 'Ejder öfkesi', 'Dragon rage'), icon: 'skull', level: 0, max: 1, needs: ['4', '5'], text: say(l, '10 sn boyunca iki kat hasar.', 'Double damage for 10 s.') },
];
const settings = (l: Lang): Array<{ name: string; rows: SettingRow[] }> => [
  { name: say(l, 'Görüntü', 'Video'), rows: [
    { label: say(l, 'Çözünürlük', 'Resolution'), kind: 'choice', value: '1920 x 1080' }, { label: say(l, 'Kalite', 'Quality'), kind: 'choice', value: say(l, 'Yüksek', 'High') },
    { label: say(l, 'Tam ekran', 'Full screen'), kind: 'switch', on: true }, { label: say(l, 'Dikey eşitleme', 'V-sync'), kind: 'switch' }, { label: say(l, 'Parlaklık', 'Brightness'), kind: 'slider', value: 60 }] },
  { name: say(l, 'Ses', 'Audio'), rows: [
    { label: say(l, 'Genel ses', 'Master'), kind: 'slider', value: 80 }, { label: say(l, 'Müzik', 'Music'), kind: 'slider', value: 55 }, { label: say(l, 'Efektler', 'Effects'), kind: 'slider', value: 90 }, { label: say(l, 'Altyazı', 'Subtitles'), kind: 'switch', on: true }] },
  { name: say(l, 'Oyun', 'Game'), rows: [
    { label: say(l, 'Zorluk', 'Difficulty'), kind: 'choice', value: 'Normal' }, { label: say(l, 'Ekran sarsıntısı', 'Screen shake'), kind: 'switch', on: true }, { label: say(l, 'Hasar sayıları', 'Damage numbers'), kind: 'switch', on: true }, { label: say(l, 'Fare hızı', 'Mouse speed'), kind: 'slider', value: 45 }] },
];

const number = (v: number, l: Lang) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, l === 'tr' ? '.' : ',');
/** Rough width of a text in the bold fonts of the kit */
const wide = (text: string, size: number) => text.length * size * 0.66;

class Builder {
  readonly out: Item[] = [];
  readonly W: number;
  readonly H: number;
  readonly l: Lang;
  readonly words: (typeof WORDS)['tr'];
  readonly c: ScreenContent;
  /** First free line inside a window, below its title */
  readonly top: number;
  private readonly used = new Set<string>();

  constructor(readonly o: ScreenOptions, readonly id: string) {
    this.W = o.upright ? 540 : 1280;
    this.H = o.upright ? 960 : 720;
    this.l = o.language ?? 'tr';
    this.words = WORDS[this.l];
    this.c = o.content ?? {};
    this.top = leftTitle(o.style) ? 82 : 58;
  }
  get tall() { return Boolean(this.o.upright); }

  key(name: string) {
    const base = `${this.id}_${name}`;
    let id = base;
    for (let i = 2; this.used.has(id); i++) id = `${base}${i}`;
    this.used.add(id);
    return id;
  }
  put(key: string, w: WidgetSpec, parent: string, more: Partial<SceneNode> = {}) {
    const made = buildWidget({ ...w, id: this.key(key) }, this.o, parent);
    Object.assign(made[0], more);
    this.out.push(...made);
    return made[0].id;
  }
  node(key: string, name: string, type: SceneNode['type'], parent: string | null, x: number, y: number, width: number, height: number, more: Partial<SceneNode> = {}) {
    const id = parent ? this.key(key) : this.id;
    this.out.push({ id, name, type, parentId: parent, x, y, width, height, fills: [], strokes: [], effects: [], clipContent: false, ...more });
    return id;
  }
  /** Holds things that keep to one side of the screen together */
  area(key: string, name: string, parent: string, x: number, y: number, width: number, height: number, anchor?: UiAnchor) {
    return this.node(key, name, 'frame', parent, x, y, width, height, anchor ? { anchor } : {});
  }
  write(key: string, text: string, role: TextRole, size: number, parent: string, x: number, y: number, width: number, height: number, align: 'left' | 'center' | 'right' = 'left', more: Partial<TextStyleConfig> & { color?: string; name?: string } = {}) {
    const { color, name, ...tx } = more;
    const l = textLook(role, this.tall ? Math.max(16, size) : size, this.o);
    return this.node(key, name ?? 'Text', 'text', parent, x, y, width, height, {
      fills: color ? [{ id: 'fill', type: 'solid', enabled: true, color, opacity: 1 }] : l.fills, skin: { style: this.o.style, part: 'text', role },
      text: { content: text, letterSpacing: 0, lineHeight: 1.25, textAlign: align, verticalAlign: 'middle', ...l.text, ...tx } as TextStyleConfig,
    });
  }
  /** Name of an item in the color of its rarity */
  heading(key: string, it: ScreenItem, size: number, parent: string, x: number, y: number, width: number, height: number, align: 'left' | 'center' = 'left') {
    const hex = it.rarity && RARITY[it.rarity];
    return this.write(key, it.name ?? '', 'body', size, parent, x, y, width, height, align, { name: 'Heading', fontWeight: 700, ...(hex ? { color: rareText(this.o.style, hex) } : {}) });
  }
  /** The whole picture inside a box, never squeezed */
  picture(key: string, p: ScreenPicture, parent: string, x: number, y: number, width: number, height: number, name: string, low = false) {
    const k = Math.min(width / p.width, height / p.height);
    const w = p.width * k;
    const h = p.height * k;
    return this.node(key, name, 'image', parent, x + (width - w) / 2, low ? y + height - h : y + (height - h) / 2, w, h, { assetId: p.assetId, imageUrl: p.imageUrl });
  }
  slot(key: string, it: ScreenItem | undefined, parent: string, x: number, y: number, size: number, more: { selected?: boolean; disabled?: boolean; empty?: string } = {}) {
    const icon = it && !it.picture ? it.icon : undefined;
    const id = this.put(key, { part: 'slot', width: size, x, y, icon, rarity: it?.rarity, disabled: more.disabled, name: it?.name ? `Slot ${it.name}` : 'Slot' }, parent);
    if (more.selected) this.out.find((n) => n.id === id)!.skin!.look = 'selected';
    if (it?.picture) this.picture(`${key}_pic`, it.picture, id, size * 0.14, size * 0.14, size * 0.72, size * 0.72, it.name ?? 'Item');
    if (!it && more.empty) this.node(`${key}_empty`, 'Empty', 'rectangle', id, size * 0.22, size * 0.22, size * 0.56, size * 0.56, { skin: { style: this.o.style, part: 'icon', icon: more.empty }, opacity: 0.28 });
    // Over the picture, so it comes last
    if (it?.count !== undefined) this.write(`${key}_count`, String(it.count), 'value', Math.max(12, Math.round(size * 0.22)), id, size * 0.3, size * 0.66, size * 0.6, size * 0.26, 'right', { name: 'Count' });
    return id;
  }
  /** Face of a person in a frame */
  face(key: string, parent: string, x: number, y: number, size: number, p?: ScreenPicture, icon = 'user') {
    const id = this.put(key, { part: 'slot', width: size, x, y, name: 'Portrait' }, parent, { componentTag: undefined, states: undefined });
    const n = Math.round(size * 0.1);
    const room = size - 2 * n;
    if (p && p.width > p.height) {
      // Wide shoulders are cut off at the frame, so that the face stays large
      const box = this.node(`${key}_box`, 'Face Box', 'frame', id, n, n, room, room, { clipContent: true });
      const w = (p.width / p.height) * room;
      this.picture(`${key}_pic`, p, box, (room - w) / 2, 0, w, room, 'Face', true);
    } else if (p) this.picture(`${key}_pic`, p, id, n, n, room, room, 'Face', true);
    else this.put(`${key}_pic`, { part: 'icon', icon, x: size * 0.2, y: size * 0.2, width: size * 0.6 }, id);
    return id;
  }
  money(key: string, amount: number, parent: string, x: number, y: number, width: number, anchor?: UiAnchor) {
    const id = this.node(key, 'Money', 'frame', parent, x, y, width, 34, { skin: { style: this.o.style, part: 'bar' }, ...(anchor ? { anchor } : {}) });
    this.put(`${key}_coin`, { part: 'icon', icon: 'coin', width: 30, x: 8, y: 2 }, id);
    this.write(`${key}_value`, number(amount, this.l), 'value', 17, id, 42, 0, width - 58, 34, 'right', { name: 'Amount' });
    return id;
  }
  /** Fits a word into a width by writing it smaller */
  fit(text: string, size: number, width: number) { return Math.max(this.tall ? 16 : 11, Math.min(size, Math.floor(width / Math.max(1, wide(text, 1))))); }

  root(name: string, usual: 'scene' | 'dim' | 'none') {
    const { W, H } = this;
    this.node('', name, 'frame', null, 0, 0, W, H, { clipContent: true });
    const bg = this.c.background ?? usual;
    if (typeof bg === 'object') {
      const k = Math.max(W / bg.width, H / bg.height);
      this.node('background', 'Background', 'image', this.id, (W - bg.width * k) / 2, (H - bg.height * k) / 2, bg.width * k, bg.height * k, { assetId: bg.assetId, imageUrl: bg.imageUrl, componentTag: 'cover' });
    } else if (bg === 'scene') this.node('background', 'Background', 'rectangle', this.id, 0, 0, W, H, { skin: { style: this.o.style, part: 'backdrop', ...(this.o.accent ? { accent: this.o.accent } : {}) }, componentTag: 'cover' });
    if (bg === 'dim' || (bg !== 'none' && usual === 'dim')) this.node('dim', 'Dim', 'rectangle', this.id, 0, 0, W, H, { fills: [{ id: 'fill', type: 'solid', enabled: true, color: '#05070c', opacity: 0.55 }], componentTag: 'dim' });
    return this.id;
  }
  window(title: string, width: number, height: number, dy = 0) {
    return this.put('window', { part: 'window', text: title, width, height, ...(this.tall ? { close: 61 } : {}), x: (this.W - width) / 2, y: (this.H - height) / 2 + dy }, this.id, { anchor: { horizontal: 'center', vertical: 'middle' } });
  }
  buttons(key: string, names: string[], parent: string, x: number, y: number, width: number, height: number, gap: number) {
    names.forEach((text, i) => this.put(`${key}${i + 1}`, { part: 'button', text, second: i > 0, x, y: y + i * (height + gap), width, height, fontSize: this.fit(text, Math.min(24, Math.round(height * 0.4)), width - 44) }, parent));
  }
  tabNames(usual: string[]) { return (this.c.tabs ?? usual).map((t) => (typeof t === 'string' ? t : t.name)); }
}

function mainMenu(b: Builder) {
  const { W, H, c, words, tall } = b;
  const root = b.root('Main Menu', 'scene');
  const names = c.buttons ?? words.menu;
  const side = !tall && (leftTitle(b.o.style) || c.portrait);
  const bw = tall ? 340 : 320;
  const bh = tall ? 64 : names.length > 5 ? 50 : 58;
  const gap = tall ? 14 : 12;
  const w = tall ? W - 60 : side ? 620 : 900;
  const x = side ? 80 : (W - w) / 2;
  const total = names.length * (bh + gap) - gap;
  const y0 = tall ? 120 : 78;
  const box = b.area('menu', 'Menu', root, x, y0, w, H - y0 - 60, { horizontal: side ? 'left' : 'center', vertical: 'middle' });
  const align = side ? 'left' : 'center';
  const title = c.title ?? words.game;
  if (c.logo) b.picture('logo', c.logo, box, side ? 0 : 60, 0, side ? 520 : w - 120, 170, 'Logo');
  else {
    b.write('title', title, 'title', b.fit(title, tall ? 74 : 82, w - 10), box, 0, 0, w, 110, align, { name: 'Game Title', wordWrap: false });
    b.write('subtitle', c.subtitle ?? words.sub, 'value', 20, box, 0, 108, w, 30, align, { name: 'Subtitle', fontWeight: 600, letterSpacing: 1 });
    b.put('line', { part: 'divider', x: side ? 0 : (w - 380) / 2, y: 146, width: 380 }, box);
  }
  b.buttons('button', names, box, side ? 0 : (w - bw) / 2, 190 + Math.max(0, (H - y0 - 60 - 190 - total) / 2 - (tall ? (c.portrait ? 150 : 60) : 12)), bw, bh, gap);
  if (c.portrait) b.picture('hero', c.portrait, root, tall ? 50 : 560, tall ? H - 330 : 120, tall ? 380 : 480, tall ? 330 : H - 120, 'Hero', true);
  const round = tall ? 62 : 44;
  const icons = b.area('corner', 'Corner', root, W - 3 * round - 42, H - round - 28, 3 * round + 18, round + 4, { horizontal: 'right', vertical: 'bottom' });
  ['trophy', 'sound', 'info'].forEach((icon, i) => b.put(`corner_${icon}`, { part: 'round-button', icon, width: round, x: i * (round + 8), y: 0 }, icons));
}

function pause(b: Builder) {
  const { c, words, top } = b;
  b.root('Pause', 'dim');
  const names = c.buttons ?? words.pause;
  const w = b.tall ? 420 : 400;
  const win = b.window(c.title ?? words.paused, w, top + names.length * 76 + 44);
  b.buttons('button', names, win, 60, top + 18, w - 120, 62, 14);
}

function hud(b: Builder) {
  const { W, H, c, words, tall, l } = b;
  const root = b.root('HUD', 'none');
  const health = c.health ?? { value: 720, max: 1000 };
  const mana = c.mana ?? { value: 180, max: 300 };
  const me = b.area('player', 'Player', root, 24, 22, tall ? 330 : 380, 100, { horizontal: 'left', vertical: 'top' });
  b.face('portrait', me, 0, 0, 92, c.portrait);
  b.write('name', `${c.name ?? words.hero}  ${words.level} ${c.level ?? 12}`, 'value', 17, me, 106, 0, tall ? 222 : 250, 24, 'left', { name: 'Name' });
  b.put('health', { part: 'bar', color: 'health', ...health, x: 104, y: tall ? 27 : 28, width: tall ? 224 : 260, height: tall ? 32 : 28, ...(tall ? { fontSize: 16 } : {}), name: 'Health Bar' }, me);
  b.put('mana', { part: 'bar', color: 'mana', ...mana, x: 104, y: tall ? 65 : 64, width: 200, height: tall ? 28 : 22, ...(tall ? { fontSize: 16 } : {}), name: 'Mana Bar' }, me);

  const mapSize = tall ? 132 : 156;
  const corner = b.area('map', 'Map', root, W - mapSize - 24, 22, mapSize, mapSize + 46, { horizontal: 'right', vertical: 'top' });
  const map = b.put('minimap', { part: 'slot', width: mapSize, name: 'Minimap' }, corner, { componentTag: undefined, states: undefined });
  b.node('minimap_icon', 'Map Icon', 'rectangle', map, mapSize * 0.28, mapSize * 0.28, mapSize * 0.44, mapSize * 0.44, { skin: { style: b.o.style, part: 'icon', icon: 'map' } });
  b.money('money', c.money ?? 2450, corner, 0, mapSize + 10, mapSize);

  const quest = c.quest ?? { title: words.quest, steps: words.steps.map((text, i) => ({ text, done: i === 0 })) };
  const qh = 52 + quest.steps.length * 28;
  const q = b.put('quest', { part: 'tooltip', title: quest.title, text: ' ', x: tall ? 24 : W - 284, y: tall ? 136 : mapSize + 88, width: 260, height: qh, name: 'Quest' }, root, { anchor: { horizontal: tall ? 'left' : 'right', vertical: 'top' } });
  b.out.splice(b.out.findIndex((n) => n.id === `${q}_body`), 1);
  quest.steps.forEach((s, i) => {
    b.put(`quest_dot${i + 1}`, { part: 'icon', icon: s.done ? 'check' : 'right', width: 16, x: 16, y: 46 + i * 28 }, q);
    b.write(`quest_step${i + 1}`, s.text, 'body', 15, q, 40, 42 + i * 28, 204, 24, 'left', { name: 'Step' });
    if (s.done) b.out[b.out.length - 1].opacity = 0.88;
  });

  if (c.boss !== null) {
    const boss = c.boss ?? { name: words.boss, value: 64 };
    const bw = tall ? 430 : 400;
    const area = b.area('boss', 'Boss', root, (W - bw) / 2, tall ? 300 : 20, bw, 62, { horizontal: 'center', vertical: 'top' });
    b.write('boss_name', boss.name, 'value', 19, area, 0, 0, bw, 26, 'center', { name: 'Boss Name' });
    b.put('boss_bar', { part: 'bar', color: 'health', value: boss.value, x: 0, y: 32, width: bw, height: 22, name: 'Boss Bar' }, area);
    b.put('boss_icon', { part: 'icon', icon: 'skull', width: 40, x: -26, y: 22 }, area);
  }

  const all = c.items ?? [{ icon: 'sword' }, { icon: 'flame', rarity: 'epic' as const }, { icon: 'shield' }, { icon: 'bolt', rarity: 'rare' as const }, { icon: 'potion', count: 5 }, { icon: 'potion', count: 2, rarity: 'uncommon' as const }];
  const size = tall ? 68 : 66;
  const row = tall ? Math.min(6, Math.max(3, Math.ceil(all.length / (all.length > 6 ? 2 : 1)))) : all.length;
  const lines = Math.ceil(all.length / row);
  const sw = row * (size + 10) - 10;
  const sh = lines * (size + 14) + 26;
  const bar = b.area('skills', 'Skill Bar', root, (W - sw) / 2, H - sh - 16, sw, sh, { horizontal: 'center', vertical: 'bottom' });
  all.forEach((it, i) => {
    const s = b.slot(`skill${i + 1}`, it, bar, (i % row) * (size + 10), Math.floor(i / row) * (size + 14), size);
    b.write(`skill${i + 1}_key`, it.key ?? String(i + 1), 'value', 14, s, 7, 4, 24, 18, 'left', { name: 'Key' });
  });
  b.put('xp', { part: 'bar', color: 'xp', value: c.xp ?? 42, x: 0, y: sh - 20, width: sw, height: 12, name: 'XP Bar' }, bar);
  void l;
}

/** Picture, name, words and buttons of the chosen item */
function details(b: Builder, it: ScreenItem, win: string, x: number, y: number, w: number, h: number, buttons: string[], lines: string[] = []) {
  const flat = h < 250;
  const box = b.node('detail', 'Details', 'frame', win, x, y, w, h, { skin: { style: b.o.style, part: 'tip' } });
  const s = flat ? 84 : 124;
  const wood = flat ? 0 : (w - s) / 2;
  b.slot('detail_slot', { ...it, count: undefined }, box, flat ? 20 : wood, 22, s);
  const tx = flat ? s + 38 : 18;
  const ty = flat ? 18 : s + 32;
  const tw = w - tx - 18;
  const align = flat ? 'left' : 'center';
  b.heading('detail_name', it, flat ? 19 : 22, box, tx, ty, tw, 26, align);
  b.write('detail_text', [it.text ?? '', ...lines].filter(Boolean).join('\n'), 'body', flat ? 15 : 17, box, tx, ty + (flat ? 30 : 38), tw, flat ? 60 : 130, align, { name: 'Description', verticalAlign: 'top', wordWrap: true });
  if (flat) buttons.forEach((text, i) => b.put(`detail_button${i + 1}`, { part: 'button', text, second: i > 0, x: 20 + i * ((w - 30) / buttons.length), y: h - 76, width: (w - 30) / buttons.length - 10, height: 61, fontSize: 18 }, box));
  else buttons.forEach((text, i) => b.put(`detail_button${i + 1}`, { part: 'button', text, second: i > 0, x: 20, y: h - 20 - (buttons.length - i) * 54 + 6, width: w - 40, height: 46, fontSize: b.fit(text, 18, w - 90) }, box));
}

function inventory(b: Builder) {
  const { W, H, c, words, tall, l, top } = b;
  b.root('Inventory', 'dim');
  const w = tall ? W - 44 : 1120;
  const h = tall ? 896 : 610;
  const win = b.window(c.title ?? words.bag, w, h, 10);
  void H;
  const items = c.items ?? goods(l);
  const worn = c.equipment ?? [goods(l)[4], undefined, goods(l)[7], goods(l)[0], goods(l)[2], goods(l)[9]] as Array<ScreenItem | undefined>;
  const empty = ['helmet', 'armor', 'boots', 'sword', 'shield', 'ring'];
  const m = tall ? 34 : 40;
  // Person with equipment on both sides
  const pw = tall ? w - 2 * m : 290;
  const person = b.area('person', 'Character', win, m, top + 4, pw, tall ? 310 : h - top - 44);
  const slot = 62;
  const mid = pw - 2 * slot - 24;
  const ph = 3 * (slot + 12) - 12;
  for (let i = 0; i < 6; i++) b.slot(`wear${i + 1}`, worn[i], person, i < 3 ? 0 : pw - slot, (i % 3) * (slot + 12), slot, { empty: empty[i] });
  if (c.portrait) b.picture('hero', c.portrait, person, slot + 12, 0, mid, ph, 'Hero', true);
  else b.put('hero', { part: 'icon', icon: 'user', width: Math.min(110, mid), x: slot + 12 + (mid - Math.min(110, mid)) / 2, y: (ph - 110) / 2 }, person);
  b.write('person_name', `${c.name ?? words.hero}  ${words.level} ${c.level ?? 12}`, 'body', 18, person, 0, ph + 8, pw, 26, 'center', { name: 'Name', fontWeight: 700 });
  const stats = c.stats ?? words.stats.map((label, i) => ({ label, value: ['148', '62', '1000', '+12%'][i] }));
  const cols = tall ? 2 : 1;
  stats.slice(0, tall ? 6 : 6).forEach((s, i) => {
    const cw = (pw - (cols - 1) * 40) / cols;
    const x = (i % cols) * (cw + 40);
    const y = ph + 44 + Math.floor(i / cols) * 27;
    b.write(`stat${i + 1}`, s.label, 'body', 15, person, x, y, cw * 0.6, 24, 'left', { name: 'Stat' });
    b.write(`stat${i + 1}_value`, s.value, 'body', 15, person, x + cw * 0.5, y, cw * 0.5, 24, 'right', { name: 'Stat Value', fontWeight: 700 });
  });
  if (!tall) b.money('money', c.money ?? 2450, person, 0, h - top - 44 - 40, 170);
  // Bag
  const gx = tall ? m : m + pw + 30;
  const gy = tall ? top + 324 : top + 4;
  const gw = tall ? w - 2 * m : 440;
  const gh = tall ? h - gy - 236 : h - top - 44;
  b.put('tabs', { part: 'tabs', items: b.tabNames(words.bagTabs), x: gx, y: gy, width: gw, height: tall ? 61 : 38, ...(tall ? { fontSize: 17 } : {}) }, win);
  if (tall) b.money('money', c.money ?? 2450, person, (pw - 160) / 2, 0, 160);
  const n = 6;
  const grid = gy + (tall ? 70 : 52);
  const cell = (gw + 10) / n;
  const lines = Math.max(Math.ceil(items.length / n), Math.floor((gh - (tall ? 72 : 50)) / cell));
  if (grid + lines * cell > (tall ? h - 214 : h - 20)) throw new Error(`At most ${n * Math.floor(((tall ? h - 214 : h - 20) - grid) / cell)} items fit in the bag. Show the rest on other pages.`);
  const at = Math.min(c.selected ?? 0, Math.max(0, items.length - 1));
  for (let i = 0; i < n * lines; i++) b.slot(`item${i + 1}`, items[i], win, gx + (i % n) * cell, grid + Math.floor(i / n) * cell, cell - 10, { selected: i === at && Boolean(items[i]) });
  if (items[at]) details(b, items[at], win, tall ? m : gx + gw + 30, tall ? h - 226 : top + 4, tall ? w - 2 * m : w - gx - gw - 30 - m, tall ? 194 : gh, [words.equip, words.drop]);
}

function shop(b: Builder) {
  const { W, c, words, tall, l, top } = b;
  b.root('Shop', 'dim');
  const w = tall ? W - 44 : 1060;
  const items = c.items ?? goods(l).slice(0, 8);
  const h = tall ? Math.min(900, top + 164 + (c.portrait ? 128 : 0) + Math.ceil(items.length / 2) * 230) : 610;
  const win = b.window(c.title ?? words.shop, w, h, 10);
  const m = tall ? 34 : 42;
  const face = c.portrait ? (tall ? 110 : 190) : 0;
  const left = tall ? m : m + (face ? face + 26 : 0);
  if (c.portrait) {
    b.face('seller', win, m, top + 8, face, c.portrait);
    b.write('seller_name', c.name ?? '', 'body', 17, win, tall ? m + face + 18 : m, tall ? top + 14 : top + face + 14, tall ? 220 : face, 26, tall ? 'left' : 'center', { name: 'Name', fontWeight: 700 });
    b.write('seller_text', c.text ?? '', 'body', 15, win, tall ? m + face + 18 : m, tall ? top + 42 : top + face + 42, tall ? w - 2 * m - face - 18 : face, tall ? 70 : 130, tall ? 'left' : 'center', { name: 'Greeting', verticalAlign: 'top', wordWrap: true });
  }
  const y0 = top + 6 + (tall && face ? face + 18 : 0);
  const gw = w - left - m;
  b.put('tabs', { part: 'tabs', items: b.tabNames(words.shopTabs), x: left, y: tall ? y0 + 46 : y0, width: tall ? gw : gw - 200, height: tall ? 61 : 40, ...(tall ? { fontSize: 18 } : {}) }, win);
  b.money('money', c.money ?? 2450, win, w - m - 170, y0 + (tall ? 0 : 2), 170);
  const list = y0 + (tall ? 118 : 54);
  const cols = tall ? 2 : face ? 3 : 4;
  const lines = Math.max(1, Math.ceil(items.length / cols));
  const cw = (gw - (cols - 1) * 14) / cols;
  const room = h - list - 38;
  const ch = Math.min(232, (room - (lines - 1) * 14) / lines);
  const buyHigh = tall ? 61 : 42;
  if (ch < buyHigh + 90) throw new Error(`At most ${cols * Math.floor((room + 14) / (buyHigh + 104))} goods fit. Show the rest on other pages.`);
  items.forEach((it, i) => {
    const card = b.node(`card${i + 1}`, `Card ${it.name ?? i + 1}`, 'frame', win, left + (i % cols) * (cw + 14), list + Math.floor(i / cols) * (ch + 14), cw, ch, { skin: { style: b.o.style, part: 'tip' } });
    const s = Math.max(44, Math.min(92, ch - buyHigh - 62));
    b.slot(`card${i + 1}_slot`, it, card, (cw - s) / 2, ch < 170 ? 9 : 14, s);
    b.heading(`card${i + 1}_name`, it, b.fit(it.name ?? '', 16, cw - 16), card, 8, s + (ch < 170 ? 10 : 18), cw - 16, 24, 'center');
    const price = number(it.price ?? 100, l);
    const buy = b.put(`card${i + 1}_buy`, { part: 'button', text: price, icon: 'coin', x: 18, y: ch - buyHigh - (ch < 170 ? 9 : 14), width: cw - 36, height: buyHigh, fontSize: 18 }, card);
    b.out.find((n) => n.id === buy)!.name = `Buy ${it.name ?? i + 1}`;
    // The coin keeps its own color on every button.
    const coin = b.out.find((n) => n.id === `${buy}_icon`);
    if (coin?.skin) coin.skin = { ...coin.skin, color: b.o.style === 'modern' ? coin.skin.color : undefined };
  });
}

function skillTree(b: Builder) {
  const { W, c, words, tall, l, top } = b;
  b.root('Skill Tree', 'dim');
  const w = tall ? W - 44 : 1080;
  const h = tall ? 896 : 620;
  const win = b.window(c.title ?? words.skills, w, h, 10);
  const list = c.items ?? skills(l);
  const find = (key: string) => {
    const i = list.findIndex((s) => s.name === key);
    return i >= 0 ? i : /^\d+$/.test(key) && Number(key) < list.length ? Number(key) : -1;
  };
  const parents = list.map((s) => (s.needs ?? []).map((k) => {
    const i = find(k);
    if (i < 0) throw new Error(`Skill "${s.name}" needs "${k}", which is not in the list.`);
    return i;
  }));
  const depth = list.map(() => -1);
  const deep = (i: number, way: number[]): number => {
    if (way.includes(i)) throw new Error(`Skills need each other in a circle: ${[...way, i].map((k) => list[k].name).join(' > ')}`);
    if (depth[i] < 0) depth[i] = parents[i].length ? 1 + Math.max(...parents[i].map((p) => deep(p, [...way, i]))) : 0;
    return depth[i];
  };
  list.forEach((_s, i) => deep(i, []));
  const levels = Math.max(...depth) + 1;
  const m = tall ? 30 : 40;
  const dw = tall ? w - 2 * m : 280;
  const area = { x: m, y: top + 44, w: tall ? w - 2 * m : w - 2 * m - dw - 24, h: tall ? h - top - 44 - 236 : h - top - 44 - 36 };
  b.write('points', `${words.points}: ${c.points ?? 3}`, 'body', 18, win, m + 4, top + 6, 320, 28, 'left', { name: 'Skill Points', fontWeight: 700 });
  const pitch = area.h / levels;
  const size = Math.min(72, pitch - 46);
  if (size < 34) throw new Error(`The tree is too deep: ${levels} levels. At most ${Math.floor(area.h / 80)} fit.`);
  const place = list.map(() => ({ x: 0, y: 0 }));
  for (let d = 0; d < levels; d++) {
    const row = list.map((_s, i) => i).filter((i) => depth[i] === d);
    const wish = (i: number) => (parents[i].length ? parents[i].reduce((a, p) => a + place[p].x, 0) / parents[i].length : 0);
    row.sort((p, q) => wish(p) - wish(q) || p - q);
    if (area.w / row.length < size + 8) throw new Error(`${row.length} skills in one row do not fit.`);
    // As close below their parents as the neighbors allow
    const step = Math.min(150, area.w / row.length);
    const xs: number[] = [];
    row.forEach((i, k) => xs.push(Math.max(d ? wish(i) - (row.filter((j) => wish(j) === wish(i)).length - 1) * step * 0.5 + row.filter((j) => wish(j) === wish(i)).indexOf(i) * step : (area.w - (row.length - 1) * step) / 2 + k * step, k ? xs[k - 1] + step : step / 2)));
    const over = xs[xs.length - 1] - (area.w - step / 2);
    if (over > 0) for (let k = row.length - 1, limit = area.w - step / 2; k >= 0; k--, limit -= step) xs[k] = Math.min(xs[k], limit);
    row.forEach((i, k) => { place[i] = { x: xs[k], y: d * pitch + 4 }; });
  }
  const tree = b.area('tree', 'Tree', win, area.x, area.y, area.w, area.h);
  const at = Math.min(c.selected ?? Math.max(0, list.findIndex((s) => (s.level ?? 0) > 0 && (s.level ?? 0) < (s.max ?? 1) && s.needs)), list.length - 1);
  const link = (lit: boolean, x: number, y: number, lw: number, lh: number) =>
    b.node('link', lit ? 'Link On' : 'Link', 'rectangle', tree, x, y, lw, lh, { skin: { style: b.o.style, part: 'link', ...(lit ? { look: 'selected' as const } : {}), ...(b.o.accent ? { accent: b.o.accent } : {}) } });
  const t = 6;
  const links = list.flatMap((s, i) => parents[i].map((p) => ({ i, p, lit: (s.level ?? 0) > 0 && (list[p].level ?? 0) > 0 }))).sort((x, y) => Number(x.lit) - Number(y.lit));
  for (const { i, p, lit } of links) {
    const from = { x: place[p].x, y: place[p].y + size + 22 };
    const to = { x: place[i].x, y: place[i].y };
    const bend = place[i].y - 11;
    if (Math.abs(from.x - to.x) < 2) link(lit, from.x - t / 2, from.y, t, to.y - from.y);
    else {
      link(lit, from.x - t / 2, from.y, t, bend - from.y + t / 2);
      link(lit, Math.min(from.x, to.x) - t / 2, bend - t / 2, Math.abs(from.x - to.x) + t, t);
      link(lit, to.x - t / 2, bend - t / 2, t, to.y - bend + t / 2);
    }
  }
  list.forEach((s, i) => {
    const open = parents[i].every((p) => (list[p].level ?? 0) > 0);
    const id = b.slot(`skill${i + 1}`, { ...s, count: undefined }, tree, place[i].x - size / 2, place[i].y, size, { selected: i === at, disabled: !open });
    if (!open) {
      for (const n of b.out) if (n.parentId === id) n.opacity = 0.4;
      b.put(`skill${i + 1}_lock`, { part: 'icon', icon: 'lock', width: size * 0.4, x: size * 0.64, y: size * 0.6 }, id);
    } else b.write(`skill${i + 1}_level`, `${s.level ?? 0}/${s.max ?? 1}`, 'value', Math.round(size * 0.2), id, size * 0.3, size * 0.7, size * 0.62, size * 0.24, 'right', { name: 'Level' });
    b.write(`skill${i + 1}_name`, s.name ?? '', 'body', 14, tree, place[i].x - 74, place[i].y + size + 2, 148, 20, 'center', { name: 'Skill Name', fontWeight: 700, wordWrap: false });
  });
  const chosen = list[at];
  const need = parents[at].filter((p) => !list[p].level).map((p) => list[p].name);
  details(b, chosen, win, tall ? m : w - m - dw, tall ? h - 226 : top + 8, dw, tall ? 196 : h - top - 48, [words.learn], [`${words.level} ${chosen.level ?? 0} / ${chosen.max ?? 1}`, need.length ? `${words.needs}: ${need.join(', ')}` : '']);
}

function dialog(b: Builder) {
  const { W, H, c, words, tall } = b;
  const root = b.root('Dialog', 'none');
  const w = tall ? W - 36 : 1080;
  const h = tall ? 270 : 196;
  const x = (W - w) / 2;
  const y = H - h - (tall ? 44 : 28);
  const face = tall ? 170 : 230;
  const box = b.area('dialog', 'Dialog Box', root, x, y, w, h, { horizontal: 'center', vertical: 'bottom' });
  const panel = b.put('panel', { part: 'panel', width: w, height: h }, box);
  const name = c.name ?? words.who;
  const tx = tall ? 44 : face + 44;
  b.face('portrait', box, tall ? 20 : 22, tall ? -face + 24 : h - face - 22, face, c.portrait);
  const nw = Math.max(200, wide(name, 20) + 80);
  b.put('name', { part: 'title', text: name, x: tall ? face + 34 : tx, y: b.o.style === 'modern' ? 12 : -22, width: nw, height: b.o.style === 'modern' ? 34 : 46 }, box);
  b.write('text', c.text ?? words.say, 'body', 20, panel, tx, b.o.style === 'modern' ? 54 : 44, w - tx - (tall ? 64 : 90), h - (tall ? 124 : 80), 'left', { name: 'Line', verticalAlign: 'top', wordWrap: true });
  b.put('next', { part: 'round-button', icon: 'right', width: tall ? 62 : 46, x: w - (tall ? 98 : 90), y: h - (tall ? 94 : 88) }, box);
  const choices = c.choices ?? words.choices;
  if (choices.length) {
    const cw = tall ? w : 420;
    const ch = tall ? 66 : 50;
    const list = b.area('choices', 'Choices', root, tall ? x : x + w - cw, y - 34 - (tall ? face - 10 : 0) - choices.length * (ch + 10), cw, choices.length * (ch + 10) - 10, { horizontal: tall ? 'center' : 'center', vertical: 'bottom' });
    choices.forEach((text, i) => b.put(`choice${i + 1}`, { part: 'button', text, second: true, x: 0, y: i * (ch + 10), width: cw, height: ch, fontSize: b.fit(text, tall ? 20 : 18, cw - 56) }, list));
  }
}

function settingsScreen(b: Builder) {
  const { W, c, words, tall, l, top } = b;
  b.root('Settings', 'dim');
  const usual = settings(l);
  const pages = (c.tabs ?? usual).map((t, i) => (typeof t === 'string' ? { name: t, rows: usual[i % usual.length].rows } : t));
  const most = Math.max(...pages.map((p) => p.rows.length), 1);
  const rh = tall ? 74 : 54;
  const w = tall ? W - 44 : 720;
  const tabHigh = tall ? 61 : 42;
  const h = top + 16 + tabHigh + most * rh + 106;
  if (h > b.H - 40) throw new Error(`At most ${Math.floor((b.H - 162 - top - tabHigh) / rh)} settings fit on one tab.`);
  const win = b.window(c.title ?? words.settings, w, h, 8);
  const m = tall ? 32 : 44;
  const on = Math.min(c.selected ?? 0, pages.length - 1);
  b.put('tabs', { part: 'tabs', items: pages.map((p) => p.name), active: on, x: m, y: top + 6, width: w - 2 * m, height: tabHigh, ...(tall ? { fontSize: 18 } : {}) }, win);
  const cw = tall ? 226 : 260;
  const aw = tall ? 61 : 36;
  const pw = w - 2 * m - 16;
  pages.forEach((p, n) => {
    const page = b.node(`page${n + 1}`, `Page ${p.name}`, 'frame', win, m + 8, top + 20 + tabHigh, pw, most * rh, { componentTag: 'tab-page', visible: n === on });
    p.rows.forEach((r, i) => {
      const y = i * rh;
      const key = `page${n + 1}_${i + 1}`;
      b.write(key, r.label, 'body', 18, page, 0, y, tall ? pw - cw - 8 : pw * 0.5, rh, 'left', { name: 'Label' });
      if (r.kind === 'switch') b.put(`${key}_switch`, { part: 'switch', on: r.on, x: pw - (tall ? 96 : 66), y: y + (rh - (tall ? 48 : 32)) / 2, ...(tall ? { width: 94, height: 48 } : {}), name: `Switch ${r.label}` }, page);
      else if (r.kind === 'slider') b.put(`${key}_slider`, { part: 'slider', value: Number(r.value ?? 50), x: pw - cw - 2, y: y + (rh - (tall ? 28 : 20)) / 2, width: cw, height: tall ? 28 : 20, name: `Slider ${r.label}` }, page);
      else {
        const box = b.area(`${key}_choice`, `Choice ${r.label}`, page, pw - cw - 2, y + (rh - aw - 2) / 2, cw, aw + 2);
        b.put(`${key}_back`, { part: 'round-button', icon: 'left', width: aw, x: 0, y: 1, name: 'Previous' }, box);
        b.write(`${key}_value`, String(r.value ?? ''), 'body', 17, box, aw + 2, 0, cw - 2 * aw - 4, aw + 2, 'center', { name: 'Value', fontWeight: 700 });
        b.put(`${key}_next`, { part: 'round-button', icon: 'right', width: aw, x: cw - aw, y: 1, name: 'Next' }, box);
      }
    });
  });
  const bw = (w - 2 * m - 20) / 2;
  const names = c.buttons ?? [words.apply, words.reset];
  names.slice(0, 2).forEach((text, i) => b.put(`button${i + 1}`, { part: 'button', text, second: i > 0, x: m + i * (bw + 20), y: h - (tall ? 94 : 90), width: bw, height: tall ? 62 : 52, fontSize: b.fit(text, 20, bw - 44) }, win));
}

function result(b: Builder, won: boolean) {
  const { W, H, c, words, tall, l } = b;
  const root = b.root(won ? 'Victory' : 'Defeat', 'dim');
  const title = c.title ?? (won ? words.won : words.lost);
  const w = tall ? W - 52 : 620;
  const stats = c.stats ?? (won ? words.wonStats : words.lostStats).map(([label, value]) => ({ label, value }));
  const rewards = c.items ?? (won ? [{ icon: 'coin', count: 450 }, { ...goods(l)[0] }, { ...goods(l)[1], count: 3 }, { ...goods(l)[3], count: undefined }] : []);
  const names = c.buttons ?? (won ? [words.next, words.home] : [words.again, words.home]);
  const slot = 72;
  const inside = 40 + stats.length * 32 + (rewards.length ? 40 + slot + 20 : 0) + 34;
  const head = 236;
  const total = head + inside + 84;
  if (total > H - 20) throw new Error(`Too much for one screen: at most ${stats.length - Math.ceil((total - H + 20) / 32)} stats fit.`);
  const box = b.area('result', 'Result', root, (W - w) / 2, (H - total) / 2, w, total, { horizontal: 'center', vertical: 'middle' });
  // Stars or a skull
  if (won) {
    const stars = Math.max(0, Math.min(3, c.stars ?? 3));
    [0, 1, 2].forEach((i) => {
      const s = i === 1 ? 104 : 80;
      b.put(`star${i + 1}`, { part: 'icon', icon: 'star', width: s, x: w / 2 - s / 2 + (i - 1) * 104, y: i === 1 ? 0 : 24, name: i < stars ? 'Star On' : 'Star' }, box, i < stars ? {} : { opacity: 0.22 });
    });
  } else b.put('skull', { part: 'icon', icon: 'skull', width: 104, x: (w - 104) / 2, y: 0 }, box);
  b.write('title', title, 'title', b.fit(title, 74, w), box, tall ? 0 : -60, 104, tall ? w : w + 120, 92, 'center', { name: 'Result Title', wordWrap: false });
  b.write('subtitle', c.subtitle ?? (won ? words.wonSub : words.lostSub), 'value', 19, box, 0, 192, w, 30, 'center', { name: 'Subtitle', fontWeight: 600 });
  const panel = b.put('panel', { part: 'panel', x: 0, y: head, width: w, height: inside }, box);
  stats.forEach((s, i) => {
    b.write(`stat${i + 1}`, s.label, 'body', 18, panel, tall ? 40 : 56, 38 + i * 32, w * 0.6, 30, 'left', { name: 'Stat' });
    b.write(`stat${i + 1}_value`, s.value, 'body', 18, panel, w * 0.62, 38 + i * 32, w * 0.38 - (tall ? 40 : 56), 30, 'right', { name: 'Stat Value', fontWeight: 700 });
  });
  if (rewards.length) {
    const y = 40 + stats.length * 32;
    b.put('line', { part: 'divider', x: 60, y: y + 8, width: w - 120 }, panel);
    const gap = Math.min(16, (w - 100 - rewards.length * slot) / Math.max(1, rewards.length - 1));
    if (gap < 4) throw new Error('At most 7 rewards fit.');
    const rw = rewards.length * (slot + gap) - gap;
    rewards.forEach((it, i) => b.slot(`reward${i + 1}`, it, panel, (w - rw) / 2 + i * (slot + gap), y + 34, slot));
  }
  const bw = (w - 20) / 2;
  names.slice(0, 2).forEach((text, i) => b.put(`button${i + 1}`, { part: 'button', text, second: i > 0, x: names.length > 1 ? i * (bw + 20) : (w - bw) / 2, y: total - 62, width: bw, height: 62, fontSize: b.fit(text, 22, bw - 44) }, box));
}

/** A chest with what comes out of it above. create_ui_fx lets it open. */
function reward(b: Builder) {
  const { W, H, c, words, tall, l } = b;
  const root = b.root('Reward', 'dim');
  const gifts = c.items ?? [{ ...goods(l)[1], count: 3 }, { ...goods(l)[0] }, { name: say(l, 'Altın', 'Gold'), icon: 'coin', count: 450 }];
  const row = tall ? 3 : 6;
  if (gifts.length > row * (tall ? 2 : 1)) throw new Error(`At most ${row * (tall ? 2 : 1)} rewards fit.`);
  const title = c.title ?? words.reward;
  const mid = { horizontal: 'center' as const, vertical: 'middle' as const };
  b.write('title', title, 'title', b.fit(title, tall ? 46 : 58, W - 60), root, 30, tall ? 70 : 34, W - 60, 84, 'center', { name: 'Reward Title', wordWrap: false });
  b.out[b.out.length - 1].anchor = mid;
  const size = tall ? 116 : 112;
  const cell = tall ? 160 : Math.min(200, (W - 80) / gifts.length);
  const lines = Math.ceil(gifts.length / row);
  const y0 = tall ? (lines > 1 ? 180 : 250) : 150;
  // Before the gifts, so that its rays lie behind them
  const big = tall ? 250 : 216;
  const chest = b.area('chest', 'Chest', root, (W - big) / 2, tall ? 530 : 372, big, big, mid);
  for (const state of ['closed', 'open']) b.node(`chest_${state}`, state === 'open' ? 'Chest Open' : 'Chest Closed', 'rectangle', chest, 0, 0, big, big, { skin: { style: b.o.style, part: 'icon', icon: state === 'open' ? 'chest-open' : 'chest' }, componentTag: `chest-${state}` });
  gifts.forEach((it, i) => {
    const line = Math.floor(i / row);
    const n = Math.min(row, gifts.length - line * row);
    const x = W / 2 + ((i % row) - (n - 1) / 2) * cell - cell / 2;
    const box = b.area(`gift${i + 1}`, 'Gift', root, x, y0 + line * (size + 62), cell, size + 50, mid);
    b.slot(`gift${i + 1}_slot`, it, box, (cell - size) / 2, 0, size);
    if (!it.name) return;
    const id = b.heading(`gift${i + 1}_name`, it, b.fit(it.name, 18, cell - 8), box, 0, size + 12, cell, 30, 'center');
    // Names stand on the dark veil, whatever the style is.
    const own = b.out.find((q) => q.id === id)!;
    const v = textLook('value', own.text!.fontSize, b.o);
    own.text = { ...own.text!, ...v.text, fontWeight: 700 };
    const hex = it.rarity && RARITY[it.rarity];
    own.fills = hex ? [{ id: 'fill', type: 'solid', enabled: true, color: hex === RARITY.epic ? '#cf8cff' : hex === RARITY.rare ? '#7db8ff' : hex, opacity: 1 }] : v.fills;
    own.skin = { ...own.skin!, role: 'value' };
  });
  const text = c.buttons?.[0] ?? words.take;
  const bw = tall ? 300 : 280;
  b.put('button1', { part: 'button', text, x: (W - bw) / 2, y: tall ? 830 : 622, width: bw, height: tall ? 66 : 62, fontSize: b.fit(text, 24, bw - 44) }, root, { anchor: mid });
}

/** All nodes of a screen, its frame first */
export function buildScreen(o: ScreenOptions, id = `ui_${o.screen.replace('-', '_')}_${Date.now().toString(36)}`): Item[] {
  const b = new Builder(o, id);
  switch (o.screen) {
    case 'main-menu': mainMenu(b); break;
    case 'pause': pause(b); break;
    case 'hud': hud(b); break;
    case 'inventory': inventory(b); break;
    case 'shop': shop(b); break;
    case 'skill-tree': skillTree(b); break;
    case 'dialog': dialog(b); break;
    case 'settings': settingsScreen(b); break;
    case 'victory': result(b, true); break;
    case 'defeat': result(b, false); break;
    case 'reward': reward(b); break;
    default: throw new Error(`Unknown screen "${o.screen}". There are ${SCREENS.join(', ')}.`);
  }
  return b.out;
}
