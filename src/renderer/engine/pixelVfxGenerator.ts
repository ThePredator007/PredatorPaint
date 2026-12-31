import { PixelAnimationFrame, PixelSpriteData } from '@shared/types/scene';
import {
  applyPixelOutline,
  deriveHueShiftedRamp,
  drawPixelEllipse,
  drawPixelLine,
  encodePixelGridRle,
  findOrAddPaletteColor,
  setPixel,
} from './pixelEngine';

export const PIXEL_VFX_PRESETS = [
  'explosion',
  'fire',
  'lightning',
  'slash',
  'hit-spark',
  'heal-aura',
  'portal',
  'smoke-puff',
  'splash',
  'level-up',
  'beam',
  'shield',
  'tornado',
  'meteor',
  'ice-spikes',
  'blood-splat',
  'claw-swipe',
  'shockwave',
  'aura',
  'poison-cloud',
] as const;

export type PixelVfxPreset = (typeof PIXEL_VFX_PRESETS)[number];

export const PIXEL_VFX_ELEMENTS = [
  'default',
  'fire',
  'ice',
  'poison',
  'arcane',
  'holy',
  'shadow',
  'electric',
  'water',
  'earth',
  'nature',
  'blood',
  'steel',
] as const;

export type PixelVfxElement = (typeof PIXEL_VFX_ELEMENTS)[number];

export interface PixelVfxRecipe {
  preset: PixelVfxPreset;
  name?: string;
  gridSize?: number; // 16..128
  gridWidth?: number;
  gridHeight?: number;
  frameCount?: number; // 4..24
  fps?: number; // 4..30
  loop?: boolean;
  element?: PixelVfxElement;
  primaryColor?: string;
  secondaryColor?: string;
  coreColor?: string;
  outlineStyle?: 'none' | 'black' | 'selective';
  seed?: number;
}

interface VfxColorSet {
  core: number;      // hottest white / bright center
  bright: number;    // inner highlight
  mid: number;       // main body
  dark: number;      // outer trail / shadow
  smoke: number;     // secondary smoke / deep tone
}

const ELEMENT_PALETTES: Record<Exclude<PixelVfxElement, 'default'>, [string, string, string, string, string]> = {
  fire: ['#fffbe6', '#fee761', '#f77622', '#c42430', '#3a2d3d'],
  ice: ['#ffffff', '#c7f9ff', '#38bdf8', '#1d4ed8', '#1e293b'],
  poison: ['#f0ffd6', '#a3e635', '#22c55e', '#15803d', '#1e2e24'],
  arcane: ['#ffffff', '#f0abfc', '#a855f7', '#581c87', '#1e1033'],
  holy: ['#ffffff', '#fef08a', '#facc15', '#d97706', '#451a03'],
  shadow: ['#e2e8f0', '#a855f7', '#4c1d95', '#1e1b4b', '#090714'],
  electric: ['#ffffff', '#a5f3fc', '#22d3ee', '#0284c7', '#172554'],
  water: ['#ffffff', '#bae6fd', '#0ea5e9', '#1e40af', '#0f172a'],
  earth: ['#fef3c7', '#d97706', '#92400e', '#57280a', '#291509'],
  nature: ['#f7fee7', '#bef264', '#16a34a', '#14532d', '#0d2618'],
  blood: ['#ffe4e6', '#fb7185', '#e11d48', '#881337', '#3b0712'],
  steel: ['#ffffff', '#e2e8f0', '#94a3b8', '#475569', '#1e293b'],
};

const PRESET_DEFAULT_ELEMENT: Record<PixelVfxPreset, Exclude<PixelVfxElement, 'default'>> = {
  explosion: 'fire',
  fire: 'fire',
  lightning: 'electric',
  slash: 'ice',
  'hit-spark': 'holy',
  'heal-aura': 'poison',
  portal: 'arcane',
  'smoke-puff': 'shadow',
  splash: 'water',
  'level-up': 'holy',
  beam: 'arcane',
  shield: 'electric',
  tornado: 'nature',
  meteor: 'fire',
  'ice-spikes': 'ice',
  'blood-splat': 'blood',
  'claw-swipe': 'blood',
  shockwave: 'steel',
  aura: 'holy',
  'poison-cloud': 'poison',
};

const PRESET_DEFAULTS: Record<PixelVfxPreset, { frames: number; fps: number; loop: boolean }> = {
  explosion: { frames: 10, fps: 14, loop: false },
  fire: { frames: 8, fps: 12, loop: true },
  lightning: { frames: 8, fps: 16, loop: false },
  slash: { frames: 8, fps: 16, loop: false },
  'hit-spark': { frames: 6, fps: 16, loop: false },
  'heal-aura': { frames: 8, fps: 10, loop: true },
  portal: { frames: 8, fps: 12, loop: true },
  'smoke-puff': { frames: 8, fps: 10, loop: false },
  splash: { frames: 8, fps: 12, loop: false },
  'level-up': { frames: 10, fps: 12, loop: false },
  beam: { frames: 10, fps: 16, loop: false },
  shield: { frames: 8, fps: 10, loop: true },
  tornado: { frames: 8, fps: 14, loop: true },
  meteor: { frames: 12, fps: 15, loop: false },
  'ice-spikes': { frames: 10, fps: 14, loop: false },
  'blood-splat': { frames: 8, fps: 16, loop: false },
  'claw-swipe': { frames: 8, fps: 18, loop: false },
  shockwave: { frames: 8, fps: 15, loop: false },
  aura: { frames: 8, fps: 12, loop: true },
  'poison-cloud': { frames: 8, fps: 10, loop: true },
};

