import { describe, expect, it } from 'vitest';
import {
  generatePixelAnimationClip,
  generatePixelCharacterSprite,
} from '../src/renderer/engine/pixelCharacterGenerator';
import { decodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';
import { createStarterProject } from '../src/shared/presets/starterProject';

describe('v4.0 Pixel Studio — 4/8-Direction Skeleton Character Generator', () => {
  it('generates 8-direction animated RPG characters across 16x16, 32x32, and 64x64 grids with distinct directional & frame silhouettes', () => {
    for (const gridSize of [16, 32, 64]) {
      const sprite = generatePixelCharacterSprite({
        archetype: 'knight',
        gridSize,
        perspective: '3/4-top-down',
        directions: 8,
        animations: ['idle', 'walk', 'run', 'attack', 'jump', 'cast', 'hurt', 'death'],
        outlineStyle: 'selective',
        shadingStyle: 'hue-shifted',
      });

      expect(sprite.gridWidth).toBe(gridSize);
      expect(sprite.gridHeight).toBe(gridSize);
      expect(sprite.directions).toEqual(['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW']);
      expect(Object.keys(sprite.animations)).toHaveLength(8);

      // Verify South vs North vs East frames are visually distinct and non-empty
      const south0 = sprite.animations.walk.framesByDirection.S![0].rleBase64;
      const north0 = sprite.animations.walk.framesByDirection.N![0].rleBase64;
      const east0 = sprite.animations.walk.framesByDirection.E![0].rleBase64;
      const walk1 = sprite.animations.walk.framesByDirection.S![1].rleBase64;
      const walk4 = sprite.animations.walk.framesByDirection.S![4].rleBase64;

      expect(south0).not.toBe(north0);
      expect(south0).not.toBe(east0);
      expect(south0).not.toBe(walk1); // Passing vs left stride
      expect(walk1).not.toBe(walk4);  // Left stride vs right stride

      const decoded = decodePixelGridRle(south0, gridSize, gridSize);
      const nonZero = decoded.reduce((acc, v) => acc + (v > 0 ? 1 : 0), 0);
      expect(nonZero).toBeGreaterThan(gridSize * 2);
    }
  });

  it('supports side-view platformer, isometric, and slime/mage archetypes and compiles cleanly into SceneDrawList', () => {
    const sideMage = generatePixelCharacterSprite({
      archetype: 'mage',
      gridSize: 32,
      perspective: 'side-view',
      directions: ['E', 'W'],
      animations: ['idle', 'cast'],
    });
    expect(sideMage.directions).toEqual(['E', 'W']);
    expect(sideMage.animations.cast.framesByDirection.E!.length).toBe(8);

    const extraClip = generatePixelAnimationClip(
      { archetype: 'slime', gridSize: 32, directions: 4 },
      sideMage.palette,
      'jump'
    );
    expect(extraClip.framesByDirection.S!.length).toBe(8);

    const project = createStarterProject();
    const page = project.pages[0];
    const rootId = page.rootIds[0];
    project.nodes['px-hero'] = {
      id: 'px-hero',
      name: 'Pixel Hero',
      type: 'pixel-sprite',
      parentId: rootId,
      childIds: [],
      visible: true,
      locked: false,
      clipContent: false,
      x: 100,
      y: 100,
      width: 256,
      height: 256,
      rotation: 0,
      sizingHorizontal: 'fixed',
      sizingVertical: 'fixed',
      opacity: 1,
      blendMode: 'normal',
      cornerRadius: 0,
      fills: [],
      strokes: [],
      effects: [],
      pixelSprite: sideMage,
    };
    project.nodes[rootId].childIds.push('px-hero');

    const drawList0 = compileSceneToDrawList(project.nodes[rootId], project, { animationFrame: 0 });
    const drawList8 = compileSceneToDrawList(project.nodes[rootId], project, { animationFrame: 8 });
    const node0 = drawList0.root.children.find((c) => c.id === 'px-hero');
    const node8 = drawList8.root.children.find((c) => c.id === 'px-hero');

    expect(node0?.pixelSpriteFrame?.gridWidth).toBe(32);
    expect(node0?.pixelSpriteFrame?.rleBase64).toBeTruthy();
    expect(node8?.pixelSpriteFrame?.rleBase64).toBeTruthy();
  });
});
