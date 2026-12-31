/**
 * Draws parts of a user interface out of shapes with a material: stone, wood, metal, parchment, glass. Every layer is
 * a distance field, so it has an edge of any width, a bevel that catches the light, a shadow and a glow. Lengths are
 * pixels of the design; the picture is drawn at `scale` pixels each.
 */
export type Field = (x: number, y: number) => number;
export type Ramp = string[];

export interface ArtLayer {
  d: Field;
  /** Dark to light */
  ramp: Ramp;
  /** Place on the ramp before light falls on it, 0..1 */
  tone?: number | ((x: number, y: number, d: number) => number);
  /** Relief of the material in pixels */
  bump?: (x: number, y: number, d: number) => number;
  bevel?: number;
  lift?: number;
  shape?: 'round' | 'chisel' | 'soft';
  light?: number;
  gloss?: number;
  sharp?: number;
  alpha?: number | ((x: number, y: number, d: number) => number);
  shadow?: { x?: number; y?: number; blur: number; alpha: number; color?: string };
  inset?: { x?: number; y?: number; blur: number; alpha: number; color?: string };
  glow?: { size: number; alpha: number; color: string };
  /** Contour, drawn inwards from the edge */
  ink?: { width: number; color: string; alpha?: number };
}

export interface Picture { width: number; height: number; pad: number; scale: number; data: Uint8ClampedArray }

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
let recolor: ((hex: string) => string) | undefined;
let drawnAt = 2;
/** Draws something at `scale` pixels per design pixel, with every color passed through a filter. */
export function drawWith<T>(scale: number, filter: ((hex: string) => string) | undefined, draw: () => T): T {
  const before = [drawnAt, recolor] as const;
  drawnAt = scale;
  recolor = filter;
  try {
    return draw();
  } finally {
    [drawnAt, recolor] = before;
  }
}

const rgb = (code: string): [number, number, number] => {
  const hex = recolor ? recolor(code) : code;
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

// ---------------------------------------------------------------- noise
const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x: number, y: number, seed = 1): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = x - ix;
  const v = y - iy;
  const a = u * u * (3 - 2 * u);
  const b = v * v * (3 - 2 * v);
  return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), a), mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), a), b);
}
/** 0..1 around 0.5 */
export function fbm(x: number, y: number, seed = 1, octaves = 4): number {
  let sum = 0;
  let weight = 0;
  for (let i = 0, a = 1; i < octaves; i++, a *= 0.5) {
    sum += noise(x * 2 ** i, y * 2 ** i, seed + i * 17) * a;
    weight += a;
  }
  return sum / weight;
}
/** Distance to the nearest point and to the border between cells */
export function cells(x: number, y: number, seed = 1): { near: number; edge: number; id: number } {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let a = 9;
  let b = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const h = hash(ix + i, iy + j, seed);
      const d = Math.hypot(ix + i + h - x, iy + j + hash(ix + i, iy + j, seed + 9) - y);
      if (d < a) {
        b = a;
        a = d;
        id = h;
      } else if (d < b) b = d;
    }
  }
  return { near: a, edge: b - a, id };
}

