import { PixelDirection, PixelPerspective } from '@shared/types/scene';
import {
  applyPixelOutline,
  decodePixelGridRle,
  encodePixelGridRle,
  flipPixelGridHorizontal,
  hexToRgb,
  PIXEL_PALETTES,
} from './pixelEngine';
import { gridSimilarity } from './pixelQuality';
import { pixelizeRgbaBuffer, quantizeColorsKMeans } from './pixelizerEngine';
import { RgbaBuffer } from './spriteExtractor';

/** Left-facing directions that can be produced by flipping their right-facing twin. */
const MIRROR_SOURCE: Partial<Record<PixelDirection, PixelDirection>> = { W: 'E', SW: 'SE', NW: 'NE' };

const DIRECTION_VIEW: Record<PixelDirection, string> = {
  S: 'front view, facing the camera',
  SE: 'three-quarter front view, facing down-right',
  E: 'side profile, facing right',
  NE: 'three-quarter back view, facing up-right',
  N: 'back view, facing away from the camera',
  NW: 'three-quarter back view, facing up-left',
  W: 'side profile, facing left',
  SW: 'three-quarter front view, facing down-left',
};

export interface DirectionPlan {
  /** Directions the image model must draw, in sheet reading order */
  drawn: PixelDirection[];
  /** Directions produced by flipping a drawn one */
  mirrored: Array<{ dir: PixelDirection; from: PixelDirection }>;
  cols: number;
}

export function planDirectionSheet(directions: PixelDirection[], mirrorLeft = true): DirectionPlan {
  const drawn: PixelDirection[] = [];
  const mirrored: DirectionPlan['mirrored'] = [];
  for (const dir of directions) {
    const from = MIRROR_SOURCE[dir];
    if (mirrorLeft && from && directions.includes(from)) mirrored.push({ dir, from });
    else drawn.push(dir);
  }
  return { drawn, mirrored, cols: drawn.length > 5 ? Math.ceil(drawn.length / 2) : drawn.length };
}

export function buildDirectionSheetPrompt(
  subject: string,
  plan: DirectionPlan,
  perspective: PixelPerspective,
  hasReference: boolean
): string {
  const n = plan.drawn.length;
  const rows = Math.ceil(n / plan.cols);
  const parts = [`Crisp 2D game pixel art of ${subject}, ${perspective} RPG camera angle.`];
  if (hasReference) {
    parts.push('Use the attached image as the exact design reference: same character, proportions, colors, outfit and equipment.');
  }
  if (n === 1) {
    parts.push(`Exactly one centered full-body sprite, ${DIRECTION_VIEW[plan.drawn[0]]}.`);
  } else {
    parts.push(
      `Turnaround sheet with exactly ${n} full-body sprites of the same character in ${
        rows === 1 ? 'one horizontal row' : `${rows} rows of ${plan.cols}`
      }, same scale, same neutral standing pose, feet on the same baseline, wide empty gaps, sprites never touching.`,
      `Order left to right${rows > 1 ? ', top to bottom' : ''}: ${plan.drawn
        .map((d, i) => `${i + 1}) ${DIRECTION_VIEW[d]}`)
        .join('; ')}.`
    );
  }
  parts.push(
    'Perfectly flat solid magenta #FF00FF background, no magenta in the character, sharp silhouette, limited 16-color palette, no anti-aliasing, no ground shadow, no text, no labels, no frames.'
  );
  return parts.join(' ');
}

interface Blob {
  id: number;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Returns a 0/1 foreground mask. Throws when the backdrop is not flat, because slicing would be garbage. */
function maskForeground(img: RgbaBuffer, tolerance: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0;

  const corners = [0, w - 1, (h - 1) * w, h * w - 1].filter((i) => mask[i]);
  if (corners.length < 2) return mask; // already transparent

  const tolSq = tolerance * tolerance * 3;
  const near = (i: number, r: number, g: number, b: number) =>
    (data[i * 4] - r) ** 2 + (data[i * 4 + 1] - g) ** 2 + (data[i * 4 + 2] - b) ** 2 <= tolSq;
  const color = (i: number): [number, number, number] => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];

