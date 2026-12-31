import { describe, expect, it } from 'vitest';
import {
  addCharacterClips,
  generatePixelCharacterSprite,
  hasCharacterRecipe,
  PixelAnimationName,
  PixelArchetype,
  resizeForCanvasPad,
} from '../src/renderer/engine/pixelCharacterGenerator';
import { decodePixelGridRle, encodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { checkPixelSpriteQuality } from '../src/renderer/engine/pixelQuality';
import { generatePixelVfxSprite, PixelVfxPreset } from '../src/renderer/engine/pixelVfxGenerator';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';
import { PixelSpriteData } from '../src/shared/types/scene';

const ALL: PixelAnimationName[] = ['idle', 'walk', 'run', 'attack', 'jump', 'cast', 'hurt', 'death'];
const checks = (s: PixelSpriteData) => [...new Set(checkPixelSpriteQuality(s).issues.map((i) => i.check))];

/** Pixels of the inner grid, i.e. what a non-expanded canvas would show. */
function inner(s: PixelSpriteData, anim: string, dir: 'S' | 'W', f: number, size: number) {
  const pad = s.canvasPad ?? { x: 0, top: 0, bottom: 0 };
  const g = decodePixelGridRle(s.animations[anim].framesByDirection[dir]![f].rleBase64, s.gridWidth, s.gridHeight);
  const out: string[] = [];
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) out.push(s.palette[g[(y + pad.top) * s.gridWidth + x + pad.x] - 1] ?? '');
  }
  return out;
}

