import { DrawingLook, PaintedVfxLayer, PaintedVfxRecipe, PixelDirection, VfxFeel } from '@shared/types/scene';

/**
 * Layered effects in the look of the 3D-rendered painted characters: flat color bands, crisp edges and
 * the same camera. Positions are in character heights: forward/side follow the facing direction, up is height.
 */

export const VFX_ELEMENTS = {
  fire: { colors: ['#fff6cf', '#ffc53a', '#f26a1b', '#a1261a'], smoke: ['#8a7a78', '#5d4f54', '#3c333d'] },
  ice: { colors: ['#ffffff', '#bdf0ff', '#55b7ee', '#2b62b8'], smoke: ['#e6f7ff', '#b3d9ef', '#7fa9d2'] },
  poison: { colors: ['#f4ffb0', '#b6e63c', '#5da32b', '#2f5c2c'], smoke: ['#a9cf57', '#6c9a3c', '#41632f'] },
  arcane: { colors: ['#fff0ff', '#e79bff', '#9a4df0', '#4d2299'], smoke: ['#b79be0', '#7b5bb5', '#4b3580'] },
  holy: { colors: ['#ffffff', '#fff3a8', '#f7c948', '#c07d1e'], smoke: ['#fffbe6', '#f3e2b0', '#cfae72'] },
  shadow: { colors: ['#ff9ec0', '#b8336a', '#5b2167', '#241433'], smoke: ['#6a5380', '#43325c', '#271c3a'] },
  lightning: { colors: ['#ffffff', '#d3f6ff', '#6fc8ff', '#3b6fe0'], smoke: ['#cfdcf0', '#94a7cc', '#61719c'] },
  water: { colors: ['#ffffff', '#a9ecff', '#3aa6e0', '#1b4f9c'], smoke: ['#eefaff', '#b9e2f2', '#7db4d6'] },
  earth: { colors: ['#fff0c8', '#dba75c', '#9a6231', '#553219'], smoke: ['#dccbb0', '#ab9474', '#74604a'] },
  nature: { colors: ['#fbffd8', '#bff07a', '#4fb556', '#1f6b45'], smoke: ['#dff2c4', '#a3cf8f', '#5f9468'] },
  blood: { colors: ['#ff9a8a', '#e23a3a', '#a81428', '#5a0a1c'], smoke: ['#c4545a', '#8e2a38', '#561622'] },
  steel: { colors: ['#ffffff', '#e8f1fa', '#a9bdd2', '#5f748f'], smoke: ['#d9d2c5', '#aba192', '#7a7167'] },
} as const;
export type VfxElement = keyof typeof VFX_ELEMENTS;

/** How a drawing style changes the shading. outline and halo: factors; pick: colors that are used, of four and of three. */
interface Style {
  outline: number;
  halo: number;
  /** Comic: every solid shape gets a line, whether asked for or not */
  inked?: boolean;
  pick?: [number[], number[]];
  /** Width of the change from one color to the next, 0 = sharp */
  smooth?: number;
  /** Shapes melt into the air instead of having a sharp rim */
  airy?: boolean;
  /** Bulges like something kneaded */
  relief?: number;
}
const SOFT: Style = { outline: 1, halo: 1 };
const STYLES: Partial<Record<DrawingLook, Style>> = {
  lowpoly: { outline: 0, halo: 0.6 },
  anime: { outline: 0.6, halo: 1.4, pick: [[0, 1, 2], [0, 2]] },
  comic: { outline: 1.7, halo: 0, inked: true },
  clay: { outline: 0, halo: 0, smooth: 0.45, relief: 0.3 },
  flat: { outline: 0, halo: 0, pick: [[0, 2], [0, 1]] },
  rendered: { outline: 0, halo: 1.6, smooth: 1, airy: true },
};
/** Shapes without straight lines or thin parts: low poly rebuilds them from triangles. */
const ROUND = ['fire', 'smoke', 'comet', 'pool', 'vortex', 'dome'];

type LayerInput = Omit<PaintedVfxLayer, 'colors'> & { colors?: string[]; smoke?: boolean };
interface Preset {
  element: VfxElement;
  frames: number;
  fps: number;
  loop?: boolean;
  /** Belongs at the tip or muzzle of the held item */
  atWeapon?: boolean;
  /** What the game does at the strongest moment */
  feel?: VfxFeel;
  layers: LayerInput[];
}

