import { describe, expect, it } from 'vitest';
import { addCharacterClips, generatePixelCharacterSprite, PixelAnimationName } from '../src/renderer/engine/pixelCharacterGenerator';
import { buildEquipmentLayer, builtInItemSpec, customItemSpec, equipmentLayerBox, removeBuiltInWeapon } from '../src/renderer/engine/pixelEquipment';
import { decodePixelGridRle, encodePixelGridRle, flipPixelGridHorizontal } from '../src/renderer/engine/pixelEngine';
import { checkPixelSpriteQuality } from '../src/renderer/engine/pixelQuality';
import { RpgEquipmentKind } from '../src/renderer/engine/rpgAssetEngine';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';
import { createStarterProject } from '../src/shared/presets/starterProject';
import { PixelDirection, PixelSpriteData } from '../src/shared/types/scene';

const hero = (animations: PixelAnimationName[] = ['idle', 'attack'], extra = {}) =>
  generatePixelCharacterSprite({ archetype: 'rogue', gridSize: 64, directions: 8, animations, weapon: 'none', canvasFit: 'expand', ...extra });
const grid = (s: PixelSpriteData, a: string, d: PixelDirection, f: number) =>
  decodePixelGridRle(s.animations[a].framesByDirection[d]![f].rleBase64, s.gridWidth, s.gridHeight);
const count = (g: Uint8Array) => g.reduce((n, v) => n + (v ? 1 : 0), 0);

