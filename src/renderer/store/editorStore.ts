import { create } from 'zustand';
import { produce } from 'immer';
import {
  BrushStroke,
  CameraKeyframe,
  CelLayer,
  DesignToken,
  DrawOrderKeyframe,
  InteractionStateName,
  McpLogEntry,
  NodeKeyframe,
  PredatorProject,
  ReferenceOverlay,
  RigConstraint,
  SceneNode,
  SpringBoneChain,
  StoryShot,
  StoryTimeline,
  ToolType,
  WorkspaceMode,
} from '@shared/types/scene';
import { createDefaultTimeline, createStarterProject } from '@shared/presets/starterProject';
import { migrateProjectToV3 } from '@shared/migration';
import { BooleanOperationType, computeBooleanOperation } from '../engine/booleanEngine';
import { getEmitterPresetConfig } from '../engine/emitterPresets';
import { computeWorldLockedPivotUpdate } from '../engine/rigEngine';
import { Locale } from '../i18n/translations';

export interface ViewportState {
  panX: number;
  panY: number;
  zoom: number;
  showGrid: boolean;
  showRulers: boolean;
  showNineSliceGuides: boolean;
}

export interface BrushConfig {
  color: string;
  width: number;
  opacity: number;
  taperStart: number;
  taperEnd: number;
  smoothing: number;
}

interface EditorState {
  project: PredatorProject;
  isDirty: boolean;
  batchDepth: number;
  past: PredatorProject[];
  future: PredatorProject[];
  locale: Locale;
  workspaceMode: WorkspaceMode;
  activeTool: ToolType;
  brushConfig: BrushConfig;
  pixelBrushColor: string;
  pixelMirrorX: boolean;
  pixelActiveFrameIndex: number;
  isPlayingAnimation: boolean;
  selectedIds: string[];
  hoveredId: string | null;
  activeEditState: InteractionStateName;
  viewport: ViewportState;
  mcpConnectedClients: number;
  mcpLogs: McpLogEntry[];
  isPrototypeOpen: boolean;
  isMcpModalOpen: boolean;
  isExportModalOpen: boolean;
  isAiModalOpen: boolean;

  // UI & Preferences
  setLocale: (locale: Locale) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setActiveTool: (tool: ToolType) => void;
  setBrushConfig: (partial: Partial<BrushConfig>) => void;
  setPixelBrushColor: (color: string) => void;
  setPixelMirrorX: (mirror: boolean) => void;
  setPixelActiveFrameIndex: (idx: number) => void;
  setIsPlayingAnimation: (playing: boolean) => void;
  setSelectedIds: (ids: string[]) => void;
  setHoveredId: (id: string | null) => void;
  setActiveEditState: (state: InteractionStateName) => void;
  setViewport: (partial: Partial<ViewportState>) => void;
  setModalOpen: (modal: 'prototype' | 'mcp' | 'export' | 'ai', open: boolean) => void;
  setMcpClients: (count: number) => void;
  pushMcpLog: (entry: Omit<McpLogEntry, 'id' | 'timestamp'>) => void;

  // History
  undo: () => void;
  redo: () => void;
  commitCheckpoint: () => void;
  beginBatch: () => void;
  endBatch: () => void;
  markDirty: (dirty?: boolean) => void;

  // Project & Pages
  newProject: (name?: string) => void;
  loadProject: (project: PredatorProject) => void;
  setProjectFilePath: (filePath: string, name?: string) => void;
  selectPage: (pageId: string) => void;
  addPage: (name: string, background?: string, withTimeline?: boolean) => string;
  renamePage: (pageId: string, name: string) => void;
  deletePage: (pageId: string) => void;
  setPageReference: (patch: Partial<ReferenceOverlay>, pageId?: string) => void;

