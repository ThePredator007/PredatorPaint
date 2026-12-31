/** Painted places behind a menu, one for each style of the UI kit. Far away and soft, so that words in front stay readable. */
import { Picture, Ramp, clamp, fbm, mix, noise, smooth } from './uiKitArt';
import type { UiKitStyle } from './uiKitStyles';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const blend = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const rand = (i: number, seed: number) => { const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v); };

/** A row of hills, trees or houses: the height of its upper edge over the lower border, at every place */
interface Row { top: (x: number) => number; color: string; /** Color at its foot, where the mist lies */ foot: string; lights?: string; /** Where windows can be; without it wherever the edge is flat */ built?: (x: number) => boolean }
interface Place {
  sky: Array<[number, string]>;
  /** Moon or sun: x and y as share, radius in pixels, 0 = only its light */
  sun?: { x: number; y: number; r: number; color: string; glow: string; reach: number; power: number };
  stars?: number;
  clouds?: { color: string; amount: number; stretch: number };
  rows: Row[];
  /** Darker towards the corners */
  shade: number;
  over?: (c: RGB, x: number, y: number) => RGB;
}

const mountains = (base: number, amp: number, size: number, seed: number) => (x: number) => base + amp * (1 - Math.abs(fbm(x / size, seed, seed, 5) * 2 - 1) * 1.7);
const hills = (base: number, amp: number, size: number, seed: number) => (x: number) => base + amp * Math.sin(x / size + seed) + amp * 0.4 * Math.sin(x / size / 0.43 + seed * 2.3);
/** Fir trees with jagged branches */
const firs = (ground: (x: number) => number, tall: number, wide: number, seed: number) => (x: number) => {
  let top = ground(x);
  const c = Math.floor(x / wide);
  for (let i = c - 1; i <= c + 1; i++) {
    const h = tall * (0.55 + 0.45 * rand(i, seed));
    const at = (i + 0.5 + (rand(i, seed + 1) - 0.5) * 0.7) * wide;
    const from = Math.abs(x - at) / (wide * 0.62);
    if (from < 1) top = Math.max(top, ground(at) + h * (1 - from) - ((from * 6) % 1) * h * 0.1);
  }
  return top;
};
const houses = (base: number, tall: number, wide: number, seed: number) => (x: number) => {
  const i = Math.floor(x / wide);
  const h = base + tall * rand(i, seed) ** 1.6;
  const mast = Math.abs(x - (i + 0.5) * wide) < 1.2 && rand(i, seed + 4) > 0.6 ? 26 : 0;
  return h + mast + (rand(i, seed + 2) > 0.5 && (x / wide) % 1 > 0.6 ? 14 : 0);
};
/** Towers at x, width, height; pointed roofs with `tip`, battlements without */
const castle = (ground: (x: number) => number, towers: Array<[number, number, number, number?]>) => (x: number) => {
  let top = ground(x);
  for (const [cx, w, h, tip = 0] of towers) {
    const d = Math.abs(x - cx);
    if (d < w / 2) top = Math.max(top, h + (tip ? 0 : Math.floor((x - cx + w) / 7) % 2 ? 7 : 0));
    if (tip && d < w * 0.62) top = Math.max(top, h + tip * (1 - d / (w * 0.62)));
  }
  return top;
};

const inTower = (towers: Array<[number, number, number, number?]>) => (x: number) => towers.some(([cx, w]) => Math.abs(x - cx) < w / 2 - 4);

