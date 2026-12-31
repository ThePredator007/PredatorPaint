import React, { useEffect, useRef } from 'react';
import { InteractionStateName, PredatorProject, SceneNode } from '@shared/types/scene';
import {
  CompiledDrawNode,
  compileSceneToDrawList,
} from '../../engine/sceneDrawList';
import {
  ensureProjectFontsLoaded,
  preloadDrawListImages,
  renderDrawListToCanvas2D,
} from '../../engine/canvas2dRenderer';
import { useEditorStore } from '../../store/editorStore';

interface CanvasArtboardProps {
  rootNode: SceneNode;
  project: PredatorProject;
  selectedIds: string[];
  activeEditState: InteractionStateName;
  showNineSliceGuides: boolean;
  animationFrame?: number;
  bakeCamera?: boolean;
  includeSubtitles?: boolean;
  interactiveMode?: boolean;
  onSelectNode?: (nodeId: string, multi: boolean, e: React.MouseEvent) => void;
  onNavigateFrame?: (targetFrameId: string) => void;
}

function hitTestCompiledNode(
  node: CompiledDrawNode,
  localX: number,
  localY: number
): CompiledDrawNode | null {
  // Check children in reverse draw order (topmost Z first)
  for (let i = node.children.length - 1; i >= 0; i--) {
    const child = node.children[i];
    const cx = localX - child.x;
    const cy = localY - child.y;
    const hitChild = hitTestCompiledNode(child, cx, cy);
    if (hitChild) return hitChild;
  }

  if (localX >= 0 && localX <= node.width && localY >= 0 && localY <= node.height) {
    return node;
  }
  return null;
}

