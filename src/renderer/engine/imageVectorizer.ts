export interface TracedVectorLayer {
  colorHex: string;
  svgPath: string;
  pixelCount: number;
  bounds?: { x: number; y: number; width: number; height: number };
}

export interface VectorizeOptions {
  colorCount?: number;        // 2..64 (default 16; highFidelity default 36)
  removeBackground?: boolean; // default true (corner flood-fill!)
  bgTolerance?: number;       // default 26
  simplifyEpsilon?: number;   // cubic curve max error tolerance in px (default 0.75; hiFi 0.65)
  maxResolution?: number;     // 64..2048 (default 640; highFidelity default 1600)
  cornerAngleDeg?: number;    // true chord corner angle threshold (default 48 deg)
  minRegionPixels?: number;   // merge islands smaller than this into neighbor (zero holes!)
  highFidelity?: boolean;     // preset for 1:1 exact game logos!
  seamBleed?: boolean;        // adds subtle matching-color stroke to eliminate hairline gaps
  splitComponents?: boolean;  // splits spatially disconnected islands into individual animatable layers
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Corner-seeded flood-fill background removal (preserves bright interior colors like cream letters,
 * glowing windows, and moon highlights that share similar RGB values with a white backdrop!).
 */
export function removeBackgroundInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 26
): void {
  const sampleCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];

  let opaqueCount = 0;
  for (const [cx, cy] of sampleCoords) {
    const idx = (cy * width + cx) * 4;
    if (data[idx + 3] > 200) opaqueCount++;
  }
  if (opaqueCount < 2) return;

  const c0Idx = (sampleCoords[0][1] * width + sampleCoords[0][0]) * 4;
  const bgR = data[c0Idx];
  const bgG = data[c0Idx + 1];
  const bgB = data[c0Idx + 2];
  const tolSq = tolerance * tolerance * 3;
  const softTolSq = (tolerance * 1.45) * (tolerance * 1.45) * 3;

  const visited = new Uint8Array(width * height);
  const stack: number[] = [];

  for (const [cx, cy] of sampleCoords) {
    const p = cy * width + cx;
    const i4 = p * 4;
    if (data[i4 + 3] <= 20) continue;
    const dSq = (data[i4] - bgR) ** 2 + (data[i4 + 1] - bgG) ** 2 + (data[i4 + 2] - bgB) ** 2;
    if (dSq <= tolSq) {
      visited[p] = 1;
      stack.push(p);
    }
  }

  while (stack.length > 0) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % width;
    const y = (p - x) / width;

    const tryPush = (np: number) => {
      if (visited[np]) return;
      const i4 = np * 4;
      if (data[i4 + 3] <= 20) {
        visited[np] = 1;
        return;
      }
      const dSq = (data[i4] - bgR) ** 2 + (data[i4 + 1] - bgG) ** 2 + (data[i4 + 2] - bgB) ** 2;
      if (dSq <= tolSq) {
        visited[np] = 1;
        stack.push(np);
      } else if (dSq <= softTolSq) {
        const dist = Math.sqrt(dSq / 3);
        const factor = Math.max(0, Math.min(1, (dist - tolerance) / (tolerance * 0.45)));
        data[i4 + 3] = Math.round(data[i4 + 3] * factor);
      }
    };

    if (x > 0) tryPush(p - 1);
    if (x < width - 1) tryPush(p + 1);
    if (y > 0) tryPush(p - width);
    if (y < height - 1) tryPush(p + width);
  }
}

function perceptualDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rMean = (r1 + r2) * 0.5;
  return ((512 + rMean) * dr * dr) / 256 + 4 * dg * dg + ((767 - rMean) * db * db) / 256;
}

/**
 * Eliminates anti-aliased transition slivers along high-contrast edges (e.g. cream letters on dark outlines):
 * if a pixel's color lies on the linear blend segment between two opposite neighbors (L/R or U/D),
 * snap it directly to the closer solid side so letter edges become razor-sharp and never "chewed"!
 */
