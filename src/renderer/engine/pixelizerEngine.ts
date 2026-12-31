import {
  applyPixelOutline,
  deorphanPixels,
  encodePixelGridRle,
  findNearestPaletteIndex,
  PIXEL_PALETTES,
  rgbToHex,
} from './pixelEngine';

export interface PixelizeOptions {
  gridWidth: number;
  gridHeight: number;
  maxColors?: number;
  lockPalette?: string[] | string; // array of hex colors or named palette key
  removeBackground?: boolean;
  bgTolerance?: number;
  outlineStyle?: 'none' | 'black' | 'selective';
  deorphan?: boolean;
}

export interface PixelizeResult {
  gridWidth: number;
  gridHeight: number;
  palette: string[];
  rleBase64: string;
  nonEmptyPixels: number;
}

/**
 * Converts raw RGBA image pixels (e.g. from Gemini AI generation or imported PNG)
 * into a crisp, mixel-free indexed pixel-art grid:
 *  1. Optional corner-seeded flood-fill background removal
 *  2. Dominant-color / mode block downsampling (zero anti-aliased blur!)
 *  3. K-means palette quantization or locked game palette snapping
 *  4. Optional de-orphan & 1px selective/black outline
 */
export function pixelizeRgbaBuffer(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  opts: PixelizeOptions
): PixelizeResult {
  const gw = Math.max(8, Math.min(128, Math.round(opts.gridWidth)));
  const gh = Math.max(8, Math.min(128, Math.round(opts.gridHeight)));
  const removeBg = opts.removeBackground ?? true;
  const bgTol = opts.bgTolerance ?? 38;
  const maxColors = Math.max(2, Math.min(64, Math.round(opts.maxColors ?? 16)));

  // Step 1: Copy alpha mask & optionally remove connected background from corners
  const alphaMask = new Uint8Array(srcW * srcH);
  for (let i = 0; i < srcW * srcH; i++) {
    alphaMask[i] = srcRgba[i * 4 + 3] >= 128 ? 1 : 0;
  }

  if (removeBg && srcW >= 2 && srcH >= 2) {
    // Sample 4 corners to detect solid backdrop color
    const corners = [
      0,
      srcW - 1,
      (srcH - 1) * srcW,
      (srcH - 1) * srcW + (srcW - 1),
    ];
    const opaqueCorners = corners.filter((idx) => alphaMask[idx] === 1);
    if (opaqueCorners.length >= 2) {
      const c0 = opaqueCorners[0] * 4;
      const bgR = srcRgba[c0];
      const bgG = srcRgba[c0 + 1];
      const bgB = srcRgba[c0 + 2];
      const tolSq = bgTol * bgTol * 3;
      const visited = new Uint8Array(srcW * srcH);
      const stack: number[] = [];

      for (const ci of opaqueCorners) {
        const p = ci * 4;
        const d =
          (srcRgba[p] - bgR) ** 2 +
          (srcRgba[p + 1] - bgG) ** 2 +
          (srcRgba[p + 2] - bgB) ** 2;
        if (d <= tolSq) {
          stack.push(ci);
          visited[ci] = 1;
        }
      }

      while (stack.length > 0) {
        const idx = stack.pop()!;
        alphaMask[idx] = 0;
        const x = idx % srcW;
        const y = (idx - x) / srcW;
        const tryPush = (ni: number) => {
          if (visited[ni] || alphaMask[ni] === 0) return;
          const p = ni * 4;
          const d =
            (srcRgba[p] - bgR) ** 2 +
            (srcRgba[p + 1] - bgG) ** 2 +
            (srcRgba[p + 2] - bgB) ** 2;
          if (d <= tolSq) {
            visited[ni] = 1;
            stack.push(ni);
          }
        };
        if (x > 0) tryPush(idx - 1);
        if (x < srcW - 1) tryPush(idx + 1);
        if (y > 0) tryPush(idx - srcW);
        if (y < srcH - 1) tryPush(idx + srcW);
      }
    }
  }

  // Step 2: Dominant-bucket block downsampling (preserves sharp pixel edges, no muddy averaging)
  const cellRgb: Array<[number, number, number] | null> = new Array(gw * gh).fill(null);
  const opaqueSamples: Array<[number, number, number]> = [];

  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * srcH) / gh);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * srcH) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * srcW) / gw);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * srcW) / gw));

      const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
      let opaqueCount = 0;
      let totalCount = 0;

      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          totalCount++;
          const idx = sy * srcW + sx;
          if (alphaMask[idx] === 0) continue;
          opaqueCount++;
          const p = idx * 4;
          const r = srcRgba[p];
          const g = srcRgba[p + 1];
          const b = srcRgba[p + 2];
          // Quantize into 5-bit buckets to find the dominant crisp color in this cell
          const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
          const bkt = buckets.get(key);
          if (bkt) {
            bkt.count++;
            bkt.r += r;
            bkt.g += g;
            bkt.b += b;
          } else {
            buckets.set(key, { count: 1, r, g, b });
          }
        }
      }

      if (opaqueCount * 2 >= totalCount && buckets.size > 0) {
        let best = { count: -1, r: 0, g: 0, b: 0 };
        for (const bkt of buckets.values()) {
          if (bkt.count > best.count) best = bkt;
        }
        const rgb: [number, number, number] = [
          Math.round(best.r / best.count),
          Math.round(best.g / best.count),
          Math.round(best.b / best.count),
        ];
        cellRgb[gy * gw + gx] = rgb;
        opaqueSamples.push(rgb);
      }
    }
  }

  // Step 3: Resolve or quantize palette
  let palette: string[] = [];
  if (typeof opts.lockPalette === 'string' && PIXEL_PALETTES[opts.lockPalette]) {
    palette = [...PIXEL_PALETTES[opts.lockPalette]];
  } else if (Array.isArray(opts.lockPalette) && opts.lockPalette.length > 0) {
    palette = [...opts.lockPalette];
  } else {
    palette = quantizeColorsKMeans(opaqueSamples, maxColors);
  }

  let grid: Uint8Array = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    const rgb = cellRgb[i];
    if (!rgb) continue;
    grid[i] = findNearestPaletteIndex(palette, rgbToHex(rgb[0], rgb[1], rgb[2]));
  }

  // Step 4: Optional de-orphan & outline
  if (opts.deorphan !== false) {
    grid = deorphanPixels(grid, gw, gh).grid;
  }
  if (opts.outlineStyle && opts.outlineStyle !== 'none') {
    grid = applyPixelOutline(grid, gw, gh, palette, opts.outlineStyle);
  }

  let nonEmptyPixels = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] > 0) nonEmptyPixels++;
  }

  return {
    gridWidth: gw,
    gridHeight: gh,
    palette,
    rleBase64: encodePixelGridRle(grid),
    nonEmptyPixels,
  };
}

