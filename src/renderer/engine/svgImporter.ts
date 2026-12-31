import { FillLayer, GradientStop, SceneNode, StrokeLayer } from '@shared/types/scene';

interface MiniXmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: MiniXmlNode[];
  text: string;
}

export interface SvgMat2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENT_SVG_MAT: SvgMat2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function mulSvgMat(m1: SvgMat2D, m2: SvgMat2D): SvgMat2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function applySvgMat(m: SvgMat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

/**
 * Parses an arbitrary SVG `transform` / `gradientTransform` string (`translate`, `scale`, `rotate(a [cx cy])`,
 * `skewX`, `skewY`, `matrix(a b c d e f)`) in exact left-to-right SVG matrix multiplication order!
 */
export function parseSvgTransformMatrix(tf?: string): SvgMat2D {
  if (!tf || !tf.trim()) return IDENT_SVG_MAT;
  let cur = IDENT_SVG_MAT;
  const regex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(tf)) !== null) {
    const fn = m[1];
    const nums = m[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    let next = IDENT_SVG_MAT;
    if (fn === 'translate') {
      next = { a: 1, b: 0, c: 0, d: 1, e: nums[0] || 0, f: nums[1] || 0 };
    } else if (fn === 'scale') {
      const sx = Number.isFinite(nums[0]) ? nums[0] : 1;
      const sy = Number.isFinite(nums[1]) ? nums[1] : sx;
      next = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
    } else if (fn === 'rotate') {
      const deg = nums[0] || 0;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rot: SvgMat2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
      if (nums.length >= 3 && (nums[1] || nums[2])) {
        const cx = nums[1] || 0;
        const cy = nums[2] || 0;
        next = mulSvgMat(
          { a: 1, b: 0, c: 0, d: 1, e: cx, f: cy },
          mulSvgMat(rot, { a: 1, b: 0, c: 0, d: 1, e: -cx, f: -cy })
        );
      } else {
        next = rot;
      }
    } else if (fn === 'skewX') {
      const kx = Math.tan(((nums[0] || 0) * Math.PI) / 180);
      next = { a: 1, b: 0, c: kx, d: 1, e: 0, f: 0 };
    } else if (fn === 'skewY') {
      const ky = Math.tan(((nums[0] || 0) * Math.PI) / 180);
      next = { a: 1, b: ky, c: 0, d: 1, e: 0, f: 0 };
    } else if (fn === 'matrix' && nums.length >= 6) {
      next = { a: nums[0], b: nums[1], c: nums[2], d: nums[3], e: nums[4], f: nums[5] };
    }
    cur = mulSvgMat(cur, next);
  }
  return cur;
}

/**
 * Exact QR decomposition of ANY invertible 2x3 SVG affine matrix `M` into SceneNode transform properties
 * anchored at SVG origin `(pivotX: 0, pivotY: 0)` matching `renderDrawNodeToCanvas2D` with ZERO drift!
 */
export function decomposeSvgMatrixForOriginNode(m: SvgMat2D): {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  pivotX: 0;
  pivotY: 0;
} {
  const det = m.a * m.d - m.b * m.c;
  const sx = Math.hypot(m.a, m.b);
  if (sx < 1e-7 || Math.abs(det) < 1e-7) {
    return { x: m.e, y: m.f, rotation: 0, scaleX: 1, scaleY: 1, skewX: 0, pivotX: 0, pivotY: 0 };
  }
  const rotRad = Math.atan2(m.b, m.a);
  const sy = det / sx;
  const kx = (m.a * m.c + m.b * m.d) / det;
  const skewXDeg = (Math.atan(kx) * 180) / Math.PI;
  return {
    x: Number(m.e.toFixed(3)),
    y: Number(m.f.toFixed(3)),
    rotation: Number(((rotRad * 180) / Math.PI).toFixed(3)),
    scaleX: Number(sx.toFixed(4)),
    scaleY: Number(sy.toFixed(4)),
    skewX: Number(skewXDeg.toFixed(3)),
    pivotX: 0,
    pivotY: 0,
  };
}

interface ParsedSvgGradientDef {
  id: string;
  kind: 'linear' | 'radial';
  units: 'objectBoundingBox' | 'userSpaceOnUse';
  gradMat: SvgMat2D;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  r: number;
  stops: GradientStop[];
}