// ---------------------------------------------------------------- shapes
export const roundRect = (x: number, y: number, w: number, h: number, r: number): Field => (px, py) => {
  const qx = Math.abs(px - x - w / 2) - w / 2 + r;
  const qy = Math.abs(py - y - h / 2) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
export const circle = (cx: number, cy: number, r: number): Field => (x, y) => Math.hypot(x - cx, y - cy) - r;
export const polygon = (pts: Array<[number, number]>): Field => (x, y) => {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const ex = bx - ax;
    const ey = by - ay;
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    const dx = x - ax - ex * t;
    const dy = y - ay - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return Math.sqrt(best) * (inside ? -1 : 1);
};
/** Corners cut off; c = [top left, top right, bottom right, bottom left] */
export const chamfer = (x: number, y: number, w: number, h: number, c: number | [number, number, number, number]): Field => {
  const [a, b, e, f] = Array.isArray(c) ? c : [c, c, c, c];
  const all: Array<[number, number]> = [[x + a, y], [x + w - b, y], [x + w, y + b], [x + w, y + h - e], [x + w - e, y + h], [x + f, y + h], [x, y + h - f], [x, y + a]];
  return polygon(all.filter((p, i) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]));
};
/** Corners bitten out by a circle */
export const notched = (x: number, y: number, w: number, h: number, r: number): Field => {
  const box = roundRect(x, y, w, h, 0);
  return (px, py) => Math.max(box(px, py), r - Math.hypot(Math.abs(px - x - w / 2) - w / 2, Math.abs(py - y - h / 2) - h / 2));
};
/** Both ends run out into a point */
export const pointed = (x: number, y: number, w: number, h: number, tip: number): Field =>
  polygon([[x + tip, y], [x + w - tip, y], [x + w, y + h / 2], [x + w - tip, y + h], [x + tip, y + h], [x, y + h / 2]]);
/** A brush line through points, from width a to width b */
export function line(pts: Array<[number, number]>, a: number, b = a): Field {
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1] || 1;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return (x, y) => {
    const far = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
    if (far > 24) return far - Math.max(a, b);
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const ex = pts[i][0] - ax;
      const ey = pts[i][1] - ay;
      const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1));
      best = Math.min(best, Math.hypot(x - ax - ex * t, y - ay - ey * t) - mix(a, b, (len[i - 1] + t * (len[i] - len[i - 1])) / total));
    }
    return best;
  };
}
/** A scroll: starts at a point, runs in a direction and rolls up */
export function scroll(x: number, y: number, angle: number, length: number, turn: number, roll = 2): Array<[number, number]> {
  const pts: Array<[number, number]> = [[x, y]];
  const n = 30;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    angle += (turn * (0.25 + roll * t * t)) / n;
    const step = (length / n) * (1 - 0.55 * t);
    x += Math.cos(angle) * step;
    y += Math.sin(angle) * step;
    pts.push([x, y]);
  }
  return pts;
}
export const union = (...f: Field[]): Field => (x, y) => {
  let d = Infinity;
  for (const g of f) d = Math.min(d, g(x, y));
  return d;
};
export const cut = (a: Field, b: Field): Field => (x, y) => Math.max(a(x, y), -b(x, y));
export const both = (a: Field, b: Field): Field => (x, y) => Math.max(a(x, y), b(x, y));
export const grow = (f: Field, by: number): Field => (x, y) => f(x, y) - by;
/** The rim of a shape: from `at` pixels inside the edge, `width` wide */
export const rim = (f: Field, at: number, width: number): Field => (x, y) => Math.abs(f(x, y) + at + width / 2) - width / 2;
export const rough = (f: Field, amount: number, size: number, seed = 1): Field => (x, y) => {
  const d = f(x, y);
  return Math.abs(d) > amount * 3 + 4 ? d : d + (fbm(x / size, y / size, seed, 3) - 0.5) * 2 * amount;
};
/** The same drawing in all four corners of a box */
export const corners = (w: number, h: number, f: Field): Field => (x, y) => f(Math.min(x, w - x), Math.min(y, h - y));
export const sides = (w: number, f: Field): Field => (x, y) => f(Math.min(x, w - x), y);

// ---------------------------------------------------------------- picture
const LIGHT = (() => {
  const v = [-0.42, -0.72, 0.62];
  const n = Math.hypot(...v);
  return v.map((c) => c / n);
})();
const HALF = (() => {
  const v = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
  const n = Math.hypot(...v);
  return v.map((c) => c / n);
})();

export class Art {
  readonly pw: number;
  readonly ph: number;
  private readonly px: Float32Array;

  constructor(readonly width: number, readonly height: number, readonly pad = 16, readonly scale = drawnAt) {
    this.pw = Math.round((width + 2 * pad) * scale);
    this.ph = Math.round((height + 2 * pad) * scale);
    this.px = new Float32Array(this.pw * this.ph * 4);
  }

