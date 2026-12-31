import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOLDS, holdFor, MATERIALS, slotFor } from '../mcp-server/src/characterDesign';
import { EMBLEMS, GUARDS, ITEM_KINDS, ITEM_STYLES, itemDesignProblem, itemDesignSchema } from '../mcp-server/src/weaponDesign';

const py = readFileSync('mcp-server/blender/weapons.py', 'utf8').replace(/\r\n/g, '\n');
const words = (text: string) => [...text.matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
const tuple = (name: string) => words(new RegExp(`\\n${name} = \\((.*)\\)`).exec(py)![1]);

describe('v6.7 weapons', () => {
  it('offers exactly the kinds and styles that weapons.py builds', () => {
    const block = /\nKINDS = \{[^\n]*\n([\s\S]*?)\n\}\n/.exec(py)![1];
    const built = Object.fromEntries([...block.matchAll(/"(\w+)": (\([^)]*\)|[A-Z]+)/g)].map((m) => [m[1], m[2].startsWith('(') ? words(m[2]) : tuple(m[2])]));
    expect(built).toEqual(ITEM_STYLES);
    expect(tuple('GUARDS')).toEqual([...GUARDS]);
    expect(tuple('EMBLEMS')).toEqual([...EMBLEMS]);
  });

  it('puts every kind in a hand with a fitting hold', () => {
    for (const kind of ITEM_KINDS) expect(HOLDS).toContain(holdFor([{ slot: slotFor(kind), kind }]));
    const hold = (kind: string) => holdFor([{ slot: slotFor(kind), kind }]);
    expect(['greataxe', 'halberd', 'spear', 'katana', 'bow'].map(hold)).toEqual(['two-hand', 'two-hand', 'staff', 'one-hand', 'bow']);
    expect(['shield', 'book', 'torch'].map(slotFor)).toEqual(['off-hand', 'off-hand', 'off-hand']);
  });

  it('accepts known design fields only', () => {
    expect(itemDesignSchema.safeParse({ style: 'flame', glow: '#ffb030', material: MATERIALS[0], wear: 0.5, gem: 'none' }).success).toBe(true);
    expect(itemDesignSchema.safeParse({ colour: '#ffffff' }).success).toBe(false);
    expect(itemDesignSchema.safeParse({ length: 9 }).success).toBe(false);
  });

  it('says when a field does not fit the kind', () => {
    expect(itemDesignProblem('axe', { style: 'bearded', runes: '#ffffff' })).toBeNull();
    expect(itemDesignProblem('axe', { style: 'katana' })).toContain('single, double');
    expect(itemDesignProblem('book', { style: 'round' })).toContain('only one style');
    expect(itemDesignProblem('sword', { emblem: 'star' })).toContain('only to: shield');
  });
});