export const PAINTED_VFX_PRESETS: Record<string, Preset> = {
  explosion: {
    feel: { at: 0.02, shake: 0.9, stop: 0.05, light: 2 },
    element: 'fire',
    frames: 22,
    fps: 24,
    layers: [
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 1.25, opacity: 0.65, end: 0.6, behind: true },
      { name: 'ground-ring', type: 'ring', plane: 'ground', size: 1.2, thickness: 0.13, end: 0.5, up: 0.02, behind: true },
      { name: 'smoke', type: 'smoke', smoke: true, start: 0.14, size: 0.27, count: 15, spread: 0.62, rise: 0.6, up: 0.28, outline: true },
      { name: 'debris', type: 'trails', size: 0.042, count: 9, spread: 1.15, up: 0.3, rise: 0.55, end: 0.8, halo: 0.35, outline: true },
      { name: 'fireball', type: 'fire', size: 0.27, count: 30, spread: 0.66, rise: 0.4, up: 0.36, end: 0.72, roughness: 0.9, halo: 0.6, outline: true },
      { name: 'flash', type: 'flash', size: 1.1, count: 14, up: 0.4, end: 0.18, halo: 0.9 },
      { name: 'sparks', type: 'sparks', size: 0.035, count: 20, spread: 1.25, up: 0.4, rise: 0.5, end: 0.7 },
      { name: 'embers', type: 'sparks', shape: 'dot', size: 0.018, count: 12, spread: 0.6, up: 0.3, rise: 1, start: 0.3 },
    ],
  },
  slash: {
    feel: { at: 0.3, shake: 0.2, stop: 0.04 },
    element: 'steel',
    frames: 11,
    fps: 28,
    layers: [
      { name: 'wind', type: 'slash', size: 1.08, thickness: 0.07, angle: 95, arc: -190, tilt: 14, up: 0.5, start: 0.1, opacity: 0.55, roughness: 1.4 },
      { name: 'swing', type: 'slash', size: 0.95, thickness: 0.36, angle: 105, arc: -210, tilt: 14, up: 0.5, halo: 0.5, roughness: 0.8 },
      { name: 'glint', type: 'flash', size: 0.28, count: 8, forward: 0.9, up: 0.5, start: 0.18, end: 0.55, halo: 0.8 },
      { name: 'edge-sparks', type: 'trails', size: 0.02, count: 8, spread: 0.45, forward: 0.8, up: 0.5, start: 0.2, rise: 0.12, halo: 0.3 },
    ],
  },
  impact: {
    feel: { at: 0, shake: 0.35, stop: 0.06, light: 0.8 },
    element: 'steel',
    frames: 11,
    fps: 28,
    layers: [
      { name: 'ring', type: 'ring', plane: 'screen', size: 0.58, thickness: 0.09, up: 0.5, end: 0.8, behind: true },
      { name: 'star', type: 'flash', size: 0.75, count: 12, up: 0.5, end: 0.55, halo: 0.8 },
      { name: 'sparks', type: 'trails', size: 0.024, count: 13, spread: 0.8, up: 0.5, rise: 0.15, halo: 0.3 },
    ],
  },
  'muzzle-flash': {
    feel: { at: 0, shake: 0.12, light: 1.2 },
    element: 'fire',
    frames: 6,
    fps: 24,
    atWeapon: true,
    layers: [
      { name: 'smoke', type: 'smoke', size: 0.06, count: 4, spread: 0.07, rise: 0.12, drift: 0.12, forward: 0.03, up: 0, start: 0.2, opacity: 0.6, colors: ['#d8d4cc', '#9a948e', '#5a5560'] },
      { name: 'tongue', type: 'fire', size: 0.075, count: 5, spread: 0.03, drift: 0.24, forward: 0.03, up: 0, end: 0.6, halo: 0.5 },
      { name: 'star', type: 'flash', size: 0.15, count: 6, forward: 0.01, up: 0, end: 0.5, halo: 0.9 },
      { name: 'sparks', type: 'sparks', size: 0.014, count: 7, spread: 0.12, drift: 0.4, forward: 0.03, up: 0 },
    ],
  },
  projectile: {
    element: 'fire',
    frames: 12,
    fps: 20,
    loop: true,
    layers: [
      { name: 'comet', type: 'comet', size: 0.23, drift: -1.4, up: 0.5, roughness: 1, halo: 0.9, outline: true },
      { name: 'embers', type: 'sparks', size: 0.025, count: 8, spread: 0.16, drift: -1, up: 0.5 },
    ],
  },
  'ice-burst': {
    feel: { at: 0.05, shake: 0.5, stop: 0.05, light: 1.2 },
    element: 'ice',
    frames: 22,
    fps: 24,
    layers: [
      { name: 'cold-light', type: 'glow', plane: 'ground', size: 1.1, opacity: 0.5, behind: true },
      { name: 'frost', type: 'pool', size: 0.8, up: 0.01, opacity: 0.6, behind: true },
      { name: 'frost-ring', type: 'ring', plane: 'ground', size: 1.05, thickness: 0.11, end: 0.5, up: 0.02, behind: true },
      { name: 'mist', type: 'smoke', smoke: true, size: 0.17, count: 12, spread: 0.85, rise: 0.05, up: 0.08, opacity: 0.8 },
      { name: 'crystals', type: 'shards', size: 0.62, count: 11, spread: 0.55, thickness: 0.09, outline: true, halo: 0.3 },
      { name: 'splinters', type: 'trails', size: 0.03, count: 10, spread: 1.1, up: 0.2, rise: 0.4, end: 0.7, halo: 0.3 },
      { name: 'flash', type: 'flash', size: 0.8, count: 12, up: 0.25, end: 0.18, halo: 0.7 },
      { name: 'glints', type: 'sparks', shape: 'star', size: 0.05, count: 9, spread: 0.8, up: 0.3, rise: 0.3, start: 0.15 },
    ],
  },
  'lightning-strike': {
    feel: { at: 0, shake: 0.8, stop: 0.05, light: 3 },
    element: 'lightning',
    frames: 16,
    fps: 24,
    layers: [
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 1.1, opacity: 0.7, end: 0.7, behind: true },
      { name: 'scorch', type: 'crack', size: 0.65, count: 7, thickness: 0.035, up: 0.01, start: 0.05, behind: true },
      { name: 'ground-ring', type: 'ring', plane: 'ground', size: 0.8, thickness: 0.09, start: 0.1, end: 0.7, up: 0.02, behind: true },
      { name: 'bolt', type: 'bolt', size: 2.1, thickness: 0.1, count: 6, spread: 0.4, end: 0.75, halo: 1 },
      { name: 'echo', type: 'bolt', size: 2.1, thickness: 0.035, count: 4, spread: 0.7, start: 0.12, end: 0.9, halo: 0.7, seed: 5 },
      { name: 'flash', type: 'flash', size: 0.75, count: 12, up: 0.08, end: 0.3, halo: 0.9 },
      { name: 'debris', type: 'trails', size: 0.026, count: 9, spread: 0.9, up: 0.05, rise: 0.4, end: 0.75, halo: 0.4 },
      { name: 'sparks', type: 'sparks', size: 0.03, count: 14, spread: 0.8, up: 0.05, rise: 0.55, start: 0.1 },
    ],
  },
  heal: {
    element: 'holy',
    frames: 22,
    fps: 20,
    layers: [
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 0.95, opacity: 0.5, behind: true },
      { name: 'sigil', type: 'sigil', plane: 'ground', size: 0.6, count: 6, thickness: 0.018, spin: 60, halo: 0.6, behind: true },
      { name: 'rays', type: 'rays', size: 0.12, count: 11, spread: 0.5, rise: 1.5, opacity: 0.55 },
      { name: 'ribbon', type: 'ribbon', size: 0.03, count: 2, spread: 0.46, rise: 1.15, spin: 480, halo: 0.6 },
      { name: 'motes', type: 'sparks', shape: 'plus', size: 0.055, count: 12, spread: 0.42, rise: 1.1, up: 0.1, halo: 0.5 },
    ],
  },
  'magic-circle': {
    element: 'arcane',
    frames: 16,
    fps: 12,
    loop: true,
    layers: [
      { name: 'glow', type: 'glow', plane: 'ground', size: 0.95, opacity: 0.45, behind: true },
      { name: 'sigil', type: 'sigil', plane: 'ground', size: 0.8, count: 5, thickness: 0.026, spin: 72, halo: 0.7, behind: true },
      { name: 'rays', type: 'rays', size: 0.11, count: 14, spread: 0.78, rise: 0.95, opacity: 0.55 },
      { name: 'motes', type: 'sparks', shape: 'dot', size: 0.028, count: 12, spread: 0.7, rise: 0.8 },
    ],
  },
  'poison-cloud': {
    element: 'poison',
    frames: 16,
    fps: 12,
    loop: true,
    layers: [
      { name: 'cloud', type: 'smoke', smoke: true, size: 0.32, count: 12, spread: 0.5, rise: 0.2, up: 0.2, opacity: 0.88, outline: true },
      { name: 'bubbles', type: 'sparks', shape: 'dot', size: 0.045, count: 9, spread: 0.6, rise: 0.8, up: 0.1 },
    ],
  },
  flame: {
    element: 'fire',
    frames: 16,
    fps: 18,
    loop: true,
    layers: [
      { name: 'glow', type: 'glow', size: 0.75, up: 0.35, opacity: 0.3 },
      { name: 'flame', type: 'fire', size: 0.17, count: 30, spread: 0.2, rise: 1.25, up: 0.08, roughness: 0.8, outline: true, halo: 0.3 },
      { name: 'embers', type: 'sparks', shape: 'dot', size: 0.022, count: 7, spread: 0.25, rise: 1.1, up: 0.2 },
    ],
  },
  dust: {
    element: 'steel',
    frames: 9,
    fps: 16,
    layers: [
      { name: 'puffs', type: 'smoke', smoke: true, size: 0.18, count: 9, spread: 0.5, rise: 0.1, up: 0.05, outline: true },
      { name: 'grit', type: 'sparks', shape: 'dot', smoke: true, size: 0.022, count: 8, spread: 0.75, rise: 0.3, end: 0.8 },
    ],
  },
  'level-up': {
    element: 'holy',
    frames: 24,
    fps: 22,
    layers: [
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 1.2, opacity: 0.55, behind: true },
      { name: 'ring', type: 'ring', plane: 'ground', size: 0.95, thickness: 0.1, end: 0.5, up: 0.02, behind: true },
      { name: 'sigil', type: 'sigil', plane: 'ground', size: 0.6, count: 8, thickness: 0.022, spin: 90, behind: true },
      { name: 'rays', type: 'rays', size: 0.15, count: 13, spread: 0.52, rise: 2.1, opacity: 0.7 },
      { name: 'ribbon', type: 'ribbon', size: 0.042, count: 3, spread: 0.52, rise: 1.5, spin: 420, halo: 0.7, end: 0.85 },
      { name: 'burst', type: 'flash', size: 0.8, count: 14, up: 0.5, end: 0.2, halo: 0.8 },
      { name: 'stars', type: 'sparks', shape: 'star', size: 0.075, count: 14, spread: 0.5, rise: 1.5, up: 0.1, halo: 0.5 },
    ],
  },
  // Spells
  meteor: {
    feel: { at: 0.4, shake: 1.4, stop: 0.08, light: 2.5 },
    element: 'fire', frames: 28, fps: 24,
    layers: [
      { name: 'warning', type: 'ring', plane: 'ground', size: 0.7, thickness: 0.05, end: 0.4, up: 0.02, behind: true },
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 1.4, opacity: 0.7, start: 0.38, end: 0.85, behind: true },
      { name: 'meteor', type: 'comet', size: 0.3, rise: 1.05, up: 0.15, end: 0.42, roughness: 0.8, halo: 0.6, outline: true },
      { name: 'crack', type: 'crack', size: 0.95, count: 8, thickness: 0.045, start: 0.4, up: 0.01, behind: true },
      { name: 'shockwave', type: 'ring', plane: 'ground', size: 1.3, thickness: 0.15, start: 0.4, end: 0.75, up: 0.02, behind: true },
      { name: 'smoke', type: 'smoke', smoke: true, size: 0.3, count: 9, spread: 0.75, rise: 0.45, up: 0.15, start: 0.45, outline: true },
      { name: 'blast', type: 'fire', size: 0.36, count: 24, spread: 0.75, rise: 0.4, up: 0.3, start: 0.4, end: 0.85, roughness: 0.9, halo: 0.5, outline: true },
      { name: 'debris', type: 'trails', size: 0.05, count: 11, spread: 1.3, up: 0.15, rise: 0.6, start: 0.4, end: 0.9, halo: 0.35, outline: true },
      { name: 'flash', type: 'flash', size: 1.15, count: 14, up: 0.2, start: 0.4, end: 0.52, halo: 0.9 },
      { name: 'rocks', type: 'sparks', shape: 'dot', smoke: true, size: 0.05, count: 12, spread: 1.1, up: 0.1, rise: 0.5, start: 0.42 },
    ],
  },
  beam: {
    feel: { at: 0.22, shake: 0.5, light: 1.8 },
    element: 'arcane', frames: 20, fps: 24,
    layers: [
      { name: 'charge', type: 'flash', size: 0.42, count: 8, forward: 0.25, up: 0.55, end: 0.35, halo: 0.6 },
      { name: 'gather', type: 'ring', plane: 'screen', size: 0.4, thickness: 0.08, forward: 0.25, up: 0.55, start: 0.12, end: 0.5 },
      { name: 'beam', type: 'beam', size: 0.17, drift: 1.45, forward: 0.25, up: 0.55, start: 0.15, halo: 1.3 },
      { name: 'arcs', type: 'bolt', size: 1, thickness: 0.026, count: 7, spread: 0.18, drift: 1.45, forward: 0.25, up: 0.55, start: 0.18, end: 0.92, halo: 0.5 },
      { name: 'arcs-2', type: 'bolt', size: 1, thickness: 0.02, count: 5, spread: 0.22, drift: 1.45, forward: 0.25, up: 0.55, start: 0.2, end: 0.95, seed: 6 },
      { name: 'hit-ring', type: 'ring', plane: 'screen', size: 0.55, thickness: 0.08, forward: 1.7, up: 0.55, start: 0.24, end: 0.7 },
      { name: 'hit', type: 'flash', size: 0.55, count: 14, forward: 1.7, up: 0.55, start: 0.22, end: 0.9, halo: 0.9 },
      { name: 'sparks', type: 'trails', size: 0.022, count: 13, spread: 0.55, forward: 1.65, up: 0.55, start: 0.25, rise: 0.25, halo: 0.3 },
    ],
  },
  'chain-lightning': {
    feel: { at: 0, shake: 0.35, stop: 0.03, light: 2 },
    element: 'lightning', frames: 10, fps: 18,
    layers: [
      { name: 'arc', type: 'bolt', size: 1, thickness: 0.055, count: 6, spread: 0.28, drift: 1.8, up: 0.55, end: 0.85, halo: 1 },
      { name: 'arc-2', type: 'bolt', size: 1, thickness: 0.025, count: 3, spread: 0.2, drift: 1.8, up: 0.55, start: 0.1, end: 0.9, halo: 0.5, seed: 4 },
      { name: 'hand', type: 'flash', size: 0.3, count: 7, up: 0.55, end: 0.6 },
      { name: 'hit', type: 'flash', size: 0.45, count: 8, forward: 1.8, up: 0.55, start: 0.1, end: 0.85, halo: 0.6 },
      { name: 'sparks', type: 'sparks', size: 0.028, count: 10, spread: 0.45, forward: 1.75, up: 0.55, start: 0.15, rise: 0.2 },
    ],
  },
  tornado: {
    element: 'nature', frames: 12, fps: 14, loop: true,
    layers: [
      { name: 'funnel', type: 'vortex', smoke: true, size: 1.6, spread: 0.5, thickness: 0.12, outline: true },
      { name: 'dust', type: 'smoke', smoke: true, size: 0.17, count: 9, spread: 0.45, rise: 0.05, up: 0.04, opacity: 0.85 },
      { name: 'debris', type: 'orbit', shape: 'dot', size: 0.035, count: 7, spread: 0.6, up: 0.55, rise: 0.8 },
    ],
  },
  'water-splash': {
    element: 'water', frames: 20, fps: 24,
    layers: [
      { name: 'pool', type: 'pool', size: 0.75, up: 0.01, opacity: 0.9, behind: true },
      { name: 'ring', type: 'ring', plane: 'ground', size: 1, thickness: 0.09, end: 0.65, up: 0.02, behind: true },
      { name: 'crown', type: 'trails', size: 0.07, count: 13, spread: 0.6, up: 0.05, rise: 0.75, end: 0.85, outline: true },
      { name: 'drops', type: 'sparks', shape: 'drop', size: 0.05, count: 14, spread: 0.85, up: 0.12, rise: 0.4, start: 0.1 },
    ],
  },
  earthquake: {
    feel: { at: 0, shake: 1.6, stop: 0.04 },
    element: 'earth', frames: 24, fps: 24,
    layers: [
      { name: 'crack', type: 'crack', size: 1.25, count: 9, thickness: 0.06, up: 0.01, colors: ['#8a5a30', '#4a2a16', '#24140c'], behind: true },
      { name: 'shockwave', type: 'ring', plane: 'ground', size: 1.35, thickness: 0.14, end: 0.5, up: 0.02, behind: true },
      { name: 'dust', type: 'smoke', smoke: true, size: 0.26, count: 11, spread: 0.8, rise: 0.12, up: 0.06, outline: true },
      { name: 'rocks', type: 'shards', size: 0.62, count: 10, spread: 0.7, thickness: 0.13, outline: true, colors: ['#e8d2a8', '#b58a58', '#7a5230', '#452a18'] },
      { name: 'pebbles', type: 'trails', size: 0.035, count: 13, spread: 1.15, up: 0.05, rise: 0.6, end: 0.85, outline: true },
    ],
  },
  blizzard: {
    element: 'ice', frames: 16, fps: 14, loop: true,
    layers: [
      { name: 'frost', type: 'pool', size: 1, up: 0.01, opacity: 0.55, colors: ['#ffffff', '#d5f3ff', '#a5dcf5'], behind: true },
      { name: 'mist', type: 'smoke', smoke: true, size: 0.17, count: 9, spread: 0.85, rise: 0.05, up: 0.08, opacity: 0.6 },
      { name: 'icicles', type: 'sparks', size: 0.06, count: 15, spread: 0.85, up: 1.9, rise: -1.9, drift: 0, outline: true },
      { name: 'flakes', type: 'sparks', shape: 'star', size: 0.04, count: 16, spread: 0.95, up: 1.6, rise: -1.6 },
    ],
  },
  shield: {
    element: 'lightning', frames: 14, fps: 12, loop: true,
    layers: [
      { name: 'dome', type: 'dome', size: 0.72, up: 0.5, halo: 0.6 },
      { name: 'motes', type: 'sparks', shape: 'dot', size: 0.022, count: 7, spread: 0.6, rise: 0.8, up: 0.1 },
    ],
  },
  aura: {
    element: 'holy', frames: 14, fps: 14, loop: true,
    layers: [
      { name: 'light', type: 'glow', plane: 'ground', size: 0.8, opacity: 0.5, behind: true },
      { name: 'ring', type: 'sigil', plane: 'ground', size: 0.55, count: 6, thickness: 0.02, spin: 60, halo: 0.5, behind: true },
      { name: 'rays', type: 'rays', size: 0.1, count: 10, spread: 0.5, rise: 1.3, opacity: 0.5 },
      { name: 'wisps', type: 'ribbon', size: 0.032, count: 3, spread: 0.5, up: 0.05, rise: 1.15, spin: 300, halo: 0.6 },
      { name: 'motes', type: 'sparks', shape: 'dot', size: 0.022, count: 10, spread: 0.45, rise: 1.2 },
    ],
  },
  teleport: {
    element: 'arcane', frames: 18, fps: 24,
    layers: [
      { name: 'ribbon', type: 'ribbon', size: 0.045, count: 3, spread: 0.5, rise: 1.8, spin: 540, halo: 0.6 },
      { name: 'rays', type: 'rays', size: 0.12, count: 10, spread: 0.55, rise: 1.8, opacity: 0.6 },
      { name: 'ring', type: 'ring', plane: 'ground', size: 0.8, thickness: 0.09, end: 0.6, up: 0.02, behind: true },
      { name: 'pillar', type: 'beam', size: 0.15, rise: 1.9, up: 0, halo: 1.3, end: 0.7 },
      { name: 'burst', type: 'flash', size: 0.75, count: 12, up: 0.1, end: 0.35, halo: 0.8 },
      { name: 'swirl', type: 'orbit', size: 0.045, count: 9, spread: 0.55, up: 0.2, rise: 1.2 },
      { name: 'motes', type: 'sparks', shape: 'star', size: 0.05, count: 14, spread: 0.55, rise: 1.4, start: 0.2 },
    ],
  },
  'blood-hit': {
    feel: { at: 0, shake: 0.2, stop: 0.05 },
    element: 'blood', frames: 14, fps: 26,
    layers: [
      { name: 'pool', type: 'pool', size: 0.4, up: 0.01, start: 0.3, behind: true },
      { name: 'burst', type: 'fire', size: 0.1, count: 16, spread: 0.24, up: 0.55, end: 0.4, roughness: 0.6, outline: true },
      { name: 'splashes', type: 'trails', size: 0.05, count: 9, spread: 0.7, up: 0.55, rise: 0.2, end: 0.9, outline: true },
      { name: 'drops', type: 'trails', size: 0.026, count: 13, spread: 0.9, up: 0.55, rise: 0.3, seed: 3 },
    ],
  },
  // Weapon trails
  'dagger-slash': {
    feel: { at: 0.15, shake: 0.12, stop: 0.03 }, element: 'steel', frames: 10, fps: 30,
    layers: [
      { name: 'cut', type: 'slash', size: 0.62, thickness: 0.15, angle: 80, arc: -160, tilt: -8, up: 0.55, end: 0.65, halo: 0.4 },
      { name: 'back-cut', type: 'slash', size: 0.66, thickness: 0.13, angle: -80, arc: 160, tilt: -38, up: 0.55, start: 0.25, halo: 0.4 },
      { name: 'glint', type: 'flash', size: 0.24, count: 6, forward: 0.6, up: 0.55, start: 0.2, end: 0.6, halo: 0.8 },
    ],
  },
  'axe-cleave': {
    feel: { at: 0.32, shake: 0.7, stop: 0.09 }, element: 'steel', frames: 15, fps: 26,
    layers: [
      { name: 'gash', type: 'crack', size: 0.5, count: 5, thickness: 0.05, forward: 0.95, up: 0.01, start: 0.3, colors: ['#8a5a30', '#4a2a16', '#24140c'], behind: true },
      { name: 'dust', type: 'smoke', smoke: true, size: 0.13, count: 9, spread: 0.4, rise: 0.12, forward: 0.95, up: 0.05, start: 0.3, outline: true },
      { name: 'wind', type: 'slash', size: 1.16, thickness: 0.1, angle: 110, arc: -200, tilt: 8, up: 0.45, start: 0.06, opacity: 0.5, roughness: 1.6 },
      { name: 'swing', type: 'slash', size: 1.02, thickness: 0.52, angle: 115, arc: -205, tilt: 8, up: 0.45, end: 0.85, halo: 0.5, roughness: 1.1 },
      { name: 'hit', type: 'flash', size: 0.5, count: 12, forward: 0.98, up: 0.2, start: 0.3, end: 0.6, halo: 0.8 },
      { name: 'chips', type: 'trails', size: 0.032, count: 10, spread: 0.6, rise: 0.4, forward: 0.95, up: 0.1, start: 0.3, outline: true },
    ],
  },
  'spear-thrust': {
    feel: { at: 0.2, shake: 0.25, stop: 0.05 }, element: 'steel', frames: 11, fps: 30,
    layers: [
      { name: 'lines', type: 'thrust', size: 0.022, count: 6, spread: 0.17, drift: 1.35, forward: 0.15, up: 0.55, start: 0.05, opacity: 0.7 },
      { name: 'lance', type: 'thrust', size: 0.1, drift: 1.6, forward: 0.15, up: 0.55, halo: 0.6 },
      { name: 'ring', type: 'ring', plane: 'screen', size: 0.26, thickness: 0.05, forward: 1.35, up: 0.55, start: 0.2, end: 0.85 },
      { name: 'point', type: 'flash', size: 0.36, count: 8, forward: 1.7, up: 0.55, start: 0.18, end: 0.65, halo: 0.8 },
    ],
  },
  'claw-swipe': {
    feel: { at: 0.2, shake: 0.35, stop: 0.05 }, element: 'blood', frames: 12, fps: 28,
    layers: [
      { name: 'claw-1', type: 'slash', size: 0.66, thickness: 0.13, angle: 75, arc: -150, tilt: 8, up: 0.7, halo: 0.3 },
      { name: 'claw-2', type: 'slash', size: 0.86, thickness: 0.16, angle: 80, arc: -160, tilt: 8, up: 0.55, start: 0.03, halo: 0.4 },
      { name: 'claw-3', type: 'slash', size: 1.06, thickness: 0.13, angle: 75, arc: -150, tilt: 8, up: 0.4, start: 0.07, halo: 0.3 },
      { name: 'drops', type: 'trails', size: 0.024, count: 9, spread: 0.45, rise: 0.15, forward: 0.8, up: 0.55, start: 0.2 },
    ],
  },
  combo: {
    feel: { at: 0.72, shake: 0.8, stop: 0.1 }, element: 'steel', frames: 27, fps: 28,
    layers: [
      { name: 'first', type: 'slash', size: 0.9, thickness: 0.26, angle: 100, arc: -200, tilt: 5, up: 0.5, end: 0.38, halo: 0.4, roughness: 0.8 },
      { name: 'second', type: 'slash', size: 0.95, thickness: 0.28, angle: -100, arc: 200, tilt: -28, up: 0.5, start: 0.3, end: 0.68, halo: 0.4, roughness: 0.8 },
      { name: 'wind', type: 'slash', size: 1.2, thickness: 0.09, angle: 150, arc: -300, up: 0.45, start: 0.63, opacity: 0.55, roughness: 1.4 },
      { name: 'finish', type: 'slash', size: 1.08, thickness: 0.46, angle: 150, arc: -300, up: 0.45, start: 0.6, halo: 0.7, roughness: 1 },
      { name: 'burst', type: 'flash', size: 0.62, count: 12, forward: 0.9, up: 0.45, start: 0.7, end: 0.85, halo: 0.9 },
      { name: 'sparks', type: 'trails', size: 0.026, count: 12, spread: 0.65, rise: 0.3, forward: 0.8, up: 0.45, start: 0.7, halo: 0.3 },
    ],
  },
  // Surroundings
  torch: {
    element: 'fire', frames: 16, fps: 16, loop: true,
    layers: [
      { name: 'light', type: 'glow', size: 0.6, up: 0.18, opacity: 0.4 },
      { name: 'flame', type: 'fire', size: 0.085, count: 24, spread: 0.075, rise: 0.62, up: 0.05, roughness: 0.7, outline: true, halo: 0.5 },
      { name: 'embers', type: 'sparks', shape: 'dot', size: 0.012, count: 6, spread: 0.1, rise: 0.9, up: 0.15 },
    ],
  },
  waterfall: {
    element: 'water', frames: 18, fps: 16, loop: true,
    layers: [
      { name: 'pool', type: 'pool', size: 0.85, up: 0.01, opacity: 0.85, behind: true },
      { name: 'water', type: 'fall', size: 1.9, spread: 0.42 },
      { name: 'foam', type: 'smoke', size: 0.11, count: 13, spread: 0.48, rise: 0.12, up: 0.03, colors: ['#ffffff', '#d5f3ff', '#9fd4ee'] },
      { name: 'spray', type: 'trails', size: 0.024, count: 12, spread: 0.7, rise: 0.4, up: 0.05 },
      { name: 'haze', type: 'mist', size: 1, up: 0.1, opacity: 0.35 },
    ],
  },
  fog: {
    element: 'steel', frames: 32, fps: 10, loop: true,
    layers: [
      { name: 'low', type: 'mist', smoke: true, size: 1.8, up: 0.05, opacity: 0.6 },
      { name: 'high', type: 'mist', smoke: true, size: 1.45, up: 0.3, opacity: 0.4 },
    ],
  },
  snow: {
    element: 'ice', frames: 32, fps: 12, loop: true,
    layers: [
      { name: 'far', type: 'sparks', shape: 'dot', size: 0.016, count: 34, spread: 1.7, up: 2, rise: -2, opacity: 0.6, colors: ['#ffffff', '#dff3ff'] },
      { name: 'near', type: 'sparks', shape: 'dot', size: 0.028, count: 24, spread: 1.6, up: 2, rise: -2, drift: 0, colors: ['#ffffff', '#eaf7ff'] },
      { name: 'crystals', type: 'sparks', shape: 'star', size: 0.026, count: 9, spread: 1.5, up: 1.9, rise: -1.9 },
    ],
  },
  ash: {
    element: 'fire', frames: 32, fps: 12, loop: true,
    layers: [
      { name: 'haze', type: 'mist', smoke: true, size: 1.7, up: 0.1, opacity: 0.5 },
      { name: 'flakes', type: 'sparks', shape: 'dot', size: 0.03, count: 46, spread: 1.65, up: 2, rise: -2, colors: ['#c9bfb8', '#8d827d', '#5b5250'] },
      { name: 'embers', type: 'sparks', shape: 'dot', size: 0.018, count: 16, spread: 1.5, rise: 1.7, halo: 0.6 },
    ],
  },
  portal: {
    element: 'arcane', frames: 24, fps: 16, loop: true,
    layers: [
      { name: 'ground-light', type: 'glow', plane: 'ground', size: 1, opacity: 0.55, behind: true },
      { name: 'gate', type: 'portal', size: 0.85, up: 0.95, roughness: 0.7, halo: 1.2 },
      { name: 'motes', type: 'sparks', shape: 'dot', size: 0.022, count: 14, spread: 0.6, rise: 1.6, up: 0.1, halo: 0.4 },
    ],
  },
  // What a character suffers or enjoys for a while: loops to lay over it
  burning: {
    element: 'fire', frames: 16, fps: 18, loop: true,
    layers: [
      { name: 'blaze', type: 'fire', size: 0.19, count: 44, spread: 0.36, rise: 1.15, up: 0.15, roughness: 1, outline: true, halo: 0.5, behind: true },
      { name: 'flames', type: 'fire', size: 0.085, count: 26, spread: 0.33, rise: 0.55, up: 0.06, roughness: 0.7, halo: 0.3 },
      { name: 'embers', type: 'sparks', shape: 'dot', size: 0.02, count: 9, spread: 0.35, rise: 1.2, up: 0.2 },
    ],
  },
  frozen: {
    element: 'ice', frames: 14, fps: 12, loop: true,
    layers: [
      { name: 'frost', type: 'pool', size: 0.55, up: 0.01, opacity: 0.8, behind: true },
      { name: 'crystals', type: 'shards', size: 0.72, count: 11, spread: 0.36, thickness: 0.1, outline: true },
      { name: 'mist', type: 'smoke', smoke: true, size: 0.09, count: 7, spread: 0.4, rise: 0.1, up: 0.06, opacity: 0.6 },
      { name: 'glints', type: 'sparks', shape: 'star', size: 0.045, count: 6, spread: 0.4, rise: 0.7, up: 0.2 },
    ],
  },
  poisoned: {
    element: 'poison', frames: 14, fps: 12, loop: true,
    layers: [
      { name: 'fumes', type: 'smoke', smoke: true, size: 0.1, count: 8, spread: 0.25, rise: 0.5, up: 0.98, opacity: 0.75, outline: true },
      { name: 'bubbles', type: 'sparks', shape: 'dot', size: 0.045, count: 8, spread: 0.35, rise: 1, up: 0.2, outline: true },
      { name: 'drips', type: 'sparks', shape: 'drop', size: 0.035, count: 6, spread: 0.3, up: 0.7, rise: -0.7 },
    ],
  },
  bleeding: {
    element: 'blood', frames: 12, fps: 14, loop: true,
    layers: [
      { name: 'pool', type: 'pool', size: 0.32, up: 0.01, behind: true },
      { name: 'drips', type: 'sparks', shape: 'drop', size: 0.055, count: 9, spread: 0.24, up: 0.6, rise: -0.6, outline: true },
    ],
  },
  stunned: {
    element: 'holy', frames: 12, fps: 14, loop: true,
    layers: [
      { name: 'stars', type: 'orbit', shape: 'star', size: 0.085, count: 4, spread: 0.27, up: 1.27, rise: 0, outline: true, halo: 0.4 },
      { name: 'dizzy', type: 'orbit', size: 0.022, count: 4, spread: 0.27, up: 1.27, rise: 0, opacity: 0.8 },
    ],
  },
  sleeping: {
    element: 'lightning', frames: 18, fps: 10, loop: true,
    layers: [{ name: 'zzz', type: 'sparks', shape: 'zed', size: 0.1, count: 3, spread: 0.02, up: 1.05, rise: 0.8, outline: true }],
  },
  buff: {
    element: 'nature', frames: 14, fps: 14, loop: true,
    layers: [
      { name: 'light', type: 'glow', plane: 'ground', size: 0.6, opacity: 0.45, behind: true },
      { name: 'rays', type: 'rays', size: 0.1, count: 9, spread: 0.42, rise: 1.2, opacity: 0.45 },
      { name: 'arrows', type: 'sparks', shape: 'arrow', size: 0.085, count: 6, spread: 0.4, rise: 1, up: 0.1, outline: true, halo: 0.3 },
    ],
  },
  debuff: {
    element: 'shadow', frames: 14, fps: 14, loop: true,
    layers: [
      { name: 'murk', type: 'pool', size: 0.5, up: 0.01, opacity: 0.6, behind: true },
      { name: 'arrows', type: 'sparks', shape: 'arrow', size: 0.085, count: 6, spread: 0.4, up: 1.1, rise: -1.1, outline: true },
    ],
  },
};

