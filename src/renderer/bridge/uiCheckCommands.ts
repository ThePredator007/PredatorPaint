import type { PredatorProject, SceneNode } from '@shared/types/scene';
import { UI_CHECKS, UI_TARGETS, UiCheckKind, UiCheckTools, UiIssue, UiTarget, checkUiScreen } from '../engine/uiCheck';
import { canvasFor, fitScreen, isScreen } from '../engine/uiAnchors';
import { isInteractive } from '../export/unityUiParts';
import { renderNodeToCanvas } from '../export/rasterExporter';
import { encodeCanvasToFastPngDataUrl } from '../export/fastPngEncoder';
import { useEditorStore } from '../store/editorStore';

export interface UiCheckArgs { nodeIds?: string[]; target?: UiTarget; checks?: UiCheckKind[]; fix?: boolean; picture?: boolean }

const pen = document.createElement('canvas').getContext('2d')!;
const familyOf = (node: SceneNode, project: PredatorProject) => {
  const t = node.text!;
  const token = t.fontTokenRef && project.tokens?.find((k) => k.id === t.fontTokenRef || k.name === t.fontTokenRef);
  return token ? String(token.value) : t.fontFamily;
};
const tools: UiCheckTools = {
  measure: (line, node, project) => {
    const t = node.text!;
    pen.font = `${t.fontWeight} ${t.fontSize}px ${familyOf(node, project)}`;
    if ('letterSpacing' in pen) (pen as any).letterSpacing = `${t.letterSpacing ?? 0}px`;
    return pen.measureText(line).width;
  },
  picture: async (root, project) => {
    const canvas = await renderNodeToCanvas({ ...root, x: 0, y: 0 }, project, 0.5, undefined, { bakeCamera: false });
    return { data: canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height, scale: 0.5 };
  },
};

/** All parts of a screen, hidden ones too */
function inside(id: string, project: PredatorProject): SceneNode[] {
  const n = project.nodes[id];
  return n ? [n, ...n.childIds.flatMap((c) => inside(c, project))] : [];
}