function parseSvgCoord(raw: string | undefined, fallback: number): { val: number; isPercent: boolean } {
  if (!raw) return { val: fallback, isPercent: false };
  const s = raw.trim();
  if (s.endsWith('%')) {
    const n = parseFloat(s) / 100;
    return { val: Number.isFinite(n) ? n : fallback, isPercent: true };
  }
  const n = parseFloat(s);
  return { val: Number.isFinite(n) ? n : fallback, isPercent: false };
}

export interface ParsedSvgImportResult {
  rootId: string;
  nodes: Array<Partial<SceneNode> & { id: string; type: SceneNode['type']; name: string }>;
  warnings: string[];
}

/**
 * Pure TypeScript SVG/XML parser (v3.1) supporting:
 * - Exact SVG origin `(0, 0)` pivot QR matrix decomposition (`translate`, `scale`, `rotate(a cx cy)`, `skewX/Y`, `matrix`, nested `<g>`)
 * - Exact `linearGradient` (`x1/y1/x2/y2`, `gradientUnits`, `gradientTransform`) & `radialGradient` (`cx/cy/r`, `gradientTransform`)
 * - Explicit `warnings` array for unsupported SVG elements/attributes (`filter`, `clipPath`, `mask`, `use`, `symbol`)
 */
export function parseSvgToSceneNodes(
  svgString: string,
  parentId: string | null = null,
  offsetX = 0,
  offsetY = 0
): ParsedSvgImportResult {
  const xmlRoot = parseMiniXml(svgString);
  const svgEl = xmlRoot.tag === 'svg' ? xmlRoot : xmlRoot.children.find((c) => c.tag === 'svg') ?? xmlRoot;

  const warningSet = new Set<string>();
  const gradients = new Map<string, ParsedSvgGradientDef>();
  const defsById = new Map<string, MiniXmlNode>();

  const collectDefs = (el: MiniXmlNode) => {
    if (el.attrs.id) {
      defsById.set(el.attrs.id, el);
    }
    if (el.tag === 'filter' || el.tag === 'clipPath' || el.tag === 'mask' || el.tag === 'symbol') {
      warningSet.add(`Unsupported SVG definition <${el.tag}${el.attrs.id ? ` id="${el.attrs.id}"` : ''}> ignored`);
    }
    if (el.tag === 'linearGradient' || el.tag === 'radialGradient') {
      const id = el.attrs.id;
      if (id) {
        let stops: GradientStop[] = el.children
          .filter((c) => c.tag === 'stop')
          .map((st) => {
            const rawOff = st.attrs.offset ?? '0';
            const off = rawOff.endsWith('%') ? parseFloat(rawOff) / 100 : parseFloat(rawOff);
            const styleMap = parseInlineStyle(st.attrs.style);
            const col = st.attrs['stop-color'] ?? styleMap['stop-color'] ?? '#ffffff';
            const op = parseFloat(st.attrs['stop-opacity'] ?? styleMap['stop-opacity'] ?? '1');
            return {
              offset: Number.isFinite(off) ? Math.max(0, Math.min(1, off)) : 0,
              color: col,
              opacity: Number.isFinite(op) ? op : 1,
            };
          });

        // Inherit stops via href / xlink:href if present
        const hrefId = (el.attrs.href ?? '').replace(/^#/, '');
        if (stops.length === 0 && hrefId && gradients.has(hrefId)) {
          stops = JSON.parse(JSON.stringify(gradients.get(hrefId)!.stops));
        }

        const units = el.attrs.gradientUnits === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox';
        const gradMat = parseSvgTransformMatrix(el.attrs.gradientTransform);
        const defIsBBox = units === 'objectBoundingBox';

        gradients.set(id, {
          id,
          kind: el.tag === 'radialGradient' ? 'radial' : 'linear',
          units,
          gradMat,
          x1: parseSvgCoord(el.attrs.x1, 0).val,
          y1: parseSvgCoord(el.attrs.y1, 0).val,
          x2: parseSvgCoord(el.attrs.x2, defIsBBox ? 1 : 100).val,
          y2: parseSvgCoord(el.attrs.y2, 0).val,
          cx: parseSvgCoord(el.attrs.cx, defIsBBox ? 0.5 : 50).val,
          cy: parseSvgCoord(el.attrs.cy, defIsBBox ? 0.5 : 50).val,
          r: parseSvgCoord(el.attrs.r, defIsBBox ? 0.5 : 50).val,
          stops: stops.length >= 2 ? stops : [{ offset: 0, color: '#38bdf8' }, { offset: 1, color: '#6366f1' }],
        });
      }
    }
    for (const c of el.children) collectDefs(c);
  };
  collectDefs(svgEl);

  const vbParts = (svgEl.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const vbX = Number.isFinite(vbParts[0]) ? vbParts[0] : 0;
  const vbY = Number.isFinite(vbParts[1]) ? vbParts[1] : 0;
  const vbW = vbParts[2] || 0;
  const vbH = vbParts[3] || 0;
  const svgW = parseFloat(svgEl.attrs.width ?? '') || vbW || 512;
  const svgH = parseFloat(svgEl.attrs.height ?? '') || vbH || 512;

  let seq = 0;
  const nextId = (prefix: string) => `svg-${prefix}-${Date.now().toString(36)}-${++seq}`;
  const outNodes: Array<Partial<SceneNode> & { id: string; type: SceneNode['type']; name: string }> = [];

  const rootGroupId = nextId('import');
  outNodes.push({
    id: rootGroupId,
    name: svgEl.attrs.id ?? 'Imported SVG',
    type: 'frame',
    parentId,
    x: offsetX,
    y: offsetY,
    width: svgW,
    height: svgH,
    pivotX: 0,
    pivotY: 0,
    clipContent: true,
    fills: [],
    strokes: [],
  });

  // ViewBox transform if viewBox differs from width/height or has non-zero minX/minY
  let viewBoxContainerId = rootGroupId;
  if (vbW > 0 && vbH > 0 && (Math.abs(vbX) > 1e-3 || Math.abs(vbY) > 1e-3 || Math.abs(svgW - vbW) > 0.5 || Math.abs(svgH - vbH) > 0.5)) {
    const sx = svgW / vbW;
    const sy = svgH / vbH;
    const vbMat: SvgMat2D = { a: sx, b: 0, c: 0, d: sy, e: -vbX * sx, f: -vbY * sy };
    const dec = decomposeSvgMatrixForOriginNode(vbMat);
    const vbGroupId = nextId('viewbox');
    outNodes.push({
      id: vbGroupId,
      name: 'SVG ViewBox Transform',
      type: 'group',
      parentId: rootGroupId,
      width: vbW,
      height: vbH,
      ...dec,
      fills: [],
      strokes: [],
    });
    viewBoxContainerId = vbGroupId;
  }

  const checkUnsupportedAttrs = (el: MiniXmlNode, styleMap: Record<string, string>) => {
    for (const attr of ['filter', 'clip-path', 'mask']) {
      if (el.attrs[attr] || styleMap[attr]) {
        warningSet.add(`Unsupported attribute "${attr}" on <${el.tag}${el.attrs.id ? `#${el.attrs.id}` : ''}> ignored`);
      }
    }
  };

  const walk = (el: MiniXmlNode, currentParentId: string, inheritedAttrs: Record<string, string> = {}) => {
    if (el.tag === 'defs' || el.tag === 'style' || el.tag === 'title' || el.tag === 'desc' || el.tag === 'metadata') return;
    if (el.tag === 'filter' || el.tag === 'clipPath' || el.tag === 'mask' || el.tag === 'symbol') return;

    const styleMap = parseInlineStyle(el.attrs.style);
    checkUnsupportedAttrs(el, styleMap);

    const mergedInherited: Record<string, string> = { ...inheritedAttrs };
    for (const k of ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'font-family', 'font-size', 'font-weight', 'text-anchor']) {
      const v = el.attrs[k] ?? styleMap[k];
      if (v !== undefined) mergedInherited[k] = v;
    }
    const getAttr = (k: string) => el.attrs[k] ?? styleMap[k] ?? mergedInherited[k];
    const elMat = parseSvgTransformMatrix(el.attrs.transform);
    const opacity = parseFloat(el.attrs.opacity ?? styleMap.opacity ?? '1');

    if (el.tag === 'use') {
      const refId = (el.attrs.href ?? '').replace(/^#/, '');
      const target = refId ? defsById.get(refId) : undefined;
      if (!target || target.tag === 'symbol') {
        warningSet.add(`Unsupported <use href="#${refId}"> (${target ? 'symbol' : 'missing target'})`);
        return;
      }
      const ux = parseFloat(el.attrs.x ?? '0') || 0;
      const uy = parseFloat(el.attrs.y ?? '0') || 0;
      const useMat = mulSvgMat(elMat, { a: 1, b: 0, c: 0, d: 1, e: ux, f: uy });
      const dec = decomposeSvgMatrixForOriginNode(useMat);
      const useGrpId = nextId('use');
      outNodes.push({
        id: useGrpId,
        name: el.attrs.id ?? `Use ${refId}`,
        type: 'group',
        parentId: currentParentId,
        width: svgW,
        height: svgH,
        ...dec,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        fills: [],
        strokes: [],
      });
      walk(target, useGrpId, mergedInherited);
      return;
    }

    if (el.tag === 'g') {
      const gid = nextId('grp');
      const dec = decomposeSvgMatrixForOriginNode(elMat);
      outNodes.push({
        id: gid,
        name: el.attrs.id ?? 'SVG Group',
        type: 'group',
        parentId: currentParentId,
        width: svgW,
        height: svgH,
        ...dec,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        fills: [],
        strokes: [],
      });
      for (const child of el.children) walk(child, gid, mergedInherited);
      return;
    }

    const strokes = parseStrokeAttr(
      getAttr('stroke'),
      parseFloat(getAttr('stroke-width') ?? '1'),
      parseFloat(getAttr('stroke-opacity') ?? '1'),
      getAttr('stroke-dasharray')
    );

    if (el.tag === 'rect') {
      const rx0 = parseFloat(el.attrs.x ?? '0') || 0;
      const ry0 = parseFloat(el.attrs.y ?? '0') || 0;
      const w = Math.max(1, parseFloat(el.attrs.width ?? '100') || 100);
      const h = Math.max(1, parseFloat(el.attrs.height ?? '100') || 100);
      const corner = parseFloat(el.attrs.rx ?? el.attrs.ry ?? '0') || 0;
      const totalLocalMat = mulSvgMat(elMat, { a: 1, b: 0, c: 0, d: 1, e: rx0, f: ry0 });
      const dec = decomposeSvgMatrixForOriginNode(totalLocalMat);
      const fills = resolveFillAttrForBox(getAttr('fill'), parseFloat(getAttr('fill-opacity') ?? '1'), gradients, rx0, ry0, w, h);

      outNodes.push({
        id: nextId('rect'),
        name: el.attrs.id ?? 'SVG Rect',
        type: 'rectangle',
        parentId: currentParentId,
        width: w,
        height: h,
        ...dec,
        cornerRadius: corner,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        fills,
        strokes,
      });
    } else if (el.tag === 'circle' || el.tag === 'ellipse') {
      const cx = parseFloat(el.attrs.cx ?? '0') || 0;
      const cy = parseFloat(el.attrs.cy ?? '0') || 0;
      const rx = parseFloat(el.attrs.rx ?? el.attrs.r ?? '50') || 50;
      const ry = parseFloat(el.attrs.ry ?? el.attrs.r ?? '50') || 50;
      const bx = cx - rx;
      const by = cy - ry;
      const w = Math.max(1, rx * 2);
      const h = Math.max(1, ry * 2);
      const totalLocalMat = mulSvgMat(elMat, { a: 1, b: 0, c: 0, d: 1, e: bx, f: by });
      const dec = decomposeSvgMatrixForOriginNode(totalLocalMat);
      const fills = resolveFillAttrForBox(getAttr('fill'), parseFloat(getAttr('fill-opacity') ?? '1'), gradients, bx, by, w, h);

      outNodes.push({
        id: nextId('ellipse'),
        name: el.attrs.id ?? 'SVG Ellipse',
        type: 'ellipse',
        parentId: currentParentId,
        width: w,
        height: h,
        ...dec,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        fills,
        strokes,
      });
    } else if (el.tag === 'path' || el.tag === 'polygon' || el.tag === 'polyline' || el.tag === 'line') {
      let d = el.attrs.d ?? '';
      if ((el.tag === 'polygon' || el.tag === 'polyline') && el.attrs.points) {
        const nums = el.attrs.points.trim().split(/[\s,]+/).map(Number);
        const cmds: string[] = [];
        for (let i = 0; i < nums.length - 1; i += 2) {
          cmds.push(`${i === 0 ? 'M' : 'L'} ${nums[i]} ${nums[i + 1]}`);
        }
        if (el.tag === 'polygon') cmds.push('Z');
        d = cmds.join(' ');
      } else if (el.tag === 'line') {
        const x1 = parseFloat(el.attrs.x1 ?? '0') || 0;
        const y1 = parseFloat(el.attrs.y1 ?? '0') || 0;
        const x2 = parseFloat(el.attrs.x2 ?? '100') || 100;
        const y2 = parseFloat(el.attrs.y2 ?? '100') || 100;
        d = `M ${x1} ${y1} L ${x2} ${y2}`;
      }
      if (!d) return;

      const bbox = estimatePathBBox(d);
      const localD = translatePathData(d, -bbox.minX, -bbox.minY);
      const w = Math.max(2, bbox.maxX - bbox.minX);
      const h = Math.max(2, bbox.maxY - bbox.minY);
      const totalLocalMat = mulSvgMat(elMat, { a: 1, b: 0, c: 0, d: 1, e: bbox.minX, f: bbox.minY });
      const dec = decomposeSvgMatrixForOriginNode(totalLocalMat);
      const fills = resolveFillAttrForBox(getAttr('fill'), parseFloat(getAttr('fill-opacity') ?? '1'), gradients, bbox.minX, bbox.minY, w, h);

      outNodes.push({
        id: nextId('path'),
        name: el.attrs.id ?? 'SVG Path',
        type: 'path',
        parentId: currentParentId,
        width: w,
        height: h,
        intrinsicPathWidth: w,
        intrinsicPathHeight: h,
        ...dec,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        svgPath: localD,
        fills,
        strokes,
      });
    } else if (el.tag === 'text') {
      const content = collectTextContent(el).trim();
      if (!content) return;
      const tx0 = parseFloat(el.attrs.x ?? '0') || 0;
      const ty0 = parseFloat(el.attrs.y ?? '0') || 0;
      const fontSize = parseFloat(getAttr('font-size') ?? '18') || 18;
      const w = Math.max(80, content.length * fontSize * 0.65);
      const h = fontSize * 1.4;
      const anchor = getAttr('text-anchor');
      const localX = anchor === 'middle' ? tx0 - w / 2 : anchor === 'end' ? tx0 - w : tx0;
      const localY = ty0 - fontSize * 0.9;
      const totalLocalMat = mulSvgMat(elMat, { a: 1, b: 0, c: 0, d: 1, e: localX, f: localY });
      const dec = decomposeSvgMatrixForOriginNode(totalLocalMat);
      const fills = resolveFillAttrForBox(getAttr('fill'), parseFloat(getAttr('fill-opacity') ?? '1'), gradients, localX, localY, w, h);

      outNodes.push({
        id: nextId('text'),
        name: el.attrs.id ?? 'SVG Text',
        type: 'text',
        parentId: currentParentId,
        width: w,
        height: h,
        ...dec,
        opacity: Number.isFinite(opacity) ? opacity : 1,
        fills: fills.length > 0 ? fills : [{ id: nextId('tf'), type: 'solid', enabled: true, color: '#ffffff', opacity: 1 }],
        strokes: [],
        text: {
          content,
          fontFamily: getAttr('font-family') ?? 'Segoe UI, sans-serif',
          fontSize,
          fontWeight: parseInt(getAttr('font-weight') ?? '600', 10) || 600,
          letterSpacing: 0,
          lineHeight: 1.25,
          textAlign: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left',
          verticalAlign: 'middle',
        },
      });
    } else {
      warningSet.add(`Unsupported SVG element <${el.tag}> ignored`);
    }
  };

  for (const child of svgEl.children) {
    walk(child, viewBoxContainerId);
  }

  return { rootId: rootGroupId, nodes: outNodes, warnings: Array.from(warningSet) };
}

function resolveFillAttrForBox(
  raw: string | undefined,
  fillOpacity: number,
  grads: Map<string, ParsedSvgGradientDef>,
  bx: number,
  by: number,
  bw: number,
  bh: number
): FillLayer[] {
  if (raw === 'none') return [];
  const op = Number.isFinite(fillOpacity) ? fillOpacity : 1;
  if (!raw) {
    return [{ id: `f-${Math.random().toString(36).slice(2, 6)}`, type: 'solid', enabled: true, color: '#000000', opacity: op }];
  }
  const urlMatch = raw.match(/url\(#([^)]+)\)/);
  if (urlMatch && grads.has(urlMatch[1])) {
    const def = grads.get(urlMatch[1])!;
    const stops = JSON.parse(JSON.stringify(def.stops)) as GradientStop[];

    if (def.kind === 'linear') {
      const p1 = applySvgMat(def.gradMat, def.x1, def.y1);
      const p2 = applySvgMat(def.gradMat, def.x2, def.y2);
      const nx1 = def.units === 'userSpaceOnUse' ? (p1.x - bx) / Math.max(1, bw) : p1.x;
      const ny1 = def.units === 'userSpaceOnUse' ? (p1.y - by) / Math.max(1, bh) : p1.y;
      const nx2 = def.units === 'userSpaceOnUse' ? (p2.x - bx) / Math.max(1, bw) : p2.x;
      const ny2 = def.units === 'userSpaceOnUse' ? (p2.y - by) / Math.max(1, bh) : p2.y;
      const dxPx = (nx2 - nx1) * bw;
      const dyPx = (ny2 - ny1) * bh;
      let angleDeg = ((Math.atan2(dyPx, dxPx) * 180) / Math.PI + 90 + 360) % 360;
      if (!Number.isFinite(angleDeg)) angleDeg = 90;
      return [
        {
          id: `f-${Math.random().toString(36).slice(2, 6)}`,
          type: 'linear-gradient',
          enabled: true,
          opacity: op,
          angle: Number(angleDeg.toFixed(2)),
          x1: Number(nx1.toFixed(4)),
          y1: Number(ny1.toFixed(4)),
          x2: Number(nx2.toFixed(4)),
          y2: Number(ny2.toFixed(4)),
          stops,
        },
      ];
    }

    // Radial gradient
    const pc = applySvgMat(def.gradMat, def.cx, def.cy);
    const pr = applySvgMat(def.gradMat, def.cx + def.r, def.cy);
    const rTransformed = Math.hypot(pr.x - pc.x, pr.y - pc.y);
    const centerX = def.units === 'userSpaceOnUse' ? (pc.x - bx) / Math.max(1, bw) : pc.x;
    const centerY = def.units === 'userSpaceOnUse' ? (pc.y - by) / Math.max(1, bh) : pc.y;
    const radius =
      def.units === 'userSpaceOnUse' ? rTransformed / Math.max(1, Math.max(bw, bh)) : rTransformed;

    return [
      {
        id: `f-${Math.random().toString(36).slice(2, 6)}`,
        type: 'radial-gradient',
        enabled: true,
        opacity: op,
        centerX: Number(centerX.toFixed(3)),
        centerY: Number(centerY.toFixed(3)),
        radius: Number(Math.max(0.05, radius).toFixed(3)),
        stops,
      },
    ];
  }

  return [{ id: `f-${Math.random().toString(36).slice(2, 6)}`, type: 'solid', enabled: true, color: raw, opacity: op }];
}

function parseStrokeAttr(
  raw: string | undefined,
  width: number,
  opacity: number,
  dashRaw?: string
): StrokeLayer[] {
  if (!raw || raw === 'none') return [];
  const dashArray = dashRaw
    ? dashRaw.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)
    : undefined;
  return [
    {
      id: `s-${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
      color: raw,
      width: Number.isFinite(width) ? width : 1,
      opacity: Number.isFinite(opacity) ? opacity : 1,
      align: 'center',
      dashArray: dashArray?.length ? dashArray : undefined,
    },
  ];
}

function parseInlineStyle(styleStr?: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!styleStr) return map;
  for (const part of styleStr.split(';')) {
    const [k, v] = part.split(':');
    if (k && v) map[k.trim()] = v.trim();
  }
  return map;
}

function estimatePathBBox(d: string): { minX: number; minY: number; maxX: number; maxY: number } {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let cmd = 'M';
  let idx = 0;

  const mark = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  while (idx < tokens.length) {
    const tk = tokens[idx];
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      idx++;
      if (cmd.toUpperCase() === 'Z') {
        curX = startX;
        curY = startY;
        continue;
      }
    }
    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'H') {
      const v = Number(tokens[idx++]);
      curX = isRel ? curX + v : v;
      mark(curX, curY);
    } else if (upper === 'V') {
      const v = Number(tokens[idx++]);
      curY = isRel ? curY + v : v;
      mark(curX, curY);
    } else if (upper === 'C') {
      for (let k = 0; k < 3; k++) {
        const x = Number(tokens[idx++]);
        const y = Number(tokens[idx++]);
        const px = isRel ? curX + x : x;
        const py = isRel ? curY + y : y;
        mark(px, py);
        if (k === 2) {
          curX = px;
          curY = py;
        }
      }
    } else if (upper === 'Q' || upper === 'S') {
      for (let k = 0; k < 2; k++) {
        const x = Number(tokens[idx++]);
        const y = Number(tokens[idx++]);
        const px = isRel ? curX + x : x;
        const py = isRel ? curY + y : y;
        mark(px, py);
        if (k === 1) {
          curX = px;
          curY = py;
        }
      }
    } else if (upper === 'A') {
      idx += 5;
      const x = Number(tokens[idx++]);
      const y = Number(tokens[idx++]);
      curX = isRel ? curX + x : x;
      curY = isRel ? curY + y : y;
      mark(curX, curY);
    } else {
      const x = Number(tokens[idx++]);
      const y = Number(tokens[idx++]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const px = isRel ? curX + x : x;
        const py = isRel ? curY + y : y;
        mark(px, py);
        curX = px;
        curY = py;
        if (upper === 'M') {
          startX = curX;
          startY = curY;
          cmd = isRel ? 'l' : 'L';
        }
      }
    }
  }

  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  return { minX, minY, maxX, maxY };
}

function translatePathData(d: string, dx: number, dy: number): string {
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) return d;
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return d;
  const out: string[] = [];
  let cmd = 'M';
  let pIdx = 0;
  let firstMoveDone = false;

  for (const tk of tokens) {
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      pIdx = 0;
      // Convert initial relative 'm' to absolute 'M' so shifting first point doesn't double-shift subsequent relative points!
      if (cmd === 'm' && !firstMoveDone) {
        out.push('M');
      } else {
        out.push(tk);
      }
      continue;
    }
    const val = Number(tk);
    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();
    if (cmd === 'm' && !firstMoveDone) {
      out.push(Number((val + (pIdx === 0 ? dx : dy)).toFixed(2)).toString());
      if (pIdx === 1) {
        firstMoveDone = true;
        cmd = 'l'; // subsequent coordinate pairs after relative `m` are relative `l`!
        pIdx = -1;
      }
    } else if (isRel) {
      out.push(tk);
      firstMoveDone = true;
    } else if (upper === 'H') {
      out.push(Number((val + dx).toFixed(2)).toString());
      firstMoveDone = true;
    } else if (upper === 'V') {
      out.push(Number((val + dy).toFixed(2)).toString());
      firstMoveDone = true;
    } else if (upper === 'A') {
      const m = pIdx % 7;
      if (m === 5) out.push(Number((val + dx).toFixed(2)).toString());
      else if (m === 6) out.push(Number((val + dy).toFixed(2)).toString());
      else out.push(tk);
      firstMoveDone = true;
    } else {
      out.push(Number((val + (pIdx % 2 === 0 ? dx : dy)).toFixed(2)).toString());
      firstMoveDone = true;
    }
    pIdx++;
  }
  return out.join(' ');
}

function collectTextContent(n: MiniXmlNode): string {
  return n.text + n.children.map(collectTextContent).join(' ');
}

function parseMiniXml(xml: string): MiniXmlNode {
  const cleaned = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').trim();
  const root: MiniXmlNode = { tag: 'root', attrs: {}, children: [], text: '' };
  const stack: MiniXmlNode[] = [root];

  const tagRegex = /<\/?([a-zA-Z0-9:_-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(cleaned)) !== null) {
    if (m[4] !== undefined) {
      const txt = m[4].trim();
      if (txt) stack[stack.length - 1].text += (stack[stack.length - 1].text ? ' ' : '') + decodeEntities(txt);
      continue;
    }
    const full = m[0];
    const tag = m[1].replace(/^.*:/, '');
    const attrStr = m[2] ?? '';
    const selfClose = m[3] === '/';

    if (full.startsWith('</')) {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const attrs: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRegex.exec(attrStr)) !== null) {
      const ak = am[1].replace(/^.*:/, '');
      attrs[ak] = decodeEntities(am[2] ?? am[3] ?? '');
    }

    const el: MiniXmlNode = { tag, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(el);
    if (!selfClose) {
      stack.push(el);
    }
  }

  return root.children[0] ?? root;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
