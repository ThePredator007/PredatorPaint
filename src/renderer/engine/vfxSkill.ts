import type { PaintedVfxLayer, PaintedVfxRecipe, VfxSkillStage } from '@shared/types/scene';
import { PAINTED_VFX_PRESETS, presetRecipe, VFX_ELEMENTS, VfxElement } from './paintedVfx';

/** One skill = up to four effects of one element that follow each other: cast, travel, impact, residue. */
export const SKILL_KINDS = ['projectile', 'beam', 'sky', 'nova'] as const;
export type SkillKind = (typeof SKILL_KINDS)[number];

type Part = Omit<PaintedVfxLayer, 'colors'> & { smoke?: boolean; colors?: string[] };
export type SkillStageRecipe = Pick<PaintedVfxRecipe, 'layers' | 'frames' | 'fps' | 'loop' | 'feel'> & { skill: VfxSkillStage };

/** Which ready effect hits like this element */
const IMPACT: Partial<Record<VfxElement, string>> = {
  fire: 'explosion', ice: 'ice-burst', lightning: 'lightning-strike', water: 'water-splash', earth: 'earthquake', blood: 'blood-hit', steel: 'impact',
};

const burst: Part[] = [
  { name: 'ground-light', type: 'glow', plane: 'ground', size: 1.2, opacity: 0.6, end: 0.7, behind: true },
  { name: 'ground-ring', type: 'ring', plane: 'ground', size: 1.15, thickness: 0.13, end: 0.6, up: 0.02, behind: true },
  { name: 'rays', type: 'rays', plane: 'screen', size: 0.13, count: 11, rise: 1.05, up: 0.4, end: 0.6, opacity: 0.7 },
  { name: 'core', type: 'fire', size: 0.2, count: 22, spread: 0.42, rise: 0.25, up: 0.4, end: 0.6, roughness: 1, halo: 0.7, outline: true },
  { name: 'ribbon', type: 'ribbon', size: 0.035, count: 3, spread: 0.5, rise: 1.1, spin: 380, start: 0.08, halo: 0.6 },
  { name: 'flash', type: 'flash', size: 1, count: 14, up: 0.4, end: 0.2, halo: 0.9 },
  { name: 'shots', type: 'trails', size: 0.034, count: 13, spread: 1.1, up: 0.35, rise: 0.45, end: 0.85, halo: 0.4 },
];
const toxic: Part[] = [
  { name: 'puddle', type: 'pool', size: 0.75, up: 0.01, behind: true },
  { name: 'ground-ring', type: 'ring', plane: 'ground', size: 1.05, thickness: 0.12, end: 0.5, up: 0.02, behind: true },
  { name: 'cloud', type: 'smoke', smoke: true, size: 0.25, count: 13, spread: 0.6, rise: 0.4, up: 0.25, start: 0.06, outline: true },
  { name: 'splat', type: 'fire', size: 0.17, count: 18, spread: 0.4, up: 0.35, end: 0.45, roughness: 0.6, outline: true },
  { name: 'drops', type: 'trails', size: 0.045, count: 12, spread: 1, up: 0.3, rise: 0.55, end: 0.85, outline: true },
];

