export interface RgbaBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface ExtractedPartRegion {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  areaPx: number;
  rgba: RgbaBuffer;
}

export interface JointAnchorAnalysis {
  imageWidth: number;
  imageHeight: number;
  opaqueBounds: { x: number; y: number; width: number; height: number };
  /** Normalized 0..1 candidate pivot anchors derived from actual opaque pixel mass! */
  anchors: {
    center: { pivotX: number; pivotY: number };
    topCenter: { pivotX: number; pivotY: number };
    bottomCenter: { pivotX: number; pivotY: number };
    leftCenter: { pivotX: number; pivotY: number };
    rightCenter: { pivotX: number; pivotY: number };
    topLeft: { pivotX: number; pivotY: number };
    topRight: { pivotX: number; pivotY: number };
  };
}

/**
 * In-app Chroma-Key + Despill background removal (works on pure RGBA buffers in both browser & Node tests!).
 * Supports green (#00ff00), magenta (#ff00ff), white (#ffffff), or 'auto' (samples corner pixels).
 */
export function removeBackgroundChromaKey(
  buf: RgbaBuffer,
  opts: {
    keyColor?: 'green' | 'magenta' | 'white' | 'auto';
    tolerance?: number; // default 55
    feather?: number;   // default 35
    despill?: boolean;  // default true
  } = {}
): RgbaBuffer {
  const { width, height } = buf;
  const out = new Uint8ClampedArray(buf.data);
  const mode = opts.keyColor ?? 'auto';
  const tol = opts.tolerance ?? 55;
  const feather = Math.max(1, opts.feather ?? 35);
  const despill = opts.despill !== false;

  // Detect key mode from top-left corner when 'auto'
  let resolvedMode: 'green' | 'magenta' | 'white' | 'custom' = 'green';
  let keyR = 0;
  let keyG = 255;
  let keyB = 0;

  if (mode === 'auto') {
    const r0 = out[0];
    const g0 = out[1];
    const b0 = out[2];
    if (g0 - Math.max(r0, b0) > 60 && g0 > 130) {
      resolvedMode = 'green';
    } else if (r0 > 180 && b0 > 180 && g0 < 90) {
      resolvedMode = 'magenta';
    } else if (r0 > 235 && g0 > 235 && b0 > 235) {
      resolvedMode = 'white';
    } else {
      resolvedMode = 'custom';
      keyR = r0;
      keyG = g0;
      keyB = b0;
    }
  } else {
    resolvedMode = mode;
  }

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const a = out[i + 3];
    if (a === 0) continue;

    if (resolvedMode === 'green') {
      const maxRB = Math.max(r, b);
      const excess = g - maxRB;
      if (excess > tol && g > 120) {
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
      } else if (excess > tol - feather && g > 85) {
        const t = (excess - (tol - feather)) / feather;
        out[i + 3] = Math.round(a * Math.max(0, Math.min(1, 1 - t)));
        if (despill) out[i + 1] = Math.min(g, maxRB + 8);
      } else if (despill && excess > 10) {
        out[i + 1] = Math.min(g, maxRB + 6);
      }
    } else if (resolvedMode === 'magenta') {
      const excess = Math.min(r, b) - g;
      if (excess > tol && r > 120 && b > 120) {
        out[i + 3] = 0;
      } else if (excess > tol - feather && r > 80 && b > 80) {
        const t = (excess - (tol - feather)) / feather;
        out[i + 3] = Math.round(a * Math.max(0, Math.min(1, 1 - t)));
        if (despill) {
          out[i] = Math.min(r, g + 16);
          out[i + 2] = Math.min(b, g + 16);
        }
      }
    } else if (resolvedMode === 'white') {
      const minC = Math.min(r, g, b);
      const dist = 255 - minC;
      if (dist < tol * 0.55) {
        out[i + 3] = 0;
      } else if (dist < tol * 0.55 + feather * 0.6) {
        const t = (dist - tol * 0.55) / (feather * 0.6);
        out[i + 3] = Math.round(a * Math.max(0, Math.min(1, t)));
      }
    } else {
      const dist = Math.hypot(r - keyR, g - keyG, b - keyB);
      if (dist < tol) {
        out[i + 3] = 0;
      } else if (dist < tol + feather) {
        const t = (dist - tol) / feather;
        out[i + 3] = Math.round(a * Math.max(0, Math.min(1, t)));
      }
    }
  }

  return { width, height, data: out };
}

/**
 * Extracts cleanly separated transparent sprite parts from a multi-part puppet sheet
 * using 4-connected component flood-fill, filtering out stray noise specks (`minAreaPx`).
 */
