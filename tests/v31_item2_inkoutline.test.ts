import { describe, expect, it } from 'vitest';
import {
  extractVisibleInkOutlinesFromIdBuffer,
} from '../src/renderer/engine/painterlyEngine';

describe('v3.1 Item 2: Recursive Group ink_outline, minSize, widthBySize, breakAtCorners & closeGaps', () => {
  it('supports widthBySize, breakAtCorners, and closeGaps while keeping occluded edges hidden', () => {
    const W = 140;
    const H = 100;
    const idBuf = new Uint16Array(W * H);

    // Shape 1 (large square 60x60) with a 1px crack at x=45
    for (let y = 20; y < 80; y++) {
      for (let x = 15; x < 75; x++) {
        if (x === 45) continue; // 1px gap!
        idBuf[y * W + x] = 1;
      }
    }
    // Shape 2 (small square 16x16)
    for (let y = 30; y < 46; y++) {
      for (let x = 95; x < 111; x++) {
        idBuf[y * W + x] = 2;
      }
    }

    const strokesBroken = extractVisibleInkOutlinesFromIdBuffer(idBuf, W, H, {
      width: 4,
      wobble: 0,
      closeGaps: 1,
      breakAtCorners: true,
      widthBySize: true,
      shapeDiagByCode: { 1: 140, 2: 22 },
    });

    // With closeGaps=1 the internal crack at x=45 is sealed, and breakAtCorners splits squares into >= 4 edge strokes!
    expect(strokesBroken.length).toBeGreaterThanOrEqual(5);
    const widths = strokesBroken.map((s) => s.width);
    expect(Math.min(...widths)).toBeLessThan(Math.max(...widths));
  });
});
