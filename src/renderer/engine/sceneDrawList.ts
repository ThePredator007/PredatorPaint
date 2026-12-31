import {
  BrushStroke,
  DesignToken,
  EasingName,
  EmitterConfig,
  FillLayer,
  InteractionStateName,
  UiSkin,
  LayerEffect,
  NodeKeyframe,
  PredatorProject,
  ProjectFontAsset,
  SceneNode,
  StrokeLayer,
  SubtitleStyle,
} from '@shared/types/scene';
import { nodeToLocalSvgPath } from './vectorGeometry';
import {
  brushStrokeToSvgPath,
  evaluateCameraAtFrame,
  getActiveShotAtFrame,
  resolveCelStrokesAtFrame,
} from './brushAndStoryEngine';
import { resolvePixelSpriteFrameAtTimelineFrame } from './pixelEngine';
import { evaluateFullRigOverrides, RigTransformOverride } from './rigEngine';
import { evaluateSkinnedMeshLocalVertices } from './meshEngine';
import { resolveSpriteClipFrameAtTimelineFrame } from './spriteSheetEngine';
import { planBar } from '../export/unityUiParts';
import { DAMAGE_DEMO, meltOverlay, numberAt, numberOverlay } from './uiFx';
import { CompiledFx, amountText, evaluateUiFx, ghostOf, isFxPart } from './uiFxNode';

export interface DrawTextLine {
  text: string;
  x: number;
  y: number;
}

export interface CompiledDrawNode {
  id: string;
  name: string;
  nodeType: SceneNode['type'];
  x: number;
  y: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
  opacity: number;
  blendMode: SceneNode['blendMode'];
  clipContent: boolean;
  maskSvgPath?: string;
  maskOffsetX?: number;
  maskOffsetY?: number;
  shapeSvgPath?: string;
  fills: FillLayer[];
  strokes: StrokeLayer[];
  effects: LayerEffect[];
  skin?: UiSkin;
  strokesBatch?: BrushStroke[];
  strokeCacheKey?: string;
  imageUrl?: string;
  ghostTrail?: Array<{
    imageUrl: string;
    offsetX: number;
    offsetY: number;
    scaleX: number;
    scaleY: number;
    opacity: number;
    tintColor: string;
  }>;
  deformedMesh?: {
    vertices: number[];
    uvs: number[];
    triangles: number[];
  };
  boneOverlay?: {
    length: number;
    color: string;
  };
  pixelSpriteFrame?: {
    gridWidth: number;
    gridHeight: number;
    palette: string[];
    rleBase64: string;
  };
  particles?: Array<{
    x: number;
    y: number;
    size: number;
    opacity: number;
    color: string;
    rotation: number;
    stampPath?: string;
    additive?: boolean;
  }>;
  textBlock?: {
    lines: string[];
    fontFamily: string;
    fontSize: number;
    fontWeight: number;
    letterSpacing: number;
    lineHeightPx: number;
    textAlign: 'left' | 'center' | 'right';
    verticalAlign: 'top' | 'middle' | 'bottom';
    /** Capitals sit exactly in the middle, as Unity shows them (UI kit) */
    centered?: boolean;
    fills: FillLayer[];
    strokeColor?: string;
    strokeWidth?: number;
    shadowColor?: string;
    shadowBlur?: number;
    shadowOffsetX?: number;
    shadowOffsetY?: number;
  };
  speakerBadge?: {
    speaker: string;
    bgColor: string;
    textColor: string;
  };
  children: CompiledDrawNode[];
  fx?: CompiledFx;
  /** Drawn over the light and shade of the parent: seconds of a cooldown */
  over?: boolean;
  /** Filling of a bar that is shown up to here, 0 to 1 */
  uncover?: { vertical: boolean; to: number };
  /** Drawn before its parent */
  behind?: boolean;
}

export interface CompiledSubtitleOverlay {
  speaker?: string;
  subtitle: string;
  lines: string[];
  lineHeightPx: number;
  opacity: number;
  backgroundMode: 'none' | 'bar' | 'box';
  cornerRadius: number;
  position: 'bottom' | 'top';
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  textStartY: number;
  speakerY?: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  textColor: string;
  speakerColor: string;
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  backgroundColor: string;
  borderColor: string;
}

export interface CompiledDrawList {
  width: number;
  height: number;
  background?: string;
  camera: {
    baked: boolean;
    x: number;
    y: number;
    zoom: number;
    rotation: number;
  };
  fonts: ProjectFontAsset[];
  root: CompiledDrawNode;
  legacyCelStrokes: Array<{ opacity: number; strokes: BrushStroke[]; cacheKey: string }>;
  subtitle?: CompiledSubtitleOverlay;
}

export interface CompileDrawListOptions {
  animationFrame?: number;
  bakeCamera?: boolean; // default true!
  includeSubtitles?: boolean;
  showBones?: boolean;
  subtitleStyleOverride?: SubtitleStyle;
  activeEditState?: InteractionStateName;
  selectedIds?: string[];
  interactiveStateMap?: Record<string, InteractionStateName>;
  /** Glows, shadows and blurs as large at 2x as at 1x */
  scaleEffects?: boolean;
  /** Direct frame preview in Pixel Studio / VFX editor when timeline playback is paused */
  pixelFrameOverride?: { nodeId: string; frameIndex: number };
}

const strokeSvgWeakCache = new WeakMap<BrushStroke, string>();

export function getCachedBrushStrokeSvgPath(stroke: BrushStroke, boilJitterSeed = 0): string {
  if (boilJitterSeed !== 0) {
    const jittered: BrushStroke = {
      ...stroke,
      points: stroke.points.map((pt, i) => ({
        x: pt.x + Math.sin(boilJitterSeed * 13.7 + i * 3.1) * 1.35,
        y: pt.y + Math.cos(boilJitterSeed * 19.3 + i * 2.7) * 1.35,
        pressure: pt.pressure,
      })),
    };
    return brushStrokeToSvgPath(jittered);
  }
  let cached = strokeSvgWeakCache.get(stroke);
  if (!cached) {
    cached = brushStrokeToSvgPath(stroke);
    strokeSvgWeakCache.set(stroke, cached);
  }
  return cached;
}

export function evaluateEasing(rawT: number, easing: EasingName = 'linear'): number {
  const t = Math.max(0, Math.min(1, rawT));
  if (easing === 'hold') return t < 1 ? 0 : 1;
  if (easing === 'linear') return t;
  if (easing === 'in') return t * t * t;
  if (easing === 'out' || easing === 'ease-out') return 1 - Math.pow(1 - t, 3);
  if (easing === 'in-out' || easing === 'ease-in-out') {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  if (easing === 'back') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  if (easing === 'spring' || easing === 'elastic') {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
  if (easing.startsWith('cubic-bezier(')) {
    const inner = easing.slice(13, -1).split(',').map((s) => Number(s.trim()));
    if (inner.length === 4 && inner.every(Number.isFinite)) {
      return solveCubicBezier(inner[0], inner[1], inner[2], inner[3], t);
    }
  }
  return t;
}

function solveCubicBezier(p1x: number, p1y: number, p2x: number, p2y: number, x: number): number {
  let u = x;
  for (let i = 0; i < 6; i++) {
    const bx = 3 * (1 - u) * (1 - u) * u * p1x + 3 * (1 - u) * u * u * p2x + u * u * u - x;
    const dbx =
      3 * (1 - u) * (1 - u) * p1x +
      6 * (1 - u) * u * (p2x - p1x) +
      3 * u * u * (1 - p2x);
    if (Math.abs(dbx) < 1e-5) break;
    u = Math.max(0, Math.min(1, u - bx / dbx));
  }
  return 3 * (1 - u) * (1 - u) * u * p1y + 3 * (1 - u) * u * u * p2y + u * u * u;
}

export function interpolateNodeKeyframes(
  kfs: NodeKeyframe[] | undefined,
  frame: number
): Partial<NodeKeyframe> | null {
  if (!kfs || kfs.length === 0) return null;
  const sorted = kfs.length > 1 && kfs[0].frame > kfs[kfs.length - 1].frame
    ? [...kfs].sort((a, b) => a.frame - b.frame)
    : kfs;

  if (frame <= sorted[0].frame) return sorted[0];
  if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1];

  // Binary search for fast O(log N) lookup on dense 1000+ keyframe tracks!
  let lo = 0;
  let hi = sorted.length - 2;
  let idx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frame >= sorted[mid].frame && frame <= sorted[mid + 1].frame) {
      idx = mid;
      break;
    }
    if (frame < sorted[mid].frame) hi = mid - 1;
    else lo = mid + 1;
  }

  const a = sorted[idx];
  const b = sorted[idx + 1];
  const rawT = (frame - a.frame) / Math.max(1, b.frame - a.frame);
  const t = evaluateEasing(rawT, a.easing ?? 'linear');

  const lerpOpt = (va?: number, vb?: number) =>
    va !== undefined && vb !== undefined ? va + (vb - va) * t : (va ?? vb);

  return {
    x: lerpOpt(a.x, b.x),
    y: lerpOpt(a.y, b.y),
    scale: lerpOpt(a.scale, b.scale),
    scaleX: lerpOpt(a.scaleX ?? a.scale, b.scaleX ?? b.scale),
    scaleY: lerpOpt(a.scaleY ?? a.scale, b.scaleY ?? b.scale),
    skewX: lerpOpt(a.skewX, b.skewY !== undefined && a.skewX === undefined ? 0 : b.skewX),
    skewY: lerpOpt(a.skewY, b.skewY),
    rotation: lerpOpt(a.rotation, b.rotation),
    opacity: lerpOpt(a.opacity, b.opacity),
    fillColor: a.fillColor && b.fillColor ? lerpHexColor(a.fillColor, b.fillColor, t) : (t < 0.5 ? a.fillColor : b.fillColor),
    svgPath: a.svgPath && b.svgPath ? morphSvgPathNumbers(a.svgPath, b.svgPath, t) : (t < 0.5 ? a.svgPath : b.svgPath),
    activeAttachment: t < 1 ? a.activeAttachment : (b.activeAttachment ?? a.activeAttachment),
    activeClip: t < 1 ? a.activeClip : (b.activeClip ?? a.activeClip),
  };
}

