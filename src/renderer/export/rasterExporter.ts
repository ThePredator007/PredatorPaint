import { PredatorProject, SceneNode } from '@shared/types/scene';
import { CompileDrawListOptions, compileSceneToDrawList } from '../engine/sceneDrawList';
import {
  ensureProjectFontsLoaded,
  preloadDrawListImages,
  renderDrawListToCanvas2D,
} from '../engine/canvas2dRenderer';
import { encodeCanvasToFastPngDataUrl } from './fastPngEncoder';

function measureEffectiveNodeBounds(node: SceneNode, project: PredatorProject): { width: number; height: number } {
  if (node.type !== 'group' || (node.width > 4 && node.height > 4)) {
    return { width: node.width, height: node.height };
  }
  let maxX = node.width;
  let maxY = node.height;
  const walk = (nid: string, ox: number, oy: number) => {
    const n = project.nodes[nid];
    if (!n || !n.visible) return;
    const wx = ox + n.x;
    const wy = oy + n.y;
    if (n.type !== 'group' || (n.width > 4 && n.height > 4)) {
      maxX = Math.max(maxX, wx + n.width);
      maxY = Math.max(maxY, wy + n.height);
    }
    for (const c of n.childIds) walk(c, wx, wy);
  };
  for (const cid of node.childIds) walk(cid, 0, 0);
  return { width: Math.max(16, Math.ceil(maxX)), height: Math.max(16, Math.ceil(maxY)) };
}

export async function renderNodeToCanvas(
  node: SceneNode,
  project: PredatorProject,
  scale = 2,
  background?: string,
  opts?: CompileDrawListOptions
): Promise<HTMLCanvasElement> {
  const effBounds = measureEffectiveNodeBounds(node, project);
  const effectiveNode =
    effBounds.width !== node.width || effBounds.height !== node.height
      ? { ...node, width: effBounds.width, height: effBounds.height }
      : node;
  // Disable baked stage camera when capturing an isolated non-stage sub-node unless explicitly requested
  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const isStageRoot = activePage?.rootIds?.[0] === node.id;
  const mergedOpts: CompileDrawListOptions = {
    ...opts,
    bakeCamera: opts?.bakeCamera ?? isStageRoot,
  };
  const drawList = compileSceneToDrawList(effectiveNode, project, mergedOpts);
  if (background) {
    drawList.background = background;
  }

  await ensureProjectFontsLoaded(drawList.fonts);
  await preloadDrawListImages(drawList, scale);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(effectiveNode.width * scale));
  canvas.height = Math.max(1, Math.round(effectiveNode.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }

  renderDrawListToCanvas2D(ctx, drawList, scale, opts?.scaleEffects ? scale : 1);
  return canvas;
}

export async function renderNodeToRasterDataUrl(
  node: SceneNode,
  project: PredatorProject,
  format: 'png' | 'webp' = 'png',
  scale = 2,
  background?: string,
  opts?: CompileDrawListOptions
): Promise<string> {
  const canvas = await renderNodeToCanvas(node, project, scale, background, opts);
  if (format === 'png') {
    return encodeCanvasToFastPngDataUrl(canvas);
  }
  return canvas.toDataURL('image/webp', 0.92);
}
