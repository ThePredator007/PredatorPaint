import { describe, expect, it } from 'vitest';
import {
  decomposeSvgMatrixForOriginNode,
  parseSvgToSceneNodes,
  parseSvgTransformMatrix,
} from '../src/renderer/engine/svgImporter';
import { applyMat2D, buildNodeLocalMatrix } from '../src/renderer/engine/sceneDrawList';

describe('v3.1 Item 7: Exact SVG Matrix/Pivot Import, Gradient Angles & Unsupported Warnings', () => {
  it('decomposes translate+scale, rotate(a cx cy), and matrix(...) around SVG (0,0) origin with zero drift', () => {
    const cases = [
      'translate(40, 20) scale(2, 1.5)',
      'rotate(37 120 85)',
      'matrix(0.866025, 0.5, -0.5, 0.866025, 55, -18)',
      'translate(10, 25) rotate(-25) scale(1.4, 0.8) skewX(15)',
    ];

    for (const tf of cases) {
      const svgM = parseSvgTransformMatrix(tf);
      const dec = decomposeSvgMatrixForOriginNode(svgM);
      const nodeM = buildNodeLocalMatrix({
        x: dec.x,
        y: dec.y,
        width: 200,
        height: 120,
        pivotX: dec.pivotX,
        pivotY: dec.pivotY,
        rotationDeg: dec.rotation,
        scaleX: dec.scaleX,
        scaleY: dec.scaleY,
        skewXDeg: dec.skewX,
        skewYDeg: 0,
      });

      for (const [px, py] of [[0, 0], [100, 0], [0, 80], [137, 93]]) {
        const expected = { x: svgM.a * px + svgM.c * py + svgM.e, y: svgM.b * px + svgM.d * py + svgM.f };
        const actual = applyMat2D(nodeM, px, py);
        expect(actual.x).toBeCloseTo(expected.x, 1);
        expect(actual.y).toBeCloseTo(expected.y, 1);
      }
    }
  });

  it('computes real linear/radial gradient angles & centers (including userSpaceOnUse and gradientTransform) and emits warnings', () => {
    const svg = `
      <svg width="400" height="300" viewBox="0 0 400 300">
        <defs>
          <filter id="blurMe"><feGaussianBlur stdDeviation="4" /></filter>
          <clipPath id="myClip"><rect x="0" y="0" width="100" height="100" /></clipPath>
          <symbol id="mySym"><circle cx="10" cy="10" r="5" /></symbol>
          <linearGradient id="vertGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#38bdf8" />
            <stop offset="100%" stop-color="#1e3a8a" />
          </linearGradient>
          <linearGradient id="userDiag" gradientUnits="userSpaceOnUse" x1="50" y1="50" x2="150" y2="150" gradientTransform="translate(0,0)">
            <stop offset="0" stop-color="#fde047" />
            <stop offset="1" stop-color="#ef4444" />
          </linearGradient>
          <radialGradient id="radUser" gradientUnits="userSpaceOnUse" cx="110" cy="80" r="60">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="100%" stop-color="#000000" />
          </radialGradient>
        </defs>
        <g transform="translate(20, 10) scale(1.25)">
          <rect id="rVert" x="10" y="10" width="100" height="80" fill="url(#vertGrad)" filter="url(#blurMe)" />
          <rect id="rDiag" x="50" y="50" width="100" height="100" fill="url(#userDiag)" clip-path="url(#myClip)" />
          <rect id="rRad" x="50" y="20" width="120" height="120" fill="url(#radUser)" />
          <use href="#mySym" x="10" y="10" />
        </g>
      </svg>
    `;

    const res = parseSvgToSceneNodes(svg);
    const rVert = res.nodes.find((n) => n.name === 'rVert')!;
    const rDiag = res.nodes.find((n) => n.name === 'rDiag')!;
    const rRad = res.nodes.find((n) => n.name === 'rRad')!;

    // Top-to-bottom linear gradient = 180 deg! (Previously hardcoded 135 deg)
    expect(rVert.fills?.[0].angle).toBeCloseTo(180, 1);
    // 45-deg down-right userSpaceOnUse gradient = 135 deg!
    expect(rDiag.fills?.[0].angle).toBeCloseTo(135, 1);
    // Radial center mapped from userSpaceOnUse (110,80) in box (50,20,120,120) -> (0.5, 0.5), r=60/120=0.5
    expect(rRad.fills?.[0].centerX).toBeCloseTo(0.5, 2);
    expect(rRad.fills?.[0].centerY).toBeCloseTo(0.5, 2);
    expect(rRad.fills?.[0].radius).toBeCloseTo(0.5, 2);

    // Explicit warnings emitted for filter, clipPath, symbol, use!
    expect(res.warnings.some((w) => w.includes('filter'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('clipPath') || w.includes('clip-path'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('symbol'))).toBe(true);
  });
});
