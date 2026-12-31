import { z } from 'zod';
import { designSchema, faceSchema, HOLDS, MOTIONS, poseShape } from './characterDesign';
import { creatureSchema, CREATURE_MOTIONS } from './creatureDesign';
import { machineSchema, MACHINE_MOTIONS } from './machineDesign';
import { partSchema, partsProblem } from './partsDesign';

/** Kept equal to MOODS of scene_moods.py and KIT of scene_kit.py. */
export const TIMES = ['day', 'golden', 'sunset', 'dusk', 'night', 'storm', 'dawn'] as const;
export const PROPS = [
  'pine', 'tree', 'bush', 'grass', 'flower', 'wheat', 'rock', 'fence', 'well', 'house', 'barn', 'ambulance', 'straw-hat', 'lantern', 'street-lamp', 'bench', 'crate',
  'table', 'chair', 'rocking-chair', 'hospital-bed', 'telephone', 'floor-lamp', 'wall-calendar', 'gravestone', 'banner', 'apple-tree',
  'mailbox', 'wall-phone', 'cake', 'envelope', 'mug', 'bouquet', 'nightstand', 'puddle', 'hoe', 'farm-gate',
] as const;
export const SHOT_SIZES = ['detail', 'close', 'bust', 'half', 'full', 'wide', 'far'] as const;
export const CAMERA_MOVES = ['still', 'push-in', 'pull-out', 'left', 'right', 'up', 'down'] as const;
export const WEATHERS = ['rain', 'snow', 'leaves', 'fireflies', 'dust'] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const spot = z.array(z.number().min(-300).max(300)).min(2).max(3);
const place3 = z.array(z.number().min(-300).max(300)).length(3);
const lampSpot = z.array(z.number().min(-5000).max(5000)).length(3);
const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/, 'letters, digits, - and _ only');

const placeSchema = z
  .object({
    time: z.enum(TIMES).default('day').describe('Sky, light and haze'),
    seed: z.number().int().optional(),
    fog: z.number().min(0).max(1).optional().describe('How much of a thing 100 m away disappears'),
    clouds: z.number().min(0).max(1).optional(),
    stars: z.number().min(0).max(1).optional(),
    air: z.number().min(0).max(3).optional().describe('Light in the shadows, 1 = as usual for the time'),
    sun: z
      .object({ turn: z.number().optional().describe('Where the light comes from: 0 = from behind the scene, 90 = from the right, 180 = from the viewer, -90 = left'), height: z.number().min(2).max(90).optional(), strength: z.number().min(0).max(4).optional(), color: hex.optional() })
      .strict()
      .optional()
      .describe('Sun or moon light'),
    moon: z.object({ turn: z.number().optional().describe('0 = straight ahead, - left'), height: z.number().optional(), size: z.number().min(0.5).max(12).optional() }).strict().optional().describe('The disc in the sky, sun or moon'),
    ground: z
      .object({
        color: hex.optional(),
        color2: hex.optional().describe('Patches'),
        hills: z.number().min(0).max(2).optional().describe('In the distance'),
        paths: z.array(z.object({ points: z.array(spot).min(2).max(30), width: z.number().min(0.3).max(30).optional(), color: hex.optional() }).strict()).max(12).optional().describe('Ways, roads, fields and water by color'),
      })
      .strict()
      .optional(),
    inside: z
      .object({
        width: z.number().min(2).max(30).optional(),
        depth: z.number().min(2).max(30).optional(),
        height: z.number().min(2).max(12).optional(),
        wall: hex.optional(),
        floor: hex.optional(),
        trim: hex.optional(),
        window: z.object({ x: z.number().optional(), width: z.number().min(0.4).max(8).optional(), height: z.number().min(0.4).max(5).optional(), from: z.number().min(0).max(4).optional(), curtains: hex.optional() }).strict().optional(),
        door: z.object({ x: z.number().optional(), color: hex.optional() }).strict().optional(),
        planks: z.boolean().optional().describe('Walls of boards'),
        light: z.number().min(0).max(4).optional().describe('Light of the room, 0 = only window and lamps'),
        lightColor: hex.optional(),
      })
      .strict()
      .optional()
      .describe('A room instead of the open: [0,0] is the middle of its floor, window and door are in the back wall, the side of the viewer is open'),
  })
  .strict();

