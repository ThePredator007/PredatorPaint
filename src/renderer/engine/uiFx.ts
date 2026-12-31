/**
 * Effects of the UI: light over buttons, rare items, damage numbers, bars that melt, cooldowns, rewards, screen changes.
 * Every effect is a function of time that returns pictures to lay on the part. unityUiFx.ts has the same formulas in C#.
 */
import type { UiFx, UiFxKind } from '@shared/types/scene';

export const UI_FX = ['shine', 'glow', 'damage', 'melt', 'cooldown', 'reveal', 'transition'] as const satisfies readonly UiFxKind[];
export const REVEAL_WAYS = ['pop', 'stamp', 'rise', 'unfold', 'fly', 'chest', 'count'] as const;
export const TRANSITION_WAYS = ['fade', 'wipe', 'iris', 'slices', 'burn', 'tiles'] as const;
export const DAMAGE_KINDS = ['hit', 'crit', 'heal', 'miss'] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number];

/** soft: painted light. toon: hard shapes with an outline. tech: lines and squares of light. */
export type Flavor = 'soft' | 'toon' | 'tech';
export const flavorOf = (style?: string): Flavor => (style === 'cartoon' ? 'toon' : style === 'hologram' ? 'tech' : 'soft');
const LIGHT: Record<string, string> = { stone: '#ffd27a', wood: '#ffdc94', gothic: '#ff8a4a', hologram: '#7fe9ff', cartoon: '#ffffff', modern: '#ffffff' };
export const lightOf = (fx: Pick<UiFx, 'color' | 'style'>) => fx.color ?? LIGHT[fx.style ?? 'stone'] ?? '#ffd27a';

export const TEXTURES = ['glow', 'ring', 'rays', 'star', 'bang', 'spark', 'band', 'halo', 'bit'] as const;
export type FxTexture = (typeof TEXTURES)[number];
export interface Quad {
  tex: FxTexture;
  /** Middle, from the middle of the part, y down */
  x: number; y: number; w: number; h: number;
  /** Degrees, clockwise */
  rot: number;
  color: string;
  a: number;
  /** Added light instead of paint */
  light: boolean;
  /** Halo: the picture is a frame of this width around the part */
  nine?: number;
}

/* ---------- time ---------- */
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (v: number) => { const p = clamp(v); return p * p * (3 - 2 * p); };
const out3 = (v: number) => 1 - (1 - clamp(v)) ** 3;
/** Runs past the end and comes back */
const back = (v: number) => { const u = clamp(v) - 1; return 1 + 2.7 * u * u * u + 1.7 * u * u; };
const mod = (a: number, b: number) => a - Math.floor(a / b) * b;
/** The same dice in the studio and in Unity */
export const DICE = [0.12, 0.87, 0.43, 0.65, 0.29, 0.94, 0.51, 0.08, 0.76, 0.34, 0.99, 0.21, 0.58, 0.83, 0.03, 0.69, 0.47, 0.16, 0.91, 0.38, 0.72, 0.25, 0.55, 0.8, 0.1, 0.61, 0.96, 0.32, 0.49, 0.74, 0.19, 0.89];
const dice = (i: number) => DICE[((i % 32) + 32) % 32];

export const FX_DEFAULTS: Record<UiFxKind, { every: number; seconds: number }> = {
  shine: { every: 4, seconds: 0.8 }, glow: { every: 3.6, seconds: 2.4 }, damage: { every: 3.6, seconds: 1 }, melt: { every: 4.2, seconds: 0.5 },
  cooldown: { every: 0, seconds: 5 }, reveal: { every: 0, seconds: 0 }, transition: { every: 0, seconds: 0.7 },
};
const WAY_SECONDS: Record<string, number> = { pop: 0.36, stamp: 0.24, rise: 0.4, unfold: 0.34, fly: 0.55, chest: 1, count: 0.9 };
export const secondsOf = (fx: UiFx) => fx.seconds ?? (fx.kind === 'reveal' ? (WAY_SECONDS[fx.way ?? 'pop'] ?? 0.36) : FX_DEFAULTS[fx.kind].seconds);
export const everyOf = (fx: UiFx) => fx.every ?? FX_DEFAULTS[fx.kind].every;

