import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clipSchema, designSchema, holdFor, mergeDesign, MOTIONS, OUTFIT_TYPES, POSE_FIELDS, resolveClips, slotFor } from '../mcp-server/src/characterDesign';
import { splitClips } from '../mcp-server/src/render3d';

const py = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8');
const sorted = (list: Iterable<string>) => [...list].sort();

describe('v5.9 characters from a description', () => {
  it('offers exactly the motions, pose fields and clothes that the Blender scripts know', () => {
    const names = /NAMES = \(([\s\S]*?)\n\)/.exec(py('motions.py'))![1];
    expect(sorted([...names.matchAll(/"([\w-]+)"/g)].map((m) => m[1]))).toEqual(sorted(MOTIONS));
    const pose = /POSE = \{([\s\S]*?)\n\}/.exec(py('motions.py'))![1];
    expect(sorted([...pose.matchAll(/"(\w+)":/g)].map((m) => m[1]))).toEqual(sorted(POSE_FIELDS));
    const base = /base = \{([\s\S]*?)\n {8}\}/.exec(py('character_builder.py'))![1];
    expect(sorted([...base.matchAll(/"([\w-]+)": \(/g)].map((m) => m[1]))).toEqual(sorted(OUTFIT_TYPES));
  });

  it('merges design changes without losing what was not mentioned', () => {
    const old = designSchema.parse({ skin: '#e0a882', hair: { style: 'long', color: '#112233' }, beard: { style: 'full' }, outfit: [{ type: 'boots', color: '#443322' }, { type: 'cape' }] });
    const next = mergeDesign(old, { hair: { style: 'bun' }, beard: null, wear: [{ type: 'boots', accent: '#ffffff' }, { type: 'belt' }], takeOff: ['cape'] });
    expect(next.hair).toEqual({ style: 'bun', color: '#112233' });
    expect(next.beard).toBeUndefined();
    expect(next.outfit).toEqual([{ type: 'boots', color: '#443322', accent: '#ffffff' }, { type: 'belt' }]);
    expect(old.outfit).toHaveLength(2);
    expect(() => mergeDesign(old, { takeOff: ['crown'] })).toThrow(/not worn/);
  });

  it('resolves short clip forms and the way weapons are carried', () => {
    const hold = holdFor([{ slot: 'main-hand', kind: 'greatsword' }]);
    expect(hold).toBe('two-hand');
    expect(holdFor([{ slot: slotFor('bow'), kind: 'bow' }])).toBe('bow');
    expect(holdFor([{ slot: 'back', kind: 'sword' }])).toBe('none');
    const [a, b, c] = resolveClips(['idle', { name: 'attack', motion: 'heavy' }, { name: 'dance', path: 'C:/a.fbx' }], hold);
    expect(a).toEqual({ name: 'idle', motion: 'idle', hold: 'two-hand' });
    expect(b).toMatchObject({ motion: 'heavy', hold: 'two-hand' });
    expect(c).toMatchObject({ frames: 8, fps: 12, loop: true });
    expect(() => resolveClips([{ name: 'attack' }], hold)).toThrow(/Built-in motions/);
    expect(() => resolveClips(['idle', 'idle'], hold)).toThrow(/unique/);
    expect(() => resolveClips([{ name: 'idle', adjust: { arm: 3 } }], hold)).toThrow(/adjust/);
  });

  it('rejects unknown pose fields and shares motions of unknown length', () => {
    expect(clipSchema.safeParse({ name: 'x', keys: [{ at: 0, chest: [0, 0, 0] }] }).success).toBe(true);
    expect(clipSchema.safeParse({ name: 'x', keys: [{ at: 0, torso: [0, 0, 0] }] }).success).toBe(false);
    const groups = splitClips([{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], 8);
    expect(sorted(groups.flat())).toEqual(['a', 'b', 'c', 'd']);
    expect(groups).toHaveLength(3);
  });
});
