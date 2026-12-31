/**
 * Lays the pictures of render_scene.py on the timeline: every shot is a group that is visible for its time, with layers that move at
 * different speeds, lights that blink, people that act and weather that falls. Everything is plain keyframes, so exports show the same.
 */
import type { NodeKeyframe, StoryShot } from '../../shared/types/scene';

export interface RidePoint {
  t: number;
  /** Middle of the thing, as parts of the picture from the top left */
  x: number;
  y: number;
  scale: number;
}

export interface StoryLayer {
  layer: string;
  file: string;
  blend: 'normal' | 'plus-lighter';
  /** 1 = as far as what matters, more = nearer */
  near?: number;
  path?: RidePoint[];
  light?: string;
  blink?: 'siren' | 'flash' | 'flicker';
  /** Opacity at the end of the shot, for the light of something that leaves */
  fade?: number;
  sheet?: { columns: number; count: number; box: [number, number, number, number]; fps: number; loop: boolean };
  /** Falls or drifts by [x, y] px in this many seconds and then starts again without a visible jump */
  drift?: { by: [number, number]; seconds: number; size: [number, number] };
}

export interface StoryShotPlan {
  name: string;
  seconds: number;
  layers: StoryLayer[];
  cameraMove?: string | { type: string; amount?: number };
  shake?: number;
  subtitle?: string;
  speaker?: string;
  transition?: 'cut' | 'fade' | 'black';
}

export interface LaidLayer {
  layer: StoryLayer;
  box: { x: number; y: number; width: number; height: number };
  keyframes: NodeKeyframe[];
}

export interface LaidShot {
  name: string;
  start: number;
  end: number;
  group: NodeKeyframe[];
  layers: LaidLayer[];
  shot: Omit<StoryShot, 'id'>;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const round = (v: number, d = 3) => Number(v.toFixed(d));

/** The camera move at t (0 to 1): how much larger the picture is, and by how many px it shifts, for a layer at depth 1. */
export function cameraMoveAt(move: StoryShotPlan['cameraMove'], t: number, width: number, height: number) {
  const { type, amount = 0.06 } = typeof move === 'object' ? move : { type: move ?? 'push-in' };
  const s = t - 0.5;
  switch (type) {
    case 'push-in': return { zoom: 1 + amount * t, x: 0, y: 0 };
    case 'pull-out': return { zoom: 1 + amount * (1 - t), x: 0, y: 0 };
    // The picture shifts against the camera.
    case 'left': return { zoom: 1, x: s * amount * width, y: 0 };
    case 'right': return { zoom: 1, x: -s * amount * width, y: 0 };
    case 'up': return { zoom: 1, x: 0, y: s * amount * height };
    case 'down': return { zoom: 1, x: 0, y: -s * amount * height };
    default: return { zoom: 1, x: 0, y: 0 };
  }
}

export const depthOf = (l: StoryLayer) => (l.layer === 'sky' ? 0.35 : l.drift ? 0 : Math.max(0.35, Math.min(2, l.near ?? 1)));

/** Where a path is at t. */
function onPath(path: RidePoint[], t: number): RidePoint {
  const i = path.findIndex((p) => p.t >= t);
  if (i <= 0) return i === 0 ? path[0] : path[path.length - 1];
  const [a, b] = [path[i - 1], path[i]];
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return { t, x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), scale: mix(a.scale, b.scale, k) };
}

/** Brightness of a blinking light: [seconds, value] over one period. */
const PULSE = {
  siren: { period: 0.9, points: [[0, 0.1], [0.12, 1], [0.24, 0.9], [0.42, 0.1]] },
  flash: { period: 1.1, points: [[0, 0.05], [0.04, 1], [0.12, 1], [0.16, 0.05], [0.26, 0.05], [0.3, 1], [0.38, 1], [0.42, 0.05]] },
} as const;

