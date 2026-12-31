import { z } from 'zod';
import { blendFields, MATERIALS, motionKind } from './characterDesign';
import { partSchema, partsProblem } from './partsDesign';

/** Everything mcp-server/blender/machine_builder.py, machine_kit.py and machine_motions.py understand. Tests keep the lists equal. */
export const MACHINES = [
  'own', 'car', 'truck', 'jeep', 'motorcycle', 'tank', 'helicopter', 'plane', 'boat', 'spaceship', 'drone', 'turret', 'mech', 'robot', 'robot-dog', 'spider-bot', 'crawler-bot', 'hover-bot',
] as const;
export const MACHINE_MOTIONS = [
  'move', 'attack', 'idle', 'drive', 'boost', 'reverse', 'turn-left', 'turn-right', 'walk', 'run', 'fly', 'hover', 'takeoff', 'landing', 'jump', 'aim', 'shoot', 'burst', 'ram', 'punch', 'slam', 'grab', 'work',
  'scan', 'hurt', 'stunned', 'start', 'shutdown', 'death', 'explode',
] as const;
export const JOINT_TYPES = ['joint', 'turret', 'head', 'wheel', 'track', 'leg', 'arm', 'gun', 'rotor'] as const;
export const JOINT_STYLES: Record<string, readonly string[]> = {
  wheel: ['road', 'offroad', 'disc', 'none'],
  leg: ['plain', 'heavy', 'thin', 'none'],
  arm: ['plain', 'none'],
  gun: ['cannon', 'machine-gun', 'gatling', 'laser', 'rockets', 'flamethrower', 'none'],
};
export const JOINT_HANDS = ['claw', 'fist', 'hammer', 'drill', 'saw', 'blade', 'none'] as const;
export const MACHINE_PALETTE = ['color', 'accent', 'dark', 'light', 'glass'] as const;
/** Which joints know which settings */
const KNOWS: Record<string, readonly (typeof JOINT_TYPES)[number][]> = {
  radius: ['wheel', 'rotor'], width: ['wheel'], steer: ['wheel'], spokes: ['wheel'], size: ['track'], wheels: ['track'], foot: ['leg'], knee: ['leg'], thick: ['leg', 'arm'],
  length: ['arm', 'gun'], hand: ['arm'], caliber: ['gun'], count: ['gun'], axis: ['rotor'], blades: ['rotor'], speed: ['rotor'], when: ['rotor'], style: ['wheel', 'leg', 'arm', 'gun'],
};

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const cm = z.number().min(-600).max(600);
const place = z.array(cm).length(3);
const jointName = z.string().regex(/^[a-z][a-z0-9-]*$/).max(30).refine((n) => n !== 'body', 'body is the machine itself; choose another name');
const hostName = z.string().regex(/^[a-z][a-z0-9-]*(\/(thigh|shin|foot|upper|fore|hand))?$/);

