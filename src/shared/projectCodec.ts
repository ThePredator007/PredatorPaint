import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { BrushStroke, PredatorProject } from './types/scene';
import { migrateProjectToV3 } from './migration';

const ZIP_MAGIC_0 = 0x50; // 'P'
const ZIP_MAGIC_1 = 0x4b; // 'K'

/**
 * Encodes a PredatorProject into a compact ZIP container (.ppaint) storing:
 * - project.json (compact metadata & scene graph with stroke payloads stripped into binary)
 * - strokes.bin (compact Float32 packed stroke points + header table)
 * While decodeProjectBuffer transparently reads BOTH legacy UTF-8 JSON .ppaint files AND v3 ZIP .ppaint containers!
 */
export function encodeProjectBuffer(project: PredatorProject): Uint8Array {
  const clone: PredatorProject = JSON.parse(JSON.stringify(project));
  clone.version = '3.0.0';

  const strokeRecords: Array<{ key: string; meta: Omit<BrushStroke, 'points'>; count: number }> = [];
  const floatChunks: number[] = [];

  const collectStrokeList = (ownerKey: string, list: BrushStroke[] | undefined) => {
    if (!list || list.length === 0) return;
    list.forEach((st, idx) => {
      const pts = st.points ?? [];
      for (const p of pts) {
        floatChunks.push(p.x, p.y, p.pressure ?? 1);
      }
      const { points: _pts, ...meta } = st;
      strokeRecords.push({
        key: `${ownerKey}#${idx}`,
        meta,
        count: pts.length,
      });
      st.points = []; // stripped from JSON; stored in strokes.bin
    });
  };

  for (const [nid, node] of Object.entries(clone.nodes)) {
    if (node.brushStrokes?.length) {
      collectStrokeList(`node:${nid}`, node.brushStrokes);
    }
    if (node.celFrames) {
      for (const [fStr, strokes] of Object.entries(node.celFrames)) {
        collectStrokeList(`nodecel:${nid}:${fStr}`, strokes);
      }
    }
  }

  for (const page of clone.pages) {
    for (const layer of page.timeline?.celLayers ?? []) {
      for (const [fStr, strokes] of Object.entries(layer.frames)) {
        collectStrokeList(`cel:${page.id}:${layer.id}:${fStr}`, strokes);
      }
    }
  }

  const floatArr = new Float32Array(floatChunks);
  const strokesBin = new Uint8Array(floatArr.buffer);

  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify(clone)),
    'strokes_index.json': strToU8(JSON.stringify(strokeRecords)),
    'strokes.bin': strokesBin,
  };

  return zipSync(files, { level: 6 });
}

export function decodeProjectBuffer(buf: Buffer | Uint8Array | string): PredatorProject {
  if (typeof buf === 'string') {
    return migrateProjectToV3(JSON.parse(buf));
  }

  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  // Check PK\x03\x04 ZIP header; if not ZIP, parse as legacy v1/v2 plain UTF-8 JSON!
  if (u8.length >= 4 && u8[0] === ZIP_MAGIC_0 && u8[1] === ZIP_MAGIC_1) {
    const entries = unzipSync(u8);
    if (!entries['project.json']) {
      throw new Error('Corrupted .ppaint container: missing project.json');
    }
    const project = JSON.parse(strFromU8(entries['project.json'])) as PredatorProject;

    if (entries['strokes_index.json'] && entries['strokes.bin']) {
      const index = JSON.parse(strFromU8(entries['strokes_index.json'])) as Array<{
        key: string;
        meta: Omit<BrushStroke, 'points'>;
        count: number;
      }>;
      const binBytes = entries['strokes.bin'];
      const aligned = binBytes.slice().buffer;
      const floats = new Float32Array(aligned);

      let offset = 0;
      for (const rec of index) {
        const pts: BrushStroke['points'] = [];
        for (let i = 0; i < rec.count; i++) {
          pts.push({
            x: Number(floats[offset].toFixed(2)),
            y: Number(floats[offset + 1].toFixed(2)),
            pressure: Number(floats[offset + 2].toFixed(3)),
          });
          offset += 3;
        }

        const [kind, ...rest] = rec.key.split(':');
        const lastPart = rest.join(':');
        const [targetPath, idxStr] = lastPart.split('#');
        const strokeIdx = Number(idxStr);

        if (kind === 'node') {
          const target = project.nodes[targetPath];
          if (target?.brushStrokes?.[strokeIdx]) {
            target.brushStrokes[strokeIdx].points = pts;
          }
        } else if (kind === 'nodecel') {
          const [nid, fStr] = targetPath.split(':');
          const target = project.nodes[nid]?.celFrames?.[Number(fStr)]?.[strokeIdx];
          if (target) target.points = pts;
        } else if (kind === 'cel') {
          const [pageId, layerId, fStr] = targetPath.split(':');
          const page = project.pages.find((p) => p.id === pageId);
          const layer = page?.timeline?.celLayers.find((l) => l.id === layerId);
          const target = layer?.frames?.[Number(fStr)]?.[strokeIdx];
          if (target) target.points = pts;
        }
      }
    }

    return migrateProjectToV3(project);
  }

  // Legacy plain-text JSON .ppaint file
  const rawJson = strFromU8(u8);
  return migrateProjectToV3(JSON.parse(rawJson));
}
