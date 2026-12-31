/** Looks for what is wrong with a game screen: cut or unreadable text, small buttons, crooked rows, notches, other displays. */
import type { PredatorProject, SceneNode } from '@shared/types/scene';
import { Box, canvasFor, fitScreen, isScreen, resolveAnchors } from './uiAnchors';
import { computeLayoutBoxes, wrapTextLines } from './sceneDrawList';
import { isInteractive } from '../export/unityUiParts';

export const UI_CHECKS = ['text', 'contrast', 'size', 'alignment', 'safe-area', 'displays'] as const;
export type UiCheckKind = (typeof UI_CHECKS)[number];
export const UI_TARGETS = ['desktop', 'phone', 'tv'] as const;
export type UiTarget = (typeof UI_TARGETS)[number];

/** Everything in real units: px on a 1080p display, dp on a phone whose short side is 390 dp. [must, should] */
const LIMITS: Record<UiTarget, { short: number; unit: string; text: [number, number]; press: [number, number]; margin: number }> = {
  desktop: { short: 1080, unit: 'px at 1080p', text: [14, 18], press: [24, 36], margin: 12 },
  phone: { short: 390, unit: 'dp', text: [9, 11], press: [32, 44], margin: 6 },
  tv: { short: 1080, unit: 'px at 1080p', text: [22, 28], press: [32, 48], margin: 54 },
};
const DISPLAYS: Record<UiTarget, Array<[string, number]>> = {
  desktop: [['16:9', 16 / 9], ['16:10', 16 / 10], ['21:9', 21 / 9], ['4:3', 4 / 3]],
  phone: [['16:9 phone', 16 / 9], ['19.5:9 phone', 19.5 / 9], ['tablet 4:3', 4 / 3]],
  tv: [['16:9', 16 / 9]],
};
/** Notch or island, and the line at the bottom, as parts of the long and the short side of a phone */
const NOTCH = { long: 59 / 852, bottomTall: 34 / 852, bottomWide: 21 / 393 };

export interface UiIssue {
  check: UiCheckKind;
  level: 'error' | 'warning';
  code: string;
  message: string;
  nodes: Array<{ id: string; name: string }>;
  /** Only on this display; without it on the screen as designed */
  display?: string;
  /** Tab whose page has to be open to see it */
  page?: string;
  /** Repairs it, for patch_nodes */
  fix?: Array<{ id: string; patch: Partial<SceneNode> }>;
  boxes: Box[];
}
export interface Pixels { data: ArrayLike<number>; width: number; height: number; scale: number }
export interface UiCheckTools {
  /** Width of one line in the real font */
  measure: (line: string, node: SceneNode, project: PredatorProject) => number;
  /** The screen without its texts; leave out to skip the contrast */
  picture?: (root: SceneNode, project: PredatorProject) => Promise<Pixels>;
}
export interface UiCheckOptions { target?: UiTarget; checks?: readonly UiCheckKind[] }

interface Part { node: SceneNode; box: Box; clip: Box; alpha: number; ups: Part[]; index: number; ink?: Box; lines?: string[]; press: boolean; paints: boolean; off: boolean }

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const shared = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(right(a), right(b)) - x, height: Math.min(bottom(a), bottom(b)) - y };
};
const over = (a: Box, b: Box, by = 3) => { const s = shared(a, b); return s.width > by && s.height > by; };
const within = (a: Box, b: Box, slack = 2) => a.x >= b.x - slack && a.y >= b.y - slack && right(a) <= right(b) + slack && bottom(a) <= bottom(b) + slack;
const r1 = (v: number) => Math.round(v * 10) / 10;
/** Part of the height of a button that several lines may take */
const AIR = 0.8;
const isVeil = (n: SceneNode) => n.componentTag === 'cover' || n.componentTag === 'dim';

