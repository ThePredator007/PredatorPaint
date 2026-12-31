import { z } from 'zod';
import { type CharacterDesign, designPatchSchema, designSchema, mannerSchema, mergeDesign } from './characterDesign';
import { type CreatureDesign, creaturePatchSchema, creatureSchema, mergeCreature } from './creatureDesign';
import { type MachineDesign, machinePatchSchema, mergeMachine } from './machineDesign';

// Colors and manners the Blender side uses when a design leaves them out. tests/v68_family.test.ts compares them.
export const GARMENT_COLORS: Record<string, [string, string]> = {
  shirt: ['#c9bda4', '#8a7a5e'], tunic: ['#3f6b4a', '#c9a24a'], robe: ['#3a3f8a', '#d2a83c'], vest: ['#6b4326', '#3a2416'],
  pants: ['#4a4038', '#2e2822'], shorts: ['#5a4a3a', '#3a2e24'], skirt: ['#7a3040', '#c9a24a'], loincloth: ['#7a5232', '#c9a24a'],
  boots: ['#5a3a24', '#38241a'], shoes: ['#4a3428', '#2e2018'], gloves: ['#5a3a24', '#38241a'], bracers: ['#6b4326', '#c9a24a'],
  belt: ['#4a2e1c', '#d2a83c'], sash: ['#a83232', '#d2a83c'], chestplate: ['#8494a8', '#d2a83c'], chainmail: ['#7d8896', '#5a636e'],
  'leather-armor': ['#6b4326', '#a8763c'], pauldrons: ['#8494a8', '#d2a83c'], greaves: ['#8494a8', '#d2a83c'], gauntlets: ['#8494a8', '#d2a83c'],
  helmet: ['#8494a8', '#d2a83c'], hood: ['#3f4a3a', '#2a3228'], 'wizard-hat': ['#3a3f8a', '#d2a83c'], crown: ['#e0b03a', '#c8324a'],
  headband: ['#a83232', '#a83232'], mask: ['#3a3038', '#3a3038'], cape: ['#a02c34', '#d2a83c'], scarf: ['#a83232', '#7a2024'],
  backpack: ['#7a5232', '#4a2e1c'], quiver: ['#6b4326', '#d8d2c0'], necklace: ['#e0b03a', '#4ac0e0'], apron: ['#cfc4ac', '#8a7a5e'],
  bandolier: ['#4a2e1c', '#c9a24a'], wings: ['#6a2430', '#3a1620'],
};
export const MACHINE_COLORS: Record<string, [string, string]> = {
  own: ['#8a929c', '#4c5056'],
  car: ['#d8433a', '#c6cad1'], truck: ['#3f74b8', '#c4beae'], jeep: ['#6d7a48', '#3a3f30'], motorcycle: ['#e08a1e', '#bcc1c9'],
  tank: ['#6f7a45', '#4c5432'], helicopter: ['#4f6f8c', '#e8c040'], plane: ['#d64a3c', '#cfc9ba'], boat: ['#cfc9bb', '#b83a34'],
  spaceship: ['#bfc5cf', '#2f5fd0'], drone: ['#c6cad2', '#ff8a2a'], turret: ['#8b95a3', '#d8a030'], mech: ['#c8683a', '#c9c2b2'],
  robot: ['#7f93a8', '#e07a30'], 'robot-dog': ['#e8c02c', '#30343c'], 'spider-bot': ['#5b6476', '#d8432e'], 'crawler-bot': ['#e0a030', '#6a7078'],
  'hover-bot': ['#c9cdd6', '#3aa0a8'],
};
export const SPECIES_COLORS: Record<string, [string, string, string]> = {
  wolf: ['#7d8494', '#d9d6cf', '#4a4f5c'], bear: ['#7a5236', '#a87a52', '#4e3322'], boar: ['#6b4a3a', '#8a6650', '#33241e'],
  panther: ['#34323f', '#45424f', '#22202a'], lion: ['#d29a4e', '#ecd2a0', '#8a4a22'], horse: ['#8a5a3a', '#9a6a48', '#2e211c'],
  deer: ['#b07842', '#efe2cc', '#f0e4cc'], rat: ['#6f6660', '#a89c90', '#d89a94'], lizard: ['#5d8a4a', '#cfcf90', '#36583a'],
  raptor: ['#4f8a86', '#dcd6a8', '#28505c'], chicken: ['#f0e8dc', '#fbf6ee', '#d8c8b0'], dragon: ['#b23a34', '#e8c07a', '#6a1f2a'],
  spider: ['#3d3547', '#5a4d66', '#c83a3a'], scorpion: ['#a8642e', '#c98a4a', '#5e2f1c'], beetle: ['#2f5f6e', '#28333c', '#d8a840'],
  crab: ['#d0583a', '#f0c8a0', '#8e2f28'], snake: ['#5c9a48', '#e0dc9a', '#2f5a34'], cobra: ['#8a6a3c', '#ecd8a0', '#3c2a22'],
  worm: ['#c88a7a', '#e8bca4', '#8a4a4a'], bat: ['#5a4468', '#8a6a8e', '#3a2a48'], crow: ['#2e3140', '#3c4052', '#1f212c'],
  slime: ['#58c86a', '#a8f0a0', '#2f8a4c'], mushroom: ['#e8dcc4', '#f4ecdc', '#c8403a'], eyeball: ['#8a4a8e', '#c890b8', '#4e2a5c'],
  ghost: ['#dfe8f4', '#b8c8e4', '#8a9cc8'],
};
/** [tempo, energy] */
export const MANNER_PACE: Record<string, [number, number]> = {
  plain: [1, 0], heavy: [0.8, -0.1], light: [1.15, 0.25], proud: [0.92, 0], swagger: [0.9, 0.15],
  elegant: [0.95, 0], cheerful: [1.1, 0.6], menacing: [0.82, 0], sneaky: [1, -0.2], nervous: [1.15, -0.3],
  tired: [0.72, -0.5], old: [0.68, -0.55], drunk: [0.8, 0.15], limping: [0.8, -0.25],
};