describe('v5.3 canvas fit and automatic pixel quality checks', () => {
  const archetypes: PixelArchetype[] = ['knight', 'mage', 'rogue', 'archer', 'robot', 'slime', 'skeleton', 'villager'];
  it.each(archetypes)('never cuts %s in any animation or direction when the canvas may expand', (archetype) => {
    for (const gridSize of [32, 64]) {
      const s = generatePixelCharacterSprite({ archetype, gridSize, directions: 8, animations: ALL, canvasFit: 'expand' });
      const report = checkPixelSpriteQuality(s);
      expect(report.issues.filter((i) => i.severity === 'error'), `${gridSize}px`).toEqual([]);
      expect(report.issues.some((i) => i.check === 'foot-slide'), `${gridSize}px feet`).toBe(false);
    }
  });

  it('detects the cut-off attack on a fixed canvas and names the frames', () => {
    const s = generatePixelCharacterSprite({ archetype: 'knight', gridSize: 64, directions: 4, animations: ['attack'], canvasFit: 'clip' });
    expect([s.gridWidth, s.gridHeight]).toEqual([64, 64]);
    const report = checkPixelSpriteQuality(s);
    expect(report.pass).toBe(false);
    expect(report.issues.find((i) => i.check === 'clipped')?.frames?.length).toBeGreaterThan(0);
  });

  it('keeps body size and position: the inner grid is identical to the fixed canvas', () => {
    const base = { archetype: 'knight' as const, gridSize: 64, directions: 4 as const, animations: ['attack' as const] };
    const clip = generatePixelCharacterSprite({ ...base, canvasFit: 'clip' });
    const expand = generatePixelCharacterSprite({ ...base, canvasFit: 'expand' });
    for (const f of [0, 3, 6]) expect(inner(expand, 'attack', 'S', f, 64)).toEqual(inner(clip, 'attack', 'S', f, 64));
    // Half-pixel rounding shifts the arm by 1px in the side-view lunge; the body must not move.
    const [a, b] = [inner(expand, 'attack', 'W', 3, 64), inner(clip, 'attack', 'W', 3, 64)];
    const changed = a.filter((c, i) => c !== b[i]).length;
    expect(changed).toBeLessThan(a.length * 0.02);
  });

  it('adding a clip later grows old frames and the node without moving the character', () => {
    const s = generatePixelCharacterSprite({ archetype: 'knight', gridSize: 64, directions: 4, animations: ['idle'], canvasFit: 'expand' });
    const before = structuredClone(s);
    addCharacterClips(s, [{ name: 'attack' }]);
    expect(s.gridWidth).toBeGreaterThan(before.gridWidth);
    expect(inner(s, 'idle', 'S', 0, 64)).toEqual(inner(before, 'idle', 'S', 0, 64));
    const head = (x: PixelSpriteData) => x.animations.idle.framesByDirection.S![0].skeleton!.head[0] - (x.canvasPad?.x ?? 0);
    expect(head(s)).toBe(head(before));

    const node = { x: 100, y: 50, width: before.gridWidth * 4, height: before.gridHeight * 4 };
    const box = resizeForCanvasPad(node, before, s);
    expect(box.width! / s.gridWidth).toBe(4);
    expect(box.x! + s.canvasPad!.x * 4).toBe(100 + (before.canvasPad?.x ?? 0) * 4);
  });

  it('exports expanded sprites to Unity at the same world size and ground line', () => {
    const s = generatePixelCharacterSprite({ archetype: 'knight', gridSize: 64, directions: 4, animations: ['attack'], canvasFit: 'expand' });
    expect(s.canvasPad!.bottom).toBeGreaterThan(0);
    const cs = buildPixelSpriteSheetBundle('K', s).unityImporterCs;
    expect(cs).toContain('spritePixelsPerUnit = 64;');
    expect(cs).toContain(`new Vector2(0.5f, ${(s.canvasPad!.bottom / s.gridHeight).toFixed(5)}f)`);
  });

  it('passes every built-in effect and never treats an effect as a character', () => {
    const presets: PixelVfxPreset[] = ['explosion', 'fire', 'lightning', 'slash', 'hit-spark', 'heal-aura', 'portal', 'smoke-puff', 'splash', 'level-up'];
    for (const preset of presets) {
      for (const gridSize of [32, 64]) {
        const s = generatePixelVfxSprite({ preset, gridSize });
        expect(hasCharacterRecipe(s)).toBe(false);
        expect(checkPixelSpriteQuality(s).issues, `${preset} ${gridSize}`).toEqual([]);
      }
    }
  });

  it('finds planted defects: empty, shaken, lifted, duplicated, missing and off-palette', () => {
    const make = () => generatePixelCharacterSprite({ archetype: 'rogue', gridSize: 32, directions: 4, animations: ['idle'], canvasFit: 'expand' });
    const shift = (s: PixelSpriteData, f: number, dx: number, dy: number) => {
      const { gridWidth: w, gridHeight: h } = s;
      const frame = s.animations.idle.framesByDirection.S![f];
      const g = decodePixelGridRle(frame.rleBase64, w, h);
      const out = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] && x + dx < w && y + dy >= 0) out[(y + dy) * w + x + dx] = g[y * w + x];
      frame.rleBase64 = encodePixelGridRle(out);
    };
    expect(checks(make())).toEqual([]);

    const empty = make();
    empty.animations.idle.framesByDirection.S![2].rleBase64 = encodePixelGridRle(new Uint8Array(empty.gridWidth * empty.gridHeight));
    expect(checks(empty)).toContain('empty-frame');

    const shaken = make();
    shift(shaken, 2, 3, 0);
    expect(checks(shaken)).toContain('jitter');

    const lifted = make();
    shift(lifted, 2, 0, -4);
    expect(checks(lifted)).toContain('foot-slide');

    const twin = make();
    twin.animations.idle.framesByDirection.N = structuredClone(twin.animations.idle.framesByDirection.S);
    expect(checks(twin)).toContain('duplicate-direction');

    const missing = make();
    delete missing.animations.idle.framesByDirection.N;
    expect(checks(missing)).toContain('missing-direction');

    const s = make();
    expect(checkPixelSpriteQuality(s, { allowedPalette: s.palette }).issues).toEqual([]);
    expect(checkPixelSpriteQuality(s, { allowedPalette: ['#000000'] }).issues[0].check).toBe('off-palette');
  });
});