const quad = (tex: FxTexture, x: number, y: number, w: number, h: number, rot: number, color: string, a: number, light: boolean): Quad => ({ tex, x, y, w, h, rot, color, a: clamp(a), light });
/** A glint: its color around a white middle */
function glint(to: Quad[], x: number, y: number, size: number, rot: number, color: string, a: number, f: Flavor) {
  if (a <= 0.01 || size <= 0.5) return;
  to.push(quad('star', x, y, size, size, rot, f === 'toon' ? '#fff6c0' : color, a, f !== 'toon'));
  if (f !== 'toon') to.push(quad('star', x, y, size * 0.55, size * 0.55, rot, '#ffffff', a, true));
}

/** Flash, ring and sparks. u = size of the thing, t = seconds since it went off. */
export function burst(to: Quad[], t: number, u: number, color: string, f: Flavor, strength = 1, seed = 0) {
  if (t < 0 || t > 0.9) return;
  const light = f !== 'toon';
  if (t < 0.32) to.push(quad('glow', 0, 0, u * 2.6, u * 2.6, 0, light ? color : '#ffffff', (1 - t / 0.32) ** 1.5 * 0.95 * strength, light));
  if (t < 0.5) {
    const s = u * (0.7 + 2 * out3(t / 0.5));
    to.push(quad('ring', 0, 0, s, s, 0, light ? color : '#ffffff', (1 - t / 0.5) * 0.9 * strength, light));
  }
  const n = Math.round(8 + 6 * strength);
  for (let i = 0; i < n; i++) {
    const life = 0.45 + 0.4 * dice(i + seed);
    if (t > life) continue;
    const p = t / life;
    const turn = (i + 0.7 * dice(i * 3 + seed)) * ((2 * Math.PI) / n);
    const far = u * (0.35 + (0.75 + 0.75 * dice(i * 5 + 1 + seed)) * out3(p));
    const x = Math.cos(turn) * far;
    const y = Math.sin(turn) * far + (f === 'toon' ? 0.9 : 0.35) * u * p * p;
    if (f === 'toon') to.push(quad('bit', x, y, u * 0.17, u * 0.17, turn * 57 + t * 500, ['#ffd23c', '#ff5a7a', '#5ad0ff', '#7be36a'][i % 4], (1 - p) * 3, false));
    else {
      const long = u * (0.34 - 0.2 * p) * (0.7 + 0.6 * dice(i + 9));
      to.push(quad(f === 'tech' ? 'bit' : 'spark', x, y, f === 'tech' ? u * 0.08 : long, u * 0.08, f === 'tech' ? 0 : (turn * 180) / Math.PI, i % 3 ? color : '#ffffff', (1 - p) * 1.2, true));
    }
  }
}

function rays(to: Quad[], t: number, u: number, color: string, f: Flavor, a: number) {
  if (t < 0 || a <= 0) return;
  const grow = back(t / 0.5);
  const light = f !== 'toon';
  to.push(quad('rays', 0, 0, u * 3.4 * grow, u * 3.4 * grow, t * 14, light ? color : '#ffdf4a', a * 0.8, light));
  to.push(quad('rays', 0, 0, u * 2.6 * grow, u * 2.6 * grow, -t * 9 + 40, light ? color : '#ffffff', a * 0.35, light));
  if (light) to.push(quad('glow', 0, 0, u * 2.2 * grow, u * 2.2 * grow, 0, color, a * 0.5, true));
}

/* ---------- what lies on a part ---------- */
export interface Overlay {
  /** Cut off at the shape of the part */
  masked: Quad[];
  front: Quad[];
  back: Quad[];
}
const none = (): Overlay => ({ masked: [], front: [], back: [] });

function sweep(o: Overlay, t: number, w: number, h: number, color: string, f: Flavor, seconds: number, strength: number, glints: boolean) {
  const p = t / seconds;
  if (p >= 0 && p <= 1) {
    const e = p * 0.6 + smooth(p) * 0.4;
    const a = Math.sqrt(Math.sin(Math.PI * p)) * strength;
    if (f === 'tech') o.masked.push(quad('band', 0, -h * 0.9 + 1.8 * h * e, h * 0.9, w * 1.3, 90, color, a * 0.7, true));
    else {
      const bw = clamp(h * 1.5, 24, w * 0.9);
      o.masked.push(quad('band', -w / 2 - bw + (w + 2 * bw) * e, 0, bw, h * 2.4, 22, color, a * (f === 'toon' ? 0.75 : 0.62), f !== 'toon'));
    }
  }
  // The light catches a corner when it leaves.
  const q = (t - seconds * 0.72) / 0.5;
  if (glints && q > 0 && q < 1) glint(o.front, w / 2 - Math.min(w, h) * 0.14, -h / 2 + Math.min(w, h) * 0.12, clamp(Math.min(w, h) * 1.05, 18, 90) * Math.sin(Math.PI * q), 40 * q - 20, color, Math.sin(Math.PI * q) * strength, f);
}