export const ASPECTS = ['body', 'gender', 'skin', 'hair', 'face', 'clothes', 'wear', 'manner'] as const;
export type Aspect = (typeof ASPECTS)[number];
type Item = { slot: string; name: string; [key: string]: unknown };
type AnyDesign = CharacterDesign | CreatureDesign | MachineDesign;

/** One thing a member can get: changes to the look, items or both. */
export type Choice = { design?: z.infer<typeof designPatchSchema>; creature?: z.infer<typeof creaturePatchSchema>; machine?: z.infer<typeof machinePatchSchema>; items?: Item[] };
export type Role = Choice & { name: string; count: number };
export type FamilyRecipe = { base: AnyDesign; items: Item[]; roles: Role[]; options: Choice[][]; amount: number; keep: readonly Aspect[]; seed: number };
export type Member = { number: number; name: string; design: AnyDesign; items: Item[]; traits: string };

// --- Chance ------------------------------------------------------------------------------------
// Every trait has its own series, spread evenly over the members. So member 5 stays the same when the
// family grows, and keeping one aspect does not change the others.

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
const STEPS = [0.6180339887, 0.7548776662, 0.5698402910, 0.8191725134, 0.6710436067, 0.4142135624, 0.7320508076, 0.2360679775];
const spread = (seed: number, trait: string, i: number) => (hash(`${seed}/${trait}`) / 2 ** 32 + i * STEPS[hash(trait) % STEPS.length]) % 1;

/** Deals a pool like cards: everything comes once before anything comes twice. */
export function deal<T>(pool: readonly T[], seed: number, trait: string, i: number): T {
  const round = Math.floor(i / pool.length);
  const order = pool.map((_, k) => k).sort((a, b) => hash(`${seed}/${trait}/${round}/${a}`) - hash(`${seed}/${trait}/${round}/${b}`));
  return pool[order[i % pool.length]];
}

// --- Color ---------------------------------------------------------------------------------------

