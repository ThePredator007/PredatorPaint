import { describe, expect, it } from 'vitest';
import { presetRecipe, renderPaintedVfx, VFX_ELEMENTS, VfxElement, vfxUnit } from '../src/renderer/engine/paintedVfx';
import { SKILL_KINDS, skillRecipe } from '../src/renderer/engine/vfxSkill';
import { checkPaintedVfx } from '../src/renderer/engine/vfxQuality';
import { buildGameCharacterBundle, buildVfxSkillBundle } from '../src/renderer/export/gameCharacterExporter';
import { PaintedVfxLayer, PaintedVfxRecipe, PredatorProject, SceneNode } from '../src/shared/types/scene';

const LOOKS = ['soft', 'cel', 'original', 'lowpoly', 'anime', 'comic', 'clay', 'flat', 'rendered'] as const;
const full = (r: Partial<PaintedVfxRecipe>): PaintedVfxRecipe => ({ layers: [], frames: 12, fps: 24, loop: false, gridSize: 64, elevation: 40, directions: 1, seed: 1, ...r });
const colors = ['#ffffff', '#ffcc33', '#ee6611', '#771111'];
const codes = (r: PaintedVfxRecipe) => checkPaintedVfx(r).issues.map((i) => i.code);

describe('v8.1 new effects', () => {
  it.each(['thrust', 'fall', 'mist', 'portal'] as const)('draws %s in every look', (type) => {
    const layer: PaintedVfxLayer = { name: 'a', type, colors, size: type === 'thrust' ? 0.1 : 0.8, spread: 0.4, drift: 1.2, up: 0.5 };
    for (const look of LOOKS) {
      const art = renderPaintedVfx(full({ layers: [layer], frames: 4, look }), ['E']);
      expect(art.warnings, look).toEqual([]);
      expect(Math.max(...art.frames.E!.map((f) => f.filter((v, i) => i % 4 === 3 && v > 20).length)), look).toBeGreaterThan(20);
    }
  });

  it('pulls trails and rings to the middle when they go inward', () => {
    const width = (f: Uint8ClampedArray, w: number) => {
      let far = 0;
      for (let i = 0; i < f.length / 4; i++) if (f[i * 4 + 3] > 60) far = Math.max(far, Math.abs((i % w) - w / 2));
      return far;
    };
    for (const type of ['ring', 'trails'] as const) {
      const a = renderPaintedVfx(full({ layers: [{ name: 'a', type, colors, size: type === 'ring' ? 0.7 : 0.03, spread: 0.8, up: 0.5, inward: true }] }), ['E']);
      expect(width(a.frames.E![9], a.width), type).toBeLessThan(width(a.frames.E![2], a.width) * 0.8);
    }
  });
});

describe('v8.1 skills', () => {
  it('has fitting stages for every kind and element', () => {
    for (const kind of SKILL_KINDS) {
      for (const element of Object.keys(VFX_ELEMENTS) as VfxElement[]) {
        const s = skillRecipe(kind, element, 'x', 2);
        expect(s.map((x) => x.skill.stage)).toEqual(kind === 'nova' ? ['cast', 'impact', 'residue'] : ['cast', 'travel', 'impact', 'residue']);
        for (const { layers, frames, skill, loop } of s) {
          expect(frames).toBeLessThanOrEqual(32);
          expect(loop).toBe(kind === 'projectile' && skill.stage === 'travel');
          expect(new Set(layers.map((l) => l.name)).size).toBe(layers.length);
          for (const l of layers) {
            expect(l.colors.length).toBeGreaterThan(1);
            expect(l.size).toBeLessThanOrEqual(3);
          }
        }
      }
    }
    expect(() => skillRecipe('projectile', 'cheese' as VfxElement, 'x')).toThrow(/Unknown element/);
  });

  it.each(['fire', 'ice', 'lightning', 'arcane'] as const)('passes its own check with %s', (element) => {
    for (const s of skillRecipe('projectile', element, 'x')) expect(checkPaintedVfx(full(s)).issues.filter((i) => i.level === 'error'), s.skill.stage).toEqual([]);
  });
});