export function shineAt(fx: UiFx, time: number, w: number, h: number): Overlay {
  const o = none();
  const t = time - (fx.delay ?? 0);
  if (t >= 0) sweep(o, mod(t, everyOf(fx)), w, h, lightOf(fx), flavorOf(fx.style), secondsOf(fx), fx.strength ?? 1, true);
  return o;
}

/** A rare thing: its border breathes, glints wander along it, dust rises. */
export function glowAt(fx: UiFx, time: number, w: number, h: number): Overlay {
  const o = none();
  const t = time - (fx.delay ?? 0);
  if (t < 0) return o;
  const f = flavorOf(fx.style);
  const color = lightOf(fx);
  const k = fx.strength ?? 1;
  const u = Math.min(w, h);
  const breath = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / secondsOf(fx));
  const pad = u * (0.2 + 0.1 * breath);
  o.front.push({ ...quad('halo', 0, 0, w + 2 * pad, h + 2 * pad, 0, color, (0.35 + 0.6 * breath) * k, f !== 'toon'), nine: pad });
  if (f === 'toon') o.front[0].a *= 0.8;
  const n = Math.round(2 + 3 * k);
  for (let i = 0; i < n; i++) {
    const cycle = 1.5 + 0.7 * dice(i * 7);
    const at = t / cycle + dice(i);
    const q = mod(at, 1) / 0.6;
    if (q >= 1) continue;
    const round = Math.floor(at);
    const along = mod(dice(i * 5 + round * 3) + i / n, 1) * 4;
    const side = Math.floor(along);
    const s = along - side - 0.5;
    const [x, y] = side === 0 ? [s * w, -h / 2] : side === 1 ? [w / 2, s * h] : side === 2 ? [-s * w, h / 2] : [-w / 2, -s * h];
    glint(o.front, x * 0.94, y * 0.94, u * (0.32 + 0.26 * dice(i + round)) * Math.sin(Math.PI * q), q * 45, color, Math.sin(Math.PI * q) * Math.min(1, 0.6 + 0.4 * k), f);
  }
  if (f !== 'toon') for (let i = 0; i < 5; i++) {
    const q = mod(t / (1.8 + dice(i * 3 + 2)) + dice(i + 4), 1);
    const size = u * (0.05 + 0.05 * dice(i * 2));
    o.front.push(quad('bit', (dice(i * 9 + 1) - 0.5) * w * 0.9 + Math.sin(t * 2 + i) * u * 0.04, h * (0.5 - 0.95 * q), size, size, 0, color, Math.sin(Math.PI * q) * 0.9 * k, true));
  }
  sweep(o, mod(t + 1, everyOf(fx)), w, h, color, f, 0.8, 0.7 * k, false);
  return o;
}

/* ---------- entrances ---------- */
export interface Pose { scaleX: number; scaleY: number; a: number; dx: number; dy: number; rot: number; before: boolean; done: boolean }
export const RAYS_FROM = 0.75;

