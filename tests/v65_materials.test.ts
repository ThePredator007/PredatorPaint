import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { designSchema, MATERIALS, mergeDesign, OUTFIT_TYPES, PATTERNS } from '../mcp-server/src/characterDesign';
import { creatureSchema } from '../mcp-server/src/creatureDesign';

const py = readFileSync('mcp-server/blender/materials.py', 'utf8').replace(/\r\n/g, '\n');
const block = (name: string) => new RegExp(`\\n${name} = \\{([\\s\\S]*?)\\n\\}\\n`).exec(py)![1];
const wear = (piece: object) => designSchema.safeParse({ outfit: [{ type: 'tunic', ...piece }] }).success;

describe('v6.5 materials', () => {
  it('offers exactly the materials and patterns that materials.py knows', () => {
    expect([...block('MATERIALS').matchAll(/^ {4}"(\w+)":/gm)].map((m) => m[1])).toEqual([...MATERIALS]);
    expect([.../\nPATTERNS = \((.*)\)/.exec(py)![1].matchAll(/"([\w-]+)"/g)].map((m) => m[1])).toEqual([...PATTERNS]);
    for (const [, type, material] of block('DEFAULTS').matchAll(/"([\w-]+)": "(\w+)"/g)) {
      expect(OUTFIT_TYPES).toContain(type);
      expect(MATERIALS).toContain(material);
    }
  });

  it('accepts materials, patterns and wear and rejects unknown ones', () => {
    expect(wear({ material: 'silk', pattern: 'plaid', wear: 0.4, accentMaterial: 'glow' })).toBe(true);
    expect(wear({ pattern: { type: 'dots', color: '#ffffff', size: 2 } })).toBe(true);
    expect(wear({ material: 'cardboard' })).toBe(false);
    expect(wear({ wear: 2 })).toBe(false);
    expect(creatureSchema.safeParse({ species: 'dragon', material: 'scales', wear: 0.2 }).success).toBe(true);
  });

  it('changes only the material of a piece already worn', () => {
    const old = designSchema.parse({ outfit: [{ type: 'tunic', color: '#112233', pattern: 'dots' }] });
    expect(mergeDesign(old, { wear: [{ type: 'tunic', material: 'velvet' }] }).outfit).toEqual([{ type: 'tunic', color: '#112233', pattern: 'dots', material: 'velvet' }]);
  });
});
