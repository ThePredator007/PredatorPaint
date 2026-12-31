import { describe, expect, it } from 'vitest';
import { PredatorProject, SceneNode } from '../src/shared/types/scene';
import {
  buildNodeLocalMatrix,
  applyMat2D,
  compileSceneToDrawList,
  computeWorldMatricesAtFrame,
} from '../src/renderer/engine/sceneDrawList';
import {
  buildSkeletonTemplate,
  computeWorldLockedPivotUpdate,
  evaluateFullRigOverrides,
} from '../src/renderer/engine/rigEngine';
import {
  buildSkinnedGridMesh,
  evaluateSkinnedMeshLocalVertices,
} from '../src/renderer/engine/meshEngine';
import {
  analyzeOpaqueJointAnchors,
  extractConnectedSpriteParts,
  removeBackgroundChromaKey,
  RgbaBuffer,
} from '../src/renderer/engine/spriteExtractor';
import { exportRigBundle } from '../src/renderer/export/rigExporter';

function makeBaseNode(overrides: Partial<SceneNode> & { id: string; name: string; type: SceneNode['type'] }): SceneNode {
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

function makeTestProject(nodes: SceneNode[], timelinePatch: Partial<NonNullable<PredatorProject['pages'][0]['timeline']>> = {}): PredatorProject {
  const nodeMap: Record<string, SceneNode> = {};
  for (const n of nodes) nodeMap[n.id] = n;
  const rootId = nodes[0].id;
  return {
    version: '3.0.0',
    revision: 1,
    name: 'v4.5 Rig Test',
    activePageId: 'page-1',
    pages: [
      {
        id: 'page-1',
        name: 'Rig Stage',
        rootIds: [rootId],
        background: '#090b12',
        timeline: {
          fps: 24,
          totalFrames: 48,
          currentFrame: 0,
          loop: true,
          stageWidth: 960,
          stageHeight: 720,
          activeCelLayerId: 'cel-1',
          onionSkin: { enabled: false, prevFrames: 1, nextFrames: 1, opacity: 0.25 },
          celLayers: [],
          cameraKeyframes: [],
          nodeKeyframes: {},
          shots: [],
          ...timelinePatch,
        },
      },
    ],
    nodes: nodeMap,
    tokens: [],
    updatedAt: new Date().toISOString(),
  };
}

describe('PredatorPaint v4.5 — 2.5D Rigging, Skinned Mesh, Spring Physics & Sprite Extractor', () => {
  it('computeWorldLockedPivotUpdate preserves visual corner positions with <0.01px drift', () => {
    const node = makeBaseNode({
      id: 'arm',
      name: 'Arm',
      type: 'image',
      x: 120,
      y: 80,
      width: 200,
      height: 120,
      rotation: 37,
      pivotX: 0.5,
      pivotY: 0.5,
      scaleX: 1.15,
      scaleY: 0.9,
    });

    const oldMat = buildNodeLocalMatrix({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      pivotX: node.pivotX!,
      pivotY: node.pivotY!,
      rotationDeg: node.rotation,
      scaleX: node.scaleX!,
      scaleY: node.scaleY!,
      skewXDeg: 0,
      skewYDeg: 0,
    });
    const oldCorner = applyMat2D(oldMat, 200, 120);

    const updated = computeWorldLockedPivotUpdate(node, 0.14, 0.28);
    const newMat = buildNodeLocalMatrix({
      x: updated.x,
      y: updated.y,
      width: node.width,
      height: node.height,
      pivotX: updated.pivotX,
      pivotY: updated.pivotY,
      rotationDeg: node.rotation,
      scaleX: node.scaleX!,
      scaleY: node.scaleY!,
      skewXDeg: 0,
      skewYDeg: 0,
    });
    const newCorner = applyMat2D(newMat, 200, 120);

    expect(Math.hypot(newCorner.x - oldCorner.x, newCorner.y - oldCorner.y)).toBeLessThan(0.01);
  });

  it('enforces 2-Bone IK joint angle limits, FK/IK mix, and Transform/Aim rig constraints', () => {
    const stage = makeBaseNode({ id: 'stage', name: 'Stage', type: 'frame', width: 960, height: 720, childIds: ['upper', 'pauldron', 'target'] });
    const upper = makeBaseNode({ id: 'upper', name: 'Upper', type: 'bone', parentId: 'stage', x: 300, y: 300, width: 80, height: 14, pivotX: 0, pivotY: 0.5, boneLength: 80, childIds: ['mid'] });
    const mid = makeBaseNode({ id: 'mid', name: 'Mid', type: 'bone', parentId: 'upper', x: 80, y: 0, width: 70, height: 14, pivotX: 0, pivotY: 0.5, boneLength: 70, childIds: ['end'] });
    const end = makeBaseNode({ id: 'end', name: 'End', type: 'bone', parentId: 'mid', x: 70, y: 0, width: 14, height: 14, pivotX: 0, pivotY: 0.5 });
    const pauldron = makeBaseNode({ id: 'pauldron', name: 'Pauldron', type: 'image', parentId: 'stage', x: 290, y: 280, width: 60, height: 50, rotation: 0 });
    const target = makeBaseNode({ id: 'target', name: 'Target', type: 'ellipse', parentId: 'stage', x: 320, y: 310, width: 16, height: 16 });

    const project = makeTestProject([stage, upper, mid, end, pauldron, target], {
      ikConstraints: [
        {
          id: 'ik-1',
          rootNodeId: 'upper',
          midNodeId: 'mid',
          endNodeId: 'end',
          targetNodeId: 'target',
          bendDirection: 1,
          minMidAngle: -90,
          maxMidAngle: 45,
          mix: 1,
          enabled: true,
        },
      ],
      rigConstraints: [
        {
          id: 'rc-pauldron',
          type: 'transform',
          sourceNodeId: 'pauldron',
          targetNodeId: 'upper',
          rotateMix: 0.25,
          minAngle: -20,
          maxAngle: 20,
          enabled: true,
        },
      ],
    });

    const ov = evaluateFullRigOverrides(project, 0, 'stage');
    expect(ov['mid']?.rotationDeg).toBeDefined();
    expect(ov['mid']!.rotationDeg!).toBeGreaterThanOrEqual(-90);
    expect(ov['mid']!.rotationDeg!).toBeLessThanOrEqual(45);

    expect(ov['pauldron']?.rotationDeg).toBeDefined();
    expect(ov['pauldron']!.rotationDeg!).toBeGreaterThanOrEqual(-20);
    expect(ov['pauldron']!.rotationDeg!).toBeLessThanOrEqual(20);
  });

  it('simulates deterministic Spring Bone physics that reacts to root acceleration', () => {
    const stage = makeBaseNode({ id: 'stage', name: 'Stage', type: 'frame', width: 960, height: 720, childIds: ['hero'] });
    const hero = makeBaseNode({ id: 'hero', name: 'Hero', type: 'group', parentId: 'stage', x: 200, y: 200, childIds: ['c1'] });
    const c1 = makeBaseNode({ id: 'c1', name: 'Cape 1', type: 'bone', parentId: 'hero', x: 0, y: 0, width: 50, height: 12, pivotX: 0, pivotY: 0.5, rotation: 135, childIds: ['c2'] });
    const c2 = makeBaseNode({ id: 'c2', name: 'Cape 2', type: 'bone', parentId: 'c1', x: 50, y: 0, width: 50, height: 12, pivotX: 0, pivotY: 0.5, rotation: 5, childIds: ['c3'] });
    const c3 = makeBaseNode({ id: 'c3', name: 'Cape 3', type: 'bone', parentId: 'c2', x: 50, y: 0, width: 50, height: 12, pivotX: 0, pivotY: 0.5, rotation: 5 });

    const project = makeTestProject([stage, hero, c1, c2, c3], {
      nodeKeyframes: {
        hero: [
          { frame: 0, x: 200, y: 200, easing: 'in-out' },
          { frame: 12, x: 340, y: 200, easing: 'out' },
          { frame: 24, x: 340, y: 200, easing: 'linear' },
        ],
      },
      springChains: [
        {
          id: 'cape-spring',
          boneIds: ['c1', 'c2', 'c3'],
          stiffness: 0.28,
          damping: 0.78,
          gravity: 0.4,
          windX: -0.5,
          windAmp: 1.2,
          windFreq: 1.5,
          seed: 42,
          enabled: true,
        },
      ],
    });

    const ovA = evaluateFullRigOverrides(project, 12, 'stage');
    const ovB = evaluateFullRigOverrides(project, 12, 'stage');
    // 100% deterministic
    expect(ovA['c1']?.rotationDeg).toBe(ovB['c1']?.rotationDeg);
    expect(ovA['c3']?.rotationDeg).toBe(ovB['c3']?.rotationDeg);
    // Reacted visibly to forward lunge acceleration
    expect(ovA['c2']!.rotationDeg!).not.toBe(5);
  });

  it('builds normalized 2D skinned mesh weights and smoothly deforms vertices when bones rotate', () => {
    const stage = makeBaseNode({ id: 'stage', name: 'Stage', type: 'frame', width: 960, height: 720, childIds: ['capeImg', 'b1'] });
    const capeImg = makeBaseNode({ id: 'capeImg', name: 'Cape Image', type: 'image', parentId: 'stage', x: 100, y: 100, width: 160, height: 160, imageUrl: 'data:image/png;base64,AA==' });
    const b1 = makeBaseNode({ id: 'b1', name: 'Bone 1', type: 'bone', parentId: 'stage', x: 100, y: 120, width: 70, height: 12, pivotX: 0, pivotY: 0.5, boneLength: 70, rotation: 0, childIds: ['b2'] });
    const b2 = makeBaseNode({ id: 'b2', name: 'Bone 2', type: 'bone', parentId: 'b1', x: 70, y: 0, width: 70, height: 12, pivotX: 0, pivotY: 0.5, boneLength: 70, rotation: 0 });

    const project = makeTestProject([stage, capeImg, b1, b2]);
    const bindMats = computeWorldMatricesAtFrame(project, 0, 'stage');
    const mesh = buildSkinnedGridMesh({
      node: capeImg,
      nodeWorldMatrix: bindMats['capeImg'],
      boneIds: ['b1', 'b2'],
      boneWorldMatrices: bindMats,
      project,
      cols: 4,
      rows: 4,
    });

    expect(mesh.vertices.length).toBe(25);
    expect(mesh.triangles.length).toBe(4 * 4 * 2 * 3);
    for (const v of mesh.vertices) {
      const sum = v.weights.reduce((acc, w) => acc + w.weight, 0);
      expect(sum).toBeCloseTo(1, 3);
    }

    // Rotate b2 by 45 deg and deform
    project.nodes['b2'].rotation = 45;
    const poseMats = computeWorldMatricesAtFrame(project, 0, 'stage');
    const deformed = evaluateSkinnedMeshLocalVertices({
      mesh,
      width: capeImg.width,
      height: capeImg.height,
      nodeWorldMatrix: poseMats['capeImg'],
      currentBoneWorldMatrices: poseMats,
    });

    // All coordinates finite, and bottom-right vertex moved noticeably
    expect(deformed.vertices.every(Number.isFinite)).toBe(true);
    const lastIdx = (mesh.vertices.length - 1) * 2;
    expect(Math.hypot(deformed.vertices[lastIdx] - 160, deformed.vertices[lastIdx + 1] - 160)).toBeGreaterThan(10);
  });

  it('removes chroma-key green background with despill, splits 3 parts, and computes joint anchors', () => {
    const w = 120;
    const h = 80;
    const data = new Uint8ClampedArray(w * h * 4);
    // Fill pure chroma green #00FF00
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 0;
      data[i + 1] = 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    const paintRect = (x0: number, y0: number, rw: number, rh: number, r: number, g: number, b: number) => {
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
    paintRect(8, 10, 30, 55, 180, 90, 60);  // body
    paintRect(52, 8, 28, 22, 200, 170, 80); // sword arm
    paintRect(56, 44, 34, 24, 170, 30, 40); // cape

    const buf: RgbaBuffer = { width: w, height: h, data };
    const keyed = removeBackgroundChromaKey(buf, { keyColor: 'auto', despill: true });
    expect(keyed.data[3]).toBe(0); // corner pixel transparent

    const parts = extractConnectedSpriteParts(keyed, { minAreaPx: 100, padding: 1 });
    expect(parts.length).toBe(3);

    const anchors = analyzeOpaqueJointAnchors(parts[0].rgba);
    expect(anchors.opaqueBounds.width).toBeGreaterThanOrEqual(28);
    expect(anchors.anchors.topCenter.pivotY).toBeLessThan(0.3);
    expect(anchors.anchors.bottomCenter.pivotY).toBeGreaterThan(0.7);
  });

  it('compiles drawOrderKeyframes, slot activeAttachment, and exports Spine-compatible rig bundle + Unity importer', async () => {
    const tpl = buildSkeletonTemplate({ template: 'cape-chain', parentId: 'stage', prefix: 'hero', originX: 300, originY: 220 });
    const stage = makeBaseNode({
      id: 'stage',
      name: 'Stage',
      type: 'frame',
      width: 960,
      height: 720,
      childIds: ['backPart', 'frontPart', 'weaponSlot', 'hero_cape_1'],
    });
    const backPart = makeBaseNode({ id: 'backPart', name: 'Back', type: 'rectangle', parentId: 'stage', x: 10, y: 10, width: 40, height: 40 });
    const frontPart = makeBaseNode({ id: 'frontPart', name: 'Front', type: 'rectangle', parentId: 'stage', x: 20, y: 20, width: 40, height: 40 });
    const weaponSlot = makeBaseNode({
      id: 'weaponSlot',
      name: 'Weapon Slot',
      type: 'slot',
      parentId: 'stage',
      x: 50,
      y: 50,
      width: 60,
      height: 60,
      slotAttachments: { sword: 'asset-sword', axe: 'asset-axe' },
      activeAttachment: 'sword',
    });

    const boneNodes = tpl.nodes.map((n) =>
      makeBaseNode({
        ...(n as any),
        id: n.id!,
        name: n.name!,
        type: 'bone',
      })
    );
    boneNodes[0].childIds = ['hero_cape_2'];
    boneNodes[1].childIds = ['hero_cape_3'];
    boneNodes[2].childIds = ['hero_cape_4'];

    const project = makeTestProject([stage, backPart, frontPart, weaponSlot, ...boneNodes], {
      springChains: tpl.recommendedSprings,
      drawOrderKeyframes: [{ frame: 10, parentId: 'stage', childOrder: ['frontPart', 'backPart', 'weaponSlot', 'hero_cape_1'] }],
      nodeKeyframes: {
        weaponSlot: [
          { frame: 0, activeAttachment: 'sword', easing: 'hold' },
          { frame: 10, activeAttachment: 'axe', easing: 'hold' },
        ],
      },
    });
    project.assets = {
      'asset-sword': { id: 'asset-sword', name: 'sword.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,SWORD' },
      'asset-axe': { id: 'asset-axe', name: 'axe.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AXE' },
    };

    const dl0 = compileSceneToDrawList(stage, project, { animationFrame: 0, showBones: true });
    expect(dl0.root.children[0].id).toBe('backPart');
    expect(dl0.root.children.find((c) => c.id === 'weaponSlot')?.imageUrl).toBe('data:image/png;base64,SWORD');
    expect(dl0.root.children.find((c) => c.id === 'hero_cape_1')?.boneOverlay).toBeDefined();

    const dl10 = compileSceneToDrawList(stage, project, { animationFrame: 10 });
    expect(dl10.root.children[0].id).toBe('frontPart');
    expect(dl10.root.children.find((c) => c.id === 'weaponSlot')?.imageUrl).toBe('data:image/png;base64,AXE');

    const bundle = await exportRigBundle(stage, project, { clipName: 'cleave_loop', includeUnityImporter: true });
    const jsonFile = bundle.files.find((f) => f.filename === 'character_rig.json');
    const unityFile = bundle.files.find((f) => /^Editor\/PredatorRigImporter_\w+\.cs$/.test(f.filename));
    expect(jsonFile?.content).toBeDefined();
    expect(unityFile?.content).toContain('Tools/PredatorPaint/Import 2.5D Rig');

    // Unity gets joints on their pivots, with y up, and every moving joint its keys.
    const unity = JSON.parse(bundle.files.find((f) => f.filename === 'unity_rig.json')!.content!);
    expect(unity.joints[0]).toMatchObject({ parent: '', x: 0, y: 0 });
    const known = new Set<string>();
    for (const j of unity.joints) {
      if (j.parent) expect(known).toContain(j.parent);
      known.add(j.name);
    }
    expect(unity.joints.some((j: { keys: unknown[] }) => j.keys.length > 1)).toBe(true);

    const parsed = JSON.parse(jsonFile!.content!);
    expect(parsed.skeleton.spine).toBe('4.1.00-compatible');
    expect(parsed.bones.length).toBeGreaterThanOrEqual(7);
    expect(parsed.springs.length).toBe(1);
    expect(parsed.animations.cleave_loop).toBeDefined();
  });
});