function lerpHexColor(c1: string, c2: string, t: number): string {
  const p1 = parseHexRgb(c1);
  const p2 = parseHexRgb(c2);
  if (!p1 || !p2) return t < 0.5 ? c1 : c2;
  const r = Math.round(p1[0] + (p2[0] - p1[0]) * t);
  const g = Math.round(p1[1] + (p2[1] - p1[1]) * t);
  const b = Math.round(p1[2] + (p2[2] - p1[2]) * t);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  if (!hex.startsWith('#')) return null;
  const clean = hex.slice(1);
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function morphSvgPathNumbers(d1: string, d2: string, t: number): string {
  const nums1 = d1.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  const nums2 = d2.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  const cmds1 = d1.replace(/-?\d+(\.\d+)?/g, '#');
  const cmds2 = d2.replace(/-?\d+(\.\d+)?/g, '#');
  if (cmds1 !== cmds2 || nums1.length !== nums2.length) {
    return t < 0.5 ? d1 : d2;
  }
  let i = 0;
  return d1.replace(/-?\d+(\.\d+)?/g, () => {
    const v = nums1[i] + (nums2[i] - nums1[i]) * t;
    i++;
    return Number(v.toFixed(2)).toString();
  });
}

function resolveTokensInFills(fills: FillLayer[], tokenMap: Map<string, DesignToken>): FillLayer[] {
  if (tokenMap.size === 0) return fills;
  return fills.map((f) => {
    const resolvedColor = f.tokenRef && tokenMap.has(f.tokenRef) ? String(tokenMap.get(f.tokenRef)!.value) : f.color;
    const resolvedStops = f.stops?.map((s) => ({
      ...s,
      color: s.tokenRef && tokenMap.has(s.tokenRef) ? String(tokenMap.get(s.tokenRef)!.value) : s.color,
    }));
    return { ...f, color: resolvedColor, stops: resolvedStops };
  });
}

function resolveTokensInStrokes(strokes: StrokeLayer[], tokenMap: Map<string, DesignToken>): StrokeLayer[] {
  if (tokenMap.size === 0) return strokes;
  return strokes.map((s) => ({
    ...s,
    color: s.tokenRef && tokenMap.has(s.tokenRef) ? String(tokenMap.get(s.tokenRef)!.value) : s.color,
  }));
}

export function scaleSvgPathString(svgPath: string, sx: number, sy: number): string {
  if (Math.abs(sx - 1) < 1e-3 && Math.abs(sy - 1) < 1e-3) return svgPath;
  const tokens = svgPath.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return svgPath;
  const out: string[] = [];
  let cmd = 'M';
  let paramIdx = 0;

  for (const tk of tokens) {
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      paramIdx = 0;
      out.push(tk);
      continue;
    }
    const val = Number(tk);
    const upper = cmd.toUpperCase();
    let scaled = val;
    if (upper === 'H') {
      scaled = val * sx;
    } else if (upper === 'V') {
      scaled = val * sy;
    } else if (upper === 'A') {
      const m = paramIdx % 7;
      if (m === 0) scaled = val * sx;
      else if (m === 1) scaled = val * sy;
      else if (m === 5) scaled = val * sx;
      else if (m === 6) scaled = val * sy;
    } else {
      scaled = paramIdx % 2 === 0 ? val * sx : val * sy;
    }
    paramIdx++;
    out.push(Number(scaled.toFixed(2)).toString());
  }
  return out.join(' ');
}

function measureSvgPathIntrinsicBounds(svgPath: string): { maxX: number; maxY: number } | null {
  const nums = svgPath.match(/-?\d*\.?\d+/g)?.map(Number);
  if (!nums || nums.length < 4) return null;
  let maxX = 0;
  let maxY = 0;
  for (let i = 0; i < nums.length - 1; i += 2) {
    if (nums[i] > maxX) maxX = nums[i];
    if (nums[i + 1] > maxY) maxY = nums[i + 1];
  }
  return maxX > 1 && maxY > 1 ? { maxX, maxY } : null;
}

export function evaluateParticlesAtFrame(cfg: EmitterConfig, frame: number, boxW: number, boxH: number) {
  const particles: CompiledDrawNode['particles'] = [];
  const life = Math.max(4, cfg.lifetimeFrames);
  const additive = cfg.blendMode === 'lighter';
  const isTopFall =
    cfg.preset === 'rain' || cfg.preset === 'snow' || cfg.preset === 'leaves' || cfg.preset === 'ash';
  const isCenterOrigin = cfg.preset === 'sparks';
  const isBottomRise =
    cfg.preset === 'embers' || cfg.preset === 'smoke' || cfg.preset === 'bubbles';
  const alignToVelocity = cfg.preset === 'rain' || cfg.preset === 'sparks';

  if (cfg.rate > 0) {
    const count = Math.min(280, Math.max(1, Math.round((cfg.rate * life) / 24)));
    for (let i = 0; i < count; i++) {
      const h1 = pseudoHash(cfg.seed + i * 101);
      const h2 = pseudoHash(cfg.seed + i * 313);
      const h3 = pseudoHash(cfg.seed + i * 719);
      const phase = Math.floor(h1 * life);
      const age = (((frame + phase) % life) + life) % life;
      const progress = age / life;

      const spawnX = isCenterOrigin
        ? (0.42 + h2 * 0.16) * boxW
        : isTopFall
          ? (0.04 + h2 * 0.92) * boxW
          : (0.12 + h2 * 0.76) * boxW;
      const spawnY = isTopFall
        ? (h3 * 0.16 - 0.04) * boxH
        : isCenterOrigin
          ? (0.42 + h3 * 0.16) * boxH
          : isBottomRise
            ? (0.62 + h3 * 0.32) * boxH
            : (0.18 + h3 * 0.68) * boxH;

      const angleDeg = cfg.directionAngle + (h1 - 0.5) * cfg.spreadAngle;
      const angleRad = (angleDeg * Math.PI) / 180;
      const speedFactor = cfg.speed * (0.65 + h2 * 0.7);
      const swayX =
        cfg.preset === 'snow' || cfg.preset === 'leaves' || cfg.preset === 'fireflies' || cfg.preset === 'bubbles'
          ? Math.sin(age * 0.16 + h3 * Math.PI * 2) * (cfg.preset === 'leaves' ? 14 : 7)
          : 0;
      const vx = Math.cos(angleRad) * speedFactor + cfg.windX;
      const vy = Math.sin(angleRad) * speedFactor;

      const x = spawnX + vx * age + swayX;
      const y = spawnY + vy * age + 0.5 * cfg.gravityY * age * age;
      const size = Math.max(0.5, cfg.startSize + (cfg.endSize - cfg.startSize) * progress);
      const pulse =
        cfg.preset === 'fireflies' ? 0.55 + 0.45 * Math.sin(progress * Math.PI * 3 + h2 * 6) : 1;
      const fadeBell = progress < 0.15 ? progress / 0.15 : 1 - (progress - 0.15) / 0.85;
      const opacity = Math.max(
        0,
        Math.min(1, (cfg.startOpacity + (cfg.endOpacity - cfg.startOpacity) * progress) * fadeBell * pulse)
      );
      const color = cfg.endColor ? lerpHexColor(cfg.color, cfg.endColor, progress) : cfg.color;
      const instVy = vy + cfg.gravityY * age;
      const rotation = alignToVelocity
        ? (Math.atan2(instVy, vx) * 180) / Math.PI
        : (h3 * 360 + age * 4) % 360;

      particles.push({
        x,
        y,
        size,
        opacity,
        color,
        rotation,
        stampPath: cfg.stampPath,
        additive,
      });
    }
  }

  // One-shot particle bursts at exact impact frames (`bursts: [{ frame, count, x?, y?, speed?, spreadAngle? }]`)
  if (cfg.bursts?.length) {
    cfg.bursts.forEach((burst, bIdx) => {
      const age = frame - burst.frame;
      if (age < 0 || age >= life) return;
      const progress = age / life;
      const bCount = Math.min(200, Math.max(1, burst.count));
      const originX = burst.x ?? boxW * 0.5;
      const originY = burst.y ?? boxH * 0.5;
      const bSpeed = burst.speed ?? cfg.speed * 1.6;
      const bSpread = burst.spreadAngle ?? Math.max(90, cfg.spreadAngle);

      for (let i = 0; i < bCount; i++) {
        const h1 = pseudoHash(cfg.seed + bIdx * 997 + i * 131);
        const h2 = pseudoHash(cfg.seed + bIdx * 997 + i * 389);
        const h3 = pseudoHash(cfg.seed + bIdx * 997 + i * 743);
        const angleDeg = cfg.directionAngle + (h1 - 0.5) * bSpread;
        const angleRad = (angleDeg * Math.PI) / 180;
        const spd = bSpeed * (0.45 + h2 * 0.9);
        const vx = Math.cos(angleRad) * spd + cfg.windX;
        const vy = Math.sin(angleRad) * spd;

        const x = originX + vx * age;
        const y = originY + vy * age + 0.5 * cfg.gravityY * age * age;
        const size = Math.max(0.5, cfg.startSize + (cfg.endSize - cfg.startSize) * progress);
        const fadeOut = 1 - progress;
        const opacity = Math.max(0, Math.min(1, (cfg.startOpacity + (cfg.endOpacity - cfg.startOpacity) * progress) * fadeOut));
        const color = cfg.endColor ? lerpHexColor(cfg.color, cfg.endColor, progress) : cfg.color;
        const instVy = vy + cfg.gravityY * age;
        const rotation = alignToVelocity
          ? (Math.atan2(instVy, vx) * 180) / Math.PI
          : (h3 * 360 + age * 6) % 360;

        particles.push({
          x,
          y,
          size,
          opacity,
          color,
          rotation,
          stampPath: cfg.stampPath,
          additive,
        });
      }
    });
  }

  return particles;
}

function pseudoHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Solves 2-bone analytical Inverse Kinematics in page/parent space, returning local rotation overrides (degrees)
 * for rootNodeId and midNodeId so endNodeId reaches targetNodeId!
 */
/**
 * Solves 2-bone analytical Inverse Kinematics for a hierarchical limb chain (root -> mid -> end -> target),
 * returning exact absolute rotation overrides (degrees) for rootNodeId and midNodeId so endNodeId's pivot
 * reaches targetNodeId's pivot!
 */
export interface Mat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY_MAT2D: Mat2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

export function mulMat2D(m1: Mat2D, m2: Mat2D): Mat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    tx: m1.a * m2.tx + m1.c * m2.ty + m1.tx,
    ty: m1.b * m2.tx + m1.d * m2.ty + m1.ty,
  };
}

export function applyMat2D(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.tx,
    y: m.b * x + m.d * y + m.ty,
  };
}

export function invertMat2D(m: Mat2D): Mat2D {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-8) return IDENTITY_MAT2D;
  const invDet = 1 / det;
  const a = m.d * invDet;
  const b = -m.b * invDet;
  const c = -m.c * invDet;
  const d = m.a * invDet;
  return {
    a,
    b,
    c,
    d,
    tx: -(a * m.tx + c * m.ty),
    ty: -(b * m.tx + d * m.ty),
  };
}

export function buildNodeLocalMatrix(params: {
  x: number;
  y: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  rotationDeg: number;
  scaleX: number;
  scaleY: number;
  skewXDeg: number;
  skewYDeg: number;
}): Mat2D {
  const px = params.width * params.pivotX;
  const py = params.height * params.pivotY;
  const rad = (params.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const kx = Math.tan((params.skewXDeg * Math.PI) / 180);
  const ky = Math.tan((params.skewYDeg * Math.PI) / 180);

  const rsA = cos + (-sin) * ky;
  const rsB = sin + cos * ky;
  const rsC = cos * kx + (-sin);
  const rsD = sin * kx + cos;

  const a = rsA * params.scaleX;
  const b = rsB * params.scaleX;
  const c = rsC * params.scaleY;
  const d = rsD * params.scaleY;

  return {
    a,
    b,
    c,
    d,
    tx: params.x + px - (a * px + c * py),
    ty: params.y + py - (b * px + d * py),
  };
}

export function evaluateNodeAnimPropsAtFrame(
  n: SceneNode,
  tl: PredatorProject['pages'][number]['timeline'],
  frame: number | undefined,
  camEval: { x: number; y: number }
) {
  const kf = frame !== undefined && tl ? interpolateNodeKeyframes(tl.nodeKeyframes[n.id], frame) : null;
  let x = kf?.x ?? n.x;
  let y = kf?.y ?? n.y;
  let rotation = kf?.rotation ?? n.rotation;
  const scaleX = kf?.scaleX ?? kf?.scale ?? n.scaleX ?? 1;
  const scaleY = kf?.scaleY ?? kf?.scale ?? n.scaleY ?? 1;
  const skewX = kf?.skewX ?? n.skewX ?? 0;
  const skewY = kf?.skewY ?? n.skewY ?? 0;

  if (frame !== undefined && n.motions?.length) {
    const fps = tl?.fps ?? 24;
    const sec = frame / Math.max(1, fps);
    for (const m of n.motions) {
      if (!m.enabled) continue;
      const spd = m.speed ?? 1;
      const amp = m.amplitude ?? 6;
      const phase = (m.seed ?? 0) * 1.7;
      if (m.type === 'sway') {
        rotation += Math.sin(sec * spd * Math.PI * 2 + phase) * amp;
      } else if (m.type === 'bob') {
        y += Math.sin(sec * spd * Math.PI * 2 + phase) * amp;
      } else if (m.type === 'parallax') {
        const depth = m.depth ?? 0.5;
        x -= camEval.x * (depth - 1);
        y -= camEval.y * (depth - 1);
      }
    }
  }

  return {
    x,
    y,
    width: n.width,
    height: n.height,
    pivotX: n.pivotX ?? 0.5,
    pivotY: n.pivotY ?? 0.5,
    rotationDeg: rotation,
    scaleX,
    scaleY,
    skewXDeg: skewX,
    skewYDeg: skewY,
  };
}

export function computeIkRotations(
  project: PredatorProject,
  frame: number | undefined,
  stageRootId?: string
): Record<string, { rotationDeg: number }> {
  const overrides: Record<string, { rotationDeg: number }> = {};
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = page?.timeline;
  if (!tl?.ikConstraints?.length) return overrides;

  const resolvedStageRoot = stageRootId ?? page?.rootIds?.[0];
  const camEval =
    tl && frame !== undefined ? evaluateCameraAtFrame(tl.cameraKeyframes, frame) : { x: 0, y: 0, zoom: 1, rotation: 0 };

  const getWorldMatrix = (nid: string | null | undefined): Mat2D => {
    if (!nid || nid === resolvedStageRoot || !project.nodes[nid]) return IDENTITY_MAT2D;
    const n = project.nodes[nid];
    const parentMat = getWorldMatrix(n.parentId);
    const props = evaluateNodeAnimPropsAtFrame(n, tl, frame, camEval);
    if (overrides[n.id] !== undefined) {
      props.rotationDeg = overrides[n.id].rotationDeg;
    }
    return mulMat2D(parentMat, buildNodeLocalMatrix(props));
  };

  for (const ik of tl.ikConstraints) {
    if (!ik.enabled) continue;
    const rootNode = project.nodes[ik.rootNodeId];
    const midNode = project.nodes[ik.midNodeId];
    const endNode = project.nodes[ik.endNodeId];
    const targetNode = project.nodes[ik.targetNodeId];
    if (!rootNode || !midNode || !endNode || !targetNode) continue;

    const parentWorldMat = getWorldMatrix(rootNode.parentId);
    const invParentMat = invertMat2D(parentWorldMat);

    const targetProps = evaluateNodeAnimPropsAtFrame(targetNode, tl, frame, camEval);
    const targetWorldMat = getWorldMatrix(targetNode.id);
    const pTargetWorld = applyMat2D(
      targetWorldMat,
      targetProps.width * targetProps.pivotX,
      targetProps.height * targetProps.pivotY
    );
    const pTarget = applyMat2D(invParentMat, pTargetWorld.x, pTargetWorld.y);

    const rootProps0 = { ...evaluateNodeAnimPropsAtFrame(rootNode, tl, frame, camEval), rotationDeg: 0 };
    const midProps0 = { ...evaluateNodeAnimPropsAtFrame(midNode, tl, frame, camEval), rotationDeg: 0 };
    const endProps = evaluateNodeAnimPropsAtFrame(endNode, tl, frame, camEval);

    const rootMat0 = buildNodeLocalMatrix(rootProps0);
    const midMatInParent0 =
      midNode.parentId === rootNode.id ? mulMat2D(rootMat0, buildNodeLocalMatrix(midProps0)) : buildNodeLocalMatrix(midProps0);

    const pRoot = applyMat2D(rootMat0, rootProps0.width * rootProps0.pivotX, rootProps0.height * rootProps0.pivotY);
    const pMid = applyMat2D(midMatInParent0, midProps0.width * midProps0.pivotX, midProps0.height * midProps0.pivotY);
    const pEnd =
      endNode.parentId === midNode.id
        ? applyMat2D(midMatInParent0, endProps.x + endProps.width * endProps.pivotX, endProps.y + endProps.height * endProps.pivotY)
        : applyMat2D(buildNodeLocalMatrix({ ...endProps, rotationDeg: 0 }), endProps.width * endProps.pivotX, endProps.height * endProps.pivotY);

    const v1x = pMid.x - pRoot.x;
    const v1y = pMid.y - pRoot.y;
    const v2x = pEnd.x - pMid.x;
    const v2y = pEnd.y - pMid.y;

    const L1 = Math.max(1e-3, Math.hypot(v1x, v1y));
    const L2 = Math.max(1e-3, Math.hypot(v2x, v2y));
    const restAngle1 = Math.atan2(v1y, v1x);
    const restAngle2 = Math.atan2(v2y, v2x);

    const dx = pTarget.x - pRoot.x;
    const dy = pTarget.y - pRoot.y;
    const rawDist = Math.hypot(dx, dy);
    const clampedDist = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-4, rawDist));

    const targetAngle = Math.atan2(dy, dx);
    const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * L1 * clampedDist)));
    const cosGamma = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - clampedDist * clampedDist) / (2 * L1 * L2)));

    const bend = ik.bendDirection ?? 1;
    const theta1 = targetAngle - bend * Math.acos(cosAlpha);
    const deltaElbow = bend * (Math.PI - Math.acos(cosGamma));

    const rootRotDeg = ((theta1 - restAngle1) * 180) / Math.PI;
    const midRotDeg =
      midNode.parentId === rootNode.id
        ? ((deltaElbow - (restAngle2 - restAngle1)) * 180) / Math.PI
        : ((theta1 + deltaElbow - restAngle2) * 180) / Math.PI;

    overrides[ik.rootNodeId] = { rotationDeg: rootRotDeg };
    overrides[ik.midNodeId] = { rotationDeg: midRotDeg };

    const endMode = ik.endRotation ?? 'follow';
    if (endMode === 'target' || endMode === 'fixed') {
      const midWorldSolved = getWorldMatrix(midNode.id);
      const invMidWorld = invertMat2D(midWorldSolved);

      let desiredDirX = 1;
      let desiredDirY = 0;
      if (endMode === 'target') {
        desiredDirX = targetWorldMat.a;
        desiredDirY = targetWorldMat.b;
      } else {
        const fixedRad = (endProps.rotationDeg * Math.PI) / 180;
        desiredDirX = Math.cos(fixedRad);
        desiredDirY = Math.sin(fixedRad);
      }

      const localDirX = invMidWorld.a * desiredDirX + invMidWorld.c * desiredDirY;
      const localDirY = invMidWorld.b * desiredDirX + invMidWorld.d * desiredDirY;
      overrides[ik.endNodeId] = { rotationDeg: (Math.atan2(localDirY, localDirX) * 180) / Math.PI };
    }
  }

  return overrides;
}