export const CanvasArtboard: React.FC<CanvasArtboardProps> = React.memo(
  ({
    rootNode,
    project,
    selectedIds,
    activeEditState,
    showNineSliceGuides,
    animationFrame,
    bakeCamera = false,
    includeSubtitles = false,
    interactiveMode = false,
    onSelectNode,
    onNavigateFrame,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [hoveredInteractiveId, setHoveredInteractiveId] = React.useState<string | null>(null);
    const [pressedInteractiveId, setPressedInteractiveId] = React.useState<string | null>(null);
    const compiledRef = useRef<ReturnType<typeof compileSceneToDrawList> | null>(null);
    const isPlayingAnimation = useEditorStore((s) => s.isPlayingAnimation);
    const pixelActiveFrameIndex = useEditorStore((s) => s.pixelActiveFrameIndex);

    const bleedPad = React.useMemo(() => {
      if (rootNode.type === 'frame' && rootNode.clipContent) return 0;
      const maxBlur = rootNode.effects.reduce(
        (m, ef) => (ef.enabled ? Math.max(m, (ef.blur || 0) + Math.abs(ef.x || 0) + Math.abs(ef.y || 0) + (ef.spread || 0)) : m),
        0
      );
      if (rootNode.type === 'emitter' || rootNode.uiFx?.length) return Math.max(96, Math.ceil(maxBlur * 2));
      if (maxBlur > 0) return Math.ceil(maxBlur * 2 + 16);
      return 0;
    }, [rootNode]);

    const pixelFrameOverride = React.useMemo(() => {
      if (isPlayingAnimation || selectedIds.length !== 1) return undefined;
      const sel = project.nodes[selectedIds[0]];
      if (!sel || sel.type !== 'pixel-sprite') return undefined;
      return { nodeId: sel.id, frameIndex: pixelActiveFrameIndex };
    }, [isPlayingAnimation, selectedIds, project.nodes, pixelActiveFrameIndex]);

    const interactiveMap = React.useMemo(() => {
      if (!interactiveMode) return undefined;
      const map: Record<string, InteractionStateName> = {};
      if (hoveredInteractiveId) map[hoveredInteractiveId] = 'hover';
      if (pressedInteractiveId) map[pressedInteractiveId] = 'pressed';
      return map;
    }, [interactiveMode, hoveredInteractiveId, pressedInteractiveId]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      let cancelled = false;

      const drawList = compileSceneToDrawList(rootNode, project, {
        animationFrame,
        bakeCamera,
        includeSubtitles,
        activeEditState,
        selectedIds,
        interactiveStateMap: interactiveMap,
        pixelFrameOverride,
      });
      compiledRef.current = drawList;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const canvasLogicalW = rootNode.width + bleedPad * 2;
      const canvasLogicalH = rootNode.height + bleedPad * 2;
      const targetW = Math.max(1, Math.round(canvasLogicalW * dpr));
      const targetH = Math.max(1, Math.round(canvasLogicalH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const paint = () => {
        if (cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        if (bleedPad > 0) {
          ctx.translate(bleedPad * dpr, bleedPad * dpr);
        }
        renderDrawListToCanvas2D(ctx, drawList, dpr);
        ctx.restore();
      };

      paint();
      Promise.all([ensureProjectFontsLoaded(drawList.fonts), preloadDrawListImages(drawList, dpr, () => cancelled)]).then(() => {
        if (!cancelled) paint();
      });

      return () => {
        cancelled = true;
      };
    }, [
      rootNode,
      project,
      selectedIds,
      activeEditState,
      animationFrame,
      bakeCamera,
      includeSubtitles,
      interactiveMap,
      pixelFrameOverride,
      bleedPad,
    ]);

    const getLocalPoint = (e: React.MouseEvent): { x: number; y: number } => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
      const canvasLogicalW = rootNode.width + bleedPad * 2;
      const canvasLogicalH = rootNode.height + bleedPad * 2;
      return {
        x: ((e.clientX - rect.left) / rect.width) * canvasLogicalW - bleedPad,
        y: ((e.clientY - rect.top) / rect.height) * canvasLogicalH - bleedPad,
      };
    };

    const findInteractiveAncestor = (startId: string): SceneNode | null => {
      let cur: SceneNode | undefined = project.nodes[startId];
      while (cur) {
        if (cur.states?.hover || cur.states?.pressed || cur.navigateToFrameId || cur.componentTag === 'button') {
          return cur;
        }
        cur = cur.parentId ? project.nodes[cur.parentId] : undefined;
      }
      return null;
    };

    const handleMouseDown = (e: React.MouseEvent) => {
      const pt = getLocalPoint(e);
      const hit = compiledRef.current ? hitTestCompiledNode(compiledRef.current.root, pt.x, pt.y) : null;
      const targetId = hit?.id ?? rootNode.id;

      if (interactiveMode) {
        const inter = findInteractiveAncestor(targetId);
        if (inter) setPressedInteractiveId(inter.id);
        return;
      }

      const sceneNode = project.nodes[targetId];
      if (sceneNode?.locked) return;
      e.stopPropagation();
      onSelectNode?.(targetId, e.shiftKey, e);
    };

    const handleMouseMove = (e: React.MouseEvent) => {
      if (!interactiveMode || !compiledRef.current) return;
      const pt = getLocalPoint(e);
      const hit = hitTestCompiledNode(compiledRef.current.root, pt.x, pt.y);
      const inter = hit ? findInteractiveAncestor(hit.id) : null;
      setHoveredInteractiveId(inter?.id ?? null);
    };

    const handleClick = (e: React.MouseEvent) => {
      if (!interactiveMode || !compiledRef.current) return;
      const pt = getLocalPoint(e);
      const hit = hitTestCompiledNode(compiledRef.current.root, pt.x, pt.y);
      const inter = hit ? findInteractiveAncestor(hit.id) : null;
      if (inter?.navigateToFrameId) {
        e.stopPropagation();
        onNavigateFrame?.(inter.navigateToFrameId);
      }
    };

    const isRootSelected = selectedIds.includes(rootNode.id);
    const selectedSingle = selectedIds.length === 1 ? project.nodes[selectedIds[0]] : null;

    return (
      <div
        data-node-id={rootNode.id}
        style={{
          position: 'absolute',
          left: rootNode.x,
          top: rootNode.y,
          width: rootNode.width,
          height: rootNode.height,
          cursor: interactiveMode && hoveredInteractiveId ? 'pointer' : undefined,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={() => interactiveMode && setPressedInteractiveId(null)}
        onMouseLeave={() => {
          if (interactiveMode) {
            setHoveredInteractiveId(null);
            setPressedInteractiveId(null);
          }
        }}
        onClick={handleClick}
      >
        {!interactiveMode && rootNode.type === 'frame' && rootNode.parentId === null && (
          <div
            style={{
              position: 'absolute',
              top: -22,
              left: 0,
              fontSize: 11,
              fontWeight: 700,
              color: isRootSelected ? '#38bdf8' : '#94a3b8',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
            }}
          >
            {rootNode.name}
          </div>
        )}

        <canvas
          ref={canvasRef}
          style={{
            position: bleedPad > 0 ? 'absolute' : undefined,
            left: bleedPad > 0 ? -bleedPad : undefined,
            top: bleedPad > 0 ? -bleedPad : undefined,
            width: rootNode.width + bleedPad * 2,
            height: rootNode.height + bleedPad * 2,
            display: 'block',
            pointerEvents: bleedPad > 0 ? 'auto' : undefined,
          }}
        />

        {!interactiveMode && showNineSliceGuides && selectedSingle?.nineSlice?.enabled && selectedSingle.id === rootNode.id && (
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 35 }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: selectedSingle.nineSlice.top, borderTop: '1px dashed #f97316' }} />
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: selectedSingle.nineSlice.bottom, borderBottom: '1px dashed #f97316' }} />
            <div style={{ position: 'absolute', top: 0, bottom: 0, left: selectedSingle.nineSlice.left, borderLeft: '1px dashed #f97316' }} />
            <div style={{ position: 'absolute', top: 0, bottom: 0, right: selectedSingle.nineSlice.right, borderRight: '1px dashed #f97316' }} />
          </div>
        )}
      </div>
    );
  }
);
