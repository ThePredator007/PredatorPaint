import { EquipmentSlot, PixelDirection, PixelSkeletonJoints, PixelSpriteData } from '@shared/types/scene';
import { applyPixelOutline, deorphanPixels, encodePixelGridRle, PIXEL_PALETTES } from './pixelEngine';
import { quantizeColorsKMeans } from './pixelizerEngine';

/** One layer written by mcp-server/blender/render_sprites.py: the body or a worn item. Atlas rows are directions, columns are frames. */
export interface RenderManifest {
  gridWidth: number;
  gridHeight: number;
  supersample: number;
  directions: PixelDirection[];
  canvasPad: { x: number; top: number; bottom: number };
  pivotFromBottom: number;
  clips: Array<{
    name: string;
    file: string;
    frames: number;
    fps: number;
    loop: boolean;
    hitFrame?: number | null;
    /** Items: tip or muzzle at the hit, [ahead, to the right, up] in sprite pixels */
    tip?: [number, number, number] | null;
    /** Machines: muzzle of every gun at the hit, like tip */
    muzzles?: Array<[number, number, number]>;
    /** Every hit of a combo */
    hitFrames?: number[];
    /** Seconds per frame; longer where the picture freezes on a hit */
    durations?: number[];
    moveSpeed?: number | null;
    skeleton: Partial<Record<PixelDirection, PixelSkeletonJoints[]>> | null;
  }>;
}

export interface RenderedItem extends RenderManifest {
  name: string;
  slot: EquipmentSlot;
  spec?: Record<string, any>;
}

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function checkAtlas(m: RenderManifest, clip: RenderManifest['clips'][number], atlas: RgbaImage): void {
  const w = m.gridWidth * m.supersample * clip.frames;
  const h = m.gridHeight * m.supersample * m.directions.length;
  if (atlas.width !== w || atlas.height !== h) {
    throw new Error(`Rendered atlas ${clip.file} is ${atlas.width}x${atlas.height}, expected ${w}x${h}`);
  }
}

/** Most common color per cell (not the average), so edges stay crisp. Returns packed RGB, or -1 when empty. */
function downsampleCell(atlas: RgbaImage, x0: number, y0: number, ss: number): number {
  const buckets = new Map<number, [number, number, number, number]>();
  let covered = 0;
  for (let y = y0; y < y0 + ss; y++) {
    for (let x = x0; x < x0 + ss; x++) {
      const i = (y * atlas.width + x) * 4;
      if (atlas.data[i + 3] < 128) continue;
      covered++;
      const [r, g, b] = [atlas.data[i], atlas.data[i + 1], atlas.data[i + 2]];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const e = buckets.get(key);
      if (e) {
        e[0] += r;
        e[1] += g;
        e[2] += b;
        e[3]++;
      } else buckets.set(key, [r, g, b, 1]);
    }
  }
  if (covered < ss * ss * 0.45) return -1;
  let best: [number, number, number, number] = [0, 0, 0, 0];
  for (const e of buckets.values()) if (e[3] > best[3]) best = e;
  const [r, g, b, n] = best;
  return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
}

export interface PixelizeRenderOptions {
  maxColors?: number;
  lockPalette?: string | string[];
  outlineStyle?: 'none' | 'black' | 'selective';
  perspective?: PixelSpriteData['perspective'];
}

