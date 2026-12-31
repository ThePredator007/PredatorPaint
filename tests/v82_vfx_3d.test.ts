import { describe, expect, it } from 'vitest';
import { PAINTED_VFX_PRESETS, presetRecipe } from '../src/renderer/engine/paintedVfx';
import { buildVfx3d } from '../src/renderer/engine/vfx3d';
import { skillRecipe } from '../src/renderer/engine/vfxSkill';
import { buildVfx3dBundle, buildVfxSkillBundle } from '../src/renderer/export/gameCharacterExporter';
import { PaintedVfxLayer, PaintedVfxRecipe, PredatorProject, SceneNode } from '../src/shared/types/scene';

const full = (r: Partial<PaintedVfxRecipe>): PaintedVfxRecipe => ({ layers: [], frames: 8, fps: 16, loop: false, gridSize: 48, elevation: 40, directions: 1, seed: 1, ...r });
const colors = ['#ffffff', '#ffcc33', '#ee6611', '#771111'];
const layer = (type: PaintedVfxLayer['type'], more: Partial<PaintedVfxLayer> = {}): PaintedVfxLayer => ({ name: type, type, colors, size: 0.4, ...more });
const node = (id: string, name: string, paintedVfx?: PaintedVfxRecipe) => ({ id, name, childIds: [], spriteClips: { activeClip: 'effect', clips: {}, paintedVfx } }) as unknown as SceneNode;
const toPng = () => 'data:image/png;base64,AA';

describe('v8.2 effects for 3D games', () => {
  it.each(Object.keys(PAINTED_VFX_PRESETS))('takes %s apart without losing a layer', (name) => {
    const r = full({ ...presetRecipe(name), gridSize: 96 });
    const { cards, particles, warnings } = buildVfx3d(r);
    expect(warnings).toEqual([]);
    const kept = cards.reduce((n, c) => n + c.layers.length, 0) + particles.length;
    expect(kept).toBe(r.layers.length);
    expect(new Set([...cards, ...particles].map((p) => p.name)).size).toBe(cards.length + particles.length);
    for (const c of cards) expect(c.frames).toHaveLength(r.frames);
    for (const p of particles) for (const v of Object.values(p)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
  });

  it('puts every layer where it belongs in space', () => {
    const { cards } = buildVfx3d(full({ layers: [
      layer('ring'), layer('slash', { up: 0.5, tilt: 12, thickness: 0.2 }), layer('beam', { up: 0.5, drift: 1.5, size: 0.1 }), layer('flash', { forward: 1, up: 0.4 }), layer('portal', { up: 0.9 }),
    ] }));
    const of = (n: string) => cards.find((c) => c.name === n)!;
    expect(of('ring')).toMatchObject({ mode: 'flat', y: 0 });
    expect(of('slash')).toMatchObject({ mode: 'swing', y: 0.5, tilt: 12 });
    expect(of('beam')).toMatchObject({ mode: 'axis', y: 0.5, z: 0 });
    expect(of('flash')).toMatchObject({ mode: 'camera', y: 0.4, z: 1 });
    expect(of('portal')).toMatchObject({ mode: 'upright', y: 0 });
    expect(of('ring').order).toBeLessThan(of('slash').order);
  });

  it('draws the ground round from above and fades light into the floor', () => {
    const { cards: [ring] } = buildVfx3d(full({ layers: [layer('ring', { size: 0.8 })] }));
    expect(ring.width / ring.height).toBeCloseTo(1, 0);
    const { cards: [glow] } = buildVfx3d(full({ layers: [layer('glow', { size: 0.8, up: 0.1 })] }));
    const f = glow.frames[4]!;
    const row = (y: number) => Math.max(...f.slice(y * glow.width * 4, (y + 1) * glow.width * 4).filter((_, i) => i % 4 === 3));
    const ground = Math.round(glow.pivot.y + 0.1 * Math.cos(Math.PI / 9) * glow.unit);
    expect(row(Math.round(ground - 0.3 * glow.unit))).toBeGreaterThan(20);
    expect(row(Math.min(glow.height - 1, Math.ceil(ground + 0.18 * glow.unit)))).toBeLessThan(3);
  });

  it('throws trails so that they land again after their life', () => {
    const { particles: [p] } = buildVfx3d(full({ layers: [layer('trails', { size: 0.03, count: 9, spread: 1, rise: 0.5 })] }));
    const end = ((p.upMin + p.upMax) / 2) * p.life - (p.gravity * p.life ** 2) / 2;
    expect(Math.abs(end)).toBeLessThan(0.1);
    expect(p).toMatchObject({ loop: false, count: 9, shape: 'circle' });
    const inward = buildVfx3d(full({ layers: [layer('trails', { size: 0.03, spread: 0.8, up: 0.5, inward: true })] })).particles[0];
    expect(inward.out * inward.life).toBeCloseTo(-inward.radius);
  });

  it('keeps clouds with a contour painted unless asked otherwise', () => {
    const r = full({ layers: [layer('smoke', { outline: true, size: 0.2 }), layer('sparks', { size: 0.03, name: 's' })] });
    expect(buildVfx3d(r).particles.map((p) => p.name)).toEqual(['s']);
    expect(buildVfx3d(r, 'all').cards).toHaveLength(0);
    expect(buildVfx3d(r, 'none').particles).toHaveLength(0);
  });

  it('writes a prefab bundle in meters', () => {
    const { files } = buildVfx3dBundle(node('b', 'Big Boom', full(presetRecipe('explosion'))), { toPng, height: 2 });
    const names = files.map((f) => f.filename);
    const data = JSON.parse(files.find((f) => f.filename === 'unity_character.json')!.content!);
    expect(names).toEqual(expect.arrayContaining(['Runtime/PredatorFacing_Big_Boom.cs', 'Runtime/PredatorEffect_Big_Boom.cs', 'Shaders/PredatorPaintGlow3D.shader']));
    for (const t of data.clips[0].tracks) for (const k of t.keys) if (k.sprite) expect(names).toContain(k.sprite);
    for (const p of data.particles) expect(names).toContain(p.picture);
    expect(data.feels[0]).toMatchObject({ name: 'effect', shake: 0.9 });
    const code = files.find((f) => f.filename.startsWith('Editor/'))!.content!;
    expect(code).toContain('Make3D(go, c, root);');
    expect(code).not.toMatch(/undefined|\$\{/);
    expect(() => buildVfx3dBundle(node('h', 'Hero'), { toPng })).toThrow(/no painted effect/);
  });

  it('writes a skill for 3D and leaves the 2D one alone', () => {
    const nodes = Object.fromEntries(skillRecipe('projectile', 'fire', 'F').map((s) => [s.skill.stage, node(s.skill.stage, `F ${s.skill.stage}`, full(s))]));
    const group = { id: 'g', name: 'F', childIds: Object.keys(nodes) } as unknown as SceneNode;
    const { files } = buildVfxSkillBundle(group, { nodes, assets: {} } as unknown as PredatorProject, { threeD: { toPng, height: 2 } });
    expect(JSON.parse(files.find((f) => f.filename === 'unity_skill.json')!.content!).speed).toBe(13);
    expect(files.find((f) => f.filename === 'Runtime/PredatorSkill_F.cs')!.content).toContain('Quaternion.LookRotation(to)');
  });
});
