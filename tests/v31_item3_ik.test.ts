import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/renderer/store/editorStore';
import {
  applyMat2D,
  buildNodeLocalMatrix,
  compileSceneToDrawList,
  CompiledDrawNode,
  mulMat2D,
} from '../src/renderer/engine/sceneDrawList';

function findCompiledChain(root: CompiledDrawNode, targetId: string, path: CompiledDrawNode[] = []): CompiledDrawNode[] | null {
  const next = [...path, root];
  if (root.id === targetId) return next;
  for (const c of root.children) {
    const found = findCompiledChain(c, targetId, next);
    if (found) return found;
  }
  return null;
}

function getCompiledNodeWorldPivotAndAngle(stageRoot: CompiledDrawNode, nodeId: string) {
  const chain = findCompiledChain(stageRoot, nodeId)!;
  let mat = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  // Skip chain[0] (stage root at 0,0)
  for (let i = 1; i < chain.length; i++) {
    const n = chain[i];
    mat = mulMat2D(
      mat,
      buildNodeLocalMatrix({
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        pivotX: n.pivotX,
        pivotY: n.pivotY,
        rotationDeg: n.rotation,
        scaleX: n.scaleX,
        scaleY: n.scaleY,
        skewXDeg: n.skewX,
        skewYDeg: n.skewY,
      })
    );
  }
  const leaf = chain[chain.length - 1];
  const pivot = applyMat2D(mat, leaf.width * leaf.pivotX, leaf.height * leaf.pivotY);
  const worldAngleDeg = (Math.atan2(mat.b, mat.a) * 180) / Math.PI;
  return { pivot, worldAngleDeg };
}

describe('v3.1 Item 3: Full Parent-Matrix 2-Bone IK, Procedural Motion & endRotation', () => {
  it('keeps hands within < 1px of target when arms are parented to a torso tilting ±8° and bobbing', () => {
    const store = useEditorStore.getState();
    store.newProject('Torso IK Test');
    store.ensureTimeline();
    store.updateTimelineConfig({ fps: 24, totalFrames: 48 });

    store.batchUpsertNodes([
      { id: 'stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 1920, height: 1080 },
      {
        id: 'torso',
        name: 'Tilting Torso',
        type: 'group',
        parentId: 'stage',
        x: 600,
        y: 450,
        width: 120,
        height: 260,
        pivotX: 0.5,
        pivotY: 1.0, // waist pivot!
        motions: [{ type: 'bob', enabled: true, amplitude: 6, speed: 1 }],
      },
      // Left arm parented to torso
      { id: 'l-upper', name: 'L Upper', type: 'rectangle', parentId: 'torso', x: 20, y: 30, width: 130, height: 24, pivotX: 0, pivotY: 0.5 },
      { id: 'l-fore', name: 'L Fore', type: 'rectangle', parentId: 'l-upper', x: 130, y: 0, width: 120, height: 20, pivotX: 0, pivotY: 0.5 },
      { id: 'l-hand', name: 'L Hand', type: 'ellipse', parentId: 'l-fore', x: 120, y: 2, width: 20, height: 20, pivotX: 0.5, pivotY: 0.5 },
      // Right arm parented to torso
      { id: 'r-upper', name: 'R Upper', type: 'rectangle', parentId: 'torso', x: 100, y: 30, width: 130, height: 24, pivotX: 0, pivotY: 0.5 },
      { id: 'r-fore', name: 'R Fore', type: 'rectangle', parentId: 'r-upper', x: 130, y: 0, width: 120, height: 20, pivotX: 0, pivotY: 0.5 },
      { id: 'r-hand', name: 'R Hand', type: 'ellipse', parentId: 'r-fore', x: 120, y: 2, width: 20, height: 20, pivotX: 0.5, pivotY: 0.5 },
      // World-space targets (e.g. hoe handle grips!)
      { id: 'l-target', name: 'L Grip', type: 'ellipse', parentId: 'stage', x: 760, y: 560, width: 16, height: 16, rotation: 33 },
      { id: 'r-target', name: 'R Grip', type: 'ellipse', parentId: 'stage', x: 830, y: 590, width: 16, height: 16, rotation: -20 },
    ]);

    store.setKeyframesBatch({
      torso: [
        { frame: 0, rotation: -8, easing: 'in-out' },
        { frame: 24, rotation: 8, easing: 'in-out' },
        { frame: 47, rotation: -8, easing: 'in-out' },
      ],
    });

    store.setTwoBoneIk({
      id: 'ik-l',
      rootNodeId: 'l-upper',
      midNodeId: 'l-fore',
      endNodeId: 'l-hand',
      targetNodeId: 'l-target',
      bendDirection: 1,
      endRotation: 'target',
    });
    store.setTwoBoneIk({
      id: 'ik-r',
      rootNodeId: 'r-upper',
      midNodeId: 'r-fore',
      endNodeId: 'r-hand',
      targetNodeId: 'r-target',
      bendDirection: 1,
      endRotation: 'fixed',
    });

    const proj = useEditorStore.getState().project;
    for (const f of [0, 6, 12, 18, 24, 30, 36, 42, 47]) {
      const dl = compileSceneToDrawList(proj.nodes['stage'], proj, { animationFrame: f });

      const lHand = getCompiledNodeWorldPivotAndAngle(dl.root, 'l-hand');
      const lTarget = getCompiledNodeWorldPivotAndAngle(dl.root, 'l-target');
      const errL = Math.hypot(lHand.pivot.x - lTarget.pivot.x, lHand.pivot.y - lTarget.pivot.y);
      expect(errL).toBeLessThan(0.5); // Acceptance requirement: < 1px!
      expect(lHand.worldAngleDeg).toBeCloseTo(33, 1); // endRotation: 'target' matches target rotation!

      const rHand = getCompiledNodeWorldPivotAndAngle(dl.root, 'r-hand');
      const rTarget = getCompiledNodeWorldPivotAndAngle(dl.root, 'r-target');
      const errR = Math.hypot(rHand.pivot.x - rTarget.pivot.x, rHand.pivot.y - rTarget.pivot.y);
      expect(errR).toBeLessThan(0.5);
      expect(rHand.worldAngleDeg).toBeCloseTo(0, 1); // endRotation: 'fixed' keeps world angle 0° despite torso tilt!
    }
  });
});
