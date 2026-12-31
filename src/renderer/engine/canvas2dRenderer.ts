import { BrushStroke, FillLayer, ProjectFontAsset, StrokeLayer } from '@shared/types/scene';
import {
  CompiledDrawList,
  CompiledDrawNode,
  getCachedBrushStrokeSvgPath,
} from './sceneDrawList';
import { hexWithOpacity } from '../components/canvas/NodeRenderer';
import { getCachedPixelFrameCanvas } from './pixelEngine';
import { findSkin, lastSkin, skinCanvas } from './uiSkinCanvas';
import { drawMasked, drawQuads, drawVeil } from './uiFxCanvas';

let skinScale = 2;

const loadedFontFamilies = new Set<string>();
const imageCache = new Map<string, HTMLImageElement>();
const strokeBitmapWeakCache = new WeakMap<BrushStroke[], HTMLCanvasElement>();
const strokePath2dWeakCache = new WeakMap<BrushStroke, Path2D>();
const shapePath2dCache = new Map<string, Path2D>();
const brushGrainPatternCache = new Map<string, CanvasPattern | null>();

function getBrushTexturePattern(
  ctx: CanvasRenderingContext2D,
  color: string,
  texture: NonNullable<BrushStroke['texture']>
): CanvasPattern | null {
  const key = `${texture}:${color}`;
  if (brushGrainPatternCache.has(key)) return brushGrainPatternCache.get(key) ?? null;
  if (typeof document === 'undefined') return null;

  const tile = document.createElement('canvas');
  tile.width = 24;
  tile.height = 24;
  const tctx = tile.getContext('2d')!;
  tctx.fillStyle = color;

  const density =
    texture === 'gouache' ? 0.92 : texture === 'dry' ? 0.64 : texture === 'pencil' ? 0.55 : 0.76;

  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      const h = Math.sin((x * 12.9898 + y * 78.233) * 1.7) * 43758.5453;
      const frac = h - Math.floor(h);
      if (frac < density) {
        tctx.globalAlpha = texture === 'gouache' ? 0.88 + frac * 0.12 : 0.45 + frac * 0.55;
        tctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const pat = ctx.createPattern(tile, 'repeat');
  brushGrainPatternCache.set(key, pat);
  return pat;
}

function getCachedShapePath2D(svgPath: string): Path2D {
  let p = shapePath2dCache.get(svgPath);
  if (!p) {
    if (shapePath2dCache.size > 2000) shapePath2dCache.clear();
    p = new Path2D(svgPath);
    shapePath2dCache.set(svgPath, p);
  }
  return p;
}

export async function ensureProjectFontsLoaded(fonts: ProjectFontAsset[]): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  for (const f of fonts) {
    if (!f.dataUrl || loadedFontFamilies.has(f.family)) continue;
    try {
      const face = new FontFace(f.family, `url(${f.dataUrl})`);
      const loaded = await face.load();
      (document.fonts as any).add(loaded);
      loadedFontFamilies.add(f.family);
    } catch {
      // ignore invalid font asset
    }
  }
}

/** scale: pixels per design pixel. stopped: the picture is no longer wanted. */
export async function preloadDrawListImages(drawList: CompiledDrawList, scale = 2, stopped?: () => boolean): Promise<void> {
  if (typeof Image === 'undefined') return;
  const urls: string[] = [];
  const collect = (n: CompiledDrawNode) => {
    if (n.imageUrl && !imageCache.has(n.imageUrl)) urls.push(n.imageUrl);
    if (n.ghostTrail?.length) {
      for (const g of n.ghostTrail) {
        if (g.imageUrl && !imageCache.has(g.imageUrl)) urls.push(g.imageUrl);
      }
    }
    if (n.skin && !findSkin(n.skin, n.width, n.height, scale)) skins.push(n);
    for (const c of n.children) collect(c);
  };
  const skins: CompiledDrawNode[] = [];
  collect(drawList.root);
  for (const n of skins) {
    if (stopped?.()) return;
    skinCanvas(n.skin!, n.width, n.height, scale);
    // The studio stays usable while a screen full of parts is drawn.
    await new Promise((resolve) => setTimeout(resolve));
  }

  await Promise.all(
    urls.map(
      (u) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            imageCache.set(u, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = u;
        })
    )
  );
}

