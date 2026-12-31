import {
  PredatorProject,
  RigConstraint,
  SceneNode,
  SpringBoneChain,
  TwoBoneIkConstraint,
} from '@shared/types/scene';
import {
  Mat2D,
  applyMat2D,
  buildNodeLocalMatrix,
  evaluateNodeAnimPropsAtFrame,
  invertMat2D,
  mulMat2D,
} from './sceneDrawList';
import { evaluateCameraAtFrame } from './brushAndStoryEngine';

const IDENTITY_MAT2D: Mat2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngleDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

/**
 * Computes the exact (x, y) compensation required so that changing a node's
 * pivotX / pivotY preserves its visual world/parent-space corner position with 0px shift!
 */
export function computeWorldLockedPivotUpdate(
  node: Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'pivotX' | 'pivotY' | 'scaleX' | 'scaleY' | 'skewX' | 'skewY'>,
  newPivotX: number,
  newPivotY: number
): { x: number; y: number; pivotX: number; pivotY: number } {
  const oldMat = buildNodeLocalMatrix({
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    pivotX: node.pivotX ?? 0.5,
    pivotY: node.pivotY ?? 0.5,
    rotationDeg: node.rotation ?? 0,
    scaleX: node.scaleX ?? 1,
    scaleY: node.scaleY ?? 1,
    skewXDeg: node.skewX ?? 0,
    skewYDeg: node.skewY ?? 0,
  });

  const newMatZero = buildNodeLocalMatrix({
    x: 0,
    y: 0,
    width: node.width,
    height: node.height,
    pivotX: newPivotX,
    pivotY: newPivotY,
    rotationDeg: node.rotation ?? 0,
    scaleX: node.scaleX ?? 1,
    scaleY: node.scaleY ?? 1,
    skewXDeg: node.skewX ?? 0,
    skewYDeg: node.skewY ?? 0,
  });

  return {
    x: Number((oldMat.tx - newMatZero.tx).toFixed(3)),
    y: Number((oldMat.ty - newMatZero.ty).toFixed(3)),
    pivotX: newPivotX,
    pivotY: newPivotY,
  };
}

export interface RigTransformOverride {
  rotationDeg?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
}

/**
 * Evaluates full rig override stack in deterministic order:
 * 1. Angle-limited & FK/IK-mixed 2-Bone IK (`ikConstraints`)
 * 2. Transform & Aim Constraints (`rigConstraints`)
 * 3. Deterministic Verlet/Spring Bone Chains (`springChains`)
 */