  const bg = corners.map(color).find(([r, g, b]) => corners.filter((c) => near(c, r, g, b)).length >= Math.ceil(corners.length * 0.75));
  if (!bg) throw new Error('AI image has no flat background, so sprites cannot be cut out. Try generating again.');
  const [r, g, b] = bg;

  // A real magenta backdrop never belongs to the character, so also clear enclosed holes (between legs/arms).
  if (r > 200 && b > 200 && g < 80) {
    for (let i = 0; i < mask.length; i++) if (mask[i] && near(i, r, g, b)) mask[i] = 0;
    // Peel the pink anti-aliased rim. Limited to 3px so a purple outfit loses at most a sliver, not its color.
    for (let pass = 0; pass < 3; pass++) {
      const rim: number[] = [];
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const x = i % w;
        const edge = (x > 0 && !mask[i - 1]) || (x < w - 1 && !mask[i + 1]) || (i >= w && !mask[i - w]) || (i < (h - 1) * w && !mask[i + w]);
        if (edge && Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1] > 40) rim.push(i);
      }
      if (rim.length === 0) break;
      for (const i of rim) mask[i] = 0;
    }
    return mask;
  }

  const stack: number[] = [];
  const visit = (i: number) => {
    if (mask[i] && near(i, r, g, b)) {
      mask[i] = 0;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }
  return mask;
}

function labelBlobs(mask: Uint8Array, w: number, h: number): { labels: Int32Array; blobs: Blob[] } {
  const labels = new Int32Array(w * h);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || labels[s]) continue;
    const blob: Blob = { id: blobs.length + 1, area: 0, x0: w, y0: h, x1: -1, y1: -1 };
    labels[s] = blob.id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      blob.area++;
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const ni = ny * w + nx;
          if (mask[ni] && !labels[ni]) {
            labels[ni] = blob.id;
            stack.push(ni);
          }
        }
      }
    }
    blobs.push(blob);
  }
  return { labels, blobs };
}

