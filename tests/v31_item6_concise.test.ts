import { describe, expect, it } from 'vitest';
import {
  formatBatchIdsResponse,
  formatImportSvgResponse,
  summarizeSceneNode,
} from '../src/shared/nodeValidation';
import { useEditorStore } from '../src/renderer/store/editorStore';

describe('v3.1 Item 6: Concise Default Responses & Optional Verbose Mode', () => {
  it('omits massive ID lists by default on import_svg, batch_upsert_nodes, duplicate_nodes, and group_nodes unless verbose=true', () => {
    const ids = Array.from({ length: 187 }, (_, i) => `svg-node-${i}`);

    const svgDefault = formatImportSvgResponse('svg-root-1', ids, 12, false);
    expect(svgDefault).toEqual({ rootId: 'svg-root-1', nodeCount: 187, revision: 12 });
    expect((svgDefault as any).createdIds).toBeUndefined();

    const svgVerbose = formatImportSvgResponse('svg-root-1', ids, 12, true);
    expect(svgVerbose.createdIds?.length).toBe(187);

    const batchDefault = formatBatchIdsResponse(ids, 13, 'upsertedIds', false);
    expect(batchDefault).toEqual({ count: 187, firstId: 'svg-node-0', revision: 13 });
    expect((batchDefault as any).upsertedIds).toBeUndefined();

    const dupDefault = formatBatchIdsResponse(ids, 14, 'duplicatedIds', false);
    expect((dupDefault as any).duplicatedIds).toBeUndefined();
    expect(dupDefault.count).toBe(187);

    const store = useEditorStore.getState();
    store.newProject('Group Concise');
    store.batchUpsertNodes([
      { id: 'n1', name: 'N1', type: 'rectangle', x: 0, y: 0, width: 20, height: 20 },
      { id: 'n2', name: 'N2', type: 'rectangle', x: 30, y: 0, width: 20, height: 20 },
    ]);
    const grp = store.groupNodes(['n1', 'n2'], 'G1');
    const grpSummary = summarizeSceneNode(grp, 15, false);
    expect(grpSummary.childCount).toBe(2);
    expect(grpSummary.childIds).toBeUndefined();
  });
});
