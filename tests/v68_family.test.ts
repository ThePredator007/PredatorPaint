import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { designSchema, MANNERS, OUTFIT_TYPES } from '../mcp-server/src/characterDesign';
import { SPECIES } from '../mcp-server/src/creatureDesign';
import { deal, type FamilyRecipe, GARMENT_COLORS, makeFamily, MANNER_PACE, SPECIES_COLORS, toHex, toHsl } from '../mcp-server/src/family';
import { together } from '../mcp-server/src/render3d';

const py = (name: string) => readFileSync(`mcp-server/blender/${name}.py`, 'utf8').replace(/\r\n/g, '\n');
const base = designSchema.parse({ outfit: [{ type: 'tunic', color: '#3a4f8a' }, { type: 'pants' }, { type: 'helmet' }] });
const recipe = (more: Partial<FamilyRecipe> = {}): FamilyRecipe => ({ base, items: [], roles: [{ name: 'Guard', count: 12 }], options: [], amount: 0.6, keep: [], seed: 3, ...more });
const looks = (r: FamilyRecipe) => makeFamily(r).map((m) => m.design as any);

describe('v6.8 families', () => {
  it('starts from the same colors and manners as the Blender side', () => {
    const builder = py('character_builder');
    for (const type of OUTFIT_TYPES) if (type !== 'tail') expect(builder).toContain(`"${type}": ("${GARMENT_COLORS[type][0]}", "${GARMENT_COLORS[type][1]}")`);
    const creatures = py('creature_builder');
    for (const s of SPECIES) {
      const [color, belly, accent] = SPECIES_COLORS[s];
      const at = creatures.indexOf(`\n    "${s}": dict(`);
      const block = creatures.slice(at, creatures.indexOf('\n    "', at + 5));
      for (const part of [`color="${color}"`, `belly2="${belly}"`, `accent="${accent}"`]) expect(block).toContain(part);
    }
    const manner = py('manner').split('\nMANNERS = {')[1];
    for (const m of MANNERS) {
      const line = new RegExp(`\\n    "${m}": (.*)`).exec(manner)![1];
      const read = (f: string, none: number) => Number(new RegExp(`"${f}": (-?[\\d.]+)`).exec(line)?.[1] ?? none);
      expect(MANNER_PACE[m]).toEqual([read('tempo', 1), read('energy', 0)]);
    }
  });

  it('gives the same members again, all different, and keeps them when the family grows', () => {
    const twelve = looks(recipe());
    expect(looks(recipe())).toEqual(twelve);
    expect(new Set(twelve.map((d) => JSON.stringify(d))).size).toBe(12);
    expect(looks(recipe({ roles: [{ name: 'Guard', count: 5 }] }))).toEqual(twelve.slice(0, 5));
    expect(looks(recipe({ seed: 4 }))).not.toEqual(twelve);
  });

  it('leaves what is kept alone, without changing the rest', () => {
    const free = looks(recipe());
    const kept = looks(recipe({ keep: ['clothes', 'wear', 'body'] }));
    for (const [i, d] of kept.entries()) {
      expect(d.outfit).toEqual(base.outfit);
      expect(d.height).toBeUndefined();
      expect([d.skin, d.hair, d.nose]).toEqual([free[i].skin, free[i].hair, free[i].nose]);
    }
    const still = looks(recipe({ amount: 0, keep: ['gender'] }));
    for (const d of still) expect(d.skin).toBeUndefined();
  });

  it('never overrides what a role or option sets', () => {
    const family = makeFamily(recipe({
      amount: 1,
      items: [{ slot: 'main-hand', name: 'sword' }],
      roles: [{ name: 'Guard', count: 4 }, { name: 'Captain', count: 1, design: { height: 1.2, hair: { style: 'mohawk', color: '#ff0000' }, wear: [{ type: 'cape', color: '#112233' }], takeOff: ['helmet'] }, items: [{ slot: 'main-hand', name: 'axe' }] }],
      options: [[{ design: { wear: [{ type: 'hood' }] } }, {}]],
    }));
    const captain = family[4];
    expect(captain.name).toBe('Captain');
    expect(captain.design).toMatchObject({ height: 1.2, hair: { style: 'mohawk', color: '#ff0000' } });
    expect((captain.design as any).outfit.find((o: any) => o.type === 'cape').color).toBe('#112233');
    expect((captain.design as any).outfit.some((o: any) => o.type === 'helmet')).toBe(false);
    expect(captain.items.map((x) => x.name)).toEqual(['axe']);
    expect(family.slice(0, 4).filter((m) => (m.design as any).outfit.some((o: any) => o.type === 'hood'))).toHaveLength(2);
    expect(family[0].items.map((x) => x.name)).toEqual(['sword']);
  });

  it('keeps skeletons, orcs and creatures what they are', () => {
    for (const d of looks(recipe({ base: designSchema.parse({ body: 'bones', outfit: [] }), amount: 1 }))) expect([d.hair, d.beard, d.gender]).toEqual([undefined, undefined, undefined]);
    for (const d of looks(recipe({ base: designSchema.parse({ skin: '#6f9a4a', outfit: [] }), amount: 1 }))) {
      expect(toHsl(d.skin)[0]).toBeGreaterThan(55);
      expect(toHsl(d.skin)[0]).toBeLessThan(130);
      expect(d.hair).toBeUndefined();
    }
    const wolves = looks(recipe({ base: { species: 'wolf' } as any, roles: [{ name: 'Wolf', count: 6 }] }));
    expect(new Set(wolves.map((w) => w.color)).size).toBe(6);
    expect(() => makeFamily(recipe({ base: { species: 'wolf' } as any, roles: [{ name: 'Alpha', count: 1, design: { height: 2 } }] }))).toThrow('use creature');
  });

  it('gives beards only to men and deals pools evenly', () => {
    for (const d of looks(recipe({ amount: 1, roles: [{ name: 'A', count: 24 }] }))) if (d.gender === 'feminine') expect(d.beard).toBeUndefined();
    expect([0, 1, 2, 3].map((i) => deal(['a', 'b', 'c', 'd'], 9, 'x', i)).sort()).toEqual(['a', 'b', 'c', 'd']);
    for (const c of ['#3a4f8a', '#ffffff', '#000000', '#c98a62']) expect(toHex(toHsl(c))).toBe(c);
  });

  it('waits for all renders, goes on one by one, and stops everybody when one fails', async () => {
    const log: string[] = [];
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const line = together(2, async () => log.push('begin'));
    const job = (name: string, i: number, ms: number) => wait(ms).then(() => line.inTurn(i, async () => { log.push(`${name} in`); await wait(5); log.push(`${name} out`); }));
    await Promise.all([job('slow', 0, 15), job('fast', 1, 1)]);
    expect(log).toEqual(['begin', 'slow in', 'slow out', 'fast in', 'fast out']);
    let touched = false;
    const broken = together(2, async () => { touched = true; });
    const first = broken.inTurn(0, async () => { touched = true; });
    broken.fail(new Error('no Blender'));
    await expect(first).rejects.toThrow('no Blender');
    expect(touched).toBe(false);
  });
});
