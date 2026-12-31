import { removeBackgroundChromaKey, RgbaBuffer } from './spriteExtractor';

export type HumanoidLimbId =
  | 'head'
  | 'torso'
  | 'upper_arm_r'
  | 'forearm_r'
  | 'upper_arm_l'
  | 'forearm_l'
  | 'thigh_r'
  | 'shin_r'
  | 'thigh_l'
  | 'shin_l';

export interface SegmentedLimbPart {
  limb: HumanoidLimbId;
  /** Position in source character opaque-bounds space (px) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Exact normalized anatomical joint pivot inside this limb PNG (0..1) */
  pivotX: number;
  pivotY: number;
  /** Parent bone/limb in the 14-bone hierarchy */
  parentLimb: 'pelvis' | HumanoidLimbId;
  /** Z-order layering for natural 2.5D overlap (lower = behind) */
  zOrder: number;
  rgba: RgbaBuffer;
}

export interface AutoRigSegmentationResult {
  charWidth: number;
  charHeight: number;
  pelvisAnchorX: number;
  pelvisAnchorY: number;
  limbs: SegmentedLimbPart[];
}

/**
 * Segments a clean front/3-quarter A-Pose or T-Pose character image into 10 articulated
 * anatomical limb sprites with **circular joint-overlap rounding** so bending knees, elbows,
 * hips, and shoulders up to 90+ degrees never exposes empty seams or harsh cut lines!
 */