describe('v5.4 equipment layers', () => {
  it('mirrors joints together with the pixels for left-facing directions', () => {
    const s = hero(['attack', 'death']);
    for (const anim of ['attack', 'death']) {
      for (const [r, l] of [['E', 'W'], ['SE', 'SW'], ['NE', 'NW']] as const) {
        s.animations[anim].framesByDirection[r]!.forEach((f, i) => {
          const a = f.skeleton!;
          const b = s.animations[anim].framesByDirection[l]![i].skeleton!;
          expect(b.grip).toEqual([s.gridWidth - 1 - a.grip![0], a.grip![1]]);
          expect(b.head).toEqual([s.gridWidth - 1 - a.head[0], a.head[1]]);
          expect(b.weaponAngleDeg).toBeCloseTo(180 - a.weaponAngleDeg!, 6);
        });
      }
    }
  });

  it.each(['sword', 'greatsword', 'bow', 'staff', 'dagger', 'axe', 'shield', 'potion'] as RpgEquipmentKind[])(
    'keeps a %s on the hand in every frame, uncut and mirrored',
    (kind) => {
      const c = hero(['idle', 'walk', 'attack', 'death']);
      const layer = buildEquipmentLayer(c, builtInItemSpec(c, 'main-hand', kind, 'steel'));
      expect(checkPixelSpriteQuality(layer)).toMatchObject({ pass: true, profile: 'equipment' });
      const dx = layer.canvasPad!.x - (c.canvasPad?.x ?? 0);
      const dy = layer.canvasPad!.top - (c.canvasPad?.top ?? 0);
      for (const [anim, clip] of Object.entries(c.animations)) {
        clip.framesByDirection.S!.forEach((f, i) => {
          const g = grid(layer, anim, 'S', i);
          const [gx, gy] = f.skeleton!.grip!;
          let near = false;
          for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) near ||= Boolean(g[(gy + dy + y) * layer.gridWidth + gx + dx + x]);
          expect(near, `${anim} ${i}`).toBe(true);
        });
        expect(grid(layer, anim, 'W', 0)).toEqual(flipPixelGridHorizontal(grid(layer, anim, 'E', 0), layer.gridWidth, layer.gridHeight));
      }
    }
  );

  it('hides the item behind the body from behind, and shows a stowed item only there', () => {
    const c = hero(['idle']);
    const hand = buildEquipmentLayer(c, builtInItemSpec(c, 'main-hand', 'shield', 'steel'));
    expect(count(grid(hand, 'idle', 'N', 0))).toBeLessThan(count(grid(hand, 'idle', 'S', 0)));
    const back = buildEquipmentLayer(c, builtInItemSpec(c, 'back', 'greatsword', 'steel'));
    expect(count(grid(back, 'idle', 'N', 0))).toBeGreaterThan(count(grid(back, 'idle', 'S', 0)));
  });

  it('shares world scale and pivot with the character in Unity', () => {
    const c = hero();
    const layer = buildEquipmentLayer(c, builtInItemSpec(c, 'main-hand', 'greatsword', 'fire', 2));
    expect(layer.gridWidth).toBeGreaterThan(c.gridWidth);
    expect(layer.gridHeight - layer.canvasPad!.top - layer.canvasPad!.bottom).toBe(64);
    expect(layer.gridWidth - layer.canvasPad!.x * 2).toBe(64);
    for (const s of [c, layer]) expect(buildPixelSpriteSheetBundle('X', s).unityImporterCs).toContain('spritePixelsPerUnit = 64;');
    const box = equipmentLayerBox({ width: c.gridWidth * 4, height: c.gridHeight * 4 }, c, layer);
    expect(box.x).toBe((c.canvasPad!.x - layer.canvasPad!.x) * 4);
    expect(box.width).toBe(layer.gridWidth * 4);
  });

  it('exports hand sockets that match the mirrored hand', () => {
    const c = hero(['idle']);
    const frames = buildPixelSpriteSheetBundle('X', c).frames;
    const [e, w] = ['E', 'W'].map((d) => frames.find((f) => f.direction === d && f.frameIndex === 0)!.sockets.hand);
    expect(w.x).toBe(c.gridWidth - 1 - e.x);
    expect(Math.abs(Math.abs(w.angleDeg) + Math.abs(e.angleDeg) - 180)).toBeLessThan(0.2);
  });

  it('removes the drawn-in weapon but protects hand-edited pixels', () => {
    const knight = generatePixelCharacterSprite({ archetype: 'knight', gridSize: 64, directions: 4, animations: ['idle'], canvasFit: 'expand' });
    addCharacterClips(knight, [{ name: 'attack', frameCount: 6 }]);
    const bare = removeBuiltInWeapon(knight)!;
    expect(bare.animations.attack.framesByDirection.S).toHaveLength(6);
    expect(count(grid(bare, 'idle', 'S', 0))).toBeLessThan(count(grid(knight, 'idle', 'S', 0)));
    expect(removeBuiltInWeapon(bare)).toBeNull();

    const frame = knight.animations.idle.framesByDirection.S![0];
    const g = decodePixelGridRle(frame.rleBase64, knight.gridWidth, knight.gridHeight);
    g[knight.gridWidth * 30 + 40] = (g[knight.gridWidth * 30 + 40] % knight.palette.length) + 1;
    frame.rleBase64 = encodePixelGridRle(g);
    expect(() => removeBuiltInWeapon(knight)).toThrow(/allowRegenerate/);
    expect(removeBuiltInWeapon(knight, true)).not.toBeNull();
  });

  it('equips custom art on an AI character through anchors, and explains when they are missing', () => {
    const ai = hero(['idle']);
    delete ai.characterRecipe;
    for (const frames of Object.values(ai.animations.idle.framesByDirection)) for (const f of frames!) delete f.skeleton;
    const art = builtInItemSpec(ai, 'main-hand', 'axe', 'gold').item;
    const spec = customItemSpec(ai, 'main-hand', art, { label: 'My axe', grip: [6, 18] });
    expect(() => buildEquipmentLayer(ai, spec)).toThrow(/anchors/);
    spec.anchors = Object.fromEntries(ai.directions.map((d) => [d, { x: 44, y: 44, angleDeg: -30 }]));
    expect(checkPixelSpriteQuality(buildEquipmentLayer(ai, spec)).pass).toBe(true);
  });

  it('draws the layer with the clip and direction of its character', () => {
    const c = hero();
    const project = createStarterProject();
    const root = project.pages[0].rootIds[0];
    const base = { ...project.nodes[root], childIds: [] as string[], type: 'pixel-sprite' as const, fills: [], strokes: [] };
    const layer = buildEquipmentLayer(c, builtInItemSpec(c, 'main-hand', 'sword', 'steel'));
    project.nodes.hero = { ...base, id: 'hero', parentId: root, childIds: ['sword'], pixelSprite: { ...c, activeAnimation: 'attack', activeDirection: 'W' } };
    project.nodes.sword = { ...base, id: 'sword', parentId: 'hero', pixelSprite: layer };
    project.nodes[root].childIds.push('hero');
    const drawn = compileSceneToDrawList(project.nodes[root], project, { animationFrame: 0 }).root.children.find((n) => n.id === 'hero')!.children[0];
    expect(drawn.pixelSpriteFrame?.rleBase64).toBe(layer.animations.attack.framesByDirection.W![0].rleBase64);
  });
});