const jointSchema = z
  .object({
    name: jointName.describe('Your name for it, used by parts (on) and by key poses. The name of a joint the machine already has changes that joint'),
    type: z.enum(JOINT_TYPES).optional().describe('wheel (stands on the floor, rolls as far as the machine drives), track (belt with links that travel around), leg (steps by itself), arm (shoulder, elbow, hand), turret (turns), head (looks around), gun (recoils, knows its muzzle), rotor (propeller, radar, blade: always turning), joint (moved only by your key poses: lid, wing, crane, flag). The type decides what built-in motions do with it'),
    on: hostName.optional().describe('Joint it sits on; default body. Limbs: "arm/hand", "leg/shin"'),
    at: place.optional().describe('cm [right, forward, up] from the joint it sits on; on the body from the floor below its middle. Wheels and tracks find the floor themselves'),
    mirror: z.boolean().optional().describe('A pair: this is the right one, the left one is its mirror image. Named <name>-right and <name>-left'),
    style: z.string().optional().describe(`Ready shapes. ${Object.entries(JOINT_STYLES).map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ')}. none = only your own parts`),
    radius: z.number().min(2).max(300).optional().describe('wheel; rotor: adds ready blades'),
    width: z.number().min(1).max(150).optional().describe('wheel'),
    steer: z.boolean().optional().describe('wheel: turns when steering'),
    spokes: z.number().int().min(1).max(24).optional().describe('wheel with own parts: how often its look repeats in one turn. Default 1'),
    size: z.array(z.number().min(4).max(600)).length(3).optional().describe('track: [width, length, height]'),
    wheels: z.number().int().min(2).max(10).optional().describe('track'),
    foot: z.array(cm).length(2).optional().describe('leg: where the foot stands, [outward, forward] from the hip. at is the hip'),
    knee: z.enum(['back', 'forward', 'out']).optional().describe('leg: back = like a bird or dog, forward = like a person, out = like a spider'),
    thick: z.number().min(1).max(100).optional().describe('leg, arm'),
    length: z.number().min(5).max(400).optional().describe('arm, gun'),
    hand: z.enum(JOINT_HANDS).optional().describe('arm'),
    caliber: z.number().min(1).max(120).optional().describe('gun: thickness'),
    count: z.number().int().min(1).max(4).optional().describe('gun: barrels side by side'),
    axis: z.enum(['up', 'forward', 'right']).optional().describe('rotor: what it turns around'),
    blades: z.number().int().min(1).max(12).optional().describe('rotor: blades, or how often own parts repeat in one turn'),
    speed: z.number().min(-4).max(4).optional().describe('rotor: 1 = as fast as eyes can follow, 0.3 = slow radar, negative = the other way'),
    when: z.enum(['always', 'drive', 'attack']).optional().describe('rotor: turns always, while driving, or while attacking'),
  })
  .strict();

const machinePart = partSchema(MATERIALS, MACHINE_PALETTE).extend({
  on: hostName.optional().describe('Joint the part belongs to and moves with; default body. Limbs: "leg/thigh", "leg/shin", "leg/foot", "arm/upper", "arm/fore", "arm/hand"'),
  at: place.optional().describe('Middle, cm [right, forward, up] from the joint; on the body from the floor below the middle of the machine. On pairs right = outwards. On thigh, shin, upper, fore: from their middle, up = towards the body'),
  size: z.array(z.number().min(0.05).max(900)).length(3).optional().describe('Full [width, depth, height] in cm, before rotate'),
  points: z.array(z.array(cm).min(2).max(3)).min(2).max(40).optional().describe('tube: [[right, forward, up], ...]; plate: outline of 2D points in its plane'),
  name: z.string().max(30).optional().describe('So that without can take it away'),
});

const look = {
  size: z.number().min(0.2).max(3).optional().describe('1 = next to a person of 180 cm: car 3 m long, tank 2.5 m, mech 2.3 m high, robot 1.7 m, drone 1 m. Vehicles are built a little small on purpose'),
  color: hex.optional().describe('Body'),
  accent: hex.optional().describe('Second color. Default: matches color'),
  dark: hex.optional().describe('Tires, tracks, joints, barrels'),
  light: hex.optional().describe('Lamps, eyes, engines'),
  glass: hex.optional().describe('Windows'),
  material: z.enum(MATERIALS).optional().describe('Of the body: plastic (glossy paint), steel, cloth (dull paint), wood (cart, ship), stone (golem machine), bone, crystal...'),
  pattern: z.union([z.enum(['stripes', 'vertical-stripes', 'checks', 'plaid', 'diamonds', 'dots', 'zigzag', 'camo']), z.null()]).optional().describe('On the body, in accent color; camo for army vehicles'),
  wear: z.number().min(0).max(1).optional().describe('Scratches, dirt, rust'),
  stretch: z.array(z.number().min(0.5).max(2)).length(3).optional().describe('[width, length, height] of the body as factors; wheels stay round. Bus = truck longer, racing car = car [1.1, 1.1, 0.75]'),
  gun: z.enum(['cannon', 'machine-gun', 'gatling', 'laser', 'rockets', 'flamethrower']).optional().describe('Other weapon on machines that have one'),
  fly: z.number().min(0).max(300).optional().describe('Hovers this many cm above the floor all the time; 0 = stands'),
  floats: z.boolean().optional().describe('Rocks on the water like a boat'),
  without: z.array(z.string()).max(20).optional().describe('Names of joints or parts of the ready machine to leave out; a wrong name lists all of them'),
  joints: z.array(jointSchema).max(24).optional().describe('More joints, or changes to those of the ready machine'),
  parts: z.array(machinePart).max(100).optional().describe('More shapes, on the body or on any joint'),
};