function snapAntiAliasedEdgesInPlace(data: Uint8ClampedArray, w: number, h: number): void {
  const src = new Uint8ClampedArray(data);
  const checkAxis = (p4: number, a4: number, b4: number): number => {
    if (src[a4 + 3] < 120 || src[b4 + 3] < 120) return -1;
    const ar = src[a4], ag = src[a4 + 1], ab = src[a4 + 2];
    const br = src[b4], bg = src[b4 + 1], bb = src[b4 + 2];
    const abDr = br - ar, abDg = bg - ag, abDb = bb - ab;
    const abLenSq = abDr * abDr + abDg * abDg + abDb * abDb;
    // Only snap across real contrast edges (color jump > 40)
    if (abLenSq < 1600) return -1;

    const pr = src[p4], pg = src[p4 + 1], pb = src[p4 + 2];
    const t = ((pr - ar) * abDr + (pg - ag) * abDg + (pb - ab) * abDb) / abLenSq;
    // Must lie strictly between A and B (not already A or B)
    if (t <= 0.12 || t >= 0.88) return -1;

    const projR = ar + t * abDr;
    const projG = ag + t * abDg;
    const projB = ab + t * abDb;
    const offLineSq = (pr - projR) ** 2 + (pg - projG) ** 2 + (pb - projB) ** 2;
    // Must lie very close to the linear blend line between A and B (classic anti-aliasing!)
    if (offLineSq > 550) return -1;

    return t < 0.5 ? a4 : b4;
  };

  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) src.set(data);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p4 = (y * w + x) * 4;
        if (src[p4 + 3] < 120) continue;
        let snapIdx = checkAxis(p4, p4 - 4, p4 + 4);
        if (snapIdx < 0) snapIdx = checkAxis(p4, p4 - w * 4, p4 + w * 4);
        if (snapIdx >= 0) {
          data[p4] = src[snapIdx];
          data[p4 + 1] = src[snapIdx + 1];
          data[p4 + 2] = src[snapIdx + 2];
        }
      }
    }
  }
}

/**
 * Fast 3x3 edge-preserving bilateral denoise: smooths JPEG/grain speckles inside flat & gradient fills
 * while preserving 100% of sharp high-contrast edges.
 */
function edgePreservingSmoothInPlace(data: Uint8ClampedArray, w: number, h: number, rangeTol = 22): void {
  const src = new Uint8ClampedArray(data);
  const rangeSq = rangeTol * rangeTol * 3;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p4 = (y * w + x) * 4;
      if (src[p4 + 3] < 120) continue;
      const cr = src[p4], cg = src[p4 + 1], cb = src[p4 + 2];
      let sr = cr * 2, sg = cg * 2, sb = cb * 2, wt = 2;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const n4 = ((y + dy) * w + (x + dx)) * 4;
          if (src[n4 + 3] < 120) continue;
          const dSq = (src[n4] - cr) ** 2 + (src[n4 + 1] - cg) ** 2 + (src[n4 + 2] - cb) ** 2;
          if (dSq <= rangeSq) {
            sr += src[n4];
            sg += src[n4 + 1];
            sb += src[n4 + 2];
            wt++;
          }
        }
      }
      data[p4] = Math.round(sr / wt);
      data[p4 + 1] = Math.round(sg / wt);
      data[p4 + 2] = Math.round(sb / wt);
    }
  }
}

/**
 * Absorbs tiny speck/hole islands (< minPixels) directly into their most frequent surrounding color label
 * instead of deleting them — guarantees ZERO transparent pinholes inside the logo!
 */
function mergeTinyIslandsIntoNeighbors(labels: Int16Array, w: number, h: number, minPixels: number): void {
  if (minPixels <= 1) return;
  const visited = new Uint8Array(w * h);

  for (let i = 0; i < w * h; i++) {
    const lbl = labels[i];
    if (lbl < 0 || visited[i]) continue;

    const comp: number[] = [];
    const stack: number[] = [i];
    visited[i] = 1;
    const borderCounts = new Map<number, number>();

    while (stack.length > 0) {
      const p = stack.pop()!;
      comp.push(p);
      const x = p % w;
      const y = (p - x) / w;

      const checkNeighbor = (np: number) => {
        const nl = labels[np];
        if (nl === lbl) {
          if (!visited[np]) {
            visited[np] = 1;
            stack.push(np);
          }
        } else if (nl >= 0) {
          borderCounts.set(nl, (borderCounts.get(nl) ?? 0) + 1);
        }
      };

      if (x > 0) checkNeighbor(p - 1);
      if (x < w - 1) checkNeighbor(p + 1);
      if (y > 0) checkNeighbor(p - w);
      if (y < h - 1) checkNeighbor(p + w);
    }

    if (comp.length < minPixels && borderCounts.size > 0) {
      let bestLbl = lbl;
      let bestCnt = -1;
      for (const [cand, cnt] of borderCounts.entries()) {
        if (cnt > bestCnt) {
          bestCnt = cnt;
          bestLbl = cand;
        }
      }
      for (const p of comp) {
        labels[p] = bestLbl;
      }
    }
  }
}

