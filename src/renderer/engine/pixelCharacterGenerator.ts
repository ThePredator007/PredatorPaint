import {
  PixelAnimationClip,
  PixelAnimationFrame,
  PixelDirection,
  PixelPerspective,
  PixelSkeletonJoints,
  PixelSpriteData,
} from '@shared/types/scene';
import {
  ALL_8_DIRECTIONS,
  applyPixelOutline,
  deriveHueShiftedRamp,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelRect,
  decodePixelGridRle,
  encodePixelGridRle,
  findOrAddPaletteColor,
  flipPixelGridHorizontal,
  FOUR_DIRECTIONS,
  setPixel,
} from './pixelEngine';

export type PixelArchetype =
  | 'knight'
  | 'mage'
  | 'rogue'
  | 'archer'
  | 'robot'
  | 'slime'
  | 'skeleton'
  | 'villager'
  | 'humanoid';

export type PixelBodyType = 'chibi' | 'standard' | 'tall' | 'bulky';
export type PixelWeaponType = 'none' | 'sword' | 'staff' | 'bow' | 'dagger' | 'axe' | 'shield';
export type PixelHatType = 'none' | 'helmet' | 'wizard-hat' | 'hood' | 'crown' | 'bandana';
export type PixelAnimationName = 'idle' | 'walk' | 'run' | 'attack' | 'jump' | 'cast' | 'hurt' | 'death';

export interface PixelCharacterRecipe {
  name?: string;
  archetype?: PixelArchetype;
  bodyType?: PixelBodyType;
  gridSize?: number; // 16..128 (square) or gridWidth/gridHeight
  gridWidth?: number;
  gridHeight?: number;
  perspective?: PixelPerspective;
  directions?: 1 | 4 | 8 | PixelDirection[];
  animations?: PixelAnimationName[];
  outlineStyle?: 'none' | 'black' | 'selective';
  shadingStyle?: 'flat' | 'cel' | 'hue-shifted' | 'dithered';
  weapon?: PixelWeaponType;
  hat?: PixelHatType;
  cape?: boolean;
  groundShadow?: boolean;
  /** 'expand' grows the canvas so weapon/VFX never get cut; 'clip' keeps the exact grid size and cuts them off. */
  canvasFit?: 'expand' | 'clip';
  colors?: {
    skin?: string;
    hair?: string;
    primary?: string;
    secondary?: string;
    accent?: string;
    weapon?: string;
    eye?: string;
  };
  seed?: number;
}

interface ColorIndices {
  skin: [number, number, number]; // [shadow, base, hi]
  hair: [number, number, number];
  primary: [number, number, number];
  secondary: [number, number, number];
  accent: [number, number, number];
  weapon: [number, number, number];
  eye: number;
  white: number;
  shadowGround: number;
  dust: [number, number];
  slash: [number, number, number]; // [core white, bright accent, deep trail]
}

const ARCHETYPE_DEFAULTS: Record<
  PixelArchetype,
  {
    bodyType: PixelBodyType;
    weapon: PixelWeaponType;
    hat: PixelHatType;
    cape: boolean;
    colors: Required<NonNullable<PixelCharacterRecipe['colors']>>;
  }
> = {
  knight: {
    bodyType: 'bulky',
    weapon: 'sword',
    hat: 'helmet',
    cape: true,
    colors: {
      skin: '#f2c29b',
      hair: '#5c3c28',
      primary: '#7c8ea8',
      secondary: '#36415c',
      accent: '#e03e3e',
      weapon: '#d5e4f5',
      eye: '#181425',
    },
  },
  mage: {
    bodyType: 'standard',
    weapon: 'staff',
    hat: 'wizard-hat',
    cape: true,
    colors: {
      skin: '#f5cda6',
      hair: '#d9d4e8',
      primary: '#513aa6',
      secondary: '#261d54',
      accent: '#38e8ff',
      weapon: '#9c6336',
      eye: '#2ce8f5',
    },
  },
  rogue: {
    bodyType: 'standard',
    weapon: 'dagger',
    hat: 'hood',
    cape: true,
    colors: {
      skin: '#e8b38a',
      hair: '#221c2e',
      primary: '#324354',
      secondary: '#1d222e',
      accent: '#e43b44',
      weapon: '#c4d4e6',
      eye: '#feae34',
    },
  },
  archer: {
    bodyType: 'standard',
    weapon: 'bow',
    hat: 'bandana',
    cape: false,
    colors: {
      skin: '#f0be94',
      hair: '#b85c2c',
      primary: '#3c8549',
      secondary: '#6b472e',
      accent: '#f2c94c',
      weapon: '#9e6b3b',
      eye: '#181425',
    },
  },
  robot: {
    bodyType: 'bulky',
    weapon: 'none',
    hat: 'none',
    cape: false,
    colors: {
      skin: '#8ca0b8',
      hair: '#4f627a',
      primary: '#566c86',
      secondary: '#2d3748',
      accent: '#2ce8f5',
      weapon: '#ff7722',
      eye: '#00f0ff',
    },
  },
  slime: {
    bodyType: 'chibi',
    weapon: 'none',
    hat: 'none',
    cape: false,
    colors: {
      skin: '#4ce062',
      hair: '#28a846',
      primary: '#4ce062',
      secondary: '#22873e',
      accent: '#c8ff9e',
      weapon: '#ffffff',
      eye: '#141020',
    },
  },
  skeleton: {
    bodyType: 'tall',
    weapon: 'axe',
    hat: 'none',
    cape: false,
    colors: {
      skin: '#e6dfd3',
      hair: '#bfb5a4',
      primary: '#cfc6b8',
      secondary: '#4a3d52',
      accent: '#e43b44',
      weapon: '#8b9bb4',
      eye: '#ff3b3b',
    },
  },
  villager: {
    bodyType: 'chibi',
    weapon: 'none',
    hat: 'none',
    cape: false,
    colors: {
      skin: '#f2c49b',
      hair: '#784428',
      primary: '#c96f3b',
      secondary: '#4c5e85',
      accent: '#e8c468',
      weapon: '#a37b4b',
      eye: '#181425',
    },
  },
  humanoid: {
    bodyType: 'chibi',
    weapon: 'sword',
    hat: 'none',
    cape: false,
    colors: {
      skin: '#f2c29b',
      hair: '#3e2924',
      primary: '#3b6cd4',
      secondary: '#2c3554',
      accent: '#f5b83d',
      weapon: '#c8d6e8',
      eye: '#181425',
    },
  },
};

export function resolveDirections(
  dirs: PixelCharacterRecipe['directions'],
  perspective: PixelPerspective
): PixelDirection[] {
  if (Array.isArray(dirs) && dirs.length > 0) return dirs;
  if (dirs === 8) return [...ALL_8_DIRECTIONS];
  if (dirs === 4) return [...FOUR_DIRECTIONS];
  if (dirs === 1) return perspective === 'side-view' ? ['E'] : ['S'];
  if (perspective === 'side-view') return ['E', 'W'];
  return [...FOUR_DIRECTIONS];
}

function buildPaletteAndIndices(
  colors: Required<NonNullable<PixelCharacterRecipe['colors']>>,
  palette: string[]
): ColorIndices {
  const addRamp = (hex: string): [number, number, number] => {
    const r = deriveHueShiftedRamp(hex);
    return [
      findOrAddPaletteColor(palette, r.shadow),
      findOrAddPaletteColor(palette, r.base),
      findOrAddPaletteColor(palette, r.highlight),
    ];
  };
  const accentRamp = deriveHueShiftedRamp(colors.accent);
  return {
    skin: addRamp(colors.skin),
    hair: addRamp(colors.hair),
    primary: addRamp(colors.primary),
    secondary: addRamp(colors.secondary),
    accent: addRamp(colors.accent),
    weapon: addRamp(colors.weapon),
    eye: findOrAddPaletteColor(palette, colors.eye),
    white: findOrAddPaletteColor(palette, '#f8fafc'),
    shadowGround: findOrAddPaletteColor(palette, GROUND_SHADOW_HEX),
    dust: [
      findOrAddPaletteColor(palette, '#cbd5e1'),
      findOrAddPaletteColor(palette, '#7b8799'),
    ],
    slash: [
      findOrAddPaletteColor(palette, '#ffffff'),
      findOrAddPaletteColor(palette, accentRamp.highlight),
      findOrAddPaletteColor(palette, accentRamp.base),
    ],
  };
}