export function revealAt(fx: UiFx, time: number, w: number, h: number): { pose: Pose; overlay: Overlay } {
  const way = fx.way ?? 'pop';
  const seconds = secondsOf(fx);
  const t = time - (fx.delay ?? 0);
  const p = clamp(t / seconds);
  const after = t - seconds;
  const pose: Pose = { scaleX: 1, scaleY: 1, a: t < 0 && way !== 'chest' ? 0 : 1, dx: 0, dy: 0, rot: 0, before: false, done: t >= seconds };
  const size = (s: number) => { pose.scaleX = s; pose.scaleY = s; };
  const o = none();
  const f = flavorOf(fx.style);
  const color = lightOf(fx);
  const k = fx.strength ?? 0;
  const u = Math.min(w, h);
  // The moment it lands
  let hit = t - seconds * 0.45;
  if (t >= 0 || way === 'chest') {
    if (way === 'pop') { size(Math.max(0.01, back(p))); pose.a = clamp(p * 4); }
    else if (way === 'stamp') {
      size(2.5 - 1.5 * p * p);
      pose.a = clamp(p * 2.5);
      if (after > 0) size(1 - 0.13 * Math.exp(-9 * after) * Math.cos(26 * after));
      hit = after;
    } else if (way === 'rise') { pose.dy = (1 - out3(p)) * 30; pose.a = smooth(p); }
    else if (way === 'unfold') { pose.scaleY = Math.max(0.01, back(p)); pose.a = clamp(p * 4); }
    else if (way === 'fly') {
      const e = smooth(p) * 0.5 + out3(p) * 0.5;
      pose.dx = (1 - e) * (fx.fromX ?? 0);
      pose.dy = (1 - e) * (fx.fromY ?? 0) - Math.sin(Math.PI * e) * u * 0.9;
      size(0.15 + 0.85 * back(p));
      pose.rot = (1 - e) * ((fx.fromX ?? 0) < 0 ? -160 : 160);
      pose.a = clamp(p * 6);
      hit = after + 0.06;
    } else if (way === 'chest') {
      const s = clamp(t / seconds);
      pose.before = t < seconds;
      if (pose.before) {
        pose.rot = Math.sin(t * 44) * 5 * s * s;
        pose.dx = Math.sin(t * 57) * u * 0.02 * s;
        pose.scaleX = 1 + 0.08 * s * s;
        pose.scaleY = 1 - 0.1 * s * s;
      } else {
        const b = 0.3 * Math.exp(-7 * after) * Math.cos(18 * after);
        pose.scaleX = 1 - b * 0.6;
        pose.scaleY = 1 + b;
      }
      if (t > 0 && pose.before) o.back.push(quad('glow', 0, 0, u * 1.9, u * 1.9, 0, color, 0.55 * s * s, f !== 'toon'));
      hit = after;
    }
  }
  if (k > 0) {
    burst(o.front, hit, u, color, f, k, Math.round((fx.delay ?? 0) * 10));
    if (k >= RAYS_FROM) rays(o.back, hit, u, color, f, k * 0.75);
  }
  return { pose, overlay: o };
}

/** "1.250" while it counts up. Times such as 04:32 and words stay as they are. */
export function countText(text: string, p: number): string {
  const m = /^([^\d:]*)(\d[\d.,]*)([^\d:]*)$/.exec(text);
  if (!m || p >= 1) return text;
  const mark = /[.,](?=\d{3}(\D|$))/.exec(m[2])?.[0];
  if (!mark && /[.,]/.test(m[2])) return text;
  const whole = Number(m[2].replace(/[.,]/g, ''));
  const now = String(Math.round(whole * out3(p)));
  return m[1] + (mark ? now.replace(/\B(?=(\d{3})+$)/g, mark) : now) + m[3];
}

/* ---------- bars ---------- */
export interface Melt { value: number; ghost: number; hit: number; shake: number }
/** Shown in the studio: two hits, the lost part melts, then it fills again. */
export function meltAt(fx: UiFx, time: number, full: number): Melt {
  const t = mod(Math.max(0, time - (fx.delay ?? 0)), everyOf(fx));
  const seconds = secondsOf(fx);
  const [one, two] = [full * 0.74, full * 0.36];
  const step = (from: number, to: number, at: number, long: number) => from + (to - from) * out3((t - at) / long);
  let value = full;
  if (t >= 0.5) value = step(full, one, 0.5, 0.12);
  if (t >= 1.05) value = step(one, two, 1.05, 0.12);
  if (t >= 3) value = step(two, full, 3, 0.7);
  let ghost = full;
  if (t >= 1.5) ghost = full + (two - full) * smooth((t - 1.5) / seconds);
  const hit = t >= 3 ? 9 : t >= 1.05 ? t - 1.05 : t >= 0.5 ? t - 0.5 : 9;
  return { value, ghost: Math.max(value, ghost), hit, shake: Math.sin(hit * 75) * 3 * Math.exp(-9 * hit) };
}
/** Sparks where the bar was cut, a red pulse when little is left. x = end of the filling from the middle */
export function meltOverlay(fx: UiFx, time: number, w: number, h: number, value: number, hit: number, x: number, y = 0): Overlay {
  const o = none();
  const f = flavorOf(fx.style);
  const list: Quad[] = [];
  const u = Math.min(w, h);
  burst(list, hit, u * 0.9, fx.color ?? '#ffdf9a', f, 0.5, 3);
  o.front.push(...list.map((q) => ({ ...q, x: q.x + x, y: q.y + y })));
  if (hit < 0.14) o.masked.push(quad('glow', 0, 0, w + 8 * u, h + 8 * u, 0, '#ffffff', (1 - hit / 0.14) * 0.65, true));
  if (value < 0.3 && value > 0) {
    const beat = Math.max(0, Math.sin(time * 7)) ** 2;
    o.front.push({ ...quad('halo', 0, 0, w + u * 1.3, h + u * 1.3, 0, '#ff2a2a', 0.25 + 0.7 * beat, f !== 'toon'), nine: u * 0.65 });
  }
  return o;
}

