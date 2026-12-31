import { MeshVertex, PredatorProject, SceneNode, SkinnedMeshData } from '@shared/types/scene';
import { Mat2D, applyMat2D, invertMat2D, mulMat2D } from './sceneDrawList';

export function mat2DToTuple(m: Mat2D): [number, number, number, number, number, number] {
  return [
    Number(m.a.toFixed(6)),
    Number(m.b.toFixed(6)),
    Number(m.c.toFixed(6)),
    Number(m.d.toFixed(6)),
    Number(m.tx.toFixed(3)),
    Number(m.ty.toFixed(3)),
  ];
}

export function tupleToMat2D(t: [number, number, number, number, number, number]): Mat2D {
  return { a: t[0], b: t[1], c: t[2], d: t[3], tx: t[4], ty: t[5] };
}

/**
 * Distance from point (px, py) to line segment (ax, ay)-(bx, by).
 */
function distPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Generates a subdivided 2D triangle cage mesh over an image node (`cols x rows` cells)
 * and automatically computes smooth normalized bone skinning weights (up to 4 bones/vertex)
 * using Gaussian/inverse-square heat falloff from each bone's world segment!
 */
export function buildSkinnedGridMesh(opts: {
  node: SceneNode;
  nodeWorldMatrix: Mat2D;
  boneIds: string[];
  boneWorldMatrices: Record<string, Mat2D>;
  project: PredatorProject;
  cols?: number;
  rows?: number;
  falloff?: number;
}): SkinnedMeshData {
  const cols = Math.max(2, Math.min(24, Math.round(opts.cols ?? 6)));
  const rows = Math.max(2, Math.min(24, Math.round(opts.rows ?? 6)));
  const falloff = Math.max(4, opts.falloff ?? Math.max(opts.node.width, opts.node.height) * 0.24);
  const invTwoSigmaSq = 1 / (2 * falloff * falloff);

  const validBones = opts.boneIds.filter((id) => Boolean(opts.project.nodes[id] && opts.boneWorldMatrices[id]));
  const bindPoseMatrices: Record<string, [number, number, number, number, number, number]> = {};
  const boneSegments: Array<{ id: string; ax: number; ay: number; bx: number; by: number }> = [];

  for (const bid of validBones) {
    const bNode = opts.project.nodes[bid];
    const bMat = opts.boneWorldMatrices[bid];
    bindPoseMatrices[bid] = mat2DToTuple(bMat);
    const len = bNode.boneLength ?? bNode.width ?? 40;
    const p0 = applyMat2D(bMat, bNode.width * (bNode.pivotX ?? 0), bNode.height * (bNode.pivotY ?? 0.5));
    const p1 = applyMat2D(bMat, bNode.width * (bNode.pivotX ?? 0) + len, bNode.height * (bNode.pivotY ?? 0.5));
    boneSegments.push({ id: bid, ax: p0.x, ay: p0.y, bx: p1.x, by: p1.y });
  }

  const vertices: MeshVertex[] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const worldPt = applyMat2D(opts.nodeWorldMatrix, u * opts.node.width, v * opts.node.height);

      // Compute smooth bone influence weights
      const rawWeights: Array<{ boneId: string; w: number }> = [];
      for (const seg of boneSegments) {
        const d = distPointToSegment(worldPt.x, worldPt.y, seg.ax, seg.ay, seg.bx, seg.by);
        // Combine Gaussian + inverse-distance floor so distant vertices still bind cleanly
        const w = Math.exp(-d * d * invTwoSigmaSq) + 1 / (1 + (d / falloff) * (d / falloff) * 4) * 0.15;
        rawWeights.push({ boneId: seg.id, w });
      }

      rawWeights.sort((a, b) => b.w - a.w);
      const top = rawWeights.slice(0, 4);
      const sum = top.reduce((acc, item) => acc + item.w, 0);
      const normalized =
        sum > 1e-8
          ? top.map((item) => ({ boneId: item.boneId, weight: Number((item.w / sum).toFixed(4)) }))
          : validBones.length > 0
            ? [{ boneId: validBones[0], weight: 1 }]
            : [];

      // Ensure exact sum === 1.0 on first weight to eliminate floating-point drift
      if (normalized.length > 0) {
        const restSum = normalized.slice(1).reduce((acc, it) => acc + it.weight, 0);
        normalized[0].weight = Number(Math.max(0, 1 - restSum).toFixed(4));
      }

      vertices.push({ u, v, weights: normalized });
    }
  }

  const triangles: number[] = [];
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * stride + c;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      // Alternating diagonal split reduces shading artifacts on diagonal bends
      if ((r + c) % 2 === 0) {
        triangles.push(i0, i1, i3, i0, i3, i2);
      } else {
        triangles.push(i0, i1, i2, i1, i3, i2);
      }
    }
  }

  return {
    enabled: true,
    cols,
    rows,
    vertices,
    triangles,
    bindPoseMatrices,
  };
}

/**
 * Evaluates Linear Blend Skinning (LBS) for a skinned mesh node, returning
 * deformed vertex coordinates in the node's local coordinate space (ready for Canvas2D draw!).
 */
export function evaluateSkinnedMeshLocalVertices(opts: {
  mesh: SkinnedMeshData;
  width: number;
  height: number;
  nodeWorldMatrix: Mat2D;
  currentBoneWorldMatrices: Record<string, Mat2D>;
}): { vertices: number[]; uvs: number[]; triangles: number[] } {
  const invNodeWorld = invertMat2D(opts.nodeWorldMatrix);

  // Precompute skinning delta matrices in world space: M_skin[bone] = M_current * inv(M_bind)
  const skinMatrices: Record<string, Mat2D> = {};
  for (const [bid, bindTuple] of Object.entries(opts.mesh.bindPoseMatrices)) {
    const curMat = opts.currentBoneWorldMatrices[bid];
    if (!curMat) continue;
    const invBind = invertMat2D(tupleToMat2D(bindTuple));
    skinMatrices[bid] = mulMat2D(curMat, invBind);
  }

  const outVerts: number[] = new Array(opts.mesh.vertices.length * 2);
  const outUvs: number[] = new Array(opts.mesh.vertices.length * 2);

  for (let i = 0; i < opts.mesh.vertices.length; i++) {
    const vert = opts.mesh.vertices[i];
    const bindLocalX = vert.u * opts.width;
    const bindLocalY = vert.v * opts.height;
    const bindWorld = applyMat2D(opts.nodeWorldMatrix, bindLocalX, bindLocalY);

    let wx = 0;
    let wy = 0;
    let totalW = 0;

    for (const bw of vert.weights) {
      const sm = skinMatrices[bw.boneId];
      if (!sm || bw.weight <= 0) continue;
      const p = applyMat2D(sm, bindWorld.x, bindWorld.y);
      wx += p.x * bw.weight;
      wy += p.y * bw.weight;
      totalW += bw.weight;
    }

    if (totalW > 1e-6) {
      wx /= totalW;
      wy /= totalW;
    } else {
      wx = bindWorld.x;
      wy = bindWorld.y;
    }

    const deformedLocal = applyMat2D(invNodeWorld, wx, wy);
    outVerts[i * 2] = deformedLocal.x;
    outVerts[i * 2 + 1] = deformedLocal.y;
    outUvs[i * 2] = vert.u;
    outUvs[i * 2 + 1] = vert.v;
  }

  return {
    vertices: outVerts,
    uvs: outUvs,
    triangles: opts.mesh.triangles,
  };
}
