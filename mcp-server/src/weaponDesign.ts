import { z } from 'zod';
import { MATERIALS } from './characterDesign';

// Kept equal to mcp-server/blender/weapons.py; tests/v67_weapons.test.ts compares them.
const BLADES = ['straight', 'broad', 'leaf', 'curved', 'katana', 'cleaver', 'flame', 'serrated', 'rapier', 'broken'];
const AXES = ['single', 'double', 'bearded', 'crescent'];
const HEADS = ['orb', 'crystal', 'crescent', 'ring', 'claw', 'skull', 'gnarled'];
export const GUARDS = ['cross', 'curved', 'disc', 'basket', 'wings', 'none'] as const;
export const EMBLEMS = ['none', 'boss', 'cross', 'stripe', 'quarters', 'chevron', 'star'] as const;

/** Every built-in item and the styles it comes in. */
export const ITEM_STYLES: Record<string, string[]> = {
  sword: BLADES, greatsword: BLADES, dagger: BLADES, katana: BLADES, rapier: BLADES, scimitar: BLADES, cleaver: BLADES,
  axe: AXES, greataxe: AXES, halberd: AXES, pickaxe: [], mace: ['flanged', 'spiked', 'ball'], hammer: [], warhammer: [], club: ['spiked', 'plain'],
  spear: [], trident: [], scythe: [], staff: HEADS, wand: HEADS, torch: [], bow: ['recurve', 'long', 'bone'], crossbow: [],
  shield: ['round', 'kite', 'heater', 'tower', 'spiked'], book: [], orb: [], lantern: [],
  pistol: [], revolver: [], smg: [], rifle: [], shotgun: [], sniper: [], blaster: [], launcher: [],
};
export const ITEM_KINDS = Object.keys(ITEM_STYLES) as [string, ...string[]];

const SWORDS = ITEM_KINDS.filter((k) => ITEM_STYLES[k] === BLADES);
const ONLY: Record<string, string[]> = {
  guard: SWORDS,
  blade: ['spear', 'halberd'],
  tassel: ['spear'],
  emblem: ['shield'],
  runes: [...SWORDS, 'axe', 'greataxe', 'halberd', 'hammer', 'warhammer', 'spear', 'bow', 'shield'],
};

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use #rrggbb');

export const itemDesignSchema = z
  .object({
    style: z.string().optional().describe(
      `Shape. swords: ${BLADES.join(', ')}; axe, greataxe, halberd: ${AXES.join(', ')}; mace: flanged, spiked, ball; club: spiked, plain; staff, wand: ${HEADS.join(', ')}; bow: recurve, long, bone; shield: round, kite, heater, tower, spiked`
    ),
    length: z.number().min(0.4).max(1.6).optional().describe('1 = usual for the kind'),
    width: z.number().min(0.4).max(2.2).optional().describe('Width of the blade, head or shield, 1 = usual'),
    guard: z.enum(GUARDS).optional().describe('Swords only'),
    blade: z.enum(BLADES as [string, ...string[]]).optional().describe('Point of a spear or halberd'),
    tassel: z.boolean().optional().describe('Spear only, default true'),
    emblem: z.enum(EMBLEMS).optional().describe('Drawing on a shield, in the gem color; default boss'),
    color: color.optional().describe('Blade, head, shield face, bow limbs, book cover. Default: from tier'),
    accent: color.optional().describe('Guard, pommel, bands, rim'),
    handle: color.optional().describe('Grip and shaft'),
    gem: z.union([color, z.literal('none')]).optional(),
    material: z.enum(MATERIALS).optional().describe('Of the blade, head or face, e.g. stone, bone, wood, crystal; default steel'),
    accentMaterial: z.enum(MATERIALS).optional(),
    handleMaterial: z.enum(MATERIALS).optional(),
    wear: z.number().min(0).max(1).optional().describe('0 = new, 1 = rusty and stained'),
    glow: color.optional().describe('Shining cutting edge, gem, flame or bowstring; also colors the trail'),
    runes: color.optional().describe(`Shining signs, on: ${ONLY.runes.join(', ')}`),
  })
  .strict();

/** Tells what is wrong with a design, or null. */
export function itemDesignProblem(kind: string, design: z.infer<typeof itemDesignSchema>): string | null {
  const styles = ITEM_STYLES[kind] ?? [];
  if (design.style && !(kind in ITEM_STYLES)) return 'an item built from parts has no style; its shape comes from the parts.';
  if (design.style && !styles.includes(design.style)) return styles.length ? `${kind} has no style "${design.style}". Styles: ${styles.join(', ')}` : `${kind} has only one style; leave style out.`;
  for (const [field, kinds] of Object.entries(ONLY)) {
    if (field in design && (design as Record<string, unknown>)[field] !== undefined && !kinds.includes(kind)) return `${field} does not apply to ${kind}, only to: ${kinds.join(', ')}`;
  }
  return null;
}