interface CutSprite {
  ids: Set<number>;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Finds exactly `count` sprites in reading order, or throws explaining what was found instead. */
function locateSprites(blobs: Blob[], count: number, cols: number): CutSprite[] {
  if (blobs.length === 0) throw new Error('AI image is empty after background removal. Try generating again.');
  const sorted = [...blobs].sort((a, b) => b.area - a.area);
  const toCut = (b: Blob): CutSprite => ({ ids: new Set([b.id]), x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
  const absorb = (s: CutSprite, b: Blob) => {
    s.ids.add(b.id);
    s.x0 = Math.min(s.x0, b.x0);
    s.y0 = Math.min(s.y0, b.y0);
    s.x1 = Math.max(s.x1, b.x1);
    s.y1 = Math.max(s.y1, b.y1);
  };

  if (count > 1) {
    const found = sorted.filter((b) => b.area >= sorted[0].area * 0.3).length;
    if (found !== count) {
      throw new Error(
        `AI sheet has ${found} separate sprites but ${count} directions were requested (missing, extra or touching sprites). Try generating again or request fewer directions.`
      );
    }
  }

  const sprites = sorted.slice(0, count).map(toCut);
  const seeds = sorted.slice(0, count);
  const minArea = sorted[0].area * 0.0005;
  for (const b of sorted.slice(count)) {
    if (b.area < minArea) continue;
    // Keep detached bits (floating orb, plume) but only when close to a body; drops stray labels and noise.
    let best = -1;
    let bestGap = Infinity;
    seeds.forEach((s, i) => {
      const dx = Math.max(0, s.x0 - b.x1, b.x0 - s.x1);
      const dy = Math.max(0, s.y0 - b.y1, b.y0 - s.y1);
      const gap = Math.hypot(dx, dy);
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    });
    if (bestGap <= (seeds[best].y1 - seeds[best].y0 + 1) * 0.08) absorb(sprites[best], b);
  }

  sprites.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  const ordered: CutSprite[] = [];
  for (let i = 0; i < sprites.length; i += cols) {
    ordered.push(...sprites.slice(i, i + cols).sort((a, b) => a.x0 + a.x1 - (b.x0 + b.x1)));
  }
  return ordered;
}

export interface DirectionSheetOptions {
  gridWidth: number;
  gridHeight: number;
  maxColors?: number;
  lockPalette?: string | string[];
  outlineStyle?: 'none' | 'black' | 'selective';
  bgTolerance?: number;
}

export interface DirectionSheetResult {
  palette: string[];
  framesByDirection: Partial<Record<PixelDirection, string>>;
  warnings: string[];
}

/**
 * Cuts a turnaround image into one pixel sprite per direction. All directions share one scale,
 * one ground line, one horizontal pivot and one palette, so the character does not jump when it turns.
 */
export function sliceDirectionSheet(img: RgbaBuffer, plan: DirectionPlan, opts: DirectionSheetOptions): DirectionSheetResult {
  const gw = opts.gridWidth;
  const gh = opts.gridHeight;
  const outline = opts.outlineStyle ?? 'none';
  const { labels, blobs } = labelBlobs(maskForeground(img, opts.bgTolerance ?? 38), img.width, img.height);

  let sprites: CutSprite[];
  if (plan.drawn.length === 1) {
    // A single sprite may legitimately be made of many separate pieces.
    if (blobs.length === 0) throw new Error('AI image is empty after background removal. Try generating again.');
    const big = Math.max(...blobs.map((b) => b.area)) * 0.0005;
    const kept = blobs.filter((b) => b.area >= big);
    sprites = [
      {
        ids: new Set(kept.map((b) => b.id)),
        x0: Math.min(...kept.map((b) => b.x0)),
        y0: Math.min(...kept.map((b) => b.y0)),
        x1: Math.max(...kept.map((b) => b.x1)),
        y1: Math.max(...kept.map((b) => b.y1)),
      },
    ];
  } else {
    sprites = locateSprites(blobs, plan.drawn.length, plan.cols);
  }

  // Pivot on the center of mass, so a sword sticking out to one side does not push the body off-center.
  const pivots = sprites.map((s) => {
    let sum = 0;
    let n = 0;
    for (let y = s.y0; y <= s.y1; y++) {
      for (let x = s.x0; x <= s.x1; x++) {
        if (s.ids.has(labels[y * img.width + x])) {
          sum += x + 0.5;
          n++;
        }
      }
    }
    return sum / n;
  });
  const halfW = Math.max(...sprites.map((s, i) => Math.max(pivots[i] - s.x0, s.x1 + 1 - pivots[i])));
  const maxH = Math.max(...sprites.map((s) => s.y1 - s.y0 + 1));
  // One free pixel around the art (two with an outline) so nothing touches the canvas edge.
  const pad = outline === 'none' ? 1 : 2;
  const srcPerPx = Math.max((halfW * 2) / (gw - pad * 2), maxH / (gh - pad * 2));

  // Oversample small sources so the block downsampler always has whole samples per cell.
  const step = Math.max(2, Math.min(16, Math.round(srcPerPx)));
  const cells = sprites.map((s, i) => {
    const cw = gw * step;
    const ch = gh * step;
    const out = new Uint8ClampedArray(cw * ch * 4);
    const left = pivots[i] - (gw / 2) * srcPerPx;
    const top = s.y1 + 1 - (gh - pad) * srcPerPx;
    for (let y = 0; y < ch; y++) {
      const sy = Math.floor(top + ((y + 0.5) * srcPerPx) / step);
      if (sy < s.y0 || sy > s.y1) continue;
      for (let x = 0; x < cw; x++) {
        const sx = Math.floor(left + ((x + 0.5) * srcPerPx) / step);
        if (sx < s.x0 || sx > s.x1) continue;
        const si = sy * img.width + sx;
        if (!s.ids.has(labels[si])) continue;
        out.set(img.data.subarray(si * 4, si * 4 + 3), (y * cw + x) * 4);
        out[(y * cw + x) * 4 + 3] = 255;
      }
    }
    return { data: out, cw, ch };
  });

  const pixelize = (c: (typeof cells)[number], lockPalette: string[] | undefined) =>
    pixelizeRgbaBuffer(c.data, c.cw, c.ch, {
      gridWidth: gw,
      gridHeight: gh,
      maxColors: 64,
      lockPalette,
      removeBackground: false,
      outlineStyle: 'none',
      deorphan: true,
    });

  let palette: string[];
  if (typeof opts.lockPalette === 'string') {
    const named = PIXEL_PALETTES[opts.lockPalette];
    if (!named) throw new Error(`Unknown palette "${opts.lockPalette}". Available: ${Object.keys(PIXEL_PALETTES).join(', ')}`);
    palette = [...named];
  } else if (opts.lockPalette?.length) {
    palette = [...opts.lockPalette];
  } else {
    const samples: Array<[number, number, number]> = [];
    for (const c of cells) {
      const first = pixelize(c, undefined);
      for (const v of decodePixelGridRle(first.rleBase64, gw, gh)) if (v) samples.push(hexToRgb(first.palette[v - 1]));
    }
    palette = quantizeColorsKMeans(samples, opts.maxColors ?? 16);
  }

  const lockedPalette = [...palette];
  const grids = new Map<PixelDirection, Uint8Array>();
  plan.drawn.forEach((dir, i) => {
    let grid = decodePixelGridRle(pixelize(cells[i], lockedPalette).rleBase64, gw, gh);
    // Outlining appends colors, so it must work on the palette shared by every direction.
    if (outline !== 'none') grid = applyPixelOutline(grid, gw, gh, palette, outline);
    grids.set(dir, grid);
  });

  const warnings: string[] = [];
  const heights = sprites.map((s) => s.y1 - s.y0 + 1);
  if (maxH / Math.min(...heights) > 1.25) {
    warnings.push('Character height differs by more than 25% between directions; consider regenerating.');
  }
  for (let a = 0; a < plan.drawn.length; a++) {
    for (let b = a + 1; b < plan.drawn.length; b++) {
      const ga = grids.get(plan.drawn[a])!;
      const gb = grids.get(plan.drawn[b])!;
      if (gridSimilarity(ga, gb) > 0.92) {
        warnings.push(`Directions ${plan.drawn[a]} and ${plan.drawn[b]} are nearly identical; the model may not have turned the character.`);
      }
    }
  }

  for (const { dir, from } of plan.mirrored) grids.set(dir, flipPixelGridHorizontal(grids.get(from)!, gw, gh));

  const framesByDirection: DirectionSheetResult['framesByDirection'] = {};
  for (const [dir, grid] of grids) framesByDirection[dir] = encodePixelGridRle(grid);
  return { palette, framesByDirection, warnings };
}

export type PixelAiProvider = 'auto' | 'local' | 'gemini' | 'pixellab';

/**
 * Picks the backend. The template generator is only ever used when it was asked for, or when
 * "auto" has no Gemini key, and in the latter case the caller gets a warning to pass on.
 */
export function resolvePixelAiProvider(req: {
  provider: PixelAiProvider;
  hasGeminiKey: boolean;
  hasReference: boolean;
  directionCount: number;
}): { provider: Exclude<PixelAiProvider, 'auto'>; warnings: string[] } {
  if (req.provider === 'pixellab') {
    if (req.hasReference) throw new Error('Reference images are not supported with provider "pixellab". Use provider "gemini".');
    if (req.directionCount > 1) {
      throw new Error('provider "pixellab" generates a single direction here. Use directions: 1, or provider "gemini" for 4/8 directions.');
    }
    return { provider: 'pixellab', warnings: [] };
  }
  if (req.provider === 'gemini' || (req.provider === 'auto' && req.hasGeminiKey)) return { provider: 'gemini', warnings: [] };
  if (req.hasReference) {
    throw new Error(
      req.provider === 'local'
        ? 'The local template generator cannot use a reference image. Use provider "gemini".'
        : 'A reference image needs Gemini, but no Gemini API key is saved in PredatorPaint.'
    );
  }
  return {
    provider: 'local',
    warnings:
      req.provider === 'auto'
        ? ['No Gemini API key is saved, so this is a built-in template character, not AI art made from the prompt.']
        : [],
  };
}
