import { PixelDirection, PixelSpriteData } from '@shared/types/scene';
import { GROUND_SHADOW_HEX } from './pixelCharacterGenerator';
import { decodePixelGridRle } from './pixelEngine';

export type PixelQualityProfile = 'character' | 'equipment' | 'vfx' | 'prop' | 'tile';

export interface PixelQualityIssue {
  severity: 'error' | 'warning';
  check:
    | 'empty-frame'
    | 'clipped'
    | 'missing-direction'
    | 'frame-count'
    | 'foot-slide'
    | 'jitter'
    | 'direction-size'
    | 'duplicate-direction'
    | 'static-clip'
    | 'broken-palette'
    | 'off-palette';
  animation?: string;
  directions?: PixelDirection[];
  frames?: number[];
  message: string;
}

export interface PixelQualityReport {
  pass: boolean;
  score: number;
  profile: PixelQualityProfile;
  framesChecked: number;
  issues: PixelQualityIssue[];
}

interface FrameStats {
  count: number;
  top: number;
  bottom: number;
  centerX: number;
  /** Longest run of touching opaque pixels on any canvas edge */
  edgeRun: number;
  edgeName: string;
  maxIndex: number;
}

function measure(grid: Uint8Array, w: number, h: number, ignore: number): FrameStats {
  let count = 0;
  let top = h;
  let bottom = -1;
  let sumX = 0;
  let maxIndex = 0;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    if (v > maxIndex) maxIndex = v;
    if (!v || v === ignore) continue;
    const x = i % w;
    const y = (i - x) / w;
    count++;
    sumX += x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  let edgeRun = 0;
  let edgeName = '';
  const scan = (name: string, len: number, at: (i: number) => number) => {
    let run = 0;
    for (let i = 0; i < len; i++) {
      run = at(i) ? run + 1 : 0;
      if (run > edgeRun) {
        edgeRun = run;
        edgeName = name;
      }
    }
  };
  scan('top', w, (i) => grid[i]);
  scan('bottom', w, (i) => grid[(h - 1) * w + i]);
  scan('left', h, (i) => grid[i * w]);
  scan('right', h, (i) => grid[i * w + w - 1]);
  return { count, top, bottom, centerX: count ? sumX / count : 0, edgeRun, edgeName, maxIndex };
}

function isFullBleed(grid: Uint8Array, w: number, h: number): boolean {
  let filled = 0;
  for (let x = 0; x < w; x++) filled += (grid[x] ? 1 : 0) + (grid[(h - 1) * w + x] ? 1 : 0);
  for (let y = 0; y < h; y++) filled += (grid[y * w] ? 1 : 0) + (grid[y * w + w - 1] ? 1 : 0);
  return filled >= (w + h) * 2 * 0.9;
}

/** Share of non-empty pixels that are identical in both grids. */
export function gridSimilarity(a: Uint8Array, b: Uint8Array): number {
  let same = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    if (!a[i] && !b[i]) continue;
    union++;
    if (a[i] === b[i]) same++;
  }
  return union ? same / union : 1;
}

/**
 * Measurable production checks for a pixel sprite. It cannot judge whether art looks good,
 * only whether frames are cut off, slide, shake, repeat or leave the palette.
 */