/** What stays behind for a moment, by element */
const RESIDUE: Record<string, Part[]> = {
  fire: [
    { name: 'scorch', type: 'crack', size: 0.75, count: 8, thickness: 0.035, up: 0.01, behind: true },
    { name: 'light', type: 'glow', plane: 'ground', size: 0.85, opacity: 0.5, behind: true },
    { name: 'flames', type: 'fire', size: 0.1, count: 22, spread: 0.5, rise: 0.35, up: 0.03, roughness: 0.9, outline: true, halo: 0.4 },
    { name: 'smoke', type: 'smoke', smoke: true, size: 0.09, count: 7, spread: 0.35, rise: 0.8, up: 0.15, start: 0.15, opacity: 0.55 },
    { name: 'embers', type: 'sparks', shape: 'dot', size: 0.016, count: 12, spread: 0.5, rise: 0.9 },
  ],
  ice: [
    { name: 'frost', type: 'pool', size: 0.8, up: 0.01, opacity: 0.7, behind: true },
    { name: 'crystals', type: 'shards', size: 0.28, count: 8, spread: 0.5, thickness: 0.055, outline: true, halo: 0.2 },
    { name: 'haze', type: 'mist', smoke: true, size: 0.95, up: 0.05, opacity: 0.6 },
    { name: 'glints', type: 'sparks', shape: 'star', size: 0.035, count: 8, spread: 0.55, rise: 0.6 },
  ],
  poison: [
    { name: 'puddle', type: 'pool', size: 0.8, up: 0.01, opacity: 0.9, behind: true },
    { name: 'fumes', type: 'smoke', smoke: true, size: 0.09, count: 8, spread: 0.45, rise: 0.55, up: 0.05, opacity: 0.6 },
    { name: 'bubbles', type: 'sparks', shape: 'dot', size: 0.035, count: 10, spread: 0.55, rise: 0.55, outline: true },
  ],
  lightning: [
    { name: 'scorch', type: 'crack', size: 0.7, count: 7, thickness: 0.03, up: 0.01, behind: true },
    { name: 'light', type: 'glow', plane: 'ground', size: 0.8, opacity: 0.45, behind: true },
    { name: 'arc', type: 'bolt', size: 0.3, thickness: 0.02, count: 4, spread: 0.2, forward: -0.35, drift: 0.7, up: 0.08, end: 0.6, halo: 0.6 },
    { name: 'arc-2', type: 'bolt', size: 0.3, thickness: 0.016, count: 4, spread: 0.2, forward: 0.3, side: 0.2, drift: -0.6, up: 0.08, start: 0.35, end: 0.95, halo: 0.6 },
    { name: 'sparks', type: 'trails', size: 0.016, count: 9, spread: 0.55, rise: 0.25, halo: 0.3 },
  ],
  water: [
    { name: 'puddle', type: 'pool', size: 0.75, up: 0.01, opacity: 0.85, behind: true },
    { name: 'ripple', type: 'ring', plane: 'ground', size: 0.6, thickness: 0.04, up: 0.02, end: 0.6 },
    { name: 'ripple-2', type: 'ring', plane: 'ground', size: 0.6, thickness: 0.035, up: 0.02, start: 0.3 },
    { name: 'drops', type: 'trails', size: 0.022, count: 7, spread: 0.4, rise: 0.25, end: 0.5 },
  ],
  earth: [
    { name: 'crack', type: 'crack', size: 0.95, count: 9, thickness: 0.05, up: 0.01, colors: ['#8a5a30', '#4a2a16', '#24140c'], behind: true },
    { name: 'dust', type: 'smoke', smoke: true, size: 0.13, count: 10, spread: 0.6, rise: 0.25, up: 0.05, opacity: 0.75 },
    { name: 'stones', type: 'shards', size: 0.16, count: 9, spread: 0.65, thickness: 0.06, outline: true },
  ],
  blood: [
    { name: 'puddle', type: 'pool', size: 0.55, up: 0.01, behind: true },
    { name: 'drips', type: 'trails', size: 0.022, count: 6, spread: 0.35, rise: 0.15, end: 0.5 },
  ],
  steel: [
    { name: 'mark', type: 'crack', size: 0.45, count: 6, thickness: 0.025, up: 0.01, behind: true },
    { name: 'dust', type: 'smoke', smoke: true, size: 0.09, count: 7, spread: 0.35, rise: 0.25, up: 0.05, opacity: 0.7 },
  ],
  magic: [
    { name: 'light', type: 'glow', plane: 'ground', size: 0.9, opacity: 0.5, behind: true },
    { name: 'sigil', type: 'sigil', plane: 'ground', size: 0.6, count: 6, thickness: 0.018, spin: 60, halo: 0.5, behind: true },
    { name: 'rays', type: 'rays', size: 0.08, count: 9, spread: 0.5, rise: 0.8, opacity: 0.5 },
    { name: 'motes', type: 'sparks', shape: 'dot', size: 0.02, count: 13, spread: 0.5, rise: 0.9 },
  ],
};

const travel: Record<'soft' | 'ice' | 'earth' | 'lightning', Part[]> = {
  soft: [
    { name: 'comet', type: 'comet', size: 0.21, drift: -1.3, up: 0.5, roughness: 1, halo: 0.9, outline: true },
    { name: 'embers', type: 'sparks', size: 0.022, count: 9, spread: 0.16, drift: -1, up: 0.5 },
  ],
  ice: [
    { name: 'wake', type: 'comet', size: 0.15, drift: -1.2, up: 0.5, roughness: 1, halo: 0.7, opacity: 0.75 },
    { name: 'shard', type: 'thrust', size: 0.1, drift: 0.75, forward: -0.45, up: 0.5, outline: true, halo: 0.5 },
    { name: 'glints', type: 'sparks', shape: 'star', size: 0.035, count: 8, spread: 0.18, drift: -0.9, up: 0.5 },
  ],
  earth: [
    { name: 'dust', type: 'smoke', smoke: true, size: 0.1, count: 9, spread: 0.1, drift: -0.95, up: 0.45, opacity: 0.8 },
    { name: 'rock', type: 'smoke', size: 0.2, count: 5, spread: 0.05, up: 0.45, outline: true },
    { name: 'chips', type: 'sparks', shape: 'dot', size: 0.025, count: 8, spread: 0.18, drift: -0.9, up: 0.5 },
  ],
  lightning: [
    { name: 'ball', type: 'comet', size: 0.15, drift: -0.7, up: 0.5, roughness: 0.6, halo: 1.3 },
    { name: 'arcs', type: 'bolt', size: 0.3, thickness: 0.028, count: 8, spread: 0.3, forward: 0.1, drift: -1.1, up: 0.5, halo: 0.6 },
    { name: 'arcs-2', type: 'bolt', size: 0.3, thickness: 0.02, count: 6, spread: 0.3, forward: 0.1, drift: -0.9, up: 0.5, seed: 5 },
  ],
};