const standing = {
  at: spot.optional().describe('[right, away from the viewer, up] in meters. Default [0,0]'),
  turn: z.number().optional().describe('Degrees: 0 looks at the viewer, 90 to the right, 180 away, -90 left'),
};
const kind = {
  prop: z.enum(PROPS).optional(),
  model: z.string().optional().describe('Absolute path of a model file (FBX, GLB, OBJ, BLEND), e.g. of the game itself. It is only read'),
  texture: z.string().optional().describe('model: absolute path of its color picture when the file does not find it'),
  colors: z.array(hex).max(40).optional().describe('model: new colors for its materials in order'),
  parts: z.array(partSchema(['plain', 'glow'])).min(1).max(120).optional().describe('Your own thing from simple shapes, in centimeters, standing on 0 and facing the viewer. material glow = shines'),
  color: hex.optional().describe('prop'),
  accent: hex.optional().describe('prop: roof, stripe, ribbon'),
  lit: z.boolean().optional().describe('prop: windows or lamp shine'),
  label: z
    .array(
      z
        .object({
          text: z.string().min(1).max(200),
          size: z.number().min(0.5).max(400).describe('Letters, cm'),
          at: lampSpot.optional().describe('Middle of the text on the thing, cm [right, forward, up] like parts; forward a little in front of the surface'),
          color: hex.optional(),
          font: z.string().optional().describe('Absolute path of a TTF or OTF file, e.g. of the game'),
          lean: z.number().optional().describe('Degrees, + rises to the right'),
          path: z.array(z.array(z.number()).length(2)).min(2).max(40).optional().describe('Line on which the letters stand, cm [to the right, up] as the reader sees it: hanging banner, arch'),
        })
        .strict()
    )
    .max(12)
    .optional()
    .describe('prop, parts: writing on signs, banners, letters, shops'),
  seed: z.number().int().optional().describe('prop: another random shape'),
};
const thingSchema = z
  .object({
    name,
    ...kind,
    ...standing,
    height: z.number().min(0.02).max(200).optional().describe('Meters; scales a model of unknown size'),
    size: z.number().min(0.05).max(20).optional().describe('Factor'),
    tilt: z.array(z.number()).length(3).optional().describe('Degrees [forward, left, right], for things that lie or lean'),
    copies: z.object({ count: z.number().int().min(2).max(60), step: spot }).strict().optional().describe('A row: fence, trees along a road, chairs. The others are called name-2, name-3...; hide with the name hides all'),
  })
  .strict();