const pickMachine = z.enum(MACHINES).describe('Machine to start from; everything else changes it: police car = car + parts, hover tank = tank without track + fly, dragon tank = tank + parts + gun flamethrower. own = only your joints and parts: excavator, train, robot arm, cart, submarine, walking house');
export const machineSchema = z.object({ machine: pickMachine, ...look }).strict();
export const machinePatchSchema = z.object({ machine: pickMachine.optional(), ...look }).strict();
export type MachineDesign = z.infer<typeof machineSchema>;

/** Things that a schema cannot say, in words that help. */
export function checkMachine(d: MachineDesign): MachineDesign {
  const joints = d.joints ?? [];
  const parts = d.parts ?? [];
  if (d.machine === 'own' && !parts.length && !joints.some((j) => ['wheel', 'track', 'leg', 'arm', 'gun', 'rotor'].includes(j.type ?? 'joint'))) throw new Error('machine: own needs parts, in cm: { shape: "box", at: [0, 0, 40], size: [60, 90, 40] }.');
  const names = joints.map((j) => j.name);
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`joints: ${twice} is there twice.`);
  for (const j of joints) {
    const say = (text: string) => new Error(`joint ${j.name}: ${text}`);
    if (j.type) {
      const wrong = Object.keys(j).find((k) => KNOWS[k] && !KNOWS[k].includes(j.type!));
      if (wrong) throw say(`${wrong} is only for ${KNOWS[wrong].join(', ')}, not for ${j.type}.`);
      if (j.style && !JOINT_STYLES[j.type]?.includes(j.style)) throw say(`${j.type} has the styles ${JOINT_STYLES[j.type]?.join(', ')}, not ${j.style}.`);
      if (d.machine === 'own' && !j.at) throw say('needs at: [right, forward, up] in cm.');
      if (j.type === 'leg' && j.at && !j.on && j.at[2] < 10) throw say('at is the hip, so its height must be the length of the leg.');
      if ((j.type === 'wheel' || j.type === 'track') && j.on) throw say(`a ${j.type} sits on the body. For a wheel that does not roll on the floor use type rotor with when: "drive".`);
    } else if (d.machine === 'own') throw say('needs a type.');
  }
  const problem = partsProblem(parts, false, undefined, true);
  if (problem) throw new Error(problem);
  return d;
}

/** Joints are changed by name; parts are replaced as a whole. */
export function mergeMachine(old: MachineDesign, patch: z.infer<typeof machinePatchSchema>): MachineDesign {
  const next: Record<string, any> = structuredClone(old);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (key === 'joints') {
      next.joints = [...(next.joints ?? [])];
      for (const j of value as Array<{ name: string }>) {
        const at = next.joints.findIndex((o: { name: string }) => o.name === j.name);
        if (at < 0) next.joints.push(j);
        else next.joints[at] = { ...next.joints[at], ...j };
      }
    } else next[key] = value;
  }
  return checkMachine(next as MachineDesign);
}

// --- Motions ------------------------------------------------------------------------------------

