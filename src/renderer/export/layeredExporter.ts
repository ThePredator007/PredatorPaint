import { PredatorProject, SceneNode } from '@shared/types/scene';
import { computeLayoutBoxes } from '../engine/sceneDrawList';
import { renderNodeToRasterDataUrl } from './rasterExporter';

export interface LayeredExportItem {
  filename: string;
  base64DataUrl?: string;
  content?: string;
}

/**
 * Exports every direct layer inside rootNode as a separate transparent PNG along with a
 * complete `layers_manifest.json` containing Z-order, transforms, pivots, blend modes, 9-slice,
 * and keyframe animation tracks for dynamic layered playback in Unity!
 */
export async function exportStageAsLayeredBundle(
  rootNode: SceneNode,
  project: PredatorProject,
  scale = 1,
  frame = 0
): Promise<{ files: LayeredExportItem[]; layerCount: number }> {
  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = activePage?.timeline;
  const boxes = computeLayoutBoxes(rootNode, project);

  const files: LayeredExportItem[] = [];
  const manifestLayers: any[] = [];

  // Export background of rootNode if it has fills
  if (rootNode.fills.some((f) => f.enabled)) {
    const bgOnlyNode: SceneNode = { ...rootNode, childIds: [] };
    const bgUrl = await renderNodeToRasterDataUrl(bgOnlyNode, project, 'png', scale, undefined, {
      animationFrame: frame,
      bakeCamera: false,
      includeSubtitles: false,
    });
    const fname = `layer_00_stage_background.png`;
    files.push({ filename: fname, base64DataUrl: bgUrl });
    manifestLayers.push({
      id: `${rootNode.id}_bg`,
      name: `${rootNode.name} Background`,
      spriteFile: fname,
      zIndex: 0,
      x: 0,
      y: 0,
      width: rootNode.width,
      height: rootNode.height,
      pivotX: 0.5,
      pivotY: 0.5,
      blendMode: 'normal',
      opacity: 1,
      keyframes: [],
    });
  }

  let zIdx = 1;
  for (const cid of rootNode.childIds) {
    const child = project.nodes[cid];
    const box = boxes[cid];
    if (!child || !box || !child.visible) continue;

    const isolatedChild: SceneNode = { ...child, x: 0, y: 0, width: box.width, height: box.height };
    const pngUrl = await renderNodeToRasterDataUrl(isolatedChild, project, 'png', scale, undefined, {
      animationFrame: frame,
      bakeCamera: false,
      includeSubtitles: false,
    });
    const safeId = child.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fname = `layer_${String(zIdx).padStart(2, '0')}_${safeId}.png`;
    files.push({ filename: fname, base64DataUrl: pngUrl });

    manifestLayers.push({
      id: child.id,
      name: child.name,
      nodeType: child.type,
      spriteFile: fname,
      zIndex: zIdx,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      pivotX: child.pivotX ?? 0.5,
      pivotY: child.pivotY ?? 0.5,
      rotation: child.rotation,
      scaleX: child.scaleX ?? 1,
      scaleY: child.scaleY ?? 1,
      blendMode: child.blendMode,
      opacity: child.opacity,
      nineSlice: child.nineSlice?.enabled ? child.nineSlice : null,
      motions: child.motions ?? [],
      keyframes: tl?.nodeKeyframes[child.id] ?? [],
    });
    zIdx++;
  }

  const manifestJson = JSON.stringify(
    {
      generator: 'PredatorPaint v3.0 Layered Exporter',
      stageWidth: rootNode.width,
      stageHeight: rootNode.height,
      scale,
      fps: tl?.fps ?? 24,
      totalFrames: tl?.totalFrames ?? 1,
      cameraKeyframes: tl?.cameraKeyframes ?? [],
      ikConstraints: tl?.ikConstraints ?? [],
      audioTracks: tl?.audioTracks ?? [],
      shots: tl?.shots ?? [],
      layers: manifestLayers,
    },
    null,
    2
  );

  files.push({ filename: 'layers_manifest.json', content: manifestJson });
  return { files, layerCount: manifestLayers.length };
}
