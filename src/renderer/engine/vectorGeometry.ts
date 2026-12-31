import { BezierPoint, SceneNode } from '@shared/types/scene';
import { brushStrokeToSvgPath, speechBubbleSvgPath } from './brushAndStoryEngine';

export function bezierPointsToSvgPath(points: BezierPoint[], closed = true): string {
  if (!points || points.length === 0) return '';
  const cmds: string[] = [];
  const first = points[0];
  cmds.push(`M ${num(first.x)} ${num(first.y)}`);

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const c1 = prev.handleOut ?? { x: prev.x, y: prev.y };
    const c2 = curr.handleIn ?? { x: curr.x, y: curr.y };
    if (prev.handleOut || curr.handleIn) {
      cmds.push(`C ${num(c1.x)} ${num(c1.y)}, ${num(c2.x)} ${num(c2.y)}, ${num(curr.x)} ${num(curr.y)}`);
    } else {
      cmds.push(`L ${num(curr.x)} ${num(curr.y)}`);
    }
  }

  if (closed && points.length > 2) {
    const prev = points[points.length - 1];
    const curr = points[0];
    if (prev.handleOut || curr.handleIn) {
      const c1 = prev.handleOut ?? { x: prev.x, y: prev.y };
      const c2 = curr.handleIn ?? { x: curr.x, y: curr.y };
      cmds.push(`C ${num(c1.x)} ${num(c1.y)}, ${num(c2.x)} ${num(c2.y)}, ${num(curr.x)} ${num(curr.y)}`);
    }
    cmds.push('Z');
  }

  return cmds.join(' ');
}

export function polygonSvgPath(width: number, height: number, sides = 6): string {
  const n = Math.max(3, Math.round(sides));
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const angle = (i * 2 * Math.PI) / n - Math.PI / 2;
    const x = cx + rx * Math.cos(angle);
    const y = cy + ry * Math.sin(angle);
    pts.push(`${i === 0 ? 'M' : 'L'} ${num(x)} ${num(y)}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

export function starSvgPath(width: number, height: number, points = 5, innerRatio = 0.45): string {
  const n = Math.max(3, Math.round(points));
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const irx = rx * Math.max(0.1, Math.min(0.95, innerRatio));
  const iry = ry * Math.max(0.1, Math.min(0.95, innerRatio));
  const cmds: string[] = [];

  for (let i = 0; i < n * 2; i++) {
    const isOuter = i % 2 === 0;
    const angle = (i * Math.PI) / n - Math.PI / 2;
    const x = cx + (isOuter ? rx : irx) * Math.cos(angle);
    const y = cy + (isOuter ? ry : iry) * Math.sin(angle);
    cmds.push(`${i === 0 ? 'M' : 'L'} ${num(x)} ${num(y)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

export function roundedRectSvgPath(
  width: number,
  height: number,
  radius: number | [number, number, number, number]
): string {
  const maxR = Math.min(width, height) / 2;
  const [tl, tr, br, bl] = Array.isArray(radius)
    ? radius.map((r) => Math.min(maxR, Math.max(0, r)))
    : [radius, radius, radius, radius].map((r) => Math.min(maxR, Math.max(0, r)));

  if (tl === 0 && tr === 0 && br === 0 && bl === 0) {
    return `M 0 0 L ${num(width)} 0 L ${num(width)} ${num(height)} L 0 ${num(height)} Z`;
  }

  return [
    `M ${num(tl)} 0`,
    `L ${num(width - tr)} 0`,
    tr > 0 ? `A ${num(tr)} ${num(tr)} 0 0 1 ${num(width)} ${num(tr)}` : '',
    `L ${num(width)} ${num(height - br)}`,
    br > 0 ? `A ${num(br)} ${num(br)} 0 0 1 ${num(width - br)} ${num(height)}` : '',
    `L ${num(bl)} ${num(height)}`,
    bl > 0 ? `A ${num(bl)} ${num(bl)} 0 0 1 0 ${num(height - bl)}` : '',
    `L 0 ${num(tl)}`,
    tl > 0 ? `A ${num(tl)} ${num(tl)} 0 0 1 ${num(tl)} 0` : '',
    'Z',
  ]
    .filter(Boolean)
    .join(' ');
}

export function ellipseSvgPath(width: number, height: number): string {
  const rx = width / 2;
  const ry = height / 2;
  return `M ${num(rx)} 0 A ${num(rx)} ${num(ry)} 0 1 0 ${num(rx)} ${num(height)} A ${num(rx)} ${num(ry)} 0 1 0 ${num(rx)} 0 Z`;
}

export function nodeToLocalSvgPath(node: SceneNode): string {
  switch (node.type) {
    case 'rectangle':
    case 'frame':
      return roundedRectSvgPath(node.width, node.height, node.cornerRadius);
    case 'ellipse':
      return ellipseSvgPath(node.width, node.height);
    case 'polygon':
      return polygonSvgPath(node.width, node.height, node.polygonSides ?? 6);
    case 'star':
      return starSvgPath(node.width, node.height, node.polygonSides ?? 5, node.starInnerRadius ?? 0.45);
    case 'speech-bubble':
      return speechBubbleSvgPath(node.width, node.height, node.speechBubble);
    case 'drawing':
      return (node.brushStrokes ?? []).map((s) => brushStrokeToSvgPath(s)).join(' ');
    case 'path':
      if (node.points && node.points.length > 0) {
        return bezierPointsToSvgPath(node.points, node.closedPath ?? true);
      }
      return node.svgPath ?? '';
    default:
      return roundedRectSvgPath(node.width, node.height, node.cornerRadius);
  }
}

function num(v: number): string {
  return Number(v.toFixed(2)).toString();
}
