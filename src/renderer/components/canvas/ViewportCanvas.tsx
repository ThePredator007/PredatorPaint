import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Pause, Play, RotateCcw } from 'lucide-react';
import { BezierPoint, BrushPoint, NodeType } from '@shared/types/scene';
import { makeId, useEditorStore } from '../../store/editorStore';
import { bezierPointsToSvgPath } from '../../engine/vectorGeometry';
import {
  brushStrokeToSvgPath,
  resolveCelStrokesAtFrame,
} from '../../engine/brushAndStoryEngine';
import { CanvasArtboard } from './CanvasArtboard';
import { translations } from '../../i18n/translations';
import {
  decodePixelGridRle,
  drawBayerDitherPixel,
  encodePixelGridRle,
  findOrAddPaletteColor,
  floodFillPixels,
  setPixel,
} from '../../engine/pixelEngine';

interface DragSession {
  mode: 'pan' | 'move' | 'resize' | 'draw' | 'brush' | 'erase' | 'pixel-paint';
  startClientX: number;
  startClientY: number;
  startPanX: number;
  startPanY: number;
  nodeId?: string;
  origX?: number;
  origY?: number;
  origW?: number;
  origH?: number;
  handle?: 'se' | 'e' | 's';
  drawStartWorld?: { x: number; y: number };
  drawCurrentWorld?: { x: number; y: number };
  targetParentId?: string | null;
}