const doing = {
  motion: z.string().optional().describe(`Written motion, e.g. idle, talk, walk, cheer, sit. People: ${MOTIONS.join(', ')}. Creatures: ${CREATURE_MOTIONS.join(', ')}. Machines: ${MACHINE_MOTIONS.join(', ')}`),
  moment: z.number().min(0).max(1).optional().describe('Moment of the motion that is drawn'),
  pose: z.object(poseShape).strict().optional().describe('Own pose of a person instead of a motion, fields as in keys of create_character: sitting, kneeling, hand on the heart'),
  face: faceSchema.optional().describe('Built people. For model files see shapes and bones'),
  shapes: z.record(z.number().min(-1).max(2)).optional().describe('model: its shape keys (blend shapes) by name, e.g. { "Smile": 1 }; the others are 0'),
  bones: z.record(z.array(z.number()).length(3)).optional().describe('model: turns single bones on top of the motion, degrees [forward/down, tilt, to the left]: jaw, eyes, eyelids'),
};
const personSchema = z
  .object({
    name,
    characterNodeId: z.string().optional().describe('Character, creature or machine already in the project, with what it carries'),
    design: designSchema.optional().describe('As in create_character'),
    creature: creatureSchema.optional(),
    machine: machineSchema.optional(),
    model: z.string().optional().describe('Absolute path of a rigged model file, e.g. the character of the game itself. It is only read. Written motions, pose and act work on it when it has a human skeleton'),
    texture: z.string().optional().describe('model: absolute path of another color picture for its largest mesh'),
    without: z.array(z.string()).max(40).optional().describe('model: meshes to leave out, * allowed: first-person arms, collision, extra weapons'),
    colors: z.record(z.union([hex, z.array(hex).min(1).max(12)])).optional().describe('model: new colors for single meshes by name, * allowed; a list = its materials in order. Meshes with eye in the name stay bright in the shade'),
    wear: z
      .array(
        z
          .object({
            model: z.string().optional().describe('Absolute path of a model file, whose zero point sits on the bone'),
            parts: z.array(partSchema(['plain', 'glow'])).min(1).max(120).optional().describe('Or simple shapes, cm [right, forward, up] from the bone'),
            bone: z.string().optional().describe('Default: head'),
            colors: z.array(hex).max(20).optional().describe('model: new colors for its materials in order'),
            at: lampSpot.optional().describe('Moved, cm [right, forward, up] in the rest pose, before height scales the person'),
            tilt: z.array(z.number()).length(3).optional(),
            size: z.number().min(0.01).max(100).optional(),
          })
          .strict()
      )
      .max(12)
      .optional()
      .describe('model: hats, beards, bags fixed to a bone'),
    action: z.string().optional().describe('model: name of an animation in the file'),
    height: z.number().min(0.1).max(60).optional().describe('Meters. Default 1.8 times the height of the design'),
    hold: z.enum(HOLDS).optional(),
    ...standing,
    ...doing,
  })
  .strict();

const lightSchema = z
  .object({
    name,
    on: name.optional().describe('Thing or person it is fixed to; at and to are then its own centimeters [to its left, to its front, up]: a lamp on a car roof'),
    at: lampSpot,
    to: lampSpot.optional().describe('Makes it a beam towards this point: headlight, torch, window light'),
    color: hex.optional(),
    reach: z.number().min(0.3).max(80).optional().describe('Meters that are clearly lit, default 5'),
    strength: z.number().min(0).max(10).optional(),
    angle: z.number().min(5).max(120).optional().describe('Width of the beam in degrees'),
    halo: z.number().min(0).max(3).optional().describe('Shine in the air around it, default 0.5'),
    blink: z.enum(['siren', 'flash', 'flicker']).optional().describe('Drawn as a picture of its own that really blinks in the timeline. Several sirens take turns; flicker = fire, candle, broken lamp'),
  })
  .strict();

