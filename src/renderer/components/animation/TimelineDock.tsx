import React, { useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Layers,
  Music,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { EasingName, NodeKeyframe } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';
import { getActiveShotAtFrame } from '../../engine/brushAndStoryEngine';

export const TimelineDock: React.FC = React.memo(() => {
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  if (workspaceMode !== 'animation') return null;
  return <TimelineDockInner />;
});

function renderMiniCurvePath(easing: string): string {
  if (easing === 'hold') return 'M 2 22 L 38 22 L 38 4';
  if (easing === 'in') return 'M 2 22 C 24 22, 34 14, 38 4';
  if (easing === 'out' || easing === 'ease-out') return 'M 2 22 C 6 10, 16 4, 38 4';
  if (easing === 'in-out' || easing === 'ease-in-out') return 'M 2 22 C 18 22, 22 4, 38 4';
  if (easing === 'back') return 'M 2 22 C 14 26, 24 -2, 38 4';
  if (easing === 'elastic' || easing === 'spring') return 'M 2 22 C 12 22, 16 0, 24 6 S 32 3, 38 4';
  if (easing.startsWith('cubic-bezier(')) {
    const nums = easing
      .slice(13, -1)
      .split(',')
      .map((s) => parseFloat(s.trim()));
    if (nums.length === 4 && nums.every(Number.isFinite)) {
      const x1 = 2 + nums[0] * 36;
      const y1 = 22 - nums[1] * 18;
      const x2 = 2 + nums[2] * 36;
      const y2 = 22 - nums[3] * 18;
      return `M 2 22 C ${x1.toFixed(1)} ${y1.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}, 38 4`;
    }
  }
  return 'M 2 22 L 38 4';
}

const MAX_VISIBLE_COLS = 180;

const TimelineDockInner: React.FC = () => {
  const locale = useEditorStore((s) => s.locale);
  const activePage = useEditorStore(
    (s) => s.project.pages.find((p) => p.id === s.project.activePageId) ?? s.project.pages[0]
  );
  const nodes = useEditorStore((s) => s.project.nodes);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const isPlayingAnimation = useEditorStore((s) => s.isPlayingAnimation);
  const setIsPlayingAnimation = useEditorStore((s) => s.setIsPlayingAnimation);
  const setCurrentFrame = useEditorStore((s) => s.setCurrentFrame);
  const updateTimelineConfig = useEditorStore((s) => s.updateTimelineConfig);
  const updateOnionSkin = useEditorStore((s) => s.updateOnionSkin);
  const addCelLayer = useEditorStore((s) => s.addCelLayer);
  const selectCelLayer = useEditorStore((s) => s.selectCelLayer);
  const updateCelLayer = useEditorStore((s) => s.updateCelLayer);
  const clearCelFrame = useEditorStore((s) => s.clearCelFrame);
  const duplicateCelToNextFrame = useEditorStore((s) => s.duplicateCelToNextFrame);
  const upsertCameraKeyframe = useEditorStore((s) => s.upsertCameraKeyframe);
  const upsertNodeKeyframe = useEditorStore((s) => s.upsertNodeKeyframe);
  const deleteKeyframes = useEditorStore((s) => s.deleteKeyframes);
  const upsertStoryShot = useEditorStore((s) => s.upsertStoryShot);
  const t = translations[locale];

  const [selectedKf, setSelectedKf] = useState<{ nodeId: string; frame: number } | null>(null);
  const [dragKf, setDragKf] = useState<{ nodeId: string; fromFrame: number } | null>(null);
  const [customBezier, setCustomBezier] = useState('0.25, 0.1, 0.25, 1.0');

  const tl = activePage?.timeline;
  if (!tl) return null;

  const activeShot = getActiveShotAtFrame(tl, tl.currentFrame);

  // Windowed frame range so 3600+ frame timelines stay ultra-responsive
  const windowStart =
    tl.totalFrames <= MAX_VISIBLE_COLS
      ? 0
      : Math.max(0, Math.min(tl.totalFrames - MAX_VISIBLE_COLS, tl.currentFrame - Math.floor(MAX_VISIBLE_COLS / 2)));
  const visibleCount = Math.min(MAX_VISIBLE_COLS, tl.totalFrames - windowStart);
  const frameIndices = Array.from({ length: visibleCount }, (_, i) => windowStart + i);

  const animatedNodeIds = Object.keys(tl.nodeKeyframes ?? {});
  const audioTracks = tl.audioTracks ?? [];

  const activeKfObj: NodeKeyframe | undefined = selectedKf
    ? (tl.nodeKeyframes[selectedKf.nodeId] ?? []).find((k) => k.frame === selectedKf.frame)
    : undefined;

  const handleAddSelectedNodeKeyframe = () => {
    const targetId = selectedIds[0];
    if (!targetId || !nodes[targetId]) return;
    const n = nodes[targetId];
    upsertNodeKeyframe(targetId, {
      frame: tl.currentFrame,
      x: n.x,
      y: n.y,
      scaleX: n.scaleX ?? 1,
      scaleY: n.scaleY ?? 1,
      rotation: n.rotation,
      opacity: n.opacity,
      easing: 'in-out',
    });
    setSelectedKf({ nodeId: targetId, frame: tl.currentFrame });
  };

  const moveKeyframeToFrame = (nodeId: string, fromFrame: number, toFrame: number) => {
    if (fromFrame === toFrame) return;
    const track = tl.nodeKeyframes[nodeId] ?? [];
    const src = track.find((k) => k.frame === fromFrame);
    if (!src) return;
    deleteKeyframes({ nodeIds: [nodeId], frames: [fromFrame] });
    upsertNodeKeyframe(nodeId, { ...src, frame: toFrame });
    setSelectedKf({ nodeId, frame: toFrame });
  };

  return (
    <div className="timeline-dock">
      {/* Top Transport, Keyframe Curve Editor & Onion Skin Bar */}
      <div className="timeline-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="icon-btn"
            onClick={() => setCurrentFrame(Math.max(0, tl.currentFrame - 1))}
            title="Önceki Kare (,)"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className={`action-pill ${isPlayingAnimation ? 'emerald' : 'primary'}`}
            style={{ height: 28 }}
            onClick={() => setIsPlayingAnimation(!isPlayingAnimation)}
          >
            {isPlayingAnimation ? <Pause size={13} /> : <Play size={13} />}
            {isPlayingAnimation ? 'Durdur' : `Oynat (${tl.currentFrame + 1}/${tl.totalFrames})`}
          </button>
          <button
            className="icon-btn"
            onClick={() => setCurrentFrame(Math.min(tl.totalFrames - 1, tl.currentFrame + 1))}
            title="Sonraki Kare (.)"
          >
            <ChevronRight size={15} />
          </button>

          <select
            value={tl.fps}
            onChange={(e) => updateTimelineConfig({ fps: Number(e.target.value) })}
            style={{ width: 80, height: 26 }}
          >
            <option value={8}>8 FPS</option>
            <option value={12}>12 FPS</option>
            <option value={24}>24 FPS</option>
            <option value={30}>30 FPS</option>
            <option value={60}>60 FPS</option>
          </select>

          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#94a3b8' }}>
            Kare:
            <input
              type="number"
              min={2}
              max={14400}
              value={tl.totalFrames}
              onChange={(e) => updateTimelineConfig({ totalFrames: Math.min(14400, Math.max(2, Number(e.target.value))) })}
              style={{ width: 66, height: 25 }}
            />
          </label>
        </div>

        {/* Cel + Node Keyframe + Camera Keyframe Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            className={`action-pill ${tl.onionSkin.enabled ? 'emerald' : ''}`}
            style={{ height: 27, fontSize: 11 }}
            onClick={() => updateOnionSkin({ enabled: !tl.onionSkin.enabled })}
          >
            <Layers size={13} /> {t.onionSkin}
          </button>

          <button
            className="action-pill"
            style={{ height: 27, fontSize: 11 }}
            onClick={handleAddSelectedNodeKeyframe}
            disabled={!selectedIds[0]}
            title="Seçili düğüme mevcut karede anahtar kare ekler"
          >
            <Diamond size={12} color="#34d399" /> {t.keyframeSelected}
          </button>

          <button
            className="action-pill"
            style={{ height: 27, fontSize: 11 }}
            onClick={() => duplicateCelToNextFrame()}
          >
            <CopyPlus size={13} color="#38bdf8" /> {t.duplicateCel}
          </button>

          <button
            className="action-pill"
            style={{ height: 27, fontSize: 11 }}
            onClick={() => clearCelFrame()}
          >
            <Trash2 size={13} color="#ef4444" /> {t.clearCel}
          </button>

          <button
            className="action-pill"
            style={{ height: 27, fontSize: 11 }}
            onClick={() =>
              upsertCameraKeyframe({
                frame: tl.currentFrame,
                x: 0,
                y: 0,
                zoom: 1.08,
                rotation: 0,
                shake: 0,
                easing: 'ease-in-out',
              })
            }
          >
            <Camera size={13} color="#fbbf24" /> {t.cameraKeyframe}
          </button>
        </div>

        {/* Inline Keyframe Curve Editor OR Story Shot Subtitle Editor */}
        {selectedKf && activeKfObj ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: '#0d1526',
              padding: '2px 8px',
              borderRadius: 6,
              border: '1px solid #334155',
            }}
          >
            <svg width={40} height={24} style={{ background: '#070b14', borderRadius: 4 }}>
              <path d={renderMiniCurvePath(activeKfObj.easing ?? 'linear')} stroke="#34d399" strokeWidth={2} fill="none" />
            </svg>
            <span style={{ fontSize: 10, color: '#cbd5e1', fontWeight: 700 }}>
              {nodes[selectedKf.nodeId]?.name ?? selectedKf.nodeId} @F{selectedKf.frame + 1}
            </span>
            <select
              value={
                activeKfObj.easing?.startsWith('cubic-bezier(')
                  ? 'cubic-bezier'
                  : (activeKfObj.easing ?? 'linear')
              }
              onChange={(e) => {
                const val = e.target.value;
                const nextEasing: EasingName =
                  val === 'cubic-bezier' ? (`cubic-bezier(${customBezier})` as EasingName) : (val as EasingName);
                upsertNodeKeyframe(selectedKf.nodeId, { ...activeKfObj, easing: nextEasing });
              }}
              style={{ width: 108, height: 24, fontSize: 11 }}
            >
              <option value="linear">Linear</option>
              <option value="in">Ease In</option>
              <option value="out">Ease Out</option>
              <option value="in-out">Ease In-Out</option>
              <option value="back">Back Overshoot</option>
              <option value="elastic">Elastic</option>
              <option value="hold">Hold (Step)</option>
              <option value="cubic-bezier">Cubic-Bezier</option>
            </select>
            {activeKfObj.easing?.startsWith('cubic-bezier(') && (
              <input
                value={customBezier}
                onChange={(e) => {
                  setCustomBezier(e.target.value);
                  upsertNodeKeyframe(selectedKf.nodeId, {
                    ...activeKfObj,
                    easing: `cubic-bezier(${e.target.value})` as EasingName,
                  });
                }}
                style={{ width: 115, height: 24, fontSize: 10 }}
                title="x1, y1, x2, y2"
              />
            )}
            <button
              className="action-pill"
              style={{ height: 24, fontSize: 10, padding: '0 6px' }}
              title={t.copyKeyframe}
              onClick={() => {
                const targetF = Math.min(tl.totalFrames - 1, selectedKf.frame + 4);
                upsertNodeKeyframe(selectedKf.nodeId, { ...activeKfObj, frame: targetF });
                setSelectedKf({ nodeId: selectedKf.nodeId, frame: targetF });
              }}
            >
              <CopyPlus size={11} /> +4f
            </button>
            <button
              className="icon-btn"
              style={{ height: 24 }}
              title="Anahtar kareyi sil"
              onClick={() => {
                deleteKeyframes({ nodeIds: [selectedKf.nodeId], frames: [selectedKf.frame] });
                setSelectedKf(null);
              }}
            >
              <Trash2 size={12} color="#ef4444" />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 260 }}>
            <Film size={14} color="#a78bfa" />
            <input
              placeholder="Konuşan (KAEL)"
              value={activeShot?.speaker ?? ''}
              onChange={(e) =>
                upsertStoryShot({
                  id: activeShot?.id,
                  name: activeShot?.name ?? `Shot @${tl.currentFrame}`,
                  startFrame: activeShot?.startFrame ?? tl.currentFrame,
                  endFrame: activeShot?.endFrame ?? Math.min(tl.totalFrames - 1, tl.currentFrame + 5),
                  speaker: e.target.value,
                  subtitle: activeShot?.subtitle ?? '',
                })
              }
              style={{ width: 92, height: 26 }}
            />
            <input
              placeholder="Bu karedeki hikaye altyazısı / diyalog..."
              value={activeShot?.subtitle ?? ''}
              onChange={(e) =>
                upsertStoryShot({
                  id: activeShot?.id,
                  name: activeShot?.name ?? `Shot @${tl.currentFrame}`,
                  startFrame: activeShot?.startFrame ?? tl.currentFrame,
                  endFrame: activeShot?.endFrame ?? Math.min(tl.totalFrames - 1, tl.currentFrame + 5),
                  speaker: activeShot?.speaker ?? 'HERO',
                  subtitle: e.target.value,
                })
              }
              style={{ flex: 1, height: 26 }}
            />
          </div>
        )}
      </div>

      {/* Track Matrix (Cel Layers + Per-Node Keyframe Rows + Audio Waveform Row) */}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '240px 1fr', overflow: 'hidden' }}>
        {/* Left Track Headers */}
        <div style={{ borderRight: '1px solid var(--border-subtle)', padding: 8, overflowY: 'auto', background: 'var(--bg-toolbar)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>
              {t.celLayers}
            </span>
            <button
              className="icon-btn"
              style={{ height: 20, fontSize: 11 }}
              onClick={() => addCelLayer(`0${tl.celLayers.length + 1} • Çizgi Katmanı`)}
            >
              <Plus size={12} />
            </button>
          </div>

          {tl.celLayers.map((layer) => {
            const isSel = layer.id === tl.activeCelLayerId;
            return (
              <div
                key={layer.id}
                className={`layer-row ${isSel ? 'selected' : ''}`}
                style={{ height: 28, marginBottom: 4 }}
                onClick={() => selectCelLayer(layer.id)}
              >
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {layer.name}
                </span>
                <span
                  title="Hold Previous Cel"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateCelLayer(layer.id, { holdPreviousCel: !layer.holdPreviousCel });
                  }}
                  style={{
                    fontSize: 9,
                    padding: '1px 4px',
                    borderRadius: 4,
                    background: layer.holdPreviousCel ? 'rgba(56,189,248,0.25)' : 'rgba(148,163,184,0.12)',
                    color: layer.holdPreviousCel ? '#38bdf8' : '#64748b',
                  }}
                >
                  HOLD
                </span>
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    updateCelLayer(layer.id, { visible: !layer.visible });
                  }}
                >
                  {layer.visible ? <Eye size={12} /> : <EyeOff size={12} color="#64748b" />}
                </span>
              </div>
            );
          })}

          {/* Animated Node Rows */}
          {animatedNodeIds.length > 0 && (
            <>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#34d399', textTransform: 'uppercase', margin: '8px 0 4px' }}>
                {t.nodeTracks} ({animatedNodeIds.length})
              </div>
              {animatedNodeIds.map((nid) => {
                const n = nodes[nid];
                const isNodeSel = selectedIds.includes(nid);
                return (
                  <div
                    key={nid}
                    className={`layer-row ${isNodeSel ? 'selected' : ''}`}
                    style={{ height: 26, marginBottom: 4, fontSize: 11 }}
                    onClick={() => setSelectedIds([nid])}
                  >
                    <Diamond size={10} color="#34d399" />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {n?.name ?? nid}
                    </span>
                    <span style={{ fontSize: 9, color: '#64748b' }}>{tl.nodeKeyframes[nid]?.length ?? 0} kf</span>
                  </div>
                );
              })}
            </>
          )}

          {/* Audio Track Headers */}
          {audioTracks.length > 0 && (
            <>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#f59e0b', textTransform: 'uppercase', margin: '8px 0 4px' }}>
                {t.audioTracks}
              </div>
              {audioTracks.map((aud) => (
                <div
                  key={aud.id}
                  className="layer-row"
                  style={{ height: 30, marginBottom: 4, fontSize: 11, color: '#fde68a' }}
                >
                  <Music size={11} color="#f59e0b" />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {aud.name}
                  </span>
                  <span style={{ fontSize: 9, color: '#94a3b8' }}>{Math.round(aud.volume * 100)}%</span>
                </div>
              ))}
            </>
          )}
        </div>

        {/* Right Scrollable Frame Matrix */}
        <div style={{ overflowX: 'auto', overflowY: 'auto', padding: '8px 12px' }}>
          {/* Frame Ruler Row */}
          <div style={{ display: 'flex', gap: 3, marginBottom: 6 }}>
            {frameIndices.map((f) => {
              const isCur = f === tl.currentFrame;
              const hasCam = tl.cameraKeyframes.some((k) => k.frame === f);
              return (
                <div
                  key={f}
                  onClick={() => setCurrentFrame(f)}
                  style={{
                    minWidth: 28,
                    height: 22,
                    borderRadius: 5,
                    background: isCur ? 'var(--accent-crimson)' : 'var(--bg-surface)',
                    border: hasCam
                      ? '1px solid #fbbf24'
                      : isCur
                        ? '1px solid #fb7185'
                        : '1px solid var(--border-subtle)',
                    boxShadow: isCur ? '0 0 10px rgba(239, 35, 60, 0.45)' : 'none',
                    color: isCur ? '#ffffff' : 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {f + 1}
                </div>
              );
            })}
          </div>

          {/* Cel Rows */}
          {tl.celLayers.map((layer) => (
            <div key={layer.id} style={{ display: 'flex', gap: 3, marginBottom: 4 }}>
              {frameIndices.map((f) => {
                const strokes = layer.frames[f];
                const hasDrawing = Boolean(strokes && strokes.length > 0);
                const isCur = f === tl.currentFrame && layer.id === tl.activeCelLayerId;
                return (
                  <div
                    key={f}
                    onClick={() => {
                      selectCelLayer(layer.id);
                      setCurrentFrame(f);
                    }}
                    style={{
                      minWidth: 28,
                      height: 28,
                      borderRadius: 5,
                      background: isCur
                        ? 'rgba(29, 183, 245, 0.24)'
                        : hasDrawing
                          ? 'rgba(99, 102, 241, 0.22)'
                          : 'var(--bg-input)',
                      border: isCur ? '1.5px solid var(--accent)' : '1px solid var(--border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    {hasDrawing && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: isCur ? '#ffffff' : '#38bdf8',
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          {/* Per-Node Keyframe Diamond Rows (Draggable + Clickable for Curve Editor!) */}
          {animatedNodeIds.length > 0 && <div style={{ height: 14 }} />}
          {animatedNodeIds.map((nid) => {
            const track = tl.nodeKeyframes[nid] ?? [];
            const kfByFrame = new Map<number, NodeKeyframe>();
            for (const k of track) kfByFrame.set(k.frame, k);

            return (
              <div key={nid} style={{ display: 'flex', gap: 3, marginBottom: 4 }}>
                {frameIndices.map((f) => {
                  const kf = kfByFrame.get(f);
                  const isKfSel = selectedKf?.nodeId === nid && selectedKf?.frame === f;
                  return (
                    <div
                      key={f}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragKf && dragKf.nodeId === nid) {
                          moveKeyframeToFrame(nid, dragKf.fromFrame, f);
                          setDragKf(null);
                        }
                      }}
                      onClick={() => {
                        setCurrentFrame(f);
                        if (kf) setSelectedKf({ nodeId: nid, frame: f });
                      }}
                      style={{
                        minWidth: 28,
                        height: 26,
                        borderRadius: 4,
                        background: isKfSel
                          ? 'rgba(52, 211, 153, 0.28)'
                          : kf
                            ? 'rgba(16, 185, 129, 0.14)'
                            : 'var(--bg-input)',
                        border: isKfSel ? '1.5px solid #34d399' : '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: kf ? 'grab' : 'pointer',
                      }}
                    >
                      {kf && (
                        <span
                          draggable
                          onDragStart={() => setDragKf({ nodeId: nid, fromFrame: f })}
                          title={`F#${f + 1} • ${kf.easing ?? 'linear'} (Sürükleyerek taşı)`}
                          style={{
                            width: 9,
                            height: 9,
                            transform: 'rotate(45deg)',
                            background: kf.easing === 'hold' ? '#f59e0b' : isKfSel ? '#ffffff' : '#34d399',
                            display: 'inline-block',
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}

          {/* Audio Waveform Rows */}
          {audioTracks.length > 0 && <div style={{ height: 14 }} />}
          {audioTracks.map((aud) => {
            const peaks = aud.waveformPeaks ?? [];
            const dur = Math.max(1, aud.durationFrames ?? tl.totalFrames);
            return (
              <div key={aud.id} style={{ display: 'flex', gap: 3, marginBottom: 4 }}>
                {frameIndices.map((f) => {
                  const rel = f - aud.startFrame;
                  const inClip = rel >= 0 && rel < dur;
                  const peakIdx =
                    inClip && peaks.length > 0 ? Math.min(peaks.length - 1, Math.floor((rel / dur) * peaks.length)) : -1;
                  const amp = peakIdx >= 0 ? Math.max(0.08, peaks[peakIdx]) : inClip ? 0.35 : 0;
                  return (
                    <div
                      key={f}
                      onClick={() => setCurrentFrame(f)}
                      style={{
                        minWidth: 28,
                        height: 30,
                        borderRadius: 4,
                        background: inClip ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-input)',
                        border: inClip ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid var(--border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {inClip && (
                        <div
                          style={{
                            width: 14,
                            height: Math.max(3, Math.round(amp * 24)),
                            borderRadius: 2,
                            background: 'linear-gradient(180deg, #fbbf24, #d97706)',
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
