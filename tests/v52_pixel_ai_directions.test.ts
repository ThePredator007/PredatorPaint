import { describe, expect, it } from 'vitest';
import {
  buildDirectionSheetPrompt,
  planDirectionSheet,
  resolvePixelAiProvider,
  sliceDirectionSheet,
} from '../src/renderer/engine/aiDirectionSheet';
import { ALL_8_DIRECTIONS, decodePixelGridRle, flipPixelGridHorizontal, FOUR_DIRECTIONS } from '../src/renderer/engine/pixelEngine';

type Rgb = [number, number, number];
const MAGENTA: Rgb = [255, 0, 255];

function sheet(w: number, h: number, bg: Rgb = MAGENTA) {
  const data = new Uint8ClampedArray(w * h * 4);
  const rect = (x: number, y: number, rw: number, rh: number, c: Rgb) => {
    for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) data.set([...c, 255], (yy * w + xx) * 4);
  };
  rect(0, 0, w, h, bg);
  return { img: { width: w, height: h, data }, rect };
}

/** Distinct body color per sprite, placed at uneven positions like a real model would. */
const COLORS: Rgb[] = [[220, 40, 40], [40, 200, 60], [40, 80, 220], [230, 200, 40], [30, 200, 210]];

function fiveSpriteSheet() {
  const s = sheet(1000, 400);
  const xs = [40, 215, 430, 600, 830];
  const ys = [100, 112, 95, 104, 90];
  xs.forEach((x, i) => {
    s.rect(x, ys[i], 100, 200, COLORS[i]);
    s.rect(x + 100, ys[i] + 60, 30, 10, [240, 240, 240]); // weapon to the right
  });
  return s;
}

const opts = { gridWidth: 32, gridHeight: 32, outlineStyle: 'none' as const };