const shotSchema = z
  .object({
    name,
    seconds: z.number().min(0.3).max(60).default(4),
    camera: z
      .object({
        on: name.optional().describe('Frames this person or thing by itself. Otherwise give from and at'),
        size: z.enum(SHOT_SIZES).optional().describe('on: detail (eyes), close (face), bust, half, full, wide, far. Things: full = fills the picture'),
        side: z.number().min(-180).max(180).optional().describe('on: where the camera stands, degrees; 0 = front of the scene, 90 = from the right, 180 = from behind'),
        above: z.number().min(-60).max(89).optional().describe('on: degrees above (+) or below (-) it. Low makes mighty, high makes small and lost'),
        zoom: z.number().min(0.2).max(5).optional().describe('on: 1.3 = further away'),
        place: z.array(z.number().min(0).max(1)).length(2).optional().describe('Where the middle sits in the picture [from left, from top], default [0.5,0.5]; leave room in the direction of the look and for subtitles'),
        from: place3.optional().describe('Eye in meters. Standing person 1.6, dramatic low 0.5'),
        at: place3.optional().describe('Point it looks at'),
        lens: z.number().min(12).max(200).optional().describe('mm: 24 wide and deep, 40 normal, 85 close and flat'),
        roll: z.number().min(-45).max(45).optional(),
        focus: z.number().min(0.1).max(300).optional().describe('from + at: meters to what matters; decides what counts as front, middle and back'),
      })
      .strict(),
    move: z.record(z.object({ ...standing, ...doing }).strict()).optional().describe('Things and people that are somewhere else, or do something else, in this shot, by name'),
    hide: z.array(name).optional(),
    act: z
      .record(z.object({ ...doing, speed: z.number().min(0.2).max(4).optional(), fps: z.number().int().min(4).max(24).optional(), loop: z.boolean().optional() }).strict())
      .optional()
      .describe('People who really move in this shot, e.g. { "mia": { "motion": "talk" } }. Each takes a few seconds longer to draw'),
    travel: z.record(z.object({ at: spot }).strict()).optional().describe('Things that go somewhere during the shot, e.g. { "car": { "at": [30, 4] } }'),
    cameraMove: z
      .union([z.enum(CAMERA_MOVES), z.object({ type: z.enum(CAMERA_MOVES), amount: z.number().min(0).max(0.5).optional().describe('Part of the picture, default 0.06') }).strict()])
      .default('push-in')
      .describe('Slow move with depth: near layers move more than far ones'),
    shake: z.number().min(0).max(40).optional().describe('px'),
    blur: z.object({ back: z.number().min(0).max(40).optional(), middle: z.number().min(0).max(40).optional(), front: z.number().min(0).max(40).optional() }).strict().optional().describe('Depth of field, px at 1080p; 5 is soft'),
    weather: z.array(z.enum(WEATHERS)).max(3).optional(),
    subtitle: z.string().optional(),
    speaker: z.string().optional(),
    transition: z.enum(['cut', 'fade', 'black']).default('cut').describe('How it begins: fade = over the shot before, black = out of black'),
  })
  .strict();

export const storySceneShape = {
  place: placeSchema.default({ time: 'day' }),
  things: z.array(thingSchema).max(120).default([]),
  scatter: z
    .array(z.object({ ...kind, count: z.number().int().min(1).max(600), area: z.array(z.number()).length(4).describe('[left, near, right, far] in meters'), size: z.array(z.number().min(0.05).max(20)).length(2).optional().describe('From, to'), onPaths: z.boolean().optional() }).strict())
    .max(12)
    .default([])
    .describe('Many of one kind over an area: forest, meadow, field. Keeps away from paths and things'),
  people: z.array(personSchema).max(16).default([]),
  lights: z.array(lightSchema).max(16).default([]),
  shots: z.array(shotSchema).min(1).max(12),
  line: z.number().min(0).max(4).default(1).describe('Outline width, 0 = none'),
  brush: z.number().min(0).max(2).default(1).describe('Visible brush strokes, 0 = smooth'),
};
const sceneObject = z.object(storySceneShape);
export type StoryScene = z.infer<typeof sceneObject>;

/** Writes rows out as single things. */
export function expandRows(s: StoryScene): StoryScene {
  const rows = new Map<string, string[]>();
  const things = s.things.flatMap(({ copies, ...t }) => {
    if (!copies) return [t];
    const at = t.at ?? [0, 0];
    const all = Array.from({ length: copies.count }, (_, i) => ({ ...t, name: i ? `${t.name}-${i + 1}` : t.name, seed: (t.seed ?? 0) + (i % 4), at: [0, 1, 2].map((a) => (at[a] ?? 0) + (copies.step[a] ?? 0) * i) }));
    rows.set(t.name, all.map((x) => x.name));
    return all;
  });
  return { ...s, things, shots: s.shots.map((shot) => (shot.hide ? { ...shot, hide: shot.hide.flatMap((n) => rows.get(n) ?? [n]) } : shot)) };
}