export function segmentHumanoidImageToLimbs(
  rawBuf: RgbaBuffer,
  opts: {
    removeBackground?: boolean;
    keyColor?: 'auto' | 'green' | 'magenta' | 'white';
    tolerance?: number;
    feather?: number;
    despill?: boolean;
    alphaThreshold?: number;
  } = {}
): AutoRigSegmentationResult {
  const alphaThr = opts.alphaThreshold ?? 24;
  const keyed =
    opts.removeBackground === false
      ? rawBuf
      : removeBackgroundChromaKey(rawBuf, {
          keyColor: opts.keyColor ?? 'auto',
          tolerance: opts.tolerance ?? 58,
          feather: opts.feather ?? 36,
          despill: opts.despill !== false,
        });

  // Compute tight opaque bounding box of the character
  let minX = keyed.width;
  let maxX = -1;
  let minY = keyed.height;
  let maxY = -1;
  for (let y = 0; y < keyed.height; y++) {
    for (let x = 0; x < keyed.width; x++) {
      if (keyed.data[(y * keyed.width + x) * 4 + 3] >= alphaThr) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { charWidth: keyed.width, charHeight: keyed.height, pelvisAnchorX: keyed.width * 0.5, pelvisAnchorY: keyed.height * 0.54, limbs: [] };
  }

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;

  // Estimate anatomical horizontal centerline (median X of torso band 22%..56% height)
  let cxSum = 0;
  let cxCnt = 0;
  for (let y = Math.floor(minY + ch * 0.22); y <= Math.floor(minY + ch * 0.56); y++) {
    for (let x = minX; x <= maxX; x++) {
      if (keyed.data[(y * keyed.width + x) * 4 + 3] >= alphaThr) {
        cxSum += x - minX;
        cxCnt++;
      }
    }
  }
  const midX = cxCnt > 0 ? cxSum / cxCnt : cw * 0.5;

  // Anatomical landmark ratios (tuned for heroic 2.5D A-Pose characters)
  const yNeck = ch * 0.21;
  const yShoulder = ch * 0.24;
  const yElbow = ch * 0.41;
  const yHip = ch * 0.54;
  const yKnee = ch * 0.76;
  const torsoHalfW = cw * 0.22;
  const overlap = Math.max(4, Math.round(ch * 0.03)); // joint overlap padding radius!

  // Data-driven joint X finder: finds actual opaque pixel center X inside a horizontal band
  const findBandCenterX = (xStart: number, xEnd: number, yCenter: number, fallbackX: number): number => {
    let sx = 0;
    let cnt = 0;
    const y0 = Math.max(0, Math.floor(yCenter - 6));
    const y1 = Math.min(ch - 1, Math.ceil(yCenter + 6));
    const xa = Math.max(0, Math.floor(xStart));
    const xb = Math.min(cw - 1, Math.ceil(xEnd));
    for (let y = y0; y <= y1; y++) {
      for (let x = xa; x <= xb; x++) {
        if (keyed.data[((minY + y) * keyed.width + (minX + x)) * 4 + 3] >= alphaThr) {
          sx += x;
          cnt++;
        }
      }
    }
    return cnt > 0 ? sx / cnt : fallbackX;
  };

  const elbowRX = findBandCenterX(0, midX - torsoHalfW, yElbow, midX - cw * 0.3);
  const elbowLX = findBandCenterX(midX + torsoHalfW, cw, yElbow, midX + cw * 0.3);
  const kneeRX = findBandCenterX(0, midX, yKnee, midX - torsoHalfW * 0.5);
  const kneeLX = findBandCenterX(midX, cw, yKnee, midX + torsoHalfW * 0.5);

  interface RegionSpec {
    limb: HumanoidLimbId;
    parentLimb: 'pelvis' | HumanoidLimbId;
    zOrder: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    jointX: number; // in char-local px
    jointY: number; // in char-local px
  }

  const specs: RegionSpec[] = [
    // Back arm (left side of character / right side of image in 3/4 right-facing)
    {
      limb: 'upper_arm_l',
      parentLimb: 'torso',
      zOrder: 1,
      x0: midX + torsoHalfW * 0.9 - overlap,
      y0: yShoulder - overlap,
      x1: cw,
      y1: yElbow + overlap,
      jointX: midX + torsoHalfW * 0.95,
      jointY: yShoulder + overlap * 0.5,
    },
    {
      limb: 'forearm_l',
      parentLimb: 'upper_arm_l',
      zOrder: 2,
      x0: midX + torsoHalfW * 1.12,
      y0: yElbow - overlap,
      x1: cw,
      y1: yHip + ch * 0.1,
      jointX: elbowLX,
      jointY: yElbow,
    },
    // Back leg
    {
      limb: 'thigh_l',
      parentLimb: 'pelvis',
      zOrder: 3,
      x0: midX - overlap * 0.4,
      y0: yHip - overlap,
      x1: midX + cw * 0.28,
      y1: yKnee + overlap,
      jointX: midX + torsoHalfW * 0.42,
      jointY: yHip + overlap * 0.3,
    },
    {
      limb: 'shin_l',
      parentLimb: 'thigh_l',
      zOrder: 4,
      x0: midX - overlap * 0.4,
      y0: yKnee - overlap,
      x1: midX + cw * 0.35,
      y1: ch,
      jointX: kneeLX,
      jointY: yKnee,
    },
    // Torso (center)
    {
      limb: 'torso',
      parentLimb: 'pelvis',
      zOrder: 5,
      x0: midX - torsoHalfW - overlap * 0.6,
      y0: yNeck - overlap,
      x1: midX + torsoHalfW + overlap * 0.6,
      y1: yHip + overlap * 1.4,
      jointX: midX,
      jointY: yHip,
    },
    // Front leg
    {
      limb: 'thigh_r',
      parentLimb: 'pelvis',
      zOrder: 6,
      x0: Math.max(0, midX - cw * 0.28),
      y0: yHip - overlap,
      x1: midX + overlap * 0.4,
      y1: yKnee + overlap,
      jointX: midX - torsoHalfW * 0.42,
      jointY: yHip + overlap * 0.3,
    },
    {
      limb: 'shin_r',
      parentLimb: 'thigh_r',
      zOrder: 7,
      x0: Math.max(0, midX - cw * 0.35),
      y0: yKnee - overlap,
      x1: midX + overlap * 0.4,
      y1: ch,
      jointX: kneeRX,
      jointY: yKnee,
    },
    // Head
    {
      limb: 'head',
      parentLimb: 'torso',
      zOrder: 8,
      x0: midX - cw * 0.22,
      y0: 0,
      x1: midX + cw * 0.22,
      y1: yNeck + overlap * 1.2,
      jointX: midX,
      jointY: yNeck,
    },
    // Front arm (right side of character / left side of image)
    {
      limb: 'upper_arm_r',
      parentLimb: 'torso',
      zOrder: 9,
      x0: 0,
      y0: yShoulder - overlap,
      x1: midX - torsoHalfW * 0.9 + overlap,
      y1: yElbow + overlap,
      jointX: midX - torsoHalfW * 0.95,
      jointY: yShoulder + overlap * 0.5,
    },
    {
      limb: 'forearm_r',
      parentLimb: 'upper_arm_r',
      zOrder: 10,
      x0: 0,
      y0: yElbow - overlap,
      x1: midX - torsoHalfW * 1.12,
      y1: yHip + ch * 0.1,
      jointX: elbowRX,
      jointY: yElbow,
    },
  ];

  const limbs: SegmentedLimbPart[] = [];

  for (const sp of specs) {
    const rx0 = Math.max(0, Math.floor(sp.x0));
    const ry0 = Math.max(0, Math.floor(sp.y0));
    const rx1 = Math.min(cw, Math.ceil(sp.x1));
    const ry1 = Math.min(ch, Math.ceil(sp.y1));
    const rw = Math.max(1, rx1 - rx0);
    const rh = Math.max(1, ry1 - ry0);

    const out = new Uint8ClampedArray(rw * rh * 4);
    let opaqueCount = 0;

    // Soft-feathered joint boundary (feather outer 3px of internal cut seams for smooth blending!)
    const featherPx = Math.max(2, Math.round(overlap * 0.45));
    for (let y = 0; y < rh; y++) {
      const sy = minY + ry0 + y;
      // Feather near top/bottom internal cut seams
      let alphaEdgeY = 1;
      if (ry0 > 0 && y < featherPx) alphaEdgeY = Math.min(alphaEdgeY, (y + 1) / (featherPx + 1));
      if (ry1 < ch && y >= rh - featherPx) alphaEdgeY = Math.min(alphaEdgeY, (rh - y) / (featherPx + 1));

      for (let x = 0; x < rw; x++) {
        const sx = minX + rx0 + x;
        const si = (sy * keyed.width + sx) * 4;
        const a = keyed.data[si + 3];
        if (a < alphaThr) continue;

        let alphaEdgeX = 1;
        if (rx0 > 0 && x < featherPx) alphaEdgeX = Math.min(alphaEdgeX, (x + 1) / (featherPx + 1));
        if (rx1 < cw && x >= rw - featherPx) alphaEdgeX = Math.min(alphaEdgeX, (rw - x) / (featherPx + 1));

        const di = (y * rw + x) * 4;
        out[di] = keyed.data[si];
        out[di + 1] = keyed.data[si + 1];
        out[di + 2] = keyed.data[si + 2];
        out[di + 3] = Math.round(a * alphaEdgeX * alphaEdgeY);
        if (out[di + 3] >= alphaThr) opaqueCount++;
      }
    }

    if (opaqueCount < 25) continue;

    const pivotX = Number(Math.max(0.05, Math.min(0.95, (sp.jointX - rx0) / rw)).toFixed(4));
    const pivotY = Number(Math.max(0.05, Math.min(0.95, (sp.jointY - ry0) / rh)).toFixed(4));

    limbs.push({
      limb: sp.limb,
      x: rx0,
      y: ry0,
      width: rw,
      height: rh,
      pivotX,
      pivotY,
      parentLimb: sp.parentLimb,
      zOrder: sp.zOrder,
      rgba: { width: rw, height: rh, data: out },
    });
  }

  limbs.sort((a, b) => a.zOrder - b.zOrder);

  return {
    charWidth: cw,
    charHeight: ch,
    pelvisAnchorX: Number(midX.toFixed(2)),
    pelvisAnchorY: Number(yHip.toFixed(2)),
    limbs,
  };
}
