import { z } from 'zod';
import { AREAS, partSchema, partsProblem } from './partsDesign';

/** Everything mcp-server/blender/character_builder.py and motions.py understand. Tests keep the lists equal. */
export const MOTIONS = [
  'idle', 'combat-idle', 'walk', 'sneak', 'run', 'sprint', 'slash', 'backslash', 'heavy', 'thrust', 'spin', 'punch', 'kick', 'shoot', 'cast',
  'channel', 'block', 'hurt', 'death', 'death-forward', 'roll', 'dash', 'jump', 'victory', 'wave', 'drink', 'interact', 'throw', 'sit', 'talk', 'stunned',
  'aim', 'burst', 'reload',
] as const;

export const OUTFIT_TYPES = [
  'shirt', 'tunic', 'robe', 'vest', 'pants', 'shorts', 'skirt', 'loincloth', 'boots', 'shoes', 'gloves', 'bracers', 'belt', 'sash', 'chestplate', 'chainmail',
  'leather-armor', 'pauldrons', 'greaves', 'gauntlets', 'helmet', 'hood', 'wizard-hat', 'crown', 'headband', 'mask', 'cape', 'scarf', 'backpack', 'quiver',
  'necklace', 'apron', 'bandolier', 'tail', 'wings',
] as const;

export const HAIR_STYLES = [
  'none', 'short', 'messy', 'spiky', 'undercut', 'slicked', 'mohawk', 'curly', 'afro', 'long', 'bob', 'ponytail', 'twintails', 'bun', 'topknot', 'braids', 'monk',
] as const;

/** Everything mcp-server/blender/face.py understands. */
export const EXPRESSIONS = [
  'neutral', 'happy', 'laugh', 'angry', 'shout', 'effort', 'determined', 'sad', 'surprised', 'afraid', 'pain', 'sleepy', 'closed', 'dizzy', 'dead',
] as const;

const both = (text: string) => z.number().min(-1).max(1).optional().describe(text);
const faceFields = {
  browLift: z.number().min(-1).max(1.2).optional().describe('+ up, - down'),
  browAngle: both('+ angry, - worried'),
  eyeOpen: z.number().min(0).max(1.5).optional().describe('0 closed, 1 normal, 1.5 wide'),
  squint: z.number().min(0).max(1).optional().describe('Lower lids up: smiling or aiming eyes'),
  lookSide: both('+ to the character\'s right'),
  lookUp: both('- looks down'),
  mouthOpen: z.number().min(0).max(1).optional(),
  smile: both('- pulls the corners down'),
  mouthWide: both('- makes it round'),
};
export const FACE_FIELDS = Object.keys(faceFields);
export const faceSchema = z.union([z.enum(EXPRESSIONS), z.object({ like: z.enum(EXPRESSIONS).optional().describe('Expression to start from'), ...faceFields }).strict()]);

/** Everything mcp-server/blender/manner.py understands. */
export const MANNERS = [
  'plain', 'heavy', 'light', 'proud', 'swagger', 'elegant', 'cheerful', 'menacing', 'sneaky', 'nervous', 'tired', 'old', 'drunk', 'limping',
] as const;
const part = (text: string) => z.number().min(0).max(1).optional().describe(text);
const mannerFields = {
  energy: both('Bigger or smaller movements and steps'),
  tempo: z.number().min(0.5).max(1.6).optional().describe('1.2 = quicker, 0.8 = slower'),
  weight: both('+ sinks and leans with every step, - springs'),
  posture: both('+ chest out, - hunched'),
  stance: both('+ feet wide apart, - close together'),
  arms: both('+ held away from the body, - drawn up in front of the belly'),
  swagger: part('Rolling shoulders'),
  sway: part('Swinging hips'),
  breath: part('Heavy breathing while standing'),
  restless: part('Looks around'),
  unsteady: part('Staggers'),
  limp: both('+ bad right leg, - bad left leg'),
};
export const MANNER_FIELDS = Object.keys(mannerFields);
export const mannerSchema = z.union([z.enum(MANNERS), z.object({ like: z.enum(MANNERS).optional().describe('Manner to start from'), ...mannerFields }).strict()]);

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Everything mcp-server/blender/materials.py understands. Tests keep the lists equal. */
export const MATERIALS = [
  'cloth', 'linen', 'wool', 'silk', 'velvet', 'leather', 'fur', 'steel', 'chain', 'scales', 'wood', 'bone', 'stone', 'crystal', 'glow', 'plastic', 'glass',
] as const;
export const PATTERNS = ['stripes', 'vertical-stripes', 'checks', 'plaid', 'diamonds', 'dots', 'zigzag', 'camo'] as const;
const wearLevel = z.number().min(0).max(1);