export function evaluateFullRigOverrides(
  project: PredatorProject,
  frame: number | undefined,
  stageRootId?: string
): Record<string, RigTransformOverride> {
  const overrides: Record<string, RigTransformOverride> = {};
  const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const tl = page?.timeline;
  if (!tl) return overrides;

  const hasIk = Boolean(tl.ikConstraints?.some((c) => c.enabled));
  const hasConstraints = Boolean(tl.rigConstraints?.some((c) => c.enabled));
  const hasSprings = Boolean(tl.springChains?.some((c) => c.enabled));
  if (!hasIk && !hasConstraints && !hasSprings) return overrides;

  const resolvedStageRoot = stageRootId ?? page?.rootIds?.[0];
  const camEval =
    frame !== undefined ? evaluateCameraAtFrame(tl.cameraKeyframes, frame) : { x: 0, y: 0, zoom: 1, rotation: 0 };

  const getPropsWithOverrides = (n: SceneNode, f: number | undefined, ovMap: Record<string, RigTransformOverride>) => {
    const props = evaluateNodeAnimPropsAtFrame(n, tl, f, camEval);
    const ov = ovMap[n.id];
    if (ov) {
      if (ov.rotationDeg !== undefined) props.rotationDeg = ov.rotationDeg;
      if (ov.x !== undefined) props.x = ov.x;
      if (ov.y !== undefined) props.y = ov.y;
      if (ov.scaleX !== undefined) props.scaleX = ov.scaleX;
      if (ov.scaleY !== undefined) props.scaleY = ov.scaleY;
    }
    return props;
  };

  const getWorldMatrix = (
    nid: string | null | undefined,
    f: number | undefined,
    ovMap: Record<string, RigTransformOverride>
  ): Mat2D => {
    if (!nid || nid === resolvedStageRoot || !project.nodes[nid]) return IDENTITY_MAT2D;
    const n = project.nodes[nid];
    const parentMat = getWorldMatrix(n.parentId, f, ovMap);
    const props = getPropsWithOverrides(n, f, ovMap);
    return mulMat2D(parentMat, buildNodeLocalMatrix(props));
  };

  // 1. Solve 2-Bone IK with angle limits + FK/IK mix
  if (tl.ikConstraints?.length) {
    for (const ik of tl.ikConstraints) {
      if (!ik.enabled) continue;
      solveSingleTwoBoneIk(ik, project, tl, frame, camEval, overrides, getWorldMatrix);
    }
  }

  // 2. Solve Transform & Aim Constraints
  if (tl.rigConstraints?.length) {
    for (const rc of tl.rigConstraints) {
      if (!rc.enabled) continue;
      solveSingleRigConstraint(rc, project, tl, frame, camEval, overrides, getWorldMatrix);
    }
  }

  // 3. Simulate Deterministic Spring Bone Chains
  if (tl.springChains?.length && frame !== undefined) {
    for (const chain of tl.springChains) {
      if (!chain.enabled || chain.boneIds.length === 0) continue;
      const springRots = simulateSpringBoneChainAtFrame(project, tl, chain, frame, resolvedStageRoot, overrides);
      for (const [bid, rotDeg] of Object.entries(springRots)) {
        overrides[bid] = { ...(overrides[bid] ?? {}), rotationDeg: rotDeg };
      }
    }
  }

  return overrides;
}