/**
 * 1-pass 3x3 majority label smoother (removes 1px staircase teeth along straight & diagonal edges).
 */
function smoothLabelBoundaries(labels: Int16Array, w: number, h: number): void {
  const src = new Int16Array(labels);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const cur = src[p];
      if (cur < 0) continue;
      // Count 4-connected neighbors
      const n0 = src[p - 1];
      const n1 = src[p + 1];
      const n2 = src[p - w];
      const n3 = src[p + w];
      let sameCount = 0;
      if (n0 === cur) sameCount++;
      if (n1 === cur) sameCount++;
      if (n2 === cur) sameCount++;
      if (n3 === cur) sameCount++;
      // If a single pixel sticks out (<= 1 same 4-neighbor), snap to 3-of-4 consensus neighbor!
      if (sameCount <= 1) {
        const counts = new Map<number, number>();
        for (const n of [n0, n1, n2, n3]) {
          if (n >= 0 && n !== cur) counts.set(n, (counts.get(n) ?? 0) + 1);
        }
        for (const [cand, cnt] of counts.entries()) {
          if (cnt >= 3) {
            labels[p] = cand;
            break;
          }
        }
      }
    }
  }
}

export function traceRgbaToVectorLayers(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: VectorizeOptions = {}
): TracedVectorLayer[] {
  const hiFi = Boolean(opts.highFidelity);
  const k = Math.max(1, Math.min(64, Math.round(opts.colorCount ?? (hiFi ? 36 : 8))));
  const curveTol = opts.simplifyEpsilon ?? (hiFi ? 0.65 : 0.95);
  const cornerAngleDeg = opts.cornerAngleDeg ?? 48;
  const minRegionPixels = opts.minRegionPixels ?? (hiFi ? 8 : 6);
  const data = new Uint8ClampedArray(rgba);

  if (opts.removeBackground !== false) {
    removeBackgroundInPlace(data, width, height, opts.bgTolerance ?? 26);
  }

  // On real logos (>= 64px), snap anti-aliased transition slivers FIRST so edges don't get chewed!
  if (hiFi && width >= 64 && height >= 64) {
    snapAntiAliasedEdgesInPlace(data, width, height);
    edgePreservingSmoothInPlace(data, width, height, 20);
  }

  const fgIndices: number[] = [];
  for (let p = 0; p < width * height; p++) {
    if (data[p * 4 + 3] >= 120) {
      fgIndices.push(p);
    }
  }
  if (fgIndices.length === 0) return [];

  const bucketMap = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (const p of fgIndices) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const bkt = bucketMap.get(key);
    if (bkt) {
      bkt.count++;
      bkt.r += r;
      bkt.g += g;
      bkt.b += b;
    } else {
      bucketMap.set(key, { count: 1, r, g, b });
    }
  }

  const buckets = Array.from(bucketMap.values()).map((b) => ({
    count: b.count,
    r: b.r / b.count,
    g: b.g / b.count,
    b: b.b / b.count,
  }));

  buckets.sort((a, b) => b.count - a.count);
  const centroids: Array<[number, number, number]> = [[buckets[0].r, buckets[0].g, buckets[0].b]];
  const targetK = Math.min(k, buckets.length);
  const minDistToCentroid = new Float64Array(buckets.length).fill(Infinity);

  while (centroids.length < targetK) {
    const last = centroids[centroids.length - 1];
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < buckets.length; i++) {
      const bk = buckets[i];
      const d = perceptualDistSq(bk.r, bk.g, bk.b, last[0], last[1], last[2]);
      if (d < minDistToCentroid[i]) minDistToCentroid[i] = d;
      const score = minDistToCentroid[i] * Math.sqrt(Math.max(1, bk.count));
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    centroids.push([buckets[bestIdx].r, buckets[bestIdx].g, buckets[bestIdx].b]);
  }

  for (let iter = 0; iter < 10; iter++) {
    const sums = Array.from({ length: targetK }, () => [0, 0, 0, 0]);
    for (const bk of buckets) {
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < targetK; c++) {
        const d = perceptualDistSq(bk.r, bk.g, bk.b, centroids[c][0], centroids[c][1], centroids[c][2]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sums[bestC][0] += bk.r * bk.count;
      sums[bestC][1] += bk.g * bk.count;
      sums[bestC][2] += bk.b * bk.count;
      sums[bestC][3] += bk.count;
    }
    for (let c = 0; c < targetK; c++) {
      if (sums[c][3] > 0) {
        centroids[c] = [
          sums[c][0] / sums[c][3],
          sums[c][1] / sums[c][3],
          sums[c][2] / sums[c][3],
        ];
      }
    }
  }

  const labels = new Int16Array(width * height).fill(-1);
  for (const p of fgIndices) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
    let bestC = 0;
    let bestD = Infinity;
    for (let c = 0; c < targetK; c++) {
      const d = perceptualDistSq(r, g, b, centroids[c][0], centroids[c][1], centroids[c][2]);
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    labels[p] = bestC;
  }

  if (hiFi && width >= 64 && height >= 64) {
    smoothLabelBoundaries(labels, width, height);
  }
  mergeTinyIslandsIntoNeighbors(labels, width, height, minRegionPixels);

  const useCubicSpline = hiFi || Math.max(width, height) >= 64;
  const layers: TracedVectorLayer[] = [];

  for (let c = 0; c < targetK; c++) {
    const mask = new Uint8Array(width * height);
    let pixelCount = 0;
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] === c) {
        mask[i] = 1;
        pixelCount++;
      }
    }
    if (pixelCount < 3) continue;

    const hex = rgbToHex(Math.round(centroids[c][0]), Math.round(centroids[c][1]), Math.round(centroids[c][2]));

    if (opts.splitComponents) {
      const comps = splitMaskIntoConnectedComponents(mask, width, height, 3);
      for (const comp of comps) {
        const loops = extractBoundaryLoops(comp.mask, width, height);
        const pathParts = buildPathParts(loops, curveTol, cornerAngleDeg, useCubicSpline);
        if (pathParts.length > 0) {
          layers.push({ colorHex: hex, svgPath: pathParts.join(' '), pixelCount: comp.pixelCount, bounds: comp.bounds });
        }
      }
    } else {
      const loops = extractBoundaryLoops(mask, width, height);
      const pathParts = buildPathParts(loops, curveTol, cornerAngleDeg, useCubicSpline);
      if (pathParts.length > 0) {
        layers.push({ colorHex: hex, svgPath: pathParts.join(' '), pixelCount });
      }
    }
  }

  layers.sort((a, b) => b.pixelCount - a.pixelCount);

  if (hiFi && !opts.splitComponents && layers.length > 1) {
    const unionMask = new Uint8Array(width * height);
    for (const p of fgIndices) unionMask[p] = 1;
    const unionLoops = extractBoundaryLoops(unionMask, width, height);
    const unionParts = buildPathParts(unionLoops, curveTol, cornerAngleDeg, useCubicSpline);
    if (unionParts.length > 0) {
      layers.unshift({
        colorHex: layers[0].colorHex,
        svgPath: unionParts.join(' '),
        pixelCount: fgIndices.length,
      });
    }
  }

  return layers;
}

