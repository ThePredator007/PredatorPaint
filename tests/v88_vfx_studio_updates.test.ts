import { describe, expect, it } from 'vitest';
import {
  generatePixelVfxSprite,
  PIXEL_VFX_ELEMENTS,
  PIXEL_VFX_PRESETS,
} from '../src/renderer/engine/pixelVfxGenerator';
import { decodePixelGridRle } from '../src/renderer/engine/pixelEngine';
import { EMITTER_PRESET_LIST, getEmitterPresetConfig } from '../src/renderer/engine/emitterPresets';
import { compileSceneToDrawList, evaluateParticlesAtFrame } from '../src/renderer/engine/sceneDrawList';
import {
  composePaintedVfxFromPrompt,
  createEmitterInStudio,
  createPaintedVfxInStudio,
  createVfxSkillInStudio,
  updatePaintedVfxInStudio,
} from '../src/renderer/bridge/vfxCommands';
import { renderPaintedVfx } from '../src/renderer/engine/paintedVfx';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { createStarterProject } from '../src/shared/presets/starterProject';

describe('v8.8 Full VFX Studio & Effect Creation Upgrades', () => {
  it('generates all 20 Pixel VFX presets across extended 13 element palettes with distinct multi-frame motion', () => {
    expect(PIXEL_VFX_PRESETS.length).toBe(20);
    expect(PIXEL_VFX_ELEMENTS.length).toBe(13);

    for (let i = 0; i < PIXEL_VFX_PRESETS.length; i++) {
      const preset = PIXEL_VFX_PRESETS[i];
      const element = PIXEL_VFX_ELEMENTS[i % PIXEL_VFX_ELEMENTS.length];
      const sprite = generatePixelVfxSprite({
        preset,
        element,
        gridSize: 32,
      });
      const clip = sprite.animations[preset];
      expect(clip).toBeDefined();
      const frames = clip.framesByDirection.S!;
      expect(frames.length).toBeGreaterThanOrEqual(6);

      const mid = Math.floor(frames.length / 2);
      expect(frames[0].rleBase64).not.toBe(frames[mid].rleBase64);
      const grid = decodePixelGridRle(frames[mid].rleBase64, 32, 32);
      const filled = grid.reduce((acc, v) => acc + (v > 0 ? 1 : 0), 0);
      expect(filled, `${preset} (${element})`).toBeGreaterThan(8);
    }
  });

  it('honors pixelFrameOverride in compileSceneToDrawList so F1..Fn preview exact selected pixel frames', () => {
    const project = createStarterProject();
    useEditorStore.getState().loadProject(project);
    const vfxSprite = generatePixelVfxSprite({ preset: 'explosion', gridSize: 32 });
    const node = useEditorStore.getState().createNode({
      type: 'pixel-sprite',
      name: 'Test Explosion',
      parentId: 'frame-main-menu',
      x: 100,
      y: 100,
      width: 128,
      height: 128,
      pixelSprite: vfxSprite,
    });

    const latestProject = useEditorStore.getState().project;
    const rootFrame = latestProject.nodes['frame-main-menu'];
    const frames = vfxSprite.animations.explosion.framesByDirection.S!;

    const drawF0 = compileSceneToDrawList(rootFrame, latestProject, {
      pixelFrameOverride: { nodeId: node.id, frameIndex: 0 },
    });
    const drawF4 = compileSceneToDrawList(rootFrame, latestProject, {
      pixelFrameOverride: { nodeId: node.id, frameIndex: 4 },
    });

    const c0 = drawF0.root.children.find((c) => c.id === node.id)!;
    const c4 = drawF4.root.children.find((c) => c.id === node.id)!;
    expect(c0.pixelSpriteFrame?.rleBase64).toBe(frames[0].rleBase64);
    expect(c4.pixelSpriteFrame?.rleBase64).toBe(frames[4].rleBase64);
    expect(c0.pixelSpriteFrame?.rleBase64).not.toBe(c4.pixelSpriteFrame?.rleBase64);
  });

  it('provides accurate physics and additive glow for all 12 particle emitter presets', () => {
    expect(EMITTER_PRESET_LIST.length).toBe(12);

    const rain = getEmitterPresetConfig('rain');
    expect(rain.directionAngle).toBeGreaterThan(45);
    expect(rain.gravityY).toBeGreaterThan(0);

    const embers = getEmitterPresetConfig('embers');
    expect(embers.directionAngle).toBe(-90);
    expect(embers.blendMode).toBe('lighter');

    for (const item of EMITTER_PRESET_LIST) {
      const cfg = getEmitterPresetConfig(item.id);
      const pts = evaluateParticlesAtFrame(cfg, 12, 640, 480);
      expect(pts?.length ?? 0, item.id).toBeGreaterThan(0);
      if (cfg.blendMode === 'lighter') {
        expect(pts![0].additive).toBe(true);
      }
    }
  });

  it('synthesizes bespoke multi-layer Painted VFX from Turkish & English natural-language prompts', () => {
    const tr = composePaintedVfxFromPrompt(
      'mor yıldırım sütunu, yerde büyü çemberi, dönen enerji şeritleri ve şok halkası'
    );
    expect(tr.element).toBe('lightning');
    const types = tr.layers.map((l) => l.type);
    expect(types).toContain('sigil');
    expect(types).toContain('ring');
    expect(types).toContain('beam');
    expect(types).toContain('bolt');
    expect(types).toContain('ribbon');

    const rendered = renderPaintedVfx(
      {
        layers: tr.layers,
        frames: tr.frames,
        fps: tr.fps,
        loop: tr.loop,
        gridSize: 96,
        elevation: 40,
        directions: 1,
        seed: 1,
      },
      ['S']
    );
    expect(rendered.frames.S).toHaveLength(tr.frames);
  });

  it('creates, live-edits layers, and auto-starts timeline playback in VFX Studio mode', () => {
    useEditorStore.getState().loadProject(createStarterProject());
    useEditorStore.getState().setWorkspaceMode('vfx');
    expect(useEditorStore.getState().workspaceMode).toBe('vfx');

    const vfxNode = createPaintedVfxInStudio({
      preset: 'meteor',
      element: 'arcane',
      look: 'anime',
      gridSize: 96,
    });
    expect(vfxNode.spriteClips?.paintedVfx?.look).toBe('anime');
    expect(useEditorStore.getState().isPlayingAnimation).toBe(true);

    const beforeCount = vfxNode.spriteClips!.paintedVfx!.layers.length;
    const updated = updatePaintedVfxInStudio(vfxNode.id, {
      element: 'ice',
      layers: [
        ...vfxNode.spriteClips!.paintedVfx!.layers,
        {
          name: 'extra-rays',
          type: 'rays',
          colors: ['#ffffff', '#38bdf8', '#1d4ed8'],
          size: 0.14,
          count: 10,
          rise: 1.3,
        },
      ],
    });
    expect(updated.spriteClips!.paintedVfx!.layers.length).toBe(beforeCount + 1);

    const skillGroup = createVfxSkillInStudio({
      kind: 'nova',
      element: 'holy',
      gridSize: 96,
    });
    expect(skillGroup.childIds.length).toBe(3);

    const emitterNode = createEmitterInStudio('snow');
    expect(emitterNode.type).toBe('emitter');
    expect(emitterNode.emitter?.preset).toBe('snow');
  });
});