/** Turns a preset into plain editable layers. */
export function presetRecipe(preset: string, element?: VfxElement): Pick<PaintedVfxRecipe, 'layers' | 'frames' | 'fps' | 'loop' | 'feel'> {
  const found = PAINTED_VFX_PRESETS[preset];
  if (!found) throw new Error(`Unknown effect preset "${preset}". Available: ${Object.keys(PAINTED_VFX_PRESETS).join(', ')}`);
  const look = VFX_ELEMENTS[element ?? found.element];
  return {
    frames: found.frames,
    fps: found.fps,
    loop: found.loop ?? false,
    ...(found.feel ? { feel: { ...found.feel } } : {}),
    layers: found.layers.map(({ smoke, ...layer }) => ({ ...layer, colors: [...(layer.colors ?? (smoke ? look.smoke : look.colors))] })),
  };
}

/** How much an effect shines in the game, 0..1: light and energy do, dust, water and blood do not. */
export function vfxGlow(recipe: Pick<PaintedVfxRecipe, 'layers' | 'look'>): number {
  const bright = ['glow', 'rays', 'flash', 'bolt', 'beam', 'portal'];
  const most = Math.max(0, ...recipe.layers.filter((l) => !l.hidden).map((l) => (bright.includes(l.type) || l.blend === 'add' ? 1 : Math.min(1, (l.halo ?? 0) * 2))));
  // Paper, clay and ink do not shine by themselves.
  return Math.round(most * (['flat', 'clay'].includes(recipe.look ?? '') ? 0 : recipe.look === 'comic' ? 0.4 : 1) * 100) / 100;
}

/** Pixels of one character height, the unit of all layer values. Same scale as render_sprites.py, where a character fills 80% of the base size. */
export function vfxUnit(gridSize: number, elevation: number): number {
  return (gridSize * 0.8) / Math.max(0.5, Math.cos((elevation * Math.PI) / 180) + 0.12);
}

/** Moves layers to a point given in pixels ahead, to the right and up. */
export function moveLayers<T extends { forward?: number; side?: number; up?: number }>(layers: T[], [ahead, right, up]: readonly number[], unit: number): T[] {
  return layers.map((l) => ({ ...l, forward: (l.forward ?? 0) + ahead / unit, side: (l.side ?? 0) + right / unit, up: (l.up ?? 0) + up / unit }));
}

/** Effects that look different when the character turns. */
export function isDirectional(layers: PaintedVfxLayer[]): boolean {
  return layers.some((l) => l.type === 'slash' || l.forward || l.side || l.drift);
}