/** Turns a 3D render into an ordinary pixel sprite: one palette, one scale and one pivot for every frame. */
export function pixelSpriteFromRender(m: RenderManifest, atlases: RgbaImage[], opts: PixelizeRenderOptions = {}): PixelSpriteData {
  const { gridWidth: w, gridHeight: h, supersample: ss } = m;
  const outline = opts.outlineStyle ?? 'selective';
  const cells = m.clips.map((clip, c) => {
    checkAtlas(m, clip, atlases[c]);
    return m.directions.map((_, row) =>
      Array.from({ length: clip.frames }, (_f, col) => {
        const out = new Int32Array(w * h);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) out[y * w + x] = downsampleCell(atlases[c], (col * w + x) * ss, (row * h + y) * ss, ss);
        }
        return out;
      })
    );
  });

  let palette: string[];
  if (typeof opts.lockPalette === 'string') {
    const named = PIXEL_PALETTES[opts.lockPalette];
    if (!named) throw new Error(`Unknown palette "${opts.lockPalette}". Available: ${Object.keys(PIXEL_PALETTES).join(', ')}`);
    palette = [...named];
  } else if (opts.lockPalette?.length) {
    palette = [...opts.lockPalette];
  } else {
    // Weight by the square root of the area, so small but important colors (eyes, gems) keep a palette slot.
    const hist = new Map<number, number>();
    for (const frame of cells.flat(2)) {
      for (const v of frame) {
        if (v < 0) continue;
        const key = v & 0xf8f8f8;
        hist.set(key, (hist.get(key) ?? 0) + 1);
      }
    }
    if (hist.size === 0) throw new Error('The render is empty. Check that the file contains a visible mesh.');
    const max = Math.max(...hist.values());
    const samples: Array<[number, number, number]> = [];
    for (const [key, n] of hist) {
      const reps = Math.ceil(Math.sqrt(n / max) * 40);
      for (let i = 0; i < reps; i++) samples.push([(key >> 16) + 4, ((key >> 8) & 255) + 4, (key & 255) + 4]);
    }
    palette = [...new Set(quantizeColorsKMeans(samples, opts.maxColors ?? 32))];
  }
  if (palette.length > 200) throw new Error('Palette is limited to 200 colors.');

  const rgb = palette.map((hex) => parseInt(hex.slice(1), 16));
  const cache = new Map<number, number>();
  const nearest = (v: number): number => {
    let idx = cache.get(v);
    if (idx === undefined) {
      let best = Infinity;
      idx = 1;
      rgb.forEach((p, i) => {
        const dr = (v >> 16) - (p >> 16);
        const dg = ((v >> 8) & 255) - ((p >> 8) & 255);
        const db = (v & 255) - (p & 255);
        const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
        if (d < best) {
          best = d;
          idx = i + 1;
        }
      });
      cache.set(v, idx);
    }
    return idx;
  };

  const animations: PixelSpriteData['animations'] = {};
  m.clips.forEach((clip, c) => {
    const framesByDirection: PixelSpriteData['animations'][string]['framesByDirection'] = {};
    const uneven = new Set(clip.durations).size > 1;
    m.directions.forEach((dir, row) => {
      framesByDirection[dir] = cells[c][row].map((cell, f) => {
        let grid: Uint8Array = Uint8Array.from(cell, (v) => (v < 0 ? 0 : nearest(v)));
        grid = deorphanPixels(grid, w, h).grid;
        if (outline !== 'none') grid = applyPixelOutline(grid, w, h, palette, outline);
        const skeleton = clip.skeleton?.[dir]?.[f];
        return {
          rleBase64: encodePixelGridRle(grid),
          ...(uneven ? { durationMs: Math.round(clip.durations![f] * 1000) } : {}),
          ...(skeleton ? { skeleton } : {}),
        };
      });
    });
    animations[clip.name] = { name: clip.name, fps: clip.fps, loop: clip.loop, framesByDirection };
  });

  return {
    gridWidth: w,
    gridHeight: h,
    perspective: opts.perspective ?? '3/4-top-down',
    directions: [...m.directions],
    palette,
    activeAnimation: m.clips[0].name,
    activeDirection: m.directions[0],
    outlineStyle: outline,
    shadingStyle: 'cel',
    canvasPad: m.canvasPad,
    animations,
  };
}

/** Cuts one full-color frame out of an atlas. */
export function cutRenderFrame(m: RenderManifest, clipIndex: number, atlas: RgbaImage, row: number, col: number): RgbaImage {
  checkAtlas(m, m.clips[clipIndex], atlas);
  const width = m.gridWidth * m.supersample;
  const height = m.gridHeight * m.supersample;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((row * height + y) * atlas.width + col * width) * 4;
    data.set(atlas.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { data, width, height };
}