const outfitItem = z
  .object({
    type: z.enum([...OUTFIT_TYPES, 'custom']).describe('custom = your own piece built from parts, for everything the list lacks: space suits, jackets, caps, headphones, jetpacks, robot bodies'),
    name: z.string().min(1).optional().describe('custom: needed, tells own pieces apart'),
    on: z.enum(AREAS).optional().describe('custom: body part for all parts that do not say their own'),
    parts: z.array(partSchema(MATERIALS)).min(1).max(60).optional().describe('custom: simple shapes. A suit = covers on body, arm, leg, hand and foot'),
    hidesHair: z.boolean().optional().describe('custom: for closed helmets'),
    color: hex.optional(),
    accent: hex.optional().describe('Trim, straps, buckles'),
    style: z
      .string()
      .optional()
      .describe('helmet: open, horned, winged, full, great. pauldrons: plain, spiked, fur. chestplate: emblem. pants: baggy, striped. wings: bat, feather'),
    size: z.number().min(0.3).max(3).optional().describe('pauldrons, tail, wings'),
    length: z.number().min(0.2).max(2).optional().describe('tunic, robe, skirt, loincloth, cape; 1 = normal'),
    sleeves: z.enum(['none', 'short', 'long', 'wide']).optional().describe('shirt, tunic, robe, vest, chainmail'),
    height: z.number().min(0.5).max(0.95).optional().describe('boots: where the shaft ends, 0.5 = knee, 0.95 = ankle'),
    pouches: z.boolean().optional().describe('belt'),
    tassets: z.boolean().optional().describe('chestplate: plates over the hips, default true'),
    fur: z.union([z.boolean(), hex]).optional().describe('cape: fur collar'),
    material: z.enum(MATERIALS).optional().describe('What it is made of; color stays free (gold = steel + #d9a429). Armor is steel and boots, belts, gloves are leather by default, the rest cloth'),
    accentMaterial: z.enum(MATERIALS).optional().describe('Material of the trim. "glow" makes shining runes and hems'),
    pattern: z
      .union([z.enum(PATTERNS), z.object({ type: z.enum(PATTERNS), color: hex.optional().describe('Default accent'), size: z.number().min(0.6).max(3).optional() }).strict()])
      .optional()
      .describe('Printed on the main color'),
    wear: wearLevel.optional().describe('0 = new, 0.3 = used, 1 = ruined: rust, stains, mud, rubbed edges; from 0.45 hems are torn'),
  })
  .strict();

/** Own pieces need a name and parts, others have none. */
function pieceProblem(piece: z.infer<typeof outfitItem>): string | null {
  if (piece.type !== 'custom') {
    const extra = (['name', 'on', 'parts', 'hidesHair'] as const).filter((f) => piece[f] !== undefined);
    return extra.length ? `${extra.join(', ')} is only for type custom` : null;
  }
  if (!piece.name || !piece.parts) return 'type custom needs name and parts';
  const problem = partsProblem(piece.parts, true, piece.on);
  return problem && `${piece.name}, ${problem}`;
}
function wholePiece(piece: z.infer<typeof outfitItem>, ctx: z.RefinementCtx) {
  const message = pieceProblem(piece);
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
}
/** What a piece is called when it is changed or taken off. */
const pieceKey = (piece: { type: string; name?: string }) => (piece.type === 'custom' ? piece.name : piece.type);

