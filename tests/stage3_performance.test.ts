import { describe, expect, it } from 'vitest';
import { BrushStroke } from '../src/shared/types/scene';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { encodeProjectBuffer, decodeProjectBuffer } from '../src/shared/projectCodec';
import { studioJobManager } from '../src/renderer/bridge/jobManager';

describe('Stage 3: 20,000-Stroke + 400-Node Performance, Batch History & Async Jobs', () => {
  it('updates 1 keyframe in < 5 ms and 1,000 keyframes in < 1,000 ms on a 20,000-stroke + 400-node scene', () => {
    const store = useEditorStore.getState();
    store.newProject('Hospital 20k Benchmark');
    store.ensureTimeline();

    // Populate 400 scene nodes
    const batchNodes = [
      { id: 'stage-1080p', name: 'Stage 1920x1080', type: 'frame' as const, x: 0, y: 0, width: 1920, height: 1080 },
    ];
    for (let i = 1; i < 400; i++) {
      batchNodes.push({
        id: `prop-${i}`,
        name: `Hospital Prop ${i}`,
        type: 'rectangle' as const,
        parentId: 'stage-1080p',
        x: (i * 23) % 1800,
        y: (i * 17) % 980,
        width: 48,
        height: 48,
      } as any);
    }
    useEditorStore.getState().batchUpsertNodes(batchNodes);

    // Populate 20,000 brush strokes across cel frames
    const strokes: BrushStroke[] = [];
    for (let s = 0; s < 20000; s++) {
      strokes.push({
        id: `st-${s}`,
        color: '#94a3b8',
        width: 4,
        opacity: 0.9,
        points: [
          { x: (s * 7) % 1900, y: (s * 13) % 1060, pressure: 0.8 },
          { x: ((s * 7) % 1900) + 18, y: ((s * 13) % 1060) + 12, pressure: 1 },
          { x: ((s * 7) % 1900) + 34, y: ((s * 13) % 1060) + 4, pressure: 0.6 },
        ],
      });
    }
    useEditorStore.getState().addBrushStrokesToCel(strokes, 0);

    // Warm up JIT once
    useEditorStore.getState().upsertNodeKeyframe('prop-1', { frame: 0, x: 10, y: 10 }, false);

    // Measure 1 keyframe update WITH history checkpoint
    const t0 = performance.now();
    useEditorStore.getState().upsertNodeKeyframe('prop-2', { frame: 5, x: 120, y: 240, rotation: 15 });
    const singleMs = performance.now() - t0;
    console.log(`[Benchmark] Single keyframe on 20k strokes + 400 nodes: ${singleMs.toFixed(3)} ms`);
    expect(singleMs).toBeLessThan(5);

    // Measure 1,000 keyframes inside beginBatch / endBatch (single undo checkpoint!)
    const historyBefore = useEditorStore.getState().past.length;
    const t1 = performance.now();
    useEditorStore.getState().beginBatch();
    for (let k = 0; k < 1000; k++) {
      const targetId = `prop-${(k % 399) + 1}`;
      useEditorStore.getState().upsertNodeKeyframe(targetId, {
        frame: k % 192,
        x: k * 0.5,
        y: k * 0.25,
        scaleX: 1.05,
      });
    }
    useEditorStore.getState().endBatch();
    const thousandMs = performance.now() - t1;
    console.log(`[Benchmark] 1,000 sequential keyframes in batch: ${thousandMs.toFixed(2)} ms`);
    expect(thousandMs).toBeLessThan(1000);
    expect(useEditorStore.getState().past.length).toBe(historyBefore + 1); // Only 1 undo step consumed!

    // Measure ZIP binary container vs indented JSON size
    const proj = useEditorStore.getState().project;
    const legacyIndentedBytes = Buffer.byteLength(JSON.stringify(proj, null, 2), 'utf-8');
    const zipBytes = encodeProjectBuffer(proj).byteLength;
    console.log(
      `[Benchmark] 20k-stroke .ppaint size: legacy JSON = ${(legacyIndentedBytes / (1024 * 1024)).toFixed(2)} MB -> v3 ZIP+strokes.bin = ${(zipBytes / (1024 * 1024)).toFixed(2)} MB`
    );
    expect(zipBytes).toBeLessThan(legacyIndentedBytes * 0.35);

    const decoded = decodeProjectBuffer(encodeProjectBuffer(proj));
    expect(Object.keys(decoded.nodes).length).toBe(400);
    expect(decoded.pages[0].timeline?.celLayers[0].frames[0].length).toBe(20000);
  });

  it('tracks progress and supports cancellation in studioJobManager', async () => {
    const job = studioJobManager.startJob('Long Render Job', async ({ signal, reportProgress }) => {
      for (let step = 1; step <= 10; step++) {
        if (signal.aborted) throw new Error('Aborted');
        reportProgress(step * 10, `Rendering frame ${step}/10`);
        await new Promise((r) => setTimeout(r, 15));
      }
      return { ok: true };
    });

    await new Promise((r) => setTimeout(r, 35));
    const mid = studioJobManager.getJob(job.jobId);
    expect(mid?.percent).toBeGreaterThan(0);

    studioJobManager.cancelJob(job.jobId);
    await new Promise((r) => setTimeout(r, 30));
    const after = studioJobManager.getJob(job.jobId);
    expect(after?.status).toBe('canceled');
  });
});
