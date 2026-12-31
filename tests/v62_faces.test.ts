import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clipSchema, designSchema, EXPRESSIONS, FACE_FIELDS, faceSchema, HAIR_STYLES, MOTIONS, resolveClips } from '../mcp-server/src/characterDesign';

const py = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8').replace(/\r\n/g, '\n');
const block = (text: string, name: string) => new RegExp(`\\n${name} = [({]([\\s\\S]*?)\\n?[)}]\\n`).exec(text)![1];

describe('v6.2 faces that act', () => {
  it('offers exactly the expressions and values that face.py knows', () => {
    const face = py('face.py');
    expect([...block(face, 'EXPRESSIONS').matchAll(/^ {4}"(\w+)":/gm)].map((m) => m[1]).sort()).toEqual([...EXPRESSIONS].sort());
    expect([...block(face, 'FIELDS').matchAll(/"(\w+)"/g)].map((m) => m[1])).toEqual(FACE_FIELDS);
  });

  it('only plays known expressions in known motions', () => {
    const faces = block(py('motions.py'), 'FACES');
    const motions = [...faces.matchAll(/"([\w-]+)": (?:\[|STRIKE)/g)].map((m) => m[1]);
    expect(motions.length).toBeGreaterThan(20);
    for (const m of motions) expect(MOTIONS as readonly string[]).toContain(m);
    for (const [, e] of faces.matchAll(/\([\d.]+, "(\w+)"\)/g)) expect(EXPRESSIONS as readonly string[]).toContain(e);
  });

  it('builds every hair style it offers', () => {
    const builder = py('character_builder.py');
    for (const style of HAIR_STYLES) expect(builder, style).toContain(`"${style}"`);
    expect(designSchema.safeParse({ hair: { style: 'twintails' } }).success).toBe(true);
  });

  it('accepts expressions on clips and key poses and rejects wrong ones', () => {
    expect(faceSchema.safeParse({ like: 'angry', mouthOpen: 0.6 }).success).toBe(true);
    expect(faceSchema.safeParse('grumpy').success).toBe(false);
    expect(faceSchema.safeParse({ nose: 1 }).success).toBe(false);
    expect(clipSchema.safeParse({ name: 'x', keys: [{ at: 0, face: 'sad' }, { at: 1 }] }).success).toBe(true);
    expect(resolveClips([{ name: 'idle', face: 'sad' }], 'none')[0]).toMatchObject({ motion: 'idle', face: 'sad' });
  });
});
