import type { PaintedVfxLayer, PaintedVfxRecipe } from '@shared/types/scene';
import { renderPaintedVfx, vfxGlow, vfxUnit } from './paintedVfx';

/**
 * Takes a painted effect apart for a 3D scene. What lies flat is drawn from straight above, what stands is drawn from
 * the side on cards that turn to the camera, and loose bits become real particles. Lengths are character heights,
 * x = right, y = up, z = ahead; a direction is a turn of the whole effect, so each part is drawn once.
 */
export type CardMode = 'flat' | 'swing' | 'camera' | 'upright' | 'axis';

export interface Vfx3dCard {
  name: string;
  mode: CardMode;
  /** 0 = stays upright, 1 = faces the camera fully */
  lean: number;
  x: number;
  y: number;
  z: number;
  tilt: number;
  order: number;
  glow: number;
  /** Pixels of one character height */
  unit: number;
  width: number;
  height: number;
  pivot: { x: number; y: number };
  /** null = nothing to see at that moment */
  frames: Array<Uint8ClampedArray | null>;
  layers: string[];
}

export interface Vfx3dParticles {
  name: string;
  order: number;
  glow: number;
  picture: { width: number; height: number; data: Uint8ClampedArray };
  loop: boolean;
  count: number;
  delay: number;
  duration: number;
  life: number;
  sizeMin: number;
  sizeMax: number;
  /** sphere, or a level circle */
  shape: 'sphere' | 'circle';
  radius: number;
  /** Starts on the rim only */
  rim: boolean;
  /** Speeds in character heights per second */
  out: number;
  upMin: number;
  upMax: number;
  ahead: number;
  gravity: number;
  x: number;
  y: number;
  z: number;
  opacity: number;
  stretch: boolean;
  /** Width of the tail behind each particle, 0 = none */
  trail: number;
  color: string;
  growth: 'shrink' | 'puff' | 'steady';
}

export type ParticleChoice = 'auto' | 'none' | 'all';

const ALWAYS_FLAT = ['slash', 'pool', 'crack', 'mist'];
const STANDING = ['fall', 'portal', 'shards', 'rays', 'ribbon', 'vortex', 'dome', 'orbit', 'bolt', 'comet'];
/** Cards are drawn from slightly above, so that circles around a body keep some depth. */
const CARD_ELEVATION = 20;
const near = (v: number, step: number) => Math.round(v / step) * step;

export function isFlat(l: PaintedVfxLayer): boolean {
  return ALWAYS_FLAT.includes(l.type) || (['ring', 'sigil'].includes(l.type) ? l.plane !== 'screen' : l.type === 'glow' && l.plane === 'ground');
}

export function isParticles(l: PaintedVfxLayer, choice: ParticleChoice): boolean {
  if (choice === 'none') return false;
  if (l.type === 'sparks') return !['arrow', 'zed'].includes(l.shape ?? '');
  // Clouds with a contour are one painted shape; only loose haze is better as particles.
  return l.type === 'trails' || (l.type === 'smoke' && (choice === 'all' || !l.outline));
}