/**
 * Samples and bakes IK constraints (`root`, `mid`, `end`) and procedural motions (`sway`, `bob`, `parallax`, `flicker`)
 * into explicit `NodeKeyframe[]` tracks across `[startFrame..endFrame]` every `sampleEvery` frames (for Unity layered export!).
 */
/**
 * Computes world-space 2D affine transform matrices for all nodes (relative to stageRootId)
 * at a given frame, incorporating keyframes, procedural motions, and rig overrides.
 */
export function computeWorldMatricesAtFrame(
  project: PredatorProject,
  frame: number | undefined,
  stageRootId?: string,
  rigOverrides?: Record<string, RigTransformOverride>
): Record<string, Mat2D> {
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = page?.timeline;
  const resolvedStageRoot = stageRootId ?? page?.rootIds?.[0];
  const camEval =
    tl && frame !== undefined ? evaluateCameraAtFrame(tl.cameraKeyframes, frame) : { x: 0, y: 0, zoom: 1, rotation: 0 };
  const overrides = rigOverrides ?? evaluateFullRigOverrides(project, frame, resolvedStageRoot);
  const cache: Record<string, Mat2D> = {};

  const resolve = (nid: string | null | undefined): Mat2D => {
    if (!nid || nid === resolvedStageRoot || !project.nodes[nid]) return IDENTITY_MAT2D;
    if (cache[nid]) return cache[nid];
    const n = project.nodes[nid];
    const parentMat = resolve(n.parentId);
    const props = evaluateNodeAnimPropsAtFrame(n, tl, frame, camEval);
    const ov = overrides[n.id];
    if (ov) {
      if (ov.rotationDeg !== undefined) props.rotationDeg = ov.rotationDeg;
      if (ov.x !== undefined) props.x = ov.x;
      if (ov.y !== undefined) props.y = ov.y;
      if (ov.scaleX !== undefined) props.scaleX = ov.scaleX;
      if (ov.scaleY !== undefined) props.scaleY = ov.scaleY;
    }
    const world = mulMat2D(parentMat, buildNodeLocalMatrix(props));
    cache[nid] = world;
    return world;
  };

  for (const nid of Object.keys(project.nodes)) {
    resolve(nid);
  }
  return cache;
}

export function bakeEvaluatedKeyframes(
  project: PredatorProject,
  opts: { nodeIds?: string[]; range?: [number, number]; sampleEvery?: number } = {}
): Record<string, NodeKeyframe[]> {
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = page?.timeline;
  if (!tl) return {};

  const startF = Math.max(0, opts.range?.[0] ?? 0);
  const endF = Math.min(tl.totalFrames - 1, opts.range?.[1] ?? tl.totalFrames - 1);
  const step = Math.max(1, Math.round(opts.sampleEvery ?? 1));

  // Default target nodes: all IK bones, rig constraint targets, spring chain bones, and procedural motion nodes!
  let targets = opts.nodeIds ?? [];
  if (targets.length === 0) {
    const autoSet = new Set<string>();
    for (const ik of tl.ikConstraints ?? []) {
      if (!ik.enabled) continue;
      autoSet.add(ik.rootNodeId);
      autoSet.add(ik.midNodeId);
      if (ik.endRotation && ik.endRotation !== 'follow') autoSet.add(ik.endNodeId);
    }
    for (const rc of tl.rigConstraints ?? []) {
      if (rc.enabled) autoSet.add(rc.sourceNodeId);
    }
    for (const sc of tl.springChains ?? []) {
      if (sc.enabled) {
        for (const bid of sc.boneIds) autoSet.add(bid);
      }
    }
    for (const n of Object.values(project.nodes)) {
      if (n.motions?.some((m) => m.enabled)) autoSet.add(n.id);
    }
    targets = Array.from(autoSet);
  }

  const baked: Record<string, NodeKeyframe[]> = {};
  for (const nid of targets) baked[nid] = [];

  const frameNumbers: number[] = [];
  for (let f = startF; f <= endF; f += step) frameNumbers.push(f);
  if (frameNumbers[frameNumbers.length - 1] !== endF) frameNumbers.push(endF);

  for (const f of frameNumbers) {
    const camEval = evaluateCameraAtFrame(tl.cameraKeyframes, f);
    const rigOv = evaluateFullRigOverrides(project, f, page.rootIds[0]);

    for (const nid of targets) {
      const n = project.nodes[nid];
      if (!n) continue;
      const props = evaluateNodeAnimPropsAtFrame(n, tl, f, camEval);
      const ov = rigOv[nid];
      const rot = ov?.rotationDeg !== undefined ? ov.rotationDeg : props.rotationDeg;
      const px = ov?.x !== undefined ? ov.x : props.x;
      const py = ov?.y !== undefined ? ov.y : props.y;
      const sx = ov?.scaleX !== undefined ? ov.scaleX : props.scaleX;
      const sy = ov?.scaleY !== undefined ? ov.scaleY : props.scaleY;

      const kf = interpolateNodeKeyframes(tl.nodeKeyframes[nid], f);
      let opacity = kf?.opacity ?? n.opacity;
      if (n.motions?.length) {
        const sec = f / Math.max(1, tl.fps || 24);
        for (const m of n.motions) {
          if (m.enabled && m.type === 'flicker') {
            const spd = m.speed ?? 1;
            const phase = (m.seed ?? 0) * 1.7;
            const fl = 0.78 + 0.22 * Math.sin(sec * spd * 19.7 + phase) * Math.cos(sec * spd * 7.3);
            opacity = Math.max(0, Math.min(1, opacity * fl));
          }
        }
      }

      baked[nid].push({
        frame: f,
        x: Number(px.toFixed(2)),
        y: Number(py.toFixed(2)),
        rotation: Number(rot.toFixed(2)),
        scaleX: Number(sx.toFixed(3)),
        scaleY: Number(sy.toFixed(3)),
        opacity: Number(opacity.toFixed(3)),
        easing: 'linear',
      });
    }
  }

  return baked;
}

