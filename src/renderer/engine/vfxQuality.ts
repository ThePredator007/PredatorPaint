import type { PaintedVfxRecipe } from '@shared/types/scene';
import { isDirectional, renderPaintedVfx } from './paintedVfx';

export interface VfxIssue {
  level: 'error' | 'look';
  code: string;
  message: string;
  /** What to change with edit_painted_vfx */
  fix: string;
}

export interface VfxReport {
  pass: boolean;
  score: number;
  seconds: number;
  /** 0..1 of the clip */
  peakAt: number;
  issues: VfxIssue[];
}

/** Light gray, mid green and dark blue: an effect has to be seen on all of them. */
const GROUNDS: Record<string, [number, number, number]> = { bright: [205, 205, 198], grass: [96, 128, 74], dark: [34, 38, 52] };

const change = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    const p = a[i + 3] / 255, q = b[i + 3] / 255;
    sum += Math.abs(a[i] * p - b[i] * q) + Math.abs(a[i + 1] * p - b[i + 1] * q) + Math.abs(a[i + 2] * p - b[i + 2] * q) + Math.abs(a[i + 3] - b[i + 3]);
  }
  return sum / 4;
};

/** Draws an effect small and measures what a player would notice. Numbers only: whether it is beautiful has to be looked at. */
export function checkPaintedVfx(given: PaintedVfxRecipe): VfxReport {
  const recipe: PaintedVfxRecipe = { ...given, gridSize: 64 };
  const issues: VfxIssue[] = [];
  const add = (level: VfxIssue['level'], code: string, message: string, fix: string) => issues.push({ level, code, message, fix });
  const n = recipe.frames;
  const seconds = Math.round((n / recipe.fps) * 100) / 100;
  let art: ReturnType<typeof renderPaintedVfx>;
  try {
    art = renderPaintedVfx(recipe, ['E']);
    // Wide effects can be cut in one direction only.
    if (!art.warnings.length && isDirectional(recipe.layers)) art.warnings.push(...renderPaintedVfx(recipe, ['S', 'N']).warnings);
  } catch (e) {
    return { pass: false, score: 0, seconds, peakAt: 0, issues: [{ level: 'error', code: 'empty', message: (e as Error).message, fix: 'Show or add a layer.' }] };
  }
  const frames = art.frames.E!;
  const weight = frames.map((f) => {
    let sum = 0;
    for (let i = 3; i < f.length; i += 4) sum += f[i] / 255;
    return sum;
  });
  const most = Math.max(...weight, 1e-6);
  const peak = weight.indexOf(most);

  // Soft light has a least width in pixels, so a small picture can be cut where the real one is not.
  if (art.warnings.length && given.gridSize > recipe.gridSize) art.warnings = renderPaintedVfx(given, isDirectional(recipe.layers) ? ['E', 'S', 'N'] : ['E']).warnings;
  if (art.warnings.length) add('error', 'cut-off', 'The effect is cut off at the edge of its picture.', 'Lower size, spread, rise or drift of the largest layer.');

  const steps = frames.slice(1).map((f, i) => change(frames[i], f));
  if (recipe.loop) {
    const seam = change(frames[n - 1], frames[0]);
    const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length * 0.8)] ?? 0;
    if (seam > usual * 1.8 && seam > 60) add('error', 'loop-jump', `The loop jumps: its seam changes ${(seam / Math.max(1, usual)).toFixed(1)} times as much as other frames.`, 'Layers of a loop must run from start 0 to end 1; spin of a sigil must be a multiple of 360 / count.');
    if (Math.max(...weight) > 0 && Math.min(...weight) < most * 0.08) add('error', 'loop-gap', 'The loop is almost empty for a moment.', 'Raise count, or remove start and end.');
  } else {
    // What falls from the sky ends in the impact.
    if (weight[n - 1] > most * 0.4 && recipe.skill?.stage !== 'travel') add('error', 'hard-end', `The last frame still shows ${Math.round((weight[n - 1] / most) * 100)}% of the effect, so it vanishes at once.`, 'Let layers finish earlier (end below 1), or add frames.');
    let blank = 0;
    while (blank < n && weight[blank] < most * 0.01) blank++;
    if (blank / recipe.fps > 0.08) add('error', 'late-start', `Nothing is seen for the first ${(blank / recipe.fps).toFixed(2)} s, so the game feels slow to react.`, 'Give one layer start 0.');
    if (seconds > 1.8 && !recipe.skill) add('look', 'long', `${seconds} s is long for an effect that plays once.`, 'Raise fps or lower frames.');
    if (recipe.feel && Math.abs(recipe.feel.at * n - peak) / recipe.fps > 0.35) add('look', 'feel-off', `Shake and stop come at ${recipe.feel.at}, the effect is largest at ${(peak / n).toFixed(2)}.`, 'Move feel.at to the moment of the hit.');
  }
  if (steps.every((s) => s < 3)) add('error', 'static', 'The effect hardly moves.', 'Give layers rise, drift, spin or other moving types.');

  // Contrast of the solid part against typical grounds, at the peak
  const f = frames[peak];
  const faint: string[] = [];
  let solid = 0;
  for (let i = 3; i < f.length; i += 4) if (f[i] > 140) solid++;
  const least = solid > 20 ? 0.55 : 0.15; // soft light around a solid shape does not count
  for (const [name, g] of Object.entries(GROUNDS)) {
    let clear = 0, all = 0;
    for (let i = 0; i < f.length; i += 4) {
      const a = f[i + 3] / 255;
      if (a < least) continue;
      all++;
      if (Math.hypot(f[i] - g[0], f[i + 1] - g[1], f[i + 2] - g[2]) * a > 70) clear++;
    }
    if (all && clear / all < 0.25) faint.push(name);
  }
  if (faint.length) add('look', 'faint', `Hard to see on ${faint.join(' and ')} ground.`, 'Turn on outline for the main layer, raise its opacity, or add a darker or brighter color.');

  // Layers nobody sees cost time and picture size.
  const shown = recipe.layers.filter((l) => !l.hidden);
  if (shown.length > 1) {
    for (const l of shown) {
      const without = renderPaintedVfx({ ...recipe, layers: shown.map((o) => (o === l ? { ...o, colors: o.colors.map(() => '#00ff00') } : o)) }, ['E']).frames.E!;
      const seen = Math.max(...without.map((w, i) => (w.length === frames[i].length ? change(w, frames[i]) : Infinity)));
      if (seen < 4) add('look', 'unseen-layer', `Layer "${l.name}" is not visible.`, 'Make it larger, move it in front with order, or remove it.');
    }
  }
  const errors = issues.filter((i) => i.level === 'error').length;
  return { pass: !errors, score: Math.max(0, 100 - errors * 25 - (issues.length - errors) * 8), seconds, peakAt: Math.round((peak / n) * 100) / 100, issues };
}