describe('v8.1 effect check', () => {
  const spark: PaintedVfxLayer = { name: 'a', type: 'fire', colors, size: 0.25, count: 20, spread: 0.4, rise: 0.3, up: 0.4, outline: true };
  it('passes a ready effect', () => expect(checkPaintedVfx(full(presetRecipe('explosion')))).toMatchObject({ pass: true }));
  it('finds a cut-off effect', () => expect(codes(full({ layers: [{ name: 'a', type: 'thrust', colors, size: 0.3, drift: 3, forward: 1.5, up: 0.5 }] }))).toContain('cut-off'));
  it('finds an effect that starts late', () => expect(codes(full({ layers: [{ ...spark, start: 0.6 }] }))).toContain('late-start'));
  it('finds a loop that jumps', () => expect(codes(full({ loop: true, frames: 16, layers: [{ name: 'a', type: 'sigil', colors, size: 0.7, count: 6, thickness: 0.05, spin: 25 }] }))).toContain('loop-jump'));
  it('finds a layer nobody sees', () => {
    const r = checkPaintedVfx(full({ layers: [{ ...spark, name: 'lost', size: 0.005, count: 1, spread: 0, opacity: 0, outline: false }, spark] }));
    expect(r.issues.find((i) => i.code === 'unseen-layer')?.message).toContain('lost');
  });
  it('finds an effect that is as gray as the ground', () => expect(codes(full({ layers: [{ ...spark, type: 'smoke', outline: false, colors: ['#26293a', '#222634', '#1f2330'] }] }))).toContain('faint'));
});

describe('v8.1 Unity feel and skills', () => {
  const nodes: Record<string, SceneNode> = {};
  const assets = { a: { id: 'a', name: 'a', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA' } };
  const project = { nodes, assets } as unknown as PredatorProject;
  const put = (id: string, name: string, recipe: PaintedVfxRecipe, more: object = {}) =>
    (nodes[id] = {
      id, name, type: 'slot', visible: true, x: 0, y: 0, width: 50, height: 50, childIds: [],
      spriteClips: { activeClip: 'effect', pixelsPerUnit: 64, paintedVfx: recipe, clips: { effect: { name: 'effect', fps: recipe.fps, loop: recipe.loop, frames: Array.from({ length: recipe.frames }, () => ({ assetId: 'a', durationFrames: 1 })) } }, ...more },
    } as unknown as SceneNode);
  const json = (files: Array<{ filename: string; content?: string }>, name: string) => JSON.parse(files.find((f) => f.filename === name)!.content!);

  it('gives an effect of its own a hit moment, an end and a component', () => {
    const { files } = buildGameCharacterBundle(put('e', 'Big Boom', full(presetRecipe('explosion'))), project, { includePlayableHtml: false });
    const c = json(files, 'unity_character.json');
    expect(c).toMatchObject({ effect: true, feels: [{ name: 'effect', shake: 0.9, stop: 0.05, light: 2 }] });
    expect(c.endAfter).toBeCloseTo(presetRecipe('explosion').frames / presetRecipe('explosion').fps, 4);
    expect(c.clips[0].events).toEqual([{ time: expect.any(Number), name: 'feel', value: 'effect' }]);
    expect(files.find((f) => f.filename === 'Runtime/PredatorEffect_Big_Boom.cs')!.content).toContain('class PredatorEffect_Big_Boom : MonoBehaviour');
    expect(files.find((f) => f.filename.startsWith('Editor/'))!.content).toContain('AddComponent<PredatorEffect_Big_Boom>');
    const loop = json(buildGameCharacterBundle(put('t', 'Torch', full(presetRecipe('torch'))), project, { includePlayableHtml: false }).files, 'unity_character.json');
    expect(loop).toMatchObject({ endAfter: 0, feels: [] });
  });

  it('leaves characters without such effects as they were', () => {
    const hero = put('h', 'Hero', full(presetRecipe('dust')));
    delete (hero.spriteClips as { paintedVfx?: unknown }).paintedVfx;
    const { files } = buildGameCharacterBundle(hero, project, { includePlayableHtml: false });
    expect(files.some((f) => f.filename.startsWith('Runtime/'))).toBe(false);
    expect(files.find((f) => f.filename.startsWith('Editor/'))!.content).not.toContain('PredatorEffect_');
  });

  it('puts all stages of a skill into one bundle', () => {
    const stages = skillRecipe('projectile', 'fire', 'Fireball');
    stages.forEach((s) => put(s.skill.stage, `Fireball ${s.skill.stage}`, full(s)));
    const group = { id: 'g', name: 'Fireball', type: 'group', childIds: stages.map((s) => s.skill.stage) } as unknown as SceneNode;
    const { files } = buildVfxSkillBundle(group, project);
    const s = json(files, 'unity_skill.json');
    expect(s).toMatchObject({ kind: 'projectile', castNext: 0.5, stages: [{ stage: 'cast' }, { stage: 'travel' }, { stage: 'impact' }, { stage: 'residue' }] });
    expect(s.speed).toBeCloseTo((6.5 * vfxUnit(64, 40)) / 64, 1);
    const names = files.map((f) => f.filename);
    expect(names).toContain('Editor/PredatorSkillImporter_Fireball.cs');
    expect(names).toContain('impact/Editor/PredatorGameCharacterImporter_Fireball_impact.cs');
    expect(new Set(names).size).toBe(names.length);
    nodes.impact.name = 'Fireball cast';
    expect(() => buildVfxSkillBundle(group, project)).toThrow(/different names/);
  });
});