  private over(i: number, r: number, g: number, b: number, a: number) {
    if (a <= 0) return;
    const p = this.px;
    const k = 1 - a;
    p[i] = r * a + p[i] * k;
    p[i + 1] = g * a + p[i + 1] * k;
    p[i + 2] = b * a + p[i + 2] * k;
    p[i + 3] = a + p[i + 3] * k;
  }

  add(l: ArtLayer): this {
    const { pw, ph, pad, scale } = this;
    const field = new Float32Array(pw * ph);
    const height = new Float32Array(pw * ph);
    const X = (i: number) => (i + 0.5) / scale - pad;
    const bevel = l.bevel ?? 0;
    const lift = l.lift ?? bevel;
    for (let j = 0, k = 0; j < ph; j++) {
      const y = X(j);
      for (let i = 0; i < pw; i++, k++) {
        const x = X(i);
        const d = l.d(x, y);
        field[k] = d;
        if (d > 1.5) continue;
        let h = 0;
        if (bevel > 0) {
          const t = clamp(-d / bevel);
          h = lift * (l.shape === 'chisel' ? t : l.shape === 'soft' ? t * t * (3 - 2 * t) : Math.sqrt(1 - (1 - t) * (1 - t)));
        }
        height[k] = h + (l.bump ? l.bump(x, y, d) : 0);
      }
    }
    // Most often a shadow is the same distances some pixels further: no need to work them out again.
    const moved = (sx: number, sy: number) => {
      const dx = sx * scale;
      const dy = sy * scale;
      const whole = Number.isInteger(dx) && Number.isInteger(dy);
      return (i: number, j: number) => {
        const a = i - dx;
        const b = j - dy;
        return whole && a >= 0 && b >= 0 && a < pw && b < ph ? field[b * pw + a] : l.d(X(i) - sx, X(j) - sy);
      };
    };
    if (l.shadow) this.under(moved(l.shadow.x ?? 0, l.shadow.y ?? 0), l.shadow);
    const deepAt = l.inset && moved(l.inset.x ?? 0, l.inset.y ?? 0);
    if (l.glow) {
      const [r, g, b] = rgb(l.glow.color);
      for (let k = 0; k < field.length; k++) {
        if (field[k] > l.glow.size) continue;
        const t = 1 - Math.max(0, field[k]) / l.glow.size;
        this.over(k * 4, r, g, b, l.glow.alpha * t * t * t);
      }
    }
    const ramp = l.ramp.map(rgb);
    const light = l.light ?? 0.55;
    const gloss = l.gloss ?? 0;
    const sharp = l.sharp ?? 24;
    const ink = l.ink && rgb(l.ink.color);
    const hollow = l.inset && rgb(l.inset.color ?? '#000000');
    for (let j = 0, k = 0; j < ph; j++) {
      const y = X(j);
      for (let i = 0; i < pw; i++, k++) {
        const d = field[k];
        const cover = clamp(0.5 - d * scale);
        if (cover <= 0) continue;
        const x = X(i);
        // Outside the shape there is no height to compare with.
        const at = (q: number, ok: boolean) => (ok && field[q] < 1.5 ? height[q] : height[k]);
        const nx = -((at(k + 1, i + 1 < pw) - at(k - 1, i > 0)) * scale) / 2;
        const ny = -((at(k + pw, j + 1 < ph) - at(k - pw, j > 0)) * scale) / 2;
        const n = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const lit = (nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) * n - LIGHT[2];
        const tone = typeof l.tone === 'function' ? l.tone(x, y, d) : (l.tone ?? 0.5);
        const t = clamp(tone + lit * light) * (ramp.length - 1);
        const s = Math.min(ramp.length - 2, Math.floor(t));
        const u = t - s;
        let r = mix(ramp[s][0], ramp[s + 1][0], u);
        let g = mix(ramp[s][1], ramp[s + 1][1], u);
        let b = mix(ramp[s][2], ramp[s + 1][2], u);
        if (gloss > 0) {
          const shine = gloss * Math.max(0, (nx * HALF[0] + ny * HALF[1] + HALF[2]) * n) ** sharp;
          r += shine;
          g += shine;
          b += shine;
        }
        if (l.inset && hollow) {
          const deep = deepAt!(i, j);
          const a = l.inset.alpha * clamp(1 + deep / l.inset.blur) ** 2;
          r = mix(r, hollow[0], a);
          g = mix(g, hollow[1], a);
          b = mix(b, hollow[2], a);
        }
        if (ink) {
          const a = (l.ink!.alpha ?? 1) * clamp((d + l.ink!.width) * scale + 0.5);
          r = mix(r, ink[0], a);
          g = mix(g, ink[1], a);
          b = mix(b, ink[2], a);
        }
        const alpha = typeof l.alpha === 'function' ? l.alpha(x, y, d) : (l.alpha ?? 1);
        this.over(k * 4, clamp(r), clamp(g), clamp(b), clamp(alpha) * cover);
      }
    }
    return this;
  }