/** Kept equal to FIGURES, HEAD_SHAPES and EYE_SHAPES of character_builder.py. */
export const FIGURES = ['v-shape', 'barrel', 'pear', 'block', 'lanky', 'gaunt', 'hourglass', 'hulking'] as const;
export const HEAD_SHAPES = ['round', 'square', 'long', 'heart', 'gaunt', 'brutish'] as const;
export const EYE_SHAPES = ['round', 'narrow', 'slanted', 'droopy', 'tall'] as const;
const factor = (min: number, max: number, text?: string) => (text ? z.number().min(min).max(max).optional().describe(text) : z.number().min(min).max(max).optional());
const figureFields = {
  shoulders: factor(0.6, 1.6, 'Width; 1 = normal, like the next ones'),
  chest: factor(0.6, 1.6),
  waist: factor(0.5, 1.7),
  hips: factor(0.6, 1.6),
  arms: factor(0.5, 1.8, 'Thickness'),
  legs: factor(0.5, 1.6, 'Thickness'),
  hands: factor(0.7, 1.8),
  feet: factor(0.7, 1.6),
  neck: factor(0.2, 2, 'Length; 0.3 = head between the shoulders'),
  belly: factor(0, 1.5, 'Amount, 0 = flat'),
  muscle: factor(0, 1, 'Amount'),
  hunch: factor(0, 1, 'Head in front of the shoulders, round back'),
};
export const FIGURE_FIELDS = Object.keys(figureFields);
const headFields = {
  width: factor(0.75, 1.25),
  jaw: factor(0.6, 1.5),
  chin: factor(0, 1, 'Amount'),
  cheeks: factor(-1, 1, '+ full, - hollow'),
  brow: factor(0, 1, 'Heavy brow ridge'),
};
export const HEAD_FIELDS = Object.keys(headFields);

const look = {
  figure: z
    .union([z.enum(FIGURES), z.object({ like: z.enum(FIGURES).optional().describe('Figure to start from'), ...figureFields }).strict()])
    .optional()
    .describe('Body type: gives the silhouette. Characters without one all share one mould, so give every important character its own figure and headShape. hulking = huge arms and shoulders, short legs; lanky and gaunt = long and thin'),
  headShape: z
    .union([z.enum(HEAD_SHAPES), z.object({ like: z.enum(HEAD_SHAPES).optional(), ...headFields }).strict()])
    .optional()
    .describe('Shape of skull, jaw and chin'),
  build: z.enum(['slim', 'average', 'athletic', 'heavy', 'brute']).optional().describe('Default average'),
  proportions: z.enum(['realistic', 'stylized', 'chunky', 'chibi']).optional().describe('Head size and limb thickness. chunky (default) reads best at game size. Keep it equal for a whole cast'),
  headSize: z.number().min(0.12).max(0.45).optional().describe('Exact head height as a part of body height, instead of proportions'),
  gender: z.enum(['neutral', 'feminine', 'masculine']).optional(),
  height: z.number().min(0.3).max(3).optional().describe('Compared with a normal human: goblin 0.7, dwarf 0.75, ogre 1.5. Drawn at the same pixels per unit'),
  legLength: z.number().min(0.6).max(1.3).optional().describe('1 = normal; dwarf 0.8'),
  armLength: z.number().min(0.7).max(1.5).optional().describe('1 = normal; orc or ape 1.2'),
  body: z.enum(['flesh', 'bones']).optional().describe('bones = skeleton'),
  skin: hex.optional().describe('Skin or bone color; any color works for orcs, demons, undead'),
  eyes: z
    .object({
      style: z.enum(['normal', 'angry', 'tired', 'dot', 'glow', 'patch']).optional(),
      shape: z.enum(EYE_SHAPES).optional().describe('Outline of the eye, works with every style'),
      color: hex.optional(),
      size: z.number().min(0.5).max(1.8).optional(),
      brows: z.boolean().optional(),
      browColor: hex.optional(),
    })
    .strict(),
  nose: z.enum(['none', 'small', 'normal', 'big', 'hook']).optional(),
  mouth: z.enum(['none', 'neutral', 'smile', 'grin', 'frown', 'fangs', 'tusks']).optional(),
  ears: z.enum(['none', 'round', 'pointed', 'long']).optional(),
  horns: z.object({ style: z.enum(['small', 'curved', 'ram']).optional(), color: hex.optional(), size: z.number().min(0.4).max(2.5).optional() }).strict(),
  hair: z
    .object({
      style: z.enum(HAIR_STYLES).optional(),
      color: hex.optional(),
      accent: hex.optional().describe('Hair ties'),
    })
    .strict(),
  beard: z.object({ style: z.enum(['none', 'stubble', 'short', 'full', 'long', 'braided', 'goatee', 'mustache']).optional(), color: hex.optional() }).strict(),
  facePaint: z.object({ style: z.enum(['stripes', 'mask', 'scar']).optional(), color: hex.optional() }).strict(),
  manner: mannerSchema.optional().describe('How the character carries itself in every written motion, by name or as values ({ like: "proud", limp: 0.4 }). Gives a cast different walks from the same clips; attacks keep their aim'),
  seed: z.number().int().optional().describe('Changes random details such as hair spikes'),
};

