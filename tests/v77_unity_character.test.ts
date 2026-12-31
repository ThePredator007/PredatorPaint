import { describe, expect, it } from 'vitest';
import type { PredatorProject, SceneNode } from '../src/shared/types/scene';
import { buildGameCharacterBundle } from '../src/renderer/export/gameCharacterExporter';
import { splitClipName, unityCharacterImporter } from '../src/renderer/export/unityCharacterImporter';

const png = (n: number) => `data:image/png;base64,${n}`;
const frames = (ids: string[], durationFrames = 6, hit = -1) => ids.map((assetId, i) => ({ assetId, durationFrames, events: i === hit ? [{ type: 'hit' as const }] : [] }));

/** 200 x 100 px pictures, shown at half size, foot in the middle of the lower edge. */
function scene() {
  const hero = {
    id: 'h', name: 'Hero', type: 'slot', visible: true, x: 0, y: 0, width: 100, height: 50, pivotX: 0.5, pivotY: 1, childIds: ['fx', 'loop', 'hidden'],
    spriteClips: {
      activeClip: 'idle_S', pixelsPerUnit: 100,
      render3d: { gridWidth: 200, gridHeight: 100, timing: { walk: { moveSpeed: 150 } }, job: { clips: [{ name: 'fall', motion: 'death' }] } },
      clips: {
        idle_S: { name: 'idle_S', fps: 60, loop: true, frames: frames(['a', 'b']) },
        walk_E: { name: 'walk_E', fps: 60, loop: true, frames: frames(['a']) },
        slash_NE: { name: 'slash_NE', fps: 60, loop: false, frames: frames(['a', 'b', 'a'], 6, 1) },
        fall_S: { name: 'fall_S', fps: 60, loop: false, frames: frames(['b']) },
      },
    },
  };
  const effect = (id: string, name: string, clip: string, loop: boolean, more: object = {}) => ({
    id, name: `Hero - ${name}`, type: 'slot', visible: true, x: 25, y: 25, width: 50, height: 50, pivotX: 0.5, pivotY: 0.5, childIds: [],
    spriteClips: { activeClip: clip, followsParent: true, paintedVfx: { width: 100, clip: clip.split('_')[0] }, clips: { [clip]: { name: clip, fps: 10, loop, frames: frames(['f', 'g', 'f', 'g'], 1) } }, ...more },
  });
  const nodes = { h: hero, fx: effect('fx', 'fire slash', 'slash_NE', false), loop: effect('loop', 'burning', 'idle_S', true, { behindParent: true }), hidden: { ...effect('hidden', 'old', 'idle_S', true), visible: false } };
  const assets = Object.fromEntries(['a', 'b', 'f', 'g'].map((id, i) => [id, { id, name: id, mimeType: 'image/png', dataUrl: png(i) }]));
  return { node: hero as unknown as SceneNode, project: { nodes, assets } as unknown as PredatorProject };
}

describe('v7.7 Unity characters', () => {
  const { node, project } = scene();
  const bundle = buildGameCharacterBundle(node, project, { includePlayableHtml: false });
  const data = JSON.parse(bundle.files.find((f) => f.filename === 'unity_character.json')!.content!);
  const clip = (name: string) => data.clips.find((c: { name: string }) => c.name === name);
  const track = (name: string, layer: string) => clip(name).tracks.find((t: { layer: string }) => t.layer === layer);

  it('reads motion and direction out of a clip name', () => {
    expect(splitClipName('idle-to-run_NW')).toEqual({ motion: 'idle-to-run', direction: 'NW' });
    expect(splitClipName('FALLS')).toEqual({ motion: 'FALLS', direction: '' });
  });

  it('writes clips with direction, speed, hits and what comes after them', () => {
    expect(clip('walk_E')).toMatchObject({ motion: 'walk', dirX: 1, dirY: 0, loop: true, moveSpeed: 1.5 });
    expect(clip('slash_NE')).toMatchObject({ stay: false, events: [{ time: 0.1, name: 'hit', value: 'slash' }] });
    expect(clip('fall_S').stay).toBe(true); // its motion is death
    const files = new Set(bundle.files.map((f) => f.filename));
    for (const c of data.clips) for (const t of c.tracks) for (const k of t.keys) if (k.sprite) expect(files).toContain(k.sprite);
  });

  it('takes attached effects along, in place and in time', () => {
    expect(bundle.effects).toEqual(['fire_slash', 'burning']);
    expect(data.layers[0]).toMatchObject({ pixelsPerUnit: 100, x: 0, y: 0, order: 1 });
    expect(data.layers[1].order).toBe(-1);
    // The one-shot outlives the 0.3 s of the slash; the loop is cut to the 0.2 s of idle.
    expect(clip('slash_NE').length).toBe(0.4);
    expect(track('idle_S', 'burning').keys.map((k: { time: number }) => k.time)).toEqual([0, 0.1]);
    expect(bundle.files.filter((f) => f.filename.startsWith('effects/fire_slash/'))).toHaveLength(2); // equal pictures once
  });

  it('escapes the C# text once, not twice', () => {
    const code = unityCharacterImporter('PredatorGameCharacterImporter_Hero', 'Hero');
    expect(code).toContain('.Replace("\\\\", "/")');
    expect(code).not.toContain('undefined');
  });
});
