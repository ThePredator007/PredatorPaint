import { ScreenOptions, ScreenPicture, buildScreen } from '../engine/uiScreens';
import { renderNodeToRasterDataUrl } from '../export/rasterExporter';
import { useEditorStore } from '../store/editorStore';
import { KitOptions, KIT_NAMES, WidgetSpec, buildKitSheet, buildWidget, restyleKit } from '../engine/uiKitBuilder';
import { isKitStyle } from '../engine/uiKit';
import type { UiKitStyle } from '../engine/uiKitStyles';

export interface UiKitArgs extends Partial<KitOptions> {
  op?: 'sheet' | 'add' | 'restyle';
  widgets?: WidgetSpec[];
  parentId?: string;
  nodeIds?: string[];
}

export interface UiScreenArgs extends Omit<ScreenOptions, 'content'> {
  name?: string;
  /** Pictures come as the id of a layer, as an absolute path or as a data URL. */
  content?: Record<string, any>;
}

/** Without the empty border, so that a face or an item fills its frame. Nothing if there is none. */
function trimmed(img: HTMLImageElement, width: number, height: number): HTMLCanvasElement | undefined {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0, i = 3; y < height; y++)
    for (let x = 0; x < width; x++, i += 4)
      if (data[i] > 8) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = y;
      }
  if (x1 < 0 || (!x0 && !y0 && x1 === width - 1 && y1 === height - 1)) return undefined;
  const out = document.createElement('canvas');
  Object.assign(out, { width: x1 - x0 + 1, height: y1 - y0 + 1 });
  out.getContext('2d')!.drawImage(canvas, -x0, -y0);
  return out;
}

/** Anything that is drawn in the project, or a file, as a picture for a screen */
async function pictureOf(ref: string): Promise<ScreenPicture> {
  const { project } = useEditorStore.getState();
  const node = project.nodes[ref];
  if (node?.type === 'image' && (node.assetId || node.imageUrl)) return { assetId: node.assetId, imageUrl: node.imageUrl, width: node.width, height: node.height };
  let dataUrl = ref;
  let name = 'Picture';
  let sha256: string | undefined;
  if (node) {
    dataUrl = await renderNodeToRasterDataUrl({ ...node, x: 0, y: 0 }, project, 'png', 2, undefined, { bakeCamera: false });
    name = node.name;
  } else if (!ref.startsWith('data:image/')) {
    if (!/^([a-z]:[\\/]|[\\/])/i.test(ref)) throw new Error(`No picture "${ref.slice(0, 80)}": give the id of a layer or the absolute path of a file.`);
    const file = await window.predatorDesktop!.readImageAsDataUrl(ref);
    ({ dataUrl, sha256 } = file);
    name = file.name ?? name;
  }
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  let width = img.naturalWidth || 256;
  let height = img.naturalHeight || 256;
  const cut = trimmed(img, width, height);
  if (cut) {
    dataUrl = cut.toDataURL('image/png');
    sha256 = undefined;
    ({ width, height } = cut);
  }
  const { assetId } = useEditorStore.getState().upsertImageAsset({ name, mimeType: dataUrl.slice(5, dataUrl.indexOf(';')), dataUrl, sha256 });
  return { assetId, width, height };
}

