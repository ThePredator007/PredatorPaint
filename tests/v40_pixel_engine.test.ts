import { describe, expect, it } from 'vitest';
import {
  applyAsciiGridPatch,
  applyPixelOutline,
  autoShadePixels,
  decodePixelGridRle,
  deorphanPixels,
  drawPixelEllipse,
  drawPixelLine,
  drawPixelRect,
  encodePixelGridRle,
  flipPixelGridHorizontal,
  floodFillPixels,
  serializeGridToAscii,
  setPixel,
} from '../src/renderer/engine/pixelEngine';

describe('v4.0 Pixel Studio — Core Pixel Engine', () => {
  it('round-trips RLE pixel grids losslessly and supports Bresenham, flood-fill, mirrorX, and ASCII patching', () => {
    const w = 16;
    const h = 16;
    const palette = ['#ff004d', '#29adff', '#ffec27'];
    const grid = new Uint8Array(w * h);

    drawPixelRect(grid, w, h, 3, 3, 10, 10, 1, false);
    const filled = floodFillPixels(grid, w, h, 7, 7, 2);
    expect(filled).toBe(64); // 8x8 interior

    drawPixelLine(grid, w, h, 0, 0, 4, 4, 3, true);
    expect(grid[0 * w + 0]).toBe(3);
    expect(grid[0 * w + (w - 1)]).toBe(3); // mirrorX verified

    const rle = encodePixelGridRle(grid);
    const decoded = decodePixelGridRle(rle, w, h);
    expect(Array.from(decoded)).toEqual(Array.from(grid));

    // ASCII serialize & patch
    const ascii = serializeGridToAscii(decoded, w, h, palette);
    expect(ascii.rows.length).toBe(h);
    expect(Object.keys(ascii.legend).length).toBeGreaterThanOrEqual(4);

    const written = applyAsciiGridPatch(
      decoded,
      w,
      h,
      palette,
      ['XX', 'XX'],
      { X: '#00e436' },
      6,
      6
    );
    expect(written).toBe(4);
    expect(palette).toContain('#00e436');
  });

  it('applies 1px selective outline, auto-shading, horizontal flip, and de-orphan cleanup', () => {
    const w = 16;
    const h = 16;
    const palette = ['#4c78d4'];
    const grid = new Uint8Array(w * h);
    drawPixelEllipse(grid, w, h, 8, 8, 4, 4, 1, true);
    // Add an isolated orphan pixel at corner
    setPixel(grid, w, h, 0, 0, 1);

    const cleaned = deorphanPixels(grid, w, h);
    expect(cleaned.removed).toBe(1);
    expect(cleaned.grid[0]).toBe(0);

    const shaded = autoShadePixels(cleaned.grid, w, h, palette);
    expect(palette.length).toBeGreaterThanOrEqual(3); // base + highlight + shadow

    const outlined = applyPixelOutline(shaded, w, h, palette, 'selective');
    // Pixel right above ellipse top should now have an outline color
    expect(outlined[3 * w + 8]).toBeGreaterThan(0);

    const flipped = flipPixelGridHorizontal(outlined, w, h);
    expect(flipped.length).toBe(w * h);
  });
});