// ============================================================================
// TRUE CHORD-ANGLE CORNER DETECTOR + SCHNEIDER CUBIC BEZIER / LINE FITTER
// ============================================================================

function buildPathParts(
  loops: Array<Pt[]>,
  curveTol: number,
  cornerAngleDeg: number,
  useCubicSpline: boolean
): string[] {
  const parts: string[] = [];
  for (const loop of loops) {
    if (loop.length < 3) continue;
    if (!useCubicSpline || loop.length <= 8) {
      // Exact polygon for small test shapes or tiny 3-8 vertex polygons
      const cmds = [`M ${loop[0].x.toFixed(1)} ${loop[0].y.toFixed(1)}`];
      for (let i = 1; i < loop.length; i++) {
        cmds.push(`L ${loop[i].x.toFixed(1)} ${loop[i].y.toFixed(1)}`);
      }
      cmds.push('Z');
      parts.push(cmds.join(' '));
      continue;
    }
    const d = fitLoopToCubicBezierSvg(loop, curveTol, cornerAngleDeg);
    if (d) parts.push(d);
  }
  return parts;
}

/**
 * Resamples a raw pixel-grid loop into evenly spaced ~1px points, detects TRUE geometric corners
 * using multi-pixel chord vectors (immune to 1px pixel staircases!), smooths only the interior of
 * each corner-to-corner run, and fits exact Straight Lines (`L`) or Least-Squares Cubic Beziers (`C`)!
 */
