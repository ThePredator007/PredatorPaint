/** Puts effects on the layers of a screen, one by one or all that a kit screen can use. */
import type { FillLayer, SceneNode, TextStyleConfig, UiFx, UiFxKind } from '@shared/types/scene';
import { isBar } from '../export/unityUiParts';
import { DAMAGE_KINDS, DamageKind, REVEAL_WAYS, TRANSITION_WAYS, UI_FX } from './uiFx';
import { isFxPart } from './uiFxNode';
import { BAR_COLORS, RARITY, isKitStyle, styleOf } from './uiKit';
import { Item, textLook } from './uiKitBuilder';
import type { UiKitStyle } from './uiKitStyles';

type Nodes = Record<string, SceneNode>;
export interface FxRequest extends Omit<UiFx, 'kind' | 'fromX' | 'fromY'> {
  kind: UiFxKind;
  nodeId: string;
  /** reveal, way fly: the layer it flies out of */
  fromNodeId?: string;
  /** damage: middle of the numbers in that layer */
  x?: number;
  y?: number;
  /** damage: height of a normal number */
  size?: number;
}
export interface FxPlan { nodes: Item[]; patches: Array<{ id: string; patch: Partial<SceneNode> }>; hosts: Record<string, string> }

export const NUMBER_TEXT: Record<DamageKind, string> = { hit: '148', crit: '412!', heal: '+50', miss: 'ISKA' };
const paint = (...colors: string[]): FillLayer[] => [colors.length > 1
  ? { id: 'fill', type: 'linear-gradient', enabled: true, opacity: 1, angle: 180, stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color, opacity: 1 })) } as FillLayer
  : { id: 'fill', type: 'solid', enabled: true, color: colors[0], opacity: 1 }];
const NUMBER_LOOK: Record<DamageKind, { size: number; fills: FillLayer[] }> = {
  hit: { size: 1, fills: paint('#ffffff', '#ffe9b4') }, crit: { size: 1.7, fills: paint('#fff7b0', '#ff7a14') }, heal: { size: 1.05, fills: paint('#eaffd8', '#48dc60') }, miss: { size: 0.75, fills: paint('#cdd6e2') },
};
export function numberText(kind: DamageKind, style: UiKitStyle, size: number, titleFont?: string): { fills: FillLayer[]; text: TextStyleConfig } {
  const px = Math.round(size * NUMBER_LOOK[kind].size);
  const l = textLook('title', px, { style, titleFont }).text;
  return {
    fills: NUMBER_LOOK[kind].fills,
    text: {
      content: NUMBER_TEXT[kind], letterSpacing: 0, lineHeight: 1.25, textAlign: 'center', verticalAlign: 'middle', wordWrap: false, ...l, fontWeight: Math.max(700, l.fontWeight ?? 700),
      strokeColor: styleOf({ style }).text.outline || '#0b0f16', strokeWidth: Math.max(1.5, Math.min(4, px * 0.075)), shadowColor: '#000000aa', shadowBlur: 3, shadowOffsetX: 0, shadowOffsetY: 2,
    } as TextStyleConfig,
  };
}

const absolute = (nodes: Nodes, id: string) => {
  let [x, y] = [0, 0];
  for (let n: SceneNode | undefined = nodes[id]; n?.parentId; n = nodes[n.parentId]) { x += n.x; y += n.y; }
  return { x, y };
};
export function inside(nodes: Nodes, id: string, closed = false): SceneNode[] {
  const n = nodes[id];
  return !n || (!closed && n.visible === false && n.componentTag !== 'tab-page') ? [] : [n, ...n.childIds.flatMap((c) => inside(nodes, c, closed))];
}
export function styleAround(nodes: Nodes, id: string): UiKitStyle | undefined {
  const kit = (n?: SceneNode) => (n?.skin && isKitStyle(n.skin.style) ? n.skin.style : undefined);
  for (let n: SceneNode | undefined = nodes[id]; n; n = n.parentId ? nodes[n.parentId] : undefined) if (kit(n)) return kit(n);
  let top = nodes[id];
  while (top?.parentId && nodes[top.parentId]) top = nodes[top.parentId];
  return top && kit(inside(nodes, top.id).find((n) => kit(n)));
}