function solveSingleTwoBoneIk(
  ik: TwoBoneIkConstraint,
  project: PredatorProject,
  tl: NonNullable<PredatorProject['pages'][number]['timeline']>,
  frame: number | undefined,
  camEval: { x: number; y: number },
  overrides: Record<string, RigTransformOverride>,
  getWorldMatrix: (nid: string | null | undefined, f: number | undefined, ovMap: Record<string, RigTransformOverride>) => Mat2D
): void {
  const rootNode = project.nodes[ik.rootNodeId];
  const midNode = project.nodes[ik.midNodeId];
  const endNode = project.nodes[ik.endNodeId];
  const targetNode = project.nodes[ik.targetNodeId];
  if (!rootNode || !midNode || !endNode || !targetNode) return;

  const mix = clamp(ik.mix ?? 1, 0, 1);
  if (mix <= 0) return;

  const parentWorldMat = getWorldMatrix(rootNode.parentId, frame, overrides);
  const invParentMat = invertMat2D(parentWorldMat);

  const targetProps = evaluateNodeAnimPropsAtFrame(targetNode, tl, frame, camEval);
  const targetWorldMat = getWorldMatrix(targetNode.id, frame, overrides);
  const pTargetWorld = applyMat2D(
    targetWorldMat,
    targetProps.width * targetProps.pivotX,
    targetProps.height * targetProps.pivotY
  );
  const pTarget = applyMat2D(invParentMat, pTargetWorld.x, pTargetWorld.y);

  const rootFkProps = evaluateNodeAnimPropsAtFrame(rootNode, tl, frame, camEval);
  const midFkProps = evaluateNodeAnimPropsAtFrame(midNode, tl, frame, camEval);
  const endProps = evaluateNodeAnimPropsAtFrame(endNode, tl, frame, camEval);

  const rootProps0 = { ...rootFkProps, rotationDeg: 0 };
  const midProps0 = { ...midFkProps, rotationDeg: 0 };

  const rootMat0 = buildNodeLocalMatrix(rootProps0);
  const midMatInParent0 =
    midNode.parentId === rootNode.id
      ? mulMat2D(rootMat0, buildNodeLocalMatrix(midProps0))
      : buildNodeLocalMatrix(midProps0);

  const pRoot = applyMat2D(rootMat0, rootProps0.width * rootProps0.pivotX, rootProps0.height * rootProps0.pivotY);
  const pMid = applyMat2D(midMatInParent0, midProps0.width * midProps0.pivotX, midProps0.height * midProps0.pivotY);
  const pEnd =
    endNode.parentId === midNode.id
      ? applyMat2D(
          midMatInParent0,
          endProps.x + endProps.width * endProps.pivotX,
          endProps.y + endProps.height * endProps.pivotY
        )
      : applyMat2D(
          buildNodeLocalMatrix({ ...endProps, rotationDeg: 0 }),
          endProps.width * endProps.pivotX,
          endProps.height * endProps.pivotY
        );

  const v1x = pMid.x - pRoot.x;
  const v1y = pMid.y - pRoot.y;
  const v2x = pEnd.x - pMid.x;
  const v2y = pEnd.y - pMid.y;

  const L1 = Math.max(1e-3, Math.hypot(v1x, v1y));
  const L2 = Math.max(1e-3, Math.hypot(v2x, v2y));
  const restAngle1 = Math.atan2(v1y, v1x);
  const restAngle2 = Math.atan2(v2y, v2x);

  const dx = pTarget.x - pRoot.x;
  const dy = pTarget.y - pRoot.y;
  const rawDist = Math.hypot(dx, dy);
  const clampedDist = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-4, rawDist));

  const targetAngle = Math.atan2(dy, dx);
  const cosAlpha = clamp((L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * L1 * clampedDist), -1, 1);
  const cosGamma = clamp((L1 * L1 + L2 * L2 - clampedDist * clampedDist) / (2 * L1 * L2), -1, 1);

  const bend = ik.bendDirection ?? 1;
  const theta1 = targetAngle - bend * Math.acos(cosAlpha);
  const deltaElbow = bend * (Math.PI - Math.acos(cosGamma));

  let rootRotDeg = normalizeAngleDeg(((theta1 - restAngle1) * 180) / Math.PI);
  let midRotDeg = normalizeAngleDeg(
    midNode.parentId === rootNode.id
      ? ((deltaElbow - (restAngle2 - restAngle1)) * 180) / Math.PI
      : ((theta1 + deltaElbow - restAngle2) * 180) / Math.PI
  );

  // Enforce anatomical joint angle limits to prevent elbow/knee hyperextension
  if (ik.minRootAngle !== undefined || ik.maxRootAngle !== undefined) {
    rootRotDeg = clamp(rootRotDeg, ik.minRootAngle ?? -180, ik.maxRootAngle ?? 180);
  }
  if (ik.minMidAngle !== undefined || ik.maxMidAngle !== undefined) {
    midRotDeg = clamp(midRotDeg, ik.minMidAngle ?? -180, ik.maxMidAngle ?? 180);
  }

  // FK / IK mix blend
  const finalRootRot = rootFkProps.rotationDeg + normalizeAngleDeg(rootRotDeg - rootFkProps.rotationDeg) * mix;
  const finalMidRot = midFkProps.rotationDeg + normalizeAngleDeg(midRotDeg - midFkProps.rotationDeg) * mix;

  overrides[ik.rootNodeId] = { ...(overrides[ik.rootNodeId] ?? {}), rotationDeg: finalRootRot };
  overrides[ik.midNodeId] = { ...(overrides[ik.midNodeId] ?? {}), rotationDeg: finalMidRot };

  const endMode = ik.endRotation ?? 'follow';
  if (endMode === 'target' || endMode === 'fixed') {
    const midWorldSolved = getWorldMatrix(midNode.id, frame, overrides);
    const invMidWorld = invertMat2D(midWorldSolved);

    let desiredDirX = 1;
    let desiredDirY = 0;
    if (endMode === 'target') {
      desiredDirX = targetWorldMat.a;
      desiredDirY = targetWorldMat.b;
    } else {
      const fixedRad = (endProps.rotationDeg * Math.PI) / 180;
      desiredDirX = Math.cos(fixedRad);
      desiredDirY = Math.sin(fixedRad);
    }

    const localDirX = invMidWorld.a * desiredDirX + invMidWorld.c * desiredDirY;
    const localDirY = invMidWorld.b * desiredDirX + invMidWorld.d * desiredDirY;
    const solvedEndRot = (Math.atan2(localDirY, localDirX) * 180) / Math.PI;
    const finalEndRot = endProps.rotationDeg + normalizeAngleDeg(solvedEndRot - endProps.rotationDeg) * mix;
    overrides[ik.endNodeId] = { ...(overrides[ik.endNodeId] ?? {}), rotationDeg: finalEndRot };
  }
}

