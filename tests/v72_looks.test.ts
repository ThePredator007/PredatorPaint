import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lineWidth, LOOK_HELP, LOOKS } from '../mcp-server/src/looks';

describe('v7.2 drawing styles', () => {
  it('offers exactly what the renderer knows', () => {
    const py = readFileSync('mcp-server/blender/looks.py', 'utf8');
    const table = /^LOOKS = \{([\s\S]*?)^\}/m.exec(py)![1];
    const known = [...table.matchAll(/^ {4}"([a-z]+)": \{/gm)].map((m) => m[1]);
    expect(['soft', 'cel', 'original', ...known]).toEqual([...LOOKS]);
    for (const look of LOOKS) expect(LOOK_HELP).toContain(`${look} = `);
  });

  it('gives every style its own line, unless the caller decides', () => {
    expect(lineWidth('soft', 2)).toBe(2);
    expect(lineWidth('comic', 2)).toBeGreaterThan(2);
    expect(lineWidth('anime', 2)).toBeLessThan(2);
    for (const look of ['lowpoly', 'clay', 'flat', 'rendered'] as const) {
      expect(lineWidth(look, 2)).toBe(0);
      expect(lineWidth(look, 2, true)).toBe(2);
    }
    for (const look of LOOKS) expect(lineWidth(look, 2, false)).toBe(0);
  });
});
