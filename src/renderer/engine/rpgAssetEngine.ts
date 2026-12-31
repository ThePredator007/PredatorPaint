import { PixelSpriteData } from '@shared/types/scene';
import {
  applyPixelOutline,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelRect,
  encodePixelGridRle,
  findOrAddPaletteColor,
  setPixel,
} from './pixelEngine';

export type RpgEquipmentKind =
  | 'sword'
  | 'greatsword'
  | 'bow'
  | 'staff'
  | 'dagger'
  | 'axe'
  | 'shield'
  | 'helmet'
  | 'potion';

export type RpgTier = 'iron' | 'steel' | 'gold' | 'fire' | 'ice' | 'poison' | 'arcane' | 'shadow';

export type DungeonBiome = 'crypt' | 'lava' | 'ice' | 'arcane' | 'forest';

const TIER_PALETTES: Record<RpgTier, { main: string; light: string; dark: string; accent: string; glow: string }> = {
  iron: { main: '#7c8594', light: '#cbd5e1', dark: '#334155', accent: '#92400e', glow: '#e2e8f0' },
  steel: { main: '#94a3b8', light: '#f1f5f9', dark: '#1e293b', accent: '#b45309', glow: '#38bdf8' },
  gold: { main: '#eab308', light: '#fef08a', dark: '#854d0e', accent: '#dc2626', glow: '#fef9c3' },
  fire: { main: '#ea580c', light: '#fde047', dark: '#7c2d12', accent: '#dc2626', glow: '#ffffff' },
  ice: { main: '#0ea5e9', light: '#bae6fd', dark: '#0c4a6e', accent: '#6366f1', glow: '#e0f2fe' },
  poison: { main: '#16a34a', light: '#86efac', dark: '#14532d', accent: '#a855f7', glow: '#bbf7d0' },
  arcane: { main: '#8b5cf6', light: '#ddd6fe', dark: '#3b0764', accent: '#38bdf8', glow: '#f5f3ff' },
  shadow: { main: '#4c1d95', light: '#a855f7', dark: '#1e1b4b', accent: '#f43f5e', glow: '#fda4af' },
};

/**
 * Procedurally generates a crisp pixel-art RPG equipment sprite (sword, greatsword, bow, staff,
 * dagger, axe, shield, helmet, potion) with hue-shifted shading, selective 1px outline,
 * and exact grip/mount socket pivot for Paper-Doll RPG attachment!
 */