interface PoseEval {
  bobY: number;
  headBobY: number; // delayed secondary head follow-through
  leanX: number;
  torsoTwist: number; // -1..1 shoulder counter-rotation
  squashY: number;
  stretchX: number;
  blink: boolean;
  // Articulated feet & knees
  leftLegX: number;
  leftLegY: number;
  leftKneeBend: number;
  rightLegX: number;
  rightLegY: number;
  rightKneeBend: number;
  // Articulated hands & elbows
  leftArmX: number;
  leftArmY: number;
  rightArmX: number;
  rightArmY: number;
  // Secondary physics (cape & plume)
  capeWave: number;   // -1..1 sinusoidal wave
  capeLiftY: number;  // vertical billow (positive = trails up when falling, negative = settles)
  capeBillowX: number; // trailing drag behind motion
  plumeSway: number;
  // Weapon & combat VFX
  weaponAngle: number; // radians
  weaponGlint: boolean;
  slashPhase: number;  // 0 = off, 1 = peak smear, 2 = dissipating sparks
  castPhase: number;   // 0..1 magic energy progression
  dustPuffs: Array<{ xOff: number; yOff: number; r: number }>;
  hitFlash: boolean;
  hitSparks: boolean;
  // True rotational collapse for death (0..1 -> 0°..90°)
  deathTiltRad: number;
  weaponDropY: number;
  shadowScale: number;
}

function evaluatePose(anim: string, frameIdx: number, totalFrames: number): PoseEval {
  const t = totalFrames <= 1 ? 0 : frameIdx / totalFrames;
  const phase = t * Math.PI * 2;
  const delayedPhase = phase - 0.75; // ~1 frame follow-through lag!

  const base: PoseEval = {
    bobY: 0,
    headBobY: 0,
    leanX: 0,
    torsoTwist: 0,
    squashY: 1,
    stretchX: 1,
    blink: false,
    leftLegX: 0,
    leftLegY: 0,
    leftKneeBend: 0,
    rightLegX: 0,
    rightLegY: 0,
    rightKneeBend: 0,
    leftArmX: 0,
    leftArmY: 0,
    rightArmX: 0,
    rightArmY: 0,
    capeWave: Math.sin(delayedPhase) * 0.4,
    capeLiftY: 0,
    capeBillowX: 0,
    plumeSway: Math.sin(delayedPhase) * 0.6,
    weaponAngle: -0.35,
    weaponGlint: false,
    slashPhase: 0,
    castPhase: 0,
    dustPuffs: [],
    hitFlash: false,
    hitSparks: false,
    deathTiltRad: 0,
    weaponDropY: 0,
    shadowScale: 1,
  };

  switch (anim) {
    case 'idle': {
      // Smooth breathing cycle + delayed head/plume + blink on frame ~70%
      const breath = Math.sin(phase);
      base.bobY = breath > 0.2 ? -0.85 : breath < -0.55 ? 0.35 : 0;
      base.headBobY = Math.sin(delayedPhase) * -0.55;
      base.squashY = 1 + breath * 0.03;
      base.leftArmY = base.bobY * 0.8;
      base.rightArmY = base.bobY * 0.8;
      base.weaponAngle = -0.35 + breath * 0.08;
      base.weaponGlint = frameIdx === Math.floor(totalFrames * 0.5);
      base.blink = totalFrames >= 4 && frameIdx === totalFrames - 2;
      base.capeWave = Math.sin(delayedPhase) * 0.9;
      base.plumeSway = Math.sin(delayedPhase) * 1.1;
      return base;
    }

    case 'walk': {
      // Classic 8-frame RPG walk: Contact -> Down -> Passing -> Up (x2)
      const s = Math.sin(phase);
      const c2 = Math.cos(phase * 2); // double frequency vertical bounce!
      base.bobY = c2 < -0.2 ? 0.65 : c2 > 0.25 ? -1.25 : -0.2;
      base.headBobY = Math.cos(delayedPhase * 2) * -0.55;
      base.leanX = 0.65;
      base.torsoTwist = s * 0.6;
      base.leftLegX = s * 2.9;
      base.rightLegX = -s * 2.9;
      base.leftLegY = Math.max(0, -Math.cos(phase)) * -1.75;
      base.rightLegY = Math.max(0, Math.cos(phase)) * -1.75;
      base.leftKneeBend = Math.max(0, -Math.cos(phase)) * 1.1;
      base.rightKneeBend = Math.max(0, Math.cos(phase)) * 1.1;
      // Opposing arm swing
      base.leftArmX = -s * 2.3;
      base.rightArmX = s * 2.3;
      base.leftArmY = -Math.abs(s) * 0.55;
      base.rightArmY = -Math.abs(s) * 0.55;
      base.weaponAngle = -0.4 + s * 0.32;
      base.capeBillowX = -1.2 - Math.abs(s) * 0.8;
      base.capeWave = Math.sin(delayedPhase) * 1.4;
      base.plumeSway = -0.8 + Math.sin(delayedPhase) * 1.2;
      base.shadowScale = 1 - Math.max(0, -base.bobY) * 0.06;
      return base;
    }

    case 'run': {
      // Aggressive forward-leaning 8-frame sprint with airborne frames & foot dust!
      const s = Math.sin(phase);
      const c2 = Math.cos(phase * 2);
      base.leanX = 2.1;
      base.bobY = c2 > 0.1 ? -2.35 : 0.45;
      base.headBobY = Math.cos(delayedPhase * 2) * -0.7;
      base.torsoTwist = s * 0.9;
      base.squashY = c2 < -0.3 ? 0.92 : 1.04;
      base.leftLegX = s * 4.4;
      base.rightLegX = -s * 4.4;
      base.leftLegY = Math.max(0, -Math.cos(phase) + 0.15) * -2.6;
      base.rightLegY = Math.max(0, Math.cos(phase) + 0.15) * -2.6;
      base.leftKneeBend = Math.max(0, -Math.cos(phase)) * 1.6;
      base.rightKneeBend = Math.max(0, Math.cos(phase)) * 1.6;
      base.leftArmX = -s * 3.5;
      base.rightArmX = s * 3.5;
      base.leftArmY = -1.2;
      base.rightArmY = -1.2;
      base.weaponAngle = -0.85 + s * 0.4;
      base.capeBillowX = -3.4 - Math.abs(s) * 1.2;
      base.capeLiftY = -1.6 + Math.sin(delayedPhase) * 0.9;
      base.capeWave = Math.sin(delayedPhase * 2) * 1.6;
      base.plumeSway = -2.2 + Math.sin(delayedPhase) * 1.1;
      base.shadowScale = c2 > 0.1 ? 0.78 : 1.04;
      // Foot push-off dust puffs!
      if (c2 < -0.25) {
        base.dustPuffs.push({ xOff: -4.2, yOff: -0.8, r: 1.5 }, { xOff: -6.0, yOff: -1.8, r: 1.0 });
      } else if (Math.abs(c2) < 0.25) {
        base.dustPuffs.push({ xOff: -5.4, yOff: -1.5, r: 0.9 });
      }
      return base;
    }

    case 'attack': {
      // 8-frame high-impact melee combo: Anticipation -> Explosive Smear -> Follow-Through -> Recover
      if (t < 0.26) {
        // Deep coil back
        const k = t / 0.26;
        base.leanX = -2.2 * k;
        base.bobY = 0.8 * k;
        base.squashY = 0.92;
        base.rightArmX = -2.2 * k;
        base.rightArmY = -3.4 * k;
        base.leftArmX = 1.4 * k;
        base.weaponAngle = -2.15 * k - 0.25;
        base.capeBillowX = 1.6 * k;
        base.plumeSway = 1.4 * k;
      } else if (t < 0.52) {
        // EXPLOSIVE LUNGE + CRESCENT SMEAR!
        base.leanX = 3.2;
        base.bobY = -0.6;
        base.stretchX = 1.08;
        base.leftLegX = -2.6;
        base.rightLegX = 3.4;
        base.rightArmX = 4.2;
        base.rightArmY = 0.9;
        base.leftArmX = -2.4;
        base.weaponAngle = 1.05;
        base.slashPhase = 1;
        base.capeBillowX = -3.6;
        base.capeLiftY = -1.4;
        base.plumeSway = -2.4;
        base.dustPuffs.push({ xOff: -4.8, yOff: -0.9, r: 1.7 }, { xOff: -6.8, yOff: -2.0, r: 1.1 });
      } else if (t < 0.74) {
        // Follow-through + sparks dissipating
        base.leanX = 2.0;
        base.bobY = 0.4;
        base.rightArmX = 2.8;
        base.rightArmY = 1.4;
        base.weaponAngle = 1.25;
        base.slashPhase = 2;
        base.capeBillowX = -2.0;
        base.plumeSway = -1.1;
      } else {
        // Smooth recovery
        const rec = (t - 0.74) / 0.26;
        base.leanX = 2.0 * (1 - rec);
        base.rightArmX = 2.8 * (1 - rec);
        base.weaponAngle = 1.25 * (1 - rec) - 0.35 * rec;
        base.capeBillowX = -1.0 * (1 - rec);
      }
      return base;
    }

    case 'jump': {
      // 8-frame jump: Squash -> Launch + Dust -> Rise -> Apex -> Fall (cape up!) -> Land Squash + Dust
      if (t < 0.16) {
        base.bobY = 1.7;
        base.squashY = 0.82;
        base.stretchX = 1.14;
        base.leftArmY = 1.0;
        base.rightArmY = 1.0;
        base.shadowScale = 1.15;
      } else if (t < 0.8) {
        const airT = (t - 0.16) / 0.64;
        const height = Math.sin(airT * Math.PI);
        const vy = Math.cos(airT * Math.PI); // >0 rising, <0 falling
        base.bobY = -height * 6.4;
        base.squashY = airT < 0.2 ? 1.14 : 0.96;
        base.stretchX = airT < 0.2 ? 0.9 : 1.0;
        base.leftLegY = vy > 0 ? -1.6 : -0.6;
        base.rightLegY = vy > 0 ? -0.6 : -1.8;
        base.leftKneeBend = 1.4;
        base.rightKneeBend = 1.2;
        base.leftArmY = vy > 0 ? -2.6 : -3.4;
        base.rightArmY = vy > 0 ? -2.6 : -3.4;
        base.capeLiftY = vy > 0 ? 1.8 : -3.2; // Cape trails DOWN on ascent, streams UP on descent!
        base.capeBillowX = -1.4;
        base.plumeSway = vy > 0 ? 1.0 : -1.8;
        base.shadowScale = Math.max(0.45, 1 - height * 0.5);
        if (airT < 0.18) {
          base.dustPuffs.push({ xOff: -3.2, yOff: -0.5, r: 1.5 }, { xOff: 3.2, yOff: -0.5, r: 1.5 });
        }
      } else {
        // Heavy landing squash + side dust puffs!
        const landT = (t - 0.8) / 0.2;
        base.bobY = 1.8 * (1 - landT * 0.5);
        base.squashY = 0.8 + landT * 0.16;
        base.stretchX = 1.16 - landT * 0.12;
        base.shadowScale = 1.18;
        base.capeLiftY = -1.4 * (1 - landT);
        if (landT < 0.6) {
          base.dustPuffs.push({ xOff: -4.4, yOff: -0.6, r: 1.6 }, { xOff: 4.4, yOff: -0.6, r: 1.6 });
        }
      }
      return base;
    }

    case 'cast': {
      // 8-frame arcane cast: Charge -> Hover & Orbiting Runes -> Release Flash
      base.castPhase = t;
      const lift = Math.sin(t * Math.PI);
      base.bobY = -lift * 1.9;
      base.leftArmY = -2.8 - lift * 1.2;
      base.rightArmY = -3.0 - lift * 1.4;
      base.weaponAngle = -1.55;
      base.capeBillowX = -1.8 * lift;
      base.capeLiftY = -1.8 * lift;
      base.capeWave = Math.sin(phase * 2) * 1.8;
      base.plumeSway = Math.sin(phase * 2) * 1.5;
      base.shadowScale = 1 - lift * 0.15;
      return base;
    }

    case 'hurt': {
      // 5-frame recoil + impact flash + hit sparks
      const peak = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.55;
      base.leanX = -2.8 * peak;
      base.bobY = -1.1 * peak;
      base.leftArmY = -1.8 * peak;
      base.rightArmY = -1.8 * peak;
      base.weaponAngle = -1.1 * peak;
      base.hitFlash = frameIdx === 1;
      base.hitSparks = frameIdx === 0 || frameIdx === 1;
      base.capeBillowX = 2.2 * peak;
      return base;
    }

    case 'death': {
      // 8-frame dramatic collapse: Stagger -> Knees buckle -> 90° sideways fall + dust!
      if (t < 0.28) {
        const k = t / 0.28;
        base.leanX = -1.6 * k;
        base.bobY = 1.2 * k;
        base.deathTiltRad = -0.22 * k;
        base.hitFlash = frameIdx === 0;
      } else {
        const fallT = Math.min(1, (t - 0.28) / 0.56);
        const eased = fallT * fallT; // gravity acceleration!
        base.deathTiltRad = -0.22 - eased * (Math.PI * 0.44); // collapses to ~90° flat!
        base.bobY = 1.2 + eased * 4.2;
        base.weaponDropY = eased * 5.0;
        base.shadowScale = 1 + eased * 0.45;
        if (fallT >= 0.72 && fallT <= 0.95) {
          base.dustPuffs.push(
            { xOff: -5.5, yOff: -1.0, r: 1.8 },
            { xOff: 0, yOff: -0.8, r: 1.5 },
            { xOff: 4.5, yOff: -1.2, r: 1.4 }
          );
        }
      }
      return base;
    }

    default:
      return base;
  }
}