const FACING: Record<PixelDirection, [number, number]> = {
  S: [0, -1], SE: [0.7071, -0.7071], E: [1, 0], NE: [0.7071, 0.7071],
  N: [0, 1], NW: [-0.7071, 0.7071], W: [-1, 0], SW: [-0.7071, -0.7071],
};

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
const TAU = Math.PI * 2;

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647 - 1021);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise 0..1. With a period, rows repeat, so scrolling by the period loops without a seam. */
function noise(x: number, y: number, seed: number, period = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const row = (v: number) => (period ? ((v % period) + period) % period : v);
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const y0 = row(yi);
  const y1 = row(yi + 1);
  const top = hash(xi, y0, seed) * (1 - u) + hash(xi + 1, y0, seed) * u;
  const low = hash(xi, y1, seed) * (1 - u) + hash(xi + 1, y1, seed) * u;
  return top * (1 - v) + low * v;
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export interface VfxCanvasPad {
  x: number;
  top: number;
  bottom: number;
}

export interface RenderedVfx {
  width: number;
  height: number;
  /** Pivot (ground point under the effect) in pixels from the top left */
  pivot: { x: number; y: number };
  frames: Partial<Record<PixelDirection, Uint8ClampedArray[]>>;
  warnings: string[];
}

class Painter {
  readonly w: number;
  readonly h: number;
  readonly cx: number;
  readonly cy: number;
  /** Pixels per character height */
  readonly unit: number;
  private readonly sin: number;
  private readonly cos: number;
  private readonly heat: Float32Array;
  private readonly field: Float32Array;
  private light: Float32Array;
  private spare: Float32Array;
  /** Premultiplied color, 0..1 */
  readonly out: Float32Array;
  private box = [0, 0, 0, 0];
  private base = -1;
  private facing: [number, number] = FACING.S;
  private readonly style: Style;
  private readonly lowpoly: boolean;

  constructor(private readonly recipe: PaintedVfxRecipe) {
    this.style = STYLES[recipe.look ?? 'soft'] ?? SOFT;
    this.lowpoly = recipe.look === 'lowpoly';
    const e = (recipe.elevation * Math.PI) / 180;
    this.sin = Math.sin(e);
    this.cos = Math.cos(e);
    this.unit = vfxUnit(recipe.gridSize, recipe.elevation);
    this.w = Math.ceil(this.unit * 2.3) * 2;
    this.cx = this.w / 2;
    this.cy = Math.ceil(this.unit * 2.5 * Math.max(1, this.cos / 0.767)); // from a low angle heights are drawn longer
    this.h = this.cy + Math.ceil(this.unit * 1.5);
    const n = this.w * this.h;
    this.heat = new Float32Array(n);
    this.field = new Float32Array(n);
    this.light = new Float32Array(n);
    this.spare = new Float32Array(n);
    this.out = new Float32Array(n * 4);
  }

  face(dir: PixelDirection) {
    this.facing = FACING[dir];
  }

  /** Screen position of a point given in character heights. */
  project(forward: number, side: number, up: number): [number, number] {
    const [fx, fy] = this.facing;
    const x = forward * fx + side * fy;
    const y = forward * fy - side * fx;
    return [this.cx + x * this.unit, this.cy - (y * this.sin + up * this.cos) * this.unit];
  }

  private begin(base: number) {
    this.base = base;
    this.heat.fill(base);
    this.box = [this.w, this.h, -1, -1];
  }

  private grow(x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
    const r: [number, number, number, number] = [
      Math.max(0, Math.floor(x0)),
      Math.max(0, Math.floor(y0)),
      Math.min(this.w - 1, Math.ceil(x1)),
      Math.min(this.h - 1, Math.ceil(y1)),
    ];
    if (r[2] >= r[0] && r[3] >= r[1]) {
      this.box = [Math.min(this.box[0], r[0]), Math.min(this.box[1], r[1]), Math.max(this.box[2], r[2]), Math.max(this.box[3], r[3])];
    }
    return r;
  }

  /** Round puff that keeps its own light and shadow side. */
  private puff(px: number, py: number, r: number, own = 1, bias = 0) {
    if (r < 0.6) return;
    const [x0, y0, x1, y1] = this.grow(px - r * 2, py - r * 2, px + r * 2, py + r * 2);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - px) / r;
        const dy = (y + 0.5 - py) / r;
        const d = Math.sqrt(dx * dx + dy * dy);
        const v = 1 - d;
        const i = y * this.w + x;
        if (v > this.heat[i]) this.heat[i] = v;
        // Later puffs lie in front, so they cover the shading of earlier ones.
        if (v > 0) this.light[i] = (-dx * 0.42 - dy * 0.6 + Math.sqrt(1 - d * d) * 0.62) * own + bias;
      }
    }
  }

  /** Blob that melts together with its neighbors. */
  private flame(px: number, py: number, r: number, strength: number) {
    if (r < 0.6) return;
    const [x0, y0, x1, y1] = this.grow(px - r * 1.7, py - r * 1.7, px + r * 1.7, py + r * 1.7);
    const k = 1 / (r * 1.7) ** 2;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = ((x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2) * k;
        if (d < 1) this.heat[y * this.w + x] += strength * (1 - d) ** 3;
      }
    }
  }

  /** Tapered stroke. */
  private stroke(ax: number, ay: number, bx: number, by: number, wa: number, wb: number) {
    const m = Math.max(wa, wb, 1) * 2;
    const [x0, y0, x1, y1] = this.grow(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m);
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy || 1e-6;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = clamp(((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len);
        const d = Math.hypot(x + 0.5 - ax - dx * t, y + 0.5 - ay - dy * t);
        const v = 1 - d / Math.max(0.7, wa + (wb - wa) * t);
        const i = y * this.w + x;
        if (v > this.heat[i]) this.heat[i] = v;
      }
    }
  }

  /** Fills a rectangle; the callback returns the field, and the light when the layer uses it. */
  private area(x0: number, y0: number, x1: number, y1: number, value: (x: number, y: number) => number, light?: (x: number, y: number) => number) {
    const b = this.grow(x0, y0, x1, y1);
    for (let y = b[1]; y <= b[3]; y++) {
      for (let x = b[0]; x <= b[2]; x++) {
        const i = y * this.w + x;
        const v = Math.max(-1, value(x + 0.5, y + 0.5));
        if (v > this.heat[i]) this.heat[i] = v;
        if (light && v > -0.5) this.light[i] = light(x + 0.5, y + 0.5);
      }
    }
  }

  /** One particle. (px, py) is where it was a moment ago. */
  private mark(shape: NonNullable<PaintedVfxLayer['shape']>, x: number, y: number, r: number, px: number, py: number, down = false) {
    const line = (ax: number, ay: number, bx: number, by: number, wide: number, end = wide) => this.stroke(x + ax * r, y + ay * r, x + bx * r, y + by * r, wide * r, end * r);
    if (shape === 'dot') this.puff(x, y, r);
    else if (shape === 'streak') this.stroke(x, y, px, py, r, r * 0.15);
    else if (shape === 'drop') {
      this.puff(x, y, r);
      const len = Math.hypot(px - x, py - y);
      const [bx, by] = len > 0.5 ? [(px - x) / len, (py - y) / len] : [0, -1];
      line(bx * 0.1, by * 0.1, bx * 2, by * 2, 0.85, 0.05);
    } else if (shape === 'arrow') {
      const s = down ? -1 : 1;
      for (const k of [-0.45, 0.45]) for (const side of [-1, 1]) line(0, (k - 0.5) * s, side, (k + 0.25) * s, 0.3);
    } else if (shape === 'zed') {
      line(-0.8, -0.8, 0.8, -0.8, 0.24);
      line(0.8, -0.8, -0.8, 0.8, 0.24);
      line(-0.8, 0.8, 0.8, 0.8, 0.24);
    } else {
      for (const [vx, vy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.stroke(x, y, x + vx * r * 1.5, y + vy * r * 1.5, r * (shape === 'plus' ? 0.36 : 0.42), shape === 'plus' ? r * 0.36 : 0.4);
    }
  }

  /** Low poly circles have corners. */
  private corner(angle: number, sides = 14): number {
    if (!this.lowpoly) return 1;
    const step = TAU / sides;
    return Math.cos(((((angle % step) + step) % step) - step / 2)) / Math.cos(step / 2);
  }

  /** Crystal with a bright and a dark face. */
  private crystal(ax: number, ay: number, bx: number, by: number, width: number) {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 2) return;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const m = width * 2;
    const [x0, y0, x1, y1] = this.grow(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const rx = x + 0.5 - ax;
        const ry = y + 0.5 - ay;
        const t = (rx * ux + ry * uy) / len;
        const side = rx * -uy + ry * ux;
        // Distance to the outline, so edges keep the same sharpness everywhere.
        const inside = Math.min((t < 0.68 ? 0.72 + t * 0.41 : ((1 - t) / 0.32) * 1) * width - Math.abs(side), t * len + width * 0.2);
        const v = Math.max(-1, inside / width);
        const i = y * this.w + x;
        if (v > this.heat[i] && (v > 0 || this.heat[i] < 0)) {
          this.heat[i] = v;
          const ridge = clamp(Math.max(0.8, width * 0.09) - Math.abs(side) + 0.5);
          const face = 0.3 + 0.42 * clamp(0.5 - side * (uy < 0 ? 1 : -1));
          this.light[i] = face + (0.98 - face) * ridge;
        }
      }
    }
  }

  /** Runs `shape` over a flat disc; the callback gets plane coordinates in character heights. */
  private plane(l: PaintedVfxLayer, reach: number, shape: (a: number, b: number) => number) {
    const [ox, oy] = this.project(l.forward ?? 0, l.side ?? 0, l.up ?? 0);
    const u = this.unit;
    let ax = 1;
    let ay = 0;
    let bx = 0;
    let by = -1;
    if (l.type === 'slash' || l.plane !== 'screen') {
      const tilt = (clamp(l.tilt ?? 0, -60, 60) * Math.PI) / 180;
      const [fx, fy] = this.facing;
      ax = fx;
      ay = -fy * this.sin;
      bx = fy * Math.cos(tilt);
      by = fx * this.sin * Math.cos(tilt) - Math.sin(tilt) * this.cos;
    }
    const det = ax * by - ay * bx;
    if (Math.abs(det) < 1e-3) return;
    const ex = reach * u * Math.hypot(ax, bx);
    const ey = reach * u * Math.hypot(ay, by);
    const [x0, y0, x1, y1] = this.grow(ox - ex, oy - ey, ox + ex, oy + ey);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const sx = (x + 0.5 - ox) / u;
        const sy = (y + 0.5 - oy) / u;
        const v = shape((sx * by - sy * bx) / det, (sy * ax - sx * ay) / det);
        const i = y * this.w + x;
        if (v > this.heat[i]) this.heat[i] = Math.max(-1, v);
      }
    }
  }

  paint(l: PaintedVfxLayer, t: number, frame: number) {
    const start = l.start ?? 0;
    const end = l.end ?? 1;
    if (t < start || t > end || end <= start) return;
    const u = (t - start) / (end - start);
    const steady = this.recipe.loop && start === 0 && end === 1;
    const U = this.unit;
    const seed = (this.recipe.seed ?? 1) * 97 + (l.seed ?? 0) * 31 + l.name.length * 7 + l.name.charCodeAt(0);
    const rnd = (i: number, k: number) => hash(i + 1, k + 1, seed);
    const size = l.size;
    const count = l.count ?? 8;
    const spread = l.spread ?? 0;
    const rise = l.rise ?? 0;
    const drift = l.drift ?? 0;
    const thick = l.thickness ?? 0.08;
    const at: [number, number, number] = [l.forward ?? 0, l.side ?? 0, l.up ?? 0];
    let rough = l.roughness ?? 0.35;
    let lit = false;
    let veil = 1;
    let floor = 0;
    let bands: number[] | undefined;
    /** Noise features per character height, and their upward scroll over the clip */
    let grain = 7;
    let scroll = 0;
    /** How far turbulence pulls the shape about, in character heights, and how much of it swirls inside */
    let warp = 0;
    let veins = 0;
    /** Long upright folds instead of round ones */
    let tongues = false;
    let gone = steady ? 0 : smooth(0.55, 1, u);

    /** Position on the life of particle i; looping layers restart particles one after another. */
    const life = (i: number) => (steady ? (u + (i + rnd(i, 9) * 0.6) / count) % 1 : clamp(u * 1.25 - rnd(i, 9) * 0.25));

    switch (l.type) {
      case 'glow': {
        const [x, y] = this.project(...at);
        const ground = l.plane === 'ground';
        const pulse = steady ? 0.9 + 0.1 * Math.sin(u * TAU) : Math.sin(Math.PI * Math.min(1, u * 0.95 + 0.05));
        this.softGlow(x, y, size * U, ground ? this.sin : 1, ground && l.colors.length > 3 ? l.colors.slice(1) : l.colors, (l.opacity ?? 1) * pulse);
        return;
      }
      case 'flash': {
        this.begin(-1);
        const [x, y] = this.project(...at);
        const r = size * U * (0.45 + 0.55 * easeOut(u * 2.2));
        for (let i = 0; i < count; i++) {
          const a = ((i + (rnd(i, 1) - 0.5) * 0.5) / count) * TAU + (l.angle ?? 0) * (Math.PI / 180);
          // Long and short spikes in turn; they leave the center as the flash dies.
          const len = r * (i % 2 && count > 5 ? 0.42 : 0.78) * (0.8 + 0.4 * rnd(i, 2));
          const gap = len * smooth(0.35, 1, u) * 0.8;
          this.stroke(x + Math.cos(a) * gap, y + Math.sin(a) * gap * 0.9, x + Math.cos(a) * len, y + Math.sin(a) * len * 0.9, r * 0.17 * (1 - u * 0.85), 0.4);
        }
        this.puff(x, y, r * 0.36 * (1 - smooth(0.1, 0.9, u)));
        rough = 0;
        bands = [0, 0.12, 0.3, 0.5];
        gone = smooth(0.5, 1, u) * 0.8;
        break;
      }
      case 'fire': {
        this.begin(0);
        for (let i = 0; i < count; i++) {
          const p = life(i);
          if (p >= 1) continue;
          const a = rnd(i, 1) * TAU;
          const dist = Math.sqrt(rnd(i, 2)) * spread;
          const burst = steady ? 1 : easeOut(p * 1.6);
          const tall = steady && rise > 0.5;
          const converge = rise > 0.5 ? 1 - p * 0.9 : 1;
          const [x, y] = this.project(
            at[0] + Math.cos(a) * dist * burst * converge + drift * p,
            at[1] + Math.sin(a) * dist * burst * converge,
            at[2] + (rnd(i, 3) - 0.35) * spread * burst * 0.8 + rise * p
          );
          const fade = tall ? Math.min(1, 0.55 + p * 4) * (1 - p) ** 0.95 : steady ? Math.min(1, p * 6) * (1 - p) ** 0.7 : (0.45 + 0.55 * easeOut(p * 3)) * (1 - p) ** 0.55;
          this.flame(x, y, size * U * (0.7 + 0.5 * rnd(i, 4)) * fade, (tall ? 0.7 + p * 0.5 : (steady ? 0.85 : 1.05) * (1 - p * 0.45)));
        }
        floor = 0.16;
        // A burst cools down: white and yellow go first, dark red stays last.
        const cold = steady ? 1 : 1 + 2.4 * smooth(0.12, 0.85, u);
        bands = [0, 0.24 * cold, 0.85 * cold, 1.75 * cold];
        grain = 9;
        scroll = drift ? 0 : 1;
        gone *= 0.8;
        warp = Math.min(0.13, size * 0.42) * (0.6 + rough * 0.5);
        tongues = steady && rise > 0.5;
        veins = steady ? 0.35 : 0.6;
        break;
      }
      case 'smoke': {
        this.begin(-1);
        lit = true;
        const puffs: Array<[number, number, number]> = [];
        for (let i = 0; i < count; i++) {
          const p = life(i);
          if (p >= 1) continue;
          const a = ((i + rnd(i, 1) * 0.7) / count) * TAU * 2.4;
          const dist = Math.sqrt((i + 0.5) / count) * spread * (steady ? 1 : 0.35 + 0.65 * easeOut(p * 1.3));
          const [x, y] = this.project(
            at[0] + Math.cos(a) * dist + drift * p,
            at[1] + Math.sin(a) * dist,
            at[2] + rise * p + rnd(i, 3) * size * 0.8
          );
          const grown = steady ? Math.sin(Math.PI * p) ** 0.6 : easeOut(p * 2.2) * (1 - 0.55 * smooth(0.5, 1, p));
          // Big puffs inside, small ones around them
          const r = size * U * (0.7 + 0.45 * rnd(i, 4)) * (1.3 - 0.65 * Math.sqrt((i + 0.5) / count)) * grown;
          puffs.push([x, y, r]);
          // Small bumps on the rim turn the ball into a cloud.
          for (let k = 0; k < 5; k++) {
            const b = (k / 5) * TAU + rnd(i, 20 + k) * 1.1 + p * 0.8;
            puffs.push([x + Math.cos(b) * r * 0.72, y + Math.sin(b) * r * 0.62, r * (0.38 + 0.26 * rnd(i, 30 + k))]);
          }
        }
        // The cloud is lit as one body, not every puff like a ball of its own.
        const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
        for (const [x, y, r] of puffs) {
          lo[0] = Math.min(lo[0], x - r); lo[1] = Math.min(lo[1], y - r);
          hi[0] = Math.max(hi[0], x + r); hi[1] = Math.max(hi[1], y + r);
        }
        for (const [x, y, r] of puffs.sort((a, b) => a[1] + a[2] * 0.4 - b[1] - b[2] * 0.4)) {
          const nx = (2 * x - lo[0] - hi[0]) / (hi[0] - lo[0] || 1);
          const ny = (2 * y - lo[1] - hi[1]) / (hi[1] - lo[1] || 1);
          this.puff(x, y, r, 0.72, 0.1 - nx * 0.2 - ny * 0.32);
        }
        rough *= 0.9;
        gone *= 0.75;
        warp = Math.min(0.03, size * 0.09);
        break;
      }
      case 'rays': {
        // Shafts of light: standing in a circle, or shooting out of one point when they face the viewer.
        const high = rise || size * 4;
        const show = steady ? 1 : Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) ** 0.7;
        for (let i = 0; i < count; i++) {
          const a = ((i + rnd(i, 1) * 0.7) / count) * TAU;
          const beat = 0.45 + 0.55 * Math.sin((u * (steady ? 1 : 1.5) + rnd(i, 2)) * TAU) ** 2;
          const wide = size * U * (0.5 + rnd(i, 3));
          const strength = (l.opacity ?? 1) * show * beat * 0.75;
          if (l.plane === 'screen') {
            const [x, y] = this.project(...at);
            const turn = a + (((l.spin ?? 0) * u) * Math.PI) / 180;
            const len = high * U * (0.65 + 0.35 * rnd(i, 4)) * (steady ? 1 : 0.5 + 0.5 * easeOut(u * 2));
            this.shaft(x, y, x + Math.cos(turn) * len, y + Math.sin(turn) * len, wide * 0.15, wide, l.colors, strength);
          } else {
            const [x, y] = this.project(at[0] + Math.cos(a) * spread, at[1] + Math.sin(a) * spread, at[2]);
            const len = high * U * this.cos * (0.55 + 0.45 * rnd(i, 4)) * (steady ? 1 : easeOut(u * 2.5));
            this.shaft(x, y, x + Math.cos(a) * len * 0.05, y - len, wide * 0.7, wide, l.colors, strength);
          }
        }
        return;
      }
      case 'trails': {
        this.begin(-1);
        // Glowing pieces thrown out in arcs, each with a long tail that follows its path.
        for (let i = 0; i < count; i++) {
          const p = steady ? life(i) : clamp(u * (1 + 0.45 * rnd(i, 9)));
          if (p <= 0 || p >= 1) continue;
          const a = ((i + rnd(i, 1) * 0.8) / count) * TAU;
          const reach = spread * (0.55 + 0.55 * rnd(i, 2));
          const high = rise * (0.45 + 0.75 * rnd(i, 3));
          const place = (q: number): [number, number] => {
            if (l.inward) {
              // Drawn in from outside on a curve, faster and faster
              const left = 1 - q ** 1.8;
              const turn = a + q * 1.6;
              return this.project(at[0] + Math.cos(turn) * reach * left, at[1] + Math.sin(turn) * reach * left, Math.max(0, at[2] + (rnd(i, 3) - 0.4) * reach * left));
            }
            const go = 1 - (1 - q) ** 1.7;
            return this.project(at[0] + Math.cos(a) * reach * go + drift * q, at[1] + Math.sin(a) * reach * go, Math.max(0, at[2] * (1 - q * q) + high * 4 * q * (1 - q)));
          };
          const r = size * U * (0.65 + 0.7 * rnd(i, 4)) * (l.inward ? Math.min(1, p * 5) * (1 - 0.4 * p) : steady ? Math.min(1, p * 8) * (1 - p ** 3) : 1 - p ** 3);
          const long = (0.34 * (1 - p * 0.55)) / 9;
          for (let k = 0; k < 9; k++) {
            const from = p - k * long;
            if (from <= 0) break;
            this.stroke(...place(from), ...place(Math.max(0, from - long)), r * (1 - k / 9), r * (1 - (k + 1) / 9));
          }
          this.puff(...place(p), r * 1.25);
        }
        rough = 0;
        gone = 0;
        bands = [0, 0.16, 0.4, 0.68];
        break;
      }
      case 'thrust': {
        this.begin(-1);
        // Thin lance that shoots ahead and pulls its tail after it
        for (let i = 0; i < (l.count ?? 1); i++) {
          const late = i ? rnd(i, 9) * 0.25 : 0;
          const p = clamp((u - late) / (1 - late));
          const head = easeOut(p * 2.4);
          const tail = smooth(0.22, 1, p);
          if (p <= 0 || head - tail < 0.02) continue;
          const single = (l.count ?? 1) === 1;
          const off = single ? 0 : (rnd(i, 1) - 0.5) * 2 * spread;
          const high = single ? 0 : (rnd(i, 2) - 0.5) * 2 * spread;
          const point = (q: number) => this.project(at[0] + (tail + (head - tail) * q) * drift, at[1] + off, at[2] + high + rise * q);
          const wide = (q: number) => size * U * (q < 0.72 ? (q / 0.72) ** 0.8 : ((1 - q) / 0.28) ** 0.7) * (1 - p * 0.5);
          for (let k = 0; k < 10; k++) this.stroke(...point(k / 10), ...point((k + 1) / 10), wide(k / 10), wide((k + 1) / 10));
        }
        rough = 0;
        gone *= 0.4;
        bands = [0, 0.16, 0.42, 0.68];
        break;
      }
      case 'fall': {
        this.begin(-1);
        // Falling sheet of water, size high and spread wide to each side
        const [x, y] = this.project(...at);
        const H = size * U * this.cos;
        const W = spread * U;
        const run = steady ? u * 6 : u * 12;
        this.area(x - W * 1.2, y - H - W * 0.4, x + W * 1.2, y + W * 0.3, (px, py) => {
          const s = (px - x) / W;
          const q = (py - y + H) / H;
          const lip = Math.sqrt(Math.max(0, 1 - s * s)) * 0.09;
          const ragged = (noise(q * 5 - run + 60, 3 + Math.sign(s) * 9, seed + 1, 0) - 0.5) * 0.02;
          const edge = Math.min((1 - Math.abs(s) + ragged) * 7, (q + 0.04 - lip) * 14, (1.03 + lip - q) * 14);
          const thread = noise(s * 7 + 20, q * 3 - run + 60, seed, 6) * 0.6 + noise(s * 15 + 50, q * 4 - run * 2 + 120, seed + 5, 12) * 0.4;
          return Math.min(edge, 0.05 + smooth(0.25, 0.8, thread) * 0.8 + smooth(0.82, 1, q) * 0.35);
        });
        rough = 0;
        gone *= 0.6;
        bands = [0, 0.18, 0.46, 0.7];
        break;
      }
      case 'portal': {
        this.begin(-1);
        // Upright gate: burning rim, arms that turn into a dark middle
        const [x, y] = this.project(...at);
        const open = steady ? 1 : easeOut(u * 3.5) * (1 - smooth(0.8, 1, u));
        const ry = size * U * open;
        const rx = ry * 0.64;
        if (rx < 2) return;
        this.area(x - rx * 1.4, y - ry * 1.4, x + rx * 1.4, y + ry * 1.4, (px, py) => {
          const d = Math.hypot((px - x) / rx, (py - y) / ry);
          const ang = Math.atan2((py - y) / ry, (px - x) / rx);
          const rim = 1 - Math.abs(d - 0.88) / 0.13;
          if (d > 1) return rim;
          const arm = 0.5 + 0.5 * Math.cos(3 * ang - 9 * Math.sqrt(d) + (steady ? 1 : 3) * u * TAU);
          return Math.max(rim * 1.05, 0.04 + 0.62 * arm ** 1.6 * smooth(0.12, 0.85, d));
        });
        rough *= 0.35;
        gone = 0;
        scroll = 1;
        warp = size * 0.05;
        bands = [0, 0.2, 0.42, 0.72];
        break;
      }
      case 'mist': {
        // Soft veil that drifts along the ground
        const [x, y] = this.project(...at);
        const wide = size * U;
        const high = wide * this.sin * 0.8;
        const [light, dark] = [rgb(l.colors[0]), rgb(l.colors[Math.min(1, l.colors.length - 1)])];
        const strength = (l.opacity ?? 0.6) * (steady ? 1 : Math.sin(Math.PI * u));
        const f = 2.6 / U;
        const go = (steady ? 4 : 2) * u;
        this.box = [this.w, this.h, -1, -1];
        const [x0, y0, x1, y1] = this.grow(x - wide, y - high, x + wide, y + high);
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const d = ((px - x) / wide) ** 2 + ((py - y) / high) ** 2;
            if (d >= 1) continue;
            const bend = (noise(py * f * 1.1 + 30, px * f - go, seed + 7, 4) - 0.5) * 1.1;
            const n = noise(py * f * 1.5 + bend, px * f - go, seed, 4) * 0.55 + noise(py * f * 3.1 + bend, px * f * 2 - go * 2, seed + 3, 8) * 0.3 + noise(py * f * 6.3, px * f * 4 - go * 4, seed + 5, 16) * 0.15;
            const a = smooth(0.28, 0.75, n) * (1 - d) ** 1.1 * strength;
            if (a < 0.004) continue;
            const c = mix(dark, light, smooth(0.4, 0.8, n));
            this.blend(py * this.w + px, c[0], c[1], c[2], a, false);
          }
        }
        return;
      }
      case 'ribbon': {
        this.begin(-1);
        // Bands of energy that wind upwards around the body.
        const steps = 34;
        const turns = (l.spin ?? 360) / 360;
        const head = steady ? 1 : easeOut(u * 1.5) * 1.02;
        const tail = steady ? 0 : smooth(0.3, 1, u);
        for (let i = 0; i < count; i++) {
          const spot = (h: number) => {
            const a = (i / count + h * turns + u * (steady ? 1 : 0.6)) * TAU;
            const wide = spread * (1 - 0.35 * h);
            const x = Math.cos(a) * wide;
            const y = Math.sin(a) * wide;
            return { near: -y / (spread || 1), at: [this.cx + (at[1] + x) * U, this.cy - ((at[0] + y) * this.sin + (at[2] + rise * h) * this.cos) * U] as [number, number] };
          };
          let last = spot(tail);
          let lastWide = 0;
          for (let k = 1; k <= steps; k++) {
            const q = k / steps;
            const now = spot(tail + (head - tail) * q);
            const wide = size * U * Math.sin(Math.PI * q) ** 0.8 * (0.62 + 0.38 * now.near);
            this.stroke(...last.at, ...now.at, lastWide, wide);
            last = now;
            lastWide = wide;
          }
        }
        rough = 0;
        gone *= 0.3;
        bands = [0, 0.16, 0.42, 0.68];
        break;
      }
      case 'sparks': {
        this.begin(-1);
        for (let i = 0; i < count; i++) {
          const zed = l.shape === 'zed';
          const p = zed && steady ? (u + i / count) % 1 : life(i);
          if (p <= 0 || p >= 1) continue;
          // In loops neighbors in time must not be neighbors in space, or the particles would run as a spiral.
          const a = (steady ? i * 0.618 + rnd(i, 1) * 0.2 : (i + rnd(i, 1)) / count) * TAU;
          const falls = rise < 0;
          const floats = rise > 0.5 || steady || falls;
          const reach = spread * (0.55 + 0.45 * rnd(i, 2));
          const place = (q: number): [number, number] => {
            const go = floats ? 1 : easeOut(q);
            const sway = floats ? Math.sin(q * 5 + i) * 0.03 : 0;
            const up = falls ? rise * q : floats ? rise * q * (0.7 + 0.5 * rnd(i, 3)) : rise * (0.6 + rnd(i, 3)) * 2.6 * q * (1 - q) + (rnd(i, 5) - 0.4) * reach * go * (at[2] > 0.2 ? 1 : 0.2);
            return this.project(at[0] + Math.cos(a) * reach * go + drift * q + sway, at[1] + Math.sin(a) * reach * go + sway, Math.max(0, at[2] + up));
          };
          const [x, y] = place(p);
          const r = size * U * (0.7 + 0.6 * rnd(i, 4)) * (falls ? Math.min(1, p * 6) * (1 - smooth(0.9, 1, p)) : floats ? Math.sin(Math.PI * Math.min(1, p * 0.9 + 0.1)) : 1 - p * p);
          const [px, py] = place(Math.max(0, p - 0.13));
          this.mark(l.shape ?? 'streak', x + (zed ? p * U * 0.35 : 0), y, r * (zed ? 0.55 + p * 0.7 : 1), px, py, falls);
        }
        rough = 0;
        gone = 0;
        bands = [0, 0.15, 0.4, 0.7];
        break;
      }
      case 'ring': {
        this.begin(-1);
        const go = l.inward ? 1 - easeOut(u * 1.1) * 0.95 : easeOut(u * 1.1);
        const r = size * (0.15 + 0.85 * go);
        const w = Math.max(1.2 / U, thick * (l.inward ? Math.sin(Math.PI * clamp(u * 0.9 + 0.05)) : (1 - u) ** 0.8));
        this.plane(l, r + w * 2, (a, b) => {
          const ang = Math.atan2(b, a);
          const rad = Math.hypot(a, b) * this.corner(ang);
          if (rad > r + w * 2 || rad < r - w * 11) return -1; // nothing of the ring reaches here
          const [cx, cy] = [Math.cos(ang), Math.sin(ang)];
          const wave = rough * w * 1.2 * (noise(cx * 3 + 9, cy * 3 + 9, seed) - 0.5);
          // Streaks of different length trail behind the front, and the ring tears into arcs before it is gone.
          const streak = this.lowpoly ? 0.4 : noise(cx * 9 + 30, cy * 9 + 30, seed + 2) * 0.55 + noise(cx * 21 + 60, cy * 21 + 60, seed + 3) * 0.45;
          const tear = (l.inward ? 0 : smooth(0.35, 1, u)) * smooth(0.62, 0.3, noise(cx * 2.6 + 90, cy * 2.6 + 90, seed + 4)) * 1.5;
          const d = (rad - r - wave) / w;
          return 1 - tear - (d > 0 ? d * 1.8 : -d / (0.7 + 3.4 * Math.max(0, streak - 0.32) * (1 + u * 2)));
        });
        gone *= 0.5;
        break;
      }
      case 'slash': {
        this.begin(-1);
        const from = ((l.angle ?? -100) * Math.PI) / 180;
        const total = ((l.arc ?? 200) * Math.PI) / 180;
        const head = Math.abs(total) * easeOut(u * 1.9 + 0.12);
        const tail = Math.abs(total) * smooth(0.25, 1.05, u);
        const sign = Math.sign(total) || 1;
        const span = Math.max(1e-3, head - tail);
        this.plane(l, size * 1.1, (a, b) => {
          const ang = (((Math.atan2(b, a) - from) * sign) % TAU + TAU) % TAU;
          const q = (ang - tail) / span;
          if (q <= 0 || q >= 1) return -1;
          const w = thick * Math.sin(Math.PI * q ** 1.7) ** 0.75 * (1 - u * 0.35);
          if (w < 0.004) return -1;
          const p = (Math.hypot(a, b) * this.corner(Math.atan2(b, a), 18) - (size - w)) / w;
          const streaks = (noise(p * 5, ang * 1.4, seed) - 0.5) * rough * 1.6 * (1 - q * 0.6);
          return (p < 0.78 ? p / 0.78 : (1 - p) / 0.22) - Math.max(0, streaks) * (p < 0.78 ? 1 : 0.2);
        });
        rough = 0;
        gone *= 0.6;
        bands = [0, 0.18, 0.45, 0.72];
        break;
      }
      case 'bolt': {
        this.begin(-1);
        const beat = Math.floor(frame / 2);
        const w = thick * U * (u < 0.12 ? 1.1 : 0.85 - u * 0.65);
        const zig = (from: [number, number], to: [number, number], width: number, id: number, depth: number) => {
          const steps = depth ? 7 : 15;
          const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
          const nx = -(to[1] - from[1]) / (len || 1);
          const ny = (to[0] - from[0]) / (len || 1);
          let prev = from;
          for (let k = 1; k <= steps; k++) {
            const q = k / steps;
            // Wide swings with small kinks on them
            const off = k === steps ? 0 : ((hash((k >> 1) + id * 17, beat, seed) - 0.5) * 0.15 + (hash(k + id * 17, beat, seed + 1) - 0.5) * 0.075) * len;
            const next: [number, number] = [from[0] + (to[0] - from[0]) * q + nx * off, from[1] + (to[1] - from[1]) * q + ny * off];
            this.stroke(prev[0], prev[1], next[0], next[1], width * (1 - (depth ? 0.8 : 0.25) * (q - 1 / steps)), width * (1 - (depth ? 0.8 : 0.25) * q));
            if (!depth && id === 0 && k > 1 && k < steps && hash(k, beat + 5, seed) < count / 15) {
              const s = hash(k, beat + 11, seed) < 0.5 ? -1 : 1;
              const reach = (0.6 + hash(k, beat, seed + 3)) * spread * U * 1.4;
              zig(next, [next[0] + s * reach, next[1] + reach * 0.75], width * 0.55, k, 1);
            }
            prev = next;
          }
        };
        const target = this.project(at[0] + drift, at[1], at[2]);
        zig(drift ? this.project(...at) : [target[0] + spread * 0.4 * U * (hash(beat, 3, seed) - 0.5), target[1] - size * U * this.cos], target, w, 0, 0);
        rough = 0;
        gone *= 0.5;
        bands = [0, 0.1, 0.28, 0.45];
        break;
      }
      case 'shards': {
        this.begin(-1);
        lit = true;
        // Back to front, so near crystals cover far ones.
        const list = Array.from({ length: count }, (_, i) => {
          const a = ((i + rnd(i, 1) * 0.6) / count) * TAU;
          const dist = spread * (i % 3 === 0 ? 0.25 : 0.55 + 0.45 * rnd(i, 2));
          return { i, f: Math.cos(a) * dist, s: Math.sin(a) * dist, a };
        });
        const depth = (o: { f: number; s: number }) => o.f * this.facing[1] - o.s * this.facing[0];
        for (const { i, f, s } of list.sort((p, q) => depth(q) - depth(p))) {
          const p = steady ? 0.5 : clamp(u * 1.3 - rnd(i, 9) * 0.2);
          const [x, y] = this.project(at[0] + f, at[1] + s, at[2]);
          const grown = easeOut(p * 3.2) * (1 - 0.95 * smooth(0.72, 1, p));
          const len = size * (0.55 + 0.45 * rnd(i, 4)) * (1.15 - 0.5 * (Math.hypot(f, s) / (spread || 1)));
          const [tx, ty] = this.project(at[0] + f * 1.55, at[1] + s * 1.55, at[2] + len);
          this.crystal(x, y, x + (tx - x) * grown, y + (ty - y) * grown, thick * U * (0.7 + 0.6 * rnd(i, 5)) * Math.min(1, grown * 1.5));
        }
        rough = 0;
        gone = 0;
        break;
      }
      case 'sigil': {
        this.begin(-1);
        const spin = (((l.spin ?? 0) * u + (l.angle ?? 0)) * Math.PI) / 180;
        const show = steady ? 1 : easeOut(u * 2.4);
        const R = size * (steady ? 1 : 0.7 + 0.3 * show);
        const w = thick * (steady ? 0.9 + 0.1 * Math.sin(u * TAU) : 1 - smooth(0.6, 1, u) * 0.7);
        const n = Math.max(3, Math.round(count));
        const skip = n > 4 ? 2 : 1;
        const pts = Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU + spin) * R * 0.78, Math.sin((i / n) * TAU + spin) * R * 0.78]);
        this.plane(l, R * 1.08 + w * 2, (a, b) => {
          const rad = Math.hypot(a, b) * this.corner(Math.atan2(b, a));
          const ang = ((Math.atan2(b, a) % TAU) + TAU) % TAU;
          let d = Math.min(Math.abs(rad - R) / 1.3, Math.abs(rad - R * 0.82));
          // Rune marks between the two rings turn against the star.
          const cell = ((ang + spin * 1.5) / TAU) * n * 3;
          const c = cell - Math.floor(cell) - 0.5;
          const kind = ((Math.floor(cell) % 3) + 3) % 3;
          const along = Math.abs(c) * (TAU / (n * 3)) * rad;
          const across = Math.abs(rad - R * 0.91);
          d = Math.min(d, kind === 0 ? Math.hypot(along, Math.max(0, across - R * 0.035)) : kind === 1 ? Math.abs(Math.hypot(along, across) - R * 0.03) : Math.hypot(Math.max(0, along - R * 0.035), across));
          for (let i = 0; i < n; i++) {
            const [ax, ay] = pts[i];
            const [bx, by] = pts[(i + skip) % n];
            const q = clamp(((a - ax) * (bx - ax) + (b - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2));
            d = Math.min(d, Math.hypot(a - ax - (bx - ax) * q, b - ay - (by - ay) * q));
          }
          return ang / TAU > show * 1.02 ? -1 : 1 - d / w;
        });
        rough = 0;
        gone *= 0.4;
        bands = [0, 0.08, 0.3, 0.6];
        break;
      }
      case 'comet': {
        this.begin(-1);
        // Burning ball with one long tail; the tail points along (drift, rise). Without a loop it flies in from there.
        const left = steady ? 0 : 1.7 * (1 - u ** 1.5);
        const head: [number, number, number] = [at[0] + drift * left, at[1], at[2] + rise * left];
        const [hx, hy] = this.project(...head);
        const [tx, ty] = this.project(head[0] + drift, head[1], head[2] + rise);
        const R = size * U;
        const len = Math.max(R * 1.2, Math.hypot(tx - hx, ty - hy));
        const ex = (tx - hx) / (Math.hypot(tx - hx, ty - hy) || 1);
        const ey = (ty - hy) / (Math.hypot(tx - hx, ty - hy) || 1);
        const turn = steady ? u : Math.floor(u * 12) / 6;
        this.area(Math.min(hx, tx) - R * 1.6, Math.min(hy, ty) - R * 1.6, Math.max(hx, tx) + R * 1.6, Math.max(hy, ty) + R * 1.6, (x, y) => {
          const q = ((x - hx) * ex + (y - hy) * ey) / len;
          const s = (x - hx) * -ey + (y - hy) * ex;
          const ball = 1 - Math.hypot(x - hx, y - hy) / R;
          if (q <= 0 || q >= 1.05) return ball;
          const wave = Math.sin(q * 6 - turn * TAU) * R * 0.3 * q;
          const wide = Math.max(1, R * (1 - q) ** 0.62);
          const lick = noise((s / R) * 2.4 + 20, q * 5 - turn * 6 + 60, seed, 6) * rough * q * 2;
          // Tongues of flame peel off to both sides of the tail
          const tongue = 1 - Math.abs(Math.abs(s) - R * (0.55 + q * 0.5 + 0.18 * Math.sin(q * 9 - turn * TAU * 2 + Math.sign(s)))) / (R * 0.34 * (1 - q * 1.5));
          return Math.max(ball, (1 - Math.abs(s - wave) / wide) * (1 - q * 0.4) - lick, q < 0.6 ? tongue * 0.42 - lick * 0.6 : -1);
        });
        rough *= 0.4;
        gone = 0;
        scroll = 1;
        warp = Math.min(0.035, size * 0.12);
        veins = 0.12;
        bands = [0, 0.17, 0.4, 0.66];
        break;
      }
      case 'beam': {
        this.begin(-1);
        const [ax, ay] = this.project(...at);
        const go = steady ? 1 : easeOut(u * 4);
        const [bx, by] = this.project(at[0] + drift * go, at[1], at[2] + rise * go);
        const W = size * U * (steady ? 1 : easeOut(u * 5) * (1 - smooth(0.6, 1, u)));
        const L = Math.hypot(bx - ax, by - ay) || 1;
        const ex = (bx - ax) / L;
        const ey = (by - ay) / L;
        if (W < 0.7) return;
        const flow = steady ? u * 6 : u * 14;
        this.area(Math.min(ax, bx) - W * 2, Math.min(ay, by) - W * 2, Math.max(ax, bx) + W * 2, Math.max(ay, by) + W * 2, (x, y) => {
          const along = (x - ax) * ex + (y - ay) * ey;
          const s = Math.abs((x - ax) * -ey + (y - ay) * ex);
          const over = Math.max(0, -along, along - L);
          const lick = (row: number) => noise(row, along / (W * 1.1) - flow + 60, seed, 6);
          const side = smooth(-0.6, 0.6, ((x - ax) * -ey + (y - ay) * ex) / W);
          // Both edges lick on their own, and the ray swells where it leaves and where it lands.
          const flicker = 0.85 + 0.75 * (lick(3) * side + lick(17) * (1 - side) - 0.5) + 0.3 * smooth(0.82, 1, along / L) + 0.15 * smooth(0.15, 0, along / L);
          return 1 - Math.hypot(s, over) / (W * flicker);
        });
        rough = 0;
        gone = 0;
        bands = [0, 0.16, 0.36, 0.56];
        break;
      }
      case 'vortex': {
        this.begin(-1);
        lit = true;
        const [ox, oy] = this.project(...at);
        const H = size * U * this.cos;
        const wide = (h: number) => (0.16 + 0.84 * clamp(h) ** 1.4) * spread * U;
        const middle = (h: number) => ox + Math.sin(h * 4 + u * TAU) * 0.07 * U * h;
        const depth = this.sin * 0.8;
        const top = wide(1);
        const place = (x: number, y: number) => {
          const raw = (oy - y) / H;
          const c = clamp((x - middle(clamp(raw))) / wide(raw), -1, 1);
          // The front of every turn hangs lower than its sides
          const h = raw + (Math.sqrt(1 - c * c) * wide(raw) * depth) / H;
          return { raw, c, h, turn: Math.asin(c) / TAU + h * 3.6 - u * 2 };
        };
        const mouth = (x: number, y: number) => 1 - Math.hypot((x - middle(1)) / top, (y - oy + H) / (top * depth));
        this.area(ox - top * 2.2, oy - H - top * depth * 2.2, ox + top * 2.2, oy + 8, (x, y) => {
          const { raw, h, turn } = place(x, y);
          const open = mouth(x, y);
          const inside = 1 - Math.abs(x - middle(clamp(raw))) / wide(raw);
          const gap = Math.abs((((turn % 1) + 1) % 1) - 0.5) * 2;
          return Math.max(open, Math.min(inside - Math.max(0, h - 1) * 8, raw * 9 + 0.25)) - Math.max(0, gap - 0.72) * 2.4 * clamp(1 - inside * 1.4);
        }, (x, y) => {
          const { raw, h, c, turn } = place(x, y);
          // Looking down into it: the inside is dark, with a bright rim.
          if (h > 1 || raw > 1) return mouth(x, y) < 0.13 ? 0.8 : 0.12 + 0.3 * Math.max(0, Math.cos((turn - mouth(x, y)) * TAU));
          return 0.5 + 0.42 * Math.cos(turn * TAU) - c * 0.22;
        });
        rough *= 0.4;
        break;
      }
      case 'dome': {
        this.begin(-1);
        lit = true;
        veil = 0.2;
        const [ox, oy] = this.project(...at);
        const R = size * U * (steady ? 1 : 0.6 + 0.4 * easeOut(u * 3));
        this.area(ox - R * 1.3, oy - R * 1.3, ox + R * 1.3, oy + R * 1.3, (x, y) => 1 - Math.hypot(x - ox, y - oy) / R, (x, y) => {
          const dx = (x - ox) / R;
          const dy = (y - oy) / R;
          const d = Math.min(1, Math.hypot(dx, dy));
          const swell = 1 + 0.45 * d * d;
          // Honeycomb: distance to the border of the closest cell
          const a = dx * swell * 2.7;
          const b = dy * swell * 2.7;
          const near = [[Math.round(a / 1.732) * 1.732, Math.round(b)], [(Math.floor(a / 1.732) + 0.5) * 1.732, Math.floor(b) + 0.5]]
            .map(([p, q]) => [a - p, b - q])
            .sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]))[0];
          const cell = Math.max(Math.abs(near[1]), Math.abs(near[0]) * 0.866 + Math.abs(near[1]) * 0.5);
          const sweep = Math.max(0, Math.cos((dy * 0.5 + dx * 0.2 + u) * TAU)) ** 6;
          const comb = this.lowpoly ? 0.18 : smooth(0.4, 0.47, cell) * (0.35 + 0.35 * sweep);
          return 0.12 + (this.lowpoly ? 0.5 * d ** 9 : 0.95 * d ** 7) + comb + sweep * 0.14 + Math.max(0, 0.5 - Math.hypot(dx + 0.45, dy + 0.5) * 2.2);
        });
        rough = 0;
        break;
      }
      case 'pool': {
        this.begin(-1);
        const r = size * (steady ? 1 : easeOut(u * 2.6));
        this.plane(l, r * 1.3, (a, b) => {
          const ang = Math.atan2(b, a);
          const edge = 0.7 + 0.5 * noise(Math.cos(ang) * 2.2 + 9, Math.sin(ang) * 2.2 + 9, seed);
          return 1 - Math.hypot(a, b) / (r * edge);
        });
        rough *= 0.5;
        gone *= 0.6;
        bands = [0, 0.1, 0.5, 2];
        break;
      }
      case 'crack': {
        this.begin(-1);
        const show = steady ? 1 : easeOut(u * 3);
        for (let i = 0; i < count; i++) {
          let a = ((i + (rnd(i, 1) - 0.5) * 0.7) / count) * TAU;
          let from: [number, number] = [0, 0];
          const long = size * (0.6 + 0.4 * rnd(i, 2));
          for (let k = 0; k < 5; k++) {
            if (k / 5 >= show) break;
            const part = (long / 5) * Math.min(1, show * 5 - k);
            const to: [number, number] = [from[0] + Math.cos(a) * part, from[1] + Math.sin(a) * part];
            const line = (p: [number, number], q: [number, number], wa: number, wb: number) => this.stroke(...this.project(at[0] + p[0], at[1] + p[1], at[2]), ...this.project(at[0] + q[0], at[1] + q[1], at[2]), wa * U, wb * U);
            line(from, to, thick * (1 - k / 5), thick * (1 - (k + 1) / 5));
            if (k === 2) line(from, [from[0] + Math.cos(a + 0.9) * part * 1.3, from[1] + Math.sin(a + 0.9) * part * 1.3], thick * 0.45, thick * 0.05);
            from = to;
            a += (rnd(i, 10 + k) - 0.5) * 1.3;
          }
        }
        rough = 0;
        gone *= 0.8;
        bands = [0, 0.18, 0.45, 0.72];
        break;
      }
      case 'orbit': {
        this.begin(-1);
        // Circles around the body; looping layers come round exactly once.
        const spot = (i: number, v: number) => {
          const q = steady ? (((i * 0.618 + v) % 1) + 1) % 1 : clamp(v);
          const a = (i / count) * TAU + v * TAU * (steady ? 1 : 1.5);
          const [x, y] = [Math.cos(a) * spread, Math.sin(a) * spread];
          return { q, near: -y / (spread || 1), at: [this.cx + (at[1] + x) * U, this.cy - ((at[0] + y) * this.sin + (at[2] + rise * q) * this.cos) * U] as [number, number] };
        };
        for (let i = 0; i < count; i++) {
          const now = spot(i, u);
          const fade = rise ? Math.sin(Math.PI * clamp(now.q * 0.94 + 0.03)) ** 0.6 : steady ? 1 : 1 - smooth(0.7, 1, u);
          const r = size * U * (0.85 + 0.25 * now.near) * fade;
          if (r < 0.5) continue;
          const shape = l.shape ?? 'streak';
          if (shape === 'streak') {
            for (let k = 0; k < 6; k++) {
              const [a, b] = [spot(i, u - k * 0.022), spot(i, u - (k + 1) * 0.022)];
              if (b.q > a.q) break;
              this.stroke(...a.at, ...b.at, r * (1 - k / 6), r * (1 - (k + 1) / 6));
            }
          } else this.mark(shape, ...now.at, r, ...now.at);
        }
        rough = 0;
        gone = 0;
        bands = [0, 0.15, 0.4, 0.7];
        break;
      }
    }
    this.shade(l, { floor, bands, rough, grain, scroll: scroll * 6 * u, period: 6, warp, tongues, veins, gone, lit, veil, seed });
  }

  /** Turns the collected shape into color bands with crisp, anti-aliased edges. */
  private shade(
    l: PaintedVfxLayer,
    o: { floor: number; bands?: number[]; rough: number; grain: number; scroll: number; period: number; warp: number; tongues: boolean; veins: number; gone: number; lit: boolean; veil: number; seed: number }
  ) {
    if (this.box[2] < this.box[0]) return;
    if (o.warp) this.swirl(o.warp * this.unit, o.seed, o.scroll, o.period, o.tongues);
    let [x0, y0, x1, y1] = this.box;
    x0 = Math.max(1, x0);
    y0 = Math.max(1, y0);
    x1 = Math.min(this.w - 2, x1);
    y1 = Math.min(this.h - 2, y1);
    const { w } = this;
    const g = o.grain / this.unit;
    // Erosion is applied as a distance-like offset, so the shape is eaten from its edge.
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const i = y * w + x;
        let v = this.heat[i];
        if (v > this.base && (o.rough || o.gone)) {
          const n = noise(x * g, y * g * 0.7 + o.scroll, o.seed, o.period) * 0.65 + noise(x * g * 2.1, y * g * 1.5 + o.scroll * 2, o.seed + 5, o.period * 2) * 0.35;
          // Fades in from the rim of soft shapes, which would otherwise get a false edge there.
          const ramp = this.base === 0 ? Math.min(1, v / 0.25) : 1;
          const strong = this.base === 0 ? 0.55 + Math.min(1.6, v) * 0.5 : 0.6;
          v -= (n * o.rough * strong + o.gone * (0.35 + n * 0.9)) * ramp;
          // Glowing folds inside the fire, instead of one even core
          if (o.veins && v > 0) v *= 1 + o.veins * (Math.abs(n * 2 - 1) * 2.6 - 0.85);
          if (o.lit) this.light[i] += (n - 0.5) * 0.22;
        }
        this.field[i] = v;
      }
    }
    const { style } = this;
    const all = l.colors.map(rgb);
    const pick = style.pick && l.type === 'pool' && all.length === 4 ? (style.pick[0].length === 3 ? [1, 2, 3] : [1, 2]) : all.length === 4 ? style.pick?.[0] : all.length === 3 ? style.pick?.[1] : undefined;
    const colors = pick ? pick.map((k) => all[k]) : all;
    const last = colors.length - 1;
    const steps = Array.from({ length: colors.length }, (_, k) => {
      const full = o.bands ?? [0, 0.22, 0.48, 0.74];
      const list = pick && last === 1 ? [full[0], full[2]] : full;
      return o.floor + (list[k] ?? list[list.length - 1] + (k - list.length + 1) * 0.1);
    });
    const line = Math.max(1.3, this.recipe.gridSize / 110) * style.outline;
    const edge = l.outline ? line : style.inked && l.type !== 'pool' && l.type !== 'dome' ? line * 0.6 : 0;
    const dark = colors[last].map((c) => c * (style.inked ? 0.12 : 0.32)) as [number, number, number];
    const opacity = l.opacity ?? 1;
    const add = l.blend === 'add';
    const mask = l.halo && style.halo ? new Float32Array(Math.ceil(w / 4) * Math.ceil(this.h / 4)) : undefined;
    const mw = Math.ceil(w / 4);
    const painted: Array<[number, number, number, number, number]> = [];
    /** Color for a height of the field and an amount of light. fs, ls: how much they change from pixel to pixel */
    const tone = (f: number, s: number, fs: number, ls: number) => {
      let c: [number, number, number] = colors[last];
      for (let k = 1; k <= last; k++) {
        const [v, at, slope, room] = o.lit ? [s, last === 1 ? 0.52 : 0.3 + (k - 1) * (0.6 / last), ls, 0.6 / last] : [f, steps[k], fs, steps[k] - steps[k - 1]];
        const m = clamp((v - at) / Math.max(slope, room * (style.smooth ?? 0)) + 0.5);
        if (m > 0) c = mix(c, colors[last - k], m);
      }
      return c;
    };
    const lift = (s: number) => o.veil + (1 - o.veil) * smooth(0.3, 0.7, s);
    if (this.lowpoly && ROUND.includes(l.type)) {
      this.facets(l, o.floor, [x0, y0, x1, y1], (f, s) => tone(f, s, 1e-4, 1e-4), (s) => opacity * (o.veil < 1 ? lift(s) : 1), painted, o.seed);
      if (mask) for (const [i, , , , a] of painted) mask[(Math.floor(i / w) >> 2) * mw + ((i % w) >> 2)] += a / 16;
      x1 = x0 - 1; // everything is drawn
    }
    const pitch = Math.max(3, this.unit * 0.042);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const f = this.field[i];
        if (f < o.floor - 0.9) continue;
        const grad = (F: Float32Array) => Math.max(1e-4, Math.hypot(F[i + 1] - F[i - 1], F[i + w] - F[i - w]) / 2);
        const slope = grad(this.field);
        const dist = (f - o.floor) / slope;
        let a = clamp(dist + 0.5 + edge);
        if (a <= 0) continue;
        const s = this.light[i];
        let c = tone(f, s, slope, o.lit ? Math.max(0.012, Math.min(l.type === 'shards' ? 0.5 : 0.08, grad(this.light))) : 1);
        if (o.veil < 1) a *= lift(s);
        if (style.airy && !o.lit && l.type !== 'pool') a *= 0.25 + 0.75 * smooth(o.floor, o.floor + 0.3, f);
        else if (style.airy && l.type === 'smoke') a *= smooth(0, 0.45, f) * 0.9;
        if (style.relief) {
          const up = (this.field[i + w] - this.field[i - w]) / 2 + (this.field[i + 1] - this.field[i - 1]) / 2;
          const k = 1 + clamp(up * this.unit * 0.09, -1, 1) * style.relief * (o.lit ? 0.3 : 1) * 0.5;
          const grey = (c[0] + c[1] + c[2]) / 3;
          c = c.map((v) => Math.min(255, (v * 0.85 + grey * 0.1 + 14) * k)) as [number, number, number];
        }
        if (style.inked && ROUND.includes(l.type) && (o.lit ? s < 0.42 : f < steps[Math.min(last, 2)])) {
          const p = (x + y) / 1.414 / pitch;
          const q = (x - y) / 1.414 / pitch;
          const dot = Math.hypot(p - Math.round(p), q - Math.round(q));
          c = mix(c, dark, 0.55 * clamp((0.33 - dot) * pitch + 0.5));
        }
        if (edge) c = mix(dark, c, clamp(dist + 0.5));
        painted.push([i, c[0], c[1], c[2], a * opacity]);
        if (mask) mask[(y >> 2) * mw + (x >> 2)] += a / 16;
      }
    }
    if (mask) this.halo(mask, mw, colors[Math.max(0, last - 1)], l.halo! * opacity * style.halo);
    for (const [i, r, gr, b, a] of painted) this.blend(i, r, gr, b, a, add);
  }

  /** Pulls the drawn shape about with rolling noise, so that round blobs become tongues and curls. */
  private swirl(reach: number, seed: number, scroll: number, period: number, upright: boolean) {
    const { w } = this;
    const m = Math.ceil(reach * 1.5);
    const [x0, y0, x1, y1] = this.grow(this.box[0] - m, this.box[1] - m, this.box[2] + m, this.box[3] + m);
    const g = (upright ? 7 : 5) / this.unit;
    const gy = (upright ? 2.6 : 5) / this.unit;
    const copy = this.spare;
    const lit = this.field; // free until shade() fills it
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) (copy[y * w + x] = this.heat[y * w + x]), (lit[y * w + x] = this.light[y * w + x]);
    const take = (from: Float32Array, x: number, y: number) => {
      const xi = Math.min(x1 - 1, Math.max(x0, Math.floor(x)));
      const yi = Math.min(y1 - 1, Math.max(y0, Math.floor(y)));
      const tx = clamp(x - xi);
      const ty = clamp(y - yi);
      const i = yi * w + xi;
      return (from[i] * (1 - tx) + from[i + 1] * tx) * (1 - ty) + (from[i + w] * (1 - tx) + from[i + w + 1] * tx) * ty;
    };
    // The pull changes slowly, so it is worked out on a coarse grid and filled in between.
    const step = Math.max(1, Math.floor(this.unit / 45));
    const cols = Math.floor((x1 - x0) / step) + 2;
    const rows = Math.floor((y1 - y0) / step) + 2;
    const pullX = new Float32Array(cols * rows);
    const pullY = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let k = 0; k < cols; k++) {
        const x = x0 + k * step;
        const y = y0 + j * step;
        pullX[j * cols + k] = (noise(x * g, y * gy + scroll, seed + 11, period) - 0.5 + (noise(x * g * 2.3, y * gy * 2 + scroll * 2, seed + 12, period * 2) - 0.5) * 0.5) * reach * 2;
        pullY[j * cols + k] = (noise(x * g + 40, y * gy + scroll, seed + 13, period) - 0.5 + (noise(x * g * 2.3 + 40, y * gy * 2 + scroll * 2, seed + 14, period * 2) - 0.5) * 0.5) * reach * 2;
      }
    }
    for (let y = y0; y <= y1; y++) {
      const j = Math.floor((y - y0) / step);
      const ty = (y - y0) / step - j;
      for (let x = x0; x <= x1; x++) {
        const k = Math.floor((x - x0) / step);
        const tx = (x - x0) / step - k;
        const c = j * cols + k;
        const between = (p: Float32Array) => (p[c] * (1 - tx) + p[c + 1] * tx) * (1 - ty) + (p[c + cols] * (1 - tx) + p[c + cols + 1] * tx) * ty;
        const fromX = x + between(pullX);
        const fromY = y + between(pullY);
        const i = y * w + x;
        this.heat[i] = take(copy, fromX, fromY);
        this.light[i] = take(lit, fromX, fromY);
      }
    }
  }

  /** One soft shaft of light that fades towards its far end. */
  private shaft(ax: number, ay: number, bx: number, by: number, near: number, far: number, colors: string[], strength: number) {
    const inner = rgb(colors[Math.min(1, colors.length - 1)]);
    const outer = rgb(colors[Math.min(2, colors.length - 1)]);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < Math.max(2, far * 1.5)) return;
    const ex = (bx - ax) / len;
    const ey = (by - ay) / len;
    const m = Math.max(near, far);
    this.box = [this.w, this.h, -1, -1];
    const [x0, y0, x1, y1] = this.grow(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const q = ((x + 0.5 - ax) * ex + (y + 0.5 - ay) * ey) / len;
        if (q <= 0 || q >= 1) continue;
        const s = Math.abs((x + 0.5 - ax) * -ey + (y + 0.5 - ay) * ex) / (near + (far - near) * q);
        if (s >= 1) continue;
        const c = mix(inner, outer, smooth(0, 0.8, q));
        this.blend(y * this.w + x, c[0], c[1], c[2], (1 - s * s) ** 1.5 * smooth(0, 0.3, q) * (1 - q) ** 1.1 * strength, false);
      }
    }
  }

  /** Rebuilds a shape from flat triangles: straight edges and one color for each. */
  private facets(
    l: PaintedVfxLayer,
    floor: number,
    [x0, y0, x1, y1]: number[],
    tone: (f: number, s: number) => [number, number, number],
    alpha: (s: number) => number,
    painted: Array<[number, number, number, number, number]>,
    seed: number
  ) {
    const { w } = this;
    const wide = l.type === 'comet' ? l.size * 0.38 : l.type === 'smoke' ? l.size * 0.42 : l.type === 'fire' ? l.size * 0.55 : 0.1;
    const cell = Math.max(3.5, Math.min(0.13, wide) * this.unit);
    const corner = (gx: number, gy: number) => {
      const x = (gx + 0.5 + (hash(gx, gy, seed) - 0.5) * 0.7) * cell;
      const y = (gy + 0.5 + (hash(gx, gy, seed + 1) - 0.5) * 0.7) * cell;
      const i = Math.min(this.h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)));
      // Outside the box the field still holds an earlier layer.
      const f = x < x0 || y < y0 || x > x1 || y > y1 ? floor - 0.6 : this.field[i];
      return { x, y, f: Math.max(floor - 0.6, f), s: this.light[i], in: f > floor };
    };
    const cover = new Map<number, [number, number, number, number]>();
    const triangle = (p: Array<ReturnType<typeof corner>>, id: number) => {
      const inside = p.filter((c) => c.in);
      if (!inside.length) return;
      const [a, b, c] = p;
      const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(det) < 1e-3) return;
      const light = inside.reduce((n, q) => n + q.s, 0) / inside.length + (hash(id, 3, seed) - 0.5) * 0.12;
      const color = tone(inside.reduce((n, q) => n + q.f, 0) / inside.length, light);
      const k = 0.88 + 0.24 * hash(id, 7, seed);
      const opacity = alpha(light);
      const slope = Math.max(1e-4, Math.hypot((b.f - a.f) * (c.y - a.y) - (c.f - a.f) * (b.y - a.y), (c.f - a.f) * (b.x - a.x) - (b.f - a.f) * (c.x - a.x)) / Math.abs(det));
      const right = Math.min(w - 2, Math.ceil(Math.max(a.x, b.x, c.x)));
      const low = Math.min(this.h - 2, Math.ceil(Math.max(a.y, b.y, c.y)));
      for (let y = Math.max(1, Math.floor(Math.min(a.y, b.y, c.y))); y <= low; y++) {
        for (let x = Math.max(1, Math.floor(Math.min(a.x, b.x, c.x))); x <= right; x++) {
          const u = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / det;
          const v = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / det;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const cut = inside.length === 3 ? 1 : clamp((a.f + (b.f - a.f) * u + (c.f - a.f) * v - floor) / slope + 0.5);
          if (cut > 0) cover.set(y * w + x, [Math.min(255, color[0] * k), Math.min(255, color[1] * k), Math.min(255, color[2] * k), cut * opacity]);
        }
      }
    };
    for (let gy = Math.floor(y0 / cell) - 2; gy <= y1 / cell + 1; gy++) {
      for (let gx = Math.floor(x0 / cell) - 2; gx <= x1 / cell + 1; gx++) {
        const [a, b, c, d] = [corner(gx, gy), corner(gx + 1, gy), corner(gx, gy + 1), corner(gx + 1, gy + 1)];
        const id = gy * 512 + gx * 2;
        if ((gx + gy) & 1) {
          triangle([a, b, c], id);
          triangle([b, d, c], id + 1);
        } else {
          triangle([a, b, d], id);
          triangle([a, d, c], id + 1);
        }
      }
    }
    // Colors of neighbors bleed a little into each other, which smooths the stairs between triangles.
    for (const [i, own] of cover) {
      const c = [own[0] * 4, own[1] * 4, own[2] * 4];
      let n = 4;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        const o = cover.get(j);
        if (o) (c[0] += o[0]), (c[1] += o[1]), (c[2] += o[2]), n++;
      }
      painted.push([i, c[0] / n, c[1] / n, c[2] / n, own[3]]);
    }
  }

  private blend(i: number, r: number, g: number, b: number, a: number, add: boolean) {
    const o = this.out;
    const k = i * 4;
    const keep = add ? 1 : 1 - a;
    o[k] = Math.min(1, o[k] * keep + (r / 255) * a);
    o[k + 1] = Math.min(1, o[k + 1] * keep + (g / 255) * a);
    o[k + 2] = Math.min(1, o[k + 2] * keep + (b / 255) * a);
    o[k + 3] = 1 - (1 - o[k + 3]) * (1 - a);
  }

  private softGlow(x: number, y: number, r: number, squash: number, colors: string[], strength: number) {
    const near = rgb(colors[Math.min(1, colors.length - 1)]);
    const far = rgb(colors[Math.min(2, colors.length - 1)]);
    this.box = [this.w, this.h, -1, -1];
    const [x0, y0, x1, y1] = this.grow(x - r, y - r * squash, x + r, y + r * squash);
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const d = Math.hypot(px + 0.5 - x, (py + 0.5 - y) / squash) / r;
        if (d >= 1) continue;
        const a = (1 - d) ** 2 * (1 + 2 * d) * strength;
        const c = mix(near, far, smooth(0.1, 0.8, d));
        this.blend(py * this.w + px, c[0], c[1], c[2], a, false);
      }
    }
  }

  /** Soft light around a layer: a blurred quarter-size copy of its shape. */
  private halo(mask: Float32Array, mw: number, color: [number, number, number], strength: number) {
    const mh = mask.length / mw;
    const r = Math.max(2, Math.round((this.unit * 0.07) / 4));
    let a = mask;
    for (let pass = 0; pass < 3; pass++) {
      a = boxBlur(boxBlur(a, mw, mh, r, true), mw, mh, r, false);
    }
    for (let y = 0; y < this.h; y++) {
      const fy = Math.min(mh - 1.001, Math.max(0, (y - 1.5) / 4));
      const yi = Math.floor(fy);
      const ty = fy - yi;
      for (let x = 0; x < this.w; x++) {
        const fx = Math.min(mw - 1.001, Math.max(0, (x - 1.5) / 4));
        const xi = Math.floor(fx);
        const tx = fx - xi;
        const k = yi * mw + xi;
        const v = (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + mw] * (1 - tx) + a[k + mw + 1] * tx) * ty;
        if (v > 0.012) this.blend(y * this.w + x, color[0], color[1], color[2], Math.min(0.75, (v - 0.012) * 0.9 * strength), false);
      }
    }
  }
}

