import { PixelDirection, PixelSpriteData } from '@shared/types/scene';

// ============================================================================
// CURATED PIXEL-ART GAME PALETTES (Indeks 1..N; 0 = transparent)
// ============================================================================

export const PIXEL_PALETTES: Record<string, string[]> = {
  endesga32: [
    '#181425', '#262b44', '#3a4466', '#5a6988', '#8b9bb4', '#c0cbdc', '#ffffff', '#ead4aa',
    '#e4a672', '#b86f50', '#733e39', '#3e2731', '#a22633', '#e43b44', '#f77622', '#feae34',
    '#fee761', '#63c74d', '#3e8948', '#265c42', '#193c3e', '#124e89', '#0099db', '#2ce8f5',
    '#68386c', '#b55088', '#f6757a', '#e8b796', '#c28569', '#743f39', '#3f2832', '#9e2835',
  ],
  pico8: [
    '#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
    '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa',
  ],
  sweetie16: [
    '#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179',
    '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57',
  ],
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  'snes-fantasy': [
    '#141020', '#2c223c', '#4e3f64', '#86789c', '#d0cce0', '#f8f6ff', '#f5d0a9', '#d89b72',
    '#9c5a44', '#5c2c2c', '#d93848', '#f58438', '#f8d248', '#68c850', '#2f8a48', '#1e5044',
    '#2b589c', '#4898e0', '#8ce0f8', '#784498', '#c868a8', '#6b482c', '#9c6c40', '#c8a064',
  ],
  'cyber-neon': [
    '#090a14', '#15182e', '#252b4f', '#424c78', '#7988b8', '#d2dcfa', '#ffffff', '#ff2a85',
    '#ff77b7', '#9c1759', '#00e5ff', '#008cb8', '#7c3aed', '#c084fc', '#facc15', '#22c55e',
  ],
  'horror-muted': [
    '#0c0b10', '#1c1a24', '#322f3d', '#545063', '#848094', '#c2bec9', '#e8e4dc', '#7a2024',
    '#b53333', '#d98a5b', '#a89268', '#5c523c', '#3d4a3a', '#64785a', '#354857', '#5d7b8c',
  ],
};

export const ALL_8_DIRECTIONS: PixelDirection[] = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];
export const FOUR_DIRECTIONS: PixelDirection[] = ['S', 'E', 'N', 'W'];

// ============================================================================
// COLOR UTILITIES & HUE-SHIFTED PIXEL-ART RAMPS
// ============================================================================

export function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      case bn: h = (rn - gn) / d + 4; break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

/**
 * Generates a classic pixel-art hue-shifted ramp: [outline, shadow, base, highlight].
 * Shadows shift slightly cooler/toward purple-blue; highlights shift warmer/toward yellow.
 */
export function deriveHueShiftedRamp(baseHex: string): {
  outline: string;
  shadow: string;
  base: string;
  highlight: string;
} {
  const [r, g, b] = hexToRgb(baseHex);
  const [h, s, l] = rgbToHsl(r, g, b);

  // Shift shadow hue toward cool blue/indigo (240°), highlight toward warm yellow (55°)
  const shiftToward = (curr: number, target: number, amount: number) => {
    const diff = ((target - curr + 540) % 360) - 180;
    return (curr + diff * amount + 360) % 360;
  };

  const outRgb = hslToRgb(shiftToward(h, 250, 0.2), Math.min(0.65, s * 0.9), Math.max(0.08, l * 0.28));
  const shdRgb = hslToRgb(shiftToward(h, h < 60 ? 15 : 245, 0.14), Math.min(0.75, s * 0.95), Math.max(0.14, l * 0.68));
  const hiRgb = hslToRgb(shiftToward(h, 52, 0.18), Math.max(0.05, s * 0.88), Math.min(0.95, l + (1 - l) * 0.34));

  return {
    outline: rgbToHex(...outRgb),
    shadow: rgbToHex(...shdRgb),
    base: rgbToHex(r, g, b),
    highlight: rgbToHex(...hiRgb),
  };
}

export function findOrAddPaletteColor(palette: string[], hex: string): number {
  const norm = hex.toLowerCase();
  const idx = palette.findIndex((c) => c.toLowerCase() === norm);
  if (idx >= 0) return idx + 1;
  if (palette.length < 254) {
    palette.push(norm);
    return palette.length;
  }
  return findNearestPaletteIndex(palette, hex);
}

export function findNearestPaletteIndex(palette: string[], hex: string): number {
  if (palette.length === 0) return 0;
  const [r, g, b] = hexToRgb(hex);
  let bestIdx = 1;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const [pr, pg, pb] = hexToRgb(palette[i]);
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    // Perceptual redmean weighting
    const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i + 1;
    }
  }
  return bestIdx;
}