  /** Only the shadow of a shape; the distances come by picture pixel */
  private under(d: (i: number, j: number) => number, s: NonNullable<ArtLayer['shadow']>): this {
    const [r, g, b] = rgb(s.color ?? '#000000');
    for (let j = 0, k = 0; j < this.ph; j++) {
      for (let i = 0; i < this.pw; i++, k++) {
        const v = d(i, j);
        const t = clamp(0.5 - v / (2 * Math.max(0.5 / this.scale, s.blur)));
        this.over(k * 4, r, g, b, s.alpha * t * t * (3 - 2 * t));
      }
    }
    return this;
  }

  /** Takes a shape out of what is drawn so far */
  erase(d: Field): this {
    for (let j = 0, k = 0; j < this.ph; j++) {
      for (let i = 0; i < this.pw; i++, k++) {
        const keep = clamp(0.5 + d((i + 0.5) / this.scale - this.pad, (j + 0.5) / this.scale - this.pad) * this.scale);
        if (keep < 1) for (let c = 0; c < 4; c++) this.px[k * 4 + c] *= keep;
      }
    }
    return this;
  }

  /** Lays another drawing of the same scale on this one */
  put(other: Art, x: number, y: number): this {
    const ox = Math.round((x + this.pad - other.pad) * this.scale);
    const oy = Math.round((y + this.pad - other.pad) * this.scale);
    for (let j = Math.max(0, -oy); j < other.ph && j + oy < this.ph; j++) {
      for (let i = Math.max(0, -ox); i < other.pw && i + ox < this.pw; i++) {
        const q = (j * other.pw + i) * 4;
        const p = ((j + oy) * this.pw + i + ox) * 4;
        const k = 1 - other.px[q + 3];
        for (let c = 0; c < 4; c++) this.px[p + c] = other.px[q + c] + this.px[p + c] * k;
      }
    }
    return this;
  }

  /** For the looks of a button: brighter, darker, without color */
  adjust(o: { light?: number; color?: number; tint?: [string, number] }): this {
    const p = this.px;
    const tint = o.tint && rgb(o.tint[0]);
    for (let i = 0; i < p.length; i += 4) {
      const grey = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
      for (let c = 0; c < 3; c++) {
        let v = mix(grey, p[i + c], o.color ?? 1) * (o.light ?? 1);
        if (tint) v = mix(v, tint[c] * p[i + 3], o.tint![1]);
        p[i + c] = clamp(v, 0, p[i + 3]);
      }
    }
    return this;
  }

  picture(): Picture {
    const data = new Uint8ClampedArray(this.px.length);
    for (let i = 0; i < data.length; i += 4) {
      const a = this.px[i + 3];
      if (a <= 0) continue;
      for (let c = 0; c < 3; c++) data[i + c] = (this.px[i + c] / a) * 255;
      data[i + 3] = a * 255;
    }
    return { width: this.pw, height: this.ph, pad: this.pad, scale: this.scale, data };
  }
}
