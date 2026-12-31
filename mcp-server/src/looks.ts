/** Drawing styles of characters, creatures and items. The names after 'original' are in blender/looks.py. */
export const LOOKS = ['soft', 'cel', 'original', 'lowpoly', 'anime', 'comic', 'clay', 'flat', 'rendered'] as const;
export type Look = (typeof LOOKS)[number];

export const LOOK_HELP =
  'Drawing style; body, motions and size stay the same. soft = hand painted; cel = hard light bands; lowpoly = few flat triangles, one color each; anime = clean colors, two shadows, thin line; comic = thick ink, black shadows, printed dots; clay = matte modelling clay; flat = plain color areas like a vector drawing; rendered = realistic materials and light, like pre-rendered isometric RPGs; original = the materials of a model file. Use one style for the whole game';

/** Width of the dark line compared to the painted look. */
const LINE: Partial<Record<Look, number>> = { lowpoly: 0, clay: 0, flat: 0, rendered: 0, anime: 0.65, comic: 1.6 };

/** px: normal width at this picture size. outline: what the caller asked for; without it the style decides. */
export function lineWidth(look: Look, px: number, outline?: boolean): number {
  if (outline === false) return 0;
  return px * ((LINE[look] ?? 1) || (outline ? 1 : 0));
}
