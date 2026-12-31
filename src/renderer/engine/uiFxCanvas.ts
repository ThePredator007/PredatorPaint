/** Draws the pictures of uiFx.ts on a canvas. */
import { Flavor, FxTexture, Quad, TEXTURE_SIZE, fxTexture, veilMap } from './uiFx';
import type { CompiledFx } from './uiFxNode';

const tinted = new Map<string, HTMLCanvasElement>();
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function picture(f: Flavor, tex: FxTexture, color: string): HTMLCanvasElement {
  const key = `${f}|${tex}|${color}`;
  const old = tinted.get(key);
  if (old) return old;
  const [r, g, b] = rgb(color);
  const data = new Uint8ClampedArray(fxTexture(f, tex));
  for (let i = 0; i < data.length; i += 4) {
    data[i] = (data[i] * r) / 255;
    data[i + 1] = (data[i + 1] * g) / 255;
    data[i + 2] = (data[i + 2] * b) / 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  canvas.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, TEXTURE_SIZE, TEXTURE_SIZE), 0, 0);
  if (tinted.size > 150) tinted.clear();
  tinted.set(key, canvas);
  return canvas;
}

/** Corners of the halo picture that are not stretched, and how wide they are for a frame of 1 */
export const HALO_CORNER = 0.4;
export const HALO_SCALE = 1.6;

export function drawQuads(ctx: CanvasRenderingContext2D, quads: Quad[], f: Flavor): void {
  for (const q of quads) {
    if (q.a <= 0.004) continue;
    const img = picture(f, q.tex, q.color);
    ctx.save();
    ctx.globalAlpha *= q.a;
    ctx.globalCompositeOperation = q.light ? 'lighter' : 'source-over';
    ctx.translate(q.x, q.y);
    if (q.rot) ctx.rotate((q.rot * Math.PI) / 180);
    if (q.nine) {
      const s = TEXTURE_SIZE * HALO_CORNER;
      const c = Math.min(q.nine * HALO_SCALE, q.w / 2, q.h / 2);
      const from = [0, s, TEXTURE_SIZE - s, TEXTURE_SIZE];
      const xs = [-q.w / 2, -q.w / 2 + c, q.w / 2 - c, q.w / 2];
      const ys = [-q.h / 2, -q.h / 2 + c, q.h / 2 - c, q.h / 2];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (xs[i + 1] > xs[i] && ys[j + 1] > ys[j]) ctx.drawImage(img, from[i], from[j], from[i + 1] - from[i], from[j + 1] - from[j], xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]);
    } else ctx.drawImage(img, -q.w / 2, -q.h / 2, q.w, q.h);
    ctx.restore();
  }
}

/** Light and shadow that end at the shape of the part. `shape` paints that shape. */
export function drawMasked(ctx: CanvasRenderingContext2D, fx: CompiledFx, w: number, h: number, scale: number, shape: (c: CanvasRenderingContext2D) => void): void {
  const layer = (paint: (c: CanvasRenderingContext2D) => void, light: boolean) => {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.ceil(w * scale));
    off.height = Math.max(1, Math.ceil(h * scale));
    const c = off.getContext('2d')!;
    c.scale(scale, scale);
    paint(c);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'destination-in';
    shape(c);
    ctx.save();
    if (light) ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(off, 0, 0, off.width / scale, off.height / scale);
    ctx.restore();
  };
  if (fx.dark) layer((c) => {
    c.fillStyle = 'rgba(5, 8, 14, 0.74)';
    c.beginPath();
    c.moveTo(w / 2, h / 2);
    c.arc(w / 2, h / 2, w + h, (1 - fx.dark!) * 2 * Math.PI - Math.PI / 2, 1.5 * Math.PI);
    c.closePath();
    c.fill();
  }, false);
  for (const light of [false, true]) {
    const mine = fx.masked.filter((q) => q.light === light);
    if (mine.length) layer((c) => { c.translate(w / 2, h / 2); drawQuads(c, mine, fx.flavor); c.translate(-w / 2, -h / 2); }, light);
  }
}

/** 960 pixels on the long side are enough: the map is smooth, and the edge of the veil is computed from it. */
export const veilSize = (w: number, h: number) => { const k = 960 / Math.max(w, h); return [Math.max(8, Math.round((w * k) / 4) * 4), Math.max(8, Math.round((h * k) / 4) * 4)] as const; };

export function drawVeil(ctx: CanvasRenderingContext2D, v: NonNullable<CompiledFx['veil']>, w: number, h: number): void {
  if (v.cover <= 0) return;
  ctx.save();
  if (v.cover >= 1 || v.way === 'fade') {
    ctx.globalAlpha *= Math.min(1, v.cover);
    ctx.fillStyle = v.color;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return;
  }
  const [mw, mh] = veilSize(w, h);
  const map = veilMap(v.way, mw, mh);
  const [from, to] = [rgb(v.edge), rgb(v.color)];
  const front = v.cover * (1 + v.soft + v.aa);
  // One row of colors per moment, looked up by the order of the pixel
  const look = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const d = front - i / 255;
    const inside = Math.max(0, Math.min(1, (d - v.aa) / v.soft));
    const k = v.hard ? (inside < 1 ? 0 : 1) : 1 - (1 - inside) ** 2;
    for (let c = 0; c < 3; c++) look[i * 4 + c] = from[c] + (to[c] - from[c]) * k;
    look[i * 4 + 3] = Math.max(0, Math.min(1, d / v.aa)) * 255;
  }
  const words = new Uint32Array(look.buffer);
  const img = new ImageData(mw, mh);
  const out = new Uint32Array(img.data.buffer);
  for (let i = 0; i < out.length; i++) out[i] = words[map[i]];
  const canvas = document.createElement('canvas');
  canvas.width = mw;
  canvas.height = mh;
  canvas.getContext('2d')!.putImageData(img, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, w, h);
  ctx.restore();
}
