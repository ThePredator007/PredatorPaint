import { describe, expect, it } from 'vitest';
import { exportNodeToUnityBundle } from '../src/renderer/export/unityExporter';
import { createStarterProject } from '../src/shared/presets/starterProject';

describe('uGUI export', () => {
  it('lists every node after its parent, on its pivot, without null traps', () => {
    const project = createStarterProject();
    const root = project.nodes['frame-main-menu'];
    const bundle = exportNodeToUnityBundle(root, project);
    const { nodes, root: tree } = JSON.parse(bundle.uguiJson);
    expect(nodes[0].parent).toBe(-1);
    nodes.forEach((n: any, i: number) => {
      expect(n.parent).toBeLessThan(i);
      expect(n.hasText).toBe(n.textMeshPro !== null);
      if (n.image?.spritePath) expect(bundle.spriteBakeTargets.map((b) => b.spriteFilename)).toContain(n.image.spritePath);
    });
    const first = tree.children[0];
    const r = first.rectTransform;
    expect(r.anchoredPosition.x - r.pivot.x * r.sizeDelta.x).toBeCloseTo(project.nodes[first.id].x, 3);
  });
});