  // Scene Graph Mutations
  createNode: (partial: Partial<SceneNode> & Pick<SceneNode, 'type' | 'name'>, parentId?: string | null) => SceneNode;
  updateNode: (nodeId: string, updater: Partial<SceneNode> | ((draft: SceneNode) => void), recordHistory?: boolean) => void;
  batchUpsertNodes: (
    nodes: Array<Partial<SceneNode> & { id: string; index?: number; type?: SceneNode['type']; name?: string }>,
    pageId?: string
  ) => string[];
  deleteNodes: (nodeIds: string[], opts?: { keepKeyframes?: boolean }) => void;
  patchNodes: (patches: Array<{ id: string; patch: Partial<SceneNode> & { keepWorldPosition?: boolean } }>) => number;
  duplicateNodes: (nodeIds: string[], opts?: { cols?: number; rows?: number; gapX?: number; gapY?: number }) => string[];
  reorderNode: (nodeId: string, direction: 'up' | 'down' | 'front' | 'back') => void;
  reorderNodesAdvanced: (args: { ids: string[]; before?: string; after?: string; toFront?: boolean; toBack?: boolean }) => void;
  groupNodes: (ids: string[], name?: string) => SceneNode;
  ungroupNodes: (groupId: string) => string[];
  alignNodes: (ids: string[], mode: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom') => void;
  distributeNodes: (ids: string[], axis: 'horizontal' | 'vertical') => void;
  findNodes: (query: { name?: string; type?: SceneNode['type']; pageId?: string }) => SceneNode[];
  upsertImageAsset: (asset: { name: string; mimeType: string; dataUrl: string; sha256?: string }) => { assetId: string; deduplicated: boolean };
  performBooleanOp: (op: BooleanOperationType, targetIds?: string[]) => SceneNode | null;
  insertGamePreset: (preset: 'button' | 'slot' | 'hp-bar' | 'crest' | 'hud-panel' | 'wooden-board' | 'letter') => SceneNode;

  // Storyboard & 2D Line Animation Actions
  ensureTimeline: (pageId?: string) => StoryTimeline;
  setCurrentFrame: (frame: number) => void;
  updateTimelineConfig: (patch: Partial<Pick<StoryTimeline, 'fps' | 'totalFrames' | 'loop' | 'stageWidth' | 'stageHeight'>>, pageId?: string) => void;
  updateOnionSkin: (patch: Partial<StoryTimeline['onionSkin']>) => void;
  addCelLayer: (name: string, holdPreviousCel?: boolean) => CelLayer;
  selectCelLayer: (layerId: string) => void;
  updateCelLayer: (layerId: string, patch: Partial<Pick<CelLayer, 'name' | 'visible' | 'locked' | 'opacity' | 'holdPreviousCel'>>) => void;
  addBrushStrokesToCel: (strokes: BrushStroke[], frame?: number, layerId?: string) => void;
  eraseCelStrokesAt: (x: number, y: number, radius: number, frame?: number, layerId?: string) => void;
  clearCelFrame: (frame?: number, layerId?: string) => void;
  duplicateCelToNextFrame: (fromFrame?: number, layerId?: string) => number;
  upsertCameraKeyframe: (kf: CameraKeyframe) => void;
  upsertNodeKeyframe: (nodeId: string, kf: NodeKeyframe, recordHistory?: boolean) => void;
  setKeyframesBatch: (tracks: Record<string, NodeKeyframe[]>, replace?: boolean) => number;
  getKeyframes: (nodeIds?: string[]) => Record<string, NodeKeyframe[]>;
  deleteKeyframes: (args: { nodeIds?: string[]; frames?: number[]; frameRange?: [number, number] }) => number;
  setTwoBoneIk: (ik: { id?: string; rootNodeId: string; midNodeId: string; endNodeId: string; targetNodeId: string; bendDirection?: 1 | -1; endRotation?: 'follow' | 'target' | 'fixed'; minRootAngle?: number; maxRootAngle?: number; minMidAngle?: number; maxMidAngle?: number; mix?: number; enabled?: boolean }) => void;
  setSpringBoneChain: (chain: SpringBoneChain) => void;
  setRigConstraint: (constraint: RigConstraint) => void;
  setDrawOrderKeyframe: (kf: DrawOrderKeyframe) => void;
  upsertAudioTrack: (clip: NonNullable<StoryTimeline['audioTracks']>[number]) => void;
  setProjectSequence: (entries: NonNullable<PredatorProject['sequence']>) => void;
  upsertProjectFont: (font: NonNullable<PredatorProject['fonts']>[number]) => void;
  upsertStoryShot: (shot: Omit<StoryShot, 'id'> & { id?: string }) => StoryShot;
  deleteStoryShot: (shotId: string) => void;
  setProjectSubtitleStyle: (style: PredatorProject['subtitleStyle']) => void;
  setArtStyle: (style: PredatorProject['artStyle']) => void;

  // Tokens
  upsertToken: (token: Omit<DesignToken, 'id'> & { id?: string }) => DesignToken;
  deleteToken: (tokenId: string) => void;
}

const MAX_HISTORY = 45;

export function makeId(prefix = 'node'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultNodeProps(partial: Partial<SceneNode> & Pick<SceneNode, 'type' | 'name'>): SceneNode {
  const id = partial.id ?? makeId(partial.type);
  const isText = partial.type === 'text';
  const isBubble = partial.type === 'speech-bubble';
  const isFrame = partial.type === 'frame';

  const isNoFillType = partial.type === 'emitter' || partial.type === 'cel' || partial.type === 'drawing' || partial.type === 'group';

  return {
    ...partial,
    id,
    name: partial.name,
    type: partial.type,
    parentId: partial.parentId ?? null,
    childIds: partial.childIds ?? [],
    visible: partial.visible ?? true,
    locked: partial.locked ?? false,
    clipContent: partial.clipContent ?? isFrame,
    x: partial.x ?? 120,
    y: partial.y ?? 120,
    width: partial.width ?? (isFrame ? 640 : isBubble ? 260 : isText ? 240 : 160),
    height: partial.height ?? (isFrame ? 400 : isBubble ? 100 : isText ? 44 : 160),
    rotation: partial.rotation ?? 0,
    pivotX: partial.pivotX ?? 0.5,
    pivotY: partial.pivotY ?? 0.5,
    scaleX: partial.scaleX ?? 1,
    scaleY: partial.scaleY ?? 1,
    skewX: partial.skewX ?? 0,
    skewY: partial.skewY ?? 0,
    sizingHorizontal: partial.sizingHorizontal ?? 'fixed',
    sizingVertical: partial.sizingVertical ?? 'fixed',
    opacity: partial.opacity ?? 1,
    blendMode: partial.blendMode ?? 'normal',
    cornerRadius: partial.cornerRadius ?? (partial.type === 'rectangle' ? 8 : isBubble ? 16 : 0),
    fills:
      partial.fills ??
      (isNoFillType
        ? []
        : isText
          ? [{ id: makeId('fill'), type: 'solid', enabled: true, color: '#f8fafc', opacity: 1 }]
          : isBubble
            ? [{ id: makeId('fill'), type: 'solid', enabled: true, color: '#0f172a', opacity: 0.95 }]
            : isFrame
              ? [{ id: makeId('fill'), type: 'solid', enabled: true, color: '#111827', opacity: 1 }]
              : [{ id: makeId('fill'), type: 'solid', enabled: true, color: '#38bdf8', opacity: 1 }]),
    strokes:
      partial.strokes ??
      (isFrame
        ? [{ id: makeId('stroke'), enabled: true, color: '#334155', width: 1.5, opacity: 0.9, align: 'inside' }]
        : isBubble
          ? [{ id: makeId('stroke'), enabled: true, color: '#38bdf8', width: 2.5, opacity: 1, align: 'inside' }]
          : []),
    effects: partial.effects ?? [],
    autoLayout: partial.autoLayout,
    nineSlice: partial.nineSlice,
    polygonSides: partial.polygonSides ?? (partial.type === 'polygon' ? 6 : partial.type === 'star' ? 5 : undefined),
    starInnerRadius: partial.starInnerRadius ?? (partial.type === 'star' ? 0.45 : undefined),
    svgPath: partial.svgPath,
    points: partial.points,
    closedPath: partial.closedPath ?? true,
    brushStrokes: partial.brushStrokes,
    emitter:
      partial.emitter ?? (partial.type === 'emitter' ? getEmitterPresetConfig('embers') : undefined),
    speechBubble:
      partial.speechBubble ??
      (isBubble
        ? { style: 'speech', speaker: 'HERO', tailPosition: 'bottom-left', tailOffset: 0.25 }
        : undefined),
    imageUrl: partial.imageUrl,
    text:
      partial.text ??
      (isText || isBubble
        ? {
            content: isBubble ? 'Yeni hikaye diyaloğu...' : 'NEW GAME TEXT',
            fontFamily: 'Segoe UI, Inter, sans-serif',
            fontSize: isBubble ? 16 : 22,
            fontWeight: 700,
            letterSpacing: isBubble ? 0.4 : 1,
            lineHeight: 1.25,
            textAlign: 'center',
            verticalAlign: 'middle',
          }
        : undefined),
    states: partial.states,
    transition: partial.transition,
    navigateToFrameId: partial.navigateToFrameId,
    componentTag: partial.componentTag,
  };
}

function removeNodeRecursive(project: PredatorProject, nodeId: string) {
  const node = project.nodes[nodeId];
  if (!node) return;
  for (const childId of [...node.childIds]) {
    removeNodeRecursive(project, childId);
  }
  if (node.parentId && project.nodes[node.parentId]) {
    project.nodes[node.parentId].childIds = project.nodes[node.parentId].childIds.filter((id) => id !== nodeId);
  } else {
    for (const page of project.pages) {
      page.rootIds = page.rootIds.filter((id) => id !== nodeId);
    }
  }
  delete project.nodes[nodeId];
}

function createEmptyTimeline(): StoryTimeline {
  return {
    fps: 24,
    totalFrames: 48,
    currentFrame: 0,
    loop: true,
    stageWidth: 1280,
    stageHeight: 720,
    activeCelLayerId: 'cel-1',
    onionSkin: { enabled: true, prevFrames: 2, nextFrames: 1, opacity: 0.3 },
    celLayers: [
      {
        id: 'cel-1',
        name: '01 • Ana Çizgi (Line Art)',
        visible: true,
        locked: false,
        opacity: 1,
        holdPreviousCel: false,
        frames: {},
      },
    ],
    cameraKeyframes: [{ frame: 0, x: 0, y: 0, zoom: 1, rotation: 0, easing: 'ease-in-out' }],
    nodeKeyframes: {},
    ikConstraints: [],
    audioTracks: [],
    shots: [],
  };
}

function getOrCreateTimelineDraft(state: EditorState, pageId?: string): StoryTimeline {
  const page = state.project.pages.find((p) => p.id === (pageId ?? state.project.activePageId)) ?? state.project.pages[0];
  if (!page.timeline) {
    page.timeline = createEmptyTimeline();
  }
  return page.timeline;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  project: migrateProjectToV3(createStarterProject()),
  isDirty: false,
  batchDepth: 0,
  past: [],
  future: [],
  locale: 'en',
  workspaceMode: 'design',
  activeTool: 'select',
  brushConfig: {
    color: '#38bdf8',
    width: 6,
    opacity: 1,
    taperStart: 0.35,
    taperEnd: 0.65,
    smoothing: 0.65,
  },
  isPlayingAnimation: false,
  selectedIds: ['menu-card'],
  hoveredId: null,
  activeEditState: 'default',
  viewport: {
    panX: 60,
    panY: 40,
    zoom: 0.65,
    showGrid: true,
    showRulers: true,
    showNineSliceGuides: true,
  },
  mcpConnectedClients: 0,
  mcpLogs: [],
  isPrototypeOpen: false,
  isMcpModalOpen: false,
  isExportModalOpen: false,
  isAiModalOpen: false,

  setLocale: (locale) => set({ locale }),
  setWorkspaceMode: (workspaceMode) => {
    if (workspaceMode === 'animation') {
      get().ensureTimeline();
      set({ workspaceMode, activeTool: 'brush' });
    } else if (workspaceMode === 'pixel') {
      get().ensureTimeline();
      set({ workspaceMode, activeTool: 'pixel-pencil' });
    } else if (workspaceMode === 'vfx') {
      get().ensureTimeline();
      set({ workspaceMode, activeTool: 'select' });
    } else {
      set({ workspaceMode, isPlayingAnimation: false, activeTool: 'select' });
    }
  },
  setActiveTool: (activeTool) => set({ activeTool }),
  setBrushConfig: (partial) => set((s) => ({ brushConfig: { ...s.brushConfig, ...partial } })),
  pixelBrushColor: '#f5b83d',
  pixelMirrorX: false,
  pixelActiveFrameIndex: 0,
  setPixelBrushColor: (pixelBrushColor) => set({ pixelBrushColor }),
  setPixelMirrorX: (pixelMirrorX) => set({ pixelMirrorX }),
  setPixelActiveFrameIndex: (pixelActiveFrameIndex) => set({ pixelActiveFrameIndex }),
  setIsPlayingAnimation: (isPlayingAnimation) => set({ isPlayingAnimation }),
  setSelectedIds: (selectedIds) => set({ selectedIds, activeEditState: 'default' }),
  setHoveredId: (hoveredId) => set({ hoveredId }),
  setActiveEditState: (activeEditState) => set({ activeEditState }),
  setViewport: (partial) => set((s) => ({ viewport: { ...s.viewport, ...partial } })),
  setModalOpen: (modal, open) =>
    set({
      ...(modal === 'prototype' ? { isPrototypeOpen: open } : {}),
      ...(modal === 'mcp' ? { isMcpModalOpen: open } : {}),
      ...(modal === 'export' ? { isExportModalOpen: open } : {}),
      ...(modal === 'ai' ? { isAiModalOpen: open } : {}),
    }),
  setMcpClients: (mcpConnectedClients) => set({ mcpConnectedClients }),
  pushMcpLog: (entry) =>
    set((s) => ({
      mcpLogs: [
        {
          id: makeId('log'),
          timestamp: new Date().toLocaleTimeString(),
          ...entry,
        },
        ...s.mcpLogs,
      ].slice(0, 60),
    })),

  commitCheckpoint: () => {
    const s = get();
    if (s.batchDepth > 0) {
      if (!s.isDirty) {
        set({ isDirty: true });
        if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(true);
      }
      return;
    }
    set({
      past: [...s.past.slice(-(MAX_HISTORY - 1)), s.project],
      future: [],
      isDirty: true,
    });
    if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(true);
  },

  beginBatch: () => {
    const s = get();
    if (s.batchDepth === 0) {
      set({
        past: [...s.past.slice(-(MAX_HISTORY - 1)), s.project],
        future: [],
        batchDepth: 1,
        isDirty: true,
      });
      if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(true);
    } else {
      set({ batchDepth: s.batchDepth + 1 });
    }
  },

  endBatch: () =>
    set((s) => ({
      batchDepth: Math.max(0, s.batchDepth - 1),
    })),

  markDirty: (dirty = true) => {
    set({ isDirty: dirty });
    if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(dirty);
  },

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return s;
      const previous = s.past[s.past.length - 1];
      return {
        project: previous,
        past: s.past.slice(0, -1),
        future: [s.project, ...s.future].slice(0, MAX_HISTORY),
        selectedIds: [],
      };
    }),