import { isFxPart, isFxStage } from './uiFxNode';
/** All visible parts in the order they are drawn, with their place on the screen */
function partsOf(root: SceneNode, project: PredatorProject, measure: UiCheckTools['measure']): Part[] {
  const out: Part[] = [];
  const walk = (node: SceneNode, box: Box, clip: Box, alpha: number, ups: Part[]) => {
    const seen = alpha * (node.opacity ?? 1);
    const s = node.skin;
    const shows = (list?: Array<{ enabled: boolean; opacity?: number }>) => Boolean(list?.some((f) => f.enabled && (f.opacity ?? 1) > 0.3));
    const part: Part = {
      node, box, clip, alpha: seen, ups, index: out.length,
      press: isInteractive(node) || node.componentTag === 'slider',
      paints: node.type !== 'text' && node.type !== 'group' && (s ? s.part !== 'text' : node.type === 'image' || shows(node.fills) || shows(node.strokes as any)),
      off: s?.look === 'disabled' || ups.some((u) => u.off),
    };
    if (node.type === 'text' && node.text?.content.trim()) {
      const t = node.text;
      part.lines = linesOf(node, box.width);
      const lh = Math.max(t.fontSize, t.fontSize * (t.lineHeight || 1.25));
      const width = Math.max(...part.lines.map((l) => measure(l, node, project)));
      const height = part.lines.length * lh - (lh - t.fontSize);
      const x = t.textAlign === 'center' ? box.x + (box.width - width) / 2 : t.textAlign === 'right' ? right(box) - width : box.x;
      const y = (t.verticalAlign ?? 'middle') === 'middle' ? box.y + (box.height - height) / 2 : t.verticalAlign === 'bottom' ? bottom(box) - height : box.y;
      part.ink = { x, y, width, height };
    }
    out.push(part);
    const inner = node.clipContent ? shared(clip, box) : clip;
    const places = computeLayoutBoxes({ ...node, width: box.width, height: box.height }, project);
    for (const id of node.childIds) {
      const child = project.nodes[id];
      const p = places[id];
      if (!child?.visible || !p || child.isMask || (child.opacity ?? 1) < 0.02) continue;
      if (child.componentTag === 'check-mark' && s && !s.on) continue;
      if (isFxPart(child) || isFxStage(child)) continue; // only there while an effect plays
      walk(child, { x: box.x + p.x, y: box.y + p.y, width: p.width, height: p.height }, inner, seen, [...ups, part]);
    }
  };
  const whole = { x: 0, y: 0, width: root.width, height: root.height };
  walk(root, whole, whole, 1, []);
  // What is turned lies elsewhere than its box says.
  return out.filter((p) => !p.node.rotation && !p.ups.some((u) => u.node.rotation));
}

function linesOf(node: SceneNode, width: number, fontSize = node.text!.fontSize) {
  const t = node.text!;
  return wrapTextLines(t.uppercase ? t.content.toUpperCase() : t.content, width, fontSize, t.letterSpacing, t.wordWrap !== false, Boolean(node.skin));
}

const linear = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
type Rgb = [number, number, number];
const light = (c: Rgb) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const rgb = (hex?: string): Rgb | undefined => {
  const h = /^#([0-9a-f]{3,8})$/i.exec(hex ?? '')?.[1];
  if (!h) return undefined;
  const f = h.length < 6 ? [...h.slice(0, 3)].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as Rgb;
};
const hexOf = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, k: number) => a.map((v, i) => v + (b[i] - v) * k) as Rgb;

function colorOf(node: SceneNode, project: PredatorProject): { color: Rgb; alpha: number } | undefined {
  const fill = node.fills.find((f) => f.enabled);
  if (!fill) return undefined;
  const token = fill.tokenRef && project.tokens?.find((t) => t.id === fill.tokenRef || t.name === fill.tokenRef);
  const stops = (fill as any).stops ?? (fill as any).gradient?.stops;
  const colors = (fill.type !== 'solid' && Array.isArray(stops) ? stops.map((s: any) => rgb(s.color)) : [rgb(token ? String(token.value) : fill.color)]).filter(Boolean) as Rgb[];
  if (!colors.length) return undefined;
  return { color: [0, 1, 2].map((i) => colors.reduce((a, c) => a + c[i], 0) / colors.length) as Rgb, alpha: fill.opacity ?? 1 };
}