export function generateRpgEquipmentSprite(opts: {
  kind: RpgEquipmentKind;
  tier?: RpgTier;
  gridSize?: number;
  outlineStyle?: 'none' | 'black' | 'selective';
}): {
  pixelSprite: PixelSpriteData;
  gripPivot: { pivotX: number; pivotY: number };
} {
  const size = Math.max(16, Math.min(64, Math.round(opts.gridSize ?? 32)));
  const tier = opts.tier ?? 'steel';
  const palSpec = TIER_PALETTES[tier] ?? TIER_PALETTES.steel;
  const palette: string[] = [];
  const grid = new Uint8Array(size * size);

  const cMain = findOrAddPaletteColor(palette, palSpec.main);
  const cLight = findOrAddPaletteColor(palette, palSpec.light);
  const cDark = findOrAddPaletteColor(palette, palSpec.dark);
  const cAcc = findOrAddPaletteColor(palette, palSpec.accent);
  const cGlow = findOrAddPaletteColor(palette, palSpec.glow);
  const cWood = findOrAddPaletteColor(palette, '#78350f');
  const cWoodDk = findOrAddPaletteColor(palette, '#451a03');

  const s = (v: number) => Math.round((v / 32) * size);
  let gripPivot = { pivotX: 0.25, pivotY: 0.78 };

  if (opts.kind === 'sword' || opts.kind === 'greatsword') {
    const thick = opts.kind === 'greatsword' ? 2 : 1;
    // Diagonal blade from bottom-left hilt to top-right tip
    for (let t = -thick; t <= thick; t++) {
      const col = t < 0 ? cLight : t === 0 ? cMain : cDark;
      drawPixelLine(grid, size, size, s(10 + t), s(22), s(27 + t), s(5), col);
    }
    if (opts.kind === 'greatsword') {
      drawPixelLine(grid, size, size, s(14), s(18), s(24), s(8), cGlow);
    }
    // Crossguard
    drawPixelLine(grid, size, size, s(7), s(18), s(14), s(25), cAcc);
    drawPixelLine(grid, size, size, s(8), s(18), s(14), s(24), cLight);
    // Grip & Pommel
    drawPixelLine(grid, size, size, s(6), s(26), s(10), s(22), cWood);
    drawPixelRect(grid, size, size, s(4), s(26), Math.max(2, s(3)), Math.max(2, s(3)), cAcc);
    gripPivot = { pivotX: 0.25, pivotY: 0.76 };
  } else if (opts.kind === 'bow') {
    // Curved recurve bow limbs
    drawPixelLine(grid, size, size, s(12), s(4), s(21), s(10), cWood);
    drawPixelLine(grid, size, size, s(21), s(10), s(22), s(22), cWood);
    drawPixelLine(grid, size, size, s(22), s(22), s(12), s(28), cWood);
    drawPixelLine(grid, size, size, s(13), s(5), s(20), s(11), cAcc);
    drawPixelLine(grid, size, size, s(20), s(21), s(13), s(27), cAcc);
    // Bowstring
    drawPixelLine(grid, size, size, s(12), s(5), s(12), s(27), cLight);
    // Nocked glowing arrow
    drawPixelLine(grid, size, size, s(10), s(16), s(27), s(16), cMain);
    drawPixelRect(grid, size, size, s(26), s(15), Math.max(2, s(3)), Math.max(2, s(3)), cGlow);
    gripPivot = { pivotX: 0.65, pivotY: 0.5 };
  } else if (opts.kind === 'staff') {
    drawPixelLine(grid, size, size, s(6), s(27), s(22), s(11), cWood);
    drawPixelLine(grid, size, size, s(7), s(27), s(23), s(11), cWoodDk);
    // Ornate head + glowing crystal orb
    drawPixelEllipse(grid, size, size, s(24), s(8), Math.max(3, s(4)), Math.max(3, s(4)), cAcc);
    drawPixelEllipse(grid, size, size, s(24), s(8), Math.max(2, s(3)), Math.max(2, s(3)), cMain);
    drawPixelEllipse(grid, size, size, s(23), s(7), Math.max(1, s(1.5)), Math.max(1, s(1.5)), cGlow);
    gripPivot = { pivotX: 0.42, pivotY: 0.6 };
  } else if (opts.kind === 'dagger') {
    drawPixelLine(grid, size, size, s(12), s(20), s(22), s(10), cLight);
    drawPixelLine(grid, size, size, s(13), s(20), s(23), s(10), cMain);
    drawPixelLine(grid, size, size, s(10), s(18), s(15), s(23), cAcc);
    drawPixelLine(grid, size, size, s(8), s(24), s(12), s(20), cWood);
    gripPivot = { pivotX: 0.3, pivotY: 0.72 };
  } else if (opts.kind === 'axe') {
    drawPixelLine(grid, size, size, s(7), s(26), s(23), s(10), cWood);
    drawPixelEllipse(grid, size, size, s(22), s(12), Math.max(3, s(5)), Math.max(4, s(6)), cMain);
    drawPixelEllipse(grid, size, size, s(24), s(10), Math.max(2, s(3)), Math.max(3, s(4)), cLight);
    setPixel(grid, size, size, s(21), s(12), cGlow);
    gripPivot = { pivotX: 0.28, pivotY: 0.74 };
  } else if (opts.kind === 'shield') {
    drawPixelEllipse(grid, size, size, s(16), s(16), Math.max(5, s(9)), Math.max(6, s(11)), cAcc);
    drawPixelEllipse(grid, size, size, s(16), s(16), Math.max(4, s(7)), Math.max(5, s(9)), cDark);
    drawPixelEllipse(grid, size, size, s(15), s(14), Math.max(2, s(4)), Math.max(3, s(5)), cMain);
    drawPixelEllipse(grid, size, size, s(16), s(16), Math.max(2, s(2.5)), Math.max(2, s(2.5)), cGlow);
    gripPivot = { pivotX: 0.5, pivotY: 0.5 };
  } else if (opts.kind === 'helmet') {
    drawPixelEllipse(grid, size, size, s(16), s(16), Math.max(5, s(8)), Math.max(5, s(8)), cMain);
    drawPixelEllipse(grid, size, size, s(14), s(13), Math.max(3, s(5)), Math.max(3, s(4)), cLight);
    drawPixelRect(grid, size, size, s(11), s(16), Math.max(4, s(10)), Math.max(2, s(3)), cDark);
    setPixel(grid, size, size, s(14), s(17), cGlow);
    setPixel(grid, size, size, s(18), s(17), cGlow);
    // Horns / Crest
    drawPixelLine(grid, size, size, s(9), s(12), s(6), s(6), cAcc);
    drawPixelLine(grid, size, size, s(23), s(12), s(26), s(6), cAcc);
    gripPivot = { pivotX: 0.5, pivotY: 0.78 };
  } else {
    // Potion
    drawPixelRect(grid, size, size, s(13), s(7), Math.max(3, s(6)), Math.max(3, s(4)), cWood);
    drawPixelEllipse(grid, size, size, s(16), s(19), Math.max(4, s(7)), Math.max(4, s(7)), cMain);
    drawPixelEllipse(grid, size, size, s(14), s(17), Math.max(2, s(3)), Math.max(2, s(3)), cLight);
    setPixel(grid, size, size, s(14), s(16), cGlow);
    gripPivot = { pivotX: 0.5, pivotY: 0.6 };
  }

  const outStyle = opts.outlineStyle ?? 'selective';
  const finalGrid = outStyle === 'none' ? grid : applyPixelOutline(grid, size, size, palette, outStyle);
  const rle = encodePixelGridRle(finalGrid);

  return {
    pixelSprite: {
      gridWidth: size,
      gridHeight: size,
      perspective: '3/4-top-down',
      directions: ['S'],
      palette,
      activeAnimation: 'idle',
      activeDirection: 'S',
      outlineStyle: outStyle,
      shadingStyle: 'hue-shifted',
      animations: {
        idle: {
          name: 'idle',
          fps: 8,
          loop: true,
          framesByDirection: { S: [{ rleBase64: rle, durationMs: 200 }] },
        },
      },
    },
    gripPivot,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? c.split('').map((ch) => ch + ch).join('') : c.slice(0, 6);
  const n = parseInt(full, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Zero-cost HSL-preserving palette remapper: converts ANY existing `PixelSpriteData`
 * (Level 3 character, armor, weapon, or enemy!) into a new rarity/element tier variant
 * while preserving shadow luminance and dark 1px outlines!
 */
export function remapPixelSpriteToTier(
  source: PixelSpriteData,
  tier: RpgTier | 'holy'
): PixelSpriteData {
  const tintMap: Record<RpgTier | 'holy', [number, number, number]> = {
    iron: [148, 163, 184],
    steel: [186, 210, 238],
    gold: [245, 188, 36],
    fire: [249, 115, 22],
    ice: [56, 189, 248],
    poison: [34, 197, 94],
    arcane: [168, 85, 247],
    shadow: [124, 58, 237],
    holy: [254, 240, 138],
  };
  const [tr, tg, tb] = tintMap[tier] ?? tintMap.gold;

  const newPalette = source.palette.map((hex) => {
    const [r, g, b] = hexToRgb(hex);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    // Keep very dark outlines (<14% lum) and bright specular highlights (>92% lum) crisp
    if (lum < 0.14) return hex;
    const mix = lum > 0.85 ? 0.35 : 0.62;
    const nr = r * (1 - mix) + tr * lum * 1.15 * mix;
    const ng = g * (1 - mix) + tg * lum * 1.15 * mix;
    const nb = b * (1 - mix) + tb * lum * 1.15 * mix;
    return rgbToHex(nr, ng, nb);
  });

  return {
    ...source,
    palette: newPalette,
  };
}

/**
 * Generates a cohesive Procedural Dungeon Tileset (`floor`, `floor_cracked`, `wall`, `chest`, `spikes`, `portal`)
 * for a given biome (`crypt`, `lava`, `ice`, `arcane`, `forest`), ready for Unity Tilemap / Godot TileSet!
 */
export function generateDungeonTileset(opts: {
  biome?: DungeonBiome;
  tileSize?: number;
  seed?: number;
}): Array<{ name: string; pixelSprite: PixelSpriteData }> {
  const biome = opts.biome ?? 'crypt';
  const ts = Math.max(16, Math.min(64, Math.round(opts.tileSize ?? 32)));
  const seed = opts.seed ?? 42;

  const biomeCols: Record<DungeonBiome, { floor: string; floor2: string; wall: string; wallHi: string; accent: string; dark: string }> = {
    crypt: { floor: '#273043', floor2: '#1e2536', wall: '#3b4760', wallHi: '#64748b', accent: '#f59e0b', dark: '#0f1420' },
    lava: { floor: '#2e1f1c', floor2: '#1f1412', wall: '#4a2c26', wallHi: '#7c3f32', accent: '#f97316', dark: '#140b09' },
    ice: { floor: '#1e3a5f', floor2: '#152a47', wall: '#38bdf8', wallHi: '#bae6fd', accent: '#e0f2fe', dark: '#0c1b30' },
    arcane: { floor: '#261b3d', floor2: '#1a112b', wall: '#4c1d95', wallHi: '#a855f7', accent: '#38bdf8', dark: '#0e081a' },
    forest: { floor: '#1f3324', floor2: '#152419', wall: '#3f5a3a', wallHi: '#86efac', accent: '#eab308', dark: '#0b140d' },
  };
  const bc = biomeCols[biome] ?? biomeCols.crypt;

  const mkTile = (name: string, drawFn: (grid: Uint8Array, pal: string[]) => void): { name: string; pixelSprite: PixelSpriteData } => {
    const pal: string[] = [];
    const grid = new Uint8Array(ts * ts);
    drawFn(grid, pal);
    const rle = encodePixelGridRle(grid);
    return {
      name,
      pixelSprite: {
        gridWidth: ts,
        gridHeight: ts,
        perspective: '3/4-top-down',
        directions: ['S'],
        palette: pal,
        activeAnimation: 'idle',
        activeDirection: 'S',
        outlineStyle: 'none',
        shadingStyle: 'hue-shifted',
        animations: {
          idle: { name: 'idle', fps: 6, loop: true, framesByDirection: { S: [{ rleBase64: rle, durationMs: 200 }] } },
        },
      },
    };
  };

  const hash = (x: number, y: number) => {
    const h = Math.sin((x * 12.9898 + y * 78.233 + seed) * 1.37) * 43758.5453;
    return h - Math.floor(h);
  };

  const floorTile = mkTile(`${biome}_floor`, (g, pal) => {
    const c1 = findOrAddPaletteColor(pal, bc.floor);
    const c2 = findOrAddPaletteColor(pal, bc.floor2);
    const cd = findOrAddPaletteColor(pal, bc.dark);
    drawPixelRect(g, ts, ts, 0, 0, ts, ts, c1);
    for (let y = 0; y < ts; y++) {
      for (let x = 0; x < ts; x++) {
        if (hash(x, y) < 0.25) setPixel(g, ts, ts, x, y, c2);
        if (x === 0 || y === 0 || y === Math.floor(ts / 2)) setPixel(g, ts, ts, x, y, cd);
      }
    }
  });

  const wallTile = mkTile(`${biome}_wall`, (g, pal) => {
    const cw = findOrAddPaletteColor(pal, bc.wall);
    const ch = findOrAddPaletteColor(pal, bc.wallHi);
    const cd = findOrAddPaletteColor(pal, bc.dark);
    drawPixelRect(g, ts, ts, 0, 0, ts, ts, cw);
    drawPixelRect(g, ts, ts, 0, 0, ts, Math.max(3, Math.round(ts * 0.2)), ch);
    drawPixelRect(g, ts, ts, 0, ts - Math.max(2, Math.round(ts * 0.14)), ts, Math.max(2, Math.round(ts * 0.14)), cd);
    const brickH = Math.max(4, Math.floor(ts / 4));
    for (let y = brickH; y < ts; y += brickH) {
      drawPixelLine(g, ts, ts, 0, y, ts - 1, y, cd);
    }
  });

  const chestTile = mkTile(`${biome}_chest`, (g, pal) => {
    const cWood = findOrAddPaletteColor(pal, '#78350f');
    const cWoodDk = findOrAddPaletteColor(pal, '#451a03');
    const cGold = findOrAddPaletteColor(pal, bc.accent);
    const cHi = findOrAddPaletteColor(pal, '#fef08a');
    const pad = Math.round(ts * 0.18);
    drawPixelRect(g, ts, ts, pad, Math.round(ts * 0.28), ts - pad * 2, Math.round(ts * 0.54), cWood);
    drawPixelRect(g, ts, ts, pad, Math.round(ts * 0.52), ts - pad * 2, Math.max(2, Math.round(ts * 0.08)), cWoodDk);
    drawPixelRect(g, ts, ts, pad, Math.round(ts * 0.28), ts - pad * 2, Math.max(2, Math.round(ts * 0.08)), cGold);
    drawPixelRect(g, ts, ts, Math.round(ts * 0.44), Math.round(ts * 0.46), Math.max(3, Math.round(ts * 0.12)), Math.max(3, Math.round(ts * 0.14)), cHi);
  });

  const spikesTile = mkTile(`${biome}_spikes`, (g, pal) => {
    const c1 = findOrAddPaletteColor(pal, bc.floor2);
    const cMet = findOrAddPaletteColor(pal, '#94a3b8');
    const cHi = findOrAddPaletteColor(pal, '#f8fafc');
    drawPixelRect(g, ts, ts, 0, 0, ts, ts, c1);
    const step = Math.max(6, Math.floor(ts / 3));
    for (let sx = Math.floor(step * 0.5); sx < ts - 2; sx += step) {
      for (let sy = Math.floor(step * 0.6); sy < ts - 2; sy += step) {
        drawPixelRect(g, ts, ts, sx - 1, sy - 2, 3, 4, cMet);
        setPixel(g, ts, ts, sx, sy - 3, cHi);
      }
    }
  });

  const portalTile = mkTile(`${biome}_boss_portal`, (g, pal) => {
    const cRim = findOrAddPaletteColor(pal, bc.wallHi);
    const cCore = findOrAddPaletteColor(pal, bc.accent);
    const cGlow = findOrAddPaletteColor(pal, '#ffffff');
    const cDk = findOrAddPaletteColor(pal, bc.dark);
    drawPixelEllipse(g, ts, ts, Math.floor(ts / 2), Math.floor(ts / 2), Math.floor(ts * 0.44), Math.floor(ts * 0.46), cRim);
    drawPixelEllipse(g, ts, ts, Math.floor(ts / 2), Math.floor(ts / 2), Math.floor(ts * 0.34), Math.floor(ts * 0.36), cDk);
    drawPixelEllipse(g, ts, ts, Math.floor(ts / 2), Math.floor(ts / 2), Math.floor(ts * 0.24), Math.floor(ts * 0.26), cCore);
    drawPixelEllipse(g, ts, ts, Math.floor(ts / 2), Math.floor(ts / 2), Math.floor(ts * 0.1), Math.floor(ts * 0.12), cGlow);
  });

  return [floorTile, wallTile, chestTile, spikesTile, portalTile];
}
