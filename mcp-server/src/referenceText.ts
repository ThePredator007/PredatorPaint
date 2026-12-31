/** Turns the measurements of mcp-server/blender/reference.py into advice for the one who writes the design. */
type Color = { color: string; design: string; share: number; from: number; to: number };
export type Study = {
  figures: number[][]; note: string | null; aspect: number; neck: number | null; widths: number[]; colors: Color[];
  points: { at: number[]; color: string; design: string }[];
};
export type Comparison = {
  shape: number; colors: number; note: string | null; figures: number; light: number[]; neck: (number | null)[]; aspect: number[];
  widths: { from: number; to: number; reference: number; character: number }[];
  missing: (Color & { have: number; nearest: string | null; off: number | null })[];
  extra: Color[];
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const range = (c: { from: number; to: number }) => `${Math.round(c.from * 100)}-${pct(c.to)} from the top`;

export function studyText(r: Study): string {
  return [
    ...(r.note ? [`Warning: ${r.note}`] : []),
    ...(r.figures.length > 1 ? [`${r.figures.length} figures, from left to right (choose with figure): ${r.figures.map((b, i) => `${i + 1}: [${b.join(', ')}]`).join('; ')}`] : []),
    `Figure: ${r.aspect} times as wide as tall (with everything held or worn). Width around the middle line (a weapon or shield in front counts) at each tenth of the height, top to bottom, as part of the height: ${r.widths.join(', ')}.`,
    ...(r.neck && r.neck < 0.36 ? [`The outline is narrowest at ${pct(r.neck)} from the top. If that is the neck, headSize is about ${(r.neck * 0.92).toFixed(2)} (without hat or tall hair).`] : []),
    'Colors as numbered in the picture; "write" is the value for a design, which is darker because the lights brighten it (velvet needs the seen color):',
    ...r.colors.map((c, i) => `${i + 1}. seen ${c.color}, write ${c.design}, ${pct(c.share)} of the figure, ${range(c)}`),
    ...r.points.map((p) => `Point [${p.at.join(', ')}]: seen ${p.color}, write ${p.design}`),
    'Shadows and highlights of one thing appear as separate colors: use the middle one. Next: write a design, then compare_reference.',
  ].join('\n');
}

export function compareText(r: Comparison): string {
  const [refLight, ownLight] = r.light;
  const [refNeck, ownNeck] = r.neck;
  const out = [`Outline overlap ${pct(r.shape)} (only meaningful in the same pose), colors found ${pct(r.colors)}.`];
  if (r.note) out.push(`Warning: ${r.note}`);
  if (Math.abs(refLight - ownLight) >= 8) out.push(`Overall the character is ${ownLight > refLight ? 'lighter' : 'darker'} than the reference (lightness ${ownLight} against ${refLight} of 100): ${ownLight > refLight ? 'darken' : 'lighten'} the large areas.`);
  if (refNeck && ownNeck && refNeck < 0.42 && ownNeck < 0.42 && Math.abs(refNeck / ownNeck - 1) > 0.12 && Math.abs(refNeck / ownNeck - 1) < 0.45)
    out.push(`The neck sits at ${pct(refNeck)} in the reference and ${pct(ownNeck)} here: ${refNeck > ownNeck ? 'raise' : 'lower'} headSize by about ${pct(Math.abs(refNeck / ownNeck - 1))}, unless hat, hair or pose explain it.`);
  if (r.shape >= 0.7) for (const w of r.widths) out.push(`${range(w)}: ${w.character > w.reference ? 'too wide' : 'too narrow'} here (${w.character} against ${w.reference} of the height).`);
  for (const c of r.missing)
    out.push(`Missing color ${c.color} at ${range(c)} (${pct(c.share)} of the reference, ${pct(c.have)} here)${c.nearest ? `; the nearest there is ${c.nearest}` : ''}. Write ${c.design}.`);
  for (const c of r.extra) out.push(`Not in the reference: ${c.color} at ${range(c)} (${pct(c.share)} of the character).`);
  if (out.length === 1) out.push('No measurable difference left; judge face, hair and details by eye.');
  return out.join('\n');
}
