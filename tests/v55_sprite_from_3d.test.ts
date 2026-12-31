import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';
import { generatePixelCharacterSprite } from '../src/renderer/engine/pixelCharacterGenerator';
import { describe, expect, it } from 'vitest';
import { buildGameCharacterBundle } from '../src/renderer/export/gameCharacterExporter';
import { buildEquipmentLayer, builtInItemSpec } from '../src/renderer/engine/pixelEquipment';
import { decodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { cutRenderFrame, pixelSpriteFromRender, type RenderManifest, type RgbaImage } from '../src/renderer/engine/renderedSprites';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { mergeManifests, splitClips } from '../mcp-server/src/render3d';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { PixelDirection, PixelSkeletonJoints } from '../src/shared/types/scene';

const SIZE = 32;
const SS = 4;
const DIRS: PixelDirection[] = ['S', 'N'];

function joints(behind: boolean): PixelSkeletonJoints {
  return {
    head: [16, 6], neck: [16, 9], hips: [16, 18], leftHand: [12, 16], rightHand: [18, 16], leftFoot: [13, 27], rightFoot: [19, 27],
    grip: [18, 16], weaponAngleDeg: -60, offGrip: [12, 16], offAngleDeg: -120, gripBehind: behind, offGripBehind: behind,
  };
}

/** A red block (10..22, 5..28) with a 2px green gem; each frame and direction shifts by one pixel. */
function render(): { manifest: RenderManifest; atlas: RgbaImage } {
  const frames = 2;
  const width = SIZE * SS * frames;
  const height = SIZE * SS * DIRS.length;
  const data = new Uint8ClampedArray(width * height * 4);
  DIRS.forEach((_, row) => {
    for (let f = 0; f < frames; f++) {
      for (let y = 5 * SS; y < 28 * SS; y++) {
        for (let x = (10 + f) * SS; x < (22 + f) * SS; x++) {
          const gem = y >= 10 * SS && y < 12 * SS && x >= (14 + f) * SS && x < (16 + f) * SS;
          data.set(gem ? [30, 220, 60, 255] : [200, 40 + row * 30, 40, 255], ((row * SIZE * SS + y) * width + f * SIZE * SS + x) * 4);
        }
      }
    }
  });
  return {
    atlas: { data, width, height },
    manifest: {
      gridWidth: SIZE, gridHeight: SIZE, supersample: SS, directions: DIRS, canvasPad: { x: 0, top: 0, bottom: 0 }, pivotFromBottom: 4,
      clips: [{ name: 'idle', file: 'idle.png', frames, fps: 8, loop: true, skeleton: { S: [joints(false), joints(false)], N: [joints(true), joints(true)] } }],
    },
  };
}

describe('v5.5 sprites from 3D renders', () => {
  it('maps atlas rows and columns to directions and frames with one shared palette', () => {
    const { manifest, atlas } = render();
    const s = pixelSpriteFromRender(manifest, [atlas], { outlineStyle: 'none' });
    expect(s.palette).toHaveLength(3);
    const at = (d: PixelDirection, f: number, x: number, y: number) => {
      const v = decodePixelGridRle(s.animations.idle.framesByDirection[d]![f].rleBase64, SIZE, SIZE)[y * SIZE + x];
      return v ? parseInt(s.palette[v - 1].slice(1), 16) : null;
    };
    expect(at('S', 0, 10, 20)).not.toBeNull();
    expect(at('S', 1, 10, 20)).toBeNull();
    expect(at('S', 1, 22, 20)).not.toBeNull();
    expect(at('S', 0, 12, 20)).not.toBe(at('N', 0, 12, 20));
    expect((at('S', 0, 14, 10)! >> 8) & 255).toBeGreaterThan(180); // the small gem keeps its own color
  });

  it('snaps to a locked palette and rejects a wrong atlas size', () => {
    const { manifest, atlas } = render();
    expect(pixelSpriteFromRender(manifest, [atlas], { lockPalette: ['#ff0000', '#00ff00'], outlineStyle: 'none' }).palette).toEqual(['#ff0000', '#00ff00']);
    expect(() => pixelSpriteFromRender({ ...manifest, gridWidth: 40 }, [atlas])).toThrow(/expected/);
  });

  it('uses the real hand depth from 3D when equipping', () => {
    const { manifest, atlas } = render();
    const s = pixelSpriteFromRender(manifest, [atlas], { outlineStyle: 'none' });
    const layer = buildEquipmentLayer(s, builtInItemSpec(s, 'main-hand', 'sword', 'steel'));
    const count = (d: PixelDirection) =>
      decodePixelGridRle(layer.animations.idle.framesByDirection[d]![0].rleBase64, layer.gridWidth, layer.gridHeight).filter(Boolean).length;
    expect(count('N')).toBeLessThan(count('S'));
  });

  it('cuts full-color frames and exports them to Unity with a shared scale and pivot', () => {
    const { manifest, atlas } = render();
    const cut = cutRenderFrame(manifest, 0, atlas, 1, 1);
    expect([cut.width, cut.height]).toEqual([SIZE * SS, SIZE * SS]);
    expect([...cut.data.slice((20 * SS * cut.width + 12 * SS) * 4, (20 * SS * cut.width + 12 * SS) * 4 + 4)]).toEqual([200, 70, 40, 255]);

    const project = createStarterProject();
    const base = Object.values(project.nodes)[0];
    const clips = { idle_S: { name: 'idle_S', fps: 24, loop: true, frames: [{ assetId: 'data:image/png;base64,AA==', durationFrames: 2 }] } };
    const unity = (pixelsPerUnit?: number) =>
      JSON.parse(buildGameCharacterBundle({ ...base, pivotX: 0.5, pivotY: 0.9, spriteClips: { activeClip: 'idle_S', clips, pixelsPerUnit } }, project).files.find((f) => f.filename === 'unity_character.json')!.content!);
    expect(unity(192)).toMatchObject({ pixelsPerUnit: 192, pivotX: 0.5, pivotY: 0.1 });
    expect(unity().pixelsPerUnit).toBe(100);
  });

  it('plays the clip of the character on a worn 3D item', () => {
    const project = createStarterProject();
    const root = project.pages[0].rootIds[0];
    const base = { ...project.nodes[root], childIds: [] as string[], type: 'slot' as const, fills: [], strokes: [] };
    const set = (tag: string) => ({
      activeClip: 'idle_S',
      clips: Object.fromEntries(['idle_S', 'attack_W'].map((n) => [n, { name: n, fps: 24, loop: true, frames: [{ assetId: `data:${tag}_${n}`, durationFrames: 1 }] }])),
    });
    project.nodes.hero = { ...base, id: 'hero', parentId: root, childIds: ['sword'], spriteClips: { ...set('hero'), activeClip: 'attack_W' } };
    project.nodes.sword = { ...base, id: 'sword', parentId: 'hero', spriteClips: { ...set('sword'), equipment3d: { slot: 'main-hand', label: 'sword' } } };
    project.nodes[root].childIds.push('hero');
    const hero = compileSceneToDrawList(project.nodes[root], project, { animationFrame: 0 }).root.children.find((n) => n.id === 'hero')!;
    expect(hero.imageUrl).toBe('data:hero_attack_W');
    expect(hero.children[0].imageUrl).toBe('data:sword_attack_W');
  });

  it('splits clips between render processes and joins them back in order', () => {
    const clips = [{ name: 'idle', frames: 4 }, { name: 'walk', frames: 8 }, { name: 'run', frames: 8 }, { name: 'attack', frames: 10 }];
    expect(splitClips(clips, 1)).toHaveLength(1);
    const groups = splitClips(clips, 24);
    expect(groups).toHaveLength(3);
    expect(groups.flat().sort()).toEqual(['attack', 'idle', 'run', 'walk']);
    const layer = (names: string[]) => ({ gridWidth: 64, clips: names.map((name) => ({ name })) });
    const merged = mergeManifests(groups.map((g) => ({ warnings: [], body: layer(g), items: [layer(g)] })), clips.map((c) => c.name));
    expect(merged.body.clips.map((c: any) => c.name)).toEqual(['idle', 'walk', 'run', 'attack']);
    expect(merged.items[0].clips).toHaveLength(4);
    expect(mergeManifests([{ body: null, items: [layer(['idle'])] }], ['idle']).body).toBeNull();
  });

  it('writes a valid C# class name for layers whose name contains a dash', () => {
    const sprite = generatePixelCharacterSprite({ archetype: 'warrior', gridSize: 32, directions: ['S'], animations: ['idle'] } as any);
    const text = buildPixelSpriteSheetBundle('Hero - ice axe', sprite).unityImporterCs;
    const name = /public static class (\S+)/.exec(text)?.[1];
    expect(name).toMatch(/^PredatorPixelImporter_\w+$/);
  });
});