function layersOf(parts: Part[], element: VfxElement, size: number): PaintedVfxLayer[] {
  const look = VFX_ELEMENTS[element];
  return parts.map(({ smoke, ...l }) => scale({ ...l, colors: [...(l.colors ?? (smoke ? look.smoke : look.colors))] }, size));
}

/** Makes a layer bigger as a whole; heights above the ground grow with it. */
function scale(l: PaintedVfxLayer, k: number): PaintedVfxLayer {
  if (k === 1) return l;
  const out = { ...l };
  const limits = { size: 3, spread: 3, rise: 3, drift: 3, forward: 3, side: 3, thickness: 1 } as const;
  for (const key of Object.keys(limits) as Array<keyof typeof limits>) {
    const v = out[key];
    if (v !== undefined) out[key] = Math.max(-limits[key], Math.min(limits[key], v * k));
  }
  return out;
}

export function skillRecipe(kind: SkillKind, element: VfxElement, name: string, size = 1): SkillStageRecipe[] {
  if (!SKILL_KINDS.includes(kind)) throw new Error(`Unknown skill kind "${kind}". Available: ${SKILL_KINDS.join(', ')}`);
  if (!VFX_ELEMENTS[element]) throw new Error(`Unknown element "${element}". Available: ${Object.keys(VFX_ELEMENTS).join(', ')}`);
  const stage = (s: VfxSkillStage['stage'], parts: Part[], frames: number, fps: number, next: number, more: Partial<SkillStageRecipe> = {}): SkillStageRecipe => ({
    layers: layersOf(parts, element, size), frames, fps, loop: false, ...more,
    skill: { name, kind, stage: s, next, ...(more.skill ?? {}) } as VfxSkillStage,
  });
  const preset = (s: VfxSkillStage['stage'], id: string, next: number): SkillStageRecipe => {
    const p = presetRecipe(id, element);
    return { ...p, layers: p.layers.map((l) => scale(l, size)), skill: { name, kind, stage: s, next } };
  };
  const magic = !['steel', 'blood', 'earth'].includes(element);
  const hand = kind === 'projectile' || kind === 'beam';
  const middle = 0.5;
  const cast = stage('cast', [
    ...(magic ? [{ name: 'sigil', type: 'sigil', plane: 'ground', size: 0.55, count: 6, thickness: 0.018, spin: 90, halo: 0.5, behind: true } as Part] : []),
    { name: 'light', type: 'glow', size: 0.5, up: middle, opacity: 0.45 },
    { name: 'gather', type: 'trails', inward: true, size: 0.026, count: 14, spread: 0.8, up: middle, halo: 0.5 },
    { name: 'close', type: 'ring', plane: 'screen', inward: true, size: 0.6, thickness: 0.06, up: middle, start: 0.15, end: 0.85 },
    ...(hand ? [] : [{ name: 'ribbon', type: 'ribbon', size: 0.03, count: 2, spread: 0.45, rise: 1.1, spin: 360, halo: 0.5 } as Part]),
    { name: 'release', type: 'flash', size: 0.55, count: 12, up: middle, start: 0.72, halo: 0.9 },
  ], 16, 24, 0.5);
  const impact = IMPACT[element] ? preset('impact', IMPACT[element]!, 0.35) : stage('impact', element === 'poison' ? toxic : burst, 22, 24, 0.35, { feel: { at: 0.02, shake: 0.6, stop: 0.05, light: 1.6 } });
  const residue = stage('residue', RESIDUE[element] ?? RESIDUE.magic, 30, 18, 0);
  if (kind === 'projectile') {
    const parts = travel[element === 'ice' || element === 'steel' ? 'ice' : element === 'earth' ? 'earth' : element === 'lightning' ? 'lightning' : 'soft'];
    const fly = stage('travel', parts, 12, 20, 0, { loop: true });
    fly.skill.speed = element === 'lightning' ? 9 : element === 'earth' ? 5 : 6.5;
    return [cast, fly, impact, residue];
  }
  if (kind === 'beam') return [cast, preset('travel', 'beam', 0.2), impact, residue];
  if (kind === 'sky') {
    const drop = element === 'lightning'
      ? preset('travel', 'lightning-strike', 0.05)
      : stage('travel', [
          { name: 'warning', type: 'ring', plane: 'ground', size: 0.75, thickness: 0.05, up: 0.02, behind: true },
          { name: 'light', type: 'glow', plane: 'ground', size: 0.8, opacity: 0.4, behind: true },
          { name: 'falling', type: 'comet', size: 0.28, rise: 1.05, up: 0.15, roughness: 0.9, halo: 0.8, outline: true },
        ], 13, 24, 0.5);
    // The bolt itself strikes; what follows is the burst on the ground, not a second bolt.
    const hit = element === 'lightning' ? stage('impact', burst, 20, 24, 0.35, { feel: { ...PAINTED_VFX_PRESETS['lightning-strike'].feel! } }) : impact;
    if (element === 'lightning') delete drop.feel;
    return [cast, drop, hit, residue];
  }
  return [cast, impact, residue];
}