/** The screen on a phone with a notch: what hangs on an edge moves inwards, as PredatorSafeArea does in Unity. */
function insetScreen(root: SceneNode, project: PredatorProject, design: SceneNode, before: PredatorProject, low: { x: number; y: number }, high: { x: number; y: number }): PredatorProject {
  const nodes = { ...project.nodes };
  for (const id of root.childIds) {
    const n = nodes[id];
    const old = before.nodes[id];
    if (!n || !old || isVeil(n)) continue;
    const a = resolveAnchors(old, old, design, design, before);
    const place = (from: number, size: number, s: { min: number; max: number }, l: number, h: number, whole: number) => {
      if (s.min === 0 && s.max === 1) return size >= whole - 2 ? [from, size] : [from + l, size - l - h];
      return [from + (s.min === 0 ? l : s.min === 1 ? -h : 0), size];
    };
    const [x, width] = place(n.x, n.width, a.x, low.x, high.x, root.width);
    const [y, height] = place(n.y, n.height, a.y, low.y, high.y, root.height);
    nodes[id] = { ...n, x, y, width, height };
  }
  return { ...project, nodes };
}

const kindOf = (n: SceneNode) => (n.type === 'text' ? '' : n.skin ? n.skin.part : n.componentTag || (isInteractive(n) ? 'button' : n.type === 'image' ? 'image' : ''));
/** Value that most of them share, within a hair */
function common(values: number[]): { value: number; count: number } {
  let best = { value: values[0], count: 0 };
  for (const v of values) {
    const count = values.filter((w) => Math.abs(w - v) <= 0.75).length;
    if (count > best.count) best = { value: v, count };
  }
  return best;
}