function solveSingleRigConstraint(
  rc: RigConstraint,
  project: PredatorProject,
  tl: NonNullable<PredatorProject['pages'][number]['timeline']>,
  frame: number | undefined,
  camEval: { x: number; y: number },
  overrides: Record<string, RigTransformOverride>,
  getWorldMatrix: (nid: string | null | undefined, f: number | undefined, ovMap: Record<string, RigTransformOverride>) => Mat2D
): void {
  const srcNode = project.nodes[rc.sourceNodeId];
  const tgtNode = project.nodes[rc.targetNodeId];
  if (!srcNode || !tgtNode) return;

  const srcProps = evaluateNodeAnimPropsAtFrame(srcNode, tl, frame, camEval);
  const tgtProps = evaluateNodeAnimPropsAtFrame(tgtNode, tl, frame, camEval);
  const srcCurRot = overrides[srcNode.id]?.rotationDeg ?? srcProps.rotationDeg;
  const tgtCurRot = overrides[tgtNode.id]?.rotationDeg ?? tgtProps.rotationDeg;

  if (rc.type === 'transform') {
    const rotMix = clamp(rc.rotateMix ?? 0.5, -2, 2);
    let nextRot = srcCurRot + (tgtCurRot + (rc.offsetRotation ?? 0) - srcCurRot) * rotMix;
    if (rc.minAngle !== undefined || rc.maxAngle !== undefined) {
      nextRot = clamp(nextRot, rc.minAngle ?? -180, rc.maxAngle ?? 180);
    }
    const nextOv: RigTransformOverride = { ...(overrides[srcNode.id] ?? {}), rotationDeg: nextRot };
    if (rc.translateMix && rc.translateMix !== 0) {
      const tgtX = overrides[tgtNode.id]?.x ?? tgtProps.x;
      const tgtY = overrides[tgtNode.id]?.y ?? tgtProps.y;
      nextOv.x = srcProps.x + (tgtX - srcProps.x) * rc.translateMix;
      nextOv.y = srcProps.y + (tgtY - srcProps.y) * rc.translateMix;
    }
    if (rc.scaleMix && rc.scaleMix !== 0) {
      const tgtSX = overrides[tgtNode.id]?.scaleX ?? tgtProps.scaleX;
      const tgtSY = overrides[tgtNode.id]?.scaleY ?? tgtProps.scaleY;
      nextOv.scaleX = srcProps.scaleX + (tgtSX - srcProps.scaleX) * rc.scaleMix;
      nextOv.scaleY = srcProps.scaleY + (tgtSY - srcProps.scaleY) * rc.scaleMix;
    }
    overrides[srcNode.id] = nextOv;
  } else if (rc.type === 'aim') {
    const parentMat = getWorldMatrix(srcNode.parentId, frame, overrides);
    const invParent = invertMat2D(parentMat);
    const srcWorld = getWorldMatrix(srcNode.id, frame, overrides);
    const tgtWorld = getWorldMatrix(tgtNode.id, frame, overrides);

    const pSrcW = applyMat2D(srcWorld, srcProps.width * srcProps.pivotX, srcProps.height * srcProps.pivotY);
    const pTgtW = applyMat2D(tgtWorld, tgtProps.width * tgtProps.pivotX, tgtProps.height * tgtProps.pivotY);
    const pSrc = applyMat2D(invParent, pSrcW.x, pSrcW.y);
    const pTgt = applyMat2D(invParent, pTgtW.x, pTgtW.y);

    const aimDeg = (Math.atan2(pTgt.y - pSrc.y, pTgt.x - pSrc.x) * 180) / Math.PI + (rc.offsetRotation ?? 0);
    const mix = clamp(rc.rotateMix ?? 1, 0, 1);
    let nextRot = srcCurRot + normalizeAngleDeg(aimDeg - srcCurRot) * mix;
    if (rc.minAngle !== undefined || rc.maxAngle !== undefined) {
      nextRot = clamp(nextRot, rc.minAngle ?? -180, rc.maxAngle ?? 180);
    }
    overrides[srcNode.id] = { ...(overrides[srcNode.id] ?? {}), rotationDeg: nextRot };
  }
}