function drawShadedEllipse(
  grid: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ramp: [number, number, number],
  shading: PixelSpriteData['shadingStyle'] = 'hue-shifted'
): void {
  const arx = Math.max(0.6, rx);
  const ary = Math.max(0.6, ry);
  const minX = Math.floor(cx - arx - 1);
  const maxX = Math.ceil(cx + arx + 1);
  const minY = Math.floor(cy - ary - 1);
  const maxY = Math.ceil(cy + ary + 1);
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const nx = (px - cx) / arx;
      const ny = (py - cy) / ary;
      if (nx * nx + ny * ny > 1.0) continue;
      let col = ramp[1];
      if (shading !== 'flat') {
        const shadeVal = nx * 0.52 + ny * 0.85;
        if (shadeVal < -0.34) {
          col = shading === 'dithered' && ((px + py) & 1) === 1 ? ramp[1] : ramp[2];
        } else if (shadeVal > 0.38) {
          col = shading === 'dithered' && ((px + py) & 1) === 0 ? ramp[1] : ramp[0];
        }
      }
      setPixel(grid, w, h, px, py, col);
    }
  }
}

function drawShadedRect(
  grid: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  rw: number,
  rh: number,
  ramp: [number, number, number],
  shading: PixelSpriteData['shadingStyle'] = 'hue-shifted'
): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const iw = Math.max(1, Math.round(rw));
  const ih = Math.max(1, Math.round(rh));
  for (let py = y0; py < y0 + ih; py++) {
    for (let px = x0; px < x0 + iw; px++) {
      let col = ramp[1];
      if (shading !== 'flat') {
        const nx = (px - x0) / Math.max(1, iw - 1);
        const ny = (py - y0) / Math.max(1, ih - 1);
        if (ny < 0.24 && nx < 0.72) col = ramp[2];
        else if (ny > 0.76 || nx > 0.78) col = ramp[0];
      }
      setPixel(grid, w, h, px, py, col);
    }
  }
}

/**
 * Draws a billowing secondary-motion cape whose hem curves with `capeWave`, `capeBillowX`, and `capeLiftY`.
 */
function drawFlowingCape(
  grid: Uint8Array,
  w: number,
  h: number,
  anchorX: number,
  anchorY: number,
  topW: number,
  lengthH: number,
  pose: PoseEval,
  s: number,
  ramp: [number, number, number],
  shading: PixelSpriteData['shadingStyle']
): void {
  const rows = Math.max(3, Math.ceil(lengthH));
  for (let r = 0; r < rows; r++) {
    const frac = r / Math.max(1, rows - 1);
    const flare = topW * (0.95 + frac * 0.42);
    const waveX = Math.sin(frac * Math.PI * 1.4 + pose.capeWave) * (1.2 * frac * s);
    const dragX = pose.capeBillowX * frac * frac * s;
    const liftY = pose.capeLiftY * frac * frac * s;
    const py = Math.round(anchorY + r + liftY);
    const leftX = Math.round(anchorX - flare * 0.5 + dragX + waveX);
    const widthPx = Math.max(2, Math.round(flare));
    for (let dx = 0; dx < widthPx; dx++) {
      const nx = dx / Math.max(1, widthPx - 1);
      // Fold shading along cape ripples
      let col = ramp[1];
      if (shading !== 'flat') {
        const fold = Math.sin(nx * Math.PI * 2.5 + pose.capeWave);
        if (fold > 0.45 && frac < 0.85) col = ramp[2];
        else if (fold < -0.35 || frac > 0.86) col = ramp[0];
      }
      setPixel(grid, w, h, leftX + dx, py, col);
    }
  }
}

