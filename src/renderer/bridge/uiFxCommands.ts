import type { SceneNode, UiFx, UiFxKind } from '@shared/types/scene';
import { DAMAGE_DEMO, fxLength, secondsOf } from '../engine/uiFx';
import { FxRequest, autoUiFx, inside, planUiFx } from '../engine/uiFxBuilder';
import { isFxPart, isFxStage } from '../engine/uiFxNode';
import { useEditorStore } from '../store/editorStore';

export interface UiFxArgs {
  op?: 'auto' | 'add' | 'clear';
  /** auto, clear: the screen or a part of it */
  nodeId?: string;
  effects?: FxRequest[];
  /** clear: only these */
  kinds?: UiFxKind[];
}

/** Moments worth looking at, in seconds */
function moments(list: UiFx[], end: number): number[] {
  const at: number[] = [];
  for (const fx of list) {
    const d = fx.delay ?? 0;
    const s = secondsOf(fx);
    if (fx.kind === 'reveal') at.push(d + s * 0.4, d + s + 0.12);
    else if (fx.kind === 'shine') at.push(d + s * 0.45);
    else if (fx.kind === 'glow') at.push(d + s * 0.5);
    else if (fx.kind === 'melt') at.push(d + 1.12, d + 1.75);
    else if (fx.kind === 'cooldown') at.push(d + 1.6, d + 0.4 + Math.min(3, s) + 0.1);
    else if (fx.kind === 'damage') at.push(...DAMAGE_DEMO.map((n) => d + n.at + 0.18));
    else at.push(s * 0.5, end - s * 0.5);
  }
  const sorted = [...new Set(at.filter((t) => t >= 0 && t < end).map((t) => Math.round(t * 10) / 10))].sort((a, b) => a - b);
  return sorted.length <= 9 ? sorted : Array.from({ length: 9 }, (_, i) => sorted[Math.round((i * (sorted.length - 1)) / 8)]);
}

/** One call is one undo step. */
export function runUiFx(a: UiFxArgs) {
  const store = useEditorStore.getState();
  const { nodes, pages } = store.project;
  const op = a.op ?? (a.effects?.length ? 'add' : 'auto');
  const first = a.nodeId ?? a.effects?.[0]?.nodeId;
  if (!first) throw new Error('nodeId is needed: the screen, or effects with a nodeId each.');
  if (!nodes[first]) throw new Error(`No layer "${first}".`);
  let top: SceneNode = nodes[first];
  while (top.parentId && nodes[top.parentId]) top = nodes[top.parentId];
  const page = pages.find((p) => p.rootIds.includes(top.id));
  const plan = op === 'clear' ? undefined : planUiFx(op === 'auto' ? autoUiFx(first, nodes) : a.effects ?? [], nodes);
  if (plan && !plan.nodes.length && !plan.patches.length) throw new Error(op === 'auto' ? `"${nodes[first].name}" has no parts that ask for an effect. Name them with op "add".` : 'add needs effects.');
  store.beginBatch();
  try {
    if (!plan) {
      const wanted = (f: UiFx) => !a.kinds?.length || a.kinds.includes(f.kind);
      const all = inside(nodes, first, true).filter((n) => n.uiFx?.some(wanted));
      const gone = all.filter((n) => isFxStage(n) && n.uiFx!.every(wanted));
      store.patchNodes(all.filter((n) => !gone.includes(n)).map((n) => { const left = n.uiFx!.filter((f) => !wanted(f)); return { id: n.id, patch: { uiFx: left.length ? left : undefined } }; }));
      const seconds = all.filter((n) => n.uiFx!.some((f) => f.kind === 'cooldown' && wanted(f))).flatMap((n) => n.childIds.filter((c) => nodes[c]?.componentTag === 'cooldown-number' && isFxPart(nodes[c])));
      const ids = [...gone.map((n) => n.id), ...seconds];
      if (ids.length) useEditorStore.getState().deleteNodes(ids);
      return { op, nodeId: top.id, cleared: all.length };
    }
    if (plan.patches.length) store.patchNodes(plan.patches);
    if (plan.nodes.length) useEditorStore.getState().batchUpsertNodes(plan.nodes, page?.id);

    const now = useEditorStore.getState();
    const list = inside(now.project.nodes, top.id, true).flatMap((n) => (n.uiFx ?? []).map((fx) => ({ n, fx })));
    const fxs = list.map((e) => e.fx);
    const change = fxs.find((f) => f.kind === 'transition');
    const seconds = fxLength(fxs.filter((f) => f.kind !== 'transition')) + (change ? secondsOf(change) + 0.3 : 0);
    const before = page?.timeline;
    const tl = now.ensureTimeline(page?.id);
    // A page that is already animated keeps its speed and only gets longer.
    const used = Boolean(before && (Object.keys(before.nodeKeyframes).length || before.cameraKeyframes.length || before.celLayers.some((l) => Object.keys(l.frames).length)));
    const fps = used ? tl.fps : 30;
    const totalFrames = Math.max(used ? tl.totalFrames : 0, Math.ceil(seconds * fps));
    useEditorStore.getState().updateTimelineConfig({ fps, totalFrames }, page?.id);
    // The studio stands on a frame that shows the whole screen.
    if (page && page.id === useEditorStore.getState().project.activePageId) useEditorStore.getState().setCurrentFrame(Math.max(0, totalFrames - 1 - Math.ceil((change ? secondsOf(change) + 0.1 : 0) * fps)));
    const end = totalFrames / fps;
    return {
      op, nodeId: top.id, pageId: page?.id, fps, totalFrames, ...(Object.keys(plan.hosts).length ? { layers: plan.hosts } : {}),
      effects: list.map(({ n, fx }) => ({ nodeId: n.id, name: n.name, ...fx })),
      frames: moments(fxs, end).map((t) => Math.min(totalFrames - 1, Math.round(t * fps))),
    };
  } finally {
    useEditorStore.getState().endBatch();
  }
}