/**
 * Deterministic damped spring-pendulum physics for multi-bone chains (capes, hair, scarves, tails).
 * Simulates frame 0..targetFrame using fixed dt = 1/fps so live playback, screenshots,
 * and offline FFmpeg/SpriteSheet exports produce 100% identical cloth/hair motion.
 */
export function simulateSpringBoneChainAtFrame(
  project: PredatorProject,
  tl: NonNullable<PredatorProject['pages'][number]['timeline']>,
  chain: SpringBoneChain,
  targetFrame: number,
  stageRootId: string | undefined,
  priorOverrides: Record<string, RigTransformOverride>
): Record<string, number> {
  const result: Record<string, number> = {};
  const validIds = chain.boneIds.filter((id) => Boolean(project.nodes[id]));
  if (validIds.length === 0) return result;

  const fps = Math.max(1, tl.fps || 24);
  const stiffness = clamp(chain.stiffness ?? 0.32, 0.02, 1.0);
  const damping = clamp(chain.damping ?? 0.78, 0.05, 0.98);
  const gravity = chain.gravity ?? 0.45;
  const windX = chain.windX ?? 0;
  const windAmp = chain.windAmp ?? 1.2;
  const windFreq = chain.windFreq ?? 1.4;
  const seed = chain.seed ?? 17;

  // Compute root parent world position at a given frame to derive inertia
  const evalRootAnchorWorld = (f: number): { x: number; y: number } => {
    const camEval = evaluateCameraAtFrame(tl.cameraKeyframes, f);
    const firstBone = project.nodes[validIds[0]];
    const getWM = (nid: string | null | undefined): Mat2D => {
      if (!nid || nid === stageRootId || !project.nodes[nid]) return IDENTITY_MAT2D;
      const n = project.nodes[nid];
      const pMat = getWM(n.parentId);
      const props = evaluateNodeAnimPropsAtFrame(n, tl, f, camEval);
      if (f === targetFrame && priorOverrides[n.id]?.rotationDeg !== undefined) {
        props.rotationDeg = priorOverrides[n.id].rotationDeg!;
      }
      return mulMat2D(pMat, buildNodeLocalMatrix(props));
    };
    const mat = getWM(firstBone.parentId);
    const bProps = evaluateNodeAnimPropsAtFrame(firstBone, tl, f, camEval);
    return applyMat2D(mat, bProps.x + bProps.width * bProps.pivotX, bProps.y + bProps.height * bProps.pivotY);
  };

  const nBones = validIds.length;
  const angles = new Float64Array(nBones);
  const velocities = new Float64Array(nBones);

  // Initialize from frame 0 rest/keyframe rotations
  const cam0 = evaluateCameraAtFrame(tl.cameraKeyframes, 0);
  for (let i = 0; i < nBones; i++) {
    const b = project.nodes[validIds[i]];
    angles[i] = evaluateNodeAnimPropsAtFrame(b, tl, 0, cam0).rotationDeg;
    velocities[i] = 0;
  }

  let prevAnchor = evalRootAnchorWorld(0);
  let prevVelX = 0;
  let prevVelY = 0;

  const maxF = Math.max(0, Math.min(Math.round(targetFrame), 600));
  for (let f = 1; f <= maxF; f++) {
    const curAnchor = evalRootAnchorWorld(f);
    const velX = curAnchor.x - prevAnchor.x;
    const velY = curAnchor.y - prevAnchor.y;
    const accX = velX - prevVelX;
    const accY = velY - prevVelY;
    prevAnchor = curAnchor;
    prevVelX = velX;
    prevVelY = velY;

    const camF = evaluateCameraAtFrame(tl.cameraKeyframes, f);
    const sec = f / fps;

    for (let i = 0; i < nBones; i++) {
      const b = project.nodes[validIds[i]];
      const restAngle = evaluateNodeAnimPropsAtFrame(b, tl, f, camF).rotationDeg;

      // Progressive flexibility down the chain (tip waves more than collar)
      const chainFactor = 0.55 + (i / Math.max(1, nBones - 1)) * 0.95;
      const phase = seed * 1.37 - i * 0.85; // traveling S-wave phase lag!
      const gust = windX + Math.sin(sec * windFreq * Math.PI * 2 + phase) * windAmp;

      // Inertial whip: moving right (+velX/+accX) kicks cape/hair backward (+angle)
      const inertiaTorque = (velX * 0.45 + accX * 0.85) * chainFactor;
      const liftTorque = (-velY * 0.25 - accY * 0.35) * chainFactor;
      const windTorque = gust * 2.2 * chainFactor;
      const gravTorque = gravity * Math.sin(((angles[i] - 90) * Math.PI) / 180) * 0.6;

      // Spring restoration toward restAngle + parent follow-through
      const springForce = (restAngle - angles[i]) * stiffness;
      const parentCoupling = i > 0 ? (velocities[i - 1] * 0.28) : 0;

      velocities[i] = (velocities[i] + springForce + inertiaTorque + liftTorque + windTorque - gravTorque + parentCoupling) * damping;
      angles[i] = clamp(angles[i] + velocities[i], restAngle - 65, restAngle + 65);
    }
  }

  for (let i = 0; i < nBones; i++) {
    result[validIds[i]] = Number(angles[i].toFixed(3));
  }
  return result;
}