/**
 * Rotates a pixel grid cleanly around pivot `(pivX, pivY)` using nearest-neighbor inverse sampling
 * (used for realistic sideways death collapse without blurry pixels!).
 */
function rotatePixelGridNearest(
  src: Uint8Array,
  w: number,
  h: number,
  pivX: number,
  pivY: number,
  angleRad: number
): Uint8Array {
  if (Math.abs(angleRad) < 0.02) return src;
  const out = new Uint8Array(w * h);
  const cosA = Math.cos(-angleRad);
  const sinA = Math.sin(-angleRad);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - pivX;
      const dy = y - pivY;
      const sx = Math.round(pivX + dx * cosA - dy * sinA);
      const sy = Math.round(pivY + dx * sinA + dy * cosA);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        out[y * w + x] = src[sy * w + sx];
      }
    }
  }
  return out;
}

/** Ground shadow color; it is not part of the body. */
export const GROUND_SHADOW_HEX = '#10131f';

export type CanvasPad = NonNullable<PixelSpriteData['canvasPad']>;
const NO_PAD: CanvasPad = { x: 0, top: 0, bottom: 0 };

function renderSingleCharacterFrame(
  baseW: number,
  baseH: number,
  pad: CanvasPad,
  dir: PixelDirection,
  anim: string,
  frameIdx: number,
  totalFrames: number,
  recipe: Required<
    Pick<
      PixelCharacterRecipe,
      'archetype' | 'bodyType' | 'perspective' | 'weapon' | 'hat' | 'cape' | 'outlineStyle' | 'shadingStyle' | 'groundShadow'
    >
  >,
  ci: ColorIndices,
  palette: string[]
): PixelAnimationFrame {
  const mirroredFrom: PixelDirection | null =
    dir === 'W' ? 'E' : dir === 'SW' ? 'SE' : dir === 'NW' ? 'NE' : null;
  const effDir = mirroredFrom ?? dir;

  const w = baseW + pad.x * 2;
  const h = baseH + pad.top + pad.bottom;
  const charGrid = new Uint8Array(w * h);
  const fxGrid = new Uint8Array(w * h); // Drawn AFTER outline so ground shadow, dust & glow arcs stay crisp!
  const s = Math.min(baseW, baseH) / 32;
  const pose = evaluatePose(anim, frameIdx, totalFrames);
  const cx = w * 0.5 + pose.leanX * s;
  const groundY = pad.top + baseH * 0.87;

  const isSide = effDir === 'E';
  const isBack = effDir === 'N' || effDir === 'NE';
  const isDiag = effDir === 'SE' || effDir === 'NE';
  const isIso = recipe.perspective === 'isometric';
  const facingX = isSide ? 1 : isDiag ? 0.65 : 0;

  // Ground contact shadow (drawn on fxGrid under character, scales with jump height!)
  if (recipe.groundShadow) {
    const shRx = (recipe.archetype === 'slime' ? 8.2 : 6.4) * pose.shadowScale * s;
    const shRy = (isIso ? 2.8 : 2.1) * pose.shadowScale * s;
    drawPixelEllipse(fxGrid, w, h, w * 0.5 + pose.leanX * 0.5 * s, groundY + 0.6 * s, shRx, shRy, ci.shadowGround, true);
  }

  // Casting ground magic rune ring!
  if (pose.castPhase > 0.05) {
    const ringR = (5.0 + Math.sin(pose.castPhase * Math.PI) * 3.8) * s;
    drawPixelEllipse(fxGrid, w, h, cx, groundY + 0.2 * s, ringR, ringR * 0.34, ci.accent[2], false);
  }

  // Special bouncy silhouette for Slime archetype!
  if (recipe.archetype === 'slime') {
    const sy = pose.squashY;
    const bodyRx = (9.0 / Math.sqrt(sy)) * pose.stretchX * s;
    const bodyRy = 7.2 * sy * s;
    const cy = groundY - bodyRy + pose.bobY * s;
    drawShadedEllipse(charGrid, w, h, cx, cy, bodyRx, bodyRy, ci.skin, recipe.shadingStyle);
    // Glossy inner core & specular highlight
    drawPixelEllipse(charGrid, w, h, cx - bodyRx * 0.34, cy - bodyRy * 0.36, 2.0 * s, 1.3 * s, ci.accent[2], true);
    setPixel(charGrid, w, h, cx - bodyRx * 0.14, cy - bodyRy * 0.16, ci.white);
    if (!isBack && !pose.blink) {
      const eyeY = cy - 0.3 * s;
      const eyeOff = isSide ? 3.2 * s : 2.7 * s;
      if (isSide) {
        drawPixelRect(charGrid, w, h, cx + eyeOff, eyeY, Math.max(1, 1.4 * s), Math.max(2, 2.3 * s), ci.eye);
      } else {
        drawPixelRect(charGrid, w, h, cx - eyeOff + facingX * 2 * s, eyeY, Math.max(1, 1.4 * s), Math.max(2, 2.3 * s), ci.eye);
        drawPixelRect(charGrid, w, h, cx + eyeOff + facingX * 1.2 * s - 1, eyeY, Math.max(1, 1.4 * s), Math.max(2, 2.3 * s), ci.eye);
      }
    }
    const finalChar = mirroredFrom ? flipPixelGridHorizontal(charGrid, w, h) : charGrid;
    const finalFx = mirroredFrom ? flipPixelGridHorizontal(fxGrid, w, h) : fxGrid;
    const outlined =
      recipe.outlineStyle !== 'none'
        ? applyPixelOutline(finalChar, w, h, palette, recipe.outlineStyle)
        : finalChar;
    // Composite ground shadow underneath outlined character
    for (let i = 0; i < w * h; i++) {
      if (outlined[i] === 0 && finalFx[i] !== 0) outlined[i] = finalFx[i];
    }
    return { rleBase64: encodePixelGridRle(outlined) };
  }

  // Humanoid / RPG proportions scaled cleanly by bodyType & perspective
  const topDownFactor = recipe.perspective === 'top-down' ? 0.88 : 1.0;
  const headR =
    (recipe.bodyType === 'chibi' ? 5.6 : recipe.bodyType === 'bulky' ? 4.9 : recipe.bodyType === 'tall' ? 4.4 : 5.0) * s;
  const torsoW =
    (recipe.bodyType === 'bulky' ? 10.0 : recipe.bodyType === 'chibi' ? 7.6 : recipe.bodyType === 'tall' ? 7.2 : 8.2) *
    (isSide ? 0.64 : isDiag ? 0.86 : 1.0) *
    pose.stretchX *
    s;
  const torsoH =
    (recipe.bodyType === 'tall' ? 9.4 : recipe.bodyType === 'chibi' ? 6.8 : 8.2) * pose.squashY * topDownFactor * s;
  const legH =
    (recipe.bodyType === 'tall' ? 6.8 : recipe.bodyType === 'chibi' ? 4.6 : 5.8) * pose.squashY * topDownFactor * s;
  const legW = Math.max(2, (recipe.bodyType === 'bulky' ? 3.0 : 2.3) * s);
  const armW = Math.max(1.6, (recipe.bodyType === 'bulky' ? 2.7 : 2.1) * s);

  const hipsY = groundY - legH + pose.bobY * s;
  const torsoTopY = hipsY - torsoH;
  const headCy = torsoTopY - headR * 0.76 + pose.headBobY * s;
  const headCx = cx + facingX * 0.8 * s;

  const skeleton: PixelSkeletonJoints = {
    head: [Math.round(headCx), Math.round(headCy)],
    neck: [Math.round(cx), Math.round(torsoTopY)],
    hips: [Math.round(cx), Math.round(hipsY)],
    leftHand: [Math.round(cx - torsoW * 0.62 + pose.leftArmX * s), Math.round(torsoTopY + torsoH * 0.72 + pose.leftArmY * s)],
    rightHand: [Math.round(cx + torsoW * 0.62 + pose.rightArmX * s), Math.round(torsoTopY + torsoH * 0.72 + pose.rightArmY * s)],
    leftFoot: [Math.round(cx - torsoW * 0.28 + pose.leftLegX * s), Math.round(groundY + pose.leftLegY * s)],
    rightFoot: [Math.round(cx + torsoW * 0.28 + pose.rightLegX * s), Math.round(groundY + pose.rightLegY * s)],
  };

  // Optional flowing cape BEHIND character when facing South/SE/E
  if (recipe.cape && !isBack) {
    drawFlowingCape(
      charGrid,
      w,
      h,
      cx - facingX * 2.1 * s,
      torsoTopY + 1.0 * s,
      torsoW * 1.15,
      torsoH + legH * 0.65,
      pose,
      s,
      ci.accent,
      recipe.shadingStyle
    );
  }

  // Archer quiver on back when facing N/NE/E!
  if (recipe.archetype === 'archer' && (isBack || isSide)) {
    drawShadedRect(charGrid, w, h, cx - 2.6 * s, torsoTopY + 0.5 * s, 2.6 * s, 5.8 * s, ci.secondary, recipe.shadingStyle);
    setPixel(charGrid, w, h, cx - 2.2 * s, torsoTopY - 0.5 * s, ci.white);
    setPixel(charGrid, w, h, cx - 1.0 * s, torsoTopY - 0.5 * s, ci.white);
  }

  // Standing and walking feet stay on the ground while the body bobs; airborne poses move as a whole.
  const planted = anim === 'idle' || anim === 'walk';
  // Helper: draw articulated leg (thigh + knee offset + boot!)
  const drawArticulatedLeg = (
    hipX: number,
    footOffX: number,
    footLiftY: number,
    kneeBend: number,
    isFarLimb: boolean
  ) => {
    const legRamp: [number, number, number] = isFarLimb
      ? [ci.secondary[0], ci.secondary[0], ci.secondary[1]]
      : ci.secondary;
    const kneeX = hipX + footOffX * 0.55 + (isSide ? kneeBend * 0.7 * s : 0);
    const kneeY = hipsY + legH * 0.48 + footLiftY * 0.4;
    const footX = hipX + footOffX;
    const footY = (planted ? groundY : hipsY + legH) + footLiftY;
    // Upper leg
    drawPixelLine(charGrid, w, h, hipX, hipsY, kneeX, kneeY, legRamp[1], false, Math.max(2, Math.round(legW)));
    // Lower leg
    drawPixelLine(charGrid, w, h, kneeX, kneeY, footX, footY - 1.2 * s, legRamp[0], false, Math.max(2, Math.round(legW * 0.9)));
    // Boot with highlight cuff
    drawPixelRect(
      charGrid,
      w,
      h,
      footX - legW * 0.55,
      footY - 1.8 * s,
      legW + (isSide ? 1.4 * s : 0.4 * s),
      1.9 * s,
      ci.hair[0]
    );
    if (!isFarLimb) {
      setPixel(charGrid, w, h, footX - legW * 0.25, footY - 1.6 * s, ci.hair[2]);
    }
  };

  // Back arm (darker depth shade when facing side/diag)
  if (isSide || isDiag) {
    const farArmX = cx - torsoW * 0.35 + pose.leftArmX * s;
    drawShadedRect(
      charGrid,
      w,
      h,
      farArmX - armW * 0.5,
      torsoTopY + 1.0 * s + pose.leftArmY * s,
      armW,
      torsoH * 0.72,
      [ci.secondary[0], ci.secondary[0], ci.secondary[1]],
      recipe.shadingStyle
    );
  }

  // Far leg first, then near leg for crisp side/3/4 depth!
  const leftHipX = isSide ? cx - 0.8 * s : cx - torsoW * 0.27;
  const rightHipX = isSide ? cx + 0.8 * s : cx + torsoW * 0.27;
  drawArticulatedLeg(leftHipX, pose.leftLegX * s * (isSide ? 1 : 0.48), pose.leftLegY * s, pose.leftKneeBend, isSide);
  drawArticulatedLeg(rightHipX, pose.rightLegX * s * (isSide ? 1 : 0.48), pose.rightLegY * s, pose.rightKneeBend, false);

  // Sculpted Torso (chest + tapered waist + pauldrons + collar + belt buckle)
  drawShadedRect(charGrid, w, h, cx - torsoW * 0.5, torsoTopY, torsoW, torsoH * 0.65, ci.primary, recipe.shadingStyle);
  drawShadedRect(charGrid, w, h, cx - torsoW * 0.43, torsoTopY + torsoH * 0.55, torsoW * 0.86, torsoH * 0.45, ci.primary, recipe.shadingStyle);
  // Shoulder pauldrons / sleeves
  if (!isSide) {
    drawShadedEllipse(charGrid, w, h, cx - torsoW * 0.52, torsoTopY + 1.4 * s, 1.7 * s, 1.6 * s, ci.primary, recipe.shadingStyle);
    drawShadedEllipse(charGrid, w, h, cx + torsoW * 0.52, torsoTopY + 1.4 * s, 1.7 * s, 1.6 * s, ci.primary, recipe.shadingStyle);
  }
  // Collar / scarf accent
  drawPixelRect(charGrid, w, h, cx - torsoW * 0.36, torsoTopY, torsoW * 0.72, Math.max(1, 1.2 * s), ci.accent[1]);
  // Belt + metallic buckle
  drawPixelRect(charGrid, w, h, cx - torsoW * 0.45, hipsY - 2.0 * s, torsoW * 0.9, Math.max(1, 1.5 * s), ci.secondary[0]);
  drawPixelRect(charGrid, w, h, cx - 1.0 * s + (facingX * 1.4 + pose.torsoTwist * 0.7) * s, hipsY - 2.0 * s, Math.max(1.5, 2.0 * s), Math.max(1, 1.5 * s), ci.accent[2]);
  // High-res chest emblem when >= 48px!
  if (baseW >= 48 && !isBack) {
    drawPixelRect(charGrid, w, h, cx - 1.1 * s + facingX * 1.2 * s, torsoTopY + 2.4 * s, 2.2 * s, 2.2 * s, ci.accent[2]);
  }

  // Flowing Cape IN FRONT of torso when facing North / NE
  if (recipe.cape && isBack) {
    drawFlowingCape(
      charGrid,
      w,
      h,
      cx,
      torsoTopY + 0.5 * s,
      torsoW * 1.22,
      torsoH + legH * 0.62,
      pose,
      s,
      ci.accent,
      recipe.shadingStyle
    );
  }

  // Head
  const headRx = headR * (isSide ? 0.88 : 1.0);
  const headRy = headR * 0.94;
  drawShadedEllipse(charGrid, w, h, headCx, headCy, headRx, headRy, ci.skin, recipe.shadingStyle);

  // Hair / Helmet / Hat with secondary plume sway!
  if (recipe.hat === 'helmet') {
    drawShadedEllipse(charGrid, w, h, headCx, headCy - 0.6 * s, headRx * 1.08, headRy * 1.05, ci.primary, recipe.shadingStyle);
    // Metallic rim-light highlight on helmet crown!
    drawPixelLine(charGrid, w, h, headCx - headRx * 0.55, headCy - headRy * 0.7, headCx + headRx * 0.1, headCy - headRy * 0.85, ci.white, false, 1);
    if (!isBack) {
      const vx = headCx - (isSide ? 0 : 2.6 * s) + facingX * 1.8 * s;
      drawPixelRect(charGrid, w, h, vx, headCy - 0.2 * s, (isSide ? 3.2 : 5.2) * s, Math.max(1, 1.4 * s), ci.secondary[0]);
      setPixel(charGrid, w, h, vx + 1 * s, headCy, ci.accent[2]);
    }
    // Dynamic swaying helmet plume!
    const plumeX = headCx - 1.0 * s + pose.plumeSway * s;
    drawShadedEllipse(charGrid, w, h, plumeX, headCy - headRy - 1.4 * s, 2.0 * s, 1.8 * s, ci.accent, recipe.shadingStyle);
    setPixel(charGrid, w, h, plumeX - 1.2 * s + pose.plumeSway * 0.5 * s, headCy - headRy - 0.6 * s, ci.accent[0]);
  } else if (recipe.hat === 'wizard-hat') {
    drawShadedEllipse(charGrid, w, h, headCx, headCy - headRy * 0.35, headRx * 1.05, headRy * 0.55, ci.hair, recipe.shadingStyle);
    drawShadedEllipse(charGrid, w, h, headCx, headCy - headRy * 0.65, headRx * 1.48, 1.8 * s, ci.primary, recipe.shadingStyle);
    const tipCount = Math.ceil(6.8 * s);
    for (let step = 0; step < tipCount; step++) {
      const frac = step / Math.max(1, tipCount);
      const cw = headRx * 1.12 * (1 - frac);
      const swayX = frac * frac * pose.plumeSway * 1.4 * s;
      drawShadedRect(
        charGrid,
        w,
        h,
        headCx - cw + frac * 1.4 * s + swayX,
        headCy - headRy * 0.7 - step,
        Math.max(1, cw * 2),
        1.4,
        ci.primary,
        recipe.shadingStyle
      );
    }
    drawPixelRect(charGrid, w, h, headCx - headRx * 0.85, headCy - headRy * 0.9, headRx * 1.7, Math.max(1, 1.3 * s), ci.accent[2]);
  } else if (recipe.hat === 'hood') {
    drawShadedEllipse(charGrid, w, h, headCx, headCy - 0.4 * s, headRx * 1.16, headRy * 1.12, ci.primary, recipe.shadingStyle);
    if (!isBack) {
      drawShadedEllipse(charGrid, w, h, headCx + facingX * 1.2 * s, headCy + 0.5 * s, headRx * 0.72, headRy * 0.74, ci.skin, recipe.shadingStyle);
      // Lower face scarf mask!
      drawPixelRect(charGrid, w, h, headCx - headRx * 0.55 + facingX * 1.0 * s, headCy + 1.8 * s, headRx * 1.1, 1.8 * s, ci.accent[0]);
    }
  } else {
    drawShadedEllipse(charGrid, w, h, headCx, headCy - headRy * 0.42, headRx * 1.08, headRy * 0.68, ci.hair, recipe.shadingStyle);
    if (isBack) {
      drawShadedRect(charGrid, w, h, headCx - headRx * 0.95, headCy - headRy * 0.2, headRx * 1.9, headRy * 1.18, ci.hair, recipe.shadingStyle);
    }
    if (recipe.hat === 'crown') {
      drawPixelRect(charGrid, w, h, headCx - 3.2 * s, headCy - headRy - 1.8 * s, 6.4 * s, 2.0 * s, ci.accent[2]);
      setPixel(charGrid, w, h, headCx - 2.6 * s, headCy - headRy - 2.6 * s, ci.accent[2]);
      setPixel(charGrid, w, h, headCx, headCy - headRy - 2.8 * s, ci.accent[2]);
      setPixel(charGrid, w, h, headCx + 2.6 * s, headCy - headRy - 2.6 * s, ci.accent[2]);
    } else if (recipe.hat === 'bandana') {
      drawPixelRect(charGrid, w, h, headCx - headRx, headCy - headRy * 0.45, headRx * 2, Math.max(1, 1.6 * s), ci.accent[1]);
      // Flowing bandana tail!
      drawPixelLine(charGrid, w, h, headCx - headRx, headCy - headRy * 0.3, headCx - headRx - 2.8 * s + pose.plumeSway * s, headCy + 0.8 * s, ci.accent[0], false, 1);
    }
  }

  // Expressive Eyes (with idle blink & high-res glint!)
  if (!isBack && recipe.hat !== 'helmet') {
    const eyeY = headCy + 0.35 * s;
    const eyeH = pose.blink ? 1 : Math.max(1, Math.round(1.8 * s));
    const eyeW = Math.max(1, Math.round(1.25 * s));
    if (isSide) {
      drawPixelRect(charGrid, w, h, headCx + headRx * 0.35, eyeY + (pose.blink ? 0.6 * s : 0), eyeW, eyeH, ci.eye);
    } else {
      const sep = headRx * 0.42;
      const exL = headCx - sep + facingX * 1.2 * s;
      const exR = headCx + sep + facingX * 0.8 * s - eyeW * 0.5;
      drawPixelRect(charGrid, w, h, exL, eyeY + (pose.blink ? 0.6 * s : 0), eyeW, eyeH, ci.eye);
      drawPixelRect(charGrid, w, h, exR, eyeY + (pose.blink ? 0.6 * s : 0), eyeW, eyeH, ci.eye);
      if (baseW >= 48 && !pose.blink) {
        setPixel(charGrid, w, h, exL, eyeY, ci.white);
        setPixel(charGrid, w, h, exR, eyeY, ci.white);
      }
    }
  }

  // Front arms + hands
  if (!isSide) {
    const lx = cx - torsoW * 0.56 + pose.leftArmX * s * 0.55;
    const ly = torsoTopY + 1.0 * s + pose.leftArmY * s;
    drawShadedRect(charGrid, w, h, lx - armW * 0.5, ly, armW, torsoH * 0.7, ci.primary, recipe.shadingStyle);
    drawPixelRect(charGrid, w, h, lx - armW * 0.4, ly + torsoH * 0.64, armW * 0.9, 1.5 * s, ci.skin[1]);
  }
  const rx = isSide ? cx + 0.7 * s + pose.rightArmX * s : cx + torsoW * 0.56 + pose.rightArmX * s * 0.55;
  const ry = torsoTopY + 1.0 * s + pose.rightArmY * s;
  drawShadedRect(charGrid, w, h, rx - armW * 0.5, ry, armW, torsoH * 0.7, ci.primary, recipe.shadingStyle);
  drawPixelRect(charGrid, w, h, rx - armW * 0.4, ry + torsoH * 0.64, armW * 0.9, 1.5 * s, ci.skin[1]);

  // Weapon + High-Impact Crescent Smear VFX!
  const hx = rx;
  const hy = ry + torsoH * 0.68 + pose.weaponDropY * s;
  const offX = isSide ? cx - torsoW * 0.35 + pose.leftArmX * s : cx - torsoW * 0.56 + pose.leftArmX * s * 0.55;
  skeleton.grip = [Math.round(hx), Math.round(hy)];
  skeleton.offGrip = [Math.round(offX), Math.round(torsoTopY + 1.0 * s + pose.leftArmY * s + torsoH * 0.68)];
  skeleton.weaponAngleDeg = (pose.weaponAngle * 180) / Math.PI;
  if (recipe.weapon !== 'none') {
    const len = (recipe.weapon === 'staff' ? 11.8 : recipe.weapon === 'dagger' ? 5.4 : 9.6) * s;
    const ang = pose.weaponAngle;
    const dirSign = isSide || isDiag ? 1 : 0.78;
    const tipX = hx + Math.cos(ang) * len * dirSign;
    const tipY = hy + Math.sin(ang) * len;
    skeleton.weaponTip = [Math.round(tipX), Math.round(tipY)];

    if (recipe.weapon === 'sword' || recipe.weapon === 'dagger') {
      drawPixelLine(charGrid, w, h, hx, hy, tipX, tipY, ci.weapon[2], false, Math.max(1, Math.round(1.5 * s)));
      drawPixelLine(charGrid, w, h, hx, hy + 1, tipX, tipY + 1, ci.weapon[0], false, 1);
      if (pose.weaponGlint) {
        setPixel(charGrid, w, h, (hx + tipX) * 0.5, (hy + tipY) * 0.5, ci.white);
      }
      drawPixelRect(charGrid, w, h, hx - 1.6 * s, hy - 0.8 * s, 3.2 * s, 1.6 * s, ci.accent[2]);
    } else if (recipe.weapon === 'staff') {
      drawPixelLine(charGrid, w, h, hx - Math.cos(ang) * 3 * s, hy - Math.sin(ang) * 3 * s, tipX, tipY, ci.weapon[1], false, Math.max(1, Math.round(1.3 * s)));
      drawShadedEllipse(charGrid, w, h, tipX, tipY, 2.2 * s, 2.2 * s, ci.accent, recipe.shadingStyle);
      setPixel(charGrid, w, h, tipX - 0.5 * s, tipY - 0.5 * s, ci.white);
    } else if (recipe.weapon === 'axe') {
      drawPixelLine(charGrid, w, h, hx, hy, tipX, tipY, ci.weapon[0], false, Math.max(1, Math.round(1.2 * s)));
      drawShadedEllipse(charGrid, w, h, tipX, tipY, 2.7 * s, 2.2 * s, ci.weapon, recipe.shadingStyle);
    } else if (recipe.weapon === 'bow') {
      drawPixelEllipse(charGrid, w, h, hx + 2 * s, hy, 2.4 * s, 5.2 * s, ci.weapon[1], false);
      drawPixelLine(charGrid, w, h, hx + 1.2 * s, hy - 4.8 * s, hx + 1.2 * s, hy + 4.8 * s, ci.white, false, 1);
    } else if (recipe.weapon === 'shield') {
      drawShadedRect(charGrid, w, h, hx - 2.4 * s, hy - 3.2 * s, 4.8 * s, 6.2 * s, ci.secondary, recipe.shadingStyle);
      drawPixelRect(charGrid, w, h, hx - 1.2 * s, hy - 1.2 * s, 2.4 * s, 2.4 * s, ci.accent[2]);
    }
  }

  // Multi-layer glowing crescent slash smear on fxGrid (drawn crisp without muddy black outline!)
  if (pose.slashPhase === 1) {
    const arcCx = hx + 2.5 * s;
    const arcCy = hy - 1.5 * s;
    for (let a = -1.35; a <= 1.15; a += 0.08) {
      const rOuter = 8.4 * s;
      const rMid = 6.9 * s;
      const rInner = 5.4 * s;
      setPixel(fxGrid, w, h, arcCx + Math.cos(a) * rOuter, arcCy + Math.sin(a) * rOuter * 0.85, ci.slash[0]);
      setPixel(fxGrid, w, h, arcCx + Math.cos(a) * rMid, arcCy + Math.sin(a) * rMid * 0.85, ci.slash[1]);
      setPixel(fxGrid, w, h, arcCx + Math.cos(a) * rInner, arcCy + Math.sin(a) * rInner * 0.85, ci.slash[2]);
    }
  } else if (pose.slashPhase === 2) {
    // Dissipating slash sparks!
    const arcCx = hx + 3.8 * s;
    const arcCy = hy - 1.0 * s;
    setPixel(fxGrid, w, h, arcCx + 6.5 * s, arcCy - 2.2 * s, ci.slash[0]);
    setPixel(fxGrid, w, h, arcCx + 7.2 * s, arcCy + 1.5 * s, ci.slash[1]);
    setPixel(fxGrid, w, h, arcCx + 4.8 * s, arcCy + 3.6 * s, ci.slash[2]);
  }

  // Orbiting magic cast runes & energy core!
  if (pose.castPhase > 0.05) {
    const orbX = hx + 2.2 * s;
    const orbY = hy - 3.2 * s;
    const orbR = Math.sin(pose.castPhase * Math.PI) * 3.4 * s;
    if (orbR > 0.6) {
      drawShadedEllipse(fxGrid, w, h, orbX, orbY, orbR, orbR, ci.accent, 'cel');
      setPixel(fxGrid, w, h, orbX, orbY, ci.white);
    }
    for (let p = 0; p < 4; p++) {
      const a = pose.castPhase * Math.PI * 4 + (p * Math.PI) / 2;
      const px = cx + Math.cos(a) * 8.0 * s;
      const py = torsoTopY + 2 * s + Math.sin(a) * 3.0 * s;
      setPixel(fxGrid, w, h, px, py, p % 2 === 0 ? ci.white : ci.accent[2]);
    }
  }

  // Dust puffs (run push-off, jump launch/landing, attack lunge, death collapse!)
  for (const puff of pose.dustPuffs) {
    drawPixelEllipse(fxGrid, w, h, cx + puff.xOff * s, groundY + puff.yOff * s, puff.r * s, puff.r * 0.72 * s, ci.dust[1], true);
    setPixel(fxGrid, w, h, cx + puff.xOff * s, groundY + (puff.yOff - 0.3) * s, ci.dust[0]);
  }

  // Hit sparks on hurt
  if (pose.hitSparks) {
    setPixel(fxGrid, w, h, cx + 5.5 * s, torsoTopY, ci.white);
    setPixel(fxGrid, w, h, cx + 7.0 * s, torsoTopY - 2.0 * s, ci.accent[2]);
    setPixel(fxGrid, w, h, cx + 6.5 * s, torsoTopY + 2.5 * s, ci.accent[2]);
  }

  // Hit flash turns character bright white for 1 crisp impact frame
  if (pose.hitFlash) {
    for (let i = 0; i < charGrid.length; i++) {
      if (charGrid[i] !== 0) charGrid[i] = ci.white;
    }
  }

  // True sideways collapse rotation for death animation!
  let posedChar =
    Math.abs(pose.deathTiltRad) > 0.02
      ? rotatePixelGridNearest(charGrid, w, h, cx, groundY - 2.0 * s, pose.deathTiltRad)
      : charGrid;

  // Joints must follow the same collapse rotation and left/right mirroring as the pixels.
  if (Math.abs(pose.deathTiltRad) > 0.02) {
    const [pivX, pivY] = [cx, groundY - 2.0 * s];
    const [cosT, sinT] = [Math.cos(pose.deathTiltRad), Math.sin(pose.deathTiltRad)];
    mapJoints(skeleton, ([x, y]) => [
      Math.round(pivX + (x - pivX) * cosT - (y - pivY) * sinT),
      Math.round(pivY + (x - pivX) * sinT + (y - pivY) * cosT),
    ]);
    skeleton.weaponAngleDeg += (pose.deathTiltRad * 180) / Math.PI;
  }
  if (mirroredFrom) {
    mapJoints(skeleton, ([x, y]) => [w - 1 - x, y]);
    skeleton.weaponAngleDeg = 180 - skeleton.weaponAngleDeg;
  }

  const finalChar = mirroredFrom ? flipPixelGridHorizontal(posedChar, w, h) : posedChar;
  const finalFx = mirroredFrom ? flipPixelGridHorizontal(fxGrid, w, h) : fxGrid;
  const outlined =
    recipe.outlineStyle !== 'none'
      ? applyPixelOutline(finalChar, w, h, palette, recipe.outlineStyle)
      : finalChar;

  // Composite: ground shadow under character, bright VFX (slash/sparks/cast/dust) over character!
  const composed = new Uint8Array(outlined);
  for (let i = 0; i < w * h; i++) {
    const fxVal = finalFx[i];
    if (fxVal === 0) continue;
    if (fxVal === ci.shadowGround) {
      if (composed[i] === 0) composed[i] = fxVal;
    } else {
      composed[i] = fxVal;
    }
  }

  return {
    rleBase64: encodePixelGridRle(composed),
    skeleton,
  };
}