  redo: () =>
    set((s) => {
      if (s.future.length === 0) return s;
      const next = s.future[0];
      return {
        project: next,
        past: [...s.past, s.project].slice(-MAX_HISTORY),
        future: s.future.slice(1),
        selectedIds: [],
      };
    }),

  newProject: (name = 'Untitled Game UI & Story Project') => {
    const pageId = makeId('page');
    set({
      project: {
        version: '3.0.0',
        revision: 1,
        name,
        activePageId: pageId,
        pages: [{ id: pageId, name: '01 • Ana Sahne', rootIds: [], background: '#070a12' }],
        nodes: {},
        tokens: [
          { id: 'tok-1', name: 'accent-cyan', category: 'color', value: '#38bdf8' },
          { id: 'tok-2', name: 'gold-trim', category: 'color', value: '#f59e0b' },
        ],
        updatedAt: new Date().toISOString(),
      },
      isDirty: false,
      batchDepth: 0,
      past: [],
      future: [],
      selectedIds: [],
      isPlayingAnimation: false,
    });
    if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(false);
  },

  loadProject: (project) => {
    set({
      project: migrateProjectToV3(project),
      isDirty: false,
      batchDepth: 0,
      past: [],
      future: [],
      selectedIds: [],
      isPlayingAnimation: false,
    });
    if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(false);
  },

  setProjectFilePath: (filePath, name) => {
    set(
      produce((state: EditorState) => {
        state.project.filePath = filePath;
        if (name) state.project.name = name;
        state.project.updatedAt = new Date().toISOString();
        state.isDirty = false;
      })
    );
    if (typeof window !== 'undefined') window.predatorDesktop?.setDirtyState(false);
  },

  selectPage: (pageId) =>
    set(
      produce((state: EditorState) => {
        const target = state.project.pages.find((p) => p.id === pageId);
        if (target) {
          state.project.activePageId = pageId;
          state.selectedIds = [];
          state.isPlayingAnimation = false;
          if (target.timeline) {
            state.workspaceMode = 'animation';
            state.activeTool = 'brush';
          }
        }
      })
    ),

  addPage: (name, background = '#070a12', withTimeline = false) => {
    const id = makeId('page');
    get().commitCheckpoint();
    set((s) => ({
      project: {
        ...s.project,
        revision: (s.project.revision ?? 1) + 1,
        activePageId: id,
        pages: [
          ...s.project.pages,
          {
            id,
            name,
            rootIds: [],
            background,
            timeline: withTimeline ? createEmptyTimeline() : undefined,
          },
        ],
      },
      selectedIds: [],
    }));
    return id;
  },

  renamePage: (pageId, name) =>
    set(
      produce((state: EditorState) => {
        const page = state.project.pages.find((p) => p.id === pageId);
        if (page) page.name = name;
      })
    ),