/* ---------- cooldown ---------- */
export interface Cooldown { left: number; seconds: number; overlay: Overlay }
/** since = seconds after the skill was used */
export function cooldownAt(fx: UiFx, since: number, w: number, h: number): Cooldown {
  const total = secondsOf(fx);
  const o = none();
  const left = since < 0 ? 0 : clamp(1 - since / total);
  const f = flavorOf(fx.style);
  const color = lightOf(fx);
  const u = Math.min(w, h);
  if (left > 0) {
    // The edge of the shadow glows.
    const turn = (1 - left) * 2 * Math.PI - Math.PI / 2;
    const long = u * 0.72;
    o.masked.push(quad('spark', Math.cos(turn) * long * 0.5, Math.sin(turn) * long * 0.5, long, u * 0.13, (turn * 180) / Math.PI, color, 0.95, f !== 'toon'));
  } else if (since >= 0) {
    const t = since - total;
    if (t < 0.35) o.masked.push(quad('glow', 0, 0, w * 2.6, h * 2.6, 0, '#ffffff', (1 - t / 0.35) * 0.95, true));
    burst(o.front, t, u * 0.75, color, f, 0.6, 5);
    if (t < 0.6) o.front.push({ ...quad('halo', 0, 0, w + u * 0.5, h + u * 0.5, 0, color, 1 - t / 0.6, f !== 'toon'), nine: u * 0.25 });
  }
  return { left, seconds: left * total, overlay: o };
}
/** In the studio long waits are shown in three seconds. */
export function cooldownDemo(fx: UiFx, time: number): number {
  const total = secondsOf(fx);
  const shown = Math.min(3, total);
  const t = mod(Math.max(0, time - (fx.delay ?? 0)), everyOf(fx) || shown + 1.4) - 0.4;
  return t < 0 ? -1 : t < shown ? (t / shown) * total : total + t - shown;
}

/* ---------- damage numbers ---------- */
export const DAMAGE_LIFE: Record<DamageKind, number> = { hit: 0.95, crit: 1.25, heal: 1.2, miss: 0.85 };
export function numberAt(kind: DamageKind, t: number, side: number): { x: number; y: number; scale: number; a: number; rot: number } {
  const life = DAMAGE_LIFE[kind];
  const a = t < 0 || t > life ? 0 : 1 - smooth((t - life * 0.65) / (life * 0.35));
  const pop = (big: number) => (t < 0.09 ? 0.4 + (big - 0.4) * (t / 0.09) : 1 + (big - 1) * Math.exp(-13 * (t - 0.09)));
  if (kind === 'crit') {
    const land = t - 0.12;
    return {
      x: land > 0 ? Math.sin(land * 85) * 7 * Math.exp(-8 * land) : 0, y: -34 * out3(t / life), rot: -6 * side,
      scale: land < 0 ? 2.8 - 1.8 * (t / 0.12) ** 2 : 1 + 0.2 * Math.exp(-7 * land) * Math.cos(28 * land), a: a * clamp(t / 0.05),
    };
  }
  if (kind === 'heal') return { x: Math.sin(t * 5) * 6, y: -70 * out3(t / life), rot: 0, scale: pop(1.25), a };
  if (kind === 'miss') return { x: side * 40 * out3(t / life), y: -16 * out3(t / life), rot: side * 8, scale: pop(1.1), a: a * 0.9 };
  return { x: side * 74 * t, y: -190 * t + 200 * t * t, rot: 0, scale: pop(1.45), a };
}
/** Behind a number. size = height of its letters */
export function numberOverlay(kind: DamageKind, t: number, size: number, style: string | undefined): Quad[] {
  const o: Quad[] = [];
  const f = flavorOf(style);
  const light = f !== 'toon';
  if (kind === 'crit' && t >= 0.1 && t < 0.75) {
    const p = (t - 0.1) / 0.65;
    const s = size * (2.4 + 1.5 * out3(p * 2.5));
    o.push(quad('bang', 0, 0, s * 1.5, s, p * 8 - 4, light ? '#ff5a1c' : '#ff3b30', (1 - p) * 1.4, light));
    if (light) o.push(quad('glow', 0, 0, s * 1.7, s * 1.2, 0, '#ff3a10', (1 - p) * 0.7, true));
    burst(o, t - 0.1, size * 1.1, light ? '#ffb04a' : '#ffd23c', f, 0.7, 11);
  }
  if (kind === 'heal') for (let i = 0; i < 5; i++) {
    const p = (t - i * 0.08) / 0.8;
    if (p <= 0 || p >= 1) continue;
    glint(o, (dice(i * 3) - 0.5) * size * 3, size * (0.7 - 1.6 * p), size * 0.5 * Math.sin(Math.PI * p), 0, '#5dff8c', Math.sin(Math.PI * p), f);
  }
  return o;
}
export const DAMAGE_DEMO: Array<{ kind: DamageKind; at: number; side: number; text: string; x?: number }> = [
  { kind: 'hit', at: 0.2, side: -1, text: '148', x: -34 }, { kind: 'hit', at: 0.5, side: 1, text: '96', x: 34 }, { kind: 'crit', at: 0.95, side: 1, text: '412!' },
  { kind: 'miss', at: 1.9, side: 1, text: '', x: 70 }, { kind: 'heal', at: 2.3, side: 1, text: '+50' },
];

