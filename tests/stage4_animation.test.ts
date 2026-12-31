import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { useEditorStore } from '../src/renderer/store/editorStore';
import {
  compileSceneToDrawList,
  computeIkRotations,
  evaluateEasing,
  interpolateNodeKeyframes,
} from '../src/renderer/engine/sceneDrawList';
import { analyzeAudioFile } from '../electron/audioAnalyzer';

function makeTestWavBuffer(sampleRate = 22050, durationSec = 0.5): Buffer {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.round(Math.sin(2 * Math.PI * 440 * t) * 24000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

describe('Stage 4: Keyframes, Easing, Pivot, Morphing, 2-Bone IK, Emitters, Audio & Empty Timeline', () => {
  it('creates an EMPTY timeline on new pages (no sample stick-figure strokes) and supports >= 3600 frames', () => {
    const store = useEditorStore.getState();
    store.newProject('Hospital Anim');
    const newPageId = useEditorStore.getState().addPage('Ward Cutscene', '#05070e', true);
    const page = useEditorStore.getState().project.pages.find((p) => p.id === newPageId)!;

    expect(page.timeline).toBeDefined();
    const totalStrokes = page.timeline!.celLayers.reduce(
      (sum, l) => sum + Object.values(l.frames).reduce((s2, arr) => s2 + arr.length, 0),
      0
    );
    expect(totalStrokes).toBe(0); // Completely clean!

    useEditorStore.getState().updateTimelineConfig({ totalFrames: 4800 });
    expect(useEditorStore.getState().project.pages.find((p) => p.id === newPageId)!.timeline!.totalFrames).toBe(4800);
  });

  it('supports batch setKeyframes (even before node exists), get/deleteKeyframes, keepKeyframes, easing, hold, color & path morph', () => {
    const store = useEditorStore.getState();
    store.newProject('Keyframe Lab');
    store.ensureTimeline();

    // Set keyframes for a not-yet-created node ID 'ghost-lantern'!
    const count = useEditorStore.getState().setKeyframesBatch({
      'ghost-lantern': [
        { frame: 0, x: 0, y: 0, fillColor: '#ff0000', svgPath: 'M 0 0 L 10 0 L 10 10 Z', easing: 'hold' },
        { frame: 10, x: 100, y: 50, fillColor: '#00ff00', svgPath: 'M 0 0 L 20 0 L 20 20 Z', easing: 'in-out' },
        { frame: 20, x: 200, y: 100, fillColor: '#0000ff', svgPath: 'M 0 0 L 40 0 L 40 40 Z', easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
      ],
    });
    expect(count).toBe(3);

    const track = useEditorStore.getState().getKeyframes(['ghost-lantern'])['ghost-lantern'];
    expect(track).toHaveLength(3);

    // Hold easing keeps frame 0 value until frame 10!
    const at5 = interpolateNodeKeyframes(track, 5)!;
    expect(at5.x).toBe(0);
    expect(at5.fillColor).toBe('#ff0000');

    // Smooth in-out & color/path morph between frame 10 and 20
    const at15 = interpolateNodeKeyframes(track, 15)!;
    expect(at15.x).toBeCloseTo(150, 0);
    expect(at15.svgPath).toContain('30');
    expect(evaluateEasing(0.5, 'back')).not.toBe(0.5);
    expect(evaluateEasing(0.5, 'elastic')).not.toBe(0.5);

    // Now create 'ghost-lantern', then delete with keepKeyframes: true vs false
    useEditorStore.getState().createNode({ id: 'ghost-lantern', name: 'Lantern', type: 'path', width: 50, height: 50 });
    useEditorStore.getState().deleteNodes(['ghost-lantern'], { keepKeyframes: true });
    expect(useEditorStore.getState().getKeyframes(['ghost-lantern'])['ghost-lantern']).toHaveLength(3);

    // Recreate and delete WITHOUT keepKeyframes -> track is cleaned up!
    useEditorStore.getState().createNode({ id: 'ghost-lantern', name: 'Lantern', type: 'path', width: 50, height: 50 });
    useEditorStore.getState().deleteNodes(['ghost-lantern']);
    expect(useEditorStore.getState().getKeyframes(['ghost-lantern'])['ghost-lantern']).toHaveLength(0);

    // Test deleteKeyframes by range
    useEditorStore.getState().setKeyframesBatch({
      n1: [{ frame: 0, x: 0 }, { frame: 5, x: 50 }, { frame: 12, x: 120 }],
    });
    const removed = useEditorStore.getState().deleteKeyframes({ nodeIds: ['n1'], frameRange: [4, 10] });
    expect(removed).toBe(1);
    expect(useEditorStore.getState().getKeyframes(['n1']).n1).toHaveLength(2);
  });

  it('solves 2-bone analytical IK accurately when target is keyframed', () => {
    const store = useEditorStore.getState();
    store.newProject('Grandfather Arm IK');
    store.ensureTimeline();

    // Build stage -> upperArm (L1=100 horizontal) -> forearm (L2=80 horizontal) -> hand, plus animated ik-target!
    useEditorStore.getState().batchUpsertNodes([
      { id: 'ik-stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 800, height: 600 },
      { id: 'upper-arm', name: 'Upper Arm', type: 'rectangle', parentId: 'ik-stage', x: 200, y: 200, width: 100, height: 20, pivotX: 0, pivotY: 0.5 },
      { id: 'fore-arm', name: 'Forearm', type: 'rectangle', parentId: 'upper-arm', x: 100, y: 1, width: 80, height: 18, pivotX: 0, pivotY: 0.5 },
      { id: 'hand', name: 'Hand Tip', type: 'ellipse', parentId: 'fore-arm', x: 80, y: 4, width: 10, height: 10, pivotX: 0, pivotY: 0.5 },
      { id: 'ik-target', name: 'Reach Target', type: 'ellipse', parentId: 'ik-stage', x: 310, y: 290, width: 10, height: 10, pivotX: 0, pivotY: 0.5 },
    ]);

    useEditorStore.getState().setKeyframesBatch({
      'ik-target': [
        { frame: 0, x: 310, y: 290 },
        { frame: 10, x: 260, y: 320 },
      ],
    });

    useEditorStore.getState().setTwoBoneIk({
      rootNodeId: 'upper-arm',
      midNodeId: 'fore-arm',
      endNodeId: 'hand',
      targetNodeId: 'ik-target',
      bendDirection: 1,
    });

    const proj = useEditorStore.getState().project;
    for (const testFrame of [0, 5, 10]) {
      const ik = computeIkRotations(proj, testFrame);
      const r1 = (ik['upper-arm'].rotationDeg * Math.PI) / 180;
      const r2 = r1 + (ik['fore-arm'].rotationDeg * Math.PI) / 180;

      // Forward kinematics from shoulder pivot (200, 210) with L1=100, L2=80:
      const solvedHandX = 200 + 100 * Math.cos(r1) + 80 * Math.cos(r2);
      const solvedHandY = 210 + 100 * Math.sin(r1) + 80 * Math.sin(r2);

      const targetKf = interpolateNodeKeyframes(proj.pages[0].timeline!.nodeKeyframes['ik-target'], testFrame)!;
      const targetPivotX = targetKf.x!;
      const targetPivotY = targetKf.y! + 5;

      expect(Math.hypot(solvedHandX - targetPivotX, solvedHandY - targetPivotY)).toBeLessThan(0.5);
    }

    // Also verify procedural motions (sway + parallax) compile cleanly
    useEditorStore.getState().updateNode('ik-target', {
      motions: [
        { type: 'sway', enabled: true, amplitude: 8, speed: 2 },
        { type: 'parallax', enabled: true, depth: 0.5 },
      ],
    });
    const dl = compileSceneToDrawList(useEditorStore.getState().project.nodes['ik-stage'], useEditorStore.getState().project, {
      animationFrame: 3,
    });
    expect(dl.root.children.length).toBeGreaterThanOrEqual(2);
  });

  it('extracts accurate duration and normalized waveform peaks from PCM WAV files', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-wav-'));
    try {
      const wavPath = path.join(tmpDir, 'ambience.wav');
      await fs.writeFile(wavPath, makeTestWavBuffer(22050, 0.5));

      const info = await analyzeAudioFile(wavPath, 32);
      expect(info.durationSec).toBeCloseTo(0.5, 1);
      expect(info.waveformPeaks).toHaveLength(32);
      expect(Math.max(...info.waveformPeaks)).toBeGreaterThan(0.6);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
