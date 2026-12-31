import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { designSchema, EYE_SHAPES, FIGURE_FIELDS, FIGURES, HEAD_FIELDS, HEAD_SHAPES, mergeDesign } from '../mcp-server/src/characterDesign';

const py = readFileSync('mcp-server/blender/character_builder.py', 'utf8');
const table = (name: string) => new RegExp(`^${name} = \\{([\\s\\S]*?)\\n?\\}(?:\\s*#.*)?\\r?$`, 'm').exec(py)![1];
const names = (text: string, value: string) => [...text.matchAll(new RegExp(`"([a-z-]+)": ${value}`, 'gi'))].map((m) => m[1]);

describe('v7.1 body types', () => {
  it('offers exactly what the builder knows', () => {
    expect(names(table('FIGURES'), '\\{')).toEqual([...FIGURES]);
    expect(names(table('HEAD_SHAPES'), '\\{')).toEqual([...HEAD_SHAPES]);
    expect(names(table('EYE_SHAPES'), '\\(')).toEqual([...EYE_SHAPES]);
    expect(names(table('FIGURE'), '\\d').sort()).toEqual([...FIGURE_FIELDS].sort());
    expect(names(table('HEAD_SHAPE'), '\\d').sort()).toEqual([...HEAD_FIELDS].sort());
  });

  it('takes names and values, and refuses unknown ones', () => {
    const d = designSchema.parse({ figure: 'hulking', headShape: { like: 'long', chin: 1 }, eyes: { shape: 'slanted' } });
    expect(mergeDesign(d, { figure: { like: 'gaunt', hunch: 1 } }).figure).toEqual({ like: 'gaunt', hunch: 1 });
    expect(designSchema.safeParse({ figure: 'tiny' }).success).toBe(false);
    expect(designSchema.safeParse({ figure: { shoulders: 9 } }).success).toBe(false);
  });
});