function mapBlendMode(mode: CompiledDrawNode['blendMode']): GlobalCompositeOperation {
  if (mode === 'plus-lighter') return 'lighter';
  if (mode === 'multiply') return 'multiply';
  if (mode === 'screen') return 'screen';
  if (mode === 'overlay') return 'overlay';
  return 'source-over';
}

export function createCanvasFillStyle(
  ctx: CanvasRenderingContext2D,
  fill: FillLayer,
  w: number,
  h: number
): string | CanvasGradient {
  if (fill.type === 'solid') {
    return hexWithOpacity(fill.color ?? '#ffffff', fill.opacity ?? 1);
  }
  const stops = fill.stops ?? [
    { offset: 0, color: '#38bdf8' },
    { offset: 1, color: '#6366f1' },
  ];

  if (fill.type === 'radial-gradient') {
    const cx = (fill.centerX ?? 0.5) * w;
    const cy = (fill.centerY ?? 0.5) * h;
    const r = Math.max(1, (fill.radius ?? 0.55) * Math.max(w, h));
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const s of stops) {
      grad.addColorStop(
        Math.max(0, Math.min(1, s.offset)),
        hexWithOpacity(s.color, (s.opacity ?? 1) * (fill.opacity ?? 1))
      );
    }
    return grad;
  }

  // Exact SVG endpoint linear gradient when x1..y2 are specified (e.g. userSpaceOnUse or gradientTransform)
  if (
    fill.x1 !== undefined &&
    fill.y1 !== undefined &&
    fill.x2 !== undefined &&
    fill.y2 !== undefined
  ) {
    const grad = ctx.createLinearGradient(fill.x1 * w, fill.y1 * h, fill.x2 * w, fill.y2 * h);
    for (const s of stops) {
      grad.addColorStop(
        Math.max(0, Math.min(1, s.offset)),
        hexWithOpacity(s.color, (s.opacity ?? 1) * (fill.opacity ?? 1))
      );
    }
    return grad;
  }

  // Linear gradient respecting arbitrary angle degrees (CSS convention: 0deg=up, 90deg=right, 180deg=down)
  const angleRad = (((fill.angle ?? 180) - 90) * Math.PI) / 180;
  const cx = w / 2;
  const cy = h / 2;
  const halfLen = (Math.abs(w * Math.cos(angleRad)) + Math.abs(h * Math.sin(angleRad))) / 2;
  const x0 = cx - Math.cos(angleRad) * halfLen;
  const y0 = cy - Math.sin(angleRad) * halfLen;
  const x1 = cx + Math.cos(angleRad) * halfLen;
  const y1 = cy + Math.sin(angleRad) * halfLen;

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const s of stops) {
    grad.addColorStop(
      Math.max(0, Math.min(1, s.offset)),
      hexWithOpacity(s.color, (s.opacity ?? 1) * (fill.opacity ?? 1))
    );
  }
  return grad;
}

function drawStrokesBatch(
  ctx: CanvasRenderingContext2D,
  strokes: BrushStroke[],
  width: number,
  height: number,
  cacheKey?: string
) {
  // Reference-keyed WeakMap bitmap cache for heavy stroke layers (>= 64 strokes)
  if (cacheKey && strokes.length >= 64 && typeof document !== 'undefined') {
    let cachedCanvas = strokeBitmapWeakCache.get(strokes);
    const reqW = Math.max(1, Math.ceil(width));
    const reqH = Math.max(1, Math.ceil(height));
    if (!cachedCanvas || cachedCanvas.width !== reqW || cachedCanvas.height !== reqH) {
      cachedCanvas = document.createElement('canvas');
      cachedCanvas.width = reqW;
      cachedCanvas.height = reqH;
      const cctx = cachedCanvas.getContext('2d')!;
      renderRawStrokesToCtx(cctx, strokes);
      strokeBitmapWeakCache.set(strokes, cachedCanvas);
    }
    ctx.drawImage(cachedCanvas, 0, 0);
    return;
  }

  renderRawStrokesToCtx(ctx, strokes);
}

