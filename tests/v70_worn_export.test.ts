import { describe, expect, it } from 'vitest';
import { buildPlayablePreviewHtml } from '../src/renderer/export/gameCharacterExporter';
import { wornCanvas, wornLayers } from '../src/renderer/export/wornItems';

const clip = { name: 'x', fps: 60, loop: true, frames: [{ assetId: 'data:,', durationFrames: 4 }] };
const body: any = { id: 'b', name: 'W', width: 100, height: 120, pivotX: 0.5, pivotY: 0.9, childIds: ['s', 'x'], spriteClips: { activeClip: 'idle_S', pixelsPerUnit: 224, clips: { idle_S: clip, run_E: clip, slash_E: clip } } };
const sword: any = { id: 's', x: -30, y: -10, width: 160, height: 140, childIds: [], spriteClips: { equipment3d: { slot: 'main-hand', label: 'sword' }, clips: {} } };
const project: any = { nodes: { b: body, s: sword, x: { id: 'x', childIds: [] } }, assets: {} };

describe('v7.0 export with worn items', () => {
  it('finds worn layers and keeps the foot point where it was', () => {
    expect(wornLayers(body, project)).toEqual([sword]);
    expect(wornLayers(body, { ...project, nodes: { ...project.nodes, s: { ...sword, visible: false } } })).toEqual([]);
    const c = wornCanvas(body, [sword], 2);
    expect([c.width, c.height]).toEqual([320, 280]);
    expect(c.places).toEqual([{ x: 60, y: 20, w: 200, h: 240 }, { x: 0, y: 0, w: 320, h: 280 }]);
    expect(c.pivotX * c.width).toBeCloseTo(60 + 100);
    expect(c.pivotY * c.height).toBeCloseTo(20 + 216);
  });

  it('writes a preview whose script is valid', () => {
    const { html } = buildPlayablePreviewHtml(body, project);
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1];
    expect(() => new Function(script)).not.toThrow();
    expect(html).not.toContain('DRAW_SIZE');
  });
});