export async function runUiScreen({ name, content, ...o }: UiScreenArgs) {
  if (!o.style || !isKitStyle(o.style)) throw new Error('style is needed: stone, wood, gothic, hologram, cartoon or modern.');
  buildScreen({ ...o, content: undefined }, 'check'); // an unknown screen stops here, before anything changes
  const c: Record<string, any> = { ...content };
  const resolved = async (it: any) => (it && typeof it.picture === 'string' ? { ...it, picture: await pictureOf(it.picture) } : it);
  const store = useEditorStore.getState();
  const known = new Set(Object.keys(store.project.nodes));
  store.beginBatch();
  try {
    for (const key of ['portrait', 'logo', 'background']) if (typeof c[key] === 'string' && !['scene', 'dim', 'none'].includes(c[key])) c[key] = await pictureOf(c[key]);
    for (const key of ['items', 'equipment']) if (c[key]) c[key] = await Promise.all(c[key].map(resolved));
    const nodes = buildScreen({ ...o, content: c });
    if (name) nodes[0].name = name;
    const pageId = useEditorStore.getState().addPage(nodes[0].name);
    useEditorStore.getState().batchUpsertNodes(nodes, pageId);
    const parts: Record<string, string> = {};
    for (const n of nodes) if (n.componentTag && !known.has(n.id) && !['bar-fill', 'knob', 'check-mark', 'cover', 'dim'].includes(n.componentTag)) parts[n.id.slice(nodes[0].id.length + 1)] = n.name;
    return { screen: o.screen, pageId, nodeId: nodes[0].id, nodes: nodes.length, idPrefix: `${nodes[0].id}_`, parts };
  } finally {
    useEditorStore.getState().endBatch();
  }
}

/** Everything one call does is one undo step. */
export function runUiKit(a: UiKitArgs) {
  const store = useEditorStore.getState();
  const op = a.op ?? (a.widgets?.length ? 'add' : a.nodeIds?.length ? 'restyle' : 'sheet');
  const { nodes, pages, activePageId } = store.project;
  if (a.style && !isKitStyle(a.style)) throw new Error(`Unknown style "${a.style}". There are stone, wood, gothic, hologram, cartoon and modern.`);
  if (op === 'restyle') {
    if (!a.nodeIds?.length) throw new Error('restyle needs nodeIds: screens or widgets made with create_ui_kit.');
    const missing = a.nodeIds.find((id) => !nodes[id]);
    if (missing) throw new Error(`Node not found: "${missing}"`);
    const patches = restyleKit(a.nodeIds, { ...(a.style ? { style: a.style } : {}), ...(a.accent !== undefined ? { accent: a.accent } : {}), titleFont: a.titleFont, bodyFont: a.bodyFont }, store.project);
    if (!patches.length) throw new Error('These nodes have no UI kit parts.');
    store.patchNodes(patches);
    return { op, restyled: patches.length, nodeId: a.nodeIds[0] };
  }
  if (!a.style) throw new Error('style is needed: stone, wood, gothic, hologram, cartoon or modern.');
  const o: KitOptions = { style: a.style as UiKitStyle, accent: a.accent, titleFont: a.titleFont, bodyFont: a.bodyFont };
  if (op === 'sheet') {
    const items = buildKitSheet(o);
    store.beginBatch();
    try {
      const pageId = store.addPage(`UI Kit ${KIT_NAMES[o.style]}`);
      useEditorStore.getState().batchUpsertNodes(items, pageId);
      return { op, pageId, nodeId: items[0].id, nodes: items.length };
    } finally {
      useEditorStore.getState().endBatch();
    }
  }
  if (!a.widgets?.length) throw new Error('add needs widgets.');
  const page = pages.find((p) => p.id === activePageId) ?? pages[0];
  const parentId = a.parentId ?? page?.rootIds.find((id) => nodes[id]?.type === 'frame') ?? null;
  if (a.parentId && !nodes[a.parentId]) throw new Error(`Parent not found: "${a.parentId}"`);
  const taken = a.widgets.find((w) => w.id && nodes[w.id]);
  if (taken) throw new Error(`There is already a node "${taken.id}". Leave id out or take another one.`);
  const made = a.widgets.map((w) => buildWidget(w, o, parentId));
  store.batchUpsertNodes(made.flat());
  return {
    op, parentId, nodeId: parentId ?? made[0][0].id,
    widgets: made.map(([root, ...inside], i) => ({ part: a.widgets![i].part, id: root.id, x: root.x, y: root.y, width: root.width, height: root.height, texts: inside.filter((n) => n.type === 'text').map((n) => n.id) })),
  };
}
