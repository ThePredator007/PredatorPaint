import type { FillLayer, PredatorProject, SceneNode, StateOverride } from '@shared/types/scene';
import type { Box } from '../engine/uiAnchors';
import { skinReach, skinSlice } from '../engine/uiKit';

/** Wears a picture of the UI kit; on a text or a checkbox row the skin is only a note */
export const hasSkin = (n: Pick<SceneNode, 'skin'>) => Boolean(n.skin && n.skin.part !== 'text');

/** What a node becomes in uGUI beyond its box: looks of a button, the moving part of a bar, room for a glow. */

const WIDGETS = ['button', 'slot', 'tab', 'toggle', 'checkbox'];
export const isInteractive = (n: SceneNode) => WIDGETS.includes(n.componentTag ?? '') || Object.keys(n.states ?? {}).length > 0 || Boolean(n.navigateToFrameId);

/** Hex with the opacity in it, as Unity reads it. */
export function unityColor(color: string | undefined, opacity = 1): string {
  const c = (color ?? '#ffffff').trim();
  const rgba = c.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i);
  const two = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  let hex = c;
  let alpha = opacity;
  if (rgba) {
    hex = `#${two(+rgba[1])}${two(+rgba[2])}${two(+rgba[3])}`;
    if (rgba[4]) alpha *= rgba[5] ? +rgba[4] / 100 : +rgba[4];
  } else if (/^#[0-9a-f]{3,4}$/i.test(c)) {
    hex = `#${[...c.slice(1)].map((d) => d + d).join('')}`;
  }
  if (hex.length === 9) {
    alpha *= parseInt(hex.slice(7), 16) / 255;
    hex = hex.slice(0, 7);
  }
  return alpha >= 0.999 ? hex : hex + two(alpha * 255);
}

/** Pixels a glow, a shadow or an outer stroke reaches past the box. */
export function bleedOf(looks: Array<Pick<SceneNode, 'effects' | 'strokes' | 'skin'>>): number {
  let reach = 0;
  for (const { effects, strokes, skin } of looks) {
    if (skin) reach = Math.max(reach, skinReach(skin));
    for (const e of effects) {
      if (!e.enabled) continue;
      if (e.type === 'outer-glow') reach = Math.max(reach, e.blur * 1.3);
      if (e.type === 'drop-shadow') reach = Math.max(reach, e.blur * 1.3 + Math.max(Math.abs(e.x ?? 0), Math.abs(e.y ?? 8)));
      if (e.type === 'layer-blur') reach = Math.max(reach, e.blur * 2);
    }
    for (const s of strokes) if (s.enabled) reach = Math.max(reach, s.align === 'outside' ? s.width : s.align === 'center' ? s.width / 2 : 0);
  }
  return Math.ceil(reach);
}

/** Borders that keep corners round when a box gets longer. */
export function autoSlice(node: SceneNode, box: { width: number; height: number }) {
  if (node.nineSlice?.enabled) return node.nineSlice;
  if (node.skin?.part === 'backdrop') return undefined;
  if (hasSkin(node)) return skinSlice(node.skin!, box.width, box.height);
  if (node.type !== 'frame' && node.type !== 'rectangle') return undefined;
  const radius = Array.isArray(node.cornerRadius) ? Math.max(...node.cornerRadius) : node.cornerRadius;
  const b = Math.ceil(Math.min(radius, box.width / 2, box.height / 2) + Math.max(0, ...node.strokes.filter((s) => s.enabled).map((s) => s.width)));
  const side = (size: number) => Math.min(b, Math.max(0, Math.floor(size / 2) - 1));
  return { top: side(box.height), bottom: side(box.height), left: side(box.width), right: side(box.width) };
}

export function stateNode(node: SceneNode, o: StateOverride | undefined): SceneNode {
  return o ? { ...node, fills: o.fills ?? node.fills, strokes: o.strokes ?? node.strokes, effects: o.effects ?? node.effects, ...(node.skin ? { skin: { ...node.skin, ...o.skin } } : {}) } : node;
}
export const changesPicture = (o: StateOverride) => Boolean(o.fills || o.strokes || o.effects || o.skin);