export function generatePixelAnimationClip(
  recipe: PixelCharacterRecipe,
  palette: string[],
  animName: PixelAnimationName | string,
  opts?: { frameCount?: number; fps?: number; loop?: boolean; directions?: PixelDirection[]; pad?: CanvasPad }
): PixelAnimationClip {
  const archetype: PixelArchetype = recipe.archetype ?? 'knight';
  const def = ARCHETYPE_DEFAULTS[archetype] ?? ARCHETYPE_DEFAULTS.humanoid;
  const perspective: PixelPerspective = recipe.perspective ?? '3/4-top-down';
  const gw = Math.max(16, Math.min(128, Math.round(recipe.gridWidth ?? recipe.gridSize ?? 32)));
  const gh = Math.max(16, Math.min(128, Math.round(recipe.gridHeight ?? recipe.gridSize ?? 32)));
  const directions = opts?.directions ?? resolveDirections(recipe.directions, perspective);

  const mergedColors = { ...def.colors, ...(recipe.colors ?? {}) };
  const ci = buildPaletteAndIndices(mergedColors, palette);

  const resolvedRecipe = {
    archetype,
    bodyType: recipe.bodyType ?? def.bodyType,
    perspective,
    weapon: recipe.weapon ?? def.weapon,
    hat: recipe.hat ?? def.hat,
    cape: recipe.cape ?? def.cape,
    outlineStyle: recipe.outlineStyle ?? 'selective',
    shadingStyle: recipe.shadingStyle ?? 'hue-shifted',
    groundShadow: recipe.groundShadow !== false,
  };

  const defaultFrameCount =
    animName === 'idle' ? 6 : animName === 'hurt' ? 5 : 8;
  const frameCount = Math.max(1, Math.min(24, opts?.frameCount ?? defaultFrameCount));
  const defaultFps =
    animName === 'idle'
      ? 7
      : animName === 'run' || animName === 'attack'
        ? 14
        : animName === 'jump'
          ? 12
          : 10;
  const fps = Math.max(1, Math.min(30, opts?.fps ?? defaultFps));
  const loop = opts?.loop ?? (animName !== 'death' && animName !== 'hurt');

  const framesByDirection: Partial<Record<PixelDirection, PixelAnimationFrame[]>> = {};
  for (const dir of directions) {
    const frames: PixelAnimationFrame[] = [];
    for (let f = 0; f < frameCount; f++) {
      frames.push(
        renderSingleCharacterFrame(gw, gh, opts?.pad ?? NO_PAD, dir, animName, f, frameCount, resolvedRecipe, ci, palette)
      );
    }
    framesByDirection[dir] = frames;
  }

  return {
    name: animName,
    fps,
    loop,
    framesByDirection,
  };
}