type Hsl = [number, number, number];
export function toHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
export function toHex([h, s, l]: Hsl): string {
  const f = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;
const shift = (hex: string, hue: number, sat: number, light: number) => {
  const [h, s, l] = toHsl(hex);
  return toHex([h + hue, clamp(s * (1 + sat), 0, 1), clamp(l * (1 + light), 0.04, 0.96)]);
};

const SKINS = ['#e8b593', '#e0a882', '#cf9168', '#b5774e', '#94593a', '#70412a', '#50301f'];
const HAIR = ['#1f1a1a', '#3a2a22', '#4a3020', '#6b4326', '#8a4a24', '#b5602c', '#c89a50', '#e0c080', '#8d8a88', '#d4d0cc'];
const EYES = ['#5a3a22', '#3f6a3a', '#3a6a9a', '#6a7a86', '#8a6a2a', '#2e221c'];
const DYES = ['#8a3a34', '#a8683a', '#b8923e', '#6a7a3a', '#3f6b4a', '#3a7a78', '#3f5f8a', '#4a4a82', '#6e4676', '#94506a', '#8a7a5e', '#5a6068'];
const BUILDS = ['slim', 'average', 'athletic', 'heavy', 'brute'] as const;
const HAIRCUTS = {
  feminine: ['long', 'bob', 'ponytail', 'bun', 'braids', 'curly', 'twintails', 'short'],
  masculine: ['short', 'messy', 'slicked', 'undercut', 'curly', 'monk', 'spiky', 'none', 'topknot'],
  neutral: ['short', 'messy', 'bob', 'ponytail', 'curly', 'undercut'],
} as const;
const BEARDS = ['none', 'short', 'none', 'stubble', 'full', 'none', 'mustache', 'goatee', 'long'] as const;
const HARD = ['chestplate', 'chainmail', 'greaves', 'gauntlets', 'helmet', 'pauldrons', 'crown', 'necklace'];
const HIDE = ['boots', 'shoes', 'gloves', 'belt', 'bracers', 'bandolier', 'quiver', 'backpack', 'leather-armor', 'vest', 'loincloth'];

const isHumanSkin = (hex: string) => {
  const [h, s, l] = toHsl(hex);
  return h >= 8 && h <= 42 && s > 0.2 && l > 0.14;
};

// --- Variation -----------------------------------------------------------------------------------

/** Fields a role or option sets on purpose; chance leaves them alone. */
function fixedBy(patches: Array<Record<string, any>>): Set<string> {
  const fixed = new Set<string>();
  for (const patch of patches) {
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'wear' && Array.isArray(value)) for (const piece of value) for (const f of Object.keys(piece)) fixed.add(`${piece.type}.${f}`);
      else if (key === 'outfit') for (const piece of value) for (const f of Object.keys(piece)) fixed.add(`${piece.type}.${f}`);
      else if (value && typeof value === 'object' && key !== 'manner') for (const f of Object.keys(value)) fixed.add(`${key}.${f}`);
      else fixed.add(key);
    }
  }
  return fixed;
}

