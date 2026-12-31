import type { PredatorProject, SceneNode, UiAnchor } from '@shared/types/scene';
import { computeLayoutBoxes } from './sceneDrawList';

export interface Box { x: number; y: number; width: number; height: number }
/** Where the two edges hang on the parent, 0 = left or top, 1 = right or bottom. */
export interface Span { min: number; max: number }

const H = { left: 0, center: 0.5, right: 1 } as const;
const V = { top: 0, middle: 0.5, bottom: 1 } as const;
const at = (v: number): Span => ({ min: v, max: v });
const FULL: Span = { min: 0, max: 1 };

/** A whole screen fills the display; a single button or panel keeps its size. */
export function isScreen(node: SceneNode): boolean {
  return node.type === 'frame' && !node.parentId && Math.max(node.width, node.height) >= 600 && Math.min(node.width, node.height) >= 300;
}

/** Guesses from the place in the design: what fills the parent stretches, bars along an edge too, the rest keeps to its side. */
function guess(from: number, size: number, whole: number, thin: boolean): Span {
  if (whole <= 0) return at(0);
  const before = from / whole;
  const after = (whole - from - size) / whole;
  if (before <= 0.01 && after <= 0.01) return FULL;
  const even = Math.abs(before - after) <= 0.05;
  if (even && thin && size / whole >= 0.6) return FULL;
  if (even) return at(0.5);
  const middle = before + size / whole / 2;
  return at(middle < 0.4 ? 0 : middle > 0.6 ? 1 : 0.5);
}

export function resolveAnchors(node: SceneNode, box: Box, parent: SceneNode, size: { width: number; height: number }, project: PredatorProject): { x: Span; y: Span } {
  const own: UiAnchor = node.anchor ?? {};
  let x: Span;
  let y: Span;
  const layout = parent.autoLayout?.enabled ? parent.autoLayout : undefined;
  if (parent.type === 'group') {
    x = y = at(0);
  } else if (layout) {
    const side = { start: 0, center: 0.5, end: 1, stretch: 0, 'space-between': 0 };
    const row = parent.childIds.filter((id) => project.nodes[id]?.visible);
    const along = layout.direction === 'wrap' ? at(0) : layout.justifyContent === 'space-between' ? at(row.length > 1 ? row.indexOf(node.id) / (row.length - 1) : 0) : at(side[layout.justifyContent]);
    const across = layout.direction === 'wrap' ? at(0) : layout.alignItems === 'stretch' ? FULL : at(side[layout.alignItems]);
    [x, y] = layout.direction === 'vertical' ? [across, along] : [along, across];
    if (layout.direction === 'vertical' && node.sizingHorizontal === 'fill') x = FULL;
    if (layout.direction === 'horizontal' && node.sizingVertical === 'fill') y = FULL;
  } else {
    // A group often has no size of its own, so its contents tell where it is.
    const seen = node.type === 'group' ? contentBox(node, box, project) : box;
    x = guess(seen.x, seen.width, size.width, seen.height < size.height * 0.25);
    y = guess(seen.y, seen.height, size.height, seen.width < size.width * 0.25);
    if (node.type === 'group') {
      // Contents of a group do not grow with it.
      if (x.max > x.min) x = at(0.5);
      if (y.max > y.min) y = at(0.5);
    }
  }
  if (own.horizontal) x = own.horizontal === 'stretch' ? FULL : at(H[own.horizontal]);
  if (own.vertical) y = own.vertical === 'stretch' ? FULL : at(V[own.vertical]);
  return { x, y };
}

function contentBox(group: SceneNode, box: Box, project: PredatorProject): Box {
  if (box.width > 4 && box.height > 4) return box;
  const boxes = Object.values(computeLayoutBoxes(group, project));
  if (!boxes.length) return box;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x: box.x + x, y: box.y + y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

const move = (from: number, size: number, a: Span, old: number, now: number) => {
  const start = from + a.min * (now - old);
  return { start, size: Math.max(0, from + size + a.max * (now - old) - start) };
};

/** Size of the canvas for a display: like Unity's "Expand", never smaller than the design in either direction. */
export function canvasFor(design: { width: number; height: number }, aspect: number): { width: number; height: number } {
  return { width: Math.max(design.width, design.height * aspect), height: Math.max(design.height, design.width / aspect) };
}

/** The screen as it looks on a display with another shape, by the same rules as the prefab in Unity. */
export function fitScreen(root: SceneNode, project: PredatorProject, width: number, height: number): { root: SceneNode; project: PredatorProject } {
  const nodes = { ...project.nodes };
  const place = (node: SceneNode, old: Box, now: Box) => {
    const boxes = computeLayoutBoxes({ ...node, width: old.width, height: old.height }, project);
    for (const id of node.childIds) {
      const child = project.nodes[id];
      const box = boxes[id];
      if (!child || !box) continue;
      if (child.componentTag === 'cover') {
        const k = Math.max(now.width / box.width, now.height / box.height);
        place(child, box, { x: (now.width - box.width * k) / 2, y: (now.height - box.height * k) / 2, width: box.width * k, height: box.height * k });
        continue;
      }
      const a = resolveAnchors(child, box, node, old, project);
      const h = move(box.x, box.width, a.x, old.width, now.width);
      const v = move(box.y, box.height, a.y, old.height, now.height);
      place(child, box, { x: h.start, y: v.start, width: h.size, height: v.size });
    }
    nodes[node.id] = { ...node, ...now, autoLayout: undefined };
  };
  place(root, { x: 0, y: 0, width: root.width, height: root.height }, { x: 0, y: 0, width, height });
  return { root: nodes[root.id], project: { ...project, nodes } };
}
