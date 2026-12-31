import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATERIALS } from '../mcp-server/src/characterDesign';
import { SPECIES } from '../mcp-server/src/creatureDesign';

const read = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8').replace(/\r\n/g, '\n');
const detail = read('detail.py');
const words = (text: string) => [...text.matchAll(/"([\w-]+)"/g)].map((m) => m[1]);

describe('v6.9 surface texture', () => {
  it('draws a texture for every material and for skin, hair and hides', () => {
    const own = words(/\nKINDS = \((.*?), \*/.exec(detail)![1]).filter((k) => k !== 'none');
    for (const kind of [...own, ...MATERIALS]) expect(detail, kind).toContain(`    def ${kind}():`);
  });

  it('draws every pattern of the point version', () => {
    const known = words(/\nPATTERNS = \((.*)\)/.exec(read('materials.py'))![1]);
    const drawn = words(/def printed[\s\S]*?else:  # camo/.exec(detail)![0].match(/kind == "[\w-]+"/g)!.join());
    expect([...drawn, 'camo'].sort()).toEqual([...known].sort());
  });

  it('gives scales and fur only to species that exist', () => {
    const builder = read('creature_builder.py');
    for (const list of ['SCALY', 'FURRY']) {
      for (const kind of words(new RegExp(`\\n${list} = \\((.*?)\\)`).exec(builder)![1])) expect(SPECIES as readonly string[]).toContain(kind);
    }
  });

  it('leaves the cel look and exported models plain', () => {
    expect(read('render_sprites.py')).toContain('looks.detailed(look) and not job.get("exportModel")');
    expect(read('looks.py')).toContain('return look == "soft" or LOOKS.get(look, {}).get("detail", False)');
  });
});