export function checkPixelSpriteQuality(
  sprite: PixelSpriteData,
  opts: { profile?: PixelQualityProfile; allowedPalette?: string[]; animations?: string[] } = {}
): PixelQualityReport {
  const { gridWidth: w, gridHeight: h, palette } = sprite;
  const issues: PixelQualityIssue[] = [];
  /** Same defect in several directions becomes one entry. */
  const perDirection = (dir: PixelDirection, issue: PixelQualityIssue) => {
    const twin = issues.find(
      (i) =>
        i.directions && i.check === issue.check && i.animation === issue.animation && i.message === issue.message && String(i.frames) === String(issue.frames)
    );
    if (twin) twin.directions!.push(dir);
    else issues.push({ ...issue, directions: [dir] });
  };
  const shadow = sprite.characterRecipe ? palette.findIndex((c) => c.toLowerCase() === GROUND_SHADOW_HEX) + 1 : 0;
  const clips = Object.entries(sprite.animations).filter(([name]) => !opts.animations || opts.animations.includes(name));

  const decoded = clips.map(([name, clip]) => ({
    name,
    clip,
    dirs: (Object.entries(clip.framesByDirection) as Array<[PixelDirection, Array<{ rleBase64: string }>]>).map(([dir, frames]) => {
      const grids = frames.map((f) => decodePixelGridRle(f.rleBase64, w, h));
      return { dir, grids, stats: grids.map((g) => measure(g, w, h, shadow || -1)) };
    }),
  }));

  const firstGrid = decoded[0]?.dirs[0]?.grids[0];
  const profile: PixelQualityProfile =
    opts.profile ??
    (sprite.equipment || sprite.equipment3d
      ? 'equipment'
      : sprite.characterRecipe?.kind === 'vfx'
      ? 'vfx'
      : sprite.characterRecipe || sprite.directions.length > 1
        ? 'character'
        : firstGrid && isFullBleed(firstGrid, w, h)
          ? 'tile'
          : 'prop');

  // Directions are compared once, on a calm pose, so flashes and falls do not look like defects.
  const turnaround = (decoded.find((c) => c.name === 'idle') ?? decoded.find((c) => c.name === 'walk') ?? decoded[0])?.name;
  let framesChecked = 0;
  let highestIndex = 0;

  for (const { name, clip, dirs } of decoded) {
    const present = new Set(dirs.filter((d) => d.grids.length).map((d) => d.dir));
    const missing = sprite.directions.filter((d) => !present.has(d));
    if (missing.length) {
      issues.push({ severity: 'error', check: 'missing-direction', animation: name, message: `No frames for ${missing.join(', ')}.` });
    }
    const counts = new Set(dirs.map((d) => d.grids.length));
    if (counts.size > 1) {
      issues.push({
        severity: 'error',
        check: 'frame-count',
        animation: name,
        message: `Directions have different frame counts (${dirs.map((d) => `${d.dir}:${d.grids.length}`).join(', ')}).`,
      });
    }

    for (const { dir, grids, stats } of dirs) {
      framesChecked += grids.length;
      const at = { animation: name };
      for (const s of stats) highestIndex = Math.max(highestIndex, s.maxIndex);

      // A held item may be fully hidden behind the body. An effect may legitimately end on a blank frame; a character may not.
      const empty = stats.flatMap((s, i) => (s.count === 0 && profile !== 'equipment' && !(profile === 'vfx' && (i === 0 || i === stats.length - 1)) ? [i] : []));
      if (empty.length) perDirection(dir, { severity: 'error', check: 'empty-frame', ...at, frames: empty, message: 'Frame has no pixels.' });

      if (profile !== 'tile') {
        const cut = stats.flatMap((s, i) => (s.edgeRun >= 2 ? [i] : []));
        if (cut.length) {
          const edges = [...new Set(cut.map((i) => stats[i].edgeName))].join(', ');
          perDirection(dir, {
            severity: 'error',
            check: 'clipped',
            ...at,
            frames: cut,
            message: `Art runs into the ${edges} canvas edge and is probably cut off. Use a larger canvas (canvasFit "expand") or a smaller drawing.`,
          });
        }
      }

      if (profile !== 'equipment' && grids.length > 1 && grids.every((g) => gridSimilarity(g, grids[0]) === 1)) {
        perDirection(dir, { severity: 'warning', check: 'static-clip', ...at, message: `All ${grids.length} frames are identical.` });
      }

      if (profile === 'character' && grids.length > 1 && (name === 'idle' || name === 'walk')) {
        // Slimes hop on purpose.
        const hops = sprite.characterRecipe?.archetype === 'slime';
        const base = Math.max(...stats.map((s) => s.bottom));
        const lifted = stats.flatMap((s, i) => (!hops && s.count && base - s.bottom > Math.max(1, h * 0.04) ? [i] : []));
        if (lifted.length) {
          perDirection(dir, {
            severity: 'warning',
            check: 'foot-slide',
            ...at,
            frames: lifted,
            message: `Lowest pixel leaves the ground line by up to ${base - Math.min(...lifted.map((i) => stats[i].bottom))}px.`,
          });
        }
        const limit = Math.max(1.5, w * (name === 'idle' ? 0.04 : 0.1));
        const jumps = stats.flatMap((s, i) => {
          if (i === 0 && !clip.loop) return [];
          const prev = stats[(i + stats.length - 1) % stats.length];
          return s.count && prev.count && Math.abs(s.centerX - prev.centerX) > limit ? [i] : [];
        });
        if (jumps.length) {
          perDirection(dir, { severity: 'warning', check: 'jitter', ...at, frames: jumps, message: `Body jumps sideways by more than ${limit.toFixed(1)}px between frames.` });
        }
      }
    }

    if (profile === 'character' && name === turnaround && dirs.length > 1) {
      const first = dirs.filter((d) => d.stats[0]?.count);
      const heights = first.map((d) => d.stats[0].bottom - d.stats[0].top + 1);
      if (heights.length > 1 && Math.max(...heights) / Math.min(...heights) > 1.15) {
        issues.push({
          severity: 'warning',
          check: 'direction-size',
          animation: name,
          message: `Height changes between directions (${first.map((d, i) => `${d.dir}:${heights[i]}`).join(', ')}).`,
        });
      }
      const same: string[] = [];
      for (let a = 0; a < first.length; a++) {
        for (let b = a + 1; b < first.length; b++) {
          if (gridSimilarity(first[a].grids[0], first[b].grids[0]) > 0.92) same.push(`${first[a].dir}=${first[b].dir}`);
        }
      }
      if (same.length) {
        issues.push({ severity: 'warning', check: 'duplicate-direction', animation: name, message: `Directions look the same: ${same.join(', ')}.` });
      }
    }
  }

  if (framesChecked === 0) issues.push({ severity: 'error', check: 'empty-frame', message: 'Sprite has no frames to check.' });
  if (highestIndex > palette.length) {
    issues.push({ severity: 'error', check: 'broken-palette', message: `Pixels use color ${highestIndex} but the palette has ${palette.length}.` });
  }
  if (opts.allowedPalette?.length) {
    const allowed = new Set(opts.allowedPalette.map((c) => c.toLowerCase()));
    const used = new Set<number>();
    for (const c of decoded) for (const d of c.dirs) for (const g of d.grids) for (const v of g) if (v && v !== shadow) used.add(v);
    const extra = [...used].map((v) => palette[v - 1]?.toLowerCase()).filter((c) => c && !allowed.has(c));
    if (extra.length) {
      issues.push({ severity: 'warning', check: 'off-palette', message: `${extra.length} colors outside the allowed palette: ${extra.slice(0, 12).join(', ')}.` });
    }
  }

  const kinds = (severity: string) => new Set(issues.filter((i) => i.severity === severity).map((i) => `${i.check}/${i.animation}`)).size;
  const errors = kinds('error');
  return {
    pass: errors === 0,
    score: Math.max(0, 100 - errors * 15 - kinds('warning') * 5),
    profile,
    framesChecked,
    issues,
  };
}
