import { describe, expect, it } from 'vitest';
import { computeContactSheetLayout } from '../src/renderer/export/contactSheetLayout';

describe('v3.1 Item 5: Contact Sheet Crop, Columns & Labels Options', () => {
  it('crops each cell in contact-sheet mode and honors custom columns and labels=false', () => {
    const layout = computeContactSheetLayout({
      frameCount: 6,
      sourceWidth: 1920,
      sourceHeight: 1080,
      crop: { x: 400, y: 300, width: 300, height: 200 },
      columns: 3,
      scale: 1,
      maxSize: 1600,
      labels: false,
    });

    expect(layout.cols).toBe(3);
    expect(layout.rows).toBe(2);
    expect(layout.cropW).toBe(300);
    expect(layout.cropH).toBe(200);
    expect(layout.cellW).toBe(300);
    expect(layout.cellH).toBe(200);
    expect(layout.sheetW).toBe(900);
    expect(layout.sheetH).toBe(400);
    expect(layout.showLabels).toBe(false);
  });
});
