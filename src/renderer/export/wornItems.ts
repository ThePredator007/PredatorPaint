import type { PredatorProject, SceneNode } from '@shared/types/scene';

/** Worn items of a painted character: child layers that carry the same clips as the body. */
export function wornLayers(node: SceneNode, project: PredatorProject): SceneNode[] {
  return (node.childIds ?? []).map((id) => project.nodes[id]).filter((n) => n?.spriteClips?.equipment3d && n.visible !== false);
}

/** The canvas that holds body and items, in pixels of the sprites, and where each layer lies on it. */
export function wornCanvas(node: SceneNode, layers: SceneNode[], pixelsPerNodeUnit: number) {
  const k = pixelsPerNodeUnit;
  const boxes = [{ x: 0, y: 0, width: node.width, height: node.height }, ...layers].map((b) => ({
    x: Math.round(b.x * k), y: Math.round(b.y * k), w: Math.round(b.width * k), h: Math.round(b.height * k),
  }));
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const width = Math.max(...boxes.map((b) => b.x + b.w)) - left;
  const height = Math.max(...boxes.map((b) => b.y + b.h)) - top;
  return {
    width,
    height,
    places: boxes.map((b) => ({ x: b.x - left, y: b.y - top, w: b.w, h: b.h })),
    pivotX: ((node.pivotX ?? 0.5) * boxes[0].w - left) / width,
    pivotY: ((node.pivotY ?? 0.5) * boxes[0].h - top) / height,
  };
}

// Not img.decode(): it waits for the next screen refresh, which never comes while the window is hidden.
function picture(url: string): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => fail(new Error('A picture of the character could not be read.'));
    img.src = url;
  });
}

/** A copy of the character whose frames show everything it wears. The project itself is not changed. */
export async function withWornItems(node: SceneNode, project: PredatorProject): Promise<{ node: SceneNode; project: PredatorProject; items: string[] }> {
  const layers = wornLayers(node, project);
  const clips = node.spriteClips?.clips;
  if (!layers.length || !clips) return { node, project, items: [] };
  const url = (assetId: string) => project.assets?.[assetId]?.dataUrl || assetId;
  const firstFrame = Object.values(clips).find((c) => c.frames.length)?.frames[0];
  if (!firstFrame) return { node, project, items: [] };
  const canvas = wornCanvas(node, layers, (await picture(url(firstFrame.assetId))).width / node.width);
  const board = document.createElement('canvas');
  board.width = canvas.width;
  board.height = canvas.height;
  const ctx = board.getContext('2d')!;
  const assets = { ...project.assets };
  const baked: typeof clips = {};
  for (const [name, clip] of Object.entries(clips)) {
    const frames = [];
    for (const [i, frame] of clip.frames.entries()) {
      const ids = [frame.assetId, ...layers.map((l) => l.spriteClips!.clips[name]?.frames[i]?.assetId)];
      const pictures = await Promise.all(ids.map((id) => (id ? picture(url(id)) : null)));
      ctx.clearRect(0, 0, board.width, board.height);
      pictures.forEach((p, n) => p && ctx.drawImage(p, canvas.places[n].x, canvas.places[n].y, canvas.places[n].w, canvas.places[n].h));
      const assetId = `worn:${name}:${i}`;
      assets[assetId] = { ...assets[frame.assetId], id: assetId, dataUrl: board.toDataURL('image/png') };
      frames.push({ ...frame, assetId });
    }
    baked[name] = { ...clip, frames };
  }
  return {
    node: { ...node, width: canvas.width, height: canvas.height, pivotX: canvas.pivotX, pivotY: canvas.pivotY, spriteClips: { ...node.spriteClips!, clips: baked } },
    project: { ...project, assets },
    items: layers.map((l) => l.spriteClips!.equipment3d!.label),
  };
}