export const designSchema = z
  .object({
    ...look,
    eyes: look.eyes.optional(),
    horns: look.horns.optional(),
    hair: look.hair.optional(),
    beard: look.beard.optional(),
    facePaint: look.facePaint.optional(),
    outfit: z.array(outfitItem.superRefine(wholePiece)).max(20).default([]).describe('Clothes and armor, inside to outside. Colors are free'),
  })
  .strict();

export const designPatchSchema = z
  .object({
    ...look,
    eyes: look.eyes.nullable().optional(),
    horns: look.horns.nullable().optional(),
    hair: look.hair.nullable().optional(),
    beard: look.beard.nullable().optional(),
    facePaint: look.facePaint.nullable().optional(),
    outfit: z.array(outfitItem.superRefine(wholePiece)).max(20).optional().describe('Replaces the whole outfit'),
    wear: z.array(outfitItem).max(20).optional().describe('Adds pieces; a type already worn (custom: the same name) is changed, keeping fields you leave out'),
    takeOff: z.array(z.string()).optional().describe('Types, or names of custom pieces'),
  })
  .strict();

export type CharacterDesign = z.infer<typeof designSchema>;
export type DesignPatch = z.infer<typeof designPatchSchema>;

export function mergeDesign(old: CharacterDesign, patch: DesignPatch): CharacterDesign {
  const { wear = [], takeOff = [], ...rest } = patch;
  const next: Record<string, any> = structuredClone(old);
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else next[key] = typeof value === 'object' && !Array.isArray(value) && key !== 'manner' ? { ...(typeof next[key] === 'string' ? { like: next[key] } : next[key]), ...value } : value;
  }
  next.outfit ??= [];
  for (const type of takeOff) {
    if (!next.outfit.some((o: any) => pieceKey(o) === type)) throw new Error(`takeOff: ${type} is not worn. Worn: ${next.outfit.map(pieceKey).join(', ') || 'nothing'}`);
    next.outfit = next.outfit.filter((o: any) => pieceKey(o) !== type);
  }
  for (const piece of wear) {
    const at = next.outfit.findIndex((o: any) => o.type === piece.type && pieceKey(o) === pieceKey(piece));
    const whole = at < 0 ? piece : { ...next.outfit[at], ...piece };
    const problem = pieceProblem(whole);
    if (problem) throw new Error(problem);
    if (at < 0) next.outfit.push(whole);
    else next.outfit[at] = whole;
  }
  return next as CharacterDesign;
}

