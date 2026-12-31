import { describe, expect, it } from 'vitest';
import { clipSchema, resolveClips } from '../mcp-server/src/characterDesign';
import { resolveCreatureClips } from '../mcp-server/src/creatureDesign';
import { frameCount } from '../mcp-server/src/render3d';
import { encodePixelGridRle, resolvePixelSpriteFrameAtTimelineFrame } from '../src/renderer/engine/pixelEngine';
import { pixelSpriteFromRender, type RenderManifest } from '../src/renderer/engine/renderedSprites';
import { buildPixelSpriteSheetBundle } from '../src/renderer/export/pixelExporter';

const manifest = (durations?: number[]): RenderManifest => ({
  gridWidth: 4, gridHeight: 4, supersample: 1, directions: ['S'], canvasPad: { x: 0, top: 0, bottom: 0 }, pivotFromBottom: 1,
  clips: [{ name: 'combo', file: 'a.png', frames: 3, fps: 10, loop: false, hitFrame: 1, hitFrames: [1], durations, skeleton: null }],
});
const atlas = { width: 12, height: 4, data: new Uint8ClampedArray(12 * 4 * 4).map((_, i) => (i % 4 === 3 ? 255 : 120)) };

describe('v6.3 blended motions and weight', () => {
  it('takes passages, combos and mixed clips', () => {
    const clips = [
      { name: 'idle-to-run', from: 'idle', to: 'run' },
      { name: 'combo', chain: ['slash', 'thrust'], hitStop: 0.08, trail: true },
      { name: 'run-slash', legs: 'run', upper: 'slash', trail: { color: '#ff8800' } },
    ];
    for (const c of clips) expect(clipSchema.safeParse(c).success, c.name).toBe(true);
    const out = resolveClips(clips, 'one-hand');
    expect(out.every((c) => c.hold === 'one-hand' && !c.motion)).toBe(true);
    expect(frameCount(out[1])).toBe(14);
  });

  it('explains clips that ask for too little or too much', () => {
    expect(() => resolveClips([{ name: 'x', from: 'idle' }], 'none')).toThrow(/from and to belong together/);
    expect(() => resolveClips([{ name: 'x', motion: 'run', chain: ['slash', 'kick'] }], 'none')).toThrow(/only one of/);
    expect(() => resolveClips([{ name: 'x', chain: ['slash', 'kick'], hit: 0.5 }], 'none')).toThrow(/hit does not work/);
    expect(() => resolveClips([{ name: 'x', path: 'a.fbx', trail: true }], 'none')).toThrow(/trail needs/);
  });

  it('gives creatures passages and combos, but no arms to mix', () => {
    expect(resolveCreatureClips([{ name: 'double', chain: ['attack', 'attack'] }])[0].motion).toBeUndefined();
    expect(() => resolveCreatureClips([{ name: 'x', legs: 'run', upper: 'attack' }])).toThrow(/only for characters/);
  });

  it('freezes pixel clips on the hit, in the studio and in Unity', () => {
    const even = pixelSpriteFromRender(manifest([0.1, 0.1, 0.1]), [atlas], {});
    expect(even.animations.combo.framesByDirection.S![0].durationMs).toBeUndefined();
    const held = pixelSpriteFromRender(manifest([0.1, 0.3, 0.1]), [atlas], {});
    held.activeAnimation = 'combo';
    held.activeDirection = 'S';
    const at = (f: number) => resolvePixelSpriteFrameAtTimelineFrame(held, f, 20)!.frameIndex;
    expect([0, 1, 2, 5, 7, 8, 50].map(at)).toEqual([0, 0, 1, 1, 1, 2, 2]);
    const cs = (s: typeof even) => buildPixelSpriteSheetBundle('hero', s).unityImporterCs;
    expect(cs(held)).toContain('new[] { 0.1f, 0.3f, 0.1f }');
    expect(cs(even)).not.toContain('new[] { 0.1f');
    expect(encodePixelGridRle(new Uint8Array(1))).toBeTruthy();
  });
});