export function layOutShots(plans: StoryShotPlan[], o: { width: number; height: number; renderWidth: number; renderHeight: number; fps: number; start: number; laterShots?: boolean }): LaidShot[] {
  const { width: W, height: H, fps } = o;
  const k = W / o.renderWidth;
  const out: LaidShot[] = [];
  let start = o.start;
  plans.forEach((plan, n) => {
    const frames = Math.max(2, Math.round(plan.seconds * fps));
    const end = start + frames;
    const next = plans[n + 1]?.transition;
    const over = Math.min(Math.round(0.6 * fps), Math.floor(frames / 2));
    // While the next shot fades in over it, this one goes on moving behind it.
    const gone = next === 'fade' ? end + over : end;
    const last = n === plans.length - 1 && !o.laterShots;

    const group: NodeKeyframe[] = [];
    const show = (frame: number, opacity: number) => group.push({ frame, opacity, x: 0, y: 0, easing: 'linear' });
    if (plan.transition === 'fade' || plan.transition === 'black') show(start, 0), show(start + over, 1);
    else {
      if (start > 0) show(start - 1, 0);
      show(start, 1);
    }
    if (next === 'black') show(end - over, 1), show(end, 0);
    else if (!last) show(gone - 1, 1), show(gone, 0);
    if (plan.shake) {
      const lit = [...group];
      const opacityAt = (f: number) => {
        const i = lit.findIndex((g) => g.frame >= f);
        if (i <= 0) return lit[i === 0 ? 0 : lit.length - 1].opacity!;
        return mix(lit[i - 1].opacity!, lit[i].opacity!, (f - lit[i - 1].frame) / (lit[i].frame - lit[i - 1].frame));
      };
      const spots = new Set([...lit.map((g) => g.frame), ...Array.from({ length: Math.floor((gone - start) / 2) }, (_, i) => start + i * 2)]);
      group.splice(0, group.length, ...[...spots].sort((a, b) => a - b).map((f): NodeKeyframe => ({
        frame: f, opacity: round(opacityAt(f)), x: round(Math.sin(f * 2.7 + n) * plan.shake! * 0.6 + Math.sin(f * 1.1) * plan.shake! * 0.4, 1), y: round(Math.cos(f * 3.1 + n) * plan.shake! * 0.7, 1), easing: 'linear',
      })));
    }

    // Enlarged just enough that no layer shows its edge while it shifts.
    const deepest = Math.max(...plan.layers.map(depthOf));
    const ends = [0, 1].map((t) => cameraMoveAt(plan.cameraMove, t, W, H));
    const spare = Math.max(...ends.map((e) => Math.max((2 * (Math.abs(e.x) * deepest + (plan.shake ?? 0))) / W, (2 * (Math.abs(e.y) * deepest + (plan.shake ?? 0))) / H)));
    const cover = 1 + spare;

    // Two layers of the same light blink together.
    const nameOf = (l: StoryLayer) => l.light ?? l.layer;
    const pulsing = [...new Set(plan.layers.filter((l) => l.blink && l.blink !== 'flicker').map(nameOf))];
    const layers = plan.layers.map((layer): LaidLayer => {
      const depth = depthOf(layer);
      if (layer.drift) return { layer, ...drifting(layer.drift, { start, gone, fps, k, H }) };
      const [bx, by, bw, bh] = layer.sheet ? layer.sheet.box.map((v) => v * k) : [0, 0, W, H];
      const middle = { x: bx + bw / 2, y: by + bh / 2 };
      const spots = new Set([start, gone]);
      if (layer.path) for (const p of layer.path) spots.add(Math.round(mix(start, gone, p.t)));
      const light = layer.blink && layer.blink !== 'flicker' ? pulse(layer.blink, pulsing.indexOf(nameOf(layer)) / pulsing.length, start, gone, fps) : null;
      if (light) for (const f of light.keys()) spots.add(f);
      const values = light && [...light.entries()].sort((a, b) => a[0] - b[0]);
      const keyframes = [...spots].sort((a, b) => a - b).map((frame): NodeKeyframe => {
        const t = (frame - start) / (gone - start);
        const cam = cameraMoveAt(plan.cameraMove, t, W, H);
        const scale = cover * (1 + (cam.zoom - 1) * depth);
        const shift = { x: cam.x * depth, y: cam.y * depth };
        const seen = (x: number, y: number) => ({ x: W / 2 + (x - W / 2) * scale + shift.x, y: H / 2 + (y - H / 2) * scale + shift.y });
        let size = scale;
        let at = seen(middle.x, middle.y);
        if (layer.path?.length) {
          const first = layer.path[0];
          const p = onPath(layer.path, t);
          size = scale * p.scale;
          const c = seen(p.x * W, p.y * H);
          at = { x: c.x + (middle.x - first.x * W) * size, y: c.y + (middle.y - first.y * H) * size };
        }
        return {
          frame, x: round(at.x - bw / 2, 2), y: round(at.y - bh / 2, 2), scale: round(size, 5), easing: 'linear',
          ...(values || layer.fade !== undefined ? { opacity: round((values ? between(values, frame) : 1) * mix(1, layer.fade ?? 1, t)) } : {}),
          ...(layer.sheet ? { activeClip: 'act' } : {}),
        };
      });
      return { layer, box: { x: bx, y: by, width: bw, height: bh }, keyframes };
    });

    out.push({ name: plan.name, start, end, group, layers, shot: { name: plan.name, startFrame: start, endFrame: end - 1, subtitle: plan.subtitle, speaker: plan.speaker, transition: plan.transition ?? 'cut' } });
    start = end;
  });
  return out;
}

function between(points: Array<[number, number]>, f: number) {
  const i = points.findIndex((p) => p[0] >= f);
  if (i <= 0) return points[i === 0 ? 0 : points.length - 1][1];
  const [a, b] = [points[i - 1], points[i]];
  return mix(a[1], b[1], (f - a[0]) / (b[0] - a[0]));
}

/** Keyframes of a light that blinks; phase 0 to 1 lets several take turns. */
function pulse(kind: keyof typeof PULSE, phase: number, start: number, end: number, fps: number) {
  const { period, points } = PULSE[kind];
  const out = new Map<number, number>();
  for (let c = -1; ; c++) {
    const from = (c + phase) * period;
    if (start + from * fps > end) break;
    for (const [s, v] of points) {
      const f = start + Math.round((from + s) * fps);
      if (f >= start && f <= end) out.set(f, Math.max(v, out.get(f) ?? 0));
    }
  }
  return out;
}

/** A picture that repeats itself is moved by one repetition again and again. */
function drifting(d: NonNullable<StoryLayer['drift']>, { start, gone, fps, k, H }: { start: number; gone: number; fps: number; k: number; H: number }) {
  const [dx, dy] = d.by.map((v) => v * k);
  const box = { x: Math.min(0, -dx), y: dy > 0 ? H - d.size[1] * k : 0, width: d.size[0] * k, height: d.size[1] * k };
  const turn = Math.max(2, Math.round(d.seconds * fps));
  const keyframes: NodeKeyframe[] = [];
  for (let f = start; f < gone; f += turn) {
    keyframes.push({ frame: f, x: round(box.x, 2), y: round(box.y, 2), scale: 1, easing: 'linear' });
    const part = (turn - 1) / turn;
    keyframes.push({ frame: f + turn - 1, x: round(box.x + dx * part, 2), y: round(box.y + dy * part, 2), scale: 1, easing: 'linear' });
  }
  return { box, keyframes };
}
