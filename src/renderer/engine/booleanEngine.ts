import paper from 'paper/dist/paper-core';
import { SceneNode } from '@shared/types/scene';
import { nodeToLocalSvgPath } from './vectorGeometry';

export type BooleanOperationType = 'union' | 'subtract' | 'intersect' | 'exclude';

export interface BooleanResult {
  x: number;
  y: number;
  width: number;
  height: number;
  svgPath: string;
}

export function computeBooleanOperation(
  nodes: SceneNode[],
  operation: BooleanOperationType
): BooleanResult | null {
  if (nodes.length < 2) return null;

  const scope = new paper.PaperScope();
  scope.setup(new scope.Size(8192, 8192));

  try {
    const items = nodes.map((node) => {
      const localPath = nodeToLocalSvgPath(node);
      const item = new scope.CompoundPath(localPath);
      if (node.type === 'path' && node.svgPath) {
        // Scale existing path if node was resized from its intrinsic path bounds
        const b = item.bounds;
        if (b.width > 0.01 && b.height > 0.01 && (Math.abs(b.width - node.width) > 1 || Math.abs(b.height - node.height) > 1)) {
          const sx = node.width / b.width;
          const sy = node.height / b.height;
          item.translate(new scope.Point(-b.x, -b.y));
          item.scale(sx, sy, new scope.Point(0, 0));
        }
      }
      if (node.rotation) {
        item.rotate(node.rotation, new scope.Point(node.width / 2, node.height / 2));
      }
      item.translate(new scope.Point(node.x, node.y));
      return item;
    });

    let acc: any = items[0];
    for (let i = 1; i < items.length; i++) {
      const next = items[i];
      let res: any = acc;
      switch (operation) {
        case 'union':
          res = acc.unite(next);
          break;
        case 'subtract':
          res = acc.subtract(next);
          break;
        case 'intersect':
          res = acc.intersect(next);
          break;
        case 'exclude':
          res = acc.exclude(next);
          break;
      }
      acc.remove();
      next.remove();
      acc = res;
    }

    const bounds = acc.bounds;
    const x = Number(bounds.x.toFixed(2));
    const y = Number(bounds.y.toFixed(2));
    const width = Math.max(1, Number(bounds.width.toFixed(2)));
    const height = Math.max(1, Number(bounds.height.toFixed(2)));

    // Normalize resulting path back to (0, 0) local coordinates
    acc.translate(new scope.Point(-bounds.x, -bounds.y));
    const svgPath = acc.pathData;

    scope.project.clear();
    if (!svgPath) return null;

    return { x, y, width, height, svgPath };
  } catch {
    scope.project.clear();
    return null;
  }
}