function mix(a: readonly [number, number, number], b: readonly [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function boxBlur(src: Float32Array, w: number, h: number, r: number, horizontal: boolean): Float32Array {
  const out = new Float32Array(src.length);
  const [lines, len, step, jump] = horizontal ? [h, w, 1, w] : [w, h, w, 1];
  for (let l = 0; l < lines; l++) {
    let sum = 0;
    for (let i = -r; i < len; i++) {
      if (i + r < len) sum += src[l * jump + (i + r) * step];
      if (i - r - 1 >= 0) sum -= src[l * jump + (i - r - 1) * step];
      if (i >= 0) out[l * jump + i * step] = sum / (r * 2 + 1);
    }
  }
  return out;
}

/** Renders every frame. All frames share one canvas, cropped evenly around the pivot. */
export function renderPaintedVfx(recipe: PaintedVfxRecipe, directions: PixelDirection[]): RenderedVfx {
  const p = new Painter(recipe);
  const { w, h } = p;
  const raw: Array<{ dir: PixelDirection; data: Uint8ClampedArray }> = [];
  let half = 4;
  let top = h;
  let bottom = 0;
  let cut = false;
  const boxOf = (data: Uint8ClampedArray) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] < 3) continue;
        half = Math.max(half, Math.abs(x + 0.5 - p.cx) + 0.5);
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < 2 || y < 2 || x > w - 3 || y > h - 3) cut = true; // solid shapes never paint the outermost pixels
      }
    }
  };
  for (const dir of directions) {
    p.face(dir);
    for (let f = 0; f < recipe.frames; f++) {
      p.out.fill(0);
      const t = recipe.loop ? f / recipe.frames : (f + 0.5) / recipe.frames;
      for (const layer of recipe.layers) if (!layer.hidden) p.paint(layer, t, f);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        const a = p.out[i + 3];
        if (a < 0.004) continue;
        data[i] = (p.out[i] / a) * 255;
        data[i + 1] = (p.out[i + 1] / a) * 255;
        data[i + 2] = (p.out[i + 2] / a) * 255;
        data[i + 3] = a * 255;
      }
      boxOf(data);
      raw.push({ dir, data });
    }
  }
  if (top > bottom) throw new Error('The effect is empty: no layer draws anything.');
  half = Math.min(w / 2, Math.ceil(half) + 2);
  top = Math.max(0, Math.min(top, p.cy - 4) - 2);
  bottom = Math.min(h - 1, Math.max(bottom, p.cy + 4) + 2);
  const cw = half * 2;
  const ch = bottom - top + 1;
  const x0 = p.cx - half;
  const frames: RenderedVfx['frames'] = {};
  for (const { dir, data } of raw) {
    const cropped = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      const from = ((y + top) * w + x0) * 4;
      cropped.set(data.subarray(from, from + cw * 4), y * cw * 4);
    }
    (frames[dir] ??= []).push(cropped);
  }
  return {
    width: cw,
    height: ch,
    pivot: { x: half, y: p.cy - top },
    frames,
    warnings: cut ? ['The effect is larger than the drawing area and is cut off. Lower size, spread or rise.'] : [],
  };
}