export async function runUiCheck(a: UiCheckArgs) {
  await document.fonts?.ready;
  const project = () => useEditorStore.getState().project;
  if (a.target && !UI_TARGETS.includes(a.target)) throw new Error(`Unknown target "${a.target}". There are ${UI_TARGETS.join(', ')}.`);
  const wrong = a.checks?.find((c) => !UI_CHECKS.includes(c));
  if (wrong) throw new Error(`Unknown check "${wrong}". There are ${UI_CHECKS.join(', ')}.`);
  const { nodes, pages } = project();
  const missing = a.nodeIds?.find((id) => !nodes[id]);
  if (missing) throw new Error(`Node not found: "${missing}"`);
  const ids = a.nodeIds?.length ? [...new Set(a.nodeIds)] : pages.flatMap((p) => p.rootIds).filter((id) => nodes[id] && isScreen(nodes[id]) && inside(id, project()).some((n) => isInteractive(n) || n.type === 'text'));
  if (!ids.length) throw new Error('There is no screen: a frame of at least 600x300 with texts or buttons. Pass nodeIds to check something else.');

  const check = async (id: string) => checkUiScreen(project().nodes[id], project(), tools, { target: a.target, checks: a.checks });
  const found = new Map<string, UiIssue[]>();
  for (const id of ids) found.set(id, await check(id));

  const fixed: string[] = [];
  if (a.fix) {
    const store = useEditorStore.getState();
    store.beginBatch();
    try {
      // One repair can make room for or need the next one, so it goes in rounds.
      const before = new Map(ids.map((id) => [id, count(found.get(id)!)]));
      for (const id of ids) {
        for (let round = 0; round < 4; round++) {
          const patches = new Map<string, Partial<SceneNode>>();
          const done: string[] = [];
          for (const i of found.get(id)!) for (const f of i.fix ?? []) if (!patches.has(f.id)) { patches.set(f.id, f.patch); done.push(`${i.code}: ${project().nodes[f.id].name} ${describe(f.patch)}`); }
          if (!patches.size) break;
          const old = Object.fromEntries([...patches.keys()].map((k) => [k, project().nodes[k]]));
          useEditorStore.getState().patchNodes([...patches].map(([k, patch]) => ({ id: k, patch })));
          const now = await check(id);
          if (count(now) >= before.get(id)!) {
            // Not better than it was: back to what it was
            useEditorStore.getState().patchNodes(Object.entries(old).map(([k, n]) => ({ id: k, patch: Object.fromEntries(Object.keys(patches.get(k)!).map((f) => [f, (n as any)[f]])) as Partial<SceneNode> })));
            break;
          }
          before.set(id, count(now));
          found.set(id, now);
          fixed.push(...done);
        }
      }
    } finally {
      useEditorStore.getState().endBatch();
    }
  }

  const now = project();
  const used = new Set(ids.flatMap((id) => inside(id, now)).filter((n) => n.type === 'text' && n.text).map((n) => familyOf(n, now).split(',')[0].replace(/["']/g, '').trim()));
  const shipped = new Set((now.fonts ?? []).map((f) => f.family));
  const styles = new Set(ids.flatMap((id) => inside(id, now)).map((n) => n.skin?.style).filter(Boolean));
  const notes = [
    ...([...used].some((f) => !shipped.has(f)) ? [`These fonts are not loaded in the project, so Unity shows another one with other widths: ${[...used].filter((f) => !shipped.has(f)).join(', ')}. Use load_font, then check again.`] : []),
    ...(ids.length > 1 && styles.size > 1 ? [`The screens mix ${styles.size} kit styles: ${[...styles].join(', ')}. One game should keep to one.`] : []),
  ];
  const all = ids.flatMap((id) => found.get(id)!);
  const errors = all.filter((i) => i.level === 'error').length;
  return {
    pass: errors === 0,
    errors,
    warnings: all.length - errors,
    screens: ids.map((id) => ({
      nodeId: id, name: now.nodes[id].name, target: a.target ?? (now.nodes[id].height > now.nodes[id].width ? 'phone' : 'desktop'),
      issues: found.get(id)!.map(({ boxes: _b, nodes: list, fix, ...i }, n) => ({
        mark: n + 1, ...i, nodes: list.slice(0, 8), ...(list.length > 8 ? { more: list.length - 8 } : {}), ...(fix && !a.fix ? { canFix: true } : {}),
      })),
    })),
    ...(a.fix ? { fixed } : {}),
    ...(notes.length ? { notes } : {}),
    ...(a.picture !== false ? { base64: encodeCanvasToFastPngDataUrl(await sheet(ids, found, now)).split(',')[1] } : {}),
  };
}

const count = (list: UiIssue[]) => list.reduce((s, i) => s + (i.level === 'error' ? 100 : 1) * i.nodes.length, 0);
const describe = (p: Partial<SceneNode>) =>
  p.text ? (p.text.strokeColor ? `outline ${p.text.strokeColor}, ` : '') + `fontSize ${p.text.fontSize}` : p.fills ? `color ${(p.fills[0] as any).color}` : Object.entries(p).map(([k, v]) => `${k} ${v}`).join(', ');

/** Screens with their findings marked: errors red, warnings yellow. Other displays and closed pages are drawn as they look there. */
async function sheet(ids: string[], found: Map<string, UiIssue[]>, project: PredatorProject): Promise<HTMLCanvasElement> {
  const views: Array<{ label: string; canvas: HTMLCanvasElement }> = [];
  for (const id of [...ids].sort((a, b) => count(found.get(b)!) - count(found.get(a)!))) {
    const root = project.nodes[id];
    const list = found.get(id)!.map((issue, i) => ({ issue, mark: String(i + 1) }));
    const groups = new Map<string, typeof list>([['', []]]);
    for (const x of list) {
      const key = x.issue.display ? `d|${x.issue.display}` : x.issue.page ? `p|${x.issue.page}` : '';
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    for (const [key, marks] of groups) {
      if (views.length >= 9) break;
      let [r, p] = [root, project];
      if (key.startsWith('d|')) {
        const name = key.slice(2);
        const [, w, h] = /([\d.]+):(\d+)/.exec(name)!;
        const aspect = Number(w) / Number(h);
        const size = canvasFor(root, root.height > root.width ? 1 / aspect : aspect);
        ({ root: r, project: p } = fitScreen(root, project, size.width, size.height));
      } else if (key.startsWith('p|')) {
        const nodes = { ...project.nodes };
        for (const n of inside(id, project)) if (n.componentTag === 'tab-page') nodes[n.id] = { ...n, visible: n.name === key.slice(2) };
        p = { ...project, nodes };
      }
      const scale = Math.min(1, 1280 / Math.max(r.width, r.height));
      const canvas = await renderNodeToCanvas({ ...r, x: 0, y: 0 }, p, scale, '#2b3138', { bakeCamera: false });
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const { issue, mark } of [...marks].reverse()) for (const b of issue.boxes) {
        const color = issue.level === 'error' ? '#ff3b4e' : '#ffd23c';
        const [x, y, w, h] = [b.x - 3, b.y - 3, b.width + 6, b.height + 6].map((v) => v * scale);
        Object.assign(ctx, { strokeStyle: color, lineWidth: 2.5, font: 'bold 14px sans-serif', textBaseline: 'middle', textAlign: 'center' });
        ctx.strokeRect(x, y, w, h);
        const tw = 10 + mark.length * 8;
        const [bx, by] = [Math.max(0, Math.min(canvas.width - tw, x - 2)), y < 18 ? Math.min(canvas.height - 18, y + h) : y - 18];
        ctx.fillStyle = color;
        ctx.fillRect(bx, by, tw, 18);
        ctx.fillStyle = '#14161c';
        ctx.fillText(mark, bx + tw / 2, by + 10);
      }
      views.push({ label: `${root.name}${key ? ` - ${key.slice(2)}` : ''}${marks.length || key ? '' : ' - OK'}`, canvas });
    }
  }
  const cols = views.length === 1 ? 1 : views.length < 5 ? 2 : 3;
  const cell = { w: Math.round((cols === 1 ? 1280 : 1800) / cols), h: 0 };
  const rows: Array<typeof views> = [];
  for (let i = 0; i < views.length; i += cols) rows.push(views.slice(i, i + cols));
  const fit = (c: HTMLCanvasElement) => { const k = Math.min(cell.w / c.width, 1000 / c.height); return [c.width * k, c.height * k]; };
  const heights = rows.map((r) => Math.max(...r.map((v) => fit(v.canvas)[1])) + 24);
  const out = document.createElement('canvas');
  out.width = cell.w * cols;
  out.height = Math.round(heights.reduce((s, h) => s + h, 0));
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#14161c';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.font = 'bold 14px sans-serif';
  ctx.textBaseline = 'middle';
  let y = 0;
  rows.forEach((row, i) => {
    row.forEach((v, k) => {
      const [w, h] = fit(v.canvas);
      ctx.fillStyle = '#e8ecf4';
      ctx.fillText(v.label, k * cell.w + 8, y + 12);
      ctx.drawImage(v.canvas, k * cell.w + (cell.w - w) / 2, y + 24, w - 4, h - 4);
    });
    y += heights[i];
  });
  return out;
}