function hash01(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildVfxColors(recipe: PixelVfxRecipe, palette: string[]): VfxColorSet {
  const elKey =
    recipe.element && recipe.element !== 'default'
      ? recipe.element
      : PRESET_DEFAULT_ELEMENT[recipe.preset];

  let [coreHex, brightHex, midHex, darkHex, smokeHex] = ELEMENT_PALETTES[elKey];

  if (recipe.preset === 'smoke-puff' && (!recipe.element || recipe.element === 'default') && !recipe.primaryColor) {
    coreHex = '#f1f5f9';
    brightHex = '#cbd5e1';
    midHex = '#94a3b8';
    darkHex = '#64748b';
    smokeHex = '#334155';
  }

  if (recipe.primaryColor) {
    const r = deriveHueShiftedRamp(recipe.primaryColor);
    brightHex = r.highlight;
    midHex = r.base;
    darkHex = r.shadow;
    smokeHex = r.outline;
  }
  if (recipe.secondaryColor) {
    darkHex = recipe.secondaryColor;
  }
  if (recipe.coreColor) {
    coreHex = recipe.coreColor;
  }

  return {
    core: findOrAddPaletteColor(palette, coreHex),
    bright: findOrAddPaletteColor(palette, brightHex),
    mid: findOrAddPaletteColor(palette, midHex),
    dark: findOrAddPaletteColor(palette, darkHex),
    smoke: findOrAddPaletteColor(palette, smokeHex),
  };
}

function drawPlusMote(grid: Uint8Array, w: number, h: number, cx: number, cy: number, arm: number, col: number): void {
  const r = Math.max(1, Math.round(arm));
  drawPixelLine(grid, w, h, cx - r, cy, cx + r, cy, col);
  drawPixelLine(grid, w, h, cx, cy - r, cx, cy + r, col);
}

function renderVfxFrame(
  preset: PixelVfxPreset,
  w: number,
  h: number,
  frameIdx: number,
  totalFrames: number,
  c: VfxColorSet,
  seed: number
): Uint8Array {
  const grid = new Uint8Array(w * h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const s = Math.min(w, h) / 32;
  const t = totalFrames <= 1 ? 0.5 : frameIdx / (totalFrames - 1);
  const loopPhase = (frameIdx / Math.max(1, totalFrames)) * Math.PI * 2;

  switch (preset) {
    case 'explosion': {
      if (t < 0.16) {
        // Initial blinding flash + shock ring
        const r = (5.0 + t * 28) * s;
        drawPixelEllipse(grid, w, h, cx, cy, r * 1.15, r * 1.15, c.bright, false);
        drawPixelEllipse(grid, w, h, cx, cy, r * 0.8, r * 0.8, c.core, true);
      } else if (t < 0.65) {
        // Expanding multi-lobe pixel fireball + sparks
        const k = (t - 0.16) / 0.49;
        const mainR = (6.5 + k * 7.2) * s;
        // Outer dark smoke/red lobes
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2 + hash01(seed + i * 7) * 0.5;
          const dist = mainR * (0.42 + k * 0.35);
          const lr = (3.8 + hash01(seed + i * 19) * 2.4) * (1 - k * 0.25) * s;
          drawPixelEllipse(grid, w, h, cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, lr, lr, k > 0.65 ? c.smoke : c.dark, true);
        }
        // Mid orange fireball
        drawPixelEllipse(grid, w, h, cx, cy, mainR * 0.85, mainR * 0.82, c.mid, true);
        // Inner hot bright yellow/white core
        if (k < 0.72) {
          drawPixelEllipse(grid, w, h, cx, cy - 0.5 * s, mainR * (0.58 - k * 0.5), mainR * (0.58 - k * 0.5), c.bright, true);
        }
        if (k < 0.35) {
          drawPixelEllipse(grid, w, h, cx, cy, mainR * 0.32, mainR * 0.32, c.core, true);
        }
        // Flying ember pixels
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + seed * 0.3;
          const dist = (6 + k * 9.5 + hash01(seed + i * 31) * 3) * s;
          setPixel(grid, w, h, cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, i % 2 === 0 ? c.core : c.bright);
        }
      } else {
        // Dissipating smoke puffs + fading sparks
        const k = (t - 0.65) / 0.35;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + hash01(seed + i * 13) * 0.4;
          const dist = (6.2 + k * 5.8) * s;
          const lr = Math.max(0.8, (3.6 * (1 - k * 0.75)) * s);
          drawPixelEllipse(grid, w, h, cx + Math.cos(a) * dist, cy + Math.sin(a) * dist - k * 2.5 * s, lr, lr, i % 2 === 0 ? c.smoke : c.dark, true);
        }
      }
      break;
    }

    case 'fire': {
      // Seamless looping rising pixel flame!
      const baseY = h * 0.84;
      for (let py = Math.floor(h * 0.16); py <= Math.ceil(baseY); py++) {
        const ny = (baseY - py) / (baseY - h * 0.16); // 0 at bottom, 1 at top tip
        const sway = Math.sin(ny * 5.2 - loopPhase) * (2.6 * ny * s);
        const halfW = (1 - Math.pow(ny, 0.82)) * 8.6 * s + Math.sin(ny * 7.5 - loopPhase * 2) * 1.1 * s;
        for (let px = Math.floor(cx - 12 * s); px <= Math.ceil(cx + 12 * s); px++) {
          const dx = Math.abs(px - (cx + sway));
          if (dx > halfW) continue;
          const radial = dx / Math.max(0.5, halfW);
          const heat = (1 - radial * 0.72) * (1 - ny * 0.68);
          if (heat > 0.66) setPixel(grid, w, h, px, py, c.core);
          else if (heat > 0.46) setPixel(grid, w, h, px, py, c.bright);
          else if (heat > 0.25) setPixel(grid, w, h, px, py, c.mid);
          else setPixel(grid, w, h, px, py, c.dark);
        }
      }
      // Rising seamless embers
      for (let i = 0; i < 4; i++) {
        const emT = ((frameIdx / Math.max(1, totalFrames)) + i * 0.25) % 1;
        const ex = cx + Math.sin(emT * Math.PI * 3 + i * 2.1) * 5.2 * s;
        const ey = baseY - emT * h * 0.72;
        setPixel(grid, w, h, ex, ey, emT < 0.5 ? c.bright : c.mid);
      }
      break;
    }

    case 'lightning': {
      // Jagged branching pixel thunderbolt from top to ground impact
      const active = t < 0.78;
      if (active) {
        const segments = 7;
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= segments; i++) {
          const frac = i / segments;
          const jitter =
            i === 0 || i === segments
              ? 0
              : (hash01(seed + frameIdx * 17 + i * 43) - 0.5) * 9.5 * s;
          pts.push([cx + jitter, h * 0.08 + frac * h * 0.78]);
        }
        const thick = t < 0.35 ? Math.max(2, Math.round(2.4 * s)) : 1;
        // Glow halo + white core
        for (let i = 0; i < segments; i++) {
          drawPixelLine(grid, w, h, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], t < 0.5 ? c.mid : c.dark, false, thick + 2);
        }
        for (let i = 0; i < segments; i++) {
          drawPixelLine(grid, w, h, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], t < 0.55 ? c.core : c.bright, false, thick);
        }
        // Secondary side branch
        const bStart = pts[2];
        const bEndX = bStart[0] + (frameIdx % 2 === 0 ? 7.5 : -7.5) * s;
        const bEndY = bStart[1] + 8.0 * s;
        drawPixelLine(grid, w, h, bStart[0], bStart[1], bEndX, bEndY, c.bright, false, 1);

        // Ground impact spark ring
        if (t >= 0.12) {
          const ringR = (3.2 + t * 5.5) * s;
          drawPixelEllipse(grid, w, h, cx, h * 0.86, ringR, ringR * 0.35, c.bright, false);
          drawPixelEllipse(grid, w, h, cx, h * 0.86, ringR * 0.45, ringR * 0.25, c.core, true);
        }
      } else {
        // Afterglow sparks
        for (let i = 0; i < 6; i++) {
          const sx = cx + (hash01(seed + i * 29) - 0.5) * 14 * s;
          const sy = h * 0.2 + hash01(seed + i * 61) * h * 0.65;
          setPixel(grid, w, h, sx, sy, c.bright);
        }
      }
      break;
    }

    case 'slash': {
      // Sweeping 3-tone crescent sword slash arc!
      const sweepStart = -2.2 + t * 2.4;
      const sweepEnd = Math.min(1.6, sweepStart + (1 - t * 0.55) * 2.5);
      const rOuter = (11.5 + t * 1.8) * s;
      const thickness = Math.max(1.2, (4.2 * (1 - t * 0.75)) * s);
      for (let a = sweepStart; a <= sweepEnd; a += 0.045) {
        const arcFrac = (a - sweepStart) / Math.max(0.01, sweepEnd - sweepStart); // 1 = leading blade tip!
        const localThick = thickness * Math.sin(arcFrac * Math.PI * 0.85 + 0.15);
        for (let dr = 0; dr <= localThick; dr += 0.7) {
          const r = rOuter - dr;
          const px = cx - 2 * s + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r * 0.88;
          const col =
            dr < localThick * 0.32 && arcFrac > 0.35
              ? c.core
              : dr < localThick * 0.68
                ? c.bright
                : c.mid;
          setPixel(grid, w, h, px, py, col);
        }
      }
      // Flying slash sparks at leading edge
      if (t > 0.2 && t < 0.85) {
        for (let i = 0; i < 4; i++) {
          const sa = sweepEnd - i * 0.25;
          const sr = rOuter + (1.5 + t * 3.5) * s;
          setPixel(grid, w, h, cx - 2 * s + Math.cos(sa) * sr, cy + Math.sin(sa) * sr * 0.88, i === 0 ? c.core : c.bright);
        }
      }
      break;
    }

    case 'hit-spark': {
      // High-impact radial star flash + expanding shockwave + shards
      const ringR = (3.5 + t * 10.5) * s;
      if (t < 0.55) {
        const starLen = (9.5 * (1 - t * 1.1)) * s;
        drawPixelLine(grid, w, h, cx - starLen, cy, cx + starLen, cy, c.bright, false, Math.max(1, Math.round(1.6 * s)));
        drawPixelLine(grid, w, h, cx, cy - starLen, cx, cy + starLen, c.bright, false, Math.max(1, Math.round(1.6 * s)));
        drawPixelEllipse(grid, w, h, cx, cy, (3.6 * (1 - t)) * s, (3.6 * (1 - t)) * s, c.core, true);
      }
      drawPixelEllipse(grid, w, h, cx, cy, ringR, ringR, t < 0.4 ? c.bright : c.mid, false);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.35;
        const d0 = (3.5 + t * 9.5) * s;
        const d1 = d0 + (3.2 * (1 - t * 0.7)) * s;
        drawPixelLine(grid, w, h, cx + Math.cos(a) * d0, cy + Math.sin(a) * d0, cx + Math.cos(a) * d1, cy + Math.sin(a) * d1, i % 2 === 0 ? c.core : c.mid);
      }
      break;
    }

    case 'heal-aura': {
      // Looping glowing rune ring + rising pixel '+' healing crosses!
      const baseY = h * 0.8;
      const ringR = (10.5 + Math.sin(loopPhase) * 1.2) * s;
      drawPixelEllipse(grid, w, h, cx, baseY, ringR, ringR * 0.34, c.mid, false);
      drawPixelEllipse(grid, w, h, cx, baseY, ringR * 0.72, ringR * 0.24, c.bright, false);
      // Soft vertical light pillars
      for (let i = -1; i <= 1; i++) {
        const bx = cx + i * 5.2 * s;
        const topY = h * 0.28 + Math.sin(loopPhase + i) * 3.0 * s;
        drawPixelLine(grid, w, h, bx, baseY - 1 * s, bx, topY, c.dark);
      }
      // Rising '+' motes
      for (let i = 0; i < 4; i++) {
        const mT = ((frameIdx / Math.max(1, totalFrames)) + i * 0.25) % 1;
        const mx = cx + Math.cos(i * 1.9 + loopPhase * 0.5) * 7.2 * s;
        const my = baseY - 2 * s - mT * (h * 0.62);
        drawPlusMote(grid, w, h, mx, my, (1.4 + (1 - mT) * 0.8) * s, mT < 0.45 ? c.core : c.bright);
      }
      break;
    }

    case 'portal': {
      // Seamless looping swirling pixel vortex!
      const rx = 9.5 * s;
      const ry = 12.2 * s;
      drawPixelEllipse(grid, w, h, cx, cy, rx + 1.5 * s, ry + 1.5 * s, c.dark, true);
      drawPixelEllipse(grid, w, h, cx, cy, rx, ry, c.smoke, true);
      // Rotating spiral arms
      for (let arm = 0; arm < 3; arm++) {
        for (let step = 0; step < 26; step++) {
          const frac = step / 25;
          const a = loopPhase + arm * ((Math.PI * 2) / 3) + frac * Math.PI * 2.4;
          const px = cx + Math.cos(a) * rx * frac;
          const py = cy + Math.sin(a) * ry * frac;
          const col = frac < 0.35 ? c.core : frac < 0.72 ? c.bright : c.mid;
          setPixel(grid, w, h, px, py, col);
          setPixel(grid, w, h, px + 1, py, col);
        }
      }
      drawPixelEllipse(grid, w, h, cx, cy, 2.2 * s, 2.8 * s, c.core, true);
      break;
    }

    case 'smoke-puff': {
      // Soft cartoon RPG pixel smoke clouds expanding and drifting upward
      const count = 6;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + seed * 0.4;
        const spread = (2.5 + t * 7.8) * s;
        const px = cx + Math.cos(a) * spread;
        const py = cy + Math.sin(a) * spread * 0.75 - t * 4.5 * s;
        const r = Math.max(0.8, (4.8 * Math.sin(Math.min(1, t * 0.85 + 0.15) * Math.PI)) * s);
        drawPixelEllipse(grid, w, h, px, py + 0.7 * s, r, r, c.dark, true);
        drawPixelEllipse(grid, w, h, px, py, r * 0.86, r * 0.86, c.mid, true);
        if (t < 0.65) {
          drawPixelEllipse(grid, w, h, px - r * 0.22, py - r * 0.25, r * 0.45, r * 0.45, c.bright, true);
        }
      }
      break;
    }

    case 'splash': {
      // Liquid/poison crown splash + parabolic droplets + expanding ripple
      const baseY = h * 0.8;
      const rippleR = (4.5 + t * 9.5) * s;
      drawPixelEllipse(grid, w, h, cx, baseY, rippleR, rippleR * 0.3, c.mid, false);
      if (t < 0.75) {
        const crownH = Math.sin((t / 0.75) * Math.PI) * 10.5 * s;
        drawPixelEllipse(grid, w, h, cx, baseY - crownH * 0.3, (4.8 + t * 4) * s, Math.max(1.5, crownH * 0.45), c.mid, true);
        drawPixelEllipse(grid, w, h, cx, baseY - crownH * 0.4, (3.2 + t * 2) * s, Math.max(1, crownH * 0.28), c.bright, true);
      }
      // Parabolic droplets
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const vx = i * 3.1 * s;
        const vy = -(10.5 + (3 - Math.abs(i)) * 2.2) * s;
        const dx = cx + vx * t;
        const dy = baseY + vy * t + 14.5 * s * t * t;
        if (dy <= baseY + 2 * s) {
          drawPixelEllipse(grid, w, h, dx, dy, 1.3 * s, 1.3 * s, Math.abs(i) <= 1 ? c.core : c.bright, true);
        }
      }
      break;
    }

    case 'level-up': {
      // Golden vertical light beam + rising stars + expanding halo!
      const baseY = h * 0.82;
      const beamW = Math.sin(t * Math.PI) * 7.8 * s;
      if (beamW > 0.6) {
        for (let py = Math.floor(h * 0.08); py <= Math.ceil(baseY); py++) {
          for (let px = Math.floor(cx - beamW); px <= Math.ceil(cx + beamW); px++) {
            const nx = Math.abs(px - cx) / Math.max(0.5, beamW);
            setPixel(grid, w, h, px, py, nx < 0.36 ? c.core : nx < 0.7 ? c.bright : c.mid);
          }
        }
      }
      const haloR = (5.0 + t * 9.0) * s;
      drawPixelEllipse(grid, w, h, cx, baseY, haloR, haloR * 0.32, c.bright, false);
      // Rising star sparkles
      for (let i = 0; i < 6; i++) {
        const sx = cx + Math.sin(i * 2.3 + t * 4) * (7.5 + t * 3) * s;
        const sy = baseY - (t * 0.85 + hash01(seed + i * 19) * 0.3) * h * 0.78;
        if (sy > 2 && sy < baseY) {
          drawPlusMote(grid, w, h, sx, sy, (1.5 * (1 - t * 0.5)) * s, i % 2 === 0 ? c.core : c.bright);
        }
      }
      break;
    }

    case 'beam': {
      // Charge orb on left -> blazing horizontal laser beam -> impact burst on right
      const startX = w * 0.14;
      const endX = w * 0.88;
      if (t < 0.22) {
        const cr = (2.5 + (t / 0.22) * 4.5) * s;
        drawPixelEllipse(grid, w, h, startX, cy, cr * 1.3, cr * 1.3, c.mid, false);
        drawPixelEllipse(grid, w, h, startX, cy, cr * 0.75, cr * 0.75, c.core, true);
      } else {
        const bt = (t - 0.22) / 0.78;
        const reachX = bt < 0.2 ? startX + (endX - startX) * (bt / 0.2) : endX;
        const halfH = Math.max(0.8, Math.sin((1 - bt * 0.75) * Math.PI * 0.5) * 4.8 * s);
        for (let px = Math.floor(startX); px <= Math.ceil(reachX); px++) {
          const wave = Math.sin(px * 0.35 - t * 18) * 0.6 * s;
          for (let py = Math.floor(cy - halfH - 1.5 * s); py <= Math.ceil(cy + halfH + 1.5 * s); py++) {
            const dy = Math.abs(py - (cy + wave));
            if (dy <= halfH * 0.38) setPixel(grid, w, h, px, py, c.core);
            else if (dy <= halfH * 0.75) setPixel(grid, w, h, px, py, c.bright);
            else if (dy <= halfH * 1.15) setPixel(grid, w, h, px, py, c.mid);
          }
        }
        drawPixelEllipse(grid, w, h, startX, cy, halfH * 1.25, halfH * 1.25, c.bright, true);
        drawPixelEllipse(grid, w, h, startX, cy, halfH * 0.65, halfH * 0.65, c.core, true);
        if (bt >= 0.18) {
          const ir = (3.2 + Math.sin(bt * Math.PI) * 3.8) * s;
          drawPixelEllipse(grid, w, h, reachX, cy, ir, ir, c.bright, true);
          drawPixelEllipse(grid, w, h, reachX, cy, ir * 0.5, ir * 0.5, c.core, true);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + t * 5;
            setPixel(grid, w, h, reachX + Math.cos(a) * (ir + 2.5 * s), cy + Math.sin(a) * (ir + 2.5 * s), c.core);
          }
        }
      }
      break;
    }

    case 'shield': {
      // Looping energy dome barrier with pulsing rim + hex glints + orbiting motes
      const r = (10.8 + Math.sin(loopPhase) * 0.7) * s;
      drawPixelEllipse(grid, w, h, cx, cy, r, r, c.mid, false);
      drawPixelEllipse(grid, w, h, cx, cy, r - 1 * s, r - 1 * s, c.bright, false);
      // Top specular arc
      for (let a = -2.3; a <= -0.8; a += 0.08) {
        setPixel(grid, w, h, cx + Math.cos(a) * (r - 2.2 * s), cy + Math.sin(a) * (r - 2.2 * s), c.core);
      }
      // Rotating hex lattice sparkles inside dome
      for (let i = 0; i < 5; i++) {
        const a = loopPhase + (i * Math.PI * 2) / 5;
        const gx = cx + Math.cos(a) * r * 0.58;
        const gy = cy + Math.sin(a) * r * 0.58;
        drawPlusMote(grid, w, h, gx, gy, 1.2 * s, i % 2 === 0 ? c.core : c.bright);
      }
      break;
    }

    case 'tornado': {
      // Swirling pixel vortex cone wider at top, narrow at bottom
      const topY = h * 0.14;
      const botY = h * 0.88;
      const bands = 14;
      for (let b = 0; b <= bands; b++) {
        const frac = b / bands; // 0 top, 1 bottom
        const y = topY + frac * (botY - topY);
        const rx = (10.2 * (1 - frac * 0.68) + 1.4) * s;
        const sway = Math.sin(loopPhase + frac * 5.2) * 2.2 * s * (1 - frac * 0.4);
        drawPixelEllipse(grid, w, h, cx + sway, y, rx, Math.max(1, 1.8 * s), b % 3 === 0 ? c.bright : b % 2 === 0 ? c.mid : c.dark, false);
        const frontX = cx + sway + Math.cos(loopPhase * 2 + b * 0.9) * rx;
        setPixel(grid, w, h, frontX, y, c.core);
      }
      break;
    }

    case 'meteor': {
      // Diagonal blazing meteor falling to ground -> crater explosion!
      const impactY = h * 0.78;
      if (t < 0.45) {
        const kt = t / 0.45;
        const mx = w * 0.18 + kt * (cx - w * 0.18);
        const my = h * 0.14 + kt * (impactY - h * 0.14);
        // Warning ground ring
        drawPixelEllipse(grid, w, h, cx, impactY, (4 + kt * 3) * s, 1.8 * s, c.dark, false);
        // Blazing tail
        drawPixelLine(grid, w, h, mx - 7 * s, my - 8 * s, mx, my, c.dark, false, Math.max(1, Math.round(3.4 * s)));
        drawPixelLine(grid, w, h, mx - 4.5 * s, my - 5 * s, mx, my, c.bright, false, Math.max(1, Math.round(2.2 * s)));
        drawPixelEllipse(grid, w, h, mx, my, 3.4 * s, 3.4 * s, c.mid, true);
        drawPixelEllipse(grid, w, h, mx, my, 2.0 * s, 2.0 * s, c.core, true);
      } else {
        const kt = (t - 0.45) / 0.55;
        const shockR = (4.5 + kt * 9.5) * s;
        drawPixelEllipse(grid, w, h, cx, impactY, shockR, shockR * 0.36, kt < 0.5 ? c.core : c.mid, false);
        const fireR = Math.max(1.2, (7.8 * (1 - kt * 0.72)) * s);
        drawPixelEllipse(grid, w, h, cx, impactY - kt * 4 * s, fireR, fireR * 0.9, kt > 0.65 ? c.smoke : c.mid, true);
        if (kt < 0.55) {
          drawPixelEllipse(grid, w, h, cx, impactY - kt * 2.5 * s, fireR * 0.55, fireR * 0.55, c.core, true);
        }
        for (let i = 0; i < 7; i++) {
          const a = -Math.PI * (0.12 + (i / 6) * 0.76);
          const dist = (4 + kt * 9.5) * s;
          setPixel(grid, w, h, cx + Math.cos(a) * dist, impactY + Math.sin(a) * dist, i % 2 === 0 ? c.core : c.bright);
        }
      }
      break;
    }

    case 'ice-spikes': {
      // Sharp crystalline shards erupting upward from ground frost ring
      const baseY = h * 0.84;
      const grow = t < 0.35 ? t / 0.35 : t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
      drawPixelEllipse(grid, w, h, cx, baseY, (6 + t * 6.5) * s, 2.4 * s, c.mid, false);
      const spikes = [
        { ox: -6.5, lean: -2.2, h: 11.5, w: 2.2 },
        { ox: -2.8, lean: -0.9, h: 15.5, w: 2.8 },
        { ox: 0.5, lean: 0.3, h: 18.5, w: 3.2 },
        { ox: 3.8, lean: 1.4, h: 14.2, w: 2.6 },
        { ox: 7.0, lean: 2.5, h: 10.2, w: 2.0 },
      ];
      for (const sp of spikes) {
        const sh = sp.h * grow * s;
        if (sh < 1.5) continue;
        const bx = cx + sp.ox * s;
        const tx = bx + sp.lean * grow * s;
        const ty = baseY - sh;
        drawPixelLine(grid, w, h, bx, baseY, tx, ty, c.dark, false, Math.max(1, Math.round(sp.w * s)));
        drawPixelLine(grid, w, h, bx - 0.5 * s, baseY, tx, ty, c.bright, false, Math.max(1, Math.round(sp.w * 0.55 * s)));
        drawPixelLine(grid, w, h, tx, ty, bx, baseY - sh * 0.4, c.core, false, 1);
      }
      if (t > 0.25) {
        for (let i = 0; i < 5; i++) {
          const gx = cx + (i - 2) * 4.2 * s;
          const gy = baseY - (5 + t * 11 + (i % 2) * 3) * s;
          drawPlusMote(grid, w, h, gx, gy, 1.1 * s, c.core);
        }
      }
      break;
    }

    case 'blood-splat': {
      // High-velocity directional combat splatter + droplets + ground puddle
      const coreR = Math.max(0.8, (4.8 * (1 - t * 0.85)) * s);
      if (t < 0.6) {
        drawPixelEllipse(grid, w, h, cx, cy, coreR, coreR, c.mid, true);
        drawPixelEllipse(grid, w, h, cx - 0.6 * s, cy - 0.6 * s, coreR * 0.5, coreR * 0.5, c.bright, true);
      }
      for (let i = 0; i < 9; i++) {
        const a = -2.4 + (i / 8) * 3.4 + hash01(seed + i * 11) * 0.25;
        const spd = (5.5 + hash01(seed + i * 23) * 7.5) * s;
        const dx = cx + Math.cos(a) * spd * t;
        const dy = cy + Math.sin(a) * spd * t + 7.5 * s * t * t;
        const dr = Math.max(0.7, (2.1 * (1 - t * 0.55)) * s);
        drawPixelEllipse(grid, w, h, dx, dy, dr, dr, i % 3 === 0 ? c.bright : c.dark, true);
      }
      if (t > 0.35) {
        const pr = ((t - 0.35) / 0.65) * 6.5 * s;
        drawPixelEllipse(grid, w, h, cx, h * 0.86, pr, Math.max(1, pr * 0.28), c.dark, true);
      }
      break;
    }

    case 'claw-swipe': {
      // Triple diagonal feral claw gashes tearing top-right to bottom-left!
      for (let k = -1; k <= 1; k++) {
        const delay = (k + 1) * 0.08;
        const lt = Math.max(0, Math.min(1, (t - delay) / 0.78));
        if (lt <= 0 || lt >= 1) continue;
        const ox = k * 4.4 * s;
        const oy = k * 2.6 * s;
        const x0 = cx + 8.5 * s + ox;
        const y0 = cy - 9.0 * s + oy;
        const x1 = cx - 9.5 * s + ox;
        const y1 = cy + 9.0 * s + oy;
        const pStart = Math.max(0, lt - 0.45);
        const pEnd = Math.min(1, lt * 1.35);
        const sx = x0 + (x1 - x0) * pStart;
        const sy = y0 + (y1 - y0) * pStart;
        const ex = x0 + (x1 - x0) * pEnd;
        const ey = y0 + (y1 - y0) * pEnd;
        const thick = Math.max(1, Math.round((2.4 * Math.sin(lt * Math.PI)) * s));
        drawPixelLine(grid, w, h, sx, sy, ex, ey, c.mid, false, thick + 1);
        drawPixelLine(grid, w, h, sx, sy, ex, ey, lt < 0.55 ? c.core : c.bright, false, thick);
      }
      break;
    }

    case 'shockwave': {
      // Expanding dual concentric radial impact rings + outward air streaks
      const r1 = (2.8 + t * 11.2) * s;
      const r2 = Math.max(1, (1.2 + t * 7.4) * s);
      drawPixelEllipse(grid, w, h, cx, cy, r1, r1, t < 0.45 ? c.core : c.bright, false);
      if (t < 0.8) {
        drawPixelEllipse(grid, w, h, cx, cy, r1 - 1 * s, r1 - 1 * s, c.mid, false);
        drawPixelEllipse(grid, w, h, cx, cy, r2, r2, c.dark, false);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const d0 = r1 * 0.85;
        const d1 = r1 * 1.18;
        drawPixelLine(grid, w, h, cx + Math.cos(a) * d0, cy + Math.sin(a) * d0, cx + Math.cos(a) * d1, cy + Math.sin(a) * d1, c.core);
      }
      break;
    }

    case 'aura': {
      // Dragon-Ball / ARPG power-up battle aura looping around character space!
      const baseY = h * 0.86;
      drawPixelEllipse(grid, w, h, cx, baseY, (9.5 + Math.sin(loopPhase * 2) * 1.2) * s, 2.8 * s, c.bright, false);
      for (let col = -4; col <= 4; col++) {
        const dist = Math.abs(col) / 4;
        const px = cx + col * 2.1 * s;
        const colH = (1 - dist * 0.55) * (15.5 + Math.sin(loopPhase * 2 + col * 1.3) * 3.2) * s;
        drawPixelLine(grid, w, h, px, baseY, px, baseY - colH, dist < 0.35 ? c.bright : c.mid, false, Math.max(1, Math.round(1.6 * s)));
        if (dist < 0.5) {
          drawPixelLine(grid, w, h, px, baseY, px, baseY - colH * 0.6, c.core, false, 1);
        }
      }
      for (let i = 0; i < 5; i++) {
        const mT = ((frameIdx / Math.max(1, totalFrames)) + i * 0.2) % 1;
        const sx = cx + Math.sin(i * 2.5 + loopPhase) * 8.5 * s;
        const sy = baseY - mT * h * 0.75;
        setPixel(grid, w, h, sx, sy, c.core);
      }
      break;
    }

    case 'poison-cloud': {
      // Looping toxic miasma cloud + rising bubbles bursting at top
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.sin(loopPhase) * 0.25;
        const px = cx + Math.cos(a) * 5.2 * s;
        const py = cy + 2 * s + Math.sin(a) * 3.4 * s + Math.sin(loopPhase + i) * 1.1 * s;
        const r = (4.8 + Math.sin(loopPhase + i * 1.7) * 0.7) * s;
        drawPixelEllipse(grid, w, h, px, py, r, r * 0.85, i % 2 === 0 ? c.dark : c.mid, true);
      }
      drawPixelEllipse(grid, w, h, cx, cy + 1.5 * s, 5.5 * s, 4.2 * s, c.mid, true);
      for (let i = 0; i < 4; i++) {
        const bT = ((frameIdx / Math.max(1, totalFrames)) + i * 0.25) % 1;
        const bx = cx + (i - 1.5) * 3.6 * s + Math.sin(bT * 6 + i) * 1.0 * s;
        const by = cy + 4 * s - bT * 13.5 * s;
        const br = (1.2 + bT * 1.1) * s;
        drawPixelEllipse(grid, w, h, bx, by, br, br, bT > 0.75 ? c.core : c.bright, bT < 0.75);
      }
      break;
    }
  }

  return grid;
}