function rows(grid: Uint8Array, w: number) {
  const ys: number[] = [];
  grid.forEach((v, i) => v && ys.push(Math.floor(i / w)));
  return { top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('v5.2 generate_pixel_ai: real directions, references and no silent templates', () => {
  it('draws only unique views and mirrors the left-facing ones', () => {
    const p8 = planDirectionSheet(ALL_8_DIRECTIONS);
    expect(p8.drawn).toEqual(['S', 'SE', 'E', 'NE', 'N']);
    expect(p8.mirrored.map((m) => m.dir).sort()).toEqual(['NW', 'SW', 'W']);
    expect(planDirectionSheet(FOUR_DIRECTIONS).drawn).toEqual(['S', 'E', 'N']);
    expect(planDirectionSheet(ALL_8_DIRECTIONS, false)).toMatchObject({ drawn: ALL_8_DIRECTIONS, mirrored: [], cols: 4 });
  });

  it('asks for every view and mentions the reference only when there is one', () => {
    const plan = planDirectionSheet(ALL_8_DIRECTIONS);
    const prompt = buildDirectionSheetPrompt('a fire mage', plan, 'isometric', true);
    expect(prompt).toContain('exactly 5 full-body sprites');
    expect(prompt).toContain('back view');
    expect(prompt).toContain('design reference');
    expect(buildDirectionSheetPrompt('a fire mage', plan, 'isometric', false)).not.toContain('reference');
  });

  it('cuts uneven sprites into 8 directions with correct order, shared ground line and true mirrors', () => {
    const res = sliceDirectionSheet(fiveSpriteSheet().img, planDirectionSheet(ALL_8_DIRECTIONS), opts);
    expect(Object.keys(res.framesByDirection).sort()).toEqual([...ALL_8_DIRECTIONS].sort());
    expect(res.warnings).toEqual([]);

    const grid = (d: 'S' | 'SE' | 'E' | 'NE' | 'N' | 'W') => decodePixelGridRle(res.framesByDirection[d]!, 32, 32);
    (['S', 'SE', 'E', 'NE', 'N'] as const).forEach((d, i) => {
      const g = grid(d);
      const hex = '#' + COLORS[i].map((v) => v.toString(16).padStart(2, '0')).join('');
      expect(res.palette[g[20 * 32 + 16] - 1].toLowerCase()).toBe(hex);
      expect(rows(g, 32)).toEqual({ top: 1, bottom: 30 });
    });
    expect(grid('W')).toEqual(flipPixelGridHorizontal(grid('E'), 32, 32));
  });

  it('keeps every outline color inside the shared palette and off the canvas edge', () => {
    const res = sliceDirectionSheet(fiveSpriteSheet().img, planDirectionSheet(ALL_8_DIRECTIONS), { ...opts, outlineStyle: 'selective' });
    for (const rle of Object.values(res.framesByDirection)) {
      expect(Math.max(...decodePixelGridRle(rle!, 32, 32))).toBeLessThanOrEqual(res.palette.length);
    }
    expect(rows(decodePixelGridRle(res.framesByDirection.S!, 32, 32), 32)).toEqual({ top: 1, bottom: 30 });
  });

  it('clears enclosed magenta holes and ignores stray labels', () => {
    const s = sheet(600, 400);
    [50, 250, 450].forEach((x, i) => {
      s.rect(x, 100, 100, 200, COLORS[i]);
      s.rect(x + 35, 180, 30, 60, MAGENTA);
      s.rect(x + 45, 360, 12, 12, [0, 0, 0]);
    });
    const res = sliceDirectionSheet(s.img, planDirectionSheet(FOUR_DIRECTIONS), opts);
    const g = decodePixelGridRle(res.framesByDirection.S!, 32, 32);
    expect(g[17 * 32 + 16]).toBe(0);
    expect(rows(g, 32)).toEqual({ top: 1, bottom: 30 });
  });

  it('peels the pink anti-aliased rim but keeps purple clothing', () => {
    const s = sheet(600, 400);
    const purple: Rgb = [110, 50, 160];
    [50, 250, 450].forEach((x, i) => {
      s.rect(x - 2, 98, 104, 204, [180, 30, 180]);
      s.rect(x, 100, 100, 200, i === 0 ? purple : COLORS[i]);
    });
    const res = sliceDirectionSheet(s.img, planDirectionSheet(FOUR_DIRECTIONS), opts);
    expect(res.palette.map((c) => c.toLowerCase())).not.toContain('#b41eb4');
    const g = decodePixelGridRle(res.framesByDirection.S!, 32, 32);
    expect(res.palette[g[16 * 32 + 16] - 1].toLowerCase()).toBe('#6e32a0');
  });

  it('refuses sheets with the wrong sprite count or a busy background', () => {
    const two = sheet(600, 400);
    two.rect(50, 100, 100, 200, COLORS[0]);
    two.rect(300, 100, 100, 200, COLORS[1]);
    expect(() => sliceDirectionSheet(two.img, planDirectionSheet(FOUR_DIRECTIONS), opts)).toThrow(/2 separate sprites but 3/);

    const busy = sheet(600, 400);
    busy.rect(0, 0, 300, 200, [10, 200, 10]);
    busy.rect(300, 200, 300, 200, [10, 10, 200]);
    busy.rect(0, 200, 300, 200, [250, 250, 250]);
    expect(() => sliceDirectionSheet(busy.img, planDirectionSheet(FOUR_DIRECTIONS), opts)).toThrow(/no flat background/);
  });

  it('warns when the model drew the same view twice', () => {
    const s = sheet(600, 400);
    [50, 250, 450].forEach((x) => s.rect(x, 100, 100, 200, COLORS[0]));
    const res = sliceDirectionSheet(s.img, planDirectionSheet(FOUR_DIRECTIONS), opts);
    expect(res.warnings.some((w) => w.includes('nearly identical'))).toBe(true);
  });

  it('never falls back to a template without saying so', () => {
    const base = { hasGeminiKey: true, hasReference: false, directionCount: 4 };
    expect(resolvePixelAiProvider({ ...base, provider: 'auto' })).toEqual({ provider: 'gemini', warnings: [] });
    const noKey = resolvePixelAiProvider({ ...base, provider: 'auto', hasGeminiKey: false });
    expect(noKey.provider).toBe('local');
    expect(noKey.warnings).toHaveLength(1);
    expect(() => resolvePixelAiProvider({ ...base, provider: 'auto', hasGeminiKey: false, hasReference: true })).toThrow(/Gemini/);
    expect(() => resolvePixelAiProvider({ ...base, provider: 'local', hasReference: true })).toThrow(/reference/);
    expect(() => resolvePixelAiProvider({ ...base, provider: 'pixellab' })).toThrow(/single direction/);
  });
});