function place(style: UiKitStyle, W: number, H: number, main: Ramp): Place {
  const u = Math.min(W, H) / 720;
  const [glow] = [main[3]];
  switch (style) {
    case 'stone': {
      const c = W * (W > H ? 0.76 : 0.6);
      const towers: Array<[number, number, number, number?]> = [[c, 90, 300 * u], [c - 62, 34, 350 * u, 66], [c + 60, 38, 380 * u, 74], [c + 4, 30, 430 * u, 80], [c - 112, 26, 270 * u, 48], [c + 116, 30, 286 * u, 50]];
      return {
        sky: [[0, '#101a33'], [0.45, '#2f4470'], [0.72, '#8a7f9c'], [0.9, '#e0a878']],
        sun: { x: 0.5, y: 0.7, r: 0, color: '#ffd9a0', glow: '#ffb873', reach: 420, power: 0.5 }, stars: 0.5, clouds: { color: '#c9a4a4', amount: 0.42, stretch: 5 }, shade: 0.5,
        rows: [
          { top: mountains(190 * u, 230 * u, 330, 3), color: '#5c6a94', foot: '#a898ac' },
          { top: castle(mountains(120 * u, 170 * u, 260, 8), towers), color: '#2e3a5c', foot: '#6d6b8c', lights: '#ffcf7a', built: inTower(towers) },
          { top: firs(hills(66 * u, 22 * u, 190, 2), 84 * u, 34, 5), color: '#141c30', foot: '#2a3350' },
        ],
      };
    }
    case 'wood':
      return {
        sky: [[0, '#6fb4c9'], [0.5, '#bfe0c8'], [0.85, '#fff0bd']],
        sun: { x: 0.5, y: 0.52, r: 46, color: '#fffbe2', glow: '#fff0b0', reach: 380, power: 0.6 }, clouds: { color: '#ffffff', amount: 0.55, stretch: 3 }, shade: 0.28,
        rows: [
          { top: mountains(210 * u, 170 * u, 380, 5), color: '#8fbfb2', foot: '#d3e6c4' },
          { top: firs(hills(150 * u, 34 * u, 260, 1), 96 * u, 32, 2), color: '#5d9a78', foot: '#a8cf9c' },
          { top: firs(hills(84 * u, 30 * u, 210, 4), 150 * u, 54, 7), color: '#2f6a4a', foot: '#67a06a' },
          { top: hills(46 * u, 14 * u, 150, 3), color: '#1f4a30', foot: '#17381f' },
        ],
      };
    case 'gothic': {
      const towers: Array<[number, number, number, number?]> = [[W * 0.3, 60, 260 * u], [W * 0.3 - 44, 24, 290 * u, 110], [W * 0.3 + 40, 26, 330 * u, 130], [W * 0.3, 20, 390 * u, 150], [W * 0.3 + 84, 18, 220 * u, 90]];
      return {
        sky: [[0, '#0a0709'], [0.5, '#2a1015'], [0.85, '#6a1c20']],
        sun: { x: W > H ? 0.72 : 0.62, y: 0.3, r: 74 * u, color: '#d98a72', glow: '#c0302c', reach: 330, power: 0.55 }, clouds: { color: '#1a0a0d', amount: 0.75, stretch: 4 }, shade: 0.7,
        rows: [
          { top: castle(mountains(120 * u, 150 * u, 240, 6), towers), color: '#2a1014', foot: '#5a1a1e', lights: '#ff7a3a', built: inTower(towers) },
          { top: firs(hills(70 * u, 30 * u, 230, 5), 120 * u, 26, 3), color: '#120709', foot: '#33100f' },
          { top: castle(hills(28 * u, 10 * u, 90, 1), Array.from({ length: Math.ceil(W / 46) }, (_, i) => [i * 46 + rand(i, 3) * 20, 5, (62 + rand(i, 5) * 22) * u, 12] as [number, number, number, number])), color: '#050304', foot: '#0c0506' },
        ],
      };
    }
    case 'hologram': {
      const line = rgb(main[3]);
      const floor = H - 150 * u;
      return {
        sky: [[0, '#02050c'], [0.6, '#06182a'], [0.85, '#0c3a52']],
        sun: { x: W > H ? 0.74 : 0.66, y: 0.34, r: 120 * u, color: '#0f4a66', glow, reach: 300, power: 0.42 }, stars: 1, shade: 0.45,
        rows: [
          { top: houses(210 * u, 200 * u, 34, 3), color: '#0b2c42', foot: '#14506a', lights: main[3] },
          { top: houses(170 * u, 170 * u, 52, 9), color: '#061a2a', foot: '#0d3a50', lights: main[4] },
          { top: () => 150 * u, color: '#03101b', foot: '#02070d' },
        ],
        over: (c, x, y) => {
          if (y < floor) return c;
          // Light lines on the floor, closer together in the distance
          const z = 1 / ((y - floor) / (150 * u) + 0.05);
          const gx = ((x - W / 2) * z) / 60;
          const near = (v: number, w: number) => clamp(1 - Math.abs(v - Math.round(v)) / w);
          return blend(c, line, Math.max(near(gx, 0.012 * z + 0.01), near(z * 1.3, 0.012 * z * z + 0.01)) * 0.5 * smooth(0, 30, y - floor));
        },
      };
    }
    case 'cartoon':
      return {
        sky: [[0, '#45b3ff'], [0.6, '#a5e4ff'], [0.9, '#e6fbff']],
        sun: { x: 0.84, y: 0.17, r: 52, color: '#fff6b8', glow: '#ffffff', reach: 190, power: 0.5 }, shade: 0.06,
        rows: [
          { top: hills(230 * u, 44 * u, 170, 1), color: '#8be0c0', foot: '#b6f0cf' },
          { top: hills(160 * u, 40 * u, 210, 4), color: '#5fce7c', foot: '#8be08a' },
          { top: hills(80 * u, 26 * u, 260, 2.4), color: '#38b45c', foot: '#2c9a54' },
        ],
        over: (c, x, y) => {
          // Round clouds with a flat foot
          let best = 1e9;
          for (let i = 0; i < 6; i++) {
            const cx = ((i + 0.3 + rand(i, 2) * 0.4) * W) / 5.4 - 40;
            const cy = H * (0.12 + 0.24 * rand(i, 6)) + 20;
            const k = 0.7 + rand(i, 9) * 0.7;
            for (const [dx, dy, r] of [[-52, 0, 24], [-20, -16, 34], [22, -8, 28], [52, 4, 20]]) best = Math.min(best, Math.max(Math.hypot(x - cx - dx * k, y - cy - dy * k) - r * k, y - cy - 16 * k));
          }
          return y < H - 250 * u ? blend(c, [255, 255, 255], clamp(0.5 - best) * 0.92) : c;
        },
      };
    default: {
      const tint = rgb(main[2]);
      return {
        sky: [[0, '#1a212e'], [1, '#2c3749']],
        sun: { x: 0.8, y: 0.2, r: 0, color: main[3], glow: main[2], reach: 460, power: 0.34 }, shade: 0.4, rows: [],
        over: (c, x, y) => {
          // Large slanted planes, one on the other
          let out = c;
          for (let i = 0; i < 4; i++) {
            const d = x * 0.62 + y - (0.52 + i * 0.27) * (W * 0.62 + H) * 0.8;
            out = blend(out, i === 3 ? blend([24, 31, 44], tint, 0.35) : [24, 31, 44], clamp(d + 0.5) * (0.28 + i * 0.05) * (1 - 0.6 * smooth(0, 420, d)));
          }
          return out;
        },
      };
    }
  }
}