// ============================================================================
// RLE BASE64 CODEC (Compact, Lossless, Browser + Node Compatible)
// ============================================================================

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Encodes a flat palette-index pixel grid (0 = transparent, 1..255 = palette index)
 * as compact [count, value] RLE pairs in base64.
 */
export function encodePixelGridRle(grid: Uint8Array): string {
  if (grid.length === 0) return '';
  const out: number[] = [];
  let i = 0;
  while (i < grid.length) {
    const val = grid[i];
    let run = 1;
    while (i + run < grid.length && grid[i + run] === val && run < 255) {
      run++;
    }
    out.push(run, val);
    i += run;
  }
  return bytesToBase64(new Uint8Array(out));
}

export function decodePixelGridRle(rleBase64: string, width: number, height: number): Uint8Array {
  const total = Math.max(1, width * height);
  const grid = new Uint8Array(total);
  if (!rleBase64) return grid;
  const raw = base64ToBytes(rleBase64);
  let pos = 0;
  for (let i = 0; i + 1 < raw.length && pos < total; i += 2) {
    const count = raw[i];
    const val = raw[i + 1];
    const end = Math.min(total, pos + count);
    grid.fill(val, pos, end);
    pos = end;
  }
  return grid;
}

export function pixelGridToRgba(grid: Uint8Array, width: number, height: number, palette: string[]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rgbLut: Array<[number, number, number]> = palette.map(hexToRgb);
  for (let i = 0; i < width * height; i++) {
    const idx = grid[i];
    if (idx === 0) continue;
    const rgb = rgbLut[idx - 1];
    if (!rgb) continue;
    const p = i * 4;
    rgba[p] = rgb[0];
    rgba[p + 1] = rgb[1];
    rgba[p + 2] = rgb[2];
    rgba[p + 3] = 255;
  }
  return rgba;
}

const pixelCanvasCache = new Map<string, HTMLCanvasElement>();

/**
 * Renders a decoded pixel frame into a cached 1:1 HTMLCanvasElement for crisp
 * `imageSmoothingEnabled = false` blitting in Canvas2D.
 */
