import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('v7.3 feet', () => {
  it('gives every foot, boot and armored shoe a flat sole', () => {
    const lines = readFileSync('mcp-server/blender/character_builder.py', 'utf8').split('\n');
    const made = lines.filter((l) => /self\.add\("(Leg|Boot|Sabaton)"/.test(l));
    expect(made).toHaveLength(3);
    for (const line of made) expect(line).toMatch(/floor=-?0\.\d+\)/);
  });
});
