import { describe, expect, it } from 'vitest';
import { generateHertzmannPaintStrokesWithMeta } from '../src/renderer/engine/painterlyEngine';

describe('v3.1 Item 1: Color-Edge-Aware paint_over with Lighting, ColorNoise & Capped Flag', () => {
  it('keeps each brush at least its radius away from internal color boundaries, never crosses regions, preserves fine details, and sets capped', () => {
    const W = 200;
    const H = 120;
    const rgba = new Uint8ClampedArray(W * H * 4);

    for (let y = 10; y < H - 10; y++) {
      for (let x = 10; x < W - 10; x++) {
        const i4 = (y * W + x) * 4;
        // Tiny 4x4 bright yellow window detail inside left region
        if (x >= 48 && x <= 51 && y >= 58 && y <= 61) {
          rgba[i4] = 250;
          rgba[i4 + 1] = 204;
          rgba[i4 + 2] = 21;
          rgba[i4 + 3] = 255;
        } else if (x < 100) {
          // Dark pine green
          rgba[i4] = 20;
          rgba[i4 + 1] = 83;
          rgba[i4 + 2] = 45;
          rgba[i4 + 3] = 255;
        } else {
          // Bright meadow grass
          rgba[i4] = 132;
          rgba[i4 + 1] = 204;
          rgba[i4 + 2] = 22;
          rgba[i4 + 3] = 255;
        }
      }
    }

    const res = generateHertzmannPaintStrokesWithMeta(rgba, W, H, {
      brushRadii: [10, 4],
      respectColorEdges: true,
      edgeThreshold: 26,
      lighting: { x: -0.6, y: -0.7, strength: 0.2 },
      colorNoise: 0.12,
      seed: 99,
    });

    expect(res.strokes.length).toBeGreaterThan(20);
    expect(res.capped).toBe(false);

    for (const st of res.strokes) {
      const approxRadius = st.width / 1.65;
      const startSide = st.points[0].x < 100 ? 'left' : 'right';

      for (const pt of st.points) {
        // Never cross x=100 color boundary!
        expect(pt.x < 100 ? 'left' : 'right').toBe(startSide);
        // Stay at least ~radius away from x=100 seam!
        expect(Math.abs(pt.x - 99.5)).toBeGreaterThanOrEqual(approxRadius * 0.85);
        // Never paint on top of the 4x4 window detail (x=48..51, y=58..61)!
        const distToWindow = Math.hypot(pt.x - 49.5, pt.y - 59.5);
        expect(distToWindow).toBeGreaterThanOrEqual(approxRadius * 0.85);
      }
    }

    // Verify `capped: true` when maxStrokes is lower than needed
    const cappedRes = generateHertzmannPaintStrokesWithMeta(rgba, W, H, {
      brushRadii: [10, 4],
      maxStrokes: 5,
      seed: 99,
    });
    expect(cappedRes.strokes.length).toBe(5);
    expect(cappedRes.capped).toBe(true);
  });
});
