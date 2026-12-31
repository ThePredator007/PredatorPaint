import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { creatureClipSchema, creatureSchema, CREATURE_MOTIONS, CREATURE_POSE_FIELDS, mergeCreature, resolveCreatureClips, SPECIES } from '../mcp-server/src/creatureDesign';

const py = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8').replace(/\r\n/g, '\n');
const sorted = (list: Iterable<string>) => [...list].sort();

describe('v6.0 creatures from a description', () => {
  it('offers exactly the species, motions and pose fields that the Blender scripts know', () => {
    const species = /\nSPECIES = \{([\s\S]*?)\n\}/.exec(py('creature_builder.py'))![1];
    expect(sorted([...species.matchAll(/^ {4}"(\w+)": dict/gm)].map((m) => m[1]))).toEqual(sorted(SPECIES));
    const names = /\nNAMES = \((.*)\)/.exec(py('creature_motions.py'))![1];
    expect(sorted(['attack', ...[...names.matchAll(/"([\w-]+)"/g)].map((m) => m[1])])).toEqual(sorted(CREATURE_MOTIONS));
    const pose = /\nPOSE = \{([\s\S]*?)\n\}/.exec(py('creature_motions.py'))![1];
    expect(sorted([...pose.matchAll(/"(\w+)":/g)].map((m) => m[1]))).toEqual(sorted(CREATURE_POSE_FIELDS));
  });

  it('accepts only vectors as long as the solver expects', () => {
    const pose = /\nPOSE = \{([\s\S]*?)\n\}/.exec(py('creature_motions.py'))![1];
    for (const [, field, value] of pose.matchAll(/"(\w+)": (\[[^\]]*\]|[\d.]+)/g)) {
      const parsed = JSON.parse(value);
      expect(creatureClipSchema.safeParse({ name: 'x', keys: [{ at: 0, [field]: parsed }] }).success, field).toBe(true);
      if (Array.isArray(parsed)) expect(creatureClipSchema.safeParse({ name: 'x', keys: [{ at: 0, [field]: [...parsed, 0] }] }).success, field).toBe(false);
    }
  });

  it('merges changes and keeps the rest', () => {
    const old = creatureSchema.parse({ species: 'wolf', color: '#112233', wings: { style: 'bat', size: 1.2 }, horns: { style: 'ram' } });
    expect(mergeCreature(old, { wings: { color: '#ff0000' }, horns: null, size: 2 })).toEqual({ species: 'wolf', color: '#112233', size: 2, wings: { style: 'bat', size: 1.2, color: '#ff0000' } });
    expect(old.horns).toEqual({ style: 'ram' });
  });

  it('resolves clips and explains wrong ones', () => {
    expect(resolveCreatureClips(['idle', { name: 'attack' }, { name: 'nap', motion: 'sleep' }])).toEqual([{ name: 'idle', motion: 'idle' }, { name: 'attack', motion: 'attack' }, { name: 'nap', motion: 'sleep' }]);
    expect(() => resolveCreatureClips(['slash'])).toThrow(/no motion slash/);
    expect(() => resolveCreatureClips([{ name: 'x', path: 'C:/a.fbx' }])).toThrow(/animation files/);
    expect(() => resolveCreatureClips([{ name: 'x', keys: [{ at: 0, rightHand: [0, 0, 0] }] }])).toThrow(/rightHand/);
    expect(() => resolveCreatureClips(['idle', 'idle'])).toThrow(/unique/);
  });
});