export function extractConnectedSpriteParts(
  buf: RgbaBuffer,
  opts: {
    alphaThreshold?: number; // default 24
    minAreaPx?: number;      // default 120
    padding?: number;        // default 2
    maxParts?: number;       // default 16
  } = {}
): ExtractedPartRegion[] {
  const { width, height, data } = buf;
  const alphaThr = opts.alphaThreshold ?? 24;
  const minArea = opts.minAreaPx ?? 120;
  const pad = opts.padding ?? 2;
  const maxParts = opts.maxParts ?? 16;

  const labels = new Int32Array(width * height);
  const regions: Array<{ label: number; minX: number; minY: number; maxX: number; maxY: number; area: number }> = [];
  const stack = new Int32Array(width * height);
  let nextLabel = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (labels[idx] !== 0 || data[idx * 4 + 3] < alphaThr) continue;

      const label = nextLabel++;
      let sp = 0;
      stack[sp++] = idx;
      labels[idx] = label;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (sp > 0) {
        const cur = stack[--sp];
        const cy = (cur / width) | 0;
        const cx = cur - cy * width;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-neighbors
        if (cx > 0) {
          const n = cur - 1;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThr) {
            labels[n] = label;
            stack[sp++] = n;
          }
        }
        if (cx + 1 < width) {
          const n = cur + 1;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThr) {
            labels[n] = label;
            stack[sp++] = n;
          }
        }
        if (cy > 0) {
          const n = cur - width;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThr) {
            labels[n] = label;
            stack[sp++] = n;
          }
        }
        if (cy + 1 < height) {
          const n = cur + width;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThr) {
            labels[n] = label;
            stack[sp++] = n;
          }
        }
      }

      if (area >= minArea) {
        regions.push({ label, minX, minY, maxX, maxY, area });
      }
    }
  }

  // Sort largest parts first (body -> weapon arm -> cape -> accessories)
  regions.sort((a, b) => b.area - a.area);
  const kept = regions.slice(0, maxParts);

  return kept.map((reg, index) => {
    const x0 = Math.max(0, reg.minX - pad);
    const y0 = Math.max(0, reg.minY - pad);
    const x1 = Math.min(width - 1, reg.maxX + pad);
    const y1 = Math.min(height - 1, reg.maxY + pad);
    const rw = x1 - x0 + 1;
    const rh = y1 - y0 + 1;
    const partData = new Uint8ClampedArray(rw * rh * 4);

    for (let py = 0; py < rh; py++) {
      const sy = y0 + py;
      for (let px = 0; px < rw; px++) {
        const sx = x0 + px;
        const sIdx = sy * width + sx;
        if (labels[sIdx] === reg.label) {
          const srcOff = sIdx * 4;
          const dstOff = (py * rw + px) * 4;
          partData[dstOff] = data[srcOff];
          partData[dstOff + 1] = data[srcOff + 1];
          partData[dstOff + 2] = data[srcOff + 2];
          partData[dstOff + 3] = data[srcOff + 3];
        }
      }
    }

    return {
      index,
      x: x0,
      y: y0,
      width: rw,
      height: rh,
      areaPx: reg.area,
      rgba: { width: rw, height: rh, data: partData },
    };
  });
}

/**
 * Analyzes an image buffer's opaque pixels to compute exact normalized (0..1) joint anchor points
 * (topCenter = shoulder/neck/hip, topLeft/topRight = cape collar, bottomCenter = foot/pommel, etc.)
 * so AI never guesses blind pivots!
 */
export function analyzeOpaqueJointAnchors(buf: RgbaBuffer, alphaThreshold = 24): JointAnchorAnalysis {
  const { width, height, data } = buf;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let sumX = 0;
  let sumY = 0;
  let count = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }

  if (count === 0) {
    return {
      imageWidth: width,
      imageHeight: height,
      opaqueBounds: { x: 0, y: 0, width, height },
      anchors: {
        center: { pivotX: 0.5, pivotY: 0.5 },
        topCenter: { pivotX: 0.5, pivotY: 0.1 },
        bottomCenter: { pivotX: 0.5, pivotY: 0.9 },
        leftCenter: { pivotX: 0.1, pivotY: 0.5 },
        rightCenter: { pivotX: 0.9, pivotY: 0.5 },
        topLeft: { pivotX: 0.15, pivotY: 0.15 },
        topRight: { pivotX: 0.85, pivotY: 0.15 },
      },
    };
  }

  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);

  const avgBand = (x0: number, y0: number, x1: number, y1: number, fallbackX: number, fallbackY: number) => {
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(height - 1, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(width - 1, Math.ceil(x1)); x++) {
        if (data[(y * width + x) * 4 + 3] >= alphaThreshold) {
          sx += x;
          sy += y;
          c++;
        }
      }
    }
    const rx = c > 0 ? sx / c : fallbackX;
    const ry = c > 0 ? sy / c : fallbackY;
    return {
      pivotX: Number((rx / Math.max(1, width)).toFixed(4)),
      pivotY: Number((ry / Math.max(1, height)).toFixed(4)),
    };
  };

  return {
    imageWidth: width,
    imageHeight: height,
    opaqueBounds: { x: minX, y: minY, width: bw, height: bh },
    anchors: {
      center: {
        pivotX: Number((sumX / count / Math.max(1, width)).toFixed(4)),
        pivotY: Number((sumY / count / Math.max(1, height)).toFixed(4)),
      },
      topCenter: avgBand(minX, minY, maxX, minY + bh * 0.18, minX + bw * 0.5, minY + bh * 0.1),
      bottomCenter: avgBand(minX, maxY - bh * 0.18, maxX, maxY, minX + bw * 0.5, maxY - bh * 0.1),
      leftCenter: avgBand(minX, minY, minX + bw * 0.18, maxY, minX + bw * 0.1, minY + bh * 0.5),
      rightCenter: avgBand(maxX - bw * 0.18, minY, maxX, maxY, maxX - bw * 0.1, minY + bh * 0.5),
      topLeft: avgBand(minX, minY, minX + bw * 0.35, minY + bh * 0.35, minX + bw * 0.15, minY + bh * 0.15),
      topRight: avgBand(maxX - bw * 0.35, minY, maxX, minY + bh * 0.35, maxX - bw * 0.15, minY + bh * 0.15),
    },
  };
}

/** Browser helper: decodes a dataUrl / imageUrl into an RgbaBuffer via offscreen Canvas */
export async function loadImageToRgbaBuffer(imageUrl: string): Promise<RgbaBuffer> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for sprite extraction'));
    el.src = imageUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: imgData.data };
}

/** Browser helper: encodes an RgbaBuffer into a crisp PNG dataUrl */
export function rgbaBufferToPngDataUrl(buf: RgbaBuffer): string {
  const canvas = document.createElement('canvas');
  canvas.width = buf.width;
  canvas.height = buf.height;
  const ctx = canvas.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
