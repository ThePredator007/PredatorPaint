import { z } from 'zod';

// Kept equal to mcp-server/blender/parts.py; tests/v75_parts.test.ts compares them.
export const SHAPES = ['box', 'cylinder', 'ball', 'dome', 'pill', 'ring', 'tube', 'plate', 'cover'] as const;
export const COVERS = ['head', 'body', 'arm', 'leg', 'hand', 'foot'] as const;
export const AREAS = ['head', 'neck', 'chest', 'belly', 'hips', 'shoulder', 'upper-arm', 'forearm', 'hand', 'thigh', 'shin', 'foot', 'body', 'arm', 'leg'] as const;
const PALETTE = ['color', 'accent', 'handle', 'gem'] as const;

const vec = z.array(z.number().min(-400).max(400)).length(3);
const size = z.array(z.number().min(0.001).max(400)).length(3);

/** One simple shape. Clothes are measured in body parts, items in centimeters. */
export const partSchema = (materials: readonly [string, ...string[]], palette: readonly [string, ...string[]] = PALETTE) =>
  z
    .object({
      shape: z.enum(SHAPES).describe('dome: upper half of a ball. pill: rod with round ends. tube: bar through points. plate: flat outline through points. cover (worn only): a skin around head, body, arm, leg, hand or foot that bends with it - suits, jackets, armor shells. box, cylinder, dome, pill stand upright until rotated'),
      on: z.enum(AREAS).optional().describe('Worn: body part it sits on. Limbs are done on both sides'),
      side: z.enum(['both', 'left', 'right']).optional(),
      at: vec.optional().describe('Middle [right, forward, up]. Worn: 1 = from the middle of the body part to its surface, so [0,1,0] = on its front, [0,-1,0] = its back; on limbs right = outwards. Items: cm from the hand'),
      size: size.optional().describe('Full [width, depth, height]; worn: [2,2,2] just encloses the body part. A 180 cm person has a fist of about 14 cm'),
      rotate: vec.optional().describe('Degrees [lean forward, turn left, tilt right]; [90,0,0] lays a cylinder along the barrel'),
      taper: z.union([z.number().min(0).max(4), z.array(z.number().min(0).max(4)).length(2)]).optional().describe('box, cylinder: width of the top against the bottom; 0 = pointed'),
      bevel: z.number().min(0).max(1).optional().describe('Rounded edges, default 0.12'),
      sides: z.number().int().min(3).max(32).optional().describe('cylinder: 6 = hexagonal'),
      points: z.array(z.array(z.number().min(-400).max(400)).min(2).max(3)).min(2).max(40).optional().describe('tube: [[right, forward, up], ...]; plate: outline of 2D points in its plane'),
      plane: z.enum(['side', 'front', 'top']).optional().describe('plate: what its points mean. side = [forward, up] (default), front = [right, up], top = [right, forward]'),
      radius: z.union([z.number().min(0.001).max(100), z.array(z.number().min(0.001).max(100)).min(2).max(40)]).optional().describe('tube: one, or one for each point'),
      smooth: z.boolean().optional().describe('tube: false = corners at the points'),
      thickness: z.number().min(0.001).max(200).optional().describe('plate, ring'),
      color: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.enum(palette)]).optional().describe(`#rrggbb, or ${palette === PALETTE ? 'color / accent of the whole piece (items also handle, gem)' : palette.join(' / ')}, which stay easy to change later. Default color`),
      material: z.enum(materials).optional().describe('Default: that of the piece'),
      mirror: z.boolean().optional().describe('Also on the other side (right to left)'),
      copies: z
        .object({ count: z.number().int().min(2).max(24), step: vec.optional().describe('Shift from one to the next'), around: z.enum(['right', 'forward', 'up']).optional().describe('Turned around this axis through the middle of the body part or hand'), angle: z.number().optional().describe('Degrees between two, default a full circle') })
        .strict()
        .optional(),
      open: z.array(z.object({ at: vec, size, shape: z.enum(['box', 'ball']).optional() }).strict()).min(1).max(8).optional().describe('Worn: makes the shape a hollow shell and cuts these openings: face of a helmet, front of a jacket'),
      from: z.number().min(0).max(1).optional().describe('cover on arm, leg (0 = top) or body (0 = hips, 1 = neck): where it begins'),
      to: z.number().min(0).max(1).optional(),
      puff: z.number().min(0).max(1.5).optional().describe('cover: 0 = skin tight, 0.1 = cloth, 0.3 = padded suit, 0.5 = armor over a suit. The outer of two covers needs more'),
      flare: z.number().min(0).max(1.5).optional().describe('cover on arm, leg: wider towards the end'),
      rigid: z.boolean().optional().describe('cover on body: hard shell without sleeves'),
    })
    .strict();

export type Part = z.infer<ReturnType<typeof partSchema>>;
export const LIMBS = ['shoulder', 'upper-arm', 'forearm', 'hand', 'thigh', 'shin', 'foot', 'arm', 'leg'];

/** Tells what is wrong with a list of parts, or null. */
export function partsProblem(parts: Array<Omit<Part, 'on'> & { on?: string }>, worn: boolean, on?: string, machine = false): string | null {
  for (const [i, p] of parts.entries()) {
    const say = (text: string) => `part ${i + 1} (${p.shape}): ${text}`;
    const where = p.on ?? on;
    if (!worn) {
      const extra = (['on', 'side', 'open'] as const).filter((f) => p[f] !== undefined && !(machine && f !== 'open'));
      if (p.shape === 'cover' || extra.length) return say(`${p.shape === 'cover' ? 'cover' : extra.join(', ')} is only for things worn on the body.`);
    } else {
      if (!where) return say(`say where it sits with on: ${AREAS.join(', ')}`);
      if (p.color === 'handle' || p.color === 'gem') return say('clothes have only color and accent; use #rrggbb for more.');
      if (p.shape === 'cover' && !(COVERS as readonly string[]).includes(where)) return say(`a cover wraps ${COVERS.join(', ')}, not ${where}.`);
      if (p.shape !== 'cover' && ['body', 'arm', 'leg'].includes(where)) return say(`on ${where} only covers fit; use ${where === 'body' ? 'chest, belly or hips' : where === 'arm' ? 'shoulder, upper-arm, forearm or hand' : 'thigh, shin or foot'}.`);
    }
    if (p.shape === 'tube' || p.shape === 'plate') {
      const n = p.shape === 'tube' ? 3 : 2;
      if (!p.points || p.points.some((q) => q.length !== n) || (n === 2 && p.points.length < 3)) return say(`needs points with ${n} numbers each${n === 2 ? ', at least 3 points' : ''}.`);
      if (Array.isArray(p.radius) && p.radius.length !== p.points.length) return say('radius needs one value, or one for each point.');
    } else if (p.shape !== 'cover' && !p.size) return say('needs size.');
    if (p.shape === 'cover' && (p.from ?? 0) >= (p.to ?? 1)) return say('from must be smaller than to.');
  }
  return null;
}
