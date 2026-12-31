/** What the UI effects of a layer (`node.uiFx`) do to it at one moment of the timeline. */
import type { SceneNode, UiFx } from '@shared/types/scene';
import {
  Cooldown, Flavor, Melt, Overlay, Pose, Quad, TransitionWay, cooldownAt, cooldownDemo, countText, coverAt, flavorOf, glowAt, meltAt, revealAt, secondsOf, shineAt, veilOf,
} from './uiFx';

export interface CompiledFx {
  flavor: Flavor;
  /** Middle of the layer at rest, in its parent */
  cx: number;
  cy: number;
  back: Quad[];
  front: Quad[];
  masked: Quad[];
  /** Cooldown: this share of the clock is still dark */
  dark?: number;
  veil?: { way: TransitionWay; color: string; edge: string; soft: number; aa: number; hard: boolean; cover: number };
}
export interface NodeFx {
  drawn: CompiledFx;
  pose?: Pose;
  text?: string;
  melt?: { fx: UiFx; at: Melt };
  cooldown?: Cooldown;
  numbers?: UiFx;
}

/** Layers that only an effect shows: templates of the damage numbers, seconds of a cooldown, the chest before it opens */
export const isFxPart = (n: Pick<SceneNode, 'componentTag'>) => /^(number-(hit|crit|heal|miss)|cooldown-number|chest-closed)$/.test(n.componentTag ?? '');
/** Effects that need a layer of their own, with nothing on it at rest */
export const isFxStage = (n: Pick<SceneNode, 'uiFx'>) => Boolean(n.uiFx?.some((f) => f.kind === 'damage' || f.kind === 'transition'));

export function evaluateUiFx(node: SceneNode, box: { x: number; y: number; width: number; height: number }, time: number, end: number, full: number): NodeFx {
  const out: NodeFx = { drawn: { flavor: flavorOf(node.uiFx![0].style ?? node.skin?.style), cx: box.x + box.width / 2, cy: box.y + box.height / 2, back: [], front: [], masked: [] } };
  const { drawn } = out;
  const put = (o: Overlay) => { drawn.back.push(...o.back); drawn.front.push(...o.front); drawn.masked.push(...o.masked); };
  const [w, h] = [box.width * Math.abs(node.scaleX ?? 1), box.height * Math.abs(node.scaleY ?? 1)];
  // Light only lies on things that are there.
  const reveal = node.uiFx!.find((f) => f.kind === 'reveal');
  const here = !reveal || time >= (reveal.delay ?? 0) + secondsOf(reveal);
  for (const own of node.uiFx!) {
    const fx = own.style ? own : { ...own, style: node.skin?.style };
    if (fx.kind === 'shine' && here) put(shineAt(fx, time, w, h));
    else if (fx.kind === 'glow' && here) put(glowAt(fx, time, w, h));
    else if (fx.kind === 'reveal') {
      const r = revealAt(fx, time, w, h);
      put(r.overlay);
      out.pose = r.pose;
      if (fx.way === 'count' && node.text) out.text = countText(node.text.content, (time - (fx.delay ?? 0)) / secondsOf(fx));
    } else if (fx.kind === 'cooldown') {
      out.cooldown = cooldownAt(fx, cooldownDemo(fx, time), w, h);
      put(out.cooldown.overlay);
      drawn.dark = out.cooldown.left;
    } else if (fx.kind === 'melt') out.melt = { fx, at: meltAt(fx, time, full) };
    else if (fx.kind === 'damage') out.numbers = fx;
    else if (fx.kind === 'transition') drawn.veil = { ...veilOf(fx), cover: coverAt(fx, time, end) };
  }
  return out;
}

/** The part of a bar that was just lost */
export function ghostOf(fill: SceneNode, fx: UiFx): SceneNode {
  const color = fx.color ?? (fill.skin?.style === 'hologram' ? '#eafcff' : '#ffd890');
  return {
    ...fill, id: `${fill.id}_ghost`, name: `${fill.name} Ghost`, componentTag: undefined, uiFx: undefined, childIds: [], effects: [],
    ...(fill.skin ? { skin: { ...fill.skin, color } } : { fills: [{ id: 'fill', type: 'solid', enabled: true, color, opacity: 1 }] }),
  };
}

/** "720 / 1000" with another first number */
export function amountText(text: string, share: number): string {
  const m = /^(\s*)([\d.,]+)(\s*\/.*)$/.exec(text);
  if (!m) return text;
  const mark = /[.,](?=\d{3}(\D|$))/.exec(m[2])?.[0];
  const now = String(Math.max(0, Math.round(Number(m[2].replace(/[.,]/g, '')) * share)));
  return m[1] + (mark ? now.replace(/\B(?=(\d{3})+$)/g, mark) : now) + m[3];
}