export async function checkUiScreen(root: SceneNode, project: PredatorProject, tools: UiCheckTools, o: UiCheckOptions = {}): Promise<UiIssue[]> {
  const tall = root.height > root.width;
  const target = o.target ?? (tall ? 'phone' : 'desktop');
  const L = LIMITS[target];
  const real = L.short / Math.min(root.width, root.height);
  const wants = (c: UiCheckKind) => !o.checks || o.checks.includes(c);
  const issues: UiIssue[] = [];

  const look = async (scene: PredatorProject, from: SceneNode, only: string | undefined, page: string | undefined) => {
    const parts = partsOf(from, scene, tools.measure);
    const counts = (p: Part) => !only || p.node.id === only || p.ups.some((u) => u.node.id === only);
    const mine = parts.filter(counts);
    const texts = mine.filter((p) => p.ink);
    const press = mine.filter((p) => p.press);
    const say = (i: Omit<UiIssue, 'nodes' | 'boxes' | 'page'>, of: Part[], boxes?: Box[]) =>
      issues.push({ ...i, ...(page ? { page } : {}), nodes: of.map((p) => ({ id: p.node.id, name: p.node.type === 'text' ? `"${short(p.node.text!.content)}"` : p.node.name })), boxes: boxes ?? of.map((p) => p.ink ?? p.box) });
    const fontMin = L.text[0] / real;

    if (wants('text')) {
      const spilled = new Set<Part>();
      for (const p of texts) {
        const ink = p.ink!;
        const t = p.node.text!;
        const wide = ink.width > p.box.width * 1.03 + 2;
        const high = ink.height > p.box.height + 3;
        const holder = [...p.ups].reverse().find((u) => u.paints && !isVeil(u.node));
        const leaves = !within(ink, p.clip, 1) || (holder && holder.node.id !== root.id && !within(ink, holder.box, 1));
        // Inside a button it also needs air: two lines from rim to rim look broken.
        const tight = Boolean(holder?.press) && (ink.width > holder!.box.width - 6 || (p.lines!.length > 1 && ink.height > holder!.box.height * AIR));
        if (!wide && !high && !leaves && !tight) continue;
        if (!leaves && !wide && !tight && p.lines!.length === 1) continue; // one line in a low box is still seen whole
        spilled.add(p);
        const smaller = fits(p, tools.measure, scene, fontMin, holder && holder.node.id !== root.id ? holder.box : p.clip, undefined, holder?.press ? AIR : 1);
        const how = leaves ? (holder && holder.node.id !== root.id ? `runs out of "${holder.node.name}"` : 'is cut off') : tight ? `fills "${holder!.node.name}" from rim to rim` : wide ? 'is wider than its box' : 'is higher than its box';
        say({
          check: 'text', level: leaves ? 'error' : 'warning', code: 'text-overflow',
          message: `Text ${how} (needs ${Math.ceil(ink.width)}x${Math.ceil(ink.height)}, has ${Math.round(p.box.width)}x${Math.round(p.box.height)}). ${smaller ? `Fits with fontSize ${smaller}` : 'Too long even at the smallest readable size'}: or shorten it, or enlarge the box.`,
          ...(smaller ? { fix: [{ id: p.node.id, patch: { text: { ...t, fontSize: smaller } } }] } : {}),
        }, [p]);
      }
      texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
        if (!spilled.has(a) && !spilled.has(b) && over(a.ink!, b.ink!)) say({ check: 'text', level: 'error', code: 'text-overlap', message: 'Two texts lie on each other. Move one or make its box smaller.' }, [a, b]);
      }));
      for (const p of texts) {
        // Something solid drawn later that does not hold the text
        const cover = parts.find((q) => q.index > p.index && q.paints && q.alpha > 0.6 && !isVeil(q.node) && !p.ups.includes(q) && !q.ups.includes(p) && !['link', 'divider'].includes(q.node.skin?.part ?? '') && over(p.ink!, shared(q.box, q.clip), 2) && area(shared(p.ink!, q.box)) > area(p.ink!) * 0.15);
        if (cover) say({ check: 'text', level: 'error', code: 'text-covered', message: `Text is covered by "${cover.node.name}", which is drawn later. Move it, or reorder_nodes.` }, [p]);
      }
      press.forEach((a, i) => press.slice(i + 1).forEach((b) => {
        if (!b.ups.includes(a) && !a.ups.includes(b) && over(shared(a.box, a.clip), shared(b.box, b.clip))) say({ check: 'text', level: 'error', code: 'overlap', message: 'Two controls lie on each other, so the lower one is hard to press.' }, [a, b]);
      }));
    }

    if (wants('size')) {
      for (const p of press) {
        // A slot next to a button only shows what the button is for.
        const shows = p.node.componentTag === 'slot' && mine.some((q) => q.node.componentTag === 'button' && q.ups[q.ups.length - 1] === p.ups[p.ups.length - 1]);
        if (p.off || shows || p.ups.some((u) => u.press)) continue;
        // The knob of a slider sticks out, and is dragged along. Switches are lower than buttons on every phone too.
        const knob = mine.find((q) => q.node.componentTag === 'knob' && q.ups.includes(p));
        const small = Math.min(p.box.width, Math.max(p.box.height, p.node.componentTag === 'slider' && knob ? knob.box.height : 0)) * real;
        if (small >= (['slider', 'toggle', 'checkbox'].includes(p.node.componentTag ?? '') ? L.press[0] : L.press[1]) - 0.5) continue;
        const low = small < L.press[0] - 0.5;
        say({ check: 'size', level: low ? 'error' : 'warning', code: 'small-button', message: `${r1(small)} ${L.unit} at its narrow side; at least ${low ? L.press[0] : L.press[1]} for ${target} = ${Math.ceil((low ? L.press[0] : L.press[1]) / real)} in this design.` }, [p]);
      }
      for (const p of texts) {
        const t = p.node.text!;
        const size = t.fontSize * real;
        if (p.off || size >= L.text[1] - 0.3) continue;
        const low = size < L.text[0] - 0.3;
        const need = Math.ceil((L.text[1] - 0.3) / real);
        const holder = [...p.ups].reverse().find((u) => u.paints && !isVeil(u.node));
        const room = fits(p, tools.measure, scene, need, holder?.box ?? p.clip, need);
        say({
          check: 'size', level: low ? 'error' : 'warning', code: 'small-text', message: `Text is ${r1(size)} ${L.unit}; at least ${low ? L.text[0] : L.text[1]} is readable on ${target} = fontSize ${Math.ceil((low ? L.text[0] : L.text[1]) / real - 0.3)}.${room ? '' : ' Its box has no room for that yet.'}`,
          ...(room ? { fix: [{ id: p.node.id, patch: { text: { ...t, fontSize: need } } }] } : {}),
        }, [p]);
      }
    }

    if (wants('contrast') && tools.picture) {
      const hidden = { ...scene, nodes: { ...scene.nodes } };
      for (const p of parts) if (p.node.type === 'text') hidden.nodes[p.node.id] = { ...p.node, fills: [], text: { ...p.node.text!, content: '' } };
      const pic = await tools.picture(hidden.nodes[from.id], hidden);
      for (const p of texts) {
        if (p.off) continue;
        // Parts that are on give their texts the color of that state.
        const on = [...p.ups].reverse().map((u) => (u.node.skin?.on ? rgb(u.node.states?.on?.textColor) : undefined)).find(Boolean);
        const own = on ? { color: on, alpha: 1 } : colorOf(p.node, scene);
        // What sticks out of its panel is told as an overflow; the color is judged where the text belongs.
        const holder = [...p.ups].reverse().find((u) => u.paints && !isVeil(u.node));
        const s = behind(pic, shared(shared(p.ink!, p.box), holder ? shared(p.clip, holder.box) : p.clip));
        if (!own || !s) continue;
        const t = p.node.text!;
        const shown = t.fontSize * real;
        const big = shown >= 24 || (shown >= 18.5 && t.fontWeight >= 700);
        const [must, should] = big ? [2, 3] : [3, 4.5];
        const a = own.alpha * p.alpha;
        const worst = (c: Rgb, edge?: Rgb) => {
          const all = s.colors.map((bg) => {
            const l = light(mix(bg, c, a));
            const plain = contrast(l, light(bg));
            return edge ? Math.max(plain, contrast(l, light(mix(bg, edge, a)))) : plain;
          }).sort((x, y) => x - y);
          return all[Math.floor(all.length * 0.1)];
        };
        const edge = (t.strokeWidth ?? 0) * real >= 0.7 ? rgb(t.strokeColor) : (t.shadowBlur ?? 0) > 0 && !t.shadowOffsetX ? rgb(t.shadowColor) : undefined;
        const now = worst(own.color, edge);
        if (now >= should - 0.05) continue;
        const [dark, bright]: Rgb[] = [[12, 14, 20], [255, 255, 255]];
        const to = worst(bright) >= worst(dark) ? bright : dark;
        let fix: Partial<SceneNode> | undefined;
        // Over the game itself only an outline helps: a middle gray would pass, but look dull everywhere.
        for (let k = 0.1; k <= 1.001 && !fix && a > 0.9 && !s.open && !on; k += 0.1) if (worst(mix(own.color, to, k), edge) >= should) fix = { fills: [{ id: 'fill', type: 'solid', enabled: true, color: hexOf(mix(own.color, to, k)), opacity: 1 }] };
        if (!fix && a > 0.9 && !on) {
          const rim = light(own.color) > 0.3 ? dark : bright;
          if (worst(own.color, rim) >= should) fix = { text: { ...t, strokeColor: hexOf(rim), strokeWidth: Math.max(1.1 / real, r1(t.fontSize * 0.08)) } };
        }
        const seen = s.open ? ' The game shows through behind it, bright or dark.' : '';
        say({
          check: 'contrast', level: now < must ? 'error' : 'warning', code: 'low-contrast',
          message: `Contrast ${r1(now)}:1, ${should}:1 is needed${big ? ' for large text' : ''}.${seen} ${fix ? (fix.fills ? `Color ${(fix.fills[0] as any).color} is enough` : 'An outline is enough') : a <= 0.9 ? 'Raise its opacity' : 'Put a panel behind it'}.`,
          ...(fix ? { fix: [{ id: p.node.id, patch: fix }] } : {}),
        }, [p]);
      }
    }

    if (wants('alignment')) {
      const rows = new Map<string, Part[]>();
      for (const p of mine) {
        const kind = kindOf(p.node);
        const up = p.ups[p.ups.length - 1];
        if (!up || !kind || up.node.autoLayout?.enabled || ['link', 'divider', 'knob', 'fill', 'text', 'backdrop'].includes(kind) || isVeil(p.node)) continue;
        const key = `${up.node.id}|${kind}`;
        rows.set(key, [...(rows.get(key) ?? []), p]);
      }
      for (const list of rows.values()) {
        if (list.length < 2) continue;
        const used = new Set<Part>();
        for (const [axis, size, other, otherSize] of [['x', 'width', 'y', 'height'], ['y', 'height', 'x', 'width']] as const) {
          for (const p of list) {
            // Neighbors in the same column (or row)
            const line = list.filter((q) => q === p || (Math.abs(q.box[axis] + q.box[size] / 2 - p.box[axis] - p.box[size] / 2) < Math.min(q.box[size], p.box[size]) / 2 && !over(q.box, p.box)));
            if (line.length < 2 || used.has(p)) continue;
            const edges = [(q: Part) => q.box[axis], (q: Part) => q.box[axis] + q.box[size] / 2, (q: Part) => q.box[axis] + q.box[size]];
            const off = edges.map((e) => { const m = common(line.filter((q) => q !== p).map(e)); return { by: e(p) - m.value, count: m.count }; });
            if (off.some((d) => Math.abs(d.by) <= 0.75)) continue;
            const near = off.filter((d) => Math.abs(d.by) <= 4 && (d.count > 1 || line.length === 2)).sort((x, y) => Math.abs(x.by) - Math.abs(y.by))[0];
            if (!near || (line.length === 2 && p !== line[1])) continue;
            used.add(p);
            say({ check: 'alignment', level: 'warning', code: 'crooked', message: `${r1(Math.abs(near.by))} px out of line with its ${axis === 'x' ? 'column' : 'row'}.`, fix: [{ id: p.node.id, patch: { [axis]: r1(p.node[axis] - near.by) } }] }, [p]);
          }
          // Gaps in a row, seen across the other axis
          const seen = new Set<Part>();
          for (const p of list) {
            if (seen.has(p)) continue;
            const row = list.filter((q) => Math.abs(q.box[axis] - p.box[axis]) <= 5 && Math.abs(q.box[size] - p.box[size]) <= 1).sort((u, v) => u.box[other] - v.box[other]);
            row.forEach((q) => seen.add(q));
            if (row.length < 3) continue;
            const gaps = row.slice(1).map((q, i) => q.box[other] - row[i].box[other] - row[i].box[otherSize]);
            const m = common(gaps);
            if (m.count < gaps.length / 2 || m.count === gaps.length || (gaps.length === 2 && m.count < 2 && Math.abs(gaps[0] - gaps[1]) > 6)) continue;
            const odd = gaps.findIndex((g) => Math.abs(g - m.value) > 0.75 && Math.abs(g - m.value) <= 8);
            if (odd < 0) continue;
            let shift = 0;
            const fix = gaps.flatMap((g, i) => {
              if (Math.abs(g - m.value) <= 8) shift += m.value - g;
              return Math.abs(shift) > 0.05 ? [{ id: row[i + 1].node.id, patch: { [other]: r1(row[i + 1].node[other] + shift) } }] : [];
            });
            if (!row.some((q) => used.has(q))) say({ check: 'alignment', level: 'warning', code: 'uneven-gaps', message: `Gaps are not equal: ${gaps.map(r1).join(', ')} px, mostly ${r1(m.value)}.`, fix }, [row[odd], row[odd + 1]]);
          }
        }
        const sized = list.filter((p) => p.press);
        for (const size of ['width', 'height'] as const) {
          const m = common(sized.map((p) => p.box[size]));
          if (sized.length < 3 || m.count < sized.length / 2) continue;
          const odd = sized.filter((p) => { const d = Math.abs(p.box[size] - m.value); return d > 0.75 && d <= 5; });
          if (odd.length) say({ check: 'alignment', level: 'warning', code: 'uneven-size', message: `Almost as ${size === 'width' ? 'wide' : 'high'} as the others (${r1(odd[0].box[size])} instead of ${r1(m.value)}).`, fix: odd.map((p) => ({ id: p.node.id, patch: { [size]: r1(m.value) } })) }, odd);
        }
      }
    }

    if (wants('safe-area')) {
      const whole = { x: 0, y: 0, width: from.width, height: from.height };
      const margin = L.margin / real;
      const inner = { x: margin, y: margin, width: whole.width - 2 * margin, height: whole.height - 2 * margin };
      const done = new Set<Part>();
      for (const p of [...press, ...texts]) {
        if (p.ups.some((u) => done.has(u))) continue;
        const b = p.ink ?? p.box;
        if (!within(b, whole, 1)) { done.add(p); say({ check: 'safe-area', level: 'error', code: 'off-screen', message: 'Reaches over the edge of the screen.' }, [p]); }
        else if (!within(b, inner, 0.5)) { done.add(p); say({ check: 'safe-area', level: 'warning', code: 'near-edge', message: `${r1(Math.min(b.x, b.y, whole.width - right(b), whole.height - bottom(b)))} px from the edge of the screen; ${Math.ceil(margin)} is the least for ${target}.` }, [p]); }
      }
    }
    return parts;
  };

  const base = await look(project, root, undefined, undefined);

  // Pages of tabs that are closed
  for (const p of base) {
    const pages = p.node.childIds.map((id) => project.nodes[id]).filter((n) => n?.componentTag === 'tab-page');
    for (const page of pages) {
      if (page.visible) continue;
      const nodes = { ...project.nodes };
      for (const q of pages) nodes[q.id] = { ...q, visible: q.id === page.id };
      await look({ ...project, nodes }, root, page.id, page.name);
    }
  }

  if ((wants('displays') || (wants('safe-area') && target === 'phone')) && isScreen(root)) {
    const holds = (parts: Part[]) => {
      const out = new Map<string, [Part, Part]>();
      for (const a of parts) for (const b of parts) if (a !== b && b.paints && !isVeil(b.node) && b.box.width < root.width * 0.98 && (a.ink || a.paints) && !a.ups.includes(b) && !b.ups.includes(a) && b.index < a.index && a.ups[a.ups.length - 1] !== undefined && a.ups.length <= 2 && within(a.box, b.box, 1)) out.set(`${a.node.id}|${b.node.id}`, [a, b]);
      return out;
    };
    const joined = holds(base);
    const lies = (parts: Part[]) => {
      const list = parts.filter((p) => (p.press || p.ink) && !p.ups.some((u) => u.press));
      const hit = new Map<string, [Part, Part]>();
      list.forEach((a, i) => list.slice(i + 1).forEach((b) => { if (!a.ups.includes(b) && !b.ups.includes(a) && over(a.ink ?? a.box, b.ink ?? b.box)) hit.set(`${a.node.id}|${b.node.id}`, [a, b]); }));
      return hit;
    };
    const before = lies(base);
    const told = new Set<string>();
    const add = (key: string, i: Omit<UiIssue, 'nodes' | 'boxes'>, of: Part[]) => {
      if (told.has(key)) return;
      told.add(key);
      issues.push({ ...i, nodes: of.map((p) => ({ id: p.node.id, name: p.node.type === 'text' ? `"${short(p.node.text!.content)}"` : p.node.name })), boxes: of.map((p) => p.ink ?? p.box) });
    };
    for (const [name, aspect] of DISPLAYS[target]) {
      const size = canvasFor(root, tall ? 1 / aspect : aspect);
      const seen = fitScreen(root, project, size.width, size.height);
      const whole = { x: 0, y: 0, ...size };
      if (wants('displays') && (Math.abs(size.width - root.width) > 1 || Math.abs(size.height - root.height) > 1)) {
        const parts = partsOf(seen.root, seen.project, tools.measure);
        const by = new Map(parts.map((p) => [p.node.id, p]));
        for (const [key, [a, b]] of lies(parts)) if (!before.has(key)) add(key, { check: 'displays', level: 'error', code: 'collides', display: name, message: 'Lie on each other on this display. Give them other sides with set_anchor.' }, [a, b]);
        for (const [key, [a, b]] of joined) {
          const [p, q] = [by.get(a.node.id), by.get(b.node.id)];
          if (p && q && !within(p.box, q.box, 6)) add(key, { check: 'displays', level: 'error', code: 'drifts', display: name, message: `Leaves "${b.node.name}", on which it lies in the design. Make it a child of it, or give both the same set_anchor.` }, [p]);
        }
        for (const p of parts) if ((p.press || p.ink) && !p.ups.some((u) => u.press) && !within(p.ink ?? p.box, whole, 2)) {
          const old = base.find((q) => q.node.id === p.node.id);
          if (old && within(old.ink ?? old.box, { x: 0, y: 0, width: root.width, height: root.height }, 2)) add(p.node.id, { check: 'displays', level: 'error', code: 'off-screen', display: name, message: 'Reaches over the edge on this display. Correct with set_anchor.' }, [p]);
        }
      }
      if (wants('safe-area') && target === 'phone' && aspect > 2) {
        const low = tall ? { x: 0, y: NOTCH.long * size.height } : { x: NOTCH.long * size.width, y: 0 };
        const high = tall ? { x: 0, y: NOTCH.bottomTall * size.height } : { x: NOTCH.long * size.width, y: NOTCH.bottomWide * size.height };
        const moved = insetScreen(seen.root, seen.project, root, project, low, high);
        const safe = { x: low.x, y: low.y, width: size.width - low.x - high.x, height: size.height - low.y - high.y };
        for (const p of partsOf(seen.root, moved, tools.measure)) if ((p.press || p.ink) && !p.ups.some((u) => u.press || told.has(`notch${u.node.id}`)) && !within(p.ink ?? p.box, safe, 2))
          add(`notch${p.node.id}`, { check: 'safe-area', level: 'warning', code: 'under-notch', display: `${name} with notch`, message: 'Lies under the notch or the line at the bottom, although parts on the edges move away in Unity. Hang it on that edge with set_anchor, or move it inwards.' }, [p]);
      }
    }
  }
  return gather(issues);
}