export function computeLayoutBoxes(
  parent: SceneNode,
  project: PredatorProject
): Record<string, { x: number; y: number; width: number; height: number }> {
  const result: Record<string, { x: number; y: number; width: number; height: number }> = {};
  const children = parent.childIds
    .map((id) => project.nodes[id])
    .filter((n): n is SceneNode => Boolean(n && n.visible));

  if (!parent.autoLayout?.enabled) {
    for (const c of children) {
      result[c.id] = { x: c.x, y: c.y, width: c.width, height: c.height };
    }
    return result;
  }

  const { direction, gap, padding, justifyContent, alignItems } = parent.autoLayout;
  const innerW = Math.max(0, parent.width - padding.left - padding.right);
  const innerH = Math.max(0, parent.height - padding.top - padding.bottom);

  if (direction === 'vertical') {
    const sizes = children.map((c) => ({
      node: c,
      w: c.sizingHorizontal === 'fill' || alignItems === 'stretch' ? innerW : c.width,
      h: c.height,
    }));
    const totalH = sizes.reduce((acc, s) => acc + s.h, 0) + Math.max(0, sizes.length - 1) * gap;
    let curY =
      padding.top +
      (justifyContent === 'center' ? (innerH - totalH) / 2 : justifyContent === 'end' ? innerH - totalH : 0);
    const dynamicGap =
      justifyContent === 'space-between' && sizes.length > 1
        ? (innerH - sizes.reduce((acc, s) => acc + s.h, 0)) / (sizes.length - 1)
        : gap;

    for (const item of sizes) {
      const x =
        padding.left +
        (alignItems === 'center' ? (innerW - item.w) / 2 : alignItems === 'end' ? innerW - item.w : 0);
      result[item.node.id] = { x, y: curY, width: item.w, height: item.h };
      curY += item.h + dynamicGap;
    }
    return result;
  }

  if (direction === 'horizontal') {
    const sizes = children.map((c) => ({
      node: c,
      w: c.width,
      h: c.sizingVertical === 'fill' || alignItems === 'stretch' ? innerH : c.height,
    }));
    const totalW = sizes.reduce((acc, s) => acc + s.w, 0) + Math.max(0, sizes.length - 1) * gap;
    let curX =
      padding.left +
      (justifyContent === 'center' ? (innerW - totalW) / 2 : justifyContent === 'end' ? innerW - totalW : 0);
    const dynamicGap =
      justifyContent === 'space-between' && sizes.length > 1
        ? (innerW - sizes.reduce((acc, s) => acc + s.w, 0)) / (sizes.length - 1)
        : gap;

    for (const item of sizes) {
      const y =
        padding.top +
        (alignItems === 'center' ? (innerH - item.h) / 2 : alignItems === 'end' ? innerH - item.h : 0);
      result[item.node.id] = { x: curX, y, width: item.w, height: item.h };
      curX += item.w + dynamicGap;
    }
    return result;
  }

  let curX = padding.left;
  let curY = padding.top;
  let rowMaxH = 0;
  for (const c of children) {
    if (curX + c.width > parent.width - padding.right && curX > padding.left) {
      curX = padding.left;
      curY += rowMaxH + gap;
      rowMaxH = 0;
    }
    result[c.id] = { x: curX, y: curY, width: c.width, height: c.height };
    curX += c.width + gap;
    rowMaxH = Math.max(rowMaxH, c.height);
  }
  return result;
}

