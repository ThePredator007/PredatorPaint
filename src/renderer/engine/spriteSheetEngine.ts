import {
  SpriteAnimationClip,
  SpriteClipFrame,
  SpriteClipSet,
} from '@shared/types/scene';
import { removeBackgroundChromaKey, RgbaBuffer } from './spriteExtractor';

export interface StabilizedSpriteFrame {
  index: number;
  rgba: RgbaBuffer;
  coreHeightPx: number;
  footAnchorX: number; // normalized 0..1 inside stabilized cell
  footAnchorY: number; // normalized 0..1 inside stabilized cell
}

export interface StabilizedSpriteSheetResult {
  cellSize: number;
  frameCount: number;
  medianCoreHeightPx: number;
  appliedScale: number;
  frames: StabilizedSpriteFrame[];
  strip: RgbaBuffer;
}

/**
 * Nearest/bilinear downscale+upscale on pure RGBA buffers (works in both Node/Vitest and Browser!).
 */
function resizeRgbaBilinear(src: RgbaBuffer, dstW: number, dstH: number): RgbaBuffer {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const sw = src.width;
  const sh = src.height;
  const sdata = src.data;
  const xRatio = sw / Math.max(1, dstW);
  const yRatio = sh / Math.max(1, dstH);

  for (let y = 0; y < dstH; y++) {
    const fy = (y + 0.5) * yRatio - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
    const dy = Math.max(0, Math.min(1, fy - y0));

    for (let x = 0; x < dstW; x++) {
      const fx = (x + 0.5) * xRatio - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const dx = Math.max(0, Math.min(1, fx - x0));

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const w00 = (1 - dx) * (1 - dy);
      const w10 = dx * (1 - dy);
      const w01 = (1 - dx) * dy;
      const w11 = dx * dy;

      const a00 = sdata[i00 + 3] * w00;
      const a10 = sdata[i10 + 3] * w10;
      const a01 = sdata[i01 + 3] * w01;
      const a11 = sdata[i11 + 3] * w11;
      const aSum = a00 + a10 + a01 + a11;

      const oIdx = (y * dstW + x) * 4;
      if (aSum < 1e-3) {
        out[oIdx + 3] = 0;
      } else {
        out[oIdx] = Math.round((sdata[i00] * a00 + sdata[i10] * a10 + sdata[i01] * a01 + sdata[i11] * a11) / aSum);
        out[oIdx + 1] = Math.round((sdata[i00 + 1] * a00 + sdata[i10 + 1] * a10 + sdata[i01 + 1] * a01 + sdata[i11 + 1] * a11) / aSum);
        out[oIdx + 2] = Math.round((sdata[i00 + 2] * a00 + sdata[i10 + 2] * a10 + sdata[i01 + 2] * a01 + sdata[i11 + 2] * a11) / aSum);
        out[oIdx + 3] = Math.round(Math.min(255, aSum));
      }
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function cropRgba(src: RgbaBuffer, x0: number, y0: number, w: number, h: number): RgbaBuffer {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= src.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= src.width) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3];
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Slices a `cols x rows` sprite sheet in-app with Chroma-Key Despill,
 * **Core-Mass Scale Stabilization** (character torso never shrinks when a sword/slash extends!),
 * and **Foot-Mass Centroid Locking** (boots stay pinned to the exact ground anchor with zero foot-sliding!).
 */
export function sliceAndStabilizeSpriteSheet(
  rawBuf: RgbaBuffer,
  opts: {
    cols: number;
    rows: number;
    frameCount?: number;
    cellSize?: number;
    targetBodyHeight?: number;
    bottomMargin?: number;
    removeBackground?: boolean;
    keyColor?: 'auto' | 'green' | 'magenta' | 'white';
    tolerance?: number;
    feather?: number;
    despill?: boolean;
    alphaThreshold?: number;
  }
): StabilizedSpriteSheetResult {
  const cols = Math.max(1, Math.round(opts.cols));
  const rows = Math.max(1, Math.round(opts.rows));
  const totalCells = Math.min(cols * rows, Math.max(1, Math.round(opts.frameCount ?? cols * rows)));
  const cellSize = Math.max(32, Math.round(opts.cellSize ?? 320));
  const targetBodyHeight = Math.max(24, Math.round(opts.targetBodyHeight ?? Math.round(cellSize * 0.62)));
  const bottomMargin = Math.max(4, Math.round(opts.bottomMargin ?? Math.round(cellSize * 0.08)));
  const alphaThr = opts.alphaThreshold ?? 28;

  const buf =
    opts.removeBackground === false
      ? rawBuf
      : removeBackgroundChromaKey(rawBuf, {
          keyColor: opts.keyColor ?? 'auto',
          tolerance: opts.tolerance ?? 58,
          feather: opts.feather ?? 36,
          despill: opts.despill !== false,
        });

  const cellW = Math.floor(buf.width / cols);
  const cellH = Math.floor(buf.height / rows);

  interface RawCellMetrics {
    index: number;
    crop: RgbaBuffer;
    coreHeight: number;
    footCenterX: number; // local inside crop
    bottomY: number;     // local inside crop (crop.height - 1)
  }

  const metrics: RawCellMetrics[] = [];

  for (let idx = 0; idx < totalCells; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const rawCell = cropRgba(buf, c * cellW, r * cellH, cellW, cellH);

    // Find tight opaque bbox + per-row opaque pixel counts
    let minX = cellW;
    let maxX = -1;
    let minY = cellH;
    let maxY = -1;
    const rowCounts = new Int32Array(cellH);

    for (let y = 0; y < cellH; y++) {
      let rc = 0;
      for (let x = 0; x < cellW; x++) {
        if (rawCell.data[(y * cellW + x) * 4 + 3] >= alphaThr) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          rc++;
        }
      }
      rowCounts[y] = rc;
    }

    if (maxX < minX || maxY < minY) {
      metrics.push({
        index: idx,
        crop: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
        coreHeight: targetBodyHeight,
        footCenterX: 0.5,
        bottomY: 0,
      });
      continue;
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const cropped = cropRgba(rawCell, minX, minY, cropW, cropH);

    // Core-mass height: span of rows whose opaque pixel width is >= 28% of the frame's peak torso width.
    // Thin raised swords / overhead slash arcs have low row density and are excluded!
    let maxRowWidth = 1;
    for (let y = minY; y <= maxY; y++) {
      if (rowCounts[y] > maxRowWidth) maxRowWidth = rowCounts[y];
    }
    const denseThr = Math.max(3, Math.round(maxRowWidth * 0.28));
    let coreTop = minY;
    let coreBot = maxY;
    for (let y = minY; y <= maxY; y++) {
      if (rowCounts[y] >= denseThr) {
        coreTop = y;
        break;
      }
    }
    for (let y = maxY; y >= minY; y--) {
      if (rowCounts[y] >= denseThr) {
        coreBot = y;
        break;
      }
    }
    const coreHeight = Math.max(8, coreBot - coreTop + 1);

    // Foot-mass horizontal centroid: average X of opaque pixels in bottom 20% of the character
    const footBandTop = Math.max(0, Math.floor(cropH * 0.8));
    let fSumX = 0;
    let fCount = 0;
    for (let y = footBandTop; y < cropH; y++) {
      for (let x = 0; x < cropW; x++) {
        if (cropped.data[(y * cropW + x) * 4 + 3] >= alphaThr) {
          fSumX += x;
          fCount++;
        }
      }
    }
    const footCenterX = fCount > 0 ? fSumX / fCount : cropW * 0.5;

    metrics.push({
      index: idx,
      crop: cropped,
      coreHeight,
      footCenterX,
      bottomY: cropH - 1,
    });
  }

  // Compute median coreHeight across all frames for rock-solid uniform character scaling!
  const sortedCores = metrics.map((m) => m.coreHeight).sort((a, b) => a - b);
  const medianCoreHeightPx = sortedCores[Math.floor(sortedCores.length / 2)] || targetBodyHeight;
  const uniformScale = targetBodyHeight / Math.max(1, medianCoreHeightPx);

  const stripData = new Uint8ClampedArray(cellSize * totalCells * cellSize * 4);
  const frames: StabilizedSpriteFrame[] = [];

  for (const m of metrics) {
    // Apply uniform scale (clamped only if an extreme slash exceeds 98% of cellSize)
    let frameScale = uniformScale;
    const maxAllowed = cellSize - 6;
    if (m.crop.width * frameScale > maxAllowed || m.crop.height * frameScale > maxAllowed) {
      // Allow slight overflow clipping rather than shrinking the torso unless way oversized (>1.25x cell)
      if (m.crop.width * frameScale > cellSize * 1.25 || m.crop.height * frameScale > cellSize * 1.25) {
        frameScale = Math.min(maxAllowed / Math.max(1, m.crop.width), maxAllowed / Math.max(1, m.crop.height));
      }
    }

    const nw = Math.max(1, Math.round(m.crop.width * frameScale));
    const nh = Math.max(1, Math.round(m.crop.height * frameScale));
    const scaled = resizeRgbaBilinear(m.crop, nw, nh);

    const scaledFootX = m.footCenterX * frameScale;
    const pasteX = Math.round(cellSize * 0.5 - scaledFootX);
    const pasteY = Math.round(cellSize - bottomMargin - nh);

    const cellOut = new Uint8ClampedArray(cellSize * cellSize * 4);
    for (let y = 0; y < nh; y++) {
      const dy = pasteY + y;
      if (dy < 0 || dy >= cellSize) continue;
      for (let x = 0; x < nw; x++) {
        const dx = pasteX + x;
        if (dx < 0 || dx >= cellSize) continue;
        const si = (y * nw + x) * 4;
        const di = (dy * cellSize + dx) * 4;
        cellOut[di] = scaled.data[si];
        cellOut[di + 1] = scaled.data[si + 1];
        cellOut[di + 2] = scaled.data[si + 2];
        cellOut[di + 3] = scaled.data[si + 3];

        // Also blit directly into horizontal strip
        const stripIdx = (dy * (cellSize * totalCells) + (m.index * cellSize + dx)) * 4;
        stripData[stripIdx] = scaled.data[si];
        stripData[stripIdx + 1] = scaled.data[si + 1];
        stripData[stripIdx + 2] = scaled.data[si + 2];
        stripData[stripIdx + 3] = scaled.data[si + 3];
      }
    }

    frames.push({
      index: m.index,
      rgba: { width: cellSize, height: cellSize, data: cellOut },
      coreHeightPx: Number((m.coreHeight * frameScale).toFixed(2)),
      footAnchorX: 0.5,
      footAnchorY: Number(((cellSize - bottomMargin) / cellSize).toFixed(4)),
    });
  }

  return {
    cellSize,
    frameCount: frames.length,
    medianCoreHeightPx,
    appliedScale: Number(uniformScale.toFixed(4)),
    frames,
    strip: {
      width: cellSize * totalCells,
      height: cellSize,
      data: stripData,
    },
  };
}

/**
 * Resolves the exact frame of a multi-clip `SpriteClipSet` at a given timeline frame,
 * honoring variable per-frame `durationFrames`, clip `fps`, and `loop`.
 */
export function resolveSpriteClipFrameAtTimelineFrame(
  clipSet: SpriteClipSet,
  clipNameOverride: string | undefined,
  timelineFrame: number,
  timelineFps = 24
): {
  clip: SpriteAnimationClip;
  frame: SpriteClipFrame;
  frameIndex: number;
  localClipTick: number;
} | null {
  const clipName = clipNameOverride || clipSet.activeClip;
  const clip = clipSet.clips[clipName] ?? Object.values(clipSet.clips)[0];
  if (!clip || !clip.frames.length) return null;

  const totalTicks = clip.frames.reduce((acc, f) => acc + Math.max(1, Math.round(f.durationFrames || 1)), 0);
  if (totalTicks <= 0) return null;

  const fpsScale = Math.max(1, clip.fps || timelineFps) / Math.max(1, timelineFps);
  const rawTick = Math.max(0, Math.floor(timelineFrame * fpsScale));
  const localTick = clip.loop ? rawTick % totalTicks : Math.min(totalTicks - 1, rawTick);

  let acc = 0;
  for (let i = 0; i < clip.frames.length; i++) {
    const dur = Math.max(1, Math.round(clip.frames[i].durationFrames || 1));
    if (localTick < acc + dur) {
      return {
        clip,
        frame: clip.frames[i],
        frameIndex: i,
        localClipTick: localTick,
      };
    }
    acc += dur;
  }

  const lastIdx = clip.frames.length - 1;
  return {
    clip,
    frame: clip.frames[lastIdx],
    frameIndex: lastIdx,
    localClipTick: localTick,
  };
}