function varyCharacter(design: CharacterDesign, i: number, { amount, keep, seed }: Pick<FamilyRecipe, 'amount' | 'keep' | 'seed'>, fixed: Set<string>): CharacterDesign {
  const d: Record<string, any> = structuredClone(design);
  const u = (trait: string) => spread(seed, trait, i);
  const pm = (trait: string) => u(trait) * 2 - 1;
  const may = (aspect: Aspect, ...fields: string[]) => amount > 0 && !keep.includes(aspect) && !fields.some((f) => fixed.has(f));
  /** Happens to more members the higher the amount; at 0.7 to everyone. */
  const changes = (trait: string) => u(`${trait}?`) < amount / 0.7;
  const bones = d.body === 'bones';
  const skin = d.skin ?? '#e0a882';
  const human = !bones && isHumanSkin(skin);

  d.seed = (design.seed ?? 1) + 101 * (i + 1);
  if (human && design.gender === undefined && may('gender', 'gender')) d.gender = deal(['feminine', 'masculine'], seed, 'gender', i);

  if (may('body', 'height')) d.height = round(clamp((d.height ?? 1) * (1 + pm('height') * 0.16 * amount), 0.3, 3));
  if (may('body', 'build') && changes('build')) {
    const at = BUILDS.indexOf(d.build ?? 'average');
    d.build = deal(BUILDS.slice(Math.max(0, at - (amount > 0.8 ? 2 : 1)), at + (amount > 0.8 ? 3 : 2)), seed, 'build', i);
  }
  if (may('body', 'legLength')) d.legLength = round(clamp((d.legLength ?? 1) * (1 + pm('legs') * 0.1 * amount), 0.6, 1.3));
  if (may('body', 'armLength')) d.armLength = round(clamp((d.armLength ?? 1) * (1 + pm('arms') * 0.08 * amount), 0.7, 1.5));

  let tone = SKINS.findIndex((s) => toHsl(s)[2] <= toHsl(skin)[2] + 0.02);
  if (tone < 0) tone = SKINS.length - 1;
  if (may('skin', 'skin')) {
    if (human) {
      const reach = Math.round(amount * 6);
      const pool = SKINS.slice(Math.max(0, tone - reach), tone + reach + 1);
      const pick = deal(pool, seed, 'skin', i);
      if (reach) [d.skin, tone] = [pick, SKINS.indexOf(pick)];
    } else d.skin = shift(bones ? (d.skin ?? '#e6dcc0') : skin, pm('skin') * (bones ? 6 : 28) * amount, pm('skin-s') * 0.3 * amount, pm('skin-l') * 0.3 * amount);
  }

  if (!bones && (d.hair ? d.hair.style && d.hair.style !== 'none' : human) && !keep.includes('hair')) {
    const old = d.hair?.color ?? '#4a3020';
    const [h, s] = toHsl(old);
    d.hair = { ...d.hair };
    if (may('hair', 'hair.style') && (!design.hair || changes('haircut'))) {
      const kind = (d.gender ?? 'neutral') as keyof typeof HAIRCUTS;
      d.hair.style = deal(HAIRCUTS[kind], seed, `haircut-${kind}`, Math.floor(i / (design.gender === undefined && d.gender ? 2 : 1)));
    }
    if (may('hair', 'hair.color')) {
      if ((h >= 10 && h <= 50) || s < 0.15) {
        if (changes('hair-color')) d.hair.color = deal(tone >= 5 ? [HAIR[0], HAIR[1], HAIR[0], HAIR[2], HAIR[8]] : HAIR, seed, 'hair-color', i);
      } else d.hair.color = shift(old, pm('hair-color') * 60 * amount, 0, pm('hair-light') * 0.4 * amount);
    }
    if (d.gender === 'feminine' && !fixed.has('beard.style')) delete d.beard;
    else if (may('hair', 'beard.style') && (design.beard || human) && changes('beard')) {
      const has = design.beard?.style && design.beard.style !== 'none';
      d.beard = { ...d.beard, style: deal(has ? BEARDS.filter((b) => b !== 'none') : BEARDS, seed, 'beard', Math.floor(i / (design.gender === undefined && d.gender ? 2 : 1))) };
    }
    if (d.beard && !fixed.has('beard.color') && (!design.beard?.color || design.beard.color === design.hair?.color)) {
      if (d.hair.color) d.beard.color = d.hair.color;
    }
  }

  if (!bones && may('face', 'nose') && changes('nose')) d.nose = deal(['small', 'normal', 'big', 'hook', 'normal'], seed, 'nose', i);
  if (may('face', 'eyes.size') && !bones) d.eyes = { ...d.eyes, size: round(clamp((d.eyes?.size ?? 1) * (1 + pm('eye-size') * 0.3 * amount), 0.5, 1.8)) };
  if (may('face', 'eyes.color') && human && d.eyes?.style !== 'glow' && changes('eye-color')) d.eyes = { ...d.eyes, color: deal(EYES, seed, 'eye-color', i) };

  const dirt = u('wear') * 0.45 * amount;
  d.outfit = d.outfit.map((old: Record<string, any>, k: number) => {
    const piece = { ...old };
    if (piece.type === 'custom') return piece; // belongs to the uniform
    const free = (field: string) => !fixed.has(`${piece.type}.${field}`);
    const [color, accent] = GARMENT_COLORS[piece.type];
    if (may('clothes') && free('color') && piece.type !== 'tail') {
      const hard = piece.material ? ['steel', 'chain'].includes(piece.material) : HARD.includes(piece.type);
      const hide = piece.material ? ['leather', 'fur', 'wood', 'bone'].includes(piece.material) : HIDE.includes(piece.type);
      const from = piece.color ?? color;
      const [, s] = toHsl(from);
      const t = `${piece.type}-${d.outfit.findIndex((o: any) => o.type === piece.type) === k ? '' : k}`;
      const light = pm(`${t}-l`);
      if (hard) piece.color = shift(from, 0, 0, light * 0.2 * amount);
      else if (hide || s < 0.25) piece.color = shift(from, pm(t) * 24 * amount, 0, light * 0.5 * amount);
      else if (amount >= 0.7) {
        const [h, ds, l] = toHsl(deal(DYES, seed, t, i));
        const [, , own] = toHsl(from);
        piece.color = toHex([h, ds, clamp(l + (own - l) * 0.4 + light * 0.05, 0.12, 0.85)]);
      } else piece.color = shift(from, pm(t) * 110 * amount, pm(`${t}-s`) * 0.4 * amount, light * 0.36 * amount);
      if (old.accent && old.accent === old.color) piece.accent = piece.color;
      else if (!hard && free('accent') && amount >= 0.4 && piece.type !== 'wings') piece.accent = shift(old.accent ?? accent, pm(`${t}-a`) * 40 * amount, pm(`${t}-as`) * 0.6 * amount, pm(`${t}-al`) * 0.4 * amount);
    }
    if (may('clothes') && ['tunic', 'robe', 'skirt', 'cape'].includes(piece.type) && free('length')) piece.length = round(clamp((piece.length ?? 1) * (1 + pm(`${piece.type}-length`) * 0.24 * amount), 0.2, 2));
    if (may('clothes') && ['tunic', 'shirt'].includes(piece.type) && free('sleeves') && changes(`${piece.type}-sleeves`)) piece.sleeves = deal(['short', 'long'], seed, `${piece.type}-sleeves`, i);
    if (may('wear') && free('wear') && (piece.wear !== undefined || dirt > 0.08)) piece.wear = round(clamp((piece.wear ?? 0) + (piece.wear === undefined ? dirt : pm('wear') * 0.4 * amount), 0, 1));
    return piece;
  });

  if (may('manner', 'manner')) {
    const manner = typeof d.manner === 'string' ? { like: d.manner } : { ...d.manner };
    const [tempo, energy] = MANNER_PACE[manner.like ?? 'plain'];
    manner.tempo = round(clamp((manner.tempo ?? tempo) * (1 + pm('tempo') * 0.24 * amount), 0.5, 1.6));
    manner.energy = round(clamp((manner.energy ?? energy) + pm('energy') * 0.5 * amount, -1, 1));
    d.manner = mannerSchema.parse(manner);
  }
  return designSchema.parse(d);
}