/** Width of a letter in sizes of the font: closer to the truth than one width for all */
const letterWidth = (c: string) => (/[iıjlİI.,:;'!|]/.test(c) ? 0.29 : /[ frt()\-]/.test(c) ? 0.36 : /[mwMW@]/.test(c) ? 0.88 : /\p{Lu}/u.test(c) ? 0.68 : 0.55);

/** exact: goes by the letters; without it every letter counts the same, as older projects are used to */
export function wrapTextLines(content: string, maxWidth: number, fontSize: number, letterSpacing = 0, wordWrap = true, exact = false): string[] {
  const paragraphs = content.split(/\r?\n/);
  if (!wordWrap || maxWidth <= 0) return paragraphs;
  if (exact) {
    const long = (s: string) => [...s].reduce((a, c) => a + letterWidth(c) * fontSize + letterSpacing, 0);
    return paragraphs.flatMap((para) => {
      const lines: string[] = [];
      for (const word of para.split(' ')) {
        const last = lines[lines.length - 1];
        if (last !== undefined && long(`${last} ${word}`) <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
        else lines.push(word);
      }
      return lines;
    });
  }

  const avgCharW = fontSize * 0.56 + letterSpacing;
  const maxChars = Math.max(4, Math.floor(maxWidth / Math.max(1, avgCharW)));
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      lines.push(para);
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (next.length > maxChars && current) {
        lines.push(current);
        current = w;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

export function compileSceneToDrawList(
  rootNode: SceneNode,
  project: PredatorProject,
  opts: CompileDrawListOptions = {}
): CompiledDrawList {
  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = activePage?.timeline;
  const frame = opts.animationFrame ?? (tl ? tl.currentFrame : undefined);
  const bakeCamera = opts.bakeCamera ?? true;

  const tokenMap = new Map<string, DesignToken>();
  for (const tk of project.tokens ?? []) {
    tokenMap.set(tk.id, tk);
    tokenMap.set(tk.name, tk);
  }

  const camEval =
    tl && frame !== undefined && bakeCamera
      ? evaluateCameraAtFrame(tl.cameraKeyframes, frame)
      : { x: 0, y: 0, zoom: 1, rotation: 0 };

  const rigOverrides = evaluateFullRigOverrides(project, frame, rootNode.id);
  const hasAnySkinnedMesh = Object.values(project.nodes).some((n) => Boolean(n.mesh?.enabled));
  const worldMatrices = hasAnySkinnedMesh
    ? computeWorldMatricesAtFrame(project, frame, rootNode.id, rigOverrides)
    : null;

  /** Knob of a switch that is on: at the other end. */
  const knobBox = (child: SceneNode, parent: SceneNode, b: { x: number; y: number; width: number; height: number }, whole: number) =>
    child.componentTag === 'knob' && parent.skin?.part === 'switch' && parent.skin.on ? { ...b, x: whole - b.x - b.width } : b;

  const compileNode = (
    node: SceneNode,
    box: { x: number; y: number; width: number; height: number },
    activeSiblingMask?: { svgPath: string; maskX: number; maskY: number },
    parentTextColor?: string
  ): CompiledDrawNode | null => {
    if (!node.visible) return null;

    const kf = frame !== undefined && tl ? interpolateNodeKeyframes(tl.nodeKeyframes[node.id], frame) : null;
    const stateKey =
      opts.interactiveStateMap?.[node.id] ??
      (opts.selectedIds?.includes(node.id) ? opts.activeEditState : undefined) ??
      'default';
    let stateOverride = stateKey !== 'default' ? node.states?.[stateKey] : undefined;
    if (node.skin?.on && node.states?.on && stateKey !== 'disabled') {
      stateOverride = { ...node.states.on, ...stateOverride, textColor: node.states.on.textColor ?? stateOverride?.textColor, skin: { ...stateOverride?.skin, ...node.states.on.skin } };
    }
    // The look of a button also colors the texts on it
    const textColor = stateOverride?.textColor ?? parentTextColor;
    const rigOv = rigOverrides[node.id];

    let x = (rigOv?.x ?? kf?.x ?? box.x) + (stateOverride?.offsetX ?? 0);
    let y = (rigOv?.y ?? kf?.y ?? box.y) + (stateOverride?.offsetY ?? 0);
    let rotation = rigOv?.rotationDeg !== undefined ? rigOv.rotationDeg : (kf?.rotation ?? node.rotation);
    let scaleX = (rigOv?.scaleX ?? kf?.scaleX ?? kf?.scale ?? node.scaleX ?? 1) * (stateOverride?.scale ?? 1);
    let scaleY = (rigOv?.scaleY ?? kf?.scaleY ?? kf?.scale ?? node.scaleY ?? 1) * (stateOverride?.scale ?? 1);
    const skewX = kf?.skewX ?? node.skewX ?? 0;
    const skewY = kf?.skewY ?? node.skewY ?? 0;
    let opacity = kf?.opacity ?? stateOverride?.opacity ?? node.opacity;
    let boilSeed = 0;

    // Effects of the UI only play on the timeline: a picture without a frame shows the finished screen.
    const fxTime = opts.animationFrame !== undefined && node.uiFx?.length ? opts.animationFrame / Math.max(1, tl?.fps ?? 30) : undefined;
    const bar = fxTime !== undefined && node.uiFx!.some((f) => f.kind === 'melt') ? planBar(node, box, computeLayoutBoxes({ ...node, width: box.width, height: box.height }, project), project) : undefined;
    const fx = fxTime !== undefined ? evaluateUiFx(node, { ...box, x, y }, fxTime, tl ? tl.totalFrames / Math.max(1, tl.fps) : 0, bar?.value ?? 1) : undefined;
    if (fx?.pose) {
      x += fx.pose.dx;
      y += fx.pose.dy;
      scaleX *= fx.pose.scaleX;
      scaleY *= fx.pose.scaleY;
      rotation += fx.pose.rot;
      opacity *= fx.pose.a;
    }
    if (fx?.melt) x += fx.melt.at.shake;

    // Procedural motions: sway, bob, flicker, boil, parallax
    if (frame !== undefined && node.motions?.length) {
      const fps = tl?.fps ?? 24;
      const sec = frame / Math.max(1, fps);
      for (const m of node.motions) {
        if (!m.enabled) continue;
        const spd = m.speed ?? 1;
        const amp = m.amplitude ?? 6;
        const phase = (m.seed ?? 0) * 1.7;
        if (m.type === 'sway') {
          if (rigOv?.rotationDeg === undefined) {
            rotation += Math.sin(sec * spd * Math.PI * 2 + phase) * amp;
          }
        } else if (m.type === 'bob') {
          y += Math.sin(sec * spd * Math.PI * 2 + phase) * amp;
        } else if (m.type === 'flicker') {
          const fl = 0.78 + 0.22 * Math.sin(sec * spd * 19.7 + phase) * Math.cos(sec * spd * 7.3);
          opacity = Math.max(0, Math.min(1, opacity * fl));
        } else if (m.type === 'boil') {
          boilSeed = Math.floor(frame / Math.max(1, Math.round(3 / spd))) + 1 + (m.seed ?? 0);
        } else if (m.type === 'parallax') {
          const depth = m.depth ?? 0.5;
          x -= camEval.x * (depth - 1);
          y -= camEval.y * (depth - 1);
        }
      }
    }

    let rawFills = stateOverride?.fills ?? node.fills;
    if (kf?.fillColor && rawFills.length > 0) {
      rawFills = [{ ...rawFills[0], type: 'solid', color: kf.fillColor }, ...rawFills.slice(1)];
    }
    const fills = resolveTokensInFills(rawFills, tokenMap);
    const strokes = resolveTokensInStrokes(stateOverride?.strokes ?? node.strokes, tokenMap);
    const effects = stateOverride?.effects ?? node.effects;

    // Compute local vector shape path (scaling path nodes when width/height changed!)
    let shapeSvgPath: string | undefined;
    if (
      node.type !== 'group' &&
      node.type !== 'bone' &&
      node.type !== 'slot' &&
      node.type !== 'text' &&
      node.type !== 'drawing' &&
      node.type !== 'cel' &&
      node.type !== 'emitter' &&
      node.type !== 'image' &&
      node.type !== 'pixel-sprite'
    ) {
      const resized: SceneNode = {
        ...node,
        width: box.width,
        height: box.height,
        svgPath: kf?.svgPath ?? node.svgPath,
      };
      let rawPath = nodeToLocalSvgPath(resized);
      if (node.type === 'path' && resized.svgPath && (!node.points || node.points.length === 0)) {
        const iw = node.intrinsicPathWidth ?? measureSvgPathIntrinsicBounds(resized.svgPath)?.maxX;
        const ih = node.intrinsicPathHeight ?? measureSvgPathIntrinsicBounds(resized.svgPath)?.maxY;
        if (iw && ih && (Math.abs(iw - box.width) > 0.5 || Math.abs(ih - box.height) > 0.5)) {
          rawPath = scaleSvgPathString(resized.svgPath, box.width / iw, box.height / ih);
        }
      }
      shapeSvgPath = rawPath;
    }

    // Mask resolution (either explicit maskNodeId or sibling isMask)
    let maskSvgPath: string | undefined;
    let maskOffsetX = 0;
    let maskOffsetY = 0;
    if (node.maskNodeId && project.nodes[node.maskNodeId]) {
      const maskNode = project.nodes[node.maskNodeId];
      maskSvgPath = nodeToLocalSvgPath(maskNode);
      maskOffsetX = maskNode.x - x;
      maskOffsetY = maskNode.y - y;
    } else if (activeSiblingMask) {
      maskSvgPath = activeSiblingMask.svgPath;
      maskOffsetX = activeSiblingMask.maskX - x;
      maskOffsetY = activeSiblingMask.maskY - y;
    }

    // Drawing or Cel node strokes
    let strokesBatch: BrushStroke[] | undefined;
    let strokeCacheKey: string | undefined;
    if (node.type === 'drawing' && node.brushStrokes?.length) {
      strokesBatch = boilSeed
        ? node.brushStrokes.map((st, idx) => ({
            ...st,
            points: st.points.map((pt, pi) => ({
              x: pt.x + Math.sin(boilSeed * 11 + idx + pi) * 1.3,
              y: pt.y + Math.cos(boilSeed * 17 + idx + pi) * 1.3,
              pressure: pt.pressure,
            })),
          }))
        : node.brushStrokes;
      strokeCacheKey = boilSeed ? undefined : `drawing:${node.id}:${node.brushStrokes.length}`;
    } else if (node.type === 'cel' && node.celFrames) {
      const f = frame ?? 0;
      let resolved = node.celFrames[f];
      if (!resolved && node.holdPreviousCel) {
        for (let pf = f - 1; pf >= 0; pf--) {
          if (node.celFrames[pf]) {
            resolved = node.celFrames[pf];
            break;
          }
        }
      }
      if (resolved?.length) {
        strokesBatch = resolved;
        strokeCacheKey = boilSeed ? undefined : `celnode:${node.id}:${f}:${resolved.length}`;
      }
    }

    // Image asset resolution (supports spriteClips, deduplicated project.assets[assetId], slotAttachments, or inline imageUrl)
    let imageUrl: string | undefined;
    let slotActiveChildId: string | undefined;
    let ghostTrail: CompiledDrawNode['ghostTrail'];

    if (node.spriteClips && Object.keys(node.spriteClips.clips).length > 0) {
      const fCur = frame ?? 0;
      const tlFps = tl?.fps ?? 24;
      // An item rendered from 3D always plays the clip its character is playing.
      const wearer = (node.spriteClips.equipment3d || node.spriteClips.followsParent) && node.parentId ? project.nodes[node.parentId] : undefined;
      const clipOwnerId = wearer?.id ?? node.id;
      const activeClipName = wearer
        ? ((tl?.nodeKeyframes[wearer.id] ?? []).filter((k) => k.frame <= fCur && k.activeClip !== undefined).at(-1)?.activeClip ??
          wearer.spriteClips?.activeClip)
        : kf?.activeClip;
      const findClipStartFrame = (targetF: number, clipName: string | undefined): number => {
        if (!tl?.nodeKeyframes[clipOwnerId]?.length || !clipName) return 0;
        const kfs = tl.nodeKeyframes[clipOwnerId];
        let startF = 0;
        let prevClip: string | undefined;
        for (const item of kfs) {
          if (item.frame > targetF) break;
          if (item.activeClip !== undefined && item.activeClip !== prevClip) {
            startF = item.frame;
            prevClip = item.activeClip;
          }
        }
        return startF;
      };
      const curClipStart = findClipStartFrame(fCur, activeClipName);
      const absent = node.spriteClips.followsParent && wearer && !node.spriteClips.clips[activeClipName ?? ''];
      const resolvedClip = absent
        ? null
        : resolveSpriteClipFrameAtTimelineFrame(node.spriteClips, activeClipName, Math.max(0, fCur - curClipStart), tlFps);
      if (resolvedClip) {
        const ref = resolvedClip.frame.assetId;
        imageUrl = project.assets?.[ref]?.dataUrl || ref;
        x += resolvedClip.frame.offsetX ?? 0;
        y += resolvedClip.frame.offsetY ?? 0;
        scaleX *= resolvedClip.frame.scaleX ?? 1;
        scaleY *= resolvedClip.frame.scaleY ?? 1;

        const gtCfg = resolvedClip.clip.ghostTrail ?? node.spriteClips.ghostTrail;
        if (gtCfg?.enabled && gtCfg.count > 0 && fCur > 0) {
          const step = Math.max(1, Math.round(gtCfg.stepFrames || 1));
          const count = Math.min(5, Math.max(1, Math.round(gtCfg.count)));
          const ghosts: NonNullable<CompiledDrawNode['ghostTrail']> = [];
          for (let gi = count; gi >= 1; gi--) {
            const pf = Math.max(0, fCur - gi * step);
            const pkf = tl ? interpolateNodeKeyframes(tl.nodeKeyframes[node.id], pf) : null;
            const prevClipName = pkf?.activeClip ?? kf?.activeClip;
            const prevClipStart = findClipStartFrame(pf, prevClipName);
            const prevRes = resolveSpriteClipFrameAtTimelineFrame(
              node.spriteClips,
              prevClipName,
              Math.max(0, pf - prevClipStart),
              tlFps
            );
            if (!prevRes) continue;
            const pRef = prevRes.frame.assetId;
            const pUrl = project.assets?.[pRef]?.dataUrl || pRef;
            const px = (pkf?.x ?? box.x) + (prevRes.frame.offsetX ?? 0);
            const py = (pkf?.y ?? box.y) + (prevRes.frame.offsetY ?? 0);
            const falloff = 1 - (gi - 1) / Math.max(1, count);
            ghosts.push({
              imageUrl: pUrl,
              offsetX: px - x,
              offsetY: py - y,
              scaleX: prevRes.frame.scaleX ?? 1,
              scaleY: prevRes.frame.scaleY ?? 1,
              opacity: Math.max(0.05, Math.min(0.85, (gtCfg.opacity ?? 0.38) * falloff)),
              tintColor: gtCfg.tintColor || '#f97316',
            });
          }
          if (ghosts.length > 0) ghostTrail = ghosts;
        }
      }
    } else if (node.type === 'image') {
      imageUrl = (node.assetId && project.assets?.[node.assetId]?.dataUrl) || node.imageUrl;
    } else if (node.type === 'slot' && node.slotAttachments) {
      const activeKey = kf?.activeAttachment ?? node.activeAttachment;
      if (activeKey && node.slotAttachments[activeKey]) {
        const ref = node.slotAttachments[activeKey];
        if (project.assets?.[ref]?.dataUrl) {
          imageUrl = project.assets[ref].dataUrl;
        } else if (project.nodes[ref]) {
          slotActiveChildId = ref;
        }
      }
    }

    // 2D Skinned Mesh Deformation (Linear Blend Skinning against live bone world matrices!)
    let deformedMesh: CompiledDrawNode['deformedMesh'];
    if (imageUrl && node.mesh?.enabled && worldMatrices && worldMatrices[node.id]) {
      deformedMesh = evaluateSkinnedMeshLocalVertices({
        mesh: node.mesh,
        width: box.width,
        height: box.height,
        nodeWorldMatrix: worldMatrices[node.id],
        currentBoneWorldMatrices: worldMatrices,
      });
    }

    // Optional editor bone visualization overlay
    const boneOverlay: CompiledDrawNode['boneOverlay'] =
      node.type === 'bone' && opts.showBones
        ? { length: node.boneLength ?? node.width ?? 40, color: node.boneColor ?? '#38bdf8' }
        : undefined;

    // Pixel Sprite active animation + direction frame resolution
    let pixelSpriteFrame: CompiledDrawNode['pixelSpriteFrame'];
    if (node.type === 'pixel-sprite' && node.pixelSprite) {
      // Equipment always shows the clip and direction its character is showing.
      const wearer = (node.pixelSprite.equipment || node.pixelSprite.equipment3d) && node.parentId ? project.nodes[node.parentId]?.pixelSprite : undefined;
      const effectivePs = wearer
        ? { ...node.pixelSprite, activeAnimation: wearer.activeAnimation, activeDirection: wearer.activeDirection }
        : node.pixelSprite;

      const directOverride =
        opts.pixelFrameOverride && (opts.pixelFrameOverride.nodeId === node.id || (wearer && opts.pixelFrameOverride.nodeId === node.parentId))
          ? opts.pixelFrameOverride.frameIndex
          : undefined;

      if (directOverride !== undefined) {
        const clip = effectivePs.animations[effectivePs.activeAnimation] ?? Object.values(effectivePs.animations)[0];
        const dirFrames =
          clip?.framesByDirection[effectivePs.activeDirection] ??
          clip?.framesByDirection['S'] ??
          (clip ? Object.values(clip.framesByDirection).find((arr) => arr && arr.length > 0) : undefined);
        if (dirFrames && dirFrames.length > 0) {
          const clampedIdx = Math.max(0, Math.min(dirFrames.length - 1, directOverride));
          pixelSpriteFrame = {
            gridWidth: node.pixelSprite.gridWidth,
            gridHeight: node.pixelSprite.gridHeight,
            palette: node.pixelSprite.palette,
            rleBase64: dirFrames[clampedIdx].rleBase64,
          };
        }
      } else {
        const resolvedPix = resolvePixelSpriteFrameAtTimelineFrame(
          effectivePs,
          frame ?? 0,
          activePage?.timeline?.fps ?? 24
        );
        if (resolvedPix) {
          pixelSpriteFrame = {
            gridWidth: node.pixelSprite.gridWidth,
            gridHeight: node.pixelSprite.gridHeight,
            palette: node.pixelSprite.palette,
            rleBase64: resolvedPix.rleBase64,
          };
        }
      }
    }

    // Particle emitter evaluation
    const particles =
      node.type === 'emitter' && node.emitter
        ? evaluateParticlesAtFrame(node.emitter, frame ?? 0, box.width, box.height)
        : undefined;

    // Multi-line Text & Speech Bubble formatting
    let textBlock: CompiledDrawNode['textBlock'];
    let speakerBadge: CompiledDrawNode['speakerBadge'];
    if ((node.type === 'text' || node.type === 'speech-bubble') && node.text) {
      const tx = node.text;
      const content = fx?.text ?? tx.content;
      const rawStr = tx.uppercase ? content.toUpperCase() : content;
      const fontFamily =
        tx.fontTokenRef && tokenMap.has(tx.fontTokenRef)
          ? String(tokenMap.get(tx.fontTokenRef)!.value)
          : tx.fontFamily;
      const textAreaW = node.type === 'speech-bubble' ? Math.max(40, box.width - 32) : box.width;
      const lines = wrapTextLines(rawStr, textAreaW, tx.fontSize, tx.letterSpacing, tx.wordWrap !== false, Boolean(node.skin));
      const lineHeightPx = Math.max(tx.fontSize, tx.fontSize * (tx.lineHeight || 1.25));

      const shadowEf = effects.find((e) => e.enabled && (e.type === 'drop-shadow' || e.type === 'outer-glow'));
      textBlock = {
        lines,
        fontFamily,
        fontSize: tx.fontSize,
        fontWeight: tx.fontWeight,
        letterSpacing: tx.letterSpacing,
        lineHeightPx,
        textAlign: tx.textAlign,
        verticalAlign: tx.verticalAlign ?? 'middle',
        centered: Boolean(node.skin),
        fills:
          node.type === 'speech-bubble'
            ? [{ id: 'bub-txt', type: 'solid', enabled: true, color: textColor ?? '#f8fafc', opacity: 1 }]
            : textColor
              ? [{ id: 'ov-txt', type: 'solid', enabled: true, color: textColor, opacity: 1 }]
              : fills,
        strokeColor: tx.strokeColor,
        strokeWidth: tx.strokeWidth,
        shadowColor: tx.shadowColor ?? shadowEf?.color,
        shadowBlur: tx.shadowBlur ?? shadowEf?.blur,
        shadowOffsetX: tx.shadowOffsetX ?? shadowEf?.x ?? 0,
        shadowOffsetY: tx.shadowOffsetY ?? shadowEf?.y ?? 0,
      };

      if (node.type === 'speech-bubble' && node.speechBubble?.speaker) {
        speakerBadge = {
          speaker: node.speechBubble.speaker,
          bgColor: '#38bdf8',
          textColor: '#06131f',
        };
      }
    }

    // Children compilation with `isMask`, `slotActiveChildId`, and `drawOrderKeyframes` support
    const childBoxes = computeLayoutBoxes({ ...node, width: box.width, height: box.height }, project);
    const compiledChildren: CompiledDrawNode[] = [];
    let currentSiblingMask: { svgPath: string; maskX: number; maskY: number } | undefined;

    // Resolve dynamic draw order override at current frame if present
    let orderedChildIds = node.childIds;
    if (frame !== undefined && tl?.drawOrderKeyframes?.length) {
      const matching = tl.drawOrderKeyframes
        .filter((d) => d.parentId === node.id && d.frame <= frame)
        .sort((a, b) => b.frame - a.frame)[0];
      if (matching?.childOrder?.length) {
        const set = new Set(matching.childOrder);
        const remaining = node.childIds.filter((id) => !set.has(id));
        orderedChildIds = [...matching.childOrder.filter((id) => node.childIds.includes(id)), ...remaining];
      }
    }

    for (const cid of orderedChildIds) {
      if (node.type === 'slot' && slotActiveChildId && cid !== slotActiveChildId) continue;
      const child = project.nodes[cid];
      const cbox = childBoxes[cid];
      if (!child || !cbox || !child.visible) continue;
      if (child.componentTag === 'check-mark' && node.skin && !node.skin.on) continue;
      if (isFxPart(child)) {
        if (child.componentTag === 'cooldown-number' && fx?.cooldown?.left && child.text) {
          const s = fx.cooldown.seconds;
          const made = compileNode({ ...child, text: { ...child.text, content: s < 1 ? s.toFixed(1) : String(Math.ceil(s)) } }, cbox);
          if (made) compiledChildren.push({ ...made, over: true });
        } else if (child.componentTag === 'chest-closed' && fx?.pose?.before) {
          const made = compileNode(child, cbox);
          if (made) compiledChildren.push(made);
        }
        continue;
      }
      if (child.componentTag === 'chest-open' && fx?.pose?.before) continue;
      if (bar && fx?.melt && cid === bar.fillId) {
        // First what was just lost, then what is left
        const room = (bar.vertical ? box.height : box.width) - bar.before - bar.after;
        for (const [part, share] of [[ghostOf(child, fx.melt.fx), fx.melt.at.ghost], [child, fx.melt.at.value]] as Array<[SceneNode, number]>) {
          const long = bar.clip ? room : Math.round(Math.max(bar.least, share * room));
          const made = share > 0.001 && compileNode(part, bar.vertical ? { ...cbox, y: box.height - bar.before - long, height: long } : { ...cbox, x: bar.before, width: long });
          if (made) compiledChildren.push(bar.clip ? { ...made, uncover: { vertical: bar.vertical, to: share } } : made);
        }
        const end = bar.before + fx.melt.at.value * room;
        const o = meltOverlay(fx.melt.fx, fxTime!, box.width, box.height, fx.melt.at.value, fx.melt.at.hit, bar.vertical ? 0 : end - box.width / 2, bar.vertical ? box.height / 2 - end : 0);
        fx.drawn.front.push(...o.front);
        fx.drawn.masked.push(...o.masked);
        continue;
      }
      if (bar && fx?.melt && cid === bar.labelId && child.text) {
        const made = compileNode({ ...child, text: { ...child.text, content: amountText(child.text.content, fx.melt.at.value / (bar.value || 1)) } }, cbox, currentSiblingMask, textColor);
        if (made) compiledChildren.push(made);
        continue;
      }

      if (child.isMask) {
        currentSiblingMask = {
          svgPath: nodeToLocalSvgPath({ ...child, width: cbox.width, height: cbox.height }),
          maskX: cbox.x,
          maskY: cbox.y,
        };
        continue; // Mask node defines clip silhouette for subsequent siblings
      }

      const compiledChild = compileNode(child, knobBox(child, node, cbox, box.width), currentSiblingMask, textColor);
      if (compiledChild) compiledChildren.push(compiledChild);
    }
    if (fx?.numbers) for (const shown of DAMAGE_DEMO) {
      const model = node.childIds.map((id) => project.nodes[id]).find((c) => c?.componentTag === `number-${shown.kind}`);
      const t = fxTime! - (fx.numbers.delay ?? 0) - shown.at;
      const at = numberAt(shown.kind, t, shown.side);
      const made = at.a > 0 && model?.text && compileNode({ ...model, text: { ...model.text, content: shown.text || model.text.content } }, childBoxes[model.id] ?? model);
      if (!made) continue;
      const [cx, cy] = [box.width / 2 + (shown.x ?? 0) + at.x, box.height / 2 + at.y];
      compiledChildren.push({
        ...made, x: cx - made.width / 2, y: cy - made.height / 2, scaleX: at.scale, scaleY: at.scale, rotation: at.rot, opacity: made.opacity * at.a,
        fx: { flavor: fx.drawn.flavor, cx, cy, front: [], masked: [], back: numberOverlay(shown.kind, t, model!.text!.fontSize, fx.numbers.style) },
      });
    }

    return {
      id: node.id,
      name: node.name,
      nodeType: node.type,
      x,
      y,
      width: box.width,
      height: box.height,
      pivotX: node.pivotX ?? 0.5,
      pivotY: node.pivotY ?? 0.5,
      rotation,
      scaleX,
      scaleY,
      skewX,
      skewY,
      opacity,
      blendMode: node.blendMode ?? 'normal',
      clipContent: Boolean(node.clipContent && node.type === 'frame'),
      maskSvgPath,
      maskOffsetX,
      maskOffsetY,
      shapeSvgPath,
      fills,
      strokes,
      effects,
      strokesBatch,
      strokeCacheKey,
      skin: node.skin && node.skin.part !== 'text' ? { ...node.skin, ...stateOverride?.skin } : undefined,
      imageUrl,
      ghostTrail,
      deformedMesh,
      boneOverlay,
      pixelSpriteFrame,
      particles,
      textBlock,
      speakerBadge,
      children: compiledChildren,
      ...(fx ? { fx: fx.drawn } : {}),
      ...(node.spriteClips?.behindParent ? { behind: true } : {}),
    };
  };

  const compiledRoot =
    compileNode(rootNode, { x: 0, y: 0, width: rootNode.width, height: rootNode.height }) ?? {
      id: rootNode.id,
      name: rootNode.name,
      nodeType: rootNode.type,
      x: 0,
      y: 0,
      width: rootNode.width,
      height: rootNode.height,
      pivotX: 0.5,
      pivotY: 0.5,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      skewY: 0,
      opacity: 1,
      blendMode: 'normal',
      clipContent: false,
      fills: [],
      strokes: [],
      effects: [],
      children: [],
    };

  // Timeline Cel Layers — checked strictly by presence of `tl` (NEVER hardcoded page ID!)
  const legacyCelStrokes: CompiledDrawList['legacyCelStrokes'] = [];
  let subtitle: CompiledSubtitleOverlay | undefined;

  if (tl) {
    const f = frame ?? tl.currentFrame;
    for (const layer of tl.celLayers) {
      const strokes = resolveCelStrokesAtFrame(layer, f);
      if (strokes.length > 0) {
        legacyCelStrokes.push({
          opacity: layer.opacity,
          strokes,
          cacheKey: `tlcel:${activePage.id}:${layer.id}:${f}:${strokes.length}`,
        });
      }
    }

    if (opts.includeSubtitles) {
      const shot = getActiveShotAtFrame(tl, f);
      if (shot?.subtitle) {
        // Merge style precedence: project.subtitleStyle -> shot.style -> opts.subtitleStyleOverride
        const st: SubtitleStyle = {
          ...(project.subtitleStyle ?? {}),
          ...(shot.style ?? {}),
          ...(opts.subtitleStyleOverride ?? {}),
        };

        const fps = Math.max(1, tl.fps || 24);
        const elapsedFrames = Math.max(0, f - shot.startFrame);
        const remainingFrames = Math.max(0, shot.endFrame - f);

        // Fade-in & Fade-out opacity envelope
        let subOpacity = 1;
        if (st.fadeInFrames && st.fadeInFrames > 0 && elapsedFrames < st.fadeInFrames) {
          subOpacity *= elapsedFrames / st.fadeInFrames;
        }
        if (st.fadeOutFrames && st.fadeOutFrames > 0 && remainingFrames < st.fadeOutFrames) {
          subOpacity *= remainingFrames / st.fadeOutFrames;
        }
        subOpacity = Math.max(0, Math.min(1, subOpacity));

        // Optional character-by-character typewriter reveal
        let visibleText = shot.subtitle;
        if (st.typewriter) {
          const cps = Math.max(1, st.charsPerSecond ?? 28);
          const charsVisible = Math.max(1, Math.floor(((elapsedFrames + 1) / fps) * cps));
          visibleText = shot.subtitle.slice(0, charsVisible);
        }

        const fontSize = st.fontSize ?? 18;
        const fontWeight = st.fontWeight ?? 700;
        const backgroundMode = st.backgroundMode ?? 'box';
        const position = st.position ?? 'bottom';
        const margin = st.margin ?? 28;
        const padX = st.paddingX ?? 28;
        const padY = st.paddingY ?? 14;
        const cornerRadius = st.cornerRadius ?? (backgroundMode === 'bar' ? 0 : 10);
        const maxWidth = st.maxWidth ?? Math.max(200, rootNode.width - 240);
        const wordWrap = st.wordWrap !== false;

        // Wrap full subtitle first if typewriter is active? Wrapping visibleText directly keeps lines clean;
        // wrapping visibleText within maxWidth:
        const lines = wrapTextLines(visibleText, Math.max(80, maxWidth - padX * 2), fontSize, 0, wordWrap);
        const lineHeightPx = Math.round(fontSize * 1.32);
        const speakerExtraH = shot.speaker ? 22 : 0;
        const boxH = Math.max(44, padY * 2 + speakerExtraH + lines.length * lineHeightPx);
        const boxW = backgroundMode === 'bar' ? rootNode.width : Math.min(rootNode.width - 40, maxWidth);
        const boxX = backgroundMode === 'bar' ? 0 : (rootNode.width - boxW) / 2;
        const boxY = position === 'top' ? margin : rootNode.height - margin - boxH;
        const speakerY = shot.speaker ? boxY + padY + 8 : undefined;
        const textStartY = boxY + padY + speakerExtraH + fontSize * 0.55;

        subtitle = {
          speaker: shot.speaker,
          subtitle: visibleText,
          lines,
          lineHeightPx,
          opacity: subOpacity,
          backgroundMode,
          cornerRadius,
          position,
          boxX,
          boxY,
          boxW,
          boxH,
          textStartY,
          speakerY,
          fontFamily: st.fontFamily ?? 'Segoe UI, Inter, sans-serif',
          fontSize,
          fontWeight,
          textColor: st.textColor ?? '#f8fafc',
          speakerColor: st.speakerColor ?? '#38bdf8',
          strokeColor: st.strokeColor,
          strokeWidth: st.strokeWidth,
          shadowColor: st.shadowColor,
          shadowBlur: st.shadowBlur,
          shadowOffsetX: st.shadowOffsetX,
          shadowOffsetY: st.shadowOffsetY,
          backgroundColor: st.backgroundColor ?? 'rgba(6, 10, 20, 0.86)',
          borderColor: st.borderColor ?? 'rgba(56, 189, 248, 0.5)',
        };
      }
    }
  }

  return {
    width: rootNode.width,
    height: rootNode.height,
    camera: {
      baked: Boolean(tl && bakeCamera),
      x: camEval.x,
      y: camEval.y,
      zoom: camEval.zoom,
      rotation: camEval.rotation,
    },
    fonts: project.fonts ?? [],
    root: compiledRoot,
    legacyCelStrokes,
    subtitle,
  };
}