function mapJoints(sk: PixelSkeletonJoints, fn: (p: [number, number]) => [number, number]): void {
  const joints = sk as unknown as Record<string, [number, number] | number | undefined>;
  for (const [k, v] of Object.entries(joints)) if (Array.isArray(v)) joints[k] = fn(v);
}

/** Moves a frame (and its joints) from one canvas padding to another. */
function repadFrame(f: PixelAnimationFrame, baseW: number, baseH: number, from: CanvasPad, to: CanvasPad): PixelAnimationFrame {
  const w0 = baseW + from.x * 2;
  const h0 = baseH + from.top + from.bottom;
  const w1 = baseW + to.x * 2;
  const h1 = baseH + to.top + to.bottom;
  const dx = to.x - from.x;
  const dy = to.top - from.top;
  const src = decodePixelGridRle(f.rleBase64, w0, h0);
  const out = new Uint8Array(w1 * h1);
  for (let y = Math.max(0, -dy); y < h0 && y + dy < h1; y++) {
    for (let x = Math.max(0, -dx); x < w0 && x + dx < w1; x++) out[(y + dy) * w1 + x + dx] = src[y * w0 + x];
  }
  const skeleton = f.skeleton && structuredClone(f.skeleton);
  if (skeleton) mapJoints(skeleton, ([x, y]) => [x + dx, y + dy]);
  return { ...f, rleBase64: encodePixelGridRle(out), ...(skeleton ? { skeleton } : {}) };
}