function renderRawStrokesToCtx(ctx: CanvasRenderingContext2D, strokes: BrushStroke[]) {
  for (const st of strokes) {
    if ((st.closedFill || st.texture === 'polygon-fill') && st.points.length >= 3) {
      ctx.save();
      ctx.globalAlpha *= st.opacity;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.moveTo(st.points[0].x, st.points[0].y);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x, st.points[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      continue;
    }

    let p2d = strokePath2dWeakCache.get(st);
    if (!p2d) {
      const d = getCachedBrushStrokeSvgPath(st);
      if (!d) continue;
      p2d = new Path2D(d);
      strokePath2dWeakCache.set(st, p2d);
    }
    ctx.save();
    ctx.globalAlpha *= st.opacity;
    if (st.texture && st.texture !== 'solid') {
      const pat = getBrushTexturePattern(ctx, st.color, st.texture);
      ctx.fillStyle = pat ?? st.color;
    } else {
      ctx.fillStyle = st.color;
    }
    ctx.fill(p2d);
    ctx.restore();
  }
}

function renderStrokeWithAlignment(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  st: StrokeLayer,
  w: number,
  h: number
) {
  if (!st.enabled || st.width <= 0) return;
  ctx.save();
  ctx.strokeStyle = hexWithOpacity(st.color, st.opacity ?? 1);
  ctx.lineCap = st.lineCap ?? 'round';
  ctx.lineJoin = st.lineJoin ?? 'round';
  if (st.dashArray?.length) {
    ctx.setLineDash(st.dashArray);
  }

  if (st.align === 'inside') {
    ctx.clip(path);
    ctx.lineWidth = st.width * 2;
    ctx.stroke(path);
  } else if (st.align === 'outside') {
    const outerClip = new Path2D();
    const pad = st.width * 3 + 16;
    outerClip.rect(-pad, -pad, w + pad * 2, h + pad * 2);
    outerClip.addPath(path);
    ctx.clip(outerClip, 'evenodd');
    ctx.lineWidth = st.width * 2;
    ctx.stroke(path);
  } else {
    ctx.lineWidth = st.width;
    ctx.stroke(path);
  }
  ctx.restore();
}

function renderInnerShadowOrGlow(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  w: number,
  h: number,
  color: string,
  blur: number,
  ox: number,
  oy: number
) {
  ctx.save();
  ctx.clip(path);
  const ring = new Path2D();
  const pad = Math.max(w, h) + blur * 4 + 100;
  ring.rect(-pad, -pad, w + pad * 2, h + pad * 2);
  ring.addPath(path);

  ctx.shadowColor = color;
  ctx.shadowBlur = Math.max(1, blur) * effectScale;
  ctx.shadowOffsetX = ox * effectScale;
  ctx.shadowOffsetY = oy * effectScale;
  ctx.fillStyle = color;
  ctx.fill(ring, 'evenodd');
  ctx.restore();
}

function drawTexturedTriangleMesh(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  mesh: NonNullable<CompiledDrawNode['deformedMesh']>
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (iw <= 0 || ih <= 0) return;

  const { vertices, uvs, triangles } = mesh;
  for (let i = 0; i < triangles.length; i += 3) {
    const i0 = triangles[i] * 2;
    const i1 = triangles[i + 1] * 2;
    const i2 = triangles[i + 2] * 2;

    const x0 = vertices[i0];
    const y0 = vertices[i0 + 1];
    const x1 = vertices[i1];
    const y1 = vertices[i1 + 1];
    const x2 = vertices[i2];
    const y2 = vertices[i2 + 1];

    const u0 = uvs[i0] * iw;
    const v0 = uvs[i0 + 1] * ih;
    const u1 = uvs[i1] * iw;
    const v1 = uvs[i1 + 1] * ih;
    const u2 = uvs[i2] * iw;
    const v2 = uvs[i2 + 1] * ih;

    // Solve affine transform mapping (u,v) -> (x,y)
    const denom = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
    if (Math.abs(denom) < 1e-5) continue;

    const m11 = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / denom;
    const m12 = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / denom;
    const m21 = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / denom;
    const m22 = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / denom;
    const dx = (x0 * (u1 * v2 - u2 * v1) + x1 * (u2 * v0 - u0 * v2) + x2 * (u0 * v1 - u1 * v0)) / denom;
    const dy = (y0 * (u1 * v2 - u2 * v1) + y1 * (u2 * v0 - u0 * v2) + y2 * (u0 * v1 - u1 * v0)) / denom;

    // Sub-pixel 0.5px outward expansion eliminates Canvas2D anti-aliased hairline seams!
    const cx = (x0 + x1 + x2) / 3;
    const cy = (y0 + y1 + y2) / 3;
    const expand = (px: number, py: number) => {
      const vx = px - cx;
      const vy = py - cy;
      const len = Math.hypot(vx, vy) || 1;
      return [px + (vx / len) * 0.55, py + (vy / len) * 0.55];
    };
    const [ex0, ey0] = expand(x0, y0);
    const [ex1, ey1] = expand(x1, y1);
    const [ex2, ey2] = expand(x2, y2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex0, ey0);
    ctx.lineTo(ex1, ey1);
    ctx.lineTo(ex2, ey2);
    ctx.closePath();
    ctx.clip();
    ctx.transform(m11, m12, m21, m22, dx, dy);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }
}

/** Rays and sparks of an effect do not grow with the layer that pops up between them. */
function drawFxQuads(ctx: CanvasRenderingContext2D, fx: NonNullable<CompiledDrawNode['fx']>, quads: 'back' | 'front'): void {
  if (!fx[quads].length) return;
  ctx.save();
  ctx.translate(fx.cx, fx.cy);
  drawQuads(ctx, fx[quads], fx.flavor);
  ctx.restore();
}

export function renderDrawNodeToCanvas2D(ctx: CanvasRenderingContext2D, node: CompiledDrawNode): void {
  if (node.fx) drawFxQuads(ctx, node.fx, 'back');
  ctx.save();

  // Apply Mask in parent coordinate space if present
  if (node.maskSvgPath) {
    const maskP2d = getCachedShapePath2D(node.maskSvgPath);
    ctx.translate(node.x + (node.maskOffsetX ?? 0), node.y + (node.maskOffsetY ?? 0));
    ctx.clip(maskP2d);
    ctx.translate(-(node.x + (node.maskOffsetX ?? 0)), -(node.y + (node.maskOffsetY ?? 0)));
  }

  // Transform around node pivot (pivotX, pivotY)
  const px = node.width * node.pivotX;
  const py = node.height * node.pivotY;
  ctx.translate(node.x + px, node.y + py);
  if (node.rotation) ctx.rotate((node.rotation * Math.PI) / 180);
  if (node.skewX || node.skewY) {
    ctx.transform(
      1,
      Math.tan((node.skewY * Math.PI) / 180),
      Math.tan((node.skewX * Math.PI) / 180),
      1,
      0,
      0
    );
  }
  if (node.scaleX !== 1 || node.scaleY !== 1) {
    ctx.scale(node.scaleX, node.scaleY);
  }
  ctx.translate(-px, -py);

  if (node.uncover) {
    // The glow at a closed end stays, the cut is a clean line.
    const { vertical, to } = node.uncover;
    const far = 60;
    const cut = to >= 1 ? far : 0;
    ctx.beginPath();
    if (vertical) ctx.rect(-far, node.height * (1 - to) - cut, node.width + 2 * far, node.height * to + cut + far);
    else ctx.rect(-far, -far, far + node.width * to + cut, node.height + 2 * far);
    ctx.clip();
  }

  ctx.globalAlpha *= node.opacity;
  ctx.globalCompositeOperation = mapBlendMode(node.blendMode);

  for (const child of node.children) if (child.behind) renderDrawNodeToCanvas2D(ctx, child);

  // Layer-blur effect
  const blurEf = node.effects.find((e) => e.enabled && e.type === 'layer-blur');
  if (blurEf && blurEf.blur > 0) {
    ctx.filter = `blur(${blurEf.blur * effectScale}px)`;
  }

  const shapePath = node.shapeSvgPath ? getCachedShapePath2D(node.shapeSvgPath) : null;

  if (shapePath) {
    // 1. Outer Glow & Drop Shadow effects (all of them, in order!)
    for (const ef of node.effects) {
      if (!ef.enabled) continue;
      if (ef.type === 'drop-shadow' || ef.type === 'outer-glow') {
        ctx.save();
        const col = ef.color ?? '#000000';
        ctx.shadowColor = col;
        ctx.shadowBlur = Math.max(1, ef.blur) * effectScale;
        ctx.shadowOffsetX = (ef.x ?? 0) * effectScale;
        ctx.shadowOffsetY = (ef.y ?? (ef.type === 'drop-shadow' ? 8 : 0)) * effectScale;
        const activeFirst = node.fills.find((f) => f.enabled);
        ctx.fillStyle = activeFirst
          ? createCanvasFillStyle(ctx, activeFirst, node.width, node.height)
          : 'rgba(0,0,0,0.01)';
        ctx.fill(shapePath);
        if (ef.spread && ef.spread > 0) {
          ctx.strokeStyle = col;
          ctx.lineWidth = ef.spread * 2;
          ctx.lineJoin = 'round';
          ctx.stroke(shapePath);
        }
        ctx.restore();
      }
    }

    // 2. All enabled FillLayers in order
    for (const fill of node.fills) {
      if (!fill.enabled) continue;
      ctx.save();
      ctx.fillStyle = createCanvasFillStyle(ctx, fill, node.width, node.height);
      ctx.fill(shapePath);
      ctx.restore();
    }

    // 3. Inner Shadow, Inner Glow, and Bevel effects (all of them, in order!)
    for (const ef of node.effects) {
      if (!ef.enabled) continue;
      if (ef.type === 'inner-shadow') {
        renderInnerShadowOrGlow(ctx, shapePath, node.width, node.height, ef.color ?? '#000000', ef.blur, ef.x ?? 0, ef.y ?? 4);
      } else if (ef.type === 'inner-glow') {
        renderInnerShadowOrGlow(ctx, shapePath, node.width, node.height, ef.color ?? '#38bdf8', ef.blur, 0, 0);
      } else if (ef.type === 'bevel') {
        renderInnerShadowOrGlow(ctx, shapePath, node.width, node.height, 'rgba(255,255,255,0.4)', Math.max(1, ef.blur), 0, 2);
        renderInnerShadowOrGlow(ctx, shapePath, node.width, node.height, 'rgba(0,0,0,0.6)', Math.max(1, ef.blur), 0, -2);
      }
    }

    // 4. All enabled StrokeLayers in order (inside / center / outside + dashArray + caps/joins)
    for (const st of node.strokes) {
      renderStrokeWithAlignment(ctx, shapePath, st, node.width, node.height);
    }
  }

  if (node.skin) {
    // Until the right size is drawn, the last one is stretched.
    const s = findSkin(node.skin, node.width, node.height, skinScale) ?? lastSkin(node.skin);
    if (s) ctx.drawImage(s.canvas, -s.pad, -s.pad, node.width + 2 * s.pad, node.height + 2 * s.pad);
  }

  // Motion Ghost Trail (Afterimage silhouettes for snappy combat & dash game-feel!)
  if (node.ghostTrail?.length && typeof document !== 'undefined') {
    for (const g of node.ghostTrail) {
      const gImg = imageCache.get(g.imageUrl);
      if (!gImg) continue;
      const gw = Math.max(1, Math.ceil(node.width));
      const gh = Math.max(1, Math.ceil(node.height));
      const off = document.createElement('canvas');
      off.width = gw;
      off.height = gh;
      const octx = off.getContext('2d')!;
      octx.drawImage(gImg, 0, 0, gw, gh);
      octx.globalCompositeOperation = 'source-in';
      octx.fillStyle = g.tintColor;
      octx.fillRect(0, 0, gw, gh);

      ctx.save();
      ctx.globalAlpha *= g.opacity;
      ctx.globalCompositeOperation = 'screen';
      ctx.translate(g.offsetX, g.offsetY);
      if (g.scaleX !== 1 || g.scaleY !== 1) {
        ctx.translate(node.width * 0.5, node.height);
        ctx.scale(g.scaleX, g.scaleY);
        ctx.translate(-node.width * 0.5, -node.height);
      }
      ctx.drawImage(off, 0, 0, node.width, node.height);
      ctx.restore();
    }
  }

  // Image / Skinned Mesh Node
  if (node.imageUrl) {
    const img = imageCache.get(node.imageUrl);
    if (img) {
      if (node.deformedMesh && node.deformedMesh.triangles.length >= 3) {
        drawTexturedTriangleMesh(ctx, img, node.deformedMesh);
      } else {
        ctx.drawImage(img, 0, 0, node.width, node.height);
      }
    }
  }

  // Optional Bone Overlay (visible in editor/rig preview mode)
  if (node.boneOverlay) {
    const len = Math.max(12, node.boneOverlay.length);
    const midY = node.height * node.pivotY;
    const startX = node.width * node.pivotX;
    ctx.save();
    ctx.strokeStyle = node.boneOverlay.color;
    ctx.fillStyle = hexWithOpacity(node.boneOverlay.color, 0.28);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startX, midY);
    ctx.lineTo(startX + len * 0.18, midY - 6);
    ctx.lineTo(startX + len, midY);
    ctx.lineTo(startX + len * 0.18, midY + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(startX, midY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Pixel Sprite Node (guaranteed nearest-neighbor crisp pixel art rendering!)
  if (node.pixelSpriteFrame) {
    const pxCanvas = getCachedPixelFrameCanvas(
      node.pixelSpriteFrame.rleBase64,
      node.pixelSpriteFrame.gridWidth,
      node.pixelSpriteFrame.gridHeight,
      node.pixelSpriteFrame.palette
    );
    if (pxCanvas) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(pxCanvas, 0, 0, node.width, node.height);
      ctx.restore();
    }
  }

  // Drawing / Cel Node Brush Strokes
  if (node.strokesBatch?.length) {
    drawStrokesBatch(ctx, node.strokesBatch, node.width, node.height, node.strokeCacheKey);
  }

  // Emitter Particles
  if (node.particles?.length) {
    for (const pt of node.particles) {
      ctx.save();
      if (pt.additive) {
        ctx.globalCompositeOperation = 'lighter';
      }
      ctx.globalAlpha *= pt.opacity;
      ctx.fillStyle = pt.color;
      ctx.translate(pt.x, pt.y);
      if (pt.rotation) ctx.rotate((pt.rotation * Math.PI) / 180);
      if (pt.additive && pt.size >= 3) {
        ctx.save();
        ctx.globalAlpha *= 0.32;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (pt.stampPath) {
        ctx.scale(pt.size / 20, pt.size / 20);
        ctx.fill(getCachedShapePath2D(pt.stampPath));
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Speech Bubble Speaker Badge
  if (node.speakerBadge) {
    ctx.save();
    ctx.fillStyle = node.speakerBadge.bgColor;
    ctx.beginPath();
    ctx.roundRect(14, -12, 82, 20, 5);
    ctx.fill();
    ctx.fillStyle = node.speakerBadge.textColor;
    ctx.font = `900 11px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(node.speakerBadge.speaker, 55, -2);
    ctx.restore();
  }

  // Rich Multi-line Text Rendering
  if (node.textBlock) {
    const tb = node.textBlock;
    ctx.save();
    ctx.font = `${tb.fontWeight} ${tb.fontSize}px ${tb.fontFamily}`;
    if ('letterSpacing' in ctx) {
      (ctx as any).letterSpacing = `${tb.letterSpacing}px`;
    }
    ctx.textAlign = tb.textAlign;
    ctx.textBaseline = 'top';

    const activeTextFill = tb.fills.find((f) => f.enabled);
    ctx.fillStyle = activeTextFill ? createCanvasFillStyle(ctx, activeTextFill, node.width, node.height) : '#ffffff';

    if (tb.shadowColor && (tb.shadowBlur || tb.shadowOffsetX || tb.shadowOffsetY)) {
      ctx.shadowColor = tb.shadowColor;
      ctx.shadowBlur = (tb.shadowBlur ?? 0) * effectScale;
      ctx.shadowOffsetX = (tb.shadowOffsetX ?? 0) * effectScale;
      ctx.shadowOffsetY = (tb.shadowOffsetY ?? 0) * effectScale;
    }

    const totalTextH = tb.lines.length * tb.lineHeightPx;
    const areaH = node.nodeType === 'speech-bubble' ? Math.max(30, node.height - 24) : node.height;
    let startY =
      tb.verticalAlign === 'middle'
        ? (areaH - totalTextH) / 2
        : tb.verticalAlign === 'bottom'
          ? areaH - totalTextH
          : 0;
    if (tb.centered && tb.verticalAlign === 'middle') {
      const m = ctx.measureText('H');
      startY += tb.lineHeightPx / 2 - (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
    }
    const tx =
      tb.textAlign === 'center'
        ? node.width / 2
        : tb.textAlign === 'right'
          ? node.width - (node.nodeType === 'speech-bubble' ? 16 : 0)
          : node.nodeType === 'speech-bubble'
            ? 16
            : 0;

    for (const line of tb.lines) {
      if (tb.strokeColor && tb.strokeWidth && tb.strokeWidth > 0) {
        ctx.save();
        ctx.strokeStyle = tb.strokeColor;
        ctx.lineWidth = tb.strokeWidth * 2;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, tx, startY);
        ctx.restore();
      }
      ctx.fillText(line, tx, startY);
      startY += tb.lineHeightPx;
    }
    ctx.restore();
  }

  // Clip children to shape path when clipContent is enabled!
  if (node.clipContent && shapePath) {
    ctx.clip(shapePath);
  }

  if (blurEf) {
    ctx.filter = 'none';
  }

  for (const child of node.children) {
    if (!child.behind && !child.over) renderDrawNodeToCanvas2D(ctx, child);
  }

  if (node.fx && (node.fx.masked.length || node.fx.dark)) {
    drawMasked(ctx, node.fx, node.width, node.height, Math.max(1, skinScale), (c) => {
      const s = node.skin && (findSkin(node.skin, node.width, node.height, skinScale) ?? lastSkin(node.skin));
      const img = node.imageUrl ? imageCache.get(node.imageUrl) : undefined;
      if (s) c.drawImage(s.canvas, -s.pad, -s.pad, node.width + 2 * s.pad, node.height + 2 * s.pad);
      else if (img) c.drawImage(img, 0, 0, node.width, node.height);
      else {
        c.fillStyle = '#fff';
        if (shapePath) c.fill(shapePath);
        else c.fillRect(0, 0, node.width, node.height);
      }
    });
  }
  if (node.fx) for (const child of node.children) if (child.over) renderDrawNodeToCanvas2D(ctx, child);
  if (node.fx?.veil) drawVeil(ctx, node.fx.veil, node.width, node.height);

  ctx.restore();
  if (node.fx) drawFxQuads(ctx, node.fx, 'front');
}

/** Canvas shadows and blurs ignore the scale of the drawing; this factor makes them grow with it. */
let effectScale = 1;

export function renderDrawListToCanvas2D(
  ctx: CanvasRenderingContext2D,
  drawList: CompiledDrawList,
  scale = 1,
  effects = 1
): void {
  effectScale = effects;
  skinScale = scale;
  ctx.save();
  // Painted images are mostly larger than on screen: without this, fine lines flicker while they move.
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);

  if (drawList.background) {
    ctx.fillStyle = drawList.background;
    ctx.fillRect(0, 0, drawList.width, drawList.height);
  }

  // Apply Baked Camera Transform centered on stage!
  if (drawList.camera.baked) {
    const cx = drawList.width / 2;
    const cy = drawList.height / 2;
    ctx.translate(cx - drawList.camera.x, cy - drawList.camera.y);
    if (drawList.camera.rotation) ctx.rotate((drawList.camera.rotation * Math.PI) / 180);
    if (drawList.camera.zoom !== 1) ctx.scale(drawList.camera.zoom, drawList.camera.zoom);
    ctx.translate(-cx, -cy);
  }

  renderDrawNodeToCanvas2D(ctx, drawList.root);

  for (const cel of drawList.legacyCelStrokes) {
    ctx.save();
    ctx.globalAlpha *= cel.opacity;
    drawStrokesBatch(ctx, cel.strokes, drawList.width, drawList.height, cel.cacheKey);
    ctx.restore();
  }

  ctx.restore();

  // Render Styled Subtitle Overlay in screen space (unaffected by camera shake/zoom!)
  if (drawList.subtitle && drawList.subtitle.opacity > 0.005) {
    const sub = drawList.subtitle;
    ctx.save();
    ctx.scale(scale, scale);
    ctx.globalAlpha *= sub.opacity;

    if (sub.backgroundMode !== 'none') {
      ctx.fillStyle = sub.backgroundColor;
      ctx.beginPath();
      if (sub.cornerRadius > 0) {
        ctx.roundRect(sub.boxX, sub.boxY, sub.boxW, sub.boxH, sub.cornerRadius);
      } else {
        ctx.rect(sub.boxX, sub.boxY, sub.boxW, sub.boxH);
      }
      ctx.fill();
      if (sub.borderColor && sub.borderColor !== 'none' && sub.borderColor !== 'transparent') {
        ctx.strokeStyle = sub.borderColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const centerX = drawList.width / 2;

    if (sub.speaker && sub.speakerY !== undefined) {
      ctx.save();
      ctx.fillStyle = sub.speakerColor;
      ctx.font = `900 ${Math.max(11, Math.round(sub.fontSize * 0.7))}px ${sub.fontFamily}`;
      if (sub.strokeColor && sub.strokeWidth) {
        ctx.strokeStyle = sub.strokeColor;
        ctx.lineWidth = sub.strokeWidth * 1.5;
        ctx.lineJoin = 'round';
        ctx.strokeText(sub.speaker, centerX, sub.speakerY);
      }
      ctx.fillText(sub.speaker, centerX, sub.speakerY);
      ctx.restore();
    }

    ctx.font = `${sub.fontWeight} ${sub.fontSize}px ${sub.fontFamily}`;
    for (let i = 0; i < sub.lines.length; i++) {
      const ly = sub.textStartY + i * sub.lineHeightPx;
      if (sub.shadowColor && (sub.shadowBlur || sub.shadowOffsetX || sub.shadowOffsetY)) {
        ctx.save();
        ctx.shadowColor = sub.shadowColor;
        ctx.shadowBlur = sub.shadowBlur ?? 6;
        ctx.shadowOffsetX = sub.shadowOffsetX ?? 0;
        ctx.shadowOffsetY = sub.shadowOffsetY ?? 2;
        ctx.fillStyle = sub.textColor;
        ctx.fillText(sub.lines[i], centerX, ly);
        ctx.restore();
      }
      if (sub.strokeColor && sub.strokeWidth && sub.strokeWidth > 0) {
        ctx.save();
        ctx.strokeStyle = sub.strokeColor;
        ctx.lineWidth = sub.strokeWidth * 2;
        ctx.lineJoin = 'round';
        ctx.strokeText(sub.lines[i], centerX, ly);
        ctx.restore();
      }
      ctx.fillStyle = sub.textColor;
      ctx.fillText(sub.lines[i], centerX, ly);
    }

    ctx.restore();
  }
}
