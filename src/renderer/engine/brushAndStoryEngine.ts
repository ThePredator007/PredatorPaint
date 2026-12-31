import {
  BrushPoint,
  BrushStroke,
  CameraKeyframe,
  CelLayer,
  NodeKeyframe,
  SpeechBubbleConfig,
  StoryShot,
  StoryTimeline,
} from '@shared/types/scene';

export function smoothBrushPoints(pts: BrushPoint[], iterations = 1): BrushPoint[] {
  if (pts.length < 3 || iterations <= 0) return pts;
  let current = pts;
  for (let it = 0; it < iterations; it++) {
    const next: BrushPoint[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i];
      const p1 = current[i + 1];
      next.push({
        x: 0.75 * p0.x + 0.25 * p1.x,
        y: 0.75 * p0.y + 0.25 * p1.y,
        pressure: ((p0.pressure ?? 1) + (p1.pressure ?? 1)) / 2,
      });
      next.push({
        x: 0.25 * p0.x + 0.75 * p1.x,
        y: 0.25 * p0.y + 0.75 * p1.y,
        pressure: ((p0.pressure ?? 1) + (p1.pressure ?? 1)) / 2,
      });
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

/**
 * Generates a filled variable-width calligraphic ink ribbon SVG path with start/end taper.
 */
export function brushStrokeToSvgPath(stroke: BrushStroke): string {
  const raw = stroke.points;
  if (!raw || raw.length === 0) return '';
  if (raw.length === 1) {
    const r = Math.max(1, stroke.width / 2);
    const p = raw[0];
    return `M ${n(p.x - r)} ${n(p.y)} A ${n(r)} ${n(r)} 0 1 0 ${n(p.x + r)} ${n(p.y)} A ${n(r)} ${n(r)} 0 1 0 ${n(p.x - r)} ${n(p.y)} Z`;
  }

  const pts = smoothBrushPoints(raw, stroke.smoothing && stroke.smoothing > 0.4 ? 2 : 1);
  const leftSide: Array<{ x: number; y: number }> = [];
  const rightSide: Array<{ x: number; y: number }> = [];
  const total = pts.length - 1;
  const taperS = Math.max(0, Math.min(0.95, stroke.taperStart ?? 0.35));
  const taperE = Math.max(0, Math.min(0.95, stroke.taperEnd ?? 0.45));

  for (let i = 0; i < pts.length; i++) {
    const t = total > 0 ? i / total : 0.5;
    let taperFactor = 1;
    if (taperS > 0 && t < taperS * 0.45) {
      taperFactor = Math.min(taperFactor, Math.max(0.12, t / (taperS * 0.45)));
    }
    if (taperE > 0 && t > 1 - taperE * 0.45) {
      taperFactor = Math.min(taperFactor, Math.max(0.1, (1 - t) / (taperE * 0.45)));
    }

    const rawPressure = Math.max(0.05, pts[i].pressure ?? 1);
    const pressure = stroke.pressureCurve ? Math.pow(rawPressure, stroke.pressureCurve) : rawPressure;
    const radius = Math.max(0.6, (stroke.width * 0.5) * taperFactor * pressure);

    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    const nx = -dy;
    const ny = dx;
    leftSide.push({ x: pts[i].x + nx * radius, y: pts[i].y + ny * radius });
    rightSide.push({ x: pts[i].x - nx * radius, y: pts[i].y - ny * radius });
  }

  const useRoundCap = (stroke.cap ?? 'round') === 'round';
  const lastIdx = leftSide.length - 1;
  const rEnd = Math.max(0.6, Math.hypot(leftSide[lastIdx].x - rightSide[lastIdx].x, leftSide[lastIdx].y - rightSide[lastIdx].y) * 0.5);
  const rStart = Math.max(0.6, Math.hypot(leftSide[0].x - rightSide[0].x, leftSide[0].y - rightSide[0].y) * 0.5);

  const cmds: string[] = [`M ${n(leftSide[0].x)} ${n(leftSide[0].y)}`];
  for (let i = 1; i < leftSide.length; i++) {
    cmds.push(`L ${n(leftSide[i].x)} ${n(leftSide[i].y)}`);
  }
  if (useRoundCap) {
    cmds.push(`A ${n(rEnd)} ${n(rEnd)} 0 0 1 ${n(rightSide[lastIdx].x)} ${n(rightSide[lastIdx].y)}`);
  } else {
    cmds.push(`L ${n(rightSide[lastIdx].x)} ${n(rightSide[lastIdx].y)}`);
  }
  for (let i = rightSide.length - 2; i >= 0; i--) {
    cmds.push(`L ${n(rightSide[i].x)} ${n(rightSide[i].y)}`);
  }
  if (useRoundCap) {
    cmds.push(`A ${n(rStart)} ${n(rStart)} 0 0 1 ${n(leftSide[0].x)} ${n(leftSide[0].y)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

export function speechBubbleSvgPath(width: number, height: number, cfg?: SpeechBubbleConfig): string {
  const style = cfg?.style ?? 'speech';
  const tailPos = cfg?.tailPosition ?? 'bottom-left';
  const r = 16;
  const bodyH = tailPos === 'none' ? height : Math.max(36, height - 22);

  if (style === 'shout') {
    const spikes = 18;
    const cx = width / 2;
    const cy = height / 2;
    const rx = width / 2;
    const ry = height / 2;
    const pts: string[] = [];
    for (let i = 0; i < spikes * 2; i++) {
      const outer = i % 2 === 0;
      const a = (i * Math.PI) / spikes;
      const px = cx + (outer ? rx : rx * 0.82) * Math.cos(a);
      const py = cy + (outer ? ry : ry * 0.8) * Math.sin(a);
      pts.push(`${i === 0 ? 'M' : 'L'} ${n(px)} ${n(py)}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }

  const tailX = Math.max(r + 18, Math.min(width - r - 18, width * (cfg?.tailOffset ?? (tailPos === 'bottom-right' ? 0.75 : 0.25))));

  if (tailPos === 'none' || style === 'narration') {
    return `M ${r} 0 L ${n(width - r)} 0 Q ${n(width)} 0 ${n(width)} ${r} L ${n(width)} ${n(height - r)} Q ${n(width)} ${n(height)} ${n(width - r)} ${n(height)} L ${r} ${n(height)} Q 0 ${n(height)} 0 ${n(height - r)} L 0 ${r} Q 0 0 ${r} 0 Z`;
  }

  const tipX = tailPos === 'bottom-right' ? Math.min(width - 8, tailX + 22) : Math.max(8, tailX - 22);
  return [
    `M ${r} 0`,
    `L ${n(width - r)} 0`,
    `Q ${n(width)} 0 ${n(width)} ${r}`,
    `L ${n(width)} ${n(bodyH - r)}`,
    `Q ${n(width)} ${n(bodyH)} ${n(width - r)} ${n(bodyH)}`,
    `L ${n(tailX + 12)} ${n(bodyH)}`,
    `L ${n(tipX)} ${n(height)}`,
    `L ${n(tailX - 10)} ${n(bodyH)}`,
    `L ${r} ${n(bodyH)}`,
    `Q 0 ${n(bodyH)} 0 ${n(bodyH - r)}`,
    `L 0 ${r}`,
    `Q 0 0 ${r} 0`,
    'Z',
  ].join(' ');
}

export function resolveCelStrokesAtFrame(layer: CelLayer, frame: number): BrushStroke[] {
  if (!layer.visible) return [];
  if (layer.frames[frame]) return layer.frames[frame];
  if (!layer.holdPreviousCel) return [];
  for (let f = frame - 1; f >= 0; f--) {
    if (layer.frames[f]) return layer.frames[f];
  }
  return [];
}

export function evaluateCameraAtFrame(
  keyframes: CameraKeyframe[],
  frame: number
): { x: number; y: number; zoom: number; rotation: number } {
  if (!keyframes || keyframes.length === 0) {
    return { x: 0, y: 0, zoom: 1, rotation: 0 };
  }
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) {
    const k = sorted[0];
    return applyShake(k, frame, k.shake ?? 0);
  }
  if (frame >= sorted[sorted.length - 1].frame) {
    const k = sorted[sorted.length - 1];
    return applyShake(k, frame, k.shake ?? 0);
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const span = Math.max(1, b.frame - a.frame);
      const rawT = (frame - a.frame) / span;
      const t = a.easing === 'ease-in-out' ? rawT * rawT * (3 - 2 * rawT) : rawT;
      const base = {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        zoom: a.zoom + (b.zoom - a.zoom) * t,
        rotation: a.rotation + (b.rotation - a.rotation) * t,
      };
      const shake = (a.shake ?? 0) * (1 - t) + (b.shake ?? 0) * t;
      return applyShake(base, frame, shake);
    }
  }
  return { x: 0, y: 0, zoom: 1, rotation: 0 };
}

export function evaluateNodeKeyframeAtFrame(
  keyframes: NodeKeyframe[] | undefined,
  frame: number
): Partial<NodeKeyframe> | null {
  if (!keyframes || keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0];
  if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const t = (frame - a.frame) / Math.max(1, b.frame - a.frame);
      return {
        x: a.x !== undefined && b.x !== undefined ? a.x + (b.x - a.x) * t : (a.x ?? b.x),
        y: a.y !== undefined && b.y !== undefined ? a.y + (b.y - a.y) * t : (a.y ?? b.y),
        scale: a.scale !== undefined && b.scale !== undefined ? a.scale + (b.scale - a.scale) * t : (a.scale ?? b.scale),
        rotation:
          a.rotation !== undefined && b.rotation !== undefined
            ? a.rotation + (b.rotation - a.rotation) * t
            : (a.rotation ?? b.rotation),
        opacity:
          a.opacity !== undefined && b.opacity !== undefined
            ? a.opacity + (b.opacity - a.opacity) * t
            : (a.opacity ?? b.opacity),
      };
    }
  }
  return null;
}

export function getActiveShotAtFrame(timeline: StoryTimeline | undefined, frame: number): StoryShot | undefined {
  if (!timeline) return undefined;
  return timeline.shots.find((s) => frame >= s.startFrame && frame <= s.endFrame);
}

function applyShake(
  cam: { x: number; y: number; zoom: number; rotation: number },
  frame: number,
  shake: number
) {
  if (!shake || shake <= 0.1) return cam;
  const jx = Math.sin(frame * 17.3) * shake;
  const jy = Math.cos(frame * 23.7) * shake;
  return { ...cam, x: cam.x + jx, y: cam.y + jy };
}

function n(v: number): string {
  return Number(v.toFixed(1)).toString();
}