export const ViewportCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Selector-based store subscriptions (prevents unnecessary re-renders!)
  const project = useEditorStore((s) => s.project);
  const locale = useEditorStore((s) => s.locale);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const activeTool = useEditorStore((s) => s.activeTool);
  const brushConfig = useEditorStore((s) => s.brushConfig);
  const isPlayingAnimation = useEditorStore((s) => s.isPlayingAnimation);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const activeEditState = useEditorStore((s) => s.activeEditState);
  const viewport = useEditorStore((s) => s.viewport);

  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const setViewport = useEditorStore((s) => s.setViewport);
  const createNode = useEditorStore((s) => s.createNode);
  const updateNode = useEditorStore((s) => s.updateNode);
  const deleteNodes = useEditorStore((s) => s.deleteNodes);
  const duplicateNodes = useEditorStore((s) => s.duplicateNodes);
  const addBrushStrokesToCel = useEditorStore((s) => s.addBrushStrokesToCel);
  const eraseCelStrokesAt = useEditorStore((s) => s.eraseCelStrokesAt);
  const setCurrentFrame = useEditorStore((s) => s.setCurrentFrame);
  const setIsPlayingAnimation = useEditorStore((s) => s.setIsPlayingAnimation);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const commitCheckpoint = useEditorStore((s) => s.commitCheckpoint);

  const t = translations[locale];
  const [spacePressed, setSpacePressed] = useState(false);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const [penPoints, setPenPoints] = useState<BezierPoint[]>([]);
  const [penOrigin, setPenOrigin] = useState<{ x: number; y: number } | null>(null);
  const [liveBrushPts, setLiveBrushPts] = useState<BrushPoint[]>([]);

  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const timeline = activePage?.timeline;
  const stageRoot = activePage?.rootIds[0] ? project.nodes[activePage.rootIds[0]] : undefined;
  const stageOffsetX = stageRoot?.x ?? 80;
  const stageOffsetY = stageRoot?.y ?? 60;

  useEffect(() => {
    if (!isPlayingAnimation || !timeline) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, timeline.fps)));
    const id = setInterval(() => {
      const st = useEditorStore.getState();
      const latestTl = st.project.pages.find((p) => p.id === st.project.activePageId)?.timeline;
      if (!latestTl) return;
      const next = latestTl.currentFrame + 1;
      if (next >= latestTl.totalFrames) {
        if (latestTl.loop) setCurrentFrame(0);
        else setIsPlayingAnimation(false);
      } else {
        setCurrentFrame(next);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [isPlayingAnimation, timeline?.fps, setCurrentFrame, setIsPlayingAnimation]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.panX) / viewport.zoom,
      y: (clientY - rect.top - viewport.panY) / viewport.zoom,
    };
  };

  const commitPenPath = (closed = true) => {
    if (penPoints.length >= 2 && penOrigin) {
      const xs = penPoints.map((p) => p.x);
      const ys = penPoints.map((p) => p.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);
      const localPts = penPoints.map((p) => ({
        x: p.x - minX,
        y: p.y - minY,
        handleIn: p.handleIn ? { x: p.handleIn.x - minX, y: p.handleIn.y - minY } : undefined,
        handleOut: p.handleOut ? { x: p.handleOut.x - minX, y: p.handleOut.y - minY } : undefined,
      }));
      const w = Math.max(16, Math.round(maxX - minX));
      const h = Math.max(16, Math.round(maxY - minY));
      createNode({
        type: 'path',
        name: 'Custom Vector Path',
        x: Math.round(minX),
        y: Math.round(minY),
        width: w,
        height: h,
        intrinsicPathWidth: w,
        intrinsicPathHeight: h,
        points: localPts,
        closedPath: closed,
        svgPath: bezierPointsToSvgPath(localPts, closed),
        fills: closed ? [{ id: 'f-pen', type: 'solid', enabled: true, color: '#38bdf8', opacity: 0.85 }] : [],
        strokes: [{ id: 's-pen', enabled: true, color: '#f8fafc', width: 2.5, opacity: 1, align: 'center' }],
      });
    }
    setPenPoints([]);
    setPenOrigin(null);
    setActiveTool('select');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        setSpacePressed(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateNodes(selectedIds);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0 && activeTool !== 'pen') {
          e.preventDefault();
          deleteNodes(selectedIds);
        }
      } else if (e.key === 'Enter' || e.key === 'Escape') {
        if (activeTool === 'pen') commitPenPath(e.key === 'Enter');
        else if (e.key === 'Escape') setSelectedIds([]);
      } else if (!e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') setActiveTool('select');
        else if (k === 'h') setActiveTool('hand');
        else if (k === 'f') setActiveTool('frame');
        else if (k === 'r') setActiveTool('rectangle');
        else if (k === 'o') setActiveTool('ellipse');
        else if (k === 'p') setActiveTool('pen');
        else if (k === 'b') setActiveTool('brush');
        else if (k === 'e') setActiveTool('eraser');
        else if (k === 'm') setActiveTool('speech-bubble');
        else if (k === 't') setActiveTool('text');
        else if (k === 'k') setActiveTool('emitter');
        else if (k === ',' && timeline) setCurrentFrame(Math.max(0, timeline.currentFrame - 1));
        else if (k === '.' && timeline) setCurrentFrame(Math.min(timeline.totalFrames - 1, timeline.currentFrame + 1));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const nextZoom = Math.min(4, Math.max(0.15, Number((viewport.zoom * factor).toFixed(3))));
      const scaleChange = nextZoom / viewport.zoom;
      setViewport({
        zoom: nextZoom,
        panX: mouseX - (mouseX - viewport.panX) * scaleChange,
        panY: mouseY - (mouseY - viewport.panY) * scaleChange,
      });
    } else {
      setViewport({
        panX: viewport.panX - e.deltaX,
        panY: viewport.panY - e.deltaY,
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || spacePressed || activeTool === 'hand') {
      setDrag({
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
      });
      return;
    }

    const world = clientToWorld(e.clientX, e.clientY);
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1;

    if (activeTool === 'brush') {
      setLiveBrushPts([{ x: world.x, y: world.y, pressure }]);
      setDrag({
        mode: 'brush',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
      });
      return;
    }

    if (activeTool === 'eraser' && workspaceMode === 'animation') {
      commitCheckpoint();
      eraseCelStrokesAt(world.x - stageOffsetX, world.y - stageOffsetY, brushConfig.width * 2);
      setDrag({
        mode: 'erase',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
      });
      return;
    }

    if (
      activeTool === 'pixel-pencil' ||
      activeTool === 'pixel-eraser' ||
      activeTool === 'pixel-fill' ||
      activeTool === 'pixel-eyedropper' ||
      activeTool === 'pixel-dither'
    ) {
      const selNode = selectedIds[0] ? project.nodes[selectedIds[0]] : undefined;
      if (selNode && selNode.type === 'pixel-sprite' && selNode.pixelSprite) {
        const applyAtWorld = (wx: number, wy: number) => {
          const st = useEditorStore.getState();
          const curNode = st.project.nodes[selNode.id];
          if (!curNode || !curNode.pixelSprite) return;
          const ps = curNode.pixelSprite;
          const gx = Math.floor(((wx - curNode.x) / Math.max(1, curNode.width)) * ps.gridWidth);
          const gy = Math.floor(((wy - curNode.y) / Math.max(1, curNode.height)) * ps.gridHeight);
          if (gx < 0 || gx >= ps.gridWidth || gy < 0 || gy >= ps.gridHeight) return;
          const clip = ps.animations[ps.activeAnimation];
          const frames = clip?.framesByDirection[ps.activeDirection];
          if (!frames || frames.length === 0) return;
          const fIdx = Math.max(0, Math.min(frames.length - 1, st.pixelActiveFrameIndex));
          const nextPs = structuredClone(ps);
          const grid = decodePixelGridRle(nextPs.animations[ps.activeAnimation].framesByDirection[ps.activeDirection]![fIdx].rleBase64, ps.gridWidth, ps.gridHeight);

          if (activeTool === 'pixel-eyedropper') {
            const pickedIdx = grid[gy * ps.gridWidth + gx];
            if (pickedIdx > 0 && ps.palette[pickedIdx - 1]) {
              st.setPixelBrushColor(ps.palette[pickedIdx - 1]);
            }
            return;
          }
          const colIdx = activeTool === 'pixel-eraser' ? 0 : findOrAddPaletteColor(nextPs.palette, st.pixelBrushColor);
          if (activeTool === 'pixel-fill') {
            floodFillPixels(grid, ps.gridWidth, ps.gridHeight, gx, gy, colIdx);
          } else if (activeTool === 'pixel-dither') {
            drawBayerDitherPixel(grid, ps.gridWidth, ps.gridHeight, gx, gy, colIdx, 0, st.pixelMirrorX);
          } else {
            setPixel(grid, ps.gridWidth, ps.gridHeight, gx, gy, colIdx, st.pixelMirrorX);
          }
          nextPs.animations[ps.activeAnimation].framesByDirection[ps.activeDirection]![fIdx].rleBase64 = encodePixelGridRle(grid);
          st.updateNode(selNode.id, { pixelSprite: nextPs });
        };
        commitCheckpoint();
        applyAtWorld(world.x, world.y);
        if (activeTool !== 'pixel-fill' && activeTool !== 'pixel-eyedropper') {
          setDrag({
            mode: 'pixel-paint',
            startClientX: e.clientX,
            startClientY: e.clientY,
            startPanX: viewport.panX,
            startPanY: viewport.panY,
            nodeId: selNode.id,
          });
        }
        return;
      }
    }

    if (activeTool === 'pen') {
      if (penPoints.length >= 3) {
        const first = penPoints[0];
        if (Math.hypot(world.x - first.x, world.y - first.y) < 14 / viewport.zoom) {
          commitPenPath(true);
          return;
        }
      }
      if (!penOrigin) setPenOrigin(world);
      setPenPoints((pts) => [...pts, { x: Math.round(world.x), y: Math.round(world.y) }]);
      return;
    }

    if (activeTool !== 'select') {
      let parentFrameId: string | null = null;
      if (activeTool !== 'frame' && activePage) {
        for (const rid of activePage.rootIds) {
          const fn = project.nodes[rid];
          if (
            fn &&
            fn.type === 'frame' &&
            world.x >= fn.x &&
            world.x <= fn.x + fn.width &&
            world.y >= fn.y &&
            world.y <= fn.y + fn.height
          ) {
            parentFrameId = fn.id;
          }
        }
      }

      setDrag({
        mode: 'draw',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
        drawStartWorld: world,
        drawCurrentWorld: world,
        targetParentId: parentFrameId,
      });
      return;
    }

    setSelectedIds([]);
  };

  const handleSelectNode = (nodeId: string, multi: boolean, e: React.MouseEvent) => {
    if (spacePressed || activeTool === 'hand' || activeTool !== 'select') {
      handlePointerDown(e as unknown as React.PointerEvent);
      return;
    }

    const nextIds = multi
      ? selectedIds.includes(nodeId)
        ? selectedIds.filter((id) => id !== nodeId)
        : [...selectedIds, nodeId]
      : [nodeId];
    setSelectedIds(nextIds);

    const node = project.nodes[nodeId];
    if (!node || node.locked) return;
    const parent = node.parentId ? project.nodes[node.parentId] : null;
    if (parent?.autoLayout?.enabled) return;

    commitCheckpoint();
    setDrag({
      mode: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: viewport.panX,
      startPanY: viewport.panY,
      nodeId,
      origX: node.x,
      origY: node.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag) return;

    if (drag.mode === 'pixel-paint' && drag.nodeId) {
      const world = clientToWorld(e.clientX, e.clientY);
      const st = useEditorStore.getState();
      const curNode = st.project.nodes[drag.nodeId];
      if (curNode?.type === 'pixel-sprite' && curNode.pixelSprite) {
        const ps = curNode.pixelSprite;
        const gx = Math.floor(((world.x - curNode.x) / Math.max(1, curNode.width)) * ps.gridWidth);
        const gy = Math.floor(((world.y - curNode.y) / Math.max(1, curNode.height)) * ps.gridHeight);
        if (gx >= 0 && gx < ps.gridWidth && gy >= 0 && gy < ps.gridHeight) {
          const clip = ps.animations[ps.activeAnimation];
          const frames = clip?.framesByDirection[ps.activeDirection];
          if (frames?.length) {
            const fIdx = Math.max(0, Math.min(frames.length - 1, st.pixelActiveFrameIndex));
            const nextPs = structuredClone(ps);
            const grid = decodePixelGridRle(nextPs.animations[ps.activeAnimation].framesByDirection[ps.activeDirection]![fIdx].rleBase64, ps.gridWidth, ps.gridHeight);
            const colIdx = activeTool === 'pixel-eraser' ? 0 : findOrAddPaletteColor(nextPs.palette, st.pixelBrushColor);
            if (activeTool === 'pixel-dither') {
              drawBayerDitherPixel(grid, ps.gridWidth, ps.gridHeight, gx, gy, colIdx, 0, st.pixelMirrorX);
            } else {
              setPixel(grid, ps.gridWidth, ps.gridHeight, gx, gy, colIdx, st.pixelMirrorX);
            }
            nextPs.animations[ps.activeAnimation].framesByDirection[ps.activeDirection]![fIdx].rleBase64 = encodePixelGridRle(grid);
            st.updateNode(curNode.id, { pixelSprite: nextPs });
          }
        }
      }
      return;
    }

    if (drag.mode === 'pan') {
      setViewport({
        panX: drag.startPanX + (e.clientX - drag.startClientX),
        panY: drag.startPanY + (e.clientY - drag.startClientY),
      });
      return;
    }

    if (drag.mode === 'brush') {
      const world = clientToWorld(e.clientX, e.clientY);
      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1;
      setLiveBrushPts((prev) => {
        const last = prev[prev.length - 1];
        if (last && Math.hypot(world.x - last.x, world.y - last.y) < 2.0 / viewport.zoom) return prev;
        return [...prev, { x: world.x, y: world.y, pressure }];
      });
      return;
    }

    if (drag.mode === 'erase') {
      const world = clientToWorld(e.clientX, e.clientY);
      eraseCelStrokesAt(world.x - stageOffsetX, world.y - stageOffsetY, brushConfig.width * 2);
      return;
    }

    if (drag.mode === 'move' && drag.nodeId && drag.origX !== undefined && drag.origY !== undefined) {
      const dx = (e.clientX - drag.startClientX) / viewport.zoom;
      const dy = (e.clientY - drag.startClientY) / viewport.zoom;
      updateNode(drag.nodeId, { x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) }, false);
      return;
    }

    if (drag.mode === 'resize' && drag.nodeId && drag.origW !== undefined && drag.origH !== undefined) {
      const dx = (e.clientX - drag.startClientX) / viewport.zoom;
      const dy = (e.clientY - drag.startClientY) / viewport.zoom;
      updateNode(
        drag.nodeId,
        {
          width: Math.max(12, Math.round(drag.origW + (drag.handle === 's' ? 0 : dx))),
          height: Math.max(12, Math.round(drag.origH + (drag.handle === 'e' ? 0 : dy))),
        },
        false
      );
      return;
    }

    if (drag.mode === 'draw') {
      setDrag({ ...drag, drawCurrentWorld: clientToWorld(e.clientX, e.clientY) });
    }
  };

  const handlePointerUp = () => {
    if (drag?.mode === 'brush' && liveBrushPts.length > 0) {
      if (workspaceMode === 'animation') {
        const localPts = liveBrushPts.map((pt) => ({
          x: Number((pt.x - stageOffsetX).toFixed(1)),
          y: Number((pt.y - stageOffsetY).toFixed(1)),
          pressure: pt.pressure,
        }));
        addBrushStrokesToCel([
          {
            id: makeId('ink'),
            points: localPts,
            color: brushConfig.color,
            width: brushConfig.width,
            opacity: brushConfig.opacity,
            taperStart: brushConfig.taperStart,
            taperEnd: brushConfig.taperEnd,
            smoothing: brushConfig.smoothing,
            cap: 'round',
          },
        ]);
      } else {
        const xs = liveBrushPts.map((p) => p.x);
        const ys = liveBrushPts.map((p) => p.y);
        const pad = brushConfig.width;
        const minX = Math.min(...xs) - pad;
        const minY = Math.min(...ys) - pad;
        const maxX = Math.max(...xs) + pad;
        const maxY = Math.max(...ys) + pad;
        const localPts = liveBrushPts.map((p) => ({ x: p.x - minX, y: p.y - minY, pressure: p.pressure }));
        createNode(
          {
            type: 'drawing',
            name: 'Ink Brush Layer',
            x: Math.round(stageRoot ? minX - stageRoot.x : minX),
            y: Math.round(stageRoot ? minY - stageRoot.y : minY),
            width: Math.max(16, Math.round(maxX - minX)),
            height: Math.max(16, Math.round(maxY - minY)),
            fills: [],
            strokes: [],
            brushStrokes: [
              {
                id: makeId('ink'),
                points: localPts,
                color: brushConfig.color,
                width: brushConfig.width,
                opacity: brushConfig.opacity,
                taperStart: brushConfig.taperStart,
                taperEnd: brushConfig.taperEnd,
                smoothing: brushConfig.smoothing,
                cap: 'round',
              },
            ],
          },
          stageRoot?.id ?? null
        );
      }
      setLiveBrushPts([]);
      setDrag(null);
      return;
    }

    if (drag?.mode === 'draw' && drag.drawStartWorld && drag.drawCurrentWorld) {
      const x1 = Math.min(drag.drawStartWorld.x, drag.drawCurrentWorld.x);
      const y1 = Math.min(drag.drawStartWorld.y, drag.drawCurrentWorld.y);
      const rawW = Math.abs(drag.drawCurrentWorld.x - drag.drawStartWorld.x);
      const rawH = Math.abs(drag.drawCurrentWorld.y - drag.drawStartWorld.y);
      const w =
        rawW < 8
          ? activeTool === 'frame'
            ? 480
            : activeTool === 'emitter'
              ? 360
              : activeTool === 'speech-bubble'
                ? 280
                : activeTool === 'text'
                  ? 220
                  : 140
          : Math.round(rawW);
      const h =
        rawH < 8
          ? activeTool === 'frame'
            ? 320
            : activeTool === 'emitter'
              ? 360
              : activeTool === 'speech-bubble'
                ? 105
                : activeTool === 'text'
                  ? 44
                  : 140
          : Math.round(rawH);

      const parent = drag.targetParentId ? project.nodes[drag.targetParentId] : null;
      const localX = Math.round(parent ? x1 - parent.x : x1);
      const localY = Math.round(parent ? y1 - parent.y : y1);

      const toolToNodeType: Record<string, NodeType> = {
        frame: 'frame',
        rectangle: 'rectangle',
        ellipse: 'ellipse',
        polygon: 'polygon',
        star: 'star',
        'speech-bubble': 'speech-bubble',
        text: 'text',
        emitter: 'emitter',
      };
      const nodeType = toolToNodeType[activeTool] ?? 'rectangle';
      createNode(
        {
          type: nodeType,
          name: nodeType === 'emitter' ? 'Parçacık Yayıcı (Embers)' : `New ${nodeType.toUpperCase()}`,
          x: localX,
          y: localY,
          width: w,
          height: h,
        },
        drag.targetParentId ?? null
      );
      if (nodeType === 'emitter') {
        useEditorStore.getState().ensureTimeline();
        setIsPlayingAnimation(true);
      }
      setActiveTool('select');
    }
    setDrag(null);
  };

  const primarySelected = selectedIds.length === 1 ? project.nodes[selectedIds[0]] : null;
  const getWorldPos = (nodeId: string): { x: number; y: number } | null => {
    const n = project.nodes[nodeId];
    if (!n) return null;
    if (!n.parentId) return { x: n.x, y: n.y };
    const p = project.nodes[n.parentId];
    if (!p || p.autoLayout?.enabled) return null;
    const pw = getWorldPos(p.id);
    return pw ? { x: pw.x + n.x, y: pw.y + n.y } : null;
  };
  const selectedWorldPos = primarySelected ? getWorldPos(primarySelected.id) : null;
  const currentFrame = timeline?.currentFrame ?? 0;

  const hasAnimatedEffectsOnPage = useMemo(() => {
    if (!activePage) return false;
    const stack = [...activePage.rootIds];
    while (stack.length > 0) {
      const id = stack.pop()!;
      const n = project.nodes[id];
      if (!n) continue;
      if (
        n.type === 'emitter' ||
        Boolean(n.spriteClips && Object.keys(n.spriteClips.clips).length > 0) ||
        Boolean(n.uiFx && n.uiFx.length > 0) ||
        Boolean(n.motions && n.motions.some((m) => m.enabled)) ||
        Boolean(
          n.pixelSprite &&
            Object.values(n.pixelSprite.animations).some((c) =>
              Object.values(c.framesByDirection).some((arr) => (arr?.length ?? 0) > 1)
            )
        )
      ) {
        return true;
      }
      for (const cid of n.childIds) stack.push(cid);
    }
    return false;
  }, [activePage, project.nodes]);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        touchAction: 'none',
        backgroundColor: activePage?.background ?? '#07080d',
        backgroundImage: viewport.showGrid
          ? 'radial-gradient(rgba(148, 163, 184, 0.13) 1px, transparent 1px)'
          : 'none',
        backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
        backgroundPosition: `${viewport.panX}px ${viewport.panY}px`,
        cursor:
          spacePressed || activeTool === 'hand'
            ? drag?.mode === 'pan'
              ? 'grabbing'
              : 'grab'
            : activeTool !== 'select'
              ? 'crosshair'
              : 'default',
      }}
    >
      <div
        id="predatorpaint-world"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          transformOrigin: '0 0',
          transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
        }}
      >
        {/* Reference Guide Image Overlay */}
        {activePage?.reference?.enabled && activePage.reference.imageDataUrl && (
          <div
            style={{
              position: 'absolute',
              left: activePage.reference.x,
              top: activePage.reference.y,
              width: activePage.reference.width,
              height: activePage.reference.height,
              opacity: activePage.reference.opacity,
              border: '1.5px dashed #f59e0b',
              borderRadius: 10,
              pointerEvents: 'none',
              zIndex: activePage.reference.mode === 'underlay' ? 1 : 5,
            }}
          >
            <div style={{ position: 'absolute', top: -20, left: 0, fontSize: 11, fontWeight: 700, color: '#fbbf24' }}>
              AI Ref: {activePage.reference.name ?? 'Reference'}
            </div>
            <img
              src={activePage.reference.imageDataUrl}
              alt="Reference"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        )}

        {/* Unified Canvas2D Artboards (100% identical to PNG/Video Export!) */}
        {activePage?.rootIds.map((rid) => {
          const rootNode = project.nodes[rid];
          if (!rootNode) return null;
          return (
            <CanvasArtboard
              key={rid}
              rootNode={rootNode}
              project={project}
              selectedIds={selectedIds}
              activeEditState={activeEditState}
              showNineSliceGuides={viewport.showNineSliceGuides}
              animationFrame={timeline ? currentFrame : undefined}
              bakeCamera={Boolean(timeline && rid === activePage?.rootIds[0])}
              includeSubtitles={Boolean(timeline && workspaceMode === 'animation')}
              onSelectNode={handleSelectNode}
            />
          );
        })}

        {/* Editor-only Onion Skinning Overlay (never exported to disk) */}
        {timeline && workspaceMode === 'animation' && !isPlayingAnimation && timeline.onionSkin.enabled && (
          <svg
            width={stageRoot?.width ?? timeline.stageWidth}
            height={stageRoot?.height ?? timeline.stageHeight}
            style={{
              position: 'absolute',
              left: stageOffsetX,
              top: stageOffsetY,
              overflow: 'visible',
              pointerEvents: 'none',
              zIndex: 25,
            }}
          >
            {Array.from({ length: timeline.onionSkin.prevFrames }, (_, idx) => currentFrame - (idx + 1))
              .filter((f) => f >= 0)
              .map((f) =>
                timeline.celLayers.map((layer) =>
                  resolveCelStrokesAtFrame(layer, f).map((st) => (
                    <path
                      key={`onion-prev-${f}-${st.id}`}
                      d={brushStrokeToSvgPath(st)}
                      fill="#f43f5e"
                      fillOpacity={timeline.onionSkin.opacity * (1 - (currentFrame - f - 1) * 0.3)}
                    />
                  ))
                )
              )}
            {Array.from({ length: timeline.onionSkin.nextFrames }, (_, idx) => currentFrame + (idx + 1))
              .filter((f) => f < timeline.totalFrames)
              .map((f) =>
                timeline.celLayers.map((layer) =>
                  resolveCelStrokesAtFrame(layer, f).map((st) => (
                    <path
                      key={`onion-next-${f}-${st.id}`}
                      d={brushStrokeToSvgPath(st)}
                      fill="#10b981"
                      fillOpacity={timeline.onionSkin.opacity * 0.85}
                    />
                  ))
                )
              )}
          </svg>
        )}

        {/* Live Brush Preview while dragging */}
        {liveBrushPts.length > 0 && (
          <svg
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 8000,
              height: 8000,
              overflow: 'visible',
              pointerEvents: 'none',
              zIndex: 50,
            }}
          >
            <path
              d={brushStrokeToSvgPath({
                id: 'live',
                points: liveBrushPts,
                color: brushConfig.color,
                width: brushConfig.width,
                opacity: brushConfig.opacity,
                taperStart: brushConfig.taperStart,
                taperEnd: brushConfig.taperEnd,
                smoothing: brushConfig.smoothing,
              })}
              fill={brushConfig.color}
              fillOpacity={brushConfig.opacity}
            />
          </svg>
        )}

        {/* Rubberband Draw Preview */}
        {drag?.mode === 'draw' && drag.drawStartWorld && drag.drawCurrentWorld && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(drag.drawStartWorld.x, drag.drawCurrentWorld.x),
              top: Math.min(drag.drawStartWorld.y, drag.drawCurrentWorld.y),
              width: Math.abs(drag.drawCurrentWorld.x - drag.drawStartWorld.x),
              height: Math.abs(drag.drawCurrentWorld.y - drag.drawStartWorld.y),
              border: '1.5px dashed #38bdf8',
              background: 'rgba(56, 189, 248, 0.12)',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Active Bezier Pen Preview */}
        {activeTool === 'pen' && penPoints.length > 0 && (
          <svg
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 8000,
              height: 8000,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            <path d={bezierPointsToSvgPath(penPoints, false)} fill="none" stroke="#38bdf8" strokeWidth={2 / viewport.zoom} />
            {penPoints.map((pt, i) => (
              <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r={(i === 0 ? 6 : 4.5) / viewport.zoom}
                fill={i === 0 ? '#f59e0b' : '#ffffff'}
                stroke="#0284c7"
                strokeWidth={2 / viewport.zoom}
              />
            ))}
          </svg>
        )}

        {/* Selection & Resize Bounding Box */}
        {primarySelected && selectedWorldPos && !primarySelected.locked && activeTool === 'select' && (
          <div
            style={{
              position: 'absolute',
              left: selectedWorldPos.x,
              top: selectedWorldPos.y,
              width: primarySelected.width,
              height: primarySelected.height,
              border: '1.5px solid #38bdf8',
              pointerEvents: 'none',
            }}
          >
            {(['se', 'e', 's'] as const).map((h) => {
              const posStyle: React.CSSProperties =
                h === 'se'
                  ? { right: -5, bottom: -5, cursor: 'nwse-resize' }
                  : h === 'e'
                    ? { right: -5, top: '50%', marginTop: -5, cursor: 'ew-resize' }
                    : { bottom: -5, left: '50%', marginLeft: -5, cursor: 'ns-resize' };
              return (
                <div
                  key={h}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    commitCheckpoint();
                    setDrag({
                      mode: 'resize',
                      handle: h,
                      nodeId: primarySelected.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      startPanX: viewport.panX,
                      startPanY: viewport.panY,
                      origW: primarySelected.width,
                      origH: primarySelected.height,
                    });
                  }}
                  style={{
                    position: 'absolute',
                    width: 10,
                    height: 10,
                    background: '#ffffff',
                    border: '2px solid #0284c7',
                    borderRadius: 2,
                    pointerEvents: 'auto',
                    ...posStyle,
                  }}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Brush Quick Palette Bar */}
      {(activeTool === 'brush' || activeTool === 'eraser') && (
        <div
          className="floating-pill accent"
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
          }}
        >
          <strong style={{ color: 'var(--accent)', fontSize: 11.5 }}>{locale === 'tr' ? 'Fırça' : 'Brush'}:</strong>
          <input
            type="color"
            value={brushConfig.color}
            onChange={(e) => useEditorStore.getState().setBrushConfig({ color: e.target.value })}
            style={{ width: 26, height: 22, padding: 1, flexShrink: 0 }}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)' }}>
            <span>{t.brushSize}</span>
            <input
              type="range"
              min={1}
              max={36}
              value={brushConfig.width}
              onChange={(e) => useEditorStore.getState().setBrushConfig({ width: Number(e.target.value) })}
              style={{ width: 76 }}
            />
            <span style={{ minWidth: 28, fontFamily: 'var(--font-mono)', fontSize: 10.5 }}>{brushConfig.width}px</span>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)' }}>
            <span>{locale === 'tr' ? 'Uç' : 'Taper'}</span>
            <input
              type="range"
              min={0}
              max={0.95}
              step={0.05}
              value={brushConfig.taperEnd}
              onChange={(e) =>
                useEditorStore
                  .getState()
                  .setBrushConfig({ taperEnd: Number(e.target.value), taperStart: Number(e.target.value) * 0.6 })
              }
              style={{ width: 66 }}
            />
          </label>
        </div>
      )}

      {activeTool === 'pen' && penPoints.length > 0 && (
        <div
          className="floating-pill accent"
          style={{
            position: 'absolute',
            top: 14,
            left: '50%',
            transform: 'translateX(-50%)',
          }}
        >
          <span>Bezier: {penPoints.length} pts</span>
          <button className="action-pill primary" style={{ height: 24 }} onClick={() => commitPenPath(true)}>
            {t.finishPen}
          </button>
        </div>
      )}

      {/* Bottom-Left Canvas Context Pill */}
      <div
        className="floating-pill"
        style={{
          position: 'absolute',
          left: 14,
          bottom: 14,
          maxWidth: 'calc(100% - 275px)',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          fontSize: 11,
          color: 'var(--text-muted)',
          padding: '4px 10px',
          gap: 8,
        }}
      >
        <span style={{ color: 'var(--text-main)', fontWeight: 700, flexShrink: 0 }}>{activePage?.name ?? 'Sahne'}</span>
        <span style={{ opacity: 0.35, flexShrink: 0 }}>•</span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {primarySelected
            ? `${primarySelected.name} (${Math.round(primarySelected.width)}×${Math.round(primarySelected.height)})`
            : selectedIds.length > 1
              ? `${selectedIds.length} katman seçili`
              : activeTool.toUpperCase()}
        </span>
      </div>

      {/* Floating Live Effect Playback Pill (in Design, VFX, and Pixel modes!) */}
      {workspaceMode !== 'animation' && (workspaceMode === 'vfx' || hasAnimatedEffectsOnPage) && (
        <div
          className="floating-pill accent"
          style={{
            position: 'absolute',
            bottom: 14,
            left: '50%',
            transform: 'translateX(-50%)',
            gap: 8,
            padding: '5px 12px',
            zIndex: 40,
          }}
        >
          <Flame size={13} color="#fb923c" />
          <button
            className={`action-pill ${isPlayingAnimation ? 'emerald' : 'primary'}`}
            style={{ height: 24, padding: '0 10px', fontSize: 11 }}
            onClick={() => {
              useEditorStore.getState().ensureTimeline();
              setIsPlayingAnimation(!isPlayingAnimation);
            }}
          >
            {isPlayingAnimation ? <Pause size={11} /> : <Play size={11} />}
            {isPlayingAnimation ? (locale === 'tr' ? 'Durdur' : 'Pause') : (locale === 'tr' ? 'Efekti Oynat' : 'Play FX')}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(1, (timeline?.totalFrames ?? 48) - 1)}
            value={currentFrame}
            onChange={(e) => {
              useEditorStore.getState().ensureTimeline();
              setIsPlayingAnimation(false);
              setCurrentFrame(Number(e.target.value));
            }}
            style={{ width: 110 }}
            title={locale === 'tr' ? 'Efekt karesini kaydır' : 'Scrub effect frame'}
          />
          <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: '#cbd5e1', minWidth: 48 }}>
            F{currentFrame + 1}/{timeline?.totalFrames ?? 48}
          </span>
          <button
            className="icon-btn"
            style={{ height: 22 }}
            title={locale === 'tr' ? 'Başa Sar' : 'Restart'}
            onClick={() => {
              useEditorStore.getState().ensureTimeline();
              setCurrentFrame(0);
              setIsPlayingAnimation(true);
            }}
          >
            <RotateCcw size={12} />
          </button>
        </div>
      )}

      {/* Bottom-Right Zoom & Guides Pill */}
      <div
        className="floating-pill"
        style={{
          position: 'absolute',
          right: 14,
          bottom: 14,
        }}
      >
        <button
          className={`icon-btn ${viewport.showGrid ? 'active' : ''}`}
          style={{ height: 24, fontSize: 11 }}
          onClick={() => setViewport({ showGrid: !viewport.showGrid })}
        >
          Grid
        </button>
        <button
          className={`icon-btn ${viewport.showNineSliceGuides ? 'active' : ''}`}
          style={{ height: 24, fontSize: 11 }}
          onClick={() => setViewport({ showNineSliceGuides: !viewport.showNineSliceGuides })}
        >
          9-Slice
        </button>
        <div className="toolbar-divider" style={{ height: 14 }} />
        <button
          className="icon-btn"
          style={{ height: 24 }}
          onClick={() => setViewport({ zoom: Math.max(0.2, Number((viewport.zoom - 0.1).toFixed(2))) })}
        >
          −
        </button>
        <span
          title="Görünümü Sıfırla"
          style={{ minWidth: 44, textAlign: 'center', cursor: 'pointer', fontWeight: 700, color: 'var(--text-main)' }}
          onClick={() => setViewport({ zoom: 0.65, panX: 60, panY: 40 })}
        >
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          className="icon-btn"
          style={{ height: 24 }}
          onClick={() => setViewport({ zoom: Math.min(4, Number((viewport.zoom + 0.1).toFixed(2))) })}
        >
          +
        </button>
      </div>
    </div>
  );
};