export function buildVfx3d(recipe: PaintedVfxRecipe, choice: ParticleChoice = 'auto'): { cards: Vfx3dCard[]; particles: Vfx3dParticles[]; warnings: string[] } {
  const unit = vfxUnit(recipe.gridSize, recipe.elevation);
  const shown = recipe.layers.filter((l) => !l.hidden);
  if (!shown.length) throw new Error('The effect is empty: every layer is hidden.');
  const groups = new Map<string, { mode: CardMode; lean: number; tilt: number; layers: Array<{ l: PaintedVfxLayer; at: number }> }>();
  const particles: Vfx3dParticles[] = [];
  shown.forEach((l, at) => {
    if (isParticles(l, choice)) {
      const p = particlesOf(l, at, recipe);
      if (p) particles.push(p);
      return;
    }
    const up = l.up ?? 0;
    let mode: CardMode = 'camera';
    let lean = 1;
    let tilt = 0;
    let key: string;
    if (isFlat(l)) {
      mode = l.type === 'slash' ? 'swing' : 'flat';
      tilt = l.tilt ?? 0;
      key = `${mode} ${near(up, 0.1)} ${tilt}`;
    } else if (l.drift) {
      mode = 'axis';
      key = `axis ${near(up, 0.1)} ${near(l.side ?? 0, 0.1)}`;
    } else {
      const stands = (STANDING.includes(l.type) && l.plane !== 'screen') || (l.type === 'fire' && (l.rise ?? 0) >= 0.3 && up < 0.2);
      if (stands) [mode, lean] = ['upright', 0.3];
      key = `${mode} ${near(l.forward ?? 0, 0.2)} ${near(l.side ?? 0, 0.2)}`;
    }
    const g = groups.get(key) ?? { mode, lean, tilt, layers: [] };
    g.layers.push({ l, at });
    groups.set(key, g);
  });

  const warnings: string[] = [];
  const cards: Vfx3dCard[] = [];
  const used = new Set<string>();
  for (const { mode, lean, tilt, layers } of groups.values()) {
    const level = mode === 'flat' || mode === 'swing'; // drawn from straight above
    const mean = (of: (l: PaintedVfxLayer) => number | undefined) => layers.reduce((n, { l }) => n + (of(l) ?? 0), 0) / layers.length;
    // A card turns around its own place, so that place has to be the middle of what it shows.
    const y = mode === 'upright' ? 0 : mean((l) => l.up);
    const x = level ? 0 : mean((l) => l.side);
    const z = level || mode === 'axis' ? 0 : mean((l) => l.forward);
    const elevation = level ? 90 : mode === 'axis' ? 0 : CARD_ELEVATION;
    const own: PaintedVfxRecipe = {
      ...recipe,
      elevation,
      // Same number of pixels for a character height from every side
      gridSize: (unit * Math.max(0.5, Math.cos((elevation * Math.PI) / 180) + 0.12)) / 0.8,
      directions: 1,
      layers: layers.map(({ l }) => ({
        ...l,
        up: level ? 0 : (l.up ?? 0) - y,
        tilt: level ? 0 : l.tilt,
        side: level ? l.side : (l.side ?? 0) - x,
        forward: mode === 'camera' || mode === 'upright' ? (l.forward ?? 0) - z : l.forward,
      })),
    };
    const dir = level ? 'N' : 'E';
    let art: ReturnType<typeof renderPaintedVfx>;
    try {
      art = renderPaintedVfx(own, [dir]);
    } catch {
      continue; // only a layer too small to see
    }
    warnings.push(...art.warnings);
    if (!level) for (const f of art.frames[dir]!) fadeIntoGround(f, art.width, art.pivot.y + y * Math.cos((elevation * Math.PI) / 180) * unit, unit, layers.every(({ l }) => l.type === 'glow') ? 0.25 : 0.03);
    let name: string = layers.length > 1 ? { flat: 'ground', swing: 'swing', camera: 'burst', upright: 'standing', axis: 'ahead' }[mode] : layers[0].l.name;
    for (let i = 2, base = name; used.has(name); i++) name = `${base}_${i}`;
    used.add(name);
    const first = Math.min(...layers.map((e) => e.at));
    cards.push({
      name, mode, lean, tilt, x, y, z,
      // The ground lies under everything
      order: (mode === 'flat' && y <= 0.15 ? -100 : 0) + first,
      glow: vfxGlow(own),
      unit, width: art.width, height: art.height, pivot: art.pivot,
      frames: art.frames[dir]!.map((f) => (f.some((v, i) => i % 4 === 3 && v > 2) ? f : null)),
      layers: layers.map((e) => e.l.name),
    });
  }
  for (const p of particles) {
    for (let i = 2, base = p.name; used.has(p.name); i++) p.name = `${base}_${i}`;
    used.add(p.name);
  }
  return { cards, particles, warnings: [...new Set(warnings)] };
}

/** A card reaches a little into the floor, which would cut soft light off along a straight line. */
function fadeIntoGround(f: Uint8ClampedArray, width: number, ground: number, unit: number, above: number) {
  const from = ground - above * unit;
  for (let row = Math.max(0, Math.ceil(from)); row < f.length / 4 / width; row++) {
    const keep = Math.max(0, 1 - (row - from) / ((above + 0.15) * unit));
    for (let i = (row * width) * 4 + 3; i < (row + 1) * width * 4; i += 4) f[i] *= keep * keep * (3 - 2 * keep);
  }
}

