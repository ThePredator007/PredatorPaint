import { z } from 'zod';
import { blendFields, MATERIALS, motionKind } from './characterDesign';

/** Everything mcp-server/blender/creature_builder.py and creature_motions.py understand. Tests keep the lists equal. */
export const SPECIES = [
  'wolf', 'bear', 'boar', 'panther', 'lion', 'horse', 'deer', 'rat', 'lizard', 'raptor', 'chicken', 'dragon', 'spider', 'scorpion', 'beetle', 'crab',
  'snake', 'cobra', 'worm', 'bat', 'crow', 'slime', 'mushroom', 'eyeball', 'ghost',
] as const;

export const CREATURE_MOTIONS = [
  'attack', 'idle', 'walk', 'run', 'bite', 'claw', 'pounce', 'charge', 'headbutt', 'kick-back', 'tail-swipe', 'sting', 'slam', 'roar', 'breath', 'fly', 'jump', 'eat',
  'sleep', 'hurt', 'stunned', 'death',
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const times = (what: string) => z.number().min(0.4).max(2.5).optional().describe(`${what}; 1 = normal for the species`);

const look = {
  size: z.number().min(0.2).max(4).optional().describe('1 = natural size next to a human of height 1 (a wolf reaches the hip, a dragon is taller than a man). Giant spider: 2'),
  color: hex.optional().describe('Fur, scales or slime'),
  bellyColor: hex.optional().describe('Belly, throat, muzzle. Default: matches color'),
  accent: hex.optional().describe('Mane, spikes, stripes, wing skin, mushroom cap. Default: matches color'),
  build: z.enum(['lean', 'normal', 'bulky']).optional(),
  legLength: times('Legs'),
  legPairs: z.number().int().min(2).max(6).optional().describe('Spider, scorpion, beetle, crab'),
  neckLength: times('Neck'),
  bodyLength: times('Trunk, or whole snake'),
  headSize: times('Head'),
  snoutLength: times('Snout or beak'),
  ears: z.enum(['none', 'pointed', 'round', 'big', 'leaf', 'bat']).optional(),
  eyes: z.object({ style: z.enum(['normal', 'angry', 'tired', 'dot', 'glow']).optional(), color: hex.optional(), size: z.number().min(0.5).max(1.8).optional() }).strict(),
  teeth: z.enum(['none', 'fangs', 'tusks']).optional(),
  horns: z.object({ style: z.enum(['none', 'small', 'curved', 'swept', 'ram', 'antlers', 'unicorn', 'rhino']).optional(), color: hex.optional(), size: z.number().min(0.4).max(2.5).optional() }).strict(),
  mane: z.union([z.boolean(), z.enum(['full', 'crest'])]).optional().describe('Four-legged animals: true = wolf ruff, full = lion, crest = horse'),
  spikes: z.enum(['none', 'small', 'large', 'bristle']).optional().describe('Along the back'),
  tail: z
    .object({ style: z.enum(['none', 'bushy', 'thin', 'tuft', 'thick', 'stub', 'hair', 'bare', 'taper', 'spade', 'club', 'fan']).optional(), length: z.number().min(0.3).max(2.5).optional() })
    .strict(),
  wings: z.object({ style: z.enum(['none', 'bat', 'feather']).optional(), color: hex.optional(), size: z.number().min(0.4).max(2).optional() }).strict(),
  pattern: z.enum(['none', 'stripes', 'spots', 'bands', 'rings']).optional().describe('Drawn in accent color'),
  material: z.enum(MATERIALS).optional().describe('What the body is made of: fur, scales, leather, bone, stone (golem beast), steel (machine), crystal, glow (spirit). Default: smooth painted skin'),
  wear: z.number().min(0).max(1).optional().describe('Dirt, stains, rust'),
  seed: z.number().int().optional().describe('Changes random details such as where spots are'),
};
const parts = ['eyes', 'horns', 'tail', 'wings'] as const;
type Part = (typeof parts)[number];
const { eyes, horns, tail, wings } = look;

export const creatureSchema = z
  .object({
    species: z.enum(SPECIES).describe('Body to start from. Everything else changes it: griffin = lion + wings feather, fire wolf = wolf + colors + spikes, unicorn = horse + horns unicorn, hellhound, wyvern...'),
    ...look,
    eyes: eyes.optional(),
    horns: horns.optional(),
    tail: tail.optional(),
    wings: wings.optional(),
  })
  .strict();

export const creaturePatchSchema = z
  .object({
    species: z.enum(SPECIES).optional(),
    ...look,
    eyes: eyes.nullable().optional(),
    horns: horns.nullable().optional(),
    tail: tail.nullable().optional(),
    wings: wings.nullable().optional(),
  })
  .strict();

export type CreatureDesign = z.infer<typeof creatureSchema>;

export function mergeCreature(old: CreatureDesign, patch: z.infer<typeof creaturePatchSchema>): CreatureDesign {
  const next: Record<string, any> = structuredClone(old);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else next[key] = parts.includes(key as Part) ? { ...next[key], ...(value as object) } : value;
  }
  return next as CreatureDesign;
}

// --- Motions ------------------------------------------------------------------------------------