/**
 * Slices a uniform grid sprite sheet RGBA buffer (cols x rows) into individual
 * pixelized frames sharing a single unified palette.
 */
export function pixelizeSpriteSheetRgba(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  cols: number,
  rows: number,
  opts: PixelizeOptions
): { palette: string[]; frames: string[] } {
  const c = Math.max(1, Math.round(cols));
  const r = Math.max(1, Math.round(rows));
  const cellW = Math.floor(srcW / c);
  const cellH = Math.floor(srcH / r);

  // First pass on full sheet to lock a unified palette across all frames
  const fullPass = pixelizeRgbaBuffer(srcRgba, srcW, srcH, {
    ...opts,
    gridWidth: Math.min(128, opts.gridWidth * Math.min(2, c)),
    gridHeight: Math.min(128, opts.gridHeight * Math.min(2, r)),
    outlineStyle: 'none',
  });
  const sharedPalette = [...fullPass.palette];
  const frames: string[] = [];

  for (let row = 0; row < r; row++) {
    for (let col = 0; col < c; col++) {
      const sub = new Uint8ClampedArray(cellW * cellH * 4);
      for (let y = 0; y < cellH; y++) {
        const srcRowStart = ((row * cellH + y) * srcW + col * cellW) * 4;
        sub.set(srcRgba.subarray(srcRowStart, srcRowStart + cellW * 4), y * cellW * 4);
      }
      const res = pixelizeRgbaBuffer(sub, cellW, cellH, {
        ...opts,
        lockPalette: sharedPalette,
      });
      frames.push(res.rleBase64);
    }
  }

  return { palette: sharedPalette, frames };
}

export function quantizeColorsKMeans(samples: Array<[number, number, number]>, k: number): string[] {
  if (samples.length === 0) return ['#181425', '#ffffff'];
  // Deduplicate exact colors first
  const uniqueMap = new Map<string, [number, number, number]>();
  for (const s of samples) {
    const key = `${s[0]},${s[1]},${s[2]}`;
    if (!uniqueMap.has(key)) uniqueMap.set(key, s);
  }
  const unique = Array.from(uniqueMap.values());
  if (unique.length <= k) {
    return unique.map(([r, g, b]) => rgbToHex(r, g, b));
  }

  // Deterministic k-means++ style spread initialization
  const centroids: Array<[number, number, number]> = [unique[0]];
  while (centroids.length < k) {
    let farthest = unique[0];
    let maxMinDist = -1;
    for (const s of unique) {
      let minDist = Infinity;
      for (const c of centroids) {
        const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2;
        if (d < minDist) minDist = d;
      }
      if (minDist > maxMinDist) {
        maxMinDist = minDist;
        farthest = s;
      }
    }
    centroids.push([farthest[0], farthest[1], farthest[2]]);
  }

  // 8 Lloyd iterations
  for (let iter = 0; iter < 8; iter++) {
    const sums = centroids.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < centroids.length; i++) {
        const c = centroids[i];
        const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      sums[best][0] += s[0];
      sums[best][1] += s[1];
      sums[best][2] += s[2];
      sums[best][3] += 1;
    }
    for (let i = 0; i < centroids.length; i++) {
      if (sums[i][3] > 0) {
        centroids[i] = [
          sums[i][0] / sums[i][3],
          sums[i][1] / sums[i][3],
          sums[i][2] / sums[i][3],
        ];
      }
    }
  }

  return centroids.map(([r, g, b]) => rgbToHex(r, g, b));
}

/**
 * Browser helper: loads an image data URL onto an offscreen canvas and pixelizes it.
 */
export async function pixelizeImageDataUrl(
  dataUrl: string,
  opts: PixelizeOptions & { sheetCols?: number; sheetRows?: number }
): Promise<{
  gridWidth: number;
  gridHeight: number;
  palette: string[];
  frames: string[];
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for pixelization'));
    el.src = dataUrl;
  });

  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, c.width, c.height);

  if ((opts.sheetCols && opts.sheetCols > 1) || (opts.sheetRows && opts.sheetRows > 1)) {
    const sliced = pixelizeSpriteSheetRgba(
      imgData.data,
      c.width,
      c.height,
      opts.sheetCols ?? 1,
      opts.sheetRows ?? 1,
      opts
    );
    return {
      gridWidth: opts.gridWidth,
      gridHeight: opts.gridHeight,
      palette: sliced.palette,
      frames: sliced.frames,
    };
  }

  const single = pixelizeRgbaBuffer(imgData.data, c.width, c.height, opts);
  return {
    gridWidth: single.gridWidth,
    gridHeight: single.gridHeight,
    palette: single.palette,
    frames: [single.rleBase64],
  };
}