/* ---------- screen change ---------- */
export type TransitionWay = (typeof TRANSITION_WAYS)[number];
const VEIL: Record<string, { way: TransitionWay; color: string; edge: string }> = {
  stone: { way: 'wipe', color: '#17120e', edge: '#ffc258' }, wood: { way: 'slices', color: '#24160b', edge: '#e8b45c' }, gothic: { way: 'burn', color: '#0a0506', edge: '#ff5a1e' },
  hologram: { way: 'tiles', color: '#03131c', edge: '#4fe4ff' }, cartoon: { way: 'iris', color: '#2b1a4a', edge: '#ffd23c' }, modern: { way: 'wipe', color: '#0b0f16', edge: '#ffffff' },
};
export function veilOf(fx: UiFx) {
  const v = VEIL[fx.style ?? 'stone'] ?? VEIL.stone;
  const way = (fx.way as TransitionWay) ?? v.way;
  const toon = fx.style === 'cartoon';
  // Width of the colored border between covered and open, and of its clean edge
  const soft = { fade: 1, wipe: 0.12, iris: 0.07, slices: 0.09, burn: 0.13, tiles: 0.1 }[way];
  const aa = toon ? 0.006 : { fade: 1, wipe: 0.05, iris: 0.03, slices: 0.012, burn: 0.02, tiles: 0.012 }[way];
  return { way, color: v.color, edge: fx.color ?? v.edge, soft, aa, hard: toon };
}
/** How much is covered: opens at the start, closes at the end of the cycle */
export function coverAt(fx: UiFx, time: number, end: number): number {
  const s = secondsOf(fx);
  if (time < s) return 1 - smooth(time / s);
  return time > end - s ? smooth((time - end + s) / s) : 0;
}

const lattice = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [smooth(x - i), smooth(y - j)];
  const top = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * u;
  return top + (lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * u - top) * v;
}
const cloud = (x: number, y: number) => noise(x, y) * 0.5 + noise(x * 2.1 + 5, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 9) * 0.15 + noise(x * 9, y * 9) * 0.08;

const maps = new Map<string, Uint8Array>();
/** When each place is covered, 0 = first, 255 = last. The same picture goes to Unity. */
export function veilMap(way: TransitionWay, w: number, h: number): Uint8Array {
  const key = `${way}|${w}|${h}`;
  const old = maps.get(key);
  if (old) return old;
  const v = new Float32Array(w * h);
  const wide = w / h;
  let [low, high] = [Infinity, -Infinity];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const [a, b] = [(x + 0.5) / w, (y + 0.5) / h];
    const far = Math.hypot((a - 0.5) * wide, b - 0.5) / Math.hypot(wide / 2, 0.5);
    let o = 0;
    if (way === 'wipe') o = a * wide + b * 0.45 + (cloud(a * wide * 3, b * 11) - 0.5) * 0.35;
    else if (way === 'iris') o = 1 - far;
    else if (way === 'slices') { const s = (a * wide + b * 0.35) * 4; o = (s - Math.floor(s)) * 0.7 + a * 0.6; }
    else if (way === 'burn') o = cloud(a * wide * 5, b * 5) * 1.5 + (1 - far) * 0.55;
    else if (way === 'tiles') {
      const [tx, ty] = [a * wide * 9, b * 9];
      o = lattice(Math.floor(tx), Math.floor(ty)) * 0.5 + a * 0.6 + Math.max(Math.abs(tx - Math.floor(tx) - 0.5), Math.abs(ty - Math.floor(ty) - 0.5)) * 0.35;
    }
    v[i] = o;
    low = Math.min(low, o);
    high = Math.max(high, o);
  }
  const out = Uint8Array.from(v, (o) => (high > low ? Math.round(((o - low) / (high - low)) * 255) : 0));
  maps.set(key, out);
  return out;
}