export function getCachedPixelFrameCanvas(
  rleBase64: string,
  width: number,
  height: number,
  palette: string[]
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${width}x${height}:${palette.join(',')}:${rleBase64}`;
  const cached = pixelCanvasCache.get(key);
  if (cached) return cached;

  if (pixelCanvasCache.size > 400) {
    const firstKey = pixelCanvasCache.keys().next().value;
    if (firstKey) pixelCanvasCache.delete(firstKey);
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grid = decodePixelGridRle(rleBase64, width, height);
  const rgba = pixelGridToRgba(grid, width, height, palette);
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);
  pixelCanvasCache.set(key, canvas);
  return canvas;
}

// ============================================================================
// PIXEL DRAWING PRIMITIVES (Shared by UI Tools & Claude/Antigravity MCP)
// ============================================================================

export function setPixel(
  grid: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  colorIdx: number,
  mirrorX = false
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
    grid[iy * w + ix] = colorIdx;
  }
  if (mirrorX) {
    const mx = w - 1 - ix;
    if (mx >= 0 && mx < w && iy >= 0 && iy < h) {
      grid[iy * w + mx] = colorIdx;
    }
  }
}

export function drawPixelLine(
  grid: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorIdx: number,
  mirrorX = false,
  brushSize = 1
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  const stamp = (cx: number, cy: number) => {
    if (brushSize <= 1) {
      setPixel(grid, w, h, cx, cy, colorIdx, mirrorX);
      return;
    }
    const r = Math.floor(brushSize / 2);
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (ox * ox + oy * oy <= r * r + 0.5) {
          setPixel(grid, w, h, cx + ox, cy + oy, colorIdx, mirrorX);
        }
      }
    }
  };

  while (true) {
    stamp(ix0, iy0);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

export function drawPixelRect(
  grid: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  rw: number,
  rh: number,
  colorIdx: number,
  filled = true,
  mirrorX = false
): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const x1 = x0 + Math.round(rw) - 1;
  const y1 = y0 + Math.round(rh) - 1;
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      if (filled || px === x0 || px === x1 || py === y0 || py === y1) {
        setPixel(grid, w, h, px, py, colorIdx, mirrorX);
      }
    }
  }
}

export function drawPixelEllipse(
  grid: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  colorIdx: number,
  filled = true,
  mirrorX = false
): void {
  const arx = Math.max(0.5, Math.abs(rx));
  const ary = Math.max(0.5, Math.abs(ry));
  const minX = Math.floor(cx - arx - 1);
  const maxX = Math.ceil(cx + arx + 1);
  const minY = Math.floor(cy - ary - 1);
  const maxY = Math.ceil(cy + ary + 1);
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const nx = (px - cx) / arx;
      const ny = (py - cy) / ary;
      const dist = nx * nx + ny * ny;
      if (filled) {
        if (dist <= 1.0) setPixel(grid, w, h, px, py, colorIdx, mirrorX);
      } else {
        if (dist <= 1.05 && dist >= 0.58) setPixel(grid, w, h, px, py, colorIdx, mirrorX);
      }
    }
  }
}

export function floodFillPixels(
  grid: Uint8Array,
  w: number,
  h: number,
  startX: number,
  startY: number,
  newColorIdx: number
): number {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= w || sy < 0 || sy >= h) return 0;
  const target = grid[sy * w + sx];
  if (target === newColorIdx) return 0;

  const stack: number[] = [sy * w + sx];
  let changed = 0;
  while (stack.length > 0) {
    const idx = stack.pop()!;
    if (grid[idx] !== target) continue;
    grid[idx] = newColorIdx;
    changed++;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) stack.push(idx - 1);
    if (x < w - 1) stack.push(idx + 1);
    if (y > 0) stack.push(idx - w);
    if (y < h - 1) stack.push(idx + w);
  }
  return changed;
}

export function flipPixelGridHorizontal(grid: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + (w - 1 - x)] = grid[y * w + x];
    }
  }
  return out;
}

export function drawBayerDitherPixel(
  grid: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  colorA: number,
  colorB: number,
  mirrorX = false
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const useA = ((ix + iy) & 1) === 0;
  setPixel(grid, w, h, ix, iy, useA ? colorA : colorB, mirrorX);
}

// ============================================================================
// TOKEN-EFFICIENT ASCII SERIALIZATION FOR CLAUDE / ANTIGRAVITY PIXEL EDITING
// ============================================================================

const ASCII_SYMBOLS = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!@#$%^&*()-_=+[]{}';

export function serializeGridToAscii(
  grid: Uint8Array,
  w: number,
  h: number,
  palette: string[]
): { legend: Record<string, string>; rows: string[] } {
  const used = new Set<number>();
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] > 0) used.add(grid[i]);
  }
  const indexToChar = new Map<number, string>();
  const legend: Record<string, string> = { '.': 'transparent' };
  let symPos = 0;
  for (const idx of Array.from(used).sort((a, b) => a - b)) {
    const ch = ASCII_SYMBOLS[symPos % ASCII_SYMBOLS.length];
    symPos++;
    indexToChar.set(idx, ch);
    legend[ch] = palette[idx - 1] ?? '#ffffff';
  }
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let line = '';
    for (let x = 0; x < w; x++) {
      const idx = grid[y * w + x];
      line += idx === 0 ? '.' : indexToChar.get(idx) ?? '?';
    }
    rows.push(line);
  }
  return { legend, rows };
}

export function applyAsciiGridPatch(
  grid: Uint8Array,
  w: number,
  h: number,
  palette: string[],
  rows: string[],
  legend: Record<string, string>,
  offsetX = 0,
  offsetY = 0
): number {
  const charToIdx = new Map<string, number>();
  for (const [ch, col] of Object.entries(legend)) {
    if (col === 'transparent' || col === 'none' || ch === '.') {
      charToIdx.set(ch, 0);
    } else {
      charToIdx.set(ch, findOrAddPaletteColor(palette, col));
    }
  }
  let written = 0;
  for (let ry = 0; ry < rows.length; ry++) {
    const row = rows[ry];
    const py = offsetY + ry;
    if (py < 0 || py >= h) continue;
    for (let rx = 0; rx < row.length; rx++) {
      const px = offsetX + rx;
      if (px < 0 || px >= w) continue;
      const ch = row[rx];
      if (!charToIdx.has(ch)) continue;
      grid[py * w + px] = charToIdx.get(ch)!;
      written++;
    }
  }
  return written;
}

// ============================================================================
// PIXEL-ART POST-PROCESSING (Outline, De-Orphan, Auto-Shade, Palette Swap)
// ============================================================================

export function applyPixelOutline(
  grid: Uint8Array,
  w: number,
  h: number,
  palette: string[],
  style: 'black' | 'selective' = 'selective',
  outlineColor = '#141020'
): Uint8Array {
  const out = new Uint8Array(grid);
  const fixedIdx = style === 'black' ? findOrAddPaletteColor(palette, outlineColor) : 0;
  const selectiveCache = new Map<number, number>();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y * w + x] !== 0) continue;
      // 4-connected neighbor check (prevents thick double-corner pixel outlines)
      const nUp = y > 0 ? grid[(y - 1) * w + x] : 0;
      const nDn = y < h - 1 ? grid[(y + 1) * w + x] : 0;
      const nLt = x > 0 ? grid[y * w + (x - 1)] : 0;
      const nRt = x < w - 1 ? grid[y * w + (x + 1)] : 0;
      const neighbor = nUp || nDn || nLt || nRt;
      if (!neighbor) continue;

      if (style === 'black') {
        out[y * w + x] = fixedIdx;
      } else {
        let selIdx = selectiveCache.get(neighbor);
        if (!selIdx) {
          const baseHex = palette[neighbor - 1] ?? '#141020';
          const ramp = deriveHueShiftedRamp(baseHex);
          selIdx = findOrAddPaletteColor(palette, ramp.outline);
          selectiveCache.set(neighbor, selIdx);
        }
        out[y * w + x] = selIdx;
      }
    }
  }
  return out;
}

export function deorphanPixels(grid: Uint8Array, w: number, h: number): { grid: Uint8Array; removed: number } {
  const out = new Uint8Array(grid);
  let removed = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = grid[y * w + x];
      if (v === 0) continue;
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && grid[ny * w + nx] !== 0) {
            neighbors++;
          }
        }
      }
      if (neighbors === 0) {
        out[y * w + x] = 0;
        removed++;
      }
    }
  }
  return { grid: out, removed };
}

export function autoShadePixels(
  grid: Uint8Array,
  w: number,
  h: number,
  palette: string[],
  lightX = -0.7,
  lightY = -0.7
): Uint8Array {
  const out = new Uint8Array(grid);
  const hiCache = new Map<number, number>();
  const shCache = new Map<number, number>();

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = grid[y * w + x];
      if (v === 0) continue;
      // Check surface exposure along light vector
      const lx = Math.round(x + Math.sign(lightX));
      const ly = Math.round(y + Math.sign(lightY));
      const bx = Math.round(x - Math.sign(lightX));
      const by = Math.round(y - Math.sign(lightY));
      const exposedToLight = lx < 0 || lx >= w || ly < 0 || ly >= h || grid[ly * w + lx] === 0;
      const inShadow = bx < 0 || bx >= w || by < 0 || by >= h || grid[by * w + bx] === 0;

      if (exposedToLight && !inShadow) {
        let hi = hiCache.get(v);
        if (!hi) {
          const ramp = deriveHueShiftedRamp(palette[v - 1] ?? '#888888');
          hi = findOrAddPaletteColor(palette, ramp.highlight);
          hiCache.set(v, hi);
        }
        out[y * w + x] = hi;
      } else if (inShadow && !exposedToLight) {
        let sh = shCache.get(v);
        if (!sh) {
          const ramp = deriveHueShiftedRamp(palette[v - 1] ?? '#888888');
          sh = findOrAddPaletteColor(palette, ramp.shadow);
          shCache.set(v, sh);
        }
        out[y * w + x] = sh;
      }
    }
  }
  return out;
}

export function resolvePixelSpriteFrameAtTimelineFrame(
  pixelSprite: PixelSpriteData,
  timelineFrame: number,
  timelineFps: number
): { rleBase64: string; frameIndex: number; totalClipFrames: number } | null {
  const clip =
    pixelSprite.animations[pixelSprite.activeAnimation] ??
    Object.values(pixelSprite.animations)[0];
  if (!clip) return null;

  const dirFrames =
    clip.framesByDirection[pixelSprite.activeDirection] ??
    clip.framesByDirection['S'] ??
    Object.values(clip.framesByDirection).find((arr) => arr && arr.length > 0);
  if (!dirFrames || dirFrames.length === 0) return null;

  const clipFps = Math.max(1, clip.fps || 8);
  const tFps = Math.max(1, timelineFps || 24);
  let frameIndex: number;
  if (dirFrames.some((f) => f.durationMs)) {
    const lengths = dirFrames.map((f) => f.durationMs ?? 1000 / clipFps);
    const total = lengths.reduce((a, b) => a + b, 0);
    let left = (Math.max(0, timelineFrame) * 1000) / tFps + 1e-6;
    if (clip.loop) left %= total;
    frameIndex = lengths.findIndex((ms) => (left -= ms) < 0);
    if (frameIndex < 0) frameIndex = dirFrames.length - 1;
  } else {
    const rawIdx = Math.floor((Math.max(0, timelineFrame) * clipFps) / tFps);
    frameIndex = clip.loop ? rawIdx % dirFrames.length : Math.min(dirFrames.length - 1, rawIdx);
  }

  return {
    rleBase64: dirFrames[frameIndex].rleBase64,
    frameIndex,
    totalClipFrames: dirFrames.length,
  };
}