function varyCreature(design: CreatureDesign, i: number, { amount, keep, seed }: Pick<FamilyRecipe, 'amount' | 'keep' | 'seed'>, fixed: Set<string>): CreatureDesign {
  const d: Record<string, any> = structuredClone(design);
  const pm = (trait: string) => spread(seed, trait, i) * 2 - 1;
  const may = (aspect: Aspect, field: string) => amount > 0 && !keep.includes(aspect) && !fixed.has(field);
  d.seed = (design.seed ?? 1) + 101 * (i + 1);
  if (may('body', 'size')) d.size = round(clamp((d.size ?? 1) * (1 + pm('height') * 0.36 * amount), 0.2, 4));
  for (const [field, reach] of [['legLength', 0.2], ['bodyLength', 0.2], ['neckLength', 0.2], ['headSize', 0.24], ['snoutLength', 0.3]] as const) {
    if (may('body', field)) d[field] = round(clamp((d[field] ?? 1) * (1 + pm(field) * reach * amount), 0.4, 2.5));
  }
  if (may('body', 'build') && spread(seed, 'build?', i) < amount / 0.7) d.build = deal(['lean', 'normal', 'bulky'], seed, 'build', i);
  const [color, belly, accent] = SPECIES_COLORS[d.species];
  const turn = [pm('skin') * (toHsl(d.color ?? color)[1] < 0.2 ? 20 : 60) * amount, pm('skin-s') * 0.5 * amount, pm('skin-l') * 0.6 * amount] as const;
  if (may('skin', 'color')) {
    // The three belong together, so they move together; colors that follow from color keep doing so.
    const own = design.color !== undefined;
    d.color = shift(design.color ?? color, ...turn);
    if (!fixed.has('bellyColor') && (design.bellyColor || !own)) d.bellyColor = shift(design.bellyColor ?? belly, turn[0], turn[1], turn[2] * 0.4);
    if (!fixed.has('accent') && (design.accent || !own)) d.accent = shift(design.accent ?? accent, ...turn);
  }
  if (may('wear', 'wear') && design.wear !== undefined) d.wear = round(clamp(design.wear + pm('wear') * 0.4 * amount, 0, 1));
  return creatureSchema.parse(d);
}