// --- Motions ------------------------------------------------------------------------------------

const vec = z.array(z.number()).length(3);
const poseFields = {
  body: vec.optional().describe('Hips moved [right, forward, up] in leg lengths; crouch = [0,0,-0.3]. Feet stay planted and knees bend'),
  hips: vec.optional().describe('Degrees [lean forward, turn left, tilt right]'),
  chest: vec.optional().describe('Degrees [lean forward, turn left, tilt right] against the character, not the hips. Wind-ups for the right hand turn right: negative'),
  head: vec.optional().describe('Degrees [nod down, turn left, tilt right]; the face stays forward by itself when the chest turns'),
  rightHand: vec.optional().describe('Wrist from its own shoulder, [out, forward, up] in arm lengths, turning with the chest. Hanging = [0.2,0.1,-0.9], straight ahead = [0,1,0], overhead = [0.1,0.1,0.95], across the body = negative out'),
  leftHand: vec.optional().describe('Same for the left hand; out is to the left'),
  rightWeapon: vec.optional().describe('Direction [out, forward, up] in which the held item points; with a gun, the barrel'),
  leftWeapon: vec.optional(),
  rightElbow: vec.optional().describe('Direction in which the elbow points; default down and back'),
  leftElbow: vec.optional(),
  rightFoot: vec.optional().describe('Foot from where it stands at rest, [out, forward, up] in leg lengths; step = [0,0.4,0], kick = [0,0.9,0.7]'),
  leftFoot: vec.optional(),
  rightFootPitch: z.number().optional().describe('Degrees; + lifts the heel, - lifts the toes'),
  leftFootPitch: z.number().optional(),
  rightFootTurn: z.number().optional().describe('Degrees, toes outward'),
  leftFootTurn: z.number().optional(),
  spin: vec.optional().describe('Whole body around the hips, degrees [forward, left, right]; full flips and turns use 360'),
  grounded: z.number().min(0).max(1).optional().describe('1 lets the body drop until it touches the floor, for lying and rolling'),
  twoHands: z.number().min(0).max(1).optional().describe('1 = the left hand also grips the right hand\'s weapon'),
  gun: z.number().min(0).max(2).optional().describe('1 = held by a pistol grip: rightWeapon is where the barrel points; 2 = left hand too. Set by hold pistol, dual and rifle'),
};
export const POSE_FIELDS = Object.keys(poseFields);
export const poseShape = poseFields;

const keyPose = z
  .object({
    at: z.number().min(0).max(1).describe('Moment in the clip, 0 to 1'),
    ease: z.enum(['smooth', 'linear', 'in', 'out', 'in-out', 'snap', 'hold']).optional().describe('How this pose is reached. in = accelerating strike, out = settling, snap = instant impact'),
    ...poseFields,
    face: faceSchema.optional().describe('Expression reached at this moment and kept until the next key that has one'),
  })
  .strict();

export const HOLDS = ['none', 'one-hand', 'two-hand', 'staff', 'bow', 'pistol', 'dual', 'rifle'] as const;
export type Hold = (typeof HOLDS)[number];

const other = (text: string) => z.string().min(1).optional().describe(text);
/** Motions made out of other motions; also for creatures. */
export const blendFields = {
  from: other('Passage from this clip to the one in to, 0.1-0.4 s, played once between them: { name: "idle-to-run", from: "idle", to: "run" }. from, to, chain, legs and upper take names of other clips of this character or of built-in motions'),
  to: other('See from'),
  fromAt: z.number().min(0).max(1).optional().describe('from: moment at which that clip is left. Default: 0 for loops, 1 = its end for others'),
  toAt: z.number().min(0).max(1).optional().describe('to: moment at which that clip is entered. Default 0'),
  chain: z.array(z.string().min(1)).min(2).max(6).optional().describe('Combo: motions in a row, e.g. ["slash","backslash","thrust"]. After each hit the recovery is cut and the next wind-up grows out of it. Marks every hit'),
  hitStop: z.number().min(0).max(0.5).optional().describe('Seconds the picture freezes on each hit, for weight: light 0.05, heavy 0.12. Exports carry it as a longer frame'),
};