const area = (b: Box) => Math.max(0, b.width) * Math.max(0, b.height);
const short = (s: string) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > 32 ? `${one.slice(0, 31)}…` : one; };

/** Largest size, not above `most`, at which the text stays in its box and in what holds it */
function fits(p: Part, measure: UiCheckTools['measure'], project: PredatorProject, least: number, holder: Box, most = p.node.text!.fontSize, air = 1): number | undefined {
  const t = p.node.text!;
  const room = Math.min(p.box.width, holder.width - 8);
  for (let size = Math.floor(most); size >= Math.ceil(least - 0.01) && size > 4; size--) {
    const lines = linesOf(p.node, p.box.width, size);
    const lh = Math.max(size, size * (t.lineHeight || 1.25));
    const node = { ...p.node, text: { ...t, fontSize: size } };
    const high = lines.length * lh - (lh - size);
    if (Math.max(...lines.map((l) => measure(l, node, project))) <= room && high <= Math.min(p.box.height + 1, holder.height * (lines.length > 1 ? air : 1))) return size;
  }
  return undefined;
}

/** Colors behind a text. open = nothing is behind it, so the game shows through. */
function behind(pic: Pixels, box: Box): { colors: Rgb[]; open: boolean } | undefined {
  const colors: Rgb[] = [];
  let open = 0;
  let all = 0;
  const step = Math.max(1, Math.sqrt((box.width * box.height * pic.scale ** 2) / 500));
  for (let y = box.y * pic.scale; y < bottom(box) * pic.scale; y += step)
    for (let x = box.x * pic.scale; x < right(box) * pic.scale; x += step) {
      const [px, py] = [Math.round(x), Math.round(y)];
      if (px < 0 || py < 0 || px >= pic.width || py >= pic.height) continue;
      const i = (py * pic.width + px) * 4;
      const a = pic.data[i + 3] / 255;
      const c: Rgb = [pic.data[i], pic.data[i + 1], pic.data[i + 2]];
      all++;
      if (a > 0.97) colors.push(c);
      else {
        if (a < 0.6) open++;
        colors.push(mix([0, 0, 0], c, a), mix([255, 255, 255], c, a));
      }
    }
  return all ? { colors, open: open > all * 0.3 } : undefined;
}

/** The same finding on many parts becomes one entry. */
function gather(issues: UiIssue[]): UiIssue[] {
  const by = new Map<string, UiIssue>();
  for (const i of issues) {
    const single = i.nodes.length === 1;
    const key = single ? [i.code, i.level, i.display, i.page, i.message.replace(/^Contrast [\d.]+/, 'Contrast')].join('|') : `${by.size}|${i.code}`;
    const old = by.get(key);
    if (!old) by.set(key, { ...i, fix: i.fix && [...i.fix] });
    else {
      old.nodes.push(...i.nodes);
      old.boxes.push(...i.boxes);
      if (i.fix) old.fix = [...(old.fix ?? []), ...i.fix];
    }
  }
  return [...by.values()].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error') || UI_CHECKS.indexOf(a.check) - UI_CHECKS.indexOf(b.check));
}