export function planUiFx(requests: FxRequest[], nodes: Nodes, usual?: string): FxPlan {
  const plan: FxPlan = { nodes: [], patches: [], hosts: {} };
  const given = new Map<string, UiFx[]>();
  const made = new Set<string>();
  const freeId = (want: string) => { let id = want; for (let i = 2; nodes[id] || made.has(id); i++) id = `${want}${i}`; made.add(id); return id; };
  requests.forEach((r, i) => {
    const { nodeId, fromNodeId, x, y, size, kind, ...rest } = r;
    const at = `effects[${i}] (${kind})`;
    const node = nodes[nodeId];
    if (!node) throw new Error(`${at}: no layer "${nodeId}".`);
    if (!UI_FX.includes(kind)) throw new Error(`Unknown effect "${kind}". There are ${UI_FX.join(', ')}.`);
    const style = (rest.style ?? styleAround(nodes, nodeId) ?? usual ?? 'stone') as UiKitStyle;
    if (!isKitStyle(style)) throw new Error(`${at}: unknown style "${style}".`);
    const ways: readonly string[] = kind === 'reveal' ? REVEAL_WAYS : kind === 'transition' ? TRANSITION_WAYS : [];
    if (rest.way && !ways.includes(rest.way)) throw new Error(`${at}: way "${rest.way}" is not known here.${ways.length ? ` There are ${ways.join(', ')}.` : ''}`);
    const fx: UiFx = { kind, ...Object.fromEntries(Object.entries(rest).filter(([k, v]) => v !== undefined && k !== 'style')) };
    // A part of the kit carries its style, so another style later changes the effect too.
    if (!node.skin) fx.style = style;

    if (kind === 'damage' || kind === 'transition') {
      const old = node.uiFx?.some((f) => f.kind === kind) ? node : node.childIds.map((c) => nodes[c]).find((c) => c?.uiFx?.some((f) => f.kind === kind));
      if (old) {
        plan.patches.push({ id: old.id, patch: { uiFx: [fx], ...(kind === 'damage' && x !== undefined ? { x: x - old.width / 2 } : {}), ...(kind === 'damage' && y !== undefined ? { y: y - old.height / 2 } : {}) } });
        plan.hosts[kind] = old.id;
        return;
      }
      if (node.type !== 'frame' && node.type !== 'group') throw new Error(`${at}: "${node.name}" cannot hold it. Give a frame, such as the screen itself.`);
      const id = freeId(`${nodeId}_${kind === 'damage' ? 'numbers' : 'transition'}`);
      delete fx.style;
      plan.hosts[kind] = id;
      const host: Item = { id, name: kind === 'damage' ? 'Damage Numbers' : 'Transition', type: 'frame', parentId: nodeId, x: 0, y: 0, width: node.width, height: node.height, fills: [], strokes: [], effects: [], clipContent: false, skin: { style, part: 'text' }, uiFx: [fx] };
      plan.nodes.push(host);
      if (kind === 'transition') { host.anchor = { horizontal: 'stretch', vertical: 'stretch' }; return; }
      const px = size ?? (node.height > node.width ? 34 : 32);
      Object.assign(host, { width: px * 8, height: px * 5, x: (x ?? node.width / 2) - px * 4, y: (y ?? node.height * 0.5) - px * 2.5, anchor: { horizontal: 'center', vertical: 'middle' } });
      for (const k of DAMAGE_KINDS) {
        const l = numberText(k, style, px);
        const h = Math.round(l.text.fontSize * 1.3);
        plan.nodes.push({ id: freeId(`${id}_${k}`), name: `Number ${k}`, type: 'text', parentId: id, x: 0, y: px * 2.5 - h / 2, width: px * 8, height: h, strokes: [], effects: [], componentTag: `number-${k}`, skin: { style, part: 'text', role: 'title' }, ...l });
      }
      return;
    }

    if (isFxPart(node)) throw new Error(`${at}: "${node.name}" belongs to another effect.`);
    if (kind === 'shine' && node.type === 'text') throw new Error(`${at}: light runs over buttons, panels and pictures, not over a text alone.`);
    if (kind === 'glow' && !fx.color && node.skin?.part === 'slot' && node.skin.color) fx.color = node.skin.color;
    if (kind === 'melt') {
      if (!isBar(node) || !node.childIds.some((c) => ['bar-fill', 'fill'].includes(nodes[c]?.componentTag ?? '') || /fill|dolu/i.test(nodes[c]?.name ?? ''))) throw new Error(`${at}: "${node.name}" is no bar with a filling of its own (componentTag "bar", child "bar-fill"). Bars of create_ui_kit are.`);
    }
    if (kind === 'reveal') {
      if (node.componentTag === 'tab' || node.componentTag === 'tab-page' || node.componentTag === 'knob' || !node.parentId) throw new Error(`${at}: "${node.name}" cannot come in alone. Reveal the window or the layer that holds it.`);
      if (fx.way === 'count' && !(node.type === 'text' && /\d/.test(node.text?.content ?? ''))) throw new Error(`${at}: count needs a text with a number.`);
      if (fx.way === 'chest' && !node.childIds.some((c) => nodes[c]?.componentTag === 'chest-open')) throw new Error(`${at}: chest needs a layer with two children: componentTag "chest-closed" and "chest-open". The screen "reward" has one.`);
      if (fx.way === 'fly') {
        const from = fromNodeId && nodes[fromNodeId];
        if (!from) throw new Error(`${at}: fly needs fromNodeId.`);
        const [a, b] = [absolute(nodes, from.id), absolute(nodes, nodeId)];
        fx.fromX = Math.round(a.x + from.width / 2 - b.x - node.width / 2);
        fx.fromY = Math.round(a.y + from.height / 2 - b.y - node.height / 2);
      }
    }
    if (kind === 'cooldown' && !node.childIds.some((c) => nodes[c]?.componentTag === 'cooldown-number')) {
      const px = Math.round(node.height * 0.4);
      const l = textLook('value', px, { style });
      plan.nodes.push({ id: freeId(`${nodeId}_seconds`), name: 'Seconds', type: 'text', parentId: nodeId, x: 0, y: (node.height - px * 1.3) / 2, width: node.width, height: px * 1.3, strokes: [], effects: [], componentTag: 'cooldown-number', skin: { style, part: 'text', role: 'value' }, fills: l.fills, text: { content: '5', letterSpacing: 0, lineHeight: 1.25, textAlign: 'center', verticalAlign: 'middle', wordWrap: false, ...l.text } as TextStyleConfig });
    }
    const list = given.get(nodeId) ?? node.uiFx ?? [];
    given.set(nodeId, [...list.filter((f) => f.kind !== kind), fx]);
  });
  for (const [id, uiFx] of given) plan.patches.push({ id, patch: { uiFx } });
  return plan;
}

