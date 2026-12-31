import React from 'react';
import {
  Brush,
  Circle,
  Combine,
  Eraser,
  Flame,
  FlipHorizontal2,
  Grid3X3,
  Hand,
  Hexagon,
  LayoutTemplate,
  MessageSquare,
  MousePointer2,
  PaintBucket,
  Pencil,
  PenTool,
  Pipette,
  SquaresExclude,
  SquaresIntersect,
  SquaresSubtract,
  Square,
  Star,
  Type,
} from 'lucide-react';
import { ToolType } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';

interface RailTool {
  id: ToolType;
  icon: React.ReactNode;
  label: string;
}

export const ToolRail: React.FC = React.memo(() => {
  const locale = useEditorStore((s) => s.locale);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const activeTool = useEditorStore((s) => s.activeTool);
  const pixelMirrorX = useEditorStore((s) => s.pixelMirrorX);
  const selectedCount = useEditorStore((s) => s.selectedIds.length);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setPixelMirrorX = useEditorStore((s) => s.setPixelMirrorX);
  const performBooleanOp = useEditorStore((s) => s.performBooleanOp);
  const t = translations[locale];

  const navTools: RailTool[] = [
    { id: 'select', icon: <MousePointer2 size={15} />, label: t.toolSelect },
    { id: 'hand', icon: <Hand size={15} />, label: t.toolHand },
  ];

  const shapeTools: RailTool[] = [
    { id: 'frame', icon: <LayoutTemplate size={15} />, label: t.toolFrame },
    { id: 'rectangle', icon: <Square size={15} />, label: t.toolRect },
    { id: 'ellipse', icon: <Circle size={15} />, label: t.toolEllipse },
    { id: 'polygon', icon: <Hexagon size={15} />, label: t.toolPolygon },
    { id: 'star', icon: <Star size={15} />, label: t.toolStar },
  ];

  const drawTools: RailTool[] = [
    { id: 'pen', icon: <PenTool size={15} />, label: t.toolPen },
    { id: 'brush', icon: <Brush size={15} />, label: t.toolBrush },
    { id: 'eraser', icon: <Eraser size={15} />, label: t.toolEraser },
    { id: 'speech-bubble', icon: <MessageSquare size={15} />, label: t.toolBubble },
    { id: 'text', icon: <Type size={15} />, label: t.toolText },
    { id: 'emitter', icon: <Flame size={15} color="#fb923c" />, label: t.toolEmitter },
  ];

  const pixelTools: RailTool[] = [
    { id: 'pixel-pencil', icon: <Pencil size={15} />, label: t.toolPixelPencil },
    { id: 'pixel-eraser', icon: <Eraser size={15} />, label: t.toolPixelEraser },
    { id: 'pixel-fill', icon: <PaintBucket size={15} />, label: t.toolPixelFill },
    { id: 'pixel-eyedropper', icon: <Pipette size={15} />, label: t.toolPixelEyedropper },
    { id: 'pixel-dither', icon: <Grid3X3 size={15} />, label: t.toolPixelDither },
  ];

  const renderGroup = (items: RailTool[]) =>
    items.map((tl) => (
      <button
        key={tl.id}
        className={`rail-btn ${activeTool === tl.id ? 'active' : ''}`}
        title={tl.label}
        aria-label={tl.label}
        onClick={() => setActiveTool(tl.id)}
      >
        {tl.icon}
      </button>
    ));

  return (
    <nav className="tool-rail" aria-label="Araçlar">
      {renderGroup(navTools)}
      <div className="rail-sep" />

      {workspaceMode === 'pixel' ? (
        <>
          {renderGroup(pixelTools)}
          <div className="rail-sep" />
          <button
            className={`rail-btn ${pixelMirrorX ? 'crimson-active' : ''}`}
            title="Mirror X (Simetri)"
            aria-label="Mirror X"
            onClick={() => setPixelMirrorX(!pixelMirrorX)}
          >
            <FlipHorizontal2 size={15} />
          </button>
        </>
      ) : (
        <>
          {renderGroup(shapeTools)}
          <div className="rail-sep" />
          {renderGroup(drawTools)}
        </>
      )}

      <div className="rail-spacer" />

      {workspaceMode !== 'pixel' && (
        <>
          <div className="rail-sep" />
          <button
            className="rail-btn"
            title={t.booleanUnion}
            disabled={selectedCount < 2}
            onClick={() => performBooleanOp('union')}
          >
            <Combine size={14} style={{ opacity: selectedCount >= 2 ? 1 : 0.28 }} />
          </button>
          <button
            className="rail-btn"
            title={t.booleanSubtract}
            disabled={selectedCount < 2}
            onClick={() => performBooleanOp('subtract')}
          >
            <SquaresSubtract size={14} style={{ opacity: selectedCount >= 2 ? 1 : 0.28 }} />
          </button>
          <button
            className="rail-btn"
            title={t.booleanIntersect}
            disabled={selectedCount < 2}
            onClick={() => performBooleanOp('intersect')}
          >
            <SquaresIntersect size={14} style={{ opacity: selectedCount >= 2 ? 1 : 0.28 }} />
          </button>
          <button
            className="rail-btn"
            title={t.booleanExclude}
            disabled={selectedCount < 2}
            onClick={() => performBooleanOp('exclude')}
          >
            <SquaresExclude size={14} style={{ opacity: selectedCount >= 2 ? 1 : 0.28 }} />
          </button>
        </>
      )}
    </nav>
  );
});