/** Machines of one kind differ in paint, wear and a little in size. */
function varyMachine(design: MachineDesign, i: number, { amount, keep, seed }: Pick<FamilyRecipe, 'amount' | 'keep' | 'seed'>, fixed: Set<string>): MachineDesign {
  const d = structuredClone(design);
  const pm = (trait: string) => spread(seed, trait, i) * 2 - 1;
  const may = (aspect: Aspect, field: string) => amount > 0 && !keep.includes(aspect) && !fixed.has(field);
  if (may('body', 'size')) d.size = round(clamp((d.size ?? 1) * (1 + pm('height') * 0.12 * amount), 0.2, 3));
  const [color, accent] = MACHINE_COLORS[d.machine];
  if (may('skin', 'color')) {
    const turn = [pm('skin') * 180 * amount, pm('skin-s') * 0.4 * amount, pm('skin-l') * 0.4 * amount] as const;
    d.color = shift(design.color ?? color, ...turn);
    if (design.accent || !design.color) d.accent = fixed.has('accent') ? design.accent : design.accent ?? accent;
  }
  if (may('wear', 'wear') && design.wear !== undefined) d.wear = round(clamp(design.wear + pm('wear') * 0.4 * amount, 0, 1));
  return d;
}

function describe(d: Record<string, any>, items: Item[]): string {
  const words = 'machine' in d
    ? [d.machine, `size ${d.size ?? 1}`, d.color, d.gun]
    : 'species' in d
    ? [d.species, `size ${d.size ?? 1}`, d.build, d.color]
    : [d.gender, d.build, d.height !== undefined && `height ${d.height}`, d.hair?.style && `${d.hair.style} hair`, d.beard?.style && d.beard.style !== 'none' && `${d.beard.style} beard`, d.outfit.map((o: any) => o.name ?? o.type).join('+')];
  return [...words, ...items.map((x) => x.name)].filter(Boolean).join(', ');
}

/** The whole family. The same recipe and seed always give the same members. */
export function makeFamily(recipe: FamilyRecipe): Member[] {
  const { base, roles, options, seed } = recipe;
  const kind = 'machine' in base ? 'machine' : 'species' in base ? 'creature' : 'design';
  const wrong = (['design', 'creature', 'machine'] as const).filter((k) => k !== kind);
  const members: Member[] = [];
  for (const role of roles) {
    for (let n = 1; n <= role.count; n++) {
      const i = members.length;
      const choices = [role as Choice, ...options.map((group, g) => deal(group, seed, `option${g}`, i))];
      const other = wrong.find((k) => choices.some((c) => c[k]));
      if (other) throw new Error(`This family is made of ${kind === 'design' ? 'characters' : `${kind}s`}: use ${kind} instead of ${other} in roles and options.`);
      const patches = choices.map((c) => c[kind] as Record<string, any> | undefined).filter((p) => p !== undefined);
      let design = base;
      for (const patch of patches) design = kind === 'machine' ? mergeMachine(design as MachineDesign, patch) : kind === 'creature' ? mergeCreature(design as CreatureDesign, patch) : mergeDesign(design as CharacterDesign, patch);
      const items = new Map(recipe.items.map((x) => [x.slot, x]));
      for (const c of choices) for (const x of c.items ?? []) items.set(x.slot, x);
      const fixed = fixedBy(patches);
      design = kind === 'machine' ? varyMachine(design as MachineDesign, i, recipe, fixed) : kind === 'creature' ? varyCreature(design as CreatureDesign, i, recipe, fixed) : varyCharacter(design as CharacterDesign, i, recipe, fixed);
      const worn = [...items.values()];
      members.push({ number: i + 1, name: role.count > 1 ? `${role.name} ${n}` : role.name, design, items: worn, traits: describe(design, worn) });
    }
  }
  return members;
}