export function drawBackdrop(style: UiKitStyle, W: number, H: number, main: Ramp, wanted: number): Picture {
  const scale = Math.min(wanted, 1.5);
  const width = Math.round(W * scale);
  const height = Math.round(H * scale);
  const p = place(style, W, H, main);
  const data = new Uint8ClampedArray(width * height * 4);
  const sky = p.sky.map(([at, c]) => [at, rgb(c)] as const);
  const sun = p.sun && { ...p.sun, c: rgb(p.sun.color), g: rgb(p.sun.glow), px: p.sun.x * W, py: p.sun.y * H };
  const cloud = p.clouds && rgb(p.clouds.color);
  const rows = p.rows.map((r, n) => ({
    color: rgb(r.color), foot: rgb(r.foot), lights: r.lights ? rgb(r.lights) : undefined, n, built: r.built,
    // The mist lies level, wherever the edge above goes
    from: H - Array.from({ length: 40 }, (_, i) => r.top(((i + 0.5) * W) / 40)).reduce((a, v) => a + v, 0) / 40 - 30,
    // Four places in every column give clean steep edges
    tops: Array.from({ length: width }, (_, i) => [0.125, 0.375, 0.625, 0.875].map((s) => H - r.top((i + s) / scale))),
  }));
  for (let j = 0; j < height; j++) {
    const y = (j + 0.5) / scale;
    const v = y / H;
    let k = 0;
    while (k < sky.length - 2 && v > sky[k + 1][0]) k++;
    const base = blend(sky[k][1], sky[k + 1][1], smooth(sky[k][0], sky[k + 1][0], v));
    for (let i = 0; i < width; i++) {
      const x = (i + 0.5) / scale;
      let c = base;
      const far = sun ? Math.hypot(x - sun.px, y - sun.py) : 0;
      if (p.stars && v < 0.6) {
        const cx = Math.floor(x / 26);
        const cy = Math.floor(y / 26);
        const seed = rand(cx * 57 + cy, 4);
        if (seed > 0.55) c = blend(c, [235, 242, 255], clamp(1.5 - Math.hypot(x - (cx + 0.2 + 0.6 * rand(cx + cy * 91, 5)) * 26, y - (cy + 0.2 + 0.6 * rand(cx * 13 + cy, 6)) * 26) / (0.4 + seed * 0.8)) * p.stars * (1 - v / 0.6));
      }
      if (sun) {
        if (sun.r) c = blend(c, blend(sun.c, sun.g, (style === 'gothic' || style === 'hologram' ? 0.35 : 0) * fbm(x / 34, y / 34, 7)), clamp((sun.r - far) * scale + 0.5) * (style === 'hologram' ? clamp(0.25 + ((x - sun.px) - (y - sun.py)) / (sun.r * 1.6)) : 1));
        c = blend(c, sun.g, sun.power * clamp(1 - Math.max(0, far - sun.r) / sun.reach) ** 2 * (far < sun.r ? 0.3 : 1));
      }
      if (cloud) c = blend(c, cloud, smooth(0.5, 0.78, fbm(x / (90 * p.clouds!.stretch), y / 90, 11)) * p.clouds!.amount * (1 - 0.5 * v));
      for (const r of rows) {
        const t = r.tops[i];
        const cover = (clamp((y - t[0]) * scale + 0.5) + clamp((y - t[1]) * scale + 0.5) + clamp((y - t[2]) * scale + 0.5) + clamp((y - t[3]) * scale + 0.5)) / 4;
        if (!cover) continue;
        let own = blend(r.color, r.foot, smooth(0, H * 0.26, y - r.from));
        if (r.lights && y - t[1] > 9) {
          // Lit windows, only where something was built
          const flat = r.built ? r.built(x) : Math.abs(t[0] - t[3]) < 0.05;
          const gx = Math.floor(x / 7);
          const gy = Math.floor(y / 11);
          if (flat && rand(gx * 31 + gy * 17, 3 + r.n) > (style === 'hologram' ? 0.8 : 0.93) && x - gx * 7 > 2 && x - gx * 7 < 5 && y - gy * 11 > 3 && y - gy * 11 < 8 && y - t[1] < 130) own = blend(own, r.lights, 0.75);
        }
        c = blend(c, own, cover);
      }
      if (p.over) c = p.over(c, x, y);
      const edge = Math.hypot((x / W - 0.5) * 1.5, (v - 0.5) * 1.35);
      const dark = 1 - p.shade * smooth(0.35, 1, edge);
      const grain = (noise(i * 0.9, j * 0.9, 5) - 0.5) * 3; // against stripes in the sky
      const q = (j * width + i) * 4;
      data[q] = c[0] * dark + grain;
      data[q + 1] = c[1] * dark + grain;
      data[q + 2] = c[2] * dark + grain;
      data[q + 3] = 255;
    }
  }
  return { width, height, pad: 0, scale, data };
}