/**
 * Generates a standalone animated Pixel VFX sprite (`PixelSpriteData`) ready for
 * PredatorPaint timeline playback, GIF/MP4 export, and Unity 6 / Aseprite sprite sheet export!
 */
export function generatePixelVfxSprite(recipe: PixelVfxRecipe): PixelSpriteData {
  const def = PRESET_DEFAULTS[recipe.preset] ?? PRESET_DEFAULTS.explosion;
  const gw = Math.max(16, Math.min(128, Math.round(recipe.gridWidth ?? recipe.gridSize ?? 32)));
  const gh = Math.max(16, Math.min(128, Math.round(recipe.gridHeight ?? recipe.gridSize ?? 32)));
  const frameCount = Math.max(4, Math.min(24, Math.round(recipe.frameCount ?? def.frames)));
  const fps = Math.max(4, Math.min(30, Math.round(recipe.fps ?? def.fps)));
  const loop = recipe.loop ?? def.loop;
  const outlineStyle = recipe.outlineStyle ?? 'none';
  const seed = recipe.seed ?? 1;

  const palette: string[] = [];
  const colors = buildVfxColors(recipe, palette);
  const frames: PixelAnimationFrame[] = [];

  for (let f = 0; f < frameCount; f++) {
    let g = renderVfxFrame(recipe.preset, gw, gh, f, frameCount, colors, seed);
    if (outlineStyle !== 'none') {
      g = applyPixelOutline(g, gw, gh, palette, outlineStyle);
    }
    frames.push({
      rleBase64: encodePixelGridRle(g),
      durationMs: Math.round(1000 / fps),
    });
  }

  return {
    gridWidth: gw,
    gridHeight: gh,
    perspective: 'side-view',
    directions: ['S'],
    palette,
    activeAnimation: recipe.preset,
    activeDirection: 'S',
    outlineStyle,
    shadingStyle: 'cel',
    animations: {
      [recipe.preset]: {
        name: recipe.preset,
        fps,
        loop,
        framesByDirection: {
          S: frames,
        },
      },
    },
    characterRecipe: { kind: 'vfx', ...recipe, gridWidth: gw, gridHeight: gh, frameCount, fps, loop },
  };
}