export function looksOf(node: SceneNode) {
  const states = { ...node.states };
  if (Object.keys(states).length && !states.disabled) states.disabled = { opacity: 0.45 };
  return Object.entries(states).filter(([, o]) => o).map(([state, o]) => ({ state, o: o as StateOverride }));
}

export interface BarPlan {
  /** Undefined = the bar is one shape: its track, filling and frame are taken from that shape */
  fillId?: string;
  labelId?: string;
  vertical: boolean;
  clip: boolean;
  value: number;
  before: number;
  after: number;
  /** Shortest filling that still fits into round ends */
  least: number;
}

export const isBar = (n: SceneNode) => ['progress-bar', 'bar', 'health-bar', 'mana-bar', 'xp-bar', 'slider'].includes(n.componentTag ?? '');

export function planBar(node: SceneNode, box: Box, boxes: Record<string, Box>, project: PredatorProject): BarPlan {
  const kids = node.childIds.map((id) => project.nodes[id]).filter((c) => c && c.visible && boxes[c.id]);
  const shapes = kids.filter((c) => c.type !== 'text' && c.type !== 'group');
  const fill = shapes.find((c) => ['bar-fill', 'fill'].includes(c.componentTag ?? '')) ?? shapes.find((c) => /fill|dolu|doluluk/i.test(c.name));
  const label = kids.find((c) => c.type === 'text' && /^\s*[\d.,]+\s*\/\s*[\d.,]+\s*$/.test(c.text?.content ?? ''));
  const shape = fill ?? node;
  // Pictures and round globes are uncovered, plain bars get longer and keep their round ends.
  // So are fillings with a grain, which would be squeezed.
  const clip = (hasSkin(shape) && !['cartoon', 'modern'].includes(shape.skin!.style)) || !['frame', 'rectangle'].includes(shape.type) || shape.fills.some((f) => f.enabled && (f.type as string).includes('image'));
  const vertical = shape.type === 'ellipse' ? box.height >= box.width * 0.8 : box.height > box.width;
  const plan: BarPlan = { fillId: fill?.id, labelId: label?.id, vertical, clip, value: 1, before: 0, after: 0, least: 0 };
  const thick = fill ? Math.min(boxes[fill.id].width, boxes[fill.id].height) : Math.min(box.width, box.height);
  if (!clip) plan.least = Math.min(thick, 2 * (Array.isArray(shape.cornerRadius) ? Math.max(...shape.cornerRadius) : shape.cornerRadius));
  if (!clip && hasSkin(shape)) plan.least = thick;
  if (!fill) return plan;
  const b = boxes[fill.id];
  const whole = vertical ? box.height : box.width;
  const size = vertical ? b.height : b.width;
  plan.before = vertical ? box.height - b.y - b.height : b.x;
  // Drawn partly full: the free part ends as far from the edge as the filling begins.
  const room = whole - 2 * plan.before;
  const full = plan.before >= 0 && plan.before <= whole * 0.2 && room > size ? room : size;
  plan.value = Math.round(Math.min(1, size / full) * 1000) / 1000;
  plan.after = whole - plan.before - full;
  return plan;
}

const dark = (f: FillLayer): FillLayer => ({ ...f, type: 'solid', color: '#0a0d14', opacity: 0.8, stops: undefined });

/** Track, filling and frame out of a bar that was drawn as one shape. */
export function splitBar(node: SceneNode, clip = false): { track: SceneNode; fill: SceneNode; frame?: SceneNode } {
  const first = node.fills.find((f) => f.enabled);
  const strokes = node.strokes.some((s) => s.enabled && s.width > 0);
  return {
    // A shadow belongs to the whole bar, a glow to the filling. Uncovering would cut that glow along a line.
    track: { ...node, fills: first ? [dark(first)] : [], strokes: [], effects: node.effects.filter((e) => clip || e.type === 'drop-shadow') },
    fill: { ...node, strokes: [], effects: node.effects.filter((e) => !['drop-shadow', ...(clip ? ['outer-glow'] : [])].includes(e.type)) },
    frame: strokes ? { ...node, fills: [], effects: [] } : undefined,
  };
}
