import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { designSchema, HOLDS, holdFor, mergeDesign, MOTIONS, PISTOLS, resolveClips, RIFLES, slotFor } from '../mcp-server/src/characterDesign';
import { makeFamily } from '../mcp-server/src/family';
import { AREAS, COVERS, type Part, partsProblem, SHAPES } from '../mcp-server/src/partsDesign';
import { ITEM_KINDS, itemDesignProblem } from '../mcp-server/src/weaponDesign';
import { isDirectional, moveLayers, presetRecipe, vfxUnit } from '../src/renderer/engine/paintedVfx';

const py = (file: string) => readFileSync(`mcp-server/blender/${file}`, 'utf8').replace(/\r\n/g, '\n');
const words = (text: string) => [...text.matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
const helmet = { type: 'custom' as const, name: 'space helmet', on: 'head' as const, hidesHair: true, color: '#e4e7ec', parts: [{ shape: 'ball' as const, size: [2.5, 2.5, 2.4] }] };

describe('v7.5 own parts and guns', () => {
  it('offers exactly the shapes and body parts that parts.py builds', () => {
    const tuple = (name: string) => words(new RegExp(`\\n${name} = \\((.*)\\)`).exec(py('parts.py'))![1]);
    expect(tuple('SHAPES')).toEqual([...SHAPES]);
    expect(tuple('COVERS')).toEqual([...COVERS]);
    expect(tuple('AREAS')).toEqual([...AREAS]);
  });

  it('knows every gun and carries it by its grip', () => {
    const guns = [...PISTOLS, ...RIFLES];
    const built = [.../\nGUNS = \{\n([\s\S]*?)\n\}\n/.exec(py('weapons.py'))![1].matchAll(/^ {4}"(\w+)": \[/gm)].map((m) => m[1]);
    expect([...built].sort()).toEqual([...guns].sort());
    for (const kind of guns) expect(ITEM_KINDS).toContain(kind);
    const carry = (...kinds: string[]) => holdFor(kinds.map((kind, i) => ({ slot: i ? 'off-hand' : slotFor(kind), kind })));
    expect([carry('rifle'), carry('revolver'), carry('pistol', 'blaster'), carry('pistol', 'shield')]).toEqual(['rifle', 'pistol', 'dual', 'pistol']);
    expect(holdFor([{ slot: 'main-hand', hold: 'two-hand' }])).toBe('two-hand');
    expect(holdFor([{ slot: 'main-hand' }])).toBe('one-hand');
    const holds = /\nHOLDS = \{([\s\S]*?)\n\}\n/.exec(py('motions.py'))![1];
    expect([...holds.matchAll(/^ {4}"([\w-]+)": \(/gm)].map((m) => m[1])).toEqual([...HOLDS]);
    for (const m of ['aim', 'shoot', 'burst', 'reload'] as const) expect(MOTIONS).toContain(m);
    expect(resolveClips(['aim'], 'rifle')[0]).toMatchObject({ motion: 'aim', hold: 'rifle' });
  });

  it('wants a name and parts for an own piece, and only there', () => {
    const ok = (piece: object) => designSchema.safeParse({ outfit: [piece] }).success;
    expect(ok(helmet)).toBe(true);
    expect(ok({ type: 'custom', parts: helmet.parts, on: 'head' })).toBe(false);
    expect(ok({ type: 'custom', name: 'x' })).toBe(false);
    expect(ok({ type: 'boots', parts: helmet.parts })).toBe(false);
    expect(ok({ ...helmet, on: undefined })).toBe(false);
  });

  it('says what is wrong with a part', () => {
    const worn = (p: Partial<Part>) => partsProblem([p as Part], true, 'chest');
    const item = (p: Partial<Part>) => partsProblem([p as Part], false);
    expect(worn({ shape: 'box', size: [1, 1, 1] })).toBeNull();
    expect(worn({ shape: 'box' })).toMatch(/size/);
    expect(worn({ shape: 'cover' })).toMatch(/not chest/);
    expect(worn({ shape: 'cover', on: 'leg', from: 0.6, to: 0.4 })).toMatch(/smaller/);
    expect(worn({ shape: 'ball', on: 'arm', size: [1, 1, 1] })).toMatch(/forearm/);
    expect(worn({ shape: 'box', size: [1, 1, 1], color: 'gem' })).toMatch(/accent/);
    expect(item({ shape: 'cover' })).toMatch(/worn/);
    expect(item({ shape: 'plate', points: [[0, 0], [1, 0]] })).toMatch(/3 points/);
    expect(item({ shape: 'tube', points: [[0, 0, 0], [0, 1, 0]], radius: [1, 1, 1] })).toMatch(/each point/);
    expect(item({ shape: 'tube', points: [[0, 0, 0], [0, 1, 0]], radius: 1 })).toBeNull();
    expect(itemDesignProblem('own', { color: '#ffffff', glow: '#00ffff' })).toBeNull();
    expect(itemDesignProblem('own', { style: 'leaf' })).toMatch(/parts/);
  });

  it('changes and takes off own pieces by name', () => {
    const pack = { ...helmet, name: 'jetpack', on: 'chest' as const, hidesHair: undefined };
    const old = designSchema.parse({ outfit: [helmet, { type: 'boots' }] });
    const next = mergeDesign(old, { wear: [pack, { type: 'custom', name: 'space helmet', color: '#222222' }], takeOff: ['boots'] });
    expect(next.outfit.map((o) => [o.name, o.color])).toEqual([['space helmet', '#222222'], ['jetpack', '#e4e7ec']]);
    expect(next.outfit[0].parts).toEqual(helmet.parts);
    expect(mergeDesign(next, { takeOff: ['space helmet'] }).outfit).toHaveLength(1);
    expect(() => mergeDesign(old, { wear: [{ type: 'custom', name: 'new' }] })).toThrow(/parts/);
    expect(() => mergeDesign(old, { takeOff: ['jetpack'] })).toThrow(/not worn. Worn: space helmet, boots/);
  });

  it('leaves own pieces of a family as they are', () => {
    const design = designSchema.parse({ outfit: [helmet, { type: 'pants', color: '#335577' }] });
    const members = makeFamily({ base: design, items: [], roles: [{ name: 'Trooper', count: 3 }], options: [], seed: 3, amount: 0.8, keep: [] } as unknown as Parameters<typeof makeFamily>[0]);
    for (const m of members) expect((m.design as typeof design).outfit[0]).toEqual(design.outfit[0]);
  });

  it('flashes at the muzzle, in the direction of the shot', () => {
    const flash = presetRecipe('muzzle-flash');
    expect(isDirectional(flash.layers)).toBe(true);
    expect(flash.loop ?? false).toBe(false);
    const unit = vfxUnit(192, 40);
    const [moved] = moveLayers(flash.layers, [unit * 0.5, -unit * 0.1, unit * 0.8], unit);
    expect([moved.forward! - (flash.layers[0].forward ?? 0), moved.side!, moved.up!].map((v) => Math.round(v * 100) / 100)).toEqual([0.5, -0.1, 0.8]);
  });
});