  deletePage: (pageId) => {
    const { project } = get();
    if (project.pages.length <= 1) return;
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const page = state.project.pages.find((p) => p.id === pageId);
        if (!page) return;
        for (const rid of [...page.rootIds]) {
          removeNodeRecursive(state.project, rid);
        }
        state.project.pages = state.project.pages.filter((p) => p.id !== pageId);
        if (state.project.activePageId === pageId) {
          state.project.activePageId = state.project.pages[0].id;
        }
        state.selectedIds = [];
      })
    );
  },

  setPageReference: (patch, pageId) =>
    set(
      produce((state: EditorState) => {
        const page = state.project.pages.find((p) => p.id === (pageId ?? state.project.activePageId)) ?? state.project.pages[0];
        if (!page) return;
        page.reference = {
          enabled: true,
          opacity: 0.65,
          mode: 'side-by-side',
          x: -560,
          y: 100,
          width: 500,
          height: 500,
          ...page.reference,
          ...patch,
        };
      })
    ),

  createNode: (partial, explicitParentId) => {
    get().commitCheckpoint();
    const parentId = explicitParentId !== undefined ? explicitParentId : (partial.parentId ?? null);
    const node = defaultNodeProps({ ...partial, parentId });

    set(
      produce((state: EditorState) => {
        state.project.nodes[node.id] = node;
        if (parentId && state.project.nodes[parentId]) {
          if (!state.project.nodes[parentId].childIds.includes(node.id)) {
            state.project.nodes[parentId].childIds.push(node.id);
          }
        } else {
          node.parentId = null;
          const page = state.project.pages.find((p) => p.id === state.project.activePageId) ?? state.project.pages[0];
          if (page && !page.rootIds.includes(node.id)) {
            page.rootIds.push(node.id);
          }
        }
        state.project.revision = (state.project.revision ?? 1) + 1;
        state.project.updatedAt = new Date().toISOString();
        state.selectedIds = [node.id];
      })
    );
    return node;
  },

  updateNode: (nodeId, updater, recordHistory = true) => {
    const existing = get().project.nodes[nodeId];
    if (!existing) {
      throw new Error(`Node not found: "${nodeId}"`);
    }
    if (recordHistory) get().commitCheckpoint();

    if (typeof updater !== 'function') {
      // Fast O(1) shallow structural update without walking 20k stroke arrays!
      set((s) => ({
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          nodes: {
            ...s.project.nodes,
            [nodeId]: { ...s.project.nodes[nodeId], ...updater },
          },
          updatedAt: new Date().toISOString(),
        },
      }));
      return;
    }

    set(
      produce((state: EditorState) => {
        const target = state.project.nodes[nodeId];
        if (!target) return;
        updater(target);
        state.project.revision = (state.project.revision ?? 1) + 1;
        state.project.updatedAt = new Date().toISOString();
      })
    );
  },

  patchNodes: (patches) => {
    if (patches.length === 0) return 0;
    const curNodes = get().project.nodes;
    for (const item of patches) {
      if (!curNodes[item.id]) {
        throw new Error(`Node not found in patch_nodes: "${item.id}"`);
      }
    }
    get().commitCheckpoint();
    set((s) => {
      const nextNodes = { ...s.project.nodes };
      for (const item of patches) {
        const cur = nextNodes[item.id];
        const { keepWorldPosition, ...cleanPatch } = item.patch;
        if (keepWorldPosition && (cleanPatch.pivotX !== undefined || cleanPatch.pivotY !== undefined)) {
          const compensated = computeWorldLockedPivotUpdate(
            cur,
            cleanPatch.pivotX ?? cur.pivotX ?? 0.5,
            cleanPatch.pivotY ?? cur.pivotY ?? 0.5
          );
          nextNodes[item.id] = { ...cur, ...cleanPatch, ...compensated };
        } else {
          nextNodes[item.id] = { ...cur, ...cleanPatch };
        }
      }
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          nodes: nextNodes,
          updatedAt: new Date().toISOString(),
        },
      };
    });
    return patches.length;
  },

  batchUpsertNodes: (items, targetPageId) => {
    get().commitCheckpoint();
    const touchedIds: string[] = [];

    set(
      produce((state: EditorState) => {
        const page =
          state.project.pages.find((p) => p.id === (targetPageId ?? state.project.activePageId)) ??
          state.project.pages[0];

        for (const item of items) {
          const { index: _ignoredIdx, ...cleanItem } = item;
          const existing = state.project.nodes[cleanItem.id];
          if (existing) {
            const oldParent = existing.parentId;
            Object.assign(existing, cleanItem);
            if (cleanItem.parentId !== undefined && cleanItem.parentId !== oldParent) {
              if (oldParent && state.project.nodes[oldParent]) {
                state.project.nodes[oldParent].childIds = state.project.nodes[oldParent].childIds.filter(
                  (cid) => cid !== existing.id
                );
              } else if (page) {
                page.rootIds = page.rootIds.filter((cid) => cid !== existing.id);
              }
            }
          } else {
            const created = defaultNodeProps({
              ...cleanItem,
              id: cleanItem.id,
              type: cleanItem.type ?? 'rectangle',
              name: cleanItem.name ?? cleanItem.id,
            });
            state.project.nodes[created.id] = created;
          }
          touchedIds.push(cleanItem.id);
        }

        for (let i = 0; i < touchedIds.length; i++) {
          const id = touchedIds[i];
          const rawItem = items[i] as any;
          const explicitIndex: number | undefined = typeof rawItem?.index === 'number' ? rawItem.index : undefined;
          const node = state.project.nodes[id];
          if (!node) continue;
          if (node.parentId && state.project.nodes[node.parentId]) {
            const parent = state.project.nodes[node.parentId];
            if (explicitIndex !== undefined) {
              parent.childIds = parent.childIds.filter((cid) => cid !== id);
              parent.childIds.splice(Math.max(0, Math.min(parent.childIds.length, explicitIndex)), 0, id);
            } else if (!parent.childIds.includes(id)) {
              parent.childIds.push(id);
            }
          } else {
            node.parentId = null;
            if (page) {
              if (explicitIndex !== undefined) {
                page.rootIds = page.rootIds.filter((cid) => cid !== id);
                page.rootIds.splice(Math.max(0, Math.min(page.rootIds.length, explicitIndex)), 0, id);
              } else if (!page.rootIds.includes(id)) {
                page.rootIds.push(id);
              }
            }
          }
        }
        state.project.revision = (state.project.revision ?? 1) + 1;

        state.project.updatedAt = new Date().toISOString();
        if (touchedIds.length > 0) {
          state.selectedIds = [touchedIds[0]];
        }
      })
    );

    return touchedIds;
  },

  deleteNodes: (nodeIds, opts) => {
    if (nodeIds.length === 0) return;
    const curNodes = get().project.nodes;
    for (const id of nodeIds) {
      if (!curNodes[id]) {
        throw new Error(`Node not found in delete_nodes: "${id}"`);
      }
    }
    get().commitCheckpoint();
    const keepKeyframes = Boolean(opts?.keepKeyframes);
    set(
      produce((state: EditorState) => {
        const collectSubtreeIds = (id: string, acc: Set<string>) => {
          const n = state.project.nodes[id];
          if (!n) return;
          acc.add(id);
          for (const cid of n.childIds) collectSubtreeIds(cid, acc);
        };
        const removedSet = new Set<string>();
        for (const id of nodeIds) collectSubtreeIds(id, removedSet);

        for (const id of nodeIds) {
          removeNodeRecursive(state.project, id);
        }
        if (!keepKeyframes) {
          for (const page of state.project.pages) {
            if (page.timeline?.nodeKeyframes) {
              for (const rid of removedSet) {
                delete page.timeline.nodeKeyframes[rid];
              }
            }
          }
        }
        state.selectedIds = state.selectedIds.filter((id) => !removedSet.has(id));
        state.project.revision = (state.project.revision ?? 1) + 1;
        state.project.updatedAt = new Date().toISOString();
      })
    );
  },

  duplicateNodes: (nodeIds, opts) => {
    if (nodeIds.length === 0) return [];
    get().commitCheckpoint();
    const cols = Math.max(1, opts?.cols ?? 1);
    const rows = Math.max(1, opts?.rows ?? 1);
    const gapX = opts?.gapX ?? 24;
    const gapY = opts?.gapY ?? 24;
    const newRootIds: string[] = [];

    const cloneSubtree = (
      project: PredatorProject,
      srcId: string,
      newParentId: string | null,
      dx: number,
      dy: number,
      isRootClone: boolean
    ): string | null => {
      const src = project.nodes[srcId];
      if (!src) return null;
      const newId = makeId(src.type);
      const cloned: SceneNode = JSON.parse(JSON.stringify(src));
      cloned.id = newId;
      cloned.parentId = newParentId;
      cloned.name = isRootClone ? `${src.name} Copy` : src.name;
      if (isRootClone) {
        cloned.x = src.x + dx;
        cloned.y = src.y + dy;
      }
      cloned.childIds = [];
      project.nodes[newId] = cloned;

      for (const cid of src.childIds) {
        const clonedChild = cloneSubtree(project, cid, newId, 0, 0, false);
        if (clonedChild) cloned.childIds.push(clonedChild);
      }
      return newId;
    };

    set(
      produce((state: EditorState) => {
        const page = state.project.pages.find((p) => p.id === state.project.activePageId) ?? state.project.pages[0];
        for (const srcId of nodeIds) {
          const src = state.project.nodes[srcId];
          if (!src) continue;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (cols > 1 || rows > 1 ? r === 0 && c === 0 : false) continue;
              const dx = cols === 1 && rows === 1 ? gapX : c * (src.width + gapX);
              const dy = cols === 1 && rows === 1 ? gapY : r * (src.height + gapY);
              const clonedId = cloneSubtree(state.project, srcId, src.parentId, dx, dy, true);
              if (clonedId) {
                newRootIds.push(clonedId);
                if (src.parentId && state.project.nodes[src.parentId]) {
                  state.project.nodes[src.parentId].childIds.push(clonedId);
                } else if (page) {
                  page.rootIds.push(clonedId);
                }
              }
            }
          }
        }
        state.selectedIds = newRootIds;
        state.project.updatedAt = new Date().toISOString();
      })
    );

    return newRootIds;
  },

  reorderNode: (nodeId, direction) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const node = state.project.nodes[nodeId];
        if (!node) return;
        const list =
          node.parentId && state.project.nodes[node.parentId]
            ? state.project.nodes[node.parentId].childIds
            : state.project.pages.find((p) => p.id === state.project.activePageId)?.rootIds;
        if (!list) return;
        const idx = list.indexOf(nodeId);
        if (idx === -1) return;
        list.splice(idx, 1);
        if (direction === 'front') list.push(nodeId);
        else if (direction === 'back') list.unshift(nodeId);
        else if (direction === 'up') list.splice(Math.min(list.length, idx + 1), 0, nodeId);
        else if (direction === 'down') list.splice(Math.max(0, idx - 1), 0, nodeId);
      })
    );
  },

  reorderNodesAdvanced: ({ ids, before, after, toFront, toBack }) => {
    if (!ids.length) return;
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        for (const id of ids) {
          const node = state.project.nodes[id];
          if (!node) throw new Error(`Node not found in reorder_nodes: "${id}"`);
          const list =
            node.parentId && state.project.nodes[node.parentId]
              ? state.project.nodes[node.parentId].childIds
              : state.project.pages.find((p) => p.id === state.project.activePageId)?.rootIds;
          if (!list) continue;
          const curIdx = list.indexOf(id);
          if (curIdx !== -1) list.splice(curIdx, 1);

          if (toFront) {
            list.push(id);
          } else if (toBack) {
            list.unshift(id);
          } else if (before) {
            const bi = list.indexOf(before);
            if (bi === -1) throw new Error(`Reference node "${before}" not in same parent`);
            list.splice(bi, 0, id);
          } else if (after) {
            const ai = list.indexOf(after);
            if (ai === -1) throw new Error(`Reference node "${after}" not in same parent`);
            list.splice(ai + 1, 0, id);
          } else {
            list.push(id);
          }
        }
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  groupNodes: (ids, name = 'Group') => {
    if (!ids.length) throw new Error('group_nodes requires at least 1 node ID');
    const curNodes = get().project.nodes;
    for (const id of ids) {
      if (!curNodes[id]) throw new Error(`Node not found in group_nodes: "${id}"`);
    }

    const first = curNodes[ids[0]];
    const parentId = first.parentId;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of ids) {
      const n = curNodes[id];
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    const gx = Number.isFinite(minX) ? minX : 0;
    const gy = Number.isFinite(minY) ? minY : 0;
    const gw = Math.max(1, maxX - minX);
    const gh = Math.max(1, maxY - minY);

    const groupId = makeId('group');
    const groupNode = defaultNodeProps({
      id: groupId,
      name,
      type: 'group',
      parentId,
      x: gx,
      y: gy,
      width: gw,
      height: gh,
      fills: [],
      strokes: [],
      childIds: [...ids],
    });

    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const list =
          parentId && state.project.nodes[parentId]
            ? state.project.nodes[parentId].childIds
            : state.project.pages.find((p) => p.id === state.project.activePageId)?.rootIds;

        let insertIdx = list ? list.length : 0;
        if (list) {
          for (const id of ids) {
            const idx = list.indexOf(id);
            if (idx !== -1 && idx < insertIdx) insertIdx = idx;
          }
          for (const id of ids) {
            const idx = list.indexOf(id);
            if (idx !== -1) list.splice(idx, 1);
          }
          list.splice(Math.min(list.length, insertIdx), 0, groupId);
        }

        state.project.nodes[groupId] = groupNode;
        for (const id of ids) {
          const child = state.project.nodes[id];
          if (!child) continue;
          if (child.parentId && child.parentId !== parentId && state.project.nodes[child.parentId]) {
            state.project.nodes[child.parentId].childIds = state.project.nodes[child.parentId].childIds.filter(
              (cid) => cid !== id
            );
          }
          child.parentId = groupId;
          child.x = child.x - gx;
          child.y = child.y - gy;
        }
        state.selectedIds = [groupId];
        state.project.revision = (state.project.revision ?? 1) + 1;
        state.project.updatedAt = new Date().toISOString();
      })
    );
    return get().project.nodes[groupId];
  },

  ungroupNodes: (groupId) => {
    const grp = get().project.nodes[groupId];
    if (!grp) throw new Error(`Group node not found: "${groupId}"`);
    const releasedIds = [...grp.childIds];
    get().commitCheckpoint();

    set(
      produce((state: EditorState) => {
        const g = state.project.nodes[groupId];
        if (!g) return;
        const parentId = g.parentId;
        const list =
          parentId && state.project.nodes[parentId]
            ? state.project.nodes[parentId].childIds
            : state.project.pages.find((p) => p.id === state.project.activePageId)?.rootIds;

        for (const cid of g.childIds) {
          const c = state.project.nodes[cid];
          if (!c) continue;
          c.parentId = parentId;
          c.x = g.x + c.x;
          c.y = g.y + c.y;
        }

        if (list) {
          const idx = list.indexOf(groupId);
          if (idx !== -1) {
            list.splice(idx, 1, ...g.childIds);
          } else {
            list.push(...g.childIds);
          }
        }
        delete state.project.nodes[groupId];
        state.selectedIds = releasedIds;
        state.project.revision = (state.project.revision ?? 1) + 1;
        state.project.updatedAt = new Date().toISOString();
      })
    );
    return releasedIds;
  },

  alignNodes: (ids, mode) => {
    if (ids.length < 2) return;
    const curNodes = get().project.nodes;
    for (const id of ids) {
      if (!curNodes[id]) throw new Error(`Node not found in align: "${id}"`);
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of ids) {
      const n = curNodes[id];
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    get().commitCheckpoint();
    set((s) => {
      const nextNodes = { ...s.project.nodes };
      for (const id of ids) {
        const n = nextNodes[id];
        if (!n) continue;
        let nx = n.x;
        let ny = n.y;
        if (mode === 'left') nx = minX;
        else if (mode === 'center-x') nx = midX - n.width / 2;
        else if (mode === 'right') nx = maxX - n.width;
        else if (mode === 'top') ny = minY;
        else if (mode === 'center-y') ny = midY - n.height / 2;
        else if (mode === 'bottom') ny = maxY - n.height;
        nextNodes[id] = { ...n, x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) };
      }
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          nodes: nextNodes,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  distributeNodes: (ids, axis) => {
    if (ids.length < 3) return;
    const curNodes = get().project.nodes;
    for (const id of ids) {
      if (!curNodes[id]) throw new Error(`Node not found in distribute: "${id}"`);
    }
    const sorted = [...ids].sort((a, b) =>
      axis === 'horizontal' ? curNodes[a].x - curNodes[b].x : curNodes[a].y - curNodes[b].y
    );

    get().commitCheckpoint();
    set((s) => {
      const nextNodes = { ...s.project.nodes };
      if (axis === 'horizontal') {
        const first = nextNodes[sorted[0]];
        const last = nextNodes[sorted[sorted.length - 1]];
        const totalSpan = last.x + last.width - first.x;
        const totalWidths = sorted.reduce((acc, id) => acc + nextNodes[id].width, 0);
        const gap = (totalSpan - totalWidths) / (sorted.length - 1);
        let cursor = first.x;
        for (const id of sorted) {
          const n = nextNodes[id];
          nextNodes[id] = { ...n, x: Number(cursor.toFixed(2)) };
          cursor += n.width + gap;
        }
      } else {
        const first = nextNodes[sorted[0]];
        const last = nextNodes[sorted[sorted.length - 1]];
        const totalSpan = last.y + last.height - first.y;
        const totalHeights = sorted.reduce((acc, id) => acc + nextNodes[id].height, 0);
        const gap = (totalSpan - totalHeights) / (sorted.length - 1);
        let cursor = first.y;
        for (const id of sorted) {
          const n = nextNodes[id];
          nextNodes[id] = { ...n, y: Number(cursor.toFixed(2)) };
          cursor += n.height + gap;
        }
      }
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          nodes: nextNodes,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  findNodes: ({ name, type, pageId }) => {
    const { project } = get();
    const targetPage = pageId ? project.pages.find((p) => p.id === pageId) : null;
    const allowedSet = new Set<string>();
    if (targetPage) {
      const walk = (id: string) => {
        const n = project.nodes[id];
        if (!n) return;
        allowedSet.add(id);
        for (const c of n.childIds) walk(c);
      };
      for (const r of targetPage.rootIds) walk(r);
    }

    const q = name?.toLowerCase();
    return Object.values(project.nodes).filter((n) => {
      if (targetPage && !allowedSet.has(n.id)) return false;
      if (type && n.type !== type) return false;
      if (q && !n.name.toLowerCase().includes(q) && !n.id.toLowerCase().includes(q)) return false;
      return true;
    });
  },

  upsertImageAsset: ({ name, mimeType, dataUrl, sha256 }) => {
    const existingAssets = get().project.assets ?? {};
    for (const [id, asset] of Object.entries(existingAssets)) {
      if ((sha256 && asset.sha256 === sha256) || asset.dataUrl === dataUrl) {
        return { assetId: id, deduplicated: true };
      }
    }
    const assetId = makeId('asset');
    set((s) => ({
      project: {
        ...s.project,
        revision: (s.project.revision ?? 1) + 1,
        assets: {
          ...(s.project.assets ?? {}),
          [assetId]: { id: assetId, name, mimeType, dataUrl, sha256 },
        },
        updatedAt: new Date().toISOString(),
      },
    }));
    return { assetId, deduplicated: false };
  },

  performBooleanOp: (op, explicitIds) => {
    const { project, selectedIds } = get();
    const ids = explicitIds ?? selectedIds;
    if (ids.length < 2) return null;
    const targets = ids.map((id) => project.nodes[id]).filter(Boolean);
    if (targets.length < 2) return null;

    const parentId = targets[0].parentId;
    const result = computeBooleanOperation(targets, op);
    if (!result) return null;

    get().commitCheckpoint();
    const boolNode = defaultNodeProps({
      type: 'path',
      name: `Boolean (${op.toUpperCase()})`,
      parentId,
      x: result.x,
      y: result.y,
      width: result.width,
      height: result.height,
      svgPath: result.svgPath,
      fills: JSON.parse(JSON.stringify(targets[0].fills)),
      strokes: JSON.parse(JSON.stringify(targets[0].strokes)),
      effects: JSON.parse(JSON.stringify(targets[0].effects)),
    });

    set(
      produce((state: EditorState) => {
        for (const tid of ids) {
          removeNodeRecursive(state.project, tid);
        }
        state.project.nodes[boolNode.id] = boolNode;
        if (parentId && state.project.nodes[parentId]) {
          state.project.nodes[parentId].childIds.push(boolNode.id);
        } else {
          const page = state.project.pages.find((p) => p.id === state.project.activePageId);
          page?.rootIds.push(boolNode.id);
        }
        state.selectedIds = [boolNode.id];
        state.project.updatedAt = new Date().toISOString();
      })
    );
    return boolNode;
  },

  insertGamePreset: (preset) => {
    const { selectedIds, project } = get();
    const selected = selectedIds[0] ? project.nodes[selectedIds[0]] : null;
    const parentId = selected && selected.type === 'frame' ? selected.id : (selected?.parentId ?? null);

    if (preset === 'button') {
      const btnId = makeId('btn');
      const lblId = makeId('lbl');
      get().batchUpsertNodes([
        {
          id: btnId,
          name: 'Action Button',
          type: 'frame',
          parentId,
          x: 140,
          y: 140,
          width: 260,
          height: 56,
          cornerRadius: 10,
          componentTag: 'button',
          nineSlice: { enabled: true, top: 12, right: 12, bottom: 12, left: 12 },
          autoLayout: {
            enabled: true,
            direction: 'horizontal',
            gap: 8,
            padding: { top: 12, right: 24, bottom: 12, left: 24 },
            justifyContent: 'center',
            alignItems: 'center',
          },
          fills: [
            {
              id: makeId('f'),
              type: 'linear-gradient',
              enabled: true,
              opacity: 1,
              angle: 90,
              stops: [
                { offset: 0, color: '#38bdf8' },
                { offset: 1, color: '#6366f1' },
              ],
            },
          ],
          strokes: [{ id: makeId('s'), enabled: true, color: '#bae6fd', width: 1.5, opacity: 0.9, align: 'inside' }],
          effects: [{ id: makeId('ef'), type: 'outer-glow', enabled: true, color: '#38bdf8', blur: 18 }],
          transition: { durationMs: 150, easing: 'ease-out' },
          states: { hover: { scale: 1.04 }, pressed: { scale: 0.96 } },
        },
        {
          id: lblId,
          name: 'Button Text',
          type: 'text',
          parentId: btnId,
          width: 200,
          height: 28,
          fills: [{ id: makeId('ft'), type: 'solid', enabled: true, color: '#ffffff', opacity: 1 }],
          text: {
            content: 'CONFIRM',
            fontFamily: 'Segoe UI, Inter, sans-serif',
            fontSize: 16,
            fontWeight: 800,
            letterSpacing: 1.8,
            lineHeight: 1.2,
            textAlign: 'center',
            verticalAlign: 'middle',
          },
        },
      ]);
      return get().project.nodes[btnId];
    }

    if (preset === 'slot') {
      return get().createNode(
        {
          name: 'Inventory Item Slot',
          type: 'rectangle',
          x: 160,
          y: 160,
          width: 96,
          height: 96,
          cornerRadius: 12,
          componentTag: 'slot',
          nineSlice: { enabled: true, top: 12, right: 12, bottom: 12, left: 12 },
          fills: [{ id: makeId('f'), type: 'solid', enabled: true, color: '#0f172a', opacity: 0.92 }],
          strokes: [{ id: makeId('s'), enabled: true, color: '#f59e0b', width: 2, opacity: 0.9, align: 'inside' }],
          effects: [{ id: makeId('ef'), type: 'outer-glow', enabled: true, color: '#f59e0b', blur: 14 }],
          states: { hover: { scale: 1.06 } },
        },
        parentId
      );
    }

    if (preset === 'hp-bar') {
      return get().createNode(
        {
          name: 'Health Bar Gauge',
          type: 'rectangle',
          x: 160,
          y: 160,
          width: 300,
          height: 28,
          cornerRadius: 8,
          componentTag: 'progress-bar',
          fills: [
            {
              id: makeId('f'),
              type: 'linear-gradient',
              enabled: true,
              opacity: 1,
              angle: 90,
              stops: [
                { offset: 0, color: '#dc2626' },
                { offset: 1, color: '#fb923c' },
              ],
            },
          ],
          strokes: [{ id: makeId('s'), enabled: true, color: '#fecaca', width: 1.5, opacity: 0.8, align: 'inside' }],
          effects: [{ id: makeId('ef'), type: 'outer-glow', enabled: true, color: '#ef4444', blur: 14 }],
        },
        parentId
      );
    }

    if (preset === 'hud-panel') {
      const panelId = makeId('hud-panel');
      const headerId = makeId('hud-hdr');
      get().batchUpsertNodes([
        {
          id: panelId,
          name: 'HUD Tactical Panel',
          type: 'frame',
          parentId,
          x: 120,
          y: 100,
          width: 440,
          height: 280,
          cornerRadius: [16, 4, 16, 4],
          componentTag: 'panel',
          nineSlice: { enabled: true, top: 24, right: 24, bottom: 24, left: 24 },
          fills: [
            {
              id: makeId('f'),
              type: 'linear-gradient',
              enabled: true,
              opacity: 0.94,
              angle: 160,
              stops: [
                { offset: 0, color: '#0f172a' },
                { offset: 1, color: '#060b16' },
              ],
            },
          ],
          strokes: [
            { id: makeId('s1'), enabled: true, color: '#38bdf8', tokenRef: 'tok-1', width: 2, opacity: 0.9, align: 'inside' },
          ],
          effects: [{ id: makeId('ef'), type: 'outer-glow', enabled: true, color: '#0ea5e9', blur: 20 }],
        },
        {
          id: headerId,
          name: 'Panel Title',
          type: 'text',
          parentId: panelId,
          x: 24,
          y: 18,
          width: 392,
          height: 32,
          fills: [{ id: makeId('ft'), type: 'solid', enabled: true, color: '#38bdf8', tokenRef: 'tok-1', opacity: 1 }],
          text: {
            content: 'SYSTEM STATUS // HUD',
            fontFamily: 'Segoe UI, Inter, sans-serif',
            fontSize: 16,
            fontWeight: 800,
            letterSpacing: 2,
            lineHeight: 1.2,
            textAlign: 'left',
            verticalAlign: 'middle',
          },
        },
      ]);
      return get().project.nodes[panelId];
    }

    if (preset === 'wooden-board') {
      const boardId = makeId('wood-board');
      const titleId = makeId('wood-txt');
      get().batchUpsertNodes([
        {
          id: boardId,
          name: 'Wooden Signboard',
          type: 'frame',
          parentId,
          x: 140,
          y: 120,
          width: 380,
          height: 150,
          cornerRadius: 10,
          componentTag: 'signboard',
          nineSlice: { enabled: true, top: 18, right: 18, bottom: 18, left: 18 },
          fills: [
            {
              id: makeId('fw'),
              type: 'linear-gradient',
              enabled: true,
              opacity: 1,
              angle: 180,
              stops: [
                { offset: 0, color: '#78350f' },
                { offset: 0.5, color: '#5c280b' },
                { offset: 1, color: '#451a03' },
              ],
            },
          ],
          strokes: [
            { id: makeId('sw1'), enabled: true, color: '#b45309', width: 4, opacity: 1, align: 'inside' },
            { id: makeId('sw2'), enabled: true, color: '#271003', width: 2, opacity: 0.9, align: 'outside' },
          ],
          effects: [{ id: makeId('efw'), type: 'drop-shadow', enabled: true, color: '#000000', x: 0, y: 10, blur: 18 }],
        },
        {
          id: titleId,
          name: 'Signboard Engraving',
          type: 'text',
          parentId: boardId,
          x: 24,
          y: 45,
          width: 332,
          height: 60,
          fills: [{ id: makeId('fwt'), type: 'solid', enabled: true, color: '#fef3c7', opacity: 0.95 }],
          text: {
            content: 'HAN & TAVERNA',
            fontFamily: 'Georgia, serif',
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: 2.2,
            lineHeight: 1.2,
            textAlign: 'center',
            verticalAlign: 'middle',
          },
        },
      ]);
      return get().project.nodes[boardId];
    }

    if (preset === 'letter') {
      const letterId = makeId('parchment-letter');
      const bodyId = makeId('letter-body');
      const sealId = makeId('wax-seal');
      get().batchUpsertNodes([
        {
          id: letterId,
          name: 'Aged Parchment Letter',
          type: 'frame',
          parentId,
          x: 180,
          y: 80,
          width: 360,
          height: 460,
          cornerRadius: 6,
          componentTag: 'letter',
          fills: [
            {
              id: makeId('fl'),
              type: 'radial-gradient',
              enabled: true,
              opacity: 1,
              centerX: 0.5,
              centerY: 0.45,
              radius: 0.75,
              stops: [
                { offset: 0, color: '#fef3c7' },
                { offset: 0.75, color: '#fde68a' },
                { offset: 1, color: '#d97706' },
              ],
            },
          ],
          strokes: [{ id: makeId('sl'), enabled: true, color: '#92400e', width: 2, opacity: 0.75, align: 'inside' }],
          effects: [{ id: makeId('efl'), type: 'drop-shadow', enabled: true, color: 'rgba(0,0,0,0.65)', x: 0, y: 12, blur: 24 }],
        },
        {
          id: bodyId,
          name: 'Handwritten Note',
          type: 'text',
          parentId: letterId,
          x: 34,
          y: 44,
          width: 292,
          height: 330,
          fills: [{ id: makeId('flt'), type: 'solid', enabled: true, color: '#291505', opacity: 0.92 }],
          text: {
            content: 'Sevgili Yolcu,\n\nGece yarısından önce eski fener kulesine ulaşmalısın. Mühürlü kapının anahtarı ocağın külleri altında saklı.',
            fontFamily: 'Georgia, serif',
            fontSize: 17,
            fontWeight: 500,
            letterSpacing: 0.3,
            lineHeight: 1.45,
            textAlign: 'left',
            verticalAlign: 'top',
            wordWrap: true,
          },
        },
        {
          id: sealId,
          name: 'Crimson Wax Seal',
          type: 'ellipse',
          parentId: letterId,
          x: 266,
          y: 382,
          width: 54,
          height: 54,
          fills: [{ id: makeId('fs'), type: 'solid', enabled: true, color: '#991b1b', opacity: 1 }],
          strokes: [{ id: makeId('ss'), enabled: true, color: '#dc2626', width: 3, opacity: 0.9, align: 'inside' }],
          effects: [{ id: makeId('efs'), type: 'bevel', enabled: true, blur: 3 }],
        },
      ]);
      return get().project.nodes[letterId];
    }

    return get().createNode(
      {
        name: 'Vector Shield Crest',
        type: 'path',
        x: 180,
        y: 140,
        width: 140,
        height: 160,
        componentTag: 'icon',
        svgPath: 'M 70 6 L 132 32 L 118 108 L 70 152 L 22 108 L 8 32 Z',
        fills: [
          {
            id: makeId('f'),
            type: 'linear-gradient',
            enabled: true,
            opacity: 1,
            angle: 145,
            stops: [
              { offset: 0, color: '#fbbf24' },
              { offset: 1, color: '#d97706' },
            ],
          },
        ],
        strokes: [{ id: makeId('s'), enabled: true, color: '#fef3c7', width: 3, opacity: 0.95, align: 'inside' }],
        effects: [{ id: makeId('ef'), type: 'outer-glow', enabled: true, color: '#f59e0b', blur: 20 }],
      },
      parentId
    );
  },

  // =========================================================================
  // 2D LINE ANIMATION & STORYBOARD TIMELINE IMPLEMENTATION
  // =========================================================================
  ensureTimeline: (pageId) => {
    set(
      produce((state: EditorState) => {
        getOrCreateTimelineDraft(state, pageId);
      })
    );
    const page = get().project.pages.find((p) => p.id === (pageId ?? get().project.activePageId))!;
    return page.timeline!;
  },

  setCurrentFrame: (frame) =>
    set((s) => {
      const pages = s.project.pages.map((p) => {
        if (p.id !== s.project.activePageId) return p;
        const tl = p.timeline ?? createEmptyTimeline();
        const clamped = Math.max(0, Math.min(tl.totalFrames - 1, Math.round(frame)));
        if (tl.currentFrame === clamped && p.timeline) return p;
        return { ...p, timeline: { ...tl, currentFrame: clamped } };
      });
      return { project: { ...s.project, pages } };
    }),

  updateTimelineConfig: (patch, pageId) =>
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state, pageId);
        Object.assign(tl, patch);
        if (tl.currentFrame >= tl.totalFrames) {
          tl.currentFrame = Math.max(0, tl.totalFrames - 1);
        }
      })
    ),

  updateOnionSkin: (patch) =>
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        Object.assign(tl.onionSkin, patch);
      })
    ),

  addCelLayer: (name, holdPreviousCel = false) => {
    const id = makeId('cel');
    const layer: CelLayer = { id, name, visible: true, locked: false, opacity: 1, holdPreviousCel, frames: {} };
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        tl.celLayers.push(layer);
        tl.activeCelLayerId = id;
      })
    );
    return layer;
  },

  selectCelLayer: (layerId) =>
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        tl.activeCelLayerId = layerId;
      })
    ),

  updateCelLayer: (layerId, patch) =>
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const target = tl.celLayers.find((l) => l.id === layerId);
        if (target) Object.assign(target, patch);
      })
    ),

  addBrushStrokesToCel: (strokes, frame, layerId) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const f = frame ?? tl.currentFrame;
        const targetId = layerId ?? tl.activeCelLayerId;
        const layer = tl.celLayers.find((l) => l.id === targetId) ?? tl.celLayers[0];
        if (!layer || layer.locked) return;
        if (!layer.frames[f]) layer.frames[f] = [];
        layer.frames[f].push(...strokes);
        if (f >= tl.totalFrames) tl.totalFrames = f + 1;
      })
    );
  },

  eraseCelStrokesAt: (x, y, radius, frame, layerId) => {
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const f = frame ?? tl.currentFrame;
        const targetId = layerId ?? tl.activeCelLayerId;
        const layer = tl.celLayers.find((l) => l.id === targetId) ?? tl.celLayers[0];
        if (!layer || layer.locked || !layer.frames[f]) return;
        layer.frames[f] = layer.frames[f].filter(
          (st) => !st.points.some((pt) => Math.hypot(pt.x - x, pt.y - y) <= radius + st.width * 0.5)
        );
      })
    );
  },

  clearCelFrame: (frame, layerId) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const f = frame ?? tl.currentFrame;
        const layer = tl.celLayers.find((l) => l.id === (layerId ?? tl.activeCelLayerId)) ?? tl.celLayers[0];
        if (layer) delete layer.frames[f];
      })
    );
  },

  duplicateCelToNextFrame: (fromFrame, layerId) => {
    get().commitCheckpoint();
    let nextF = 0;
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const f = fromFrame ?? tl.currentFrame;
        nextF = f + 1;
        if (nextF >= tl.totalFrames) tl.totalFrames = nextF + 1;
        const layer = tl.celLayers.find((l) => l.id === (layerId ?? tl.activeCelLayerId)) ?? tl.celLayers[0];
        if (layer && layer.frames[f]) {
          layer.frames[nextF] = JSON.parse(JSON.stringify(layer.frames[f]));
        }
        tl.currentFrame = nextF;
      })
    );
    return nextF;
  },

  upsertCameraKeyframe: (kf) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const idx = tl.cameraKeyframes.findIndex((k) => k.frame === kf.frame);
        if (idx >= 0) tl.cameraKeyframes[idx] = kf;
        else tl.cameraKeyframes.push(kf);
        tl.cameraKeyframes.sort((a, b) => a.frame - b.frame);
      })
    );
  },

  upsertNodeKeyframe: (nodeId, kf, recordHistory = true) => {
    if (recordHistory) get().commitCheckpoint();
    set((s) => {
      const pages = s.project.pages.map((p) => {
        if (p.id !== s.project.activePageId) return p;
        const tl = p.timeline ?? createEmptyTimeline();
        const prevTrack = tl.nodeKeyframes[nodeId] ?? [];
        const nextTrack = [...prevTrack];
        const idx = nextTrack.findIndex((k) => k.frame === kf.frame);
        if (idx >= 0) nextTrack[idx] = { ...nextTrack[idx], ...kf };
        else {
          nextTrack.push(kf);
          nextTrack.sort((a, b) => a.frame - b.frame);
        }
        return {
          ...p,
          timeline: {
            ...tl,
            nodeKeyframes: {
              ...tl.nodeKeyframes,
              [nodeId]: nextTrack,
            },
          },
        };
      });
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          pages,
        },
      };
    });
  },

  setKeyframesBatch: (tracks, replace = false) => {
    get().commitCheckpoint();
    let totalCount = 0;
    set((s) => {
      const pages = s.project.pages.map((p) => {
        if (p.id !== s.project.activePageId) return p;
        const tl = p.timeline ?? createEmptyTimeline();
        const nextMap = { ...tl.nodeKeyframes };

        for (const [nodeId, incomingList] of Object.entries(tracks)) {
          totalCount += incomingList.length;
          if (replace || !nextMap[nodeId]) {
            nextMap[nodeId] = [...incomingList].sort((a, b) => a.frame - b.frame);
          } else {
            const byFrame = new Map<number, NodeKeyframe>();
            for (const existing of nextMap[nodeId]) byFrame.set(existing.frame, existing);
            for (const item of incomingList) {
              byFrame.set(item.frame, { ...(byFrame.get(item.frame) ?? {}), ...item });
            }
            nextMap[nodeId] = Array.from(byFrame.values()).sort((a, b) => a.frame - b.frame);
          }
        }

        return { ...p, timeline: { ...tl, nodeKeyframes: nextMap } };
      });
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          pages,
        },
      };
    });
    return totalCount;
  },

  getKeyframes: (nodeIds) => {
    const s = get();
    const page = s.project.pages.find((p) => p.id === s.project.activePageId) ?? s.project.pages[0];
    const all = page?.timeline?.nodeKeyframes ?? {};
    if (!nodeIds || nodeIds.length === 0) return all;
    const picked: Record<string, NodeKeyframe[]> = {};
    for (const id of nodeIds) {
      picked[id] = all[id] ?? [];
    }
    return picked;
  },

  deleteKeyframes: ({ nodeIds, frames, frameRange }) => {
    get().commitCheckpoint();
    let removed = 0;
    const frameSet = frames ? new Set(frames) : null;
    set((s) => {
      const pages = s.project.pages.map((p) => {
        if (p.id !== s.project.activePageId || !p.timeline) return p;
        const nextMap = { ...p.timeline.nodeKeyframes };
        const targets = nodeIds?.length ? nodeIds : Object.keys(nextMap);

        for (const nid of targets) {
          const list = nextMap[nid];
          if (!list) continue;
          if (!frameSet && !frameRange) {
            removed += list.length;
            delete nextMap[nid];
          } else {
            const filtered = list.filter((k) => {
              const matchSet = frameSet ? frameSet.has(k.frame) : false;
              const matchRange = frameRange ? k.frame >= frameRange[0] && k.frame <= frameRange[1] : false;
              if (matchSet || matchRange) {
                removed++;
                return false;
              }
              return true;
            });
            if (filtered.length > 0) nextMap[nid] = filtered;
            else delete nextMap[nid];
          }
        }

        return { ...p, timeline: { ...p.timeline, nodeKeyframes: nextMap } };
      });
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          pages,
        },
      };
    });
    return removed;
  },

  setTwoBoneIk: (ik) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        if (!tl.ikConstraints) tl.ikConstraints = [];
        const id = ik.id ?? `ik-${ik.rootNodeId}-${ik.endNodeId}`;
        const entry = {
          id,
          rootNodeId: ik.rootNodeId,
          midNodeId: ik.midNodeId,
          endNodeId: ik.endNodeId,
          targetNodeId: ik.targetNodeId,
          bendDirection: ik.bendDirection ?? 1,
          endRotation: ik.endRotation ?? 'follow',
          minRootAngle: ik.minRootAngle,
          maxRootAngle: ik.maxRootAngle,
          minMidAngle: ik.minMidAngle,
          maxMidAngle: ik.maxMidAngle,
          mix: ik.mix,
          enabled: ik.enabled ?? true,
        };
        const idx = tl.ikConstraints.findIndex((c) => c.id === id);
        if (idx >= 0) tl.ikConstraints[idx] = entry;
        else tl.ikConstraints.push(entry);
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  setSpringBoneChain: (chain) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        if (!tl.springChains) tl.springChains = [];
        const idx = tl.springChains.findIndex((c) => c.id === chain.id);
        if (idx >= 0) tl.springChains[idx] = chain;
        else tl.springChains.push(chain);
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  setRigConstraint: (constraint) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        if (!tl.rigConstraints) tl.rigConstraints = [];
        const idx = tl.rigConstraints.findIndex((c) => c.id === constraint.id);
        if (idx >= 0) tl.rigConstraints[idx] = constraint;
        else tl.rigConstraints.push(constraint);
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  setDrawOrderKeyframe: (kf) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        if (!tl.drawOrderKeyframes) tl.drawOrderKeyframes = [];
        const idx = tl.drawOrderKeyframes.findIndex((d) => d.parentId === kf.parentId && d.frame === kf.frame);
        if (idx >= 0) tl.drawOrderKeyframes[idx] = kf;
        else tl.drawOrderKeyframes.push(kf);
        tl.drawOrderKeyframes.sort((a, b) => a.frame - b.frame);
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  upsertAudioTrack: (clip) => {
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        if (!tl.audioTracks) tl.audioTracks = [];
        const idx = tl.audioTracks.findIndex((a) => a.id === clip.id);
        if (idx >= 0) tl.audioTracks[idx] = clip;
        else tl.audioTracks.push(clip);
        state.project.revision = (state.project.revision ?? 1) + 1;
      })
    );
  },

  setProjectSequence: (entries) => {
    get().commitCheckpoint();
    set((s) => ({
      project: {
        ...s.project,
        revision: (s.project.revision ?? 1) + 1,
        sequence: entries,
      },
    }));
  },

  upsertProjectFont: (font) => {
    get().commitCheckpoint();
    set((s) => {
      const prev = s.project.fonts ?? [];
      const idx = prev.findIndex((f) => f.id === font.id || f.family === font.family);
      const next = [...prev];
      if (idx >= 0) next[idx] = font;
      else next.push(font);
      return {
        project: {
          ...s.project,
          revision: (s.project.revision ?? 1) + 1,
          fonts: next,
        },
      };
    });
  },

  upsertStoryShot: (shot) => {
    const id = shot.id ?? makeId('shot');
    const finalShot: StoryShot = { ...shot, id };
    get().commitCheckpoint();
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        const idx = tl.shots.findIndex((s) => s.id === id);
        if (idx >= 0) tl.shots[idx] = finalShot;
        else tl.shots.push(finalShot);
      })
    );
    return finalShot;
  },

  deleteStoryShot: (shotId) =>
    set(
      produce((state: EditorState) => {
        const tl = getOrCreateTimelineDraft(state);
        tl.shots = tl.shots.filter((s) => s.id !== shotId);
      })
    ),

  setArtStyle: (artStyle) => {
    get().commitCheckpoint();
    set((s) => ({ project: { ...s.project, revision: (s.project.revision ?? 1) + 1, artStyle } }));
  },

  setProjectSubtitleStyle: (style) => {
    get().commitCheckpoint();
    set((s) => ({
      project: {
        ...s.project,
        revision: (s.project.revision ?? 1) + 1,
        subtitleStyle: style ? { ...(s.project.subtitleStyle ?? {}), ...style } : undefined,
      },
    }));
  },

  upsertToken: (token) => {
    const id = token.id ?? makeId('tok');
    const finalToken: DesignToken = { ...token, id };
    set(
      produce((state: EditorState) => {
        const idx = state.project.tokens.findIndex((t) => t.id === id || t.name === token.name);
        if (idx >= 0) {
          state.project.tokens[idx] = { ...state.project.tokens[idx], ...token };
        } else {
          state.project.tokens.push(finalToken);
        }
      })
    );
    return finalToken;
  },

  deleteToken: (tokenId) =>
    set(
      produce((state: EditorState) => {
        state.project.tokens = state.project.tokens.filter((t) => t.id !== tokenId);
      })
    ),
}));