/**
 * Generates clean hierarchical bone skeleton templates for 2.5D characters and cloth chains.
 */
export function buildSkeletonTemplate(opts: {
  template: 'humanoid-2.5d' | 'cape-chain' | 'quadruped' | 'custom';
  parentId: string | null;
  prefix?: string;
  originX?: number;
  originY?: number;
  scale?: number;
  customBones?: Array<{ id: string; name: string; parentId?: string; x: number; y: number; length: number; rotation?: number; color?: string }>;
}): {
  nodes: Partial<SceneNode>[];
  recommendedIk: TwoBoneIkConstraint[];
  recommendedSprings: SpringBoneChain[];
} {
  const pfx = opts.prefix ?? 'skel';
  const ox = opts.originX ?? 400;
  const oy = opts.originY ?? 420;
  const s = opts.scale ?? 1;

  const mkBone = (
    id: string,
    name: string,
    parentId: string | null,
    x: number,
    y: number,
    length: number,
    rotation = 0,
    color = '#38bdf8'
  ): Partial<SceneNode> => ({
    id,
    name,
    type: 'bone',
    parentId,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Math.max(12, Math.round(length)),
    height: 14,
    pivotX: 0,
    pivotY: 0.5,
    rotation,
    boneLength: Math.max(12, Math.round(length)),
    boneColor: color,
    opacity: 1,
    fills: [],
    strokes: [],
    effects: [],
  });

  if (opts.template === 'custom' && opts.customBones?.length) {
    return {
      nodes: opts.customBones.map((b) =>
        mkBone(b.id, b.name, b.parentId ?? opts.parentId, b.x, b.y, b.length, b.rotation ?? 0, b.color ?? '#38bdf8')
      ),
      recommendedIk: [],
      recommendedSprings: [],
    };
  }

  if (opts.template === 'cape-chain') {
    const segLen = 52 * s;
    const b1 = `${pfx}_cape_1`;
    const b2 = `${pfx}_cape_2`;
    const b3 = `${pfx}_cape_3`;
    const b4 = `${pfx}_cape_4`;
    return {
      nodes: [
        mkBone(b1, 'Cape Root', opts.parentId, ox, oy, segLen, 138, '#ef4444'),
        mkBone(b2, 'Cape Mid 1', b1, segLen, 0, segLen, 6, '#f87171'),
        mkBone(b3, 'Cape Mid 2', b2, segLen, 0, segLen, 8, '#fca5a5'),
        mkBone(b4, 'Cape Hem', b3, segLen * 0.9, 0, segLen * 0.9, 6, '#fecaca'),
      ],
      recommendedIk: [],
      recommendedSprings: [
        {
          id: `${pfx}_cape_spring`,
          boneIds: [b1, b2, b3, b4],
          stiffness: 0.28,
          damping: 0.78,
          gravity: 0.4,
          windX: -0.6,
          windAmp: 1.4,
          windFreq: 1.5,
          seed: 23,
          enabled: true,
        },
      ],
    };
  }

  if (opts.template === 'quadruped') {
    const root = `${pfx}_pelvis`;
    const spine = `${pfx}_spine`;
    const neck = `${pfx}_neck`;
    const head = `${pfx}_head`;
    const tail1 = `${pfx}_tail_1`;
    const tail2 = `${pfx}_tail_2`;
    const tail3 = `${pfx}_tail_3`;
    return {
      nodes: [
        mkBone(root, 'Pelvis', opts.parentId, ox, oy, 70 * s, 0, '#fbbf24'),
        mkBone(spine, 'Spine', root, 70 * s, 0, 75 * s, -5, '#38bdf8'),
        mkBone(neck, 'Neck', spine, 75 * s, 0, 45 * s, -35, '#38bdf8'),
        mkBone(head, 'Head', neck, 45 * s, 0, 48 * s, 25, '#a78bfa'),
        mkBone(tail1, 'Tail 1', root, 0, 0, 42 * s, 160, '#f472b6'),
        mkBone(tail2, 'Tail 2', tail1, 42 * s, 0, 38 * s, 10, '#f472b6'),
        mkBone(tail3, 'Tail 3', tail2, 38 * s, 0, 32 * s, 8, '#f472b6'),
      ],
      recommendedIk: [],
      recommendedSprings: [
        {
          id: `${pfx}_tail_spring`,
          boneIds: [tail1, tail2, tail3],
          stiffness: 0.32,
          damping: 0.76,
          gravity: 0.3,
          windX: -0.3,
          windAmp: 0.9,
          windFreq: 1.8,
          seed: 31,
          enabled: true,
        },
      ],
    };
  }

  // Default: 'humanoid-2.5d' full hierarchical combat rig
  const root = `${pfx}_root`;
  const pelvis = `${pfx}_pelvis`;
  const spine = `${pfx}_spine`;
  const head = `${pfx}_head`;
  const upperArmR = `${pfx}_upper_arm_r`;
  const forearmR = `${pfx}_forearm_r`;
  const handR = `${pfx}_hand_r`;
  const ikTargetR = `${pfx}_ik_hand_r`;
  const upperArmL = `${pfx}_upper_arm_l`;
  const forearmL = `${pfx}_forearm_l`;
  const thighR = `${pfx}_thigh_r`;
  const shinR = `${pfx}_shin_r`;
  const thighL = `${pfx}_thigh_l`;
  const shinL = `${pfx}_shin_l`;
  const cape1 = `${pfx}_cape_1`;
  const cape2 = `${pfx}_cape_2`;
  const cape3 = `${pfx}_cape_3`;

  return {
    nodes: [
      mkBone(root, 'Root', opts.parentId, ox, oy, 30 * s, -90, '#fbbf24'),
      mkBone(pelvis, 'Pelvis', root, 0, 0, 55 * s, -90, '#f59e0b'),
      mkBone(spine, 'Torso / Chest', pelvis, 55 * s, 0, 82 * s, 0, '#38bdf8'),
      mkBone(head, 'Head', spine, 82 * s, 0, 52 * s, 0, '#a78bfa'),

      // Front Weapon Arm (2-Bone IK ready)
      mkBone(upperArmR, 'Upper Arm R', spine, 68 * s, -22 * s, 62 * s, 115, '#22c55e'),
      mkBone(forearmR, 'Forearm R', upperArmR, 62 * s, 0, 58 * s, -45, '#4ade80'),
      mkBone(handR, 'Hand R (Weapon Slot)', forearmR, 58 * s, 0, 26 * s, 0, '#86efac'),
      {
        id: ikTargetR,
        name: 'IK Hand R Target',
        type: 'ellipse',
        parentId: opts.parentId,
        x: Math.round(ox + 95 * s),
        y: Math.round(oy - 110 * s),
        width: 16,
        height: 16,
        pivotX: 0.5,
        pivotY: 0.5,
        visible: false,
        fills: [{ id: `${ikTargetR}_f`, type: 'solid', enabled: true, color: '#22c55e', opacity: 0.9 }],
        strokes: [],
        effects: [],
      },

      // Back Shield Arm
      mkBone(upperArmL, 'Upper Arm L', spine, 68 * s, 26 * s, 56 * s, 72, '#0ea5e9'),
      mkBone(forearmL, 'Forearm L', upperArmL, 56 * s, 0, 50 * s, -20, '#38bdf8'),

      // Legs
      mkBone(thighR, 'Thigh R', pelvis, 0, -22 * s, 76 * s, 172, '#f97316'),
      mkBone(shinR, 'Shin R', thighR, 76 * s, 0, 74 * s, 8, '#fb923c'),
      mkBone(thighL, 'Thigh L', pelvis, 0, 22 * s, 76 * s, 164, '#ea580c'),
      mkBone(shinL, 'Shin L', thighL, 76 * s, 0, 74 * s, 10, '#f97316'),

      // Cape Spring Chain
      mkBone(cape1, 'Cape 1', spine, 72 * s, -16 * s, 58 * s, 218, '#ef4444'),
      mkBone(cape2, 'Cape 2', cape1, 58 * s, 0, 56 * s, 6, '#f87171'),
      mkBone(cape3, 'Cape 3', cape2, 56 * s, 0, 52 * s, 8, '#fca5a5'),
    ],
    recommendedIk: [
      {
        id: `${pfx}_ik_arm_r`,
        rootNodeId: upperArmR,
        midNodeId: forearmR,
        endNodeId: handR,
        targetNodeId: ikTargetR,
        bendDirection: 1,
        endRotation: 'follow',
        minRootAngle: -135,
        maxRootAngle: 135,
        minMidAngle: -145,
        maxMidAngle: 15,
        mix: 1,
        enabled: true,
      },
    ],
    recommendedSprings: [
      {
        id: `${pfx}_cape_spring`,
        boneIds: [cape1, cape2, cape3],
        stiffness: 0.28,
        damping: 0.78,
        gravity: 0.4,
        windX: -0.6,
        windAmp: 1.4,
        windFreq: 1.5,
        seed: 23,
        enabled: true,
      },
    ],
  };
}
