import { describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { encodeFramesToVideo } from '../electron/ffmpegEncoder';
import { encodeRgbaToFastPngBytes } from '../src/renderer/export/fastPngEncoder';
import { buildUnityCutsceneManifest } from '../src/renderer/export/animationExporter';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { createStarterProject } from '../src/shared/presets/starterProject';

function createTestWav(sampleRate = 22050, durationSec = 0.5): Buffer {
  const n = Math.floor(sampleRate * durationSec);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.sin((i / sampleRate) * Math.PI * 2 * 330) * 18000), 44 + i * 2);
  }
  return buf;
}

describe('Stage 5: Frame-Accurate FFmpeg MP4/WebM/GIF, Multi-Atlas & Unity 6 Importer', () => {
  it('encodes frame-accurate H.264 MP4 (with WAV audio), Alpha VP9 WebM, and GIF via FFmpeg', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-s5-vid-'));
    const framesDir = path.join(tmpDir, 'frames');
    await fs.mkdir(framesDir, { recursive: true });

    try {
      const w = 160;
      const h = 120;
      for (let f = 0; f < 12; f++) {
        const rgba = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const insideBox = x >= 20 + f * 6 && x <= 70 + f * 6 && y >= 30 && y <= 90;
            rgba[idx] = insideBox ? 56 : 10;
            rgba[idx + 1] = insideBox ? 189 : 15;
            rgba[idx + 2] = insideBox ? 248 : 28;
            rgba[idx + 3] = insideBox ? 255 : 0; // Semi-transparent background to test VP9 alpha!
          }
        }
        const png = encodeRgbaToFastPngBytes(rgba, w, h);
        await fs.writeFile(path.join(framesDir, `frame_${String(f).padStart(4, '0')}.png`), png);
      }

      const wavPath = path.join(tmpDir, 'sfx.wav');
      await fs.writeFile(wavPath, createTestWav(22050, 0.5));

      const mp4Out = path.join(tmpDir, 'out.mp4');
      await encodeFramesToVideo({
        framesDir,
        fps: 24,
        format: 'mp4',
        outputPath: mp4Out,
        audioTracks: [{ filePath: wavPath, startSec: 0, volume: 0.9, fadeInSec: 0.1 }],
      });
      const mp4Stat = await fs.stat(mp4Out);
      expect(mp4Stat.size).toBeGreaterThan(1000);

      const webmOut = path.join(tmpDir, 'out_alpha.webm');
      await encodeFramesToVideo({
        framesDir,
        fps: 24,
        format: 'webm',
        outputPath: webmOut,
      });
      const webmStat = await fs.stat(webmOut);
      expect(webmStat.size).toBeGreaterThan(500);

      const gifOut = path.join(tmpDir, 'out.gif');
      await encodeFramesToVideo({
        framesDir,
        fps: 12,
        format: 'gif',
        outputPath: gifOut,
      });
      const gifStat = await fs.stat(gifOut);
      expect(gifStat.size).toBeGreaterThan(500);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('splits 192 frames of 1080p across multiple GPU-safe Sprite Atlas pages (<= 4096px)', () => {
    const proj = createStarterProject();
    const stage = { ...proj.nodes['frame-main-menu'], width: 1920, height: 1080 };
    const tl = proj.pages[2].timeline!;
    tl.totalFrames = 192;

    // At 1920x1080 (1x), maxCols = floor(4096/1920) = 2, maxRows = floor(4096/1080) = 3 -> 6 frames per atlas page -> 32 pages!
    const cols = Math.floor(4096 / 1920);
    const rows = Math.floor(4096 / 1080);
    const manifest = JSON.parse(buildUnityCutsceneManifest(stage, tl, cols, rows, 1920, 1080, cols * rows));

    expect(manifest.spriteSheet.atlasWidth).toBeLessThanOrEqual(4096);
    expect(manifest.spriteSheet.atlasHeight).toBeLessThanOrEqual(4096);
    expect(manifest.spriteSheet.totalAtlasPages).toBe(32);
    expect(manifest.spriteSheet.frames[191].atlasPage).toBe(31);
  });

  it('bakes complex gradient/9-slice nodes to sprites, supports per-corner radii & vertical text align, and emits PredatorPaintImporter.cs', () => {
    const proj = createStarterProject();
    const menuCard = proj.nodes['menu-card'];
    menuCard.cornerRadius = [4, 16, 24, 8];
    proj.nodes['menu-title'].text!.verticalAlign = 'top';
    proj.nodes['menu-title'].text!.textAlign = 'left';

    const bundle = exportNodeToUnityBundle(proj.nodes['frame-main-menu'], proj);
    expect(bundle.uss).toContain('border-top-left-radius: 4px;');
    expect(bundle.uss).toContain('border-bottom-right-radius: 24px;');
    expect(bundle.uss).toContain('-unity-text-align: upper-left;');
    expect(bundle.spriteBakeTargets.some((t) => t.nodeId === 'menu-card')).toBe(true);
    expect(bundle.editorScriptCs).toContain('class PredatorPaintImporter');
    expect(bundle.editorScriptCs).toContain('PrefabUtility.SaveAsPrefabAsset');
  });
});