const nums = (n: number) => z.array(z.number()).length(n);
const list = (n: number) => nums(n).optional();
const poseFields = {
  body: list(3).describe('Body moved, cm [right, forward, up]; wheels, tracks and feet stay on the floor. Flying machines: up = height'),
  tilt: list(3).describe('Body, degrees [nose down, turn left, roll right]'),
  drive: list(2).describe('Speed of left and right wheels, tracks or legs: [1, 1] forward, [-1, -1] back, [-1, 1] turns left on the spot'),
  steer: z.number().optional().describe('Steered wheels, degrees to the left'),
  gait: list(3).describe('Steps of the legs: [length cm, height cm, times per clip], together with drive [1, 1]'),
  rotor: z.number().min(-3).max(3).optional().describe('Speed of rotors; 0 = stands still'),
  tool: z.number().min(-3).max(3).optional().describe('Speed of drills, saws and gatling barrels'),
  turn: z.record(nums(3)).optional().describe('Joints by name, degrees [lean forward, turn left, tilt right]: { "turret": [0, 40, 0], "gun": [-15, 0, 0] }. A pair by its common name moves as mirror images, written for the right one; "flap-left" moves one'),
  move: z.record(nums(3)).optional().describe('Joints by name, cm [right, forward, up]: recoil { "gun": [0, -12, 0] }, a foot { "leg-right": [0, 20, 15] }'),
  arms: z.record(nums(4)).optional().describe('Arms by name: [degrees raised forward, spread, elbow bent, claw open 0..1]; hanging = [0,0,0,0], straight ahead = [90,0,0,0], overhead = [170,0,0,0]'),
  loose: z.number().min(0).max(1).optional().describe('1 = wheels, tracks and feet move with the body: jumping, flying, falling over'),
  spin: list(3).describe('Everything around its middle, degrees [forward, left, right]'),
  grounded: z.number().min(0).max(1).optional().describe('1 = the machine drops until it touches the floor'),
  blast: z.number().min(0).max(1).optional().describe('0 to 1: joints fly off the body and fall down'),
};
export const MACHINE_POSE_FIELDS = Object.keys(poseFields);

const clipObject = z
  .object({
    name: z.string().min(1),
    motion: z.enum(MACHINE_MOTIONS).optional().describe('Default: the one called like name. move and attack = what this machine does best'),
    keys: z
      .array(z.object({ at: z.number().min(0).max(1), ease: z.enum(['smooth', 'linear', 'in', 'out', 'in-out', 'snap', 'hold']).optional(), ...poseFields }).strict())
      .min(1)
      .max(24)
      .optional()
      .describe('Your own motion as key poses. Fields left out keep the idle pose'),
    base: z.enum(MACHINE_MOTIONS).optional().describe('keys: start from the first pose of this motion instead of idle'),
    frames: z.number().int().min(1).max(24).optional(),
    seconds: z.number().min(0.1).max(8).optional(),
    speed: z.number().min(0.25).max(4).optional(),
    loop: z.boolean().optional(),
    exaggerate: z.number().min(0.2).max(2).optional().describe('1.3 = bigger poses'),
    adjust: z.object(poseFields).partial().strict().optional().describe('Added to every pose of a built-in motion: { turn: { turret: [0, 90, 0] } } drives while the turret looks left'),
    hit: z.number().min(0).max(1).optional(),
    ...blendFields,
  })
  .strict();

export const machineClipSchema = z.union([z.enum(MACHINE_MOTIONS), clipObject]);
export type MachineClip = z.infer<typeof clipObject>;

/** Turns the short forms into full clip jobs. Also takes clips written for others, as edit and preview accept all. */
export function resolveMachineClips(clips: Array<string | { name: string; [key: string]: any }>): MachineClip[] {
  const out = clips.map((input): MachineClip => {
    const { hold: _hold, ...c }: Record<string, any> = typeof input === 'string' ? { name: input, motion: input } : { ...input };
    if (c.path) throw new Error(`Clip ${c.name}: animation files do not fit built machines. Use motion or keys.`);
    if (c.legs || c.upper || c.trail) throw new Error(`Clip ${c.name}: legs, upper and trail are only for characters with hands.`);
    if (!motionKind(c)) c.motion = c.name;
    for (const m of [c.motion, c.base]) {
      if (m && !(MACHINE_MOTIONS as readonly string[]).includes(m)) throw new Error(`Clip ${c.name}: machines have no motion ${m}. Motions: ${MACHINE_MOTIONS.join(', ')}`);
    }
    for (const field of [...Object.keys(c.adjust ?? {}), ...(c.keys ?? []).flatMap((k: object) => Object.keys(k).filter((f) => f !== 'at' && f !== 'ease'))]) {
      if (!MACHINE_POSE_FIELDS.includes(field)) throw new Error(`Clip ${c.name}: machines have no pose field ${field}. Fields: ${MACHINE_POSE_FIELDS.join(', ')}`);
    }
    return c as MachineClip;
  });
  const names = out.map((c) => c.name);
  if (new Set(names).size !== names.length) throw new Error('Clip names must be unique.');
  return out;
}