function fitLoopToCubicBezierSvg(rawLoop: Pt[], maxError: number, cornerAngleDeg: number): string {
  // 1. Expand compressed pixel runs into unit-stepped points for uniform chord measurement
  const dense: Pt[] = [];
  for (let i = 0; i < rawLoop.length; i++) {
    const a = rawLoop[i];
    const b = rawLoop[(i + 1) % rawLoop.length];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(dist));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      dense.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    }
  }
  const n = dense.length;
  if (n < 6) {
    return `M ${rawLoop[0].x.toFixed(1)} ${rawLoop[0].y.toFixed(1)} ` + rawLoop.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') + ' Z';
  }

  // 2. Measure true geometric turn angle using k-step chord vectors (k = 5px, immune to 1px staircases!)
  const k = Math.min(5, Math.max(2, Math.floor(n / 6)));
  const cosThresh = Math.cos((cornerAngleDeg * Math.PI) / 180);
  const turnScores = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const pPrev = dense[(i - k + n) % n];
    const pCurr = dense[i];
    const pNext = dense[(i + k) % n];
    const v1x = pCurr.x - pPrev.x;
    const v1y = pCurr.y - pPrev.y;
    const v2x = pNext.x - pCurr.x;
    const v2y = pNext.y - pCurr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 > 0.1 && l2 > 0.1) {
      const cosA = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (cosA <= cosThresh) {
        turnScores[i] = 1 - cosA; // higher = sharper corner!
      }
    }
  }

  // Non-maximum suppression within +/- k window so each real corner emits exactly 1 crisp vertex!
  const cornerIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turnScores[i] <= 0) continue;
    let isPeak = true;
    for (let d = -k; d <= k; d++) {
      if (d === 0) continue;
      const ni = (i + d + n) % n;
      if (turnScores[ni] > turnScores[i] || (turnScores[ni] === turnScores[i] && ni < i)) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) cornerIndices.push(i);
  }

  // If loop is a smooth circle/oval with no corners (like the Moon!), split into 2 halves at extreme X
  if (cornerIndices.length === 0) {
    let minIdx = 0;
    let maxIdx = 0;
    for (let i = 1; i < n; i++) {
      if (dense[i].x < dense[minIdx].x) minIdx = i;
      if (dense[i].x > dense[maxIdx].x) maxIdx = i;
    }
    cornerIndices.push(minIdx);
    if (maxIdx !== minIdx) cornerIndices.push(maxIdx);
    cornerIndices.sort((a, b) => a - b);
  }

  const cmds: string[] = [];
  const startPt = dense[cornerIndices[0]];
  cmds.push(`M ${startPt.x.toFixed(1)} ${startPt.y.toFixed(1)}`);

  for (let c = 0; c < cornerIndices.length; c++) {
    const i0 = cornerIndices[c];
    const i1 = cornerIndices[(c + 1) % cornerIndices.length];
    const seg: Pt[] = [];
    let idx = i0;
    while (true) {
      seg.push(dense[idx]);
      if (idx === i1 && seg.length > 1) break;
      idx = (idx + 1) % n;
      if (seg.length > n + 1) break;
    }

    // Lightly smooth interior points (endpoints stay pinned 100% EXACT on the true geometric corners!)
    const smoothed = smoothSegmentInterior(seg, 2);
    fitSegmentRecursive(smoothed, maxError, cmds, 0);
  }

  cmds.push('Z');
  return cmds.join(' ');
}

