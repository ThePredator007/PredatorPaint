import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clipSchema, designSchema, MANNER_FIELDS, mannerSchema, MANNERS, mergeDesign } from '../mcp-server/src/characterDesign';

const py = readFileSync('mcp-server/blender/manner.py', 'utf8').replace(/\r\n/g, '\n');
const block = (name: string) => new RegExp(`\\n${name} = \\{([\\s\\S]*?)\\n\\}\\n`).exec(py)![1];

describe('v6.4 manners', () => {
  it('offers exactly the manners and values that manner.py knows', () => {
    expect([...block('MANNERS').matchAll(/^ {4}"(\w+)":/gm)].map((m) => m[1])).toEqual([...MANNERS]);
    expect([...block('FIELDS').matchAll(/"(\w+)":/g)].map((m) => m[1])).toEqual(MANNER_FIELDS);
  });

  it('is part of the character and can differ in one clip', () => {
    expect(designSchema.safeParse({ manner: { like: 'proud', limp: 0.4 } }).success).toBe(true);
    expect(clipSchema.safeParse({ name: 'walk-hurt', motion: 'walk', manner: 'limping' }).success).toBe(true);
    expect(mannerSchema.safeParse('grumpy').success).toBe(false);
    expect(mannerSchema.safeParse({ limp: 3 }).success).toBe(false);
  });

  it('replaces the manner as a whole when a character is edited', () => {
    const old = designSchema.parse({ manner: 'old' });
    expect(mergeDesign(old, { manner: { like: 'proud' } }).manner).toEqual({ like: 'proud' });
    expect(mergeDesign(old, { skin: '#aabbcc' }).manner).toBe('old');
  });
});