/** The numbers follow the motion that the painter gives the same layer. */
function particlesOf(l: PaintedVfxLayer, order: number, recipe: PaintedVfxRecipe): Vfx3dParticles | undefined {
  const drawn = particlePicture(l, recipe);
  if (!drawn) return undefined;
  const total = recipe.frames / recipe.fps;
  const start = l.start ?? 0;
  const span = Math.max(0.05, ((l.end ?? 1) - start) * total);
  const loop = recipe.loop && start === 0 && (l.end ?? 1) === 1;
  const life = loop ? total : span / 1.25;
  const [up, rise, spread] = [l.up ?? 0, l.rise ?? 0, l.spread ?? 0];
  const base = {
    name: l.name, order, glow: vfxGlow({ layers: [l], look: recipe.look }), picture: drawn.picture,
    loop, count: l.count ?? 8, delay: loop ? 0 : start * total, duration: loop ? total : span, life,
    x: l.side ?? 0, y: up, z: l.forward ?? 0, ahead: (l.drift ?? 0) / life, opacity: l.opacity ?? 1, color: l.colors[Math.min(1, l.colors.length - 1)],
    shape: 'circle' as Vfx3dParticles['shape'], radius: 0.02, rim: false, out: 0, upMin: 0, upMax: 0, gravity: 0, stretch: false, trail: 0, growth: 'shrink' as Vfx3dParticles['growth'],
    sizeMin: l.size * 0.7 * drawn.scale, sizeMax: l.size * 1.3 * drawn.scale,
  };
  if (l.type === 'trails') {
    const sized = { ...base, sizeMin: base.sizeMin * 1.2, sizeMax: base.sizeMax * 1.2, trail: l.size * 1.1, growth: 'shrink' as const };
    if (l.inward) return { ...sized, shape: 'sphere', radius: spread * 0.85, rim: true, out: (-spread * 0.85) / life, growth: 'steady' };
    // height = up (1 - q2) + 4 rise q (1 - q): a throw under gravity
    const high = rise * 0.85;
    return { ...sized, out: (spread * 0.85) / life, upMin: (4 * rise * 0.45) / life, upMax: (4 * rise * 1.2) / life, gravity: (2 * up + 8 * high) / life ** 2 };
  }
  if (l.type === 'smoke') {
    return { ...base, radius: Math.max(0.02, spread * (loop ? 0.9 : 0.35)), out: loop ? 0 : (spread * 0.5) / life, upMin: (rise * 0.8) / life, upMax: (rise * 1.2) / life, growth: 'puff' };
  }
  const streak = (l.shape ?? 'streak') === 'streak' || l.shape === 'drop';
  if (rise < 0) return { ...base, radius: spread, upMin: rise / life, upMax: rise / life, stretch: streak, growth: 'steady' };
  if (rise > 0.5 || loop) return { ...base, radius: Math.max(0.02, spread), upMin: (rise * 0.7) / life, upMax: (rise * 1.2) / life, stretch: streak && Boolean(l.drift), growth: 'puff' };
  return {
    ...base, shape: up > 0.2 ? 'sphere' : 'circle', out: (spread * 0.8) / life, stretch: streak,
    upMin: (2.6 * rise * 0.6) / life, upMax: (2.6 * rise * 1.6) / life, gravity: (5.2 * rise * 1.1) / life ** 2,
  };
}

/** One particle in the drawing style of the effect. scale: picture width for a particle of radius 1 */
function particlePicture(l: PaintedVfxLayer, recipe: PaintedVfxRecipe) {
  const smoke = l.type === 'smoke';
  const one: PaintedVfxLayer = {
    name: l.name, type: smoke ? 'smoke' : 'sparks', colors: l.colors, size: smoke ? 0.35 : 0.22, count: 1, up: 1, spread: 0, rise: 0,
    shape: l.type === 'trails' || !l.shape || l.shape === 'streak' || l.shape === 'drop' ? 'dot' : l.shape, outline: l.outline, halo: l.halo, seed: l.seed, roughness: l.roughness,
  };
  const own: PaintedVfxRecipe = { look: recipe.look, layers: [one], frames: 6, fps: 12, loop: false, gridSize: 112, elevation: 0, directions: 1, seed: recipe.seed };
  let art: ReturnType<typeof renderPaintedVfx>;
  try {
    art = renderPaintedVfx(own, ['E']);
  } catch {
    return undefined;
  }
  const { width: w, height: h } = art;
  const cx = art.pivot.x;
  const cy = art.pivot.y - vfxUnit(own.gridSize, 0);
  let best = { core: 0, all: 0, f: art.frames.E![0] };
  for (const f of art.frames.E!) {
    let core = 0;
    let all = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = f[(y * w + x) * 4 + 3];
        if (a < 4) continue;
        const far = Math.max(Math.abs(x + 0.5 - cx), Math.abs(y + 0.5 - cy));
        all = Math.max(all, far);
        if (a > 150) core = Math.max(core, far);
      }
    }
    if (core > best.core) best = { core, all, f };
  }
  if (!best.core) return undefined;
  const half = Math.ceil(best.all) + 2;
  const n = half * 2;
  const data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const sx = Math.round(cx) - half + x;
      const sy = Math.round(cy) - half + y;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const from = (sy * w + sx) * 4;
      data.set(best.f.subarray(from, from + 4), (y * n + x) * 4);
    }
  }
  return { picture: { width: n, height: n, data }, scale: n / best.core };
}
