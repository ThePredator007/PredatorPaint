export interface ContactSheetLayoutInput {
  frameCount: number;
  sourceWidth: number;
  sourceHeight: number;
  crop?: { x: number; y: number; width: number; height: number };
  columns?: number;
  scale?: number;
  maxSize?: number;
  labels?: boolean;
}

export interface ContactSheetLayoutResult {
  cols: number;
  rows: number;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  renderScale: number;
  cellW: number;
  cellH: number;
  sheetW: number;
  sheetH: number;
  showLabels: boolean;
}

export function computeContactSheetLayout(input: ContactSheetLayoutInput): ContactSheetLayoutResult {
  const cols = input.columns
    ? Math.max(1, Math.min(input.frameCount, Math.round(input.columns)))
    : Math.min(4, Math.max(1, Math.ceil(Math.sqrt(input.frameCount))));
  const rows = Math.max(1, Math.ceil(input.frameCount / cols));

  const cropX = input.crop ? Math.max(0, input.crop.x) : 0;
  const cropY = input.crop ? Math.max(0, input.crop.y) : 0;
  const cropW = input.crop ? Math.max(1, Math.min(input.sourceWidth - cropX, input.crop.width)) : input.sourceWidth;
  const cropH = input.crop ? Math.max(1, Math.min(input.sourceHeight - cropY, input.crop.height)) : input.sourceHeight;

  const baseScale = input.scale ?? 1;
  const maxSheetSize = input.maxSize ?? 1600;
  const cellScale = Math.min(
    baseScale,
    maxSheetSize / Math.max(1, cols * cropW),
    maxSheetSize / Math.max(1, rows * cropH)
  );

  const cellW = Math.max(16, Math.round(cropW * cellScale));
  const cellH = Math.max(16, Math.round(cropH * cellScale));

  return {
    cols,
    rows,
    cropX,
    cropY,
    cropW,
    cropH,
    renderScale: cellScale,
    cellW,
    cellH,
    sheetW: cols * cellW,
    sheetH: rows * cellH,
    showLabels: input.labels !== false,
  };
}