const list = (n: number) => z.array(z.number()).length(n).optional();
const foot = list(3);
const poseFields = {
  body: list(3).describe('Whole body moved [right, forward, up] in leg lengths; crouch = [0,0,-0.3]. Feet stay planted'),
  tilt: list(3).describe('Whole body, degrees [nose down, turn left, roll right]; rearing up = [-35,0,0], on its side = [0,0,85]'),
  chest: list(3).describe('Front half against the back half, same angles'),
  neck: list(3).describe('Same angles; raising the head = negative first number'),
  head: list(3),
  jaw: z.number().optional().describe('Degrees the mouth is open; 45 = wide'),
  tail: list(3).describe('Degrees [up, left, curl up]'),
  sway: list(2).describe('Tail or stalks waving by themselves: [degrees, times per clip]'),
  wings: list(3).describe('[degrees up, degrees back, folded 0..1]'),
  flap: list(2).describe('Wing beats: [degrees, times per clip]'),
  wave: list(2).describe('Snake, worm: sideways waves [degrees, times per clip]'),
  coil: z.number().optional().describe('Snake, worm: degrees rolled up; 0 = stretched out'),
  lift: list(2).describe('Snake, worm: [degrees the front rises, part of the body 0..1]'),
  squash: z.number().min(0.1).max(2).optional().describe('Slime, mushroom: height, the width follows; 0.6 = squashed'),
  gait: list(3).describe('Automatic steps [length, height, times per clip] in leg lengths; walk = [0.6,0.2,1]'),
  gallop: z.number().min(0).max(1).optional().describe('1 = front pair and back pair step together'),
  frontRight: foot.describe('Foot moved [out, forward, up] in leg lengths'),
  frontLeft: foot,
  middleRight: foot,
  middleLeft: foot,
  backRight: foot,
  backLeft: foot,
  claws: list(3).describe('Pincers or ghost arms, degrees [up, inward, open]'),
  loose: z.number().min(0).max(1).optional().describe('1 = feet move with the body: jumping, flying, lying'),
  spin: list(3).describe('Everything around its middle, degrees [forward, left, right]; full turn = 360'),
  grounded: z.number().min(0).max(1).optional().describe('1 = the body drops until it touches the floor'),
};
export const CREATURE_POSE_FIELDS = Object.keys(poseFields);

const clipObject = z
  .object({
    name: z.string().min(1),
    motion: z.enum(CREATURE_MOTIONS).optional().describe('Default: the one called like name. attack = what the species does best'),
    keys: z
      .array(z.object({ at: z.number().min(0).max(1), ease: z.enum(['smooth', 'linear', 'in', 'out', 'in-out', 'snap', 'hold']).optional(), ...poseFields }).strict())
      .min(1)
      .max(24)
      .optional()
      .describe('Your own motion as key poses. Fields left out keep the idle pose'),
    base: z.enum(CREATURE_MOTIONS).optional().describe('keys: start from the first pose of this motion instead of idle'),
    frames: z.number().int().min(1).max(24).optional(),
    seconds: z.number().min(0.1).max(8).optional(),
    speed: z.number().min(0.25).max(4).optional(),
    loop: z.boolean().optional(),
    exaggerate: z.number().min(0.2).max(2).optional().describe('1.3 = bigger poses'),
    adjust: z.record(z.union([z.array(z.number()).min(2).max(3), z.number()])).optional().describe('Added to every pose of a built-in motion'),
    hit: z.number().min(0).max(1).optional(),
    ...blendFields,
  })
  .strict();

export const creatureClipSchema = z.union([z.enum(CREATURE_MOTIONS), clipObject]);
export type CreatureClip = z.infer<typeof clipObject>;

/** Turns the short forms into full clip jobs. Also takes clips written for characters, as edit and preview accept both. */
export function resolveCreatureClips(clips: Array<string | { name: string; [key: string]: any }>): CreatureClip[] {
  const out = clips.map((input): CreatureClip => {
    const { hold: _hold, ...c }: Record<string, any> = typeof input === 'string' ? { name: input, motion: input } : { ...input };
    if (c.path) throw new Error(`Clip ${c.name}: animation files do not fit built creatures. Use motion or keys.`);
    if (c.legs || c.upper || c.trail) throw new Error(`Clip ${c.name}: legs, upper and trail are only for characters with hands.`);
    if (!motionKind(c)) c.motion = c.name;
    for (const m of [c.motion, c.base]) {
      if (m && !(CREATURE_MOTIONS as readonly string[]).includes(m)) throw new Error(`Clip ${c.name}: creatures have no motion ${m}. Motions: ${CREATURE_MOTIONS.join(', ')}`);
    }
    for (const field of [...Object.keys(c.adjust ?? {}), ...(c.keys ?? []).flatMap((k: object) => Object.keys(k).filter((f) => f !== 'at' && f !== 'ease'))]) {
      if (!CREATURE_POSE_FIELDS.includes(field)) throw new Error(`Clip ${c.name}: creatures have no pose field ${field}. Fields: ${CREATURE_POSE_FIELDS.join(', ')}`);
    }
    return c as CreatureClip;
  });
  const names = out.map((c) => c.name);
  if (new Set(names).size !== names.length) throw new Error('Clip names must be unique.');
  return out;
}