const layerFields = {
  legs: other('Legs and hips from this motion, with the upper body of the one in upper: { name: "run-slash", legs: "run", upper: "slash" }. With legs "jump" it is an air attack. Two loops give a loop'),
  upper: other('See legs'),
  trail: z
    .union([z.boolean(), z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), length: z.number().min(0.5).max(4).optional().describe('Frames the streak reaches back. Default 1.4') }).strict()])
    .optional()
    .describe('Bright streak behind the weapon, fist or foot around each hit, in true 3D and hidden behind the body where it should be. Color: from the weapon tier. Drawn into the weapon layer'),
};

/** Which way the motion of a clip is given; throws when it is none or more than one. */
export function motionKind(c: Record<string, any>): 'motion' | 'keys' | 'path' | 'passage' | 'chain' | 'layers' | undefined {
  for (const [a, b] of [['from', 'to'], ['legs', 'upper']]) {
    if (Boolean(c[a]) !== Boolean(c[b])) throw new Error(`Clip ${c.name}: ${a} and ${b} belong together.`);
  }
  const kinds = (['motion', 'keys', 'path', 'chain'] as const).filter((k) => c[k]).map(String);
  if (c.from) kinds.push('passage');
  if (c.legs) kinds.push('layers');
  if (kinds.length > 1) throw new Error(`Clip ${c.name}: use only one of motion, keys, path, chain, from + to and legs + upper.`);
  const kind = kinds[0] as ReturnType<typeof motionKind>;
  if (kind === 'passage' || kind === 'chain' || kind === 'layers') {
    const wrong = ['adjust', 'exaggerate', 'loop', 'hit', 'base', 'stance', 'face', 'blink'].filter((f) => c[f] !== undefined);
    if (wrong.length) throw new Error(`Clip ${c.name}: ${wrong.join(', ')} does not work on a blended clip. Set it on the clips it is made of.`);
  }
  return kind;
}

const clipObject = z
  .object({
    name: z.string().min(1).describe('Clip name in the game: idle, walk, attack...'),
    motion: z.enum(MOTIONS).optional().describe('Built-in motion. Default: the one called like name'),
    keys: z
      .array(keyPose)
      .min(1)
      .max(24)
      .optional()
      .describe('Your own motion as key poses. Fields left out keep the standing pose. Loops return to the first pose by themselves; other clips should end with { at: 1 }'),
    base: z.enum(MOTIONS).optional().describe('keys: start from the first pose of this motion instead of standing'),
    stance: z.enum(['calm', 'ready']).optional().describe('keys: standing pose to start from; ready = fighting stance'),
    path: z.string().optional().describe('Animation file (FBX/GLB/BLEND) instead of a written motion. It may be made for another humanoid skeleton'),
    action: z.string().optional().describe('path: part of the action name; a wrong name lists the available ones'),
    fps: z.number().min(1).max(30).optional().describe('path: default 12. Written motions use seconds'),
    frames: z.number().int().min(1).max(24).optional().describe('Drawn frames. Default: from the motion (6-11), 8 for path'),
    seconds: z.number().min(0.1).max(8).optional().describe('Length of a written motion'),
    speed: z.number().min(0.25).max(4).optional().describe('Written motion: 2 = twice as fast'),
    loop: z.boolean().optional().describe('Default: from the motion, else true'),
    hold: z.enum(HOLDS).optional().describe('How the hands carry things. Default: from the worn weapon'),
    exaggerate: z.number().min(0.2).max(2).optional().describe('Written motion: 1.3 = bigger poses, 0.6 = calmer'),
    adjust: z.record(z.union([vec, z.number()])).optional().describe('Built-in motion: added to every pose, e.g. { "chest": [12,0,0] } for a hunched walk'),
    hit: z.number().min(0).max(1).optional().describe('Moment of impact, for effects and damage. Built-in attacks set it'),
    face: faceSchema.optional().describe('One expression for the whole clip. Built-in motions already act: shout at the hit, pain when hurt, closed eyes when dead'),
    blink: z.boolean().optional().describe('Written loops: blink once. Default: only calm built-in ones'),
    manner: mannerSchema.optional().describe('Another manner than the character\'s own, only in this clip: { name: "walk-hurt", motion: "walk", manner: "limping" }. "plain" switches it off'),
    ...blendFields,
    ...layerFields,
  })
  .strict();

