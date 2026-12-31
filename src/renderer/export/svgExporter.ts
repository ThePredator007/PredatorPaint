import { FillLayer, PredatorProject, SceneNode } from '@shared/types/scene';
import {
  CompileDrawListOptions,
  CompiledDrawNode,
  compileSceneToDrawList,
  computeLayoutBoxes,
  getCachedBrushStrokeSvgPath,
} from '../engine/sceneDrawList';
import { decodePixelGridRle } from '../engine/pixelEngine';
import { skinCanvas } from '../engine/uiSkinCanvas';
import {
  escapeXmlAttr,
  sanitizeSvgColor,
  sanitizeSvgId,
  sanitizeSvgNumber,
  sanitizeSvgPathData,
} from './svgSanitizer';

export interface ComputedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SvgExportOptions = CompileDrawListOptions;

export function computeChildrenBoxes(parent: SceneNode, project: PredatorProject): Record<string, ComputedBox> {
  return computeLayoutBoxes(parent, project);
}

/**
 * Serializes a SceneNode subtree into clean, sanitized standalone SVG using the exact same
 * `compileSceneToDrawList` pipeline used by the Canvas2D screen & raster renderer!
 */
export function exportNodeToSvg(
  rootNode: SceneNode,
  project: PredatorProject,
  opts: SvgExportOptions = {}
): string {
  const drawList = compileSceneToDrawList(rootNode, project, opts);
  const defs: string[] = [];
  let uidCounter = 0;
  const nextUid = (prefix: string) => `${prefix}-${sanitizeSvgId(rootNode.id)}-${++uidCounter}`;

  // Embed custom project @font-face definitions if present
  if (drawList.fonts.length > 0) {
    const fontCss = drawList.fonts
      .filter((f) => f.dataUrl)
      .map(
        (f) =>
          `@font-face { font-family: '${escapeXmlAttr(f.family)}'; src: url('${escapeXmlAttr(f.dataUrl)}'); }`
      )
      .join('\n');
    if (fontCss) {
      defs.push(`<style>${fontCss}</style>`);
    }
  }

  const registerFillAttr = (fill: FillLayer): { attr: string; opacityAttr: string } => {
    if (fill.type === 'solid') {
      const op = sanitizeSvgNumber(fill.opacity ?? 1, 1);
      return {
        attr: sanitizeSvgColor(fill.color, '#ffffff'),
        opacityAttr: op < 1 ? ` fill-opacity="${op}"` : '',
      };
    }

    const gid = nextUid('grad');
    const stops = (fill.stops ?? [])
      .map(
        (s) =>
          `<stop offset="${sanitizeSvgNumber(Math.round(s.offset * 100), 0)}%" stop-color="${sanitizeSvgColor(s.color)}" stop-opacity="${sanitizeSvgNumber((s.opacity ?? 1) * (fill.opacity ?? 1), 1)}" />`
      )
      .join('');

    if (fill.type === 'radial-gradient') {
      const cx = sanitizeSvgNumber((fill.centerX ?? 0.5) * 100, 50);
      const cy = sanitizeSvgNumber((fill.centerY ?? 0.5) * 100, 50);
      const r = sanitizeSvgNumber((fill.radius ?? 0.55) * 100, 55);
      defs.push(`<radialGradient id="${gid}" cx="${cx}%" cy="${cy}%" r="${r}%">${stops}</radialGradient>`);
    } else {
      const rad = (((fill.angle ?? 180) - 90) * Math.PI) / 180;
      const x1 = sanitizeSvgNumber(50 - Math.cos(rad) * 50, 0);
      const y1 = sanitizeSvgNumber(50 - Math.sin(rad) * 50, 0);
      const x2 = sanitizeSvgNumber(50 + Math.cos(rad) * 50, 100);
      const y2 = sanitizeSvgNumber(50 + Math.sin(rad) * 50, 100);
      defs.push(`<linearGradient id="${gid}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`);
    }
    return { attr: `url(#${gid})`, opacityAttr: '' };
  };

  const renderCompiledNode = (node: CompiledDrawNode): string => {
    const px = sanitizeSvgNumber(node.width * node.pivotX);
    const py = sanitizeSvgNumber(node.height * node.pivotY);

    const transforms: string[] = [
      `translate(${sanitizeSvgNumber(node.x + px)}, ${sanitizeSvgNumber(node.y + py)})`,
    ];
    if (node.rotation) transforms.push(`rotate(${sanitizeSvgNumber(node.rotation)})`);
    if (node.skewX) transforms.push(`skewX(${sanitizeSvgNumber(node.skewX)})`);
    if (node.skewY) transforms.push(`skewY(${sanitizeSvgNumber(node.skewY)})`);
    if (node.scaleX !== 1 || node.scaleY !== 1) {
      transforms.push(`scale(${sanitizeSvgNumber(node.scaleX, 1)}, ${sanitizeSvgNumber(node.scaleY, 1)})`);
    }
    transforms.push(`translate(${sanitizeSvgNumber(-px)}, ${sanitizeSvgNumber(-py)})`);

    // Filter pipeline (blur, drop-shadow, outer-glow)
    const activeEffects = node.effects.filter((e) => e.enabled);
    let filterAttr = '';
    if (activeEffects.length > 0) {
      const fid = nextUid('flt');
      const primitives: string[] = [];
      for (const ef of activeEffects) {
        if (ef.type === 'layer-blur') {
          primitives.push(`<feGaussianBlur stdDeviation="${sanitizeSvgNumber(ef.blur / 2, 1)}" />`);
        } else if (ef.type === 'drop-shadow' || ef.type === 'outer-glow') {
          const dx = ef.type === 'drop-shadow' ? sanitizeSvgNumber(ef.x ?? 0) : 0;
          const dy = ef.type === 'drop-shadow' ? sanitizeSvgNumber(ef.y ?? 8) : 0;
          const std = Math.max(0.5, sanitizeSvgNumber(ef.blur / 2.2, 2));
          primitives.push(
            `<feDropShadow dx="${dx}" dy="${dy}" stdDeviation="${std}" flood-color="${sanitizeSvgColor(ef.color, '#000000')}" flood-opacity="0.88" />`
          );
        }
      }
      if (primitives.length > 0) {
        defs.push(`<filter id="${fid}" x="-50%" y="-50%" width="200%" height="200%">${primitives.join('')}</filter>`);
        filterAttr = ` filter="url(#${fid})"`;
      }
    }

    // Mask clipPath if masked
    let maskClipAttr = '';
    if (node.maskSvgPath) {
      const mid = nextUid('mask');
      defs.push(
        `<clipPath id="${mid}"><path d="${sanitizeSvgPathData(node.maskSvgPath)}" transform="translate(${sanitizeSvgNumber(node.maskOffsetX ?? 0)}, ${sanitizeSvgNumber(node.maskOffsetY ?? 0)})" /></clipPath>`
      );
      maskClipAttr = ` clip-path="url(#${mid})"`;
    }

    const parts: string[] = [];
    const safeD = node.shapeSvgPath ? sanitizeSvgPathData(node.shapeSvgPath) : '';

    if (safeD) {
      const enabledFills = node.fills.filter((f) => f.enabled);
      if (enabledFills.length === 0 && node.strokes.some((s) => s.enabled)) {
        parts.push(`<path d="${safeD}" fill="none" />`);
      }
      for (const f of enabledFills) {
        const { attr, opacityAttr } = registerFillAttr(f);
        parts.push(`<path d="${safeD}" fill="${attr}"${opacityAttr} />`);
      }

      // Inner shadow / inner glow / bevel inset approximation in SVG
      for (const ef of activeEffects) {
        if (ef.type === 'inner-glow' || ef.type === 'inner-shadow' || ef.type === 'bevel') {
          const iclip = nextUid('inclip');
          defs.push(`<clipPath id="${iclip}"><path d="${safeD}" /></clipPath>`);
          const col = ef.type === 'bevel' ? '#ffffff' : sanitizeSvgColor(ef.color, '#38bdf8');
          parts.push(
            `<path d="${safeD}" fill="none" stroke="${col}" stroke-opacity="0.45" stroke-width="${sanitizeSvgNumber(Math.max(2, ef.blur))}" clip-path="url(#${iclip})" />`
          );
        }
      }

      // All strokes in order with inside/center/outside alignment, dashArray, lineCap, lineJoin
      for (const st of node.strokes) {
        if (!st.enabled || st.width <= 0) continue;
        const cap = st.lineCap ?? 'round';
        const join = st.lineJoin ?? 'round';
        const dash = st.dashArray?.length
          ? ` stroke-dasharray="${st.dashArray.map((n) => sanitizeSvgNumber(n, 1)).join(' ')}"`
          : '';
        if (st.align === 'inside') {
          const sclip = nextUid('ins');
          defs.push(`<clipPath id="${sclip}"><path d="${safeD}" /></clipPath>`);
          parts.push(
            `<path d="${safeD}" fill="none" stroke="${sanitizeSvgColor(st.color)}" stroke-width="${sanitizeSvgNumber(st.width * 2)}" stroke-opacity="${sanitizeSvgNumber(st.opacity, 1)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${dash} clip-path="url(#${sclip})" />`
          );
        } else {
          parts.push(
            `<path d="${safeD}" fill="none" stroke="${sanitizeSvgColor(st.color)}" stroke-width="${sanitizeSvgNumber(st.width)}" stroke-opacity="${sanitizeSvgNumber(st.opacity, 1)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${dash} />`
          );
        }
      }
    }

    if (node.skin && typeof document !== 'undefined') {
      const { canvas, pad } = skinCanvas(node.skin, node.width, node.height, 2);
      parts.push(`<image href="${canvas.toDataURL('image/png')}" x="${-pad}" y="${-pad}" width="${sanitizeSvgNumber(node.width + 2 * pad)}" height="${sanitizeSvgNumber(node.height + 2 * pad)}" preserveAspectRatio="none" />`);
    }

    if (node.imageUrl) {
      parts.push(
        `<image href="${escapeXmlAttr(node.imageUrl)}" x="0" y="0" width="${sanitizeSvgNumber(node.width)}" height="${sanitizeSvgNumber(node.height)}" preserveAspectRatio="none" />`
      );
    }

    if (node.pixelSpriteFrame) {
      const { gridWidth, gridHeight, palette, rleBase64 } = node.pixelSpriteFrame;
      const grid = decodePixelGridRle(rleBase64, gridWidth, gridHeight);
      const pw = node.width / Math.max(1, gridWidth);
      const ph = node.height / Math.max(1, gridHeight);
      const rects: string[] = [];
      for (let py = 0; py < gridHeight; py++) {
        let px = 0;
        while (px < gridWidth) {
          const idx = grid[py * gridWidth + px];
          if (idx === 0) {
            px++;
            continue;
          }
          let run = 1;
          while (px + run < gridWidth && grid[py * gridWidth + px + run] === idx) run++;
          const col = sanitizeSvgColor(palette[idx - 1] ?? '#ffffff');
          rects.push(
            `<rect x="${sanitizeSvgNumber(px * pw)}" y="${sanitizeSvgNumber(py * ph)}" width="${sanitizeSvgNumber(run * pw + 0.02)}" height="${sanitizeSvgNumber(ph + 0.02)}" fill="${col}" />`
          );
          px += run;
        }
      }
      if (rects.length > 0) {
        parts.push(`<g shape-rendering="crispEdges">${rects.join('')}</g>`);
      }
    }

    if (node.strokesBatch?.length) {
      for (const st of node.strokesBatch) {
        const d = sanitizeSvgPathData(getCachedBrushStrokeSvgPath(st));
        if (d) {
          parts.push(`<path d="${d}" fill="${sanitizeSvgColor(st.color)}" fill-opacity="${sanitizeSvgNumber(st.opacity, 1)}" />`);
        }
      }
    }

    if (node.particles?.length) {
      for (const pt of node.particles) {
        parts.push(
          `<circle cx="${sanitizeSvgNumber(pt.x)}" cy="${sanitizeSvgNumber(pt.y)}" r="${sanitizeSvgNumber(pt.size * 0.5, 1)}" fill="${sanitizeSvgColor(pt.color)}" fill-opacity="${sanitizeSvgNumber(pt.opacity, 1)}" />`
        );
      }
    }

    if (node.speakerBadge) {
      parts.push(
        `<rect x="14" y="-12" width="82" height="20" rx="5" fill="${sanitizeSvgColor(node.speakerBadge.bgColor)}" />`,
        `<text x="55" y="2" fill="${sanitizeSvgColor(node.speakerBadge.textColor)}" font-family="Segoe UI, sans-serif" font-size="11" font-weight="900" text-anchor="middle">${escapeXmlAttr(node.speakerBadge.speaker)}</text>`
      );
    }

    if (node.textBlock) {
      const tb = node.textBlock;
      const activeTextFill = tb.fills.find((f) => f.enabled);
      const fillSpec = activeTextFill ? registerFillAttr(activeTextFill) : { attr: '#ffffff', opacityAttr: '' };
      const anchor = tb.textAlign === 'center' ? 'middle' : tb.textAlign === 'right' ? 'end' : 'start';
      const tx = sanitizeSvgNumber(
        tb.textAlign === 'center'
          ? node.width / 2
          : tb.textAlign === 'right'
            ? node.width - (node.nodeType === 'speech-bubble' ? 16 : 0)
            : node.nodeType === 'speech-bubble'
              ? 16
              : 0
      );
      const totalH = tb.lines.length * tb.lineHeightPx;
      const areaH = node.nodeType === 'speech-bubble' ? Math.max(30, node.height - 24) : node.height;
      const startY =
        (tb.verticalAlign === 'middle'
          ? (areaH - totalH) / 2
          : tb.verticalAlign === 'bottom'
            ? areaH - totalH
            : 0) +
        tb.fontSize * 0.85;

      const strokeAttrs =
        tb.strokeColor && tb.strokeWidth
          ? ` stroke="${sanitizeSvgColor(tb.strokeColor)}" stroke-width="${sanitizeSvgNumber(tb.strokeWidth)}" paint-order="stroke fill"`
          : '';

      const tspans = tb.lines
        .map(
          (line, idx) =>
            `<tspan x="${tx}" y="${sanitizeSvgNumber(startY + idx * tb.lineHeightPx)}">${escapeXmlAttr(line)}</tspan>`
        )
        .join('');

      parts.push(
        `<text fill="${fillSpec.attr}"${fillSpec.opacityAttr}${strokeAttrs} font-family="${escapeXmlAttr(tb.fontFamily)}" font-size="${sanitizeSvgNumber(tb.fontSize, 16)}" font-weight="${sanitizeSvgNumber(tb.fontWeight, 400)}" letter-spacing="${sanitizeSvgNumber(tb.letterSpacing, 0)}" text-anchor="${anchor}">${tspans}</text>`
      );
    }

    // Children (clipped if clipContent is true)
    if (node.children.length > 0) {
      const childSvg = node.children.map((c) => renderCompiledNode(c)).join('');
      if (node.clipContent && safeD) {
        const cid = nextUid('clip');
        defs.push(`<clipPath id="${cid}"><path d="${safeD}" /></clipPath>`);
        parts.push(`<g clip-path="url(#${cid})">${childSvg}</g>`);
      } else {
        parts.push(childSvg);
      }
    }

    const blendStyle =
      node.blendMode && node.blendMode !== 'normal'
        ? ` style="mix-blend-mode:${node.blendMode === 'plus-lighter' ? 'screen' : escapeXmlAttr(node.blendMode)}"`
        : '';

    return `<g id="${sanitizeSvgId(node.id)}" opacity="${sanitizeSvgNumber(node.opacity, 1)}" transform="${transforms.join(' ')}"${filterAttr}${maskClipAttr}${blendStyle}>${parts.join('')}</g>`;
  };

  let sceneBody = renderCompiledNode(drawList.root);

  if (drawList.legacyCelStrokes.length > 0) {
    const celPaths = drawList.legacyCelStrokes
      .map((layer) =>
        layer.strokes
          .map((st) => {
            const d = sanitizeSvgPathData(getCachedBrushStrokeSvgPath(st));
            return d
              ? `<path d="${d}" fill="${sanitizeSvgColor(st.color)}" fill-opacity="${sanitizeSvgNumber(st.opacity * layer.opacity, 1)}" />`
              : '';
          })
          .join('')
      )
      .join('');
    sceneBody += `<g id="cel-animation-layer">${celPaths}</g>`;
  }

  // Wrap in baked camera group if camera is baked
  if (drawList.camera.baked && (drawList.camera.x || drawList.camera.y || drawList.camera.zoom !== 1 || drawList.camera.rotation)) {
    const cx = sanitizeSvgNumber(drawList.width / 2);
    const cy = sanitizeSvgNumber(drawList.height / 2);
    const camTransforms = [
      `translate(${sanitizeSvgNumber(cx - drawList.camera.x)}, ${sanitizeSvgNumber(cy - drawList.camera.y)})`,
      ...(drawList.camera.rotation ? [`rotate(${sanitizeSvgNumber(drawList.camera.rotation)})`] : []),
      ...(drawList.camera.zoom !== 1 ? [`scale(${sanitizeSvgNumber(drawList.camera.zoom, 1)})`] : []),
      `translate(${-cx}, ${-cy})`,
    ];
    sceneBody = `<g id="baked-camera" transform="${camTransforms.join(' ')}">${sceneBody}</g>`;
  }

  if (drawList.subtitle && drawList.subtitle.opacity > 0.005) {
    const s = drawList.subtitle;
    const bgRect =
      s.backgroundMode !== 'none'
        ? `<rect x="${sanitizeSvgNumber(s.boxX)}" y="${sanitizeSvgNumber(s.boxY)}" width="${sanitizeSvgNumber(s.boxW)}" height="${sanitizeSvgNumber(s.boxH)}" rx="${sanitizeSvgNumber(s.cornerRadius, 0)}" fill="${sanitizeSvgColor(s.backgroundColor, '#060a14')}" stroke="${sanitizeSvgColor(s.borderColor, '#38bdf8')}" />`
        : '';
    const strokeAttr =
      s.strokeColor && s.strokeWidth
        ? ` stroke="${sanitizeSvgColor(s.strokeColor)}" stroke-width="${sanitizeSvgNumber(s.strokeWidth * 2)}" paint-order="stroke fill"`
        : '';
    const lineEls = s.lines
      .map(
        (ln, i) =>
          `<text x="${sanitizeSvgNumber(drawList.width / 2)}" y="${sanitizeSvgNumber(s.textStartY + i * s.lineHeightPx + s.fontSize * 0.35)}" fill="${sanitizeSvgColor(s.textColor)}"${strokeAttr} font-family="${escapeXmlAttr(s.fontFamily)}" font-size="${sanitizeSvgNumber(s.fontSize, 18)}" font-weight="${sanitizeSvgNumber(s.fontWeight, 700)}" text-anchor="middle">${escapeXmlAttr(ln)}</text>`
      )
      .join('');
    sceneBody += `<g id="subtitle-overlay" opacity="${sanitizeSvgNumber(s.opacity, 1)}">
      ${bgRect}
      ${s.speaker && s.speakerY !== undefined ? `<text x="${sanitizeSvgNumber(drawList.width / 2)}" y="${sanitizeSvgNumber(s.speakerY + 4)}" fill="${sanitizeSvgColor(s.speakerColor)}" font-family="${escapeXmlAttr(s.fontFamily)}" font-size="12" font-weight="900" text-anchor="middle">${escapeXmlAttr(s.speaker)}</text>` : ''}
      ${lineEls}
    </g>`;
  }

  const safeW = sanitizeSvgNumber(drawList.width, 100);
  const safeH = sanitizeSvgNumber(drawList.height, 100);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${safeW}" height="${safeH}" viewBox="0 0 ${safeW} ${safeH}">`,
    defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '',
    sceneBody,
    `</svg>`,
  ]
    .filter(Boolean)
    .join('\n');
}