/** What a good game would do with this screen: one thing shines, rare things glow, bars melt, results come in one after the other. */
export function autoUiFx(rootId: string, nodes: Nodes): FxRequest[] {
  const out: FxRequest[] = [];
  const all = inside(nodes, rootId);
  const root = nodes[rootId];
  const kids = (n: SceneNode) => n.childIds.map((c) => nodes[c]).filter(Boolean);
  const by = (part: string) => all.filter((n) => n.skin?.part === part);
  const names = (re: RegExp) => all.filter((n) => re.test(n.name));
  const add = (kind: UiFxKind, n: SceneNode | undefined, more: Partial<FxRequest> = {}) => { if (n) out.push({ kind, nodeId: n.id, ...more }); };
  const buttons = by('button').filter((n) => n.skin!.look !== 'disabled');
  const main = buttons.find((n) => !n.skin!.second);
  const chest = all.find((n) => kids(n).some((c) => c.componentTag === 'chest-open'));
  const stars = names(/^Star On$/);
  const slots = all.filter((n) => n.componentTag === 'slot');
  const ready = slots.filter((n) => kids(n).some((c) => c.name === 'Key'));
  const rare = slots.filter((n) => !ready.includes(n) && [RARITY.rare, RARITY.epic, RARITY.legendary].includes(n.skin?.color as any));
  const strength = (n: SceneNode) => (n.skin?.color === RARITY.legendary ? 1 : n.skin?.color === RARITY.epic ? 0.7 : 0.45);

  add('shine', main, { delay: 0.6 });
  // When everything glows, nothing is special.
  rare.sort((a, b) => strength(b) - strength(a)).slice(0, 5).forEach((n, i) => add('glow', n, { strength: strength(n), delay: i * 0.3 }));

  if (chest) {
    add('reveal', chest, { way: 'chest', delay: 0.7, strength: 1 });
    const gifts = names(/^Gift$/);
    gifts.forEach((n, i) => {
      const best = kids(n).some((c) => c.skin?.color === RARITY.legendary);
      add('reveal', n, { way: 'fly', delay: 1.75 + i * 0.32, fromNodeId: chest.id, strength: best ? 1 : 0.45 });
    });
    const after = 1.9 + gifts.length * 0.32;
    names(/^Reward Title$/).forEach((n) => add('reveal', n, { way: 'stamp', delay: 1.75 }));
    buttons.forEach((n, i) => add('reveal', n, { way: 'rise', delay: after + 0.4 + i * 0.12 }));
  } else if (names(/^Result Title$/).length) {
    let t = 0.5;
    stars.forEach((n, i) => add('reveal', n, { way: 'stamp', delay: t + i * 0.3, strength: 0.7 }));
    t += stars.length * 0.3;
    names(/^Result Title$/).forEach((n) => add('reveal', n, { way: 'stamp', delay: t }));
    names(/^Subtitle$/).forEach((n) => add('reveal', n, { way: 'rise', delay: t + 0.25 }));
    t += 0.5;
    names(/^Stat Value$/).filter((n) => /\d/.test(n.text?.content ?? '')).forEach((n, i) => add('reveal', n, { way: 'count', delay: t + i * 0.25 }));
    t += 0.7;
    slots.forEach((n, i) => add('reveal', n, { way: 'pop', delay: t + i * 0.18, strength: n.skin?.color ? 0.6 : 0.35 }));
    t += slots.length * 0.18 + 0.2;
    buttons.forEach((n, i) => add('reveal', n, { way: 'rise', delay: t + i * 0.12 }));
  } else {
    const window = by('panel').find((n) => n.parentId === rootId && !ready.length);
    if (window) add('reveal', window, { way: 'pop', delay: 0.35 });
    else if (!ready.length) buttons.slice(0, 7).forEach((n, i) => add('reveal', n, { way: 'rise', delay: 0.4 + i * 0.09 }));
  }

  const health = all.filter((n) => isBar(n) && n.componentTag !== 'slider' && (kids(n).some((c) => c.skin?.color === BAR_COLORS.health) || /health|boss/i.test(n.name)) && kids(n).some((c) => c.componentTag === 'bar-fill'));
  health.forEach((n, i) => add('melt', n, { delay: i * 0.45 }));
  // Different times, so that the clocks can be told apart
  ready.forEach((n, i) => add('cooldown', n, { seconds: [5, 12, 8, 20, 3, 30][i % 6], delay: 0.2 + i * 0.25 }));
  if (ready.length && health.length && (root.type === 'frame' || root.type === 'group')) add('damage', root, { delay: 0.3 });
  if (!root.parentId && root.type === 'frame') add('transition', root);
  return out;
}
