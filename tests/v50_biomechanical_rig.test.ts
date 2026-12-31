import { describe, expect, it } from 'vitest';
import { PredatorProject, SceneNode } from '../src/shared/types/scene';
import {
  generateBiomechanicalClip,
  resolveBoneMapFromPrefix,
} from '../src/renderer/engine/skeletalMotionEngine';
import { segmentHumanoidImageToLimbs } from '../src/renderer/engine/autoRigHuman';
import { buildSkeletalPlayableHtml } from '../src/renderer/export/skeletalPlayableExporter';
import { RgbaBuffer } from '../src/renderer/engine/spriteExtractor';

function makeNode(overrides: Partial<SceneNode> & { id: string; name: string; type: SceneNode['type'] }): SceneNode {
  return {
    parentId: null,
    childIds: [],
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    pivotX: 0.5,
    pivotY: 0.5,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    sizingHorizontal: 'fixed',
    sizingVertical: 'fixed',
    opacity: 1,
    blendMode: 'normal',
    cornerRadius: 0,
    fills: [],
    strokes: [],
    effects: [],
    ...overrides,
  };
}

describe('PredatorPaint v5.0 — 60 FPS Biomechanical Skeletal Motion, Auto-Rig & Playable Exporter', () => {
  it('generates true 180-degree out-of-phase alternating leg strides and anatomical knee flexion for run', () => {
    const bones = resolveBoneMapFromPrefix('hero');
    const run = generateBiomechanicalClip({ clip: 'run', bones, style: 'heroic', fps: 24, totalFrames: 24 });

    expect(run.loop).toBe(true);
    expect(run.tracks[bones.thighR].length).toBe(24);
    expect(run.tracks[bones.thighL].length).toBe(24);

    // Check exact 180-degree opposite phase across all frames (thighR + thighL == 0)
    for (let i = 0; i < 24; i++) {
      const rRot = run.tracks[bones.thighR][i].rotation!;
      const lRot = run.tracks[bones.thighL][i].rotation!;
      expect(rRot + lRot).toBeCloseTo(0, 1);

      // Knees bend anatomically (never hyperextend negative!)
      expect(run.tracks[bones.shinR][i].rotation!).toBeGreaterThanOrEqual(4);
      expect(run.tracks[bones.shinL][i].rotation!).toBeGreaterThanOrEqual(4);
    }

    // Verify all other clip types generate cleanly
    for (const c of ['idle', 'walk', 'melee_combo', 'cast', 'dash', 'hurt', 'death'] as const) {
      const g = generateBiomechanicalClip({ clip: c, bones, fps: 24 });
      expect(g.tracks[bones.pelvis].length).toBeGreaterThanOrEqual(8);
      if (c === 'death' || c === 'hurt') expect(g.loop).toBe(false);
    }
  });

  it('segments an A-Pose humanoid silhouette on green screen into 10 anatomical limbs with joint overlap', () => {
    const w = 160;
    const h = 240;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 0;
      data[i + 1] = 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    const paint = (x0: number, y0: number, rw: number, rh: number, r: number, g: number, b: number) => {
      for (let y = y0; y < y0 + rh; y++) {
        for (let x = x0; x < x0 + rw; x++) {
          const off = (y * w + x) * 4;
          data[off] = r;
          data[off + 1] = g;
          data[off + 2] = b;
          data[off + 3] = 255;
        }
      }
    };

    // Synthetic A-Pose Humanoid
    paint(66, 12, 28, 36, 220, 180, 150);  // head
    paint(54, 48, 52, 82, 90, 100, 120);   // torso
    paint(24, 54, 30, 82, 110, 120, 140);  // right arm (left side of image)
    paint(106, 54, 30, 82, 110, 120, 140); // left arm (right side of image)
    paint(52, 128, 26, 102, 70, 80, 95);   // right leg
    paint(82, 128, 26, 102, 70, 80, 95);   // left leg

    const buf: RgbaBuffer = { width: w, height: h, data };
    const seg = segmentHumanoidImageToLimbs(buf, { keyColor: 'green' });

    expect(seg.limbs.length).toBe(10);
    const names = seg.limbs.map((l) => l.limb);
    expect(names).toContain('head');
    expect(names).toContain('torso');
    expect(names).toContain('thigh_r');
    expect(names).toContain('shin_r');
    expect(names).toContain('thigh_l');
    expect(names).toContain('shin_l');
    expect(names).toContain('upper_arm_r');
    expect(names).toContain('forearm_r');

    for (const limb of seg.limbs) {
      expect(limb.pivotX).toBeGreaterThanOrEqual(0.05);
      expect(limb.pivotX).toBeLessThanOrEqual(0.95);
      expect(limb.pivotY).toBeGreaterThanOrEqual(0.05);
      expect(limb.pivotY).toBeLessThanOrEqual(0.95);
    }
  });

  it('builds a standalone 60 FPS Cross-Fade Blending skeletal playable HTML arena', () => {
    const bones = resolveBoneMapFromPrefix('hero');
    const root = makeNode({ id: 'hero_root', name: 'Valkor Rig', type: 'group', width: 220, height: 380, childIds: ['hero_pelvis'] });
    const pelvis = makeNode({ id: 'hero_pelvis', name: 'Pelvis', type: 'group', parentId: 'hero_root', x: 110, y: 205, width: 24, height: 24, childIds: ['hero_torso'] });
    const torso = makeNode({ id: 'hero_torso', name: 'Torso', type: 'image', parentId: 'hero_pelvis', x: -30, y: -90, width: 60, height: 95, imageUrl: 'data:image/png;base64,AAA' });

    const project: PredatorProject = {
      version: '3.0.0',
      revision: 1,
      name: 'v5.0 Skeletal Playable Test',
      activePageId: 'p1',
      pages: [{ id: 'p1', name: 'Rig', rootIds: ['hero_root'], background: '#070910' }],
      nodes: { hero_root: root, hero_pelvis: pelvis, hero_torso: torso },
      tokens: [],
      updatedAt: new Date().toISOString(),
    };

    const res = buildSkeletalPlayableHtml({ rootNode: root, project, bones, heroName: 'Valkor' });
    expect(res.nodeCount).toBe(3);
    expect(res.clipNames).toEqual(['idle', 'run', 'melee_combo', 'dash']);
    expect(res.html).toContain('VALKOR • v5.0 60 FPS SKELETAL ENGINE');
    expect(res.html).toContain('function blendPoses');
  });
});