/** Finds mistakes before Blender starts. */
export function checkStoryScene(s: StoryScene) {
  const names = [...s.things, ...s.people].map((t) => t.name);
  const twice = (list: string[]) => list.find((n, i) => list.indexOf(n) !== i);
  const again = twice(names) ?? twice(s.lights.map((l) => l.name)) ?? twice(s.shots.map((l) => l.name));
  if (again) throw new Error(`The name ${again} is used twice.`);
  if (s.place.inside && names.includes('room')) throw new Error('The name room belongs to place.inside; use another one.');
  if (s.place.inside && s.place.ground) throw new Error('place: use ground or inside, not both.');
  for (const [i, t] of [...s.things, ...s.scatter].entries()) {
    const label = 'name' in t ? t.name : `scatter ${i - s.things.length + 1}`;
    if ([t.prop, t.model, t.parts].filter(Boolean).length !== 1) throw new Error(`${label}: give exactly one of prop, model and parts.`);
    if (t.colors && !t.model) throw new Error(`${label}: colors works on a model; props have color and accent.`);
    if (t.label && t.model) throw new Error(`${label}: label works on prop and parts, not on a model.`);
    const problem = t.parts && partsProblem(t.parts, false);
    if (problem) throw new Error(`${label}, ${problem}`);
  }
  const people = new Set(s.people.map((p) => p.name));
  for (const p of s.people) {
    if ([p.characterNodeId, p.design, p.creature, p.machine, p.model].filter(Boolean).length !== 1) throw new Error(`${p.name}: give exactly one of characterNodeId, design, creature, machine and model.`);
    if (p.motion && p.pose) throw new Error(`${p.name}: use motion or pose, not both.`);
    for (const f of ['texture', 'without', 'colors', 'wear', 'shapes', 'bones'] as const) if (p[f] && !p.model) throw new Error(`${p.name}: ${f} works on a model file only.`);
    for (const w of p.wear ?? []) {
      if (!w.model === !w.parts) throw new Error(`${p.name}: wear needs either model or parts.`);
      const problem = w.parts && partsProblem(w.parts, false);
      if (problem) throw new Error(`${p.name}, wear, ${problem}`);
    }
  }
  const known = new Set([...names, ...(s.place.inside ? ['room'] : [])]);
  const need = (who: string, where: string) => {
    if (!known.has(who)) throw new Error(`${where}: there is no "${who}". On stage: ${[...known].join(', ') || 'nothing'}`);
  };
  for (const l of s.lights) if (l.on) need(l.on, `light ${l.name}`);
  for (const shot of s.shots) {
    const where = `shot ${shot.name}`;
    const c = shot.camera;
    if (c.on ? c.from || c.at : !(c.from && c.at)) throw new Error(`${where}: the camera needs either on, or from and at.`);
    if (c.on) need(c.on, where);
    for (const n of [...Object.keys(shot.move ?? {}), ...(shot.hide ?? []), ...Object.keys(shot.act ?? {}), ...Object.keys(shot.travel ?? {})]) need(n, where);
    for (const [n, a] of [...Object.entries(shot.act ?? {}), ...Object.entries(shot.move ?? {})]) {
      if (a.motion && a.pose) throw new Error(`${where}, ${n}: use motion or pose, not both.`);
      if (!people.has(n) && (a.motion || a.pose || a.face || n in (shot.act ?? {}))) throw new Error(`${where}: ${n} is a thing; only people can act.`);
    }
    for (const n of Object.keys(shot.act ?? {})) if (shot.travel?.[n]) throw new Error(`${where}: ${n} can act or travel, not both in one shot.`);
  }
}

export const FINE_SIZE = { width: 1920, height: 1080, samples: 24 };
export const DRAFT_SIZE = { width: 640, height: 360, samples: 6 };