/** True when the generator can redraw this sprite. VFX, AI and imported sprites have no character recipe. */
export function hasCharacterRecipe(sprite: PixelSpriteData): boolean {
  return Boolean(sprite.characterRecipe) && sprite.characterRecipe!.kind !== 'vfx';
}

/** Weapon the generator draws into this character's own frames. */
export function resolveBuiltInWeapon(sprite: PixelSpriteData): PixelWeaponType {
  const r = (sprite.characterRecipe ?? {}) as PixelCharacterRecipe;
  if (r.archetype === 'slime') return 'none';
  return r.weapon ?? (ARCHETYPE_DEFAULTS[r.archetype ?? 'knight'] ?? ARCHETYPE_DEFAULTS.humanoid).weapon;
}

/**
 * Generates (or regenerates) clips on a character. With canvasFit "expand" the canvas of the whole
 * sprite grows just enough to hold every new frame plus a 1px margin; body size never changes.
 */
export function addCharacterClips(
  sprite: PixelSpriteData,
  requests: Array<{ name: string; frameCount?: number; fps?: number; loop?: boolean }>,
  directions: PixelDirection[] = sprite.directions
): void {
  const current = sprite.canvasPad ?? NO_PAD;
  const baseW = sprite.gridWidth - current.x * 2;
  const baseH = sprite.gridHeight - current.top - current.bottom;
  const recipe: PixelCharacterRecipe = {
    ...(sprite.characterRecipe ?? {}),
    gridWidth: baseW,
    gridHeight: baseH,
    perspective: sprite.perspective,
    outlineStyle: sprite.outlineStyle ?? 'selective',
    shadingStyle: sprite.shadingStyle ?? 'hue-shifted',
  };
  const expand = recipe.canvasFit === 'expand';
  // Large enough for every pose; measured down to what is really used below.
  const probe: CanvasPad = expand ? { x: baseW, top: baseH, bottom: baseH } : current;
  const clips = requests.map(({ name, ...o }) => generatePixelAnimationClip(recipe, sprite.palette, name, { ...o, directions, pad: probe }));

  let pad = current;
  if (expand) {
    const w = baseW + probe.x * 2;
    const h = baseH + probe.top + probe.bottom;
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    for (const clip of clips) {
      for (const frames of Object.values(clip.framesByDirection)) {
        for (const f of frames ?? []) {
          const g = decodePixelGridRle(f.rleBase64, w, h);
          for (let i = 0; i < g.length; i++) {
            if (!g[i]) continue;
            const x = i % w;
            const y = (i - x) / w;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
    if (maxX >= 0) {
      pad = {
        x: Math.max(current.x, probe.x - minX + 1, maxX + 1 - (probe.x + baseW - 1)),
        top: Math.max(current.top, probe.top - minY + 1),
        bottom: Math.max(current.bottom, maxY + 1 - (probe.top + baseH - 1)),
      };
    }
  }

  const grew = pad.x !== current.x || pad.top !== current.top || pad.bottom !== current.bottom;
  const repadClip = (clip: PixelAnimationClip, from: CanvasPad): PixelAnimationClip => ({
    ...clip,
    framesByDirection: Object.fromEntries(
      Object.entries(clip.framesByDirection).map(([d, frames]) => [d, (frames ?? []).map((f) => repadFrame(f, baseW, baseH, from, pad))])
    ),
  });
  const replaced = new Set(clips.map((c) => c.name));
  if (grew) {
    for (const [name, clip] of Object.entries(sprite.animations)) {
      if (!replaced.has(name)) sprite.animations[name] = repadClip(clip, current);
    }
    sprite.gridWidth = baseW + pad.x * 2;
    sprite.gridHeight = baseH + pad.top + pad.bottom;
    sprite.canvasPad = pad;
  }
  for (const clip of clips) sprite.animations[clip.name] = expand ? repadClip(clip, probe) : clip;
}

/**
 * Creates a complete multi-direction, multi-animation PixelSpriteData object in one call.
 */
export function generatePixelCharacterSprite(recipe: PixelCharacterRecipe): PixelSpriteData {
  const perspective: PixelPerspective = recipe.perspective ?? '3/4-top-down';
  const gw = Math.max(16, Math.min(128, Math.round(recipe.gridWidth ?? recipe.gridSize ?? 32)));
  const gh = Math.max(16, Math.min(128, Math.round(recipe.gridHeight ?? recipe.gridSize ?? 32)));
  const directions = resolveDirections(recipe.directions, perspective);
  const animNames: PixelAnimationName[] =
    recipe.animations && recipe.animations.length > 0
      ? recipe.animations
      : ['idle', 'walk', 'attack'];

  const sprite: PixelSpriteData = {
    gridWidth: gw,
    gridHeight: gh,
    perspective,
    directions,
    palette: [],
    activeAnimation: animNames[0],
    activeDirection: directions[0],
    outlineStyle: recipe.outlineStyle ?? 'selective',
    shadingStyle: recipe.shadingStyle ?? 'hue-shifted',
    animations: {},
    characterRecipe: { ...recipe, gridWidth: gw, gridHeight: gh, perspective, directions },
  };
  addCharacterClips(sprite, animNames.map((name) => ({ name })));
  return sprite;
}

/** Node box after the canvas grew, so the character keeps its on-screen size and position. */
export function resizeForCanvasPad(
  node: { x: number; y: number; width: number; height: number },
  before: PixelSpriteData,
  after: PixelSpriteData
): Partial<{ x: number; y: number; width: number; height: number }> {
  if (before.gridWidth === after.gridWidth && before.gridHeight === after.gridHeight) return {};
  const sx = node.width / before.gridWidth;
  const sy = node.height / before.gridHeight;
  return {
    x: node.x - ((after.canvasPad?.x ?? 0) - (before.canvasPad?.x ?? 0)) * sx,
    y: node.y - ((after.canvasPad?.top ?? 0) - (before.canvasPad?.top ?? 0)) * sy,
    width: after.gridWidth * sx,
    height: after.gridHeight * sy,
  };
}