/* ---------- pictures ---------- */
export const TEXTURE_SIZE = 256;
const cut = (d: number, w = 0.014) => clamp(0.5 - d / w); // inside of a shape, with a clean edge
const beams = (n: number, odd: number, turn: number) => {
  let best = 0;
  for (let i = 0; i < n; i++) {
    const at = ((i + odd * (dice(i * 3) - 0.5)) / n) * 2 * Math.PI;
    const width = (Math.PI / n) * (odd ? 0.25 + 0.55 * dice(i * 7 + 2) : 0.5);
    const d = Math.abs(mod(turn - at + Math.PI, 2 * Math.PI) - Math.PI);
    best = Math.max(best, odd ? Math.exp(-((d / width) ** 2)) * (0.55 + 0.45 * dice(i)) : cut(d - width, 0.03));
  }
  return best;
};
const starEdge = (x: number, y: number) => Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y)); // 1 on a star with four curved points
const spikes = (turn: number, n: number) => { const s = (mod(turn, 2 * Math.PI) / (2 * Math.PI)) * n; const i = Math.floor(s); return 0.56 + (1 - Math.abs((s - i) * 2 - 1)) * (0.2 + 0.22 * dice(i * 5 + 3)); };

/** [brightness, opacity] at a place, both from 0 to 1; x and y from -1 to 1 */
function look(f: Flavor, tex: FxTexture, x: number, y: number): [number, number] {
  const r = Math.hypot(x, y);
  const turn = Math.atan2(y, x);
  const rim = smooth((1 - Math.max(Math.abs(x), Math.abs(y))) / 0.08); // nothing touches the border of the picture
  switch (tex) {
    case 'glow': return [1, clamp(1 - r) ** 2.1];
    case 'ring':
      if (f === 'toon') return [1, cut(Math.abs(r - 0.84) - 0.07) * 0.95];
      if (f === 'tech') return [1, (cut(Math.abs(r - 0.86) - 0.025) + 0.7 * cut(Math.abs(r - 0.7) - 0.012)) * (mod(turn * 6, Math.PI) < 2.4 ? 1 : 0.15)];
      return [1, clamp(Math.exp(-(((r - 0.8) / 0.055) ** 2)) + (r < 0.8 ? (r / 0.8) ** 7 * 0.4 : 0)) * rim];
    case 'rays': {
      const fade = clamp(1 - r) ** (f === 'toon' ? 0.8 : 1.25) * smooth(r / 0.1);
      return [1, clamp(f === 'toon' ? beams(10, 0, turn) * 0.9 : f === 'tech' ? beams(24, 0, turn) * 0.5 : beams(15, 0.9, turn)) * fade];
    }
    case 'star': {
      if (f === 'toon') { const d = starEdge(x, y); return [cut((d - 0.86) * 0.5), cut((d - 0.99) * 0.5)]; }
      if (f === 'tech') return [1, clamp(cut(Math.min(Math.abs(x), Math.abs(y)) - 0.018, 0.03) * clamp(1 - r) + cut(Math.max(Math.abs(x), Math.abs(y)) - 0.12) + 0.4 * clamp(1 - r * 1.6) ** 2)];
      return [1, clamp((clamp(1 - r) ** 1.7 * 0.011) / (Math.abs(x * y) + 0.011) + 0.8 * Math.exp(-r * r * 60)) * rim];
    }
    case 'bang': {
      const edge = spikes(turn, 13);
      if (f === 'toon') return [r < edge - 0.07 ? 1 : 0.12, cut(r - edge)];
      if (f === 'tech') return [1, cut(Math.abs(Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(y) * 0.87) - 0.75) - 0.02) + 0.35 * cut(Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(y) * 0.87) - 0.68)];
      return [1, clamp((edge - r) / 0.45) ** 1.3 * 0.95];
    }
    case 'spark': return f === 'toon' ? [1, cut(Math.hypot(x * 0.9, y * 3) - 0.8, 0.06)] : [1, Math.exp(-((y / 0.24) ** 2)) * clamp(1 - Math.abs(x)) ** 0.9 * rim];
    case 'band': {
      const ends = smooth((1 - Math.abs(y)) / 0.25);
      if (f === 'toon') return [1, (cut(Math.abs(x + 0.2) - 0.42, 0.03) + cut(Math.abs(x - 0.58) - 0.12, 0.03)) * 0.72 * ends];
      if (f === 'tech') return [1, clamp((Math.exp(-(((x + 0.1) / 0.4) ** 2)) * (0.35 + 0.3 * Math.sin(x * 70)) + 1.1 * Math.exp(-(((x - 0.55) / 0.035) ** 2))) * ends * rim)];
      return [1, clamp((0.5 * Math.exp(-((x / 0.4) ** 2)) + 0.75 * Math.exp(-((x / 0.09) ** 2)) + 0.4 * Math.exp(-(((x - 0.55) / 0.05) ** 2))) * ends * rim)];
    }
    case 'halo': {
      const q = [Math.abs(x) - 0.34, Math.abs(y) - 0.34];
      const d = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0)) + Math.min(Math.max(q[0], q[1]), 0) - 0.16; // 0 on the border of the part
      if (f === 'toon') return [1, d > 0 ? cut(d - 0.24, 0.03) * 0.95 : cut(-d - 0.03, 0.02)];
      if (f === 'tech') return [1, d > 0 ? clamp(clamp(1 - d / 0.48) ** 3 * 0.6 + cut(Math.abs(d - 0.1) - 0.012)) : Math.exp(d * 26)];
      return [1, d > 0 ? clamp(1 - d / 0.49) ** 2.3 : Math.exp(d * 22)];
    }
    case 'bit':
      if (f === 'toon') { const d = Math.max(Math.abs(x), Math.abs(y)) * 0.75 + r * 0.25; return [d < 0.55 ? 1 : 0.15, cut(d - 0.75)]; }
      if (f === 'tech') return [1, cut(Math.max(Math.abs(x), Math.abs(y)) - 0.6)];
      return [1, clamp(clamp(1 - r) ** 2 + cut(r - 0.22, 0.2) * 0.8)];
  }
}