function smoothSegmentInterior(pts: Pt[], passes: number): Pt[] {
  if (pts.length <= 3) return pts;
  let curr = pts;
  for (let p = 0; p < passes; p++) {
    const next: Pt[] = [curr[0]];
    for (let i = 1; i < curr.length - 1; i++) {
      next.push({
        x: curr[i].x * 0.5 + (curr[i - 1].x + curr[i + 1].x) * 0.25,
        y: curr[i].y * 0.5 + (curr[i - 1].y + curr[i + 1].y) * 0.25,
      });
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/**
 * Fits a single straight line (`L`) if all points lie within `maxError` of the chord,
 * otherwise fits a Least-Squares Cubic Bezier (`C`), recursively splitting at max error if needed!
 */
function fitSegmentRecursive(pts: Pt[], maxError: number, cmds: string[], depth: number): void {
  const m = pts.length;
  if (m < 2) return;
  const p0 = pts[0];
  const p3 = pts[m - 1];

  // 1. Check if a pure laser-straight line fits within maxError!
  let maxLineErr = 0;
  for (let i = 1; i < m - 1; i++) {
    const d = perpendicularDistance(pts[i], p0, p3);
    if (d > maxLineErr) maxLineErr = d;
  }
  if (maxLineErr <= maxError * 0.9 || m <= 3) {
    cmds.push(`L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`);
    return;
  }

  // 2. Chord-length parameterization + endpoint tangents -> Least-Squares Cubic Bezier (Schneider 1990)
  const u = new Float64Array(m);
  let totalLen = 0;
  for (let i = 1; i < m; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    u[i] = totalLen;
  }
  if (totalLen < 0.001) {
    cmds.push(`L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`);
    return;
  }
  for (let i = 1; i < m; i++) u[i] /= totalLen;

  const tSpan = Math.min(3, m - 1);
  const t1 = normalizeVec(pts[tSpan].x - p0.x, pts[tSpan].y - p0.y);
  const t2 = normalizeVec(pts[m - 1 - tSpan].x - p3.x, pts[m - 1 - tSpan].y - p3.y);

  // Solve 2x2 least-squares for alpha1, alpha2 handle lengths
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < m; i++) {
    const t = u[i];
    const omt = 1 - t;
    const b0 = omt * omt * omt;
    const b1 = 3 * omt * omt * t;
    const b2 = 3 * omt * t * t;
    const b3 = t * t * t;
    const a1x = t1.x * b1, a1y = t1.y * b1;
    const a2x = t2.x * b2, a2y = t2.y * b2;

    c00 += a1x * a1x + a1y * a1y;
    c01 += a1x * a2x + a1y * a2y;
    c11 += a2x * a2x + a2y * a2y;

    const tmpX = pts[i].x - (p0.x * (b0 + b1) + p3.x * (b2 + b3));
    const tmpY = pts[i].y - (p0.y * (b0 + b1) + p3.y * (b2 + b3));
    x0 += a1x * tmpX + a1y * tmpY;
    x1 += a2x * tmpX + a2y * tmpY;
  }

  const det = c00 * c11 - c01 * c01;
  const fallbackAlpha = Math.hypot(p3.x - p0.x, p3.y - p0.y) / 3;
  let alpha1 = Math.abs(det) > 1e-6 ? (x0 * c11 - x1 * c01) / det : fallbackAlpha;
  let alpha2 = Math.abs(det) > 1e-6 ? (c00 * x1 - c01 * x0) / det : fallbackAlpha;

  if (alpha1 < 0.01 || alpha2 < 0.01 || alpha1 > totalLen * 1.2 || alpha2 > totalLen * 1.2) {
    alpha1 = fallbackAlpha;
    alpha2 = fallbackAlpha;
  }

  const p1: Pt = { x: p0.x + t1.x * alpha1, y: p0.y + t1.y * alpha1 };
  const p2: Pt = { x: p3.x + t2.x * alpha2, y: p3.y + t2.y * alpha2 };

  // Evaluate max cubic error
  let maxErr = 0;
  let splitIdx = Math.floor(m / 2);
  for (let i = 1; i < m - 1; i++) {
    const t = u[i];
    const omt = 1 - t;
    const bx = omt * omt * omt * p0.x + 3 * omt * omt * t * p1.x + 3 * omt * t * t * p2.x + t * t * t * p3.x;
    const by = omt * omt * omt * p0.y + 3 * omt * omt * t * p1.y + 3 * omt * t * t * p2.y + t * t * t * p3.y;
    const err = Math.hypot(pts[i].x - bx, pts[i].y - by);
    if (err > maxErr) {
      maxErr = err;
      splitIdx = i;
    }
  }

  if (maxErr <= maxError || depth >= 6 || m <= 5) {
    cmds.push(`C ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`);
    return;
  }

  // Split at maximum error point & recurse
  fitSegmentRecursive(pts.slice(0, splitIdx + 1), maxError, cmds, depth + 1);
  fitSegmentRecursive(pts.slice(splitIdx), maxError, cmds, depth + 1);
}

function normalizeVec(x: number, y: number): Pt {
  const len = Math.hypot(x, y);
  return len > 1e-6 ? { x: x / len, y: y / len } : { x: 1, y: 0 };
}

function splitMaskIntoConnectedComponents(
  mask: Uint8Array,
  w: number,
  h: number,
  minPixels: number
): Array<{ mask: Uint8Array; pixelCount: number; bounds: { x: number; y: number; width: number; height: number } }> {
  const visited = new Uint8Array(w * h);
  const results: Array<{ mask: Uint8Array; pixelCount: number; bounds: { x: number; y: number; width: number; height: number } }> = [];

  for (let i = 0; i < w * h; i++) {
    if (mask[i] === 0 || visited[i]) continue;
    const compPixels: number[] = [];
    const stack: number[] = [i];
    visited[i] = 1;
    let minX = w, minY = h, maxX = 0, maxY = 0;

    while (stack.length > 0) {
      const p = stack.pop()!;
      compPixels.push(p);
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && mask[p - 1] && !visited[p - 1]) { visited[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !visited[p + 1]) { visited[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !visited[p - w]) { visited[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !visited[p + w]) { visited[p + w] = 1; stack.push(p + w); }
    }

    if (compPixels.length >= minPixels) {
      const subMask = new Uint8Array(w * h);
      for (const p of compPixels) subMask[p] = 1;
      results.push({
        mask: subMask,
        pixelCount: compPixels.length,
        bounds: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
      });
    }
  }
  return results;
}

export async function vectorizeImageDataUrl(
  imageDataUrl: string,
  targetBoxWidth: number,
  targetBoxHeight: number,
  opts: VectorizeOptions = {}
): Promise<{ cleanedDataUrl: string; layers: TracedVectorLayer[]; sampleWidth: number; sampleHeight: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxSample = Math.max(64, Math.min(2048, opts.maxResolution ?? (opts.highFidelity ? 1600 : 512)));
      const ratio = Math.min(maxSample / Math.max(1, img.width), maxSample / Math.max(1, img.height), 1);
      const sw = Math.max(16, Math.round(img.width * ratio));
      const sh = Math.max(16, Math.round(img.height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, sw, sh);
      const imgData = ctx.getImageData(0, 0, sw, sh);

      if (opts.removeBackground !== false) {
        removeBackgroundInPlace(imgData.data, sw, sh, opts.bgTolerance ?? 26);
        ctx.putImageData(imgData, 0, 0);
      }
      const cleanedDataUrl = canvas.toDataURL('image/png');

      const rawLayers = traceRgbaToVectorLayers(imgData.data, sw, sh, {
        ...opts,
        removeBackground: false,
      });

      const scaleX = targetBoxWidth / sw;
      const scaleY = targetBoxHeight / sh;
      const scaledLayers = rawLayers.map((ly) => ({
        ...ly,
        svgPath: scaleSvgPathCoordinates(ly.svgPath, scaleX, scaleY),
        bounds: ly.bounds
          ? {
              x: ly.bounds.x * scaleX,
              y: ly.bounds.y * scaleY,
              width: ly.bounds.width * scaleX,
              height: ly.bounds.height * scaleY,
            }
          : undefined,
      }));

      resolve({ cleanedDataUrl, layers: scaledLayers, sampleWidth: sw, sampleHeight: sh });
    };
    img.onerror = (e) => reject(e);
    img.src = imageDataUrl;
  });
}

function extractBoundaryLoops(mask: Uint8Array, w: number, h: number): Array<Pt[]> {
  const stride = w + 1;
  const outgoing = new Map<number, number[]>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k1 = y1 * stride + x1;
    const k2 = y2 * stride + x2;
    const arr = outgoing.get(k1);
    if (arr) arr.push(k2);
    else outgoing.set(k1, [k2]);
  };

  const at = (x: number, y: number) => (x >= 0 && x < w && y >= 0 && y < h ? mask[y * w + x] === 1 : false);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) addEdge(x, y, x + 1, y);
      if (!at(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) addEdge(x, y + 1, x, y);
    }
  }

  const loops: Array<Pt[]> = [];

  for (const [startKey, targets] of outgoing.entries()) {
    while (targets.length > 0) {
      const loop: Pt[] = [];
      let currKey = startKey;
      let prevDx = 1;
      let prevDy = 0;
      let guard = 0;

      while (guard < 80000) {
        guard++;
        const cx = currKey % stride;
        const cy = (currKey - cx) / stride;
        loop.push({ x: cx, y: cy });

        const nextList = outgoing.get(currKey);
        if (!nextList || nextList.length === 0) break;

        let pickIdx = 0;
        if (nextList.length > 1) {
          let bestScore = -99;
          for (let i = 0; i < nextList.length; i++) {
            const nk = nextList[i];
            const nx = nk % stride;
            const ny = (nk - nx) / stride;
            const dx = nx - cx;
            const dy = ny - cy;
            const cross = prevDx * dy - prevDy * dx;
            const dot = prevDx * dx + prevDy * dy;
            const score = cross > 0 ? 2 : dot > 0 ? 1 : 0;
            if (score > bestScore) {
              bestScore = score;
              pickIdx = i;
            }
          }
        }

        const nextKey = nextList.splice(pickIdx, 1)[0];
        const nx = nextKey % stride;
        const ny = (nextKey - nx) / stride;
        prevDx = nx - cx;
        prevDy = ny - cy;
        currKey = nextKey;
        if (currKey === startKey) break;
      }

      if (loop.length >= 4) {
        const compressed: Pt[] = [];
        for (let i = 0; i < loop.length; i++) {
          const p0 = loop[(i - 1 + loop.length) % loop.length];
          const p1 = loop[i];
          const p2 = loop[(i + 1) % loop.length];
          const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
          if (cross !== 0) compressed.push(p1);
        }
        if (compressed.length >= 3) loops.push(compressed);
      }
    }
  }

  return loops;
}

function perpendicularDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function scaleSvgPathCoordinates(d: string, sx: number, sy: number): string {
  const tokens = d.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return d;
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const tk = tokens[i];
    if (tk === 'M' || tk === 'L') {
      out.push(`${tk} ${(Number(tokens[i + 1]) * sx).toFixed(1)} ${(Number(tokens[i + 2]) * sy).toFixed(1)}`);
      i += 3;
    } else if (tk === 'Q') {
      out.push(
        `Q ${(Number(tokens[i + 1]) * sx).toFixed(1)} ${(Number(tokens[i + 2]) * sy).toFixed(1)} ${(Number(tokens[i + 3]) * sx).toFixed(1)} ${(Number(tokens[i + 4]) * sy).toFixed(1)}`
      );
      i += 5;
    } else if (tk === 'C') {
      out.push(
        `C ${(Number(tokens[i + 1]) * sx).toFixed(1)} ${(Number(tokens[i + 2]) * sy).toFixed(1)} ${(Number(tokens[i + 3]) * sx).toFixed(1)} ${(Number(tokens[i + 4]) * sy).toFixed(1)} ${(Number(tokens[i + 5]) * sx).toFixed(1)} ${(Number(tokens[i + 6]) * sy).toFixed(1)}`
      );
      i += 7;
    } else {
      out.push(tk);
      i += 1;
    }
  }
  return out.join(' ');
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}
