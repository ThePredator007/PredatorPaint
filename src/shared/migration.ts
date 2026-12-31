import { PredatorProject, SceneNode } from './types/scene';

export const CURRENT_PROJECT_VERSION = '3.0.0' as const;

/**
 * Migrates v1.0.0 and v2.0.0 .ppaint project objects cleanly to v3.0.0 without losing any nodes,
 * strokes, cel layers, shots, or keyframes.
 */
export function migrateProjectToV3(raw: any): PredatorProject {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .ppaint project data');
  }

  const migratedNodes: Record<string, SceneNode> = {};
  for (const [id, n] of Object.entries((raw.nodes ?? {}) as Record<string, any>)) {
    if (!n || typeof n !== 'object') continue;
    migratedNodes[id] = {
      id: n.id ?? id,
      name: n.name ?? id,
      type: n.type ?? 'rectangle',
      parentId: n.parentId ?? null,
      childIds: Array.isArray(n.childIds) ? [...n.childIds] : [],
      visible: n.visible ?? true,
      locked: n.locked ?? false,
      clipContent: n.clipContent ?? n.type === 'frame',
      x: Number.isFinite(n.x) ? n.x : 0,
      y: Number.isFinite(n.y) ? n.y : 0,
      width: Number.isFinite(n.width) ? Math.max(1, n.width) : 100,
      height: Number.isFinite(n.height) ? Math.max(1, n.height) : 100,
      rotation: Number.isFinite(n.rotation) ? n.rotation : 0,
      pivotX: Number.isFinite(n.pivotX) ? n.pivotX : 0.5,
      pivotY: Number.isFinite(n.pivotY) ? n.pivotY : 0.5,
      scaleX: Number.isFinite(n.scaleX) ? n.scaleX : 1,
      scaleY: Number.isFinite(n.scaleY) ? n.scaleY : 1,
      skewX: Number.isFinite(n.skewX) ? n.skewX : 0,
      skewY: Number.isFinite(n.skewY) ? n.skewY : 0,
      sizingHorizontal: n.sizingHorizontal ?? 'fixed',
      sizingVertical: n.sizingVertical ?? 'fixed',
      opacity: Number.isFinite(n.opacity) ? n.opacity : 1,
      blendMode: n.blendMode ?? 'normal',
      cornerRadius: n.cornerRadius ?? 0,
      fills: Array.isArray(n.fills) ? n.fills : [],
      strokes: Array.isArray(n.strokes) ? n.strokes : [],
      effects: Array.isArray(n.effects) ? n.effects : [],
      ...n,
    };
  }

  const pages = Array.isArray(raw.pages) && raw.pages.length > 0
    ? raw.pages.map((pg: any, idx: number) => ({
        id: pg.id ?? `page-${idx + 1}`,
        name: pg.name ?? `Page ${idx + 1}`,
        rootIds: Array.isArray(pg.rootIds) ? pg.rootIds : [],
        background: pg.background ?? '#070a12',
        timeline: pg.timeline
          ? {
              ...pg.timeline,
              fps: pg.timeline.fps ?? 12,
              totalFrames: Math.max(1, pg.timeline.totalFrames ?? 24),
              currentFrame: Math.max(0, pg.timeline.currentFrame ?? 0),
              loop: pg.timeline.loop ?? true,
              stageWidth: pg.timeline.stageWidth ?? 1280,
              stageHeight: pg.timeline.stageHeight ?? 720,
              activeCelLayerId: pg.timeline.activeCelLayerId ?? pg.timeline.celLayers?.[0]?.id ?? 'cel-1',
              onionSkin: pg.timeline.onionSkin ?? { enabled: true, prevFrames: 2, nextFrames: 1, opacity: 0.3 },
              celLayers: Array.isArray(pg.timeline.celLayers) ? pg.timeline.celLayers : [],
              cameraKeyframes: Array.isArray(pg.timeline.cameraKeyframes) ? pg.timeline.cameraKeyframes : [],
              nodeKeyframes: pg.timeline.nodeKeyframes ?? {},
              ikConstraints: Array.isArray(pg.timeline.ikConstraints) ? pg.timeline.ikConstraints : [],
              shots: Array.isArray(pg.timeline.shots) ? pg.timeline.shots : [],
              audioTracks: Array.isArray(pg.timeline.audioTracks) ? pg.timeline.audioTracks : [],
            }
          : undefined,
        reference: pg.reference,
      }))
    : [{ id: 'page-1', name: '01 • Main', rootIds: [], background: '#070a12' }];

  return {
    version: CURRENT_PROJECT_VERSION,
    revision: Number.isFinite(raw.revision) ? raw.revision : 1,
    name: raw.name ?? 'Migrated Project',
    filePath: raw.filePath,
    activePageId: pages.some((p: any) => p.id === raw.activePageId) ? raw.activePageId : pages[0].id,
    pages,
    nodes: migratedNodes,
    tokens: Array.isArray(raw.tokens) ? raw.tokens : [],
    fonts: Array.isArray(raw.fonts) ? raw.fonts : [],
    assets: raw.assets && typeof raw.assets === 'object' ? raw.assets : undefined,
    subtitleStyle: raw.subtitleStyle && typeof raw.subtitleStyle === 'object' ? raw.subtitleStyle : undefined,
    sequence: Array.isArray(raw.sequence) ? raw.sequence : undefined,
    artStyle: raw.artStyle,
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
}