export const clipSchema = z.union([z.enum(MOTIONS), clipObject]);
export type ClipInput = z.infer<typeof clipSchema>;
export type ClipJob = z.infer<typeof clipObject>;

/** Turns the short forms into full clip jobs. */
export function resolveClips(clips: ClipInput[], hold: Hold): ClipJob[] {
  const out = clips.map((input): ClipJob => {
    const c: ClipJob = typeof input === 'string' ? { name: input, motion: input } : { ...input };
    const kind = motionKind(c);
    if (c.path) {
      if (c.trail) throw new Error(`Clip ${c.name}: trail needs a written motion, not an animation file.`);
      return { ...c, frames: c.frames ?? 8, fps: c.fps ?? 12, loop: c.loop ?? true };
    }
    if (!kind) {
      if (!(MOTIONS as readonly string[]).includes(c.name)) {
        throw new Error(`Clip ${c.name}: pass motion, keys, path, chain, from + to or legs + upper. Built-in motions: ${MOTIONS.join(', ')}`);
      }
      c.motion = c.name as ClipJob['motion'];
    }
    for (const field of Object.keys(c.adjust ?? {})) {
      if (!POSE_FIELDS.includes(field)) throw new Error(`Clip ${c.name}: adjust has no field ${field}. Fields: ${POSE_FIELDS.join(', ')}`);
    }
    return { ...c, hold: c.hold ?? hold };
  });
  const names = out.map((c) => c.name);
  if (new Set(names).size !== names.length) throw new Error('Clip names must be unique.');
  return out;
}

const TWO_HAND = ['greatsword', 'greataxe', 'warhammer', 'halberd', 'scythe'];
const POLES = ['staff', 'spear', 'trident'];
const LEFT = ['bow', 'shield', 'book', 'orb', 'lantern', 'torch'];

export const PISTOLS = ['pistol', 'revolver', 'blaster'];
export const RIFLES = ['smg', 'rifle', 'shotgun', 'sniper', 'launcher'];
const isPistol = (i?: { kind?: string; hold?: string }) => Boolean(i) && (PISTOLS.includes(i!.kind ?? '') || i!.hold === 'pistol' || i!.hold === 'dual');

/** How a character carries its weapons. */
export function holdFor(items: Array<{ slot?: string; kind?: string; hold?: string }>): Hold {
  const hands = items.filter((i) => i.slot !== 'back');
  if (hands.some((i) => i.kind === 'bow')) return 'bow';
  const main = hands.find((i) => i.slot === 'main-hand');
  if (isPistol(main)) return isPistol(hands.find((i) => i.slot === 'off-hand')) ? 'dual' : 'pistol';
  if (main?.hold) return main.hold as Hold;
  if (RIFLES.includes(main?.kind ?? '')) return 'rifle';
  if (TWO_HAND.includes(main?.kind ?? '')) return 'two-hand';
  if (POLES.includes(main?.kind ?? '')) return 'staff';
  return hands.length ? 'one-hand' : 'none';
}

/** A bow, a shield and things that are only carried belong to the left hand. */
export const slotFor = (kind?: string) => (LEFT.includes(kind ?? '') ? 'off-hand' : 'main-hand') as 'off-hand' | 'main-hand';