const textures = new Map<string, Uint8ClampedArray>();
/** White on nothing, to be colored. Toon shapes bring their dark outline. */
export function fxTexture(f: Flavor, tex: FxTexture): Uint8ClampedArray {
  const key = `${f}|${tex}`;
  const old = textures.get(key);
  if (old) return old;
  const n = TEXTURE_SIZE;
  const data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    const [b, a] = look(f, tex, ((x + 0.5) / n) * 2 - 1, ((y + 0.5) / n) * 2 - 1);
    const dark = 40 + b * 215;
    data[i] = dark; data[i + 1] = b < 1 ? 26 + b * 229 : 255; data[i + 2] = b < 1 ? 58 + b * 197 : 255; data[i + 3] = a * 255;
  }
  textures.set(key, data);
  return data;
}
/** All pictures of a flavor on one sheet of 4 x 4 fields, for Unity */
export function fxAtlas(f: Flavor): { data: Uint8ClampedArray; size: number } {
  const n = TEXTURE_SIZE;
  const size = n * 4;
  const data = new Uint8ClampedArray(size * size * 4);
  TEXTURES.forEach((tex, i) => {
    const from = fxTexture(f, tex);
    for (let y = 0; y < n; y++) data.set(from.subarray(y * n * 4, (y + 1) * n * 4), ((Math.floor(i / 4) * n + y) * size + (i % 4) * n) * 4);
  });
  return { data, size };
}

/** Seconds after which everything on a screen has been seen once */
export function fxLength(list: UiFx[]): number {
  let end = 2;
  for (const fx of list) {
    const d = fx.delay ?? 0;
    if (fx.kind === 'reveal') end = Math.max(end, d + secondsOf(fx) + ((fx.strength ?? 0) >= RAYS_FROM ? 1.8 : 1.1));
    else if (fx.kind === 'cooldown') end = Math.max(end, d + (everyOf(fx) || Math.min(3, secondsOf(fx)) + 1.4));
    else if (fx.kind === 'transition') end = Math.max(end, 2.4);
    else end = Math.max(end, d + everyOf(fx));
  }
  return Math.min(20, end);
}
