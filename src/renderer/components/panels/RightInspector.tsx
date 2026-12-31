import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Flame, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import {
  EmitterPresetName,
  FillLayer,
  InteractionStateName,
  LayerEffect,
  SceneNode,
  StrokeLayer,
  UiFxKind,
} from '@shared/types/scene';
import { makeId, useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';
import { PixelStudioPanel } from './PixelStudioPanel';
import { VfxStudioPanel } from './VfxStudioPanel';
import { PredatorLogo } from '../brand/PredatorLogo';
import { EMITTER_PRESET_LIST, getEmitterPresetConfig } from '../../engine/emitterPresets';
import { runUiFx } from '../../bridge/uiFxCommands';
import { REVEAL_WAYS, TRANSITION_WAYS } from '../../engine/uiFx';

export const RightInspector: React.FC = React.memo(() => {
  const locale = useEditorStore((s) => s.locale);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const primaryId = useEditorStore((s) => s.selectedIds[0]);
  const node = useEditorStore((s) => (s.selectedIds[0] ? s.project.nodes[s.selectedIds[0]] : undefined));
  const activePage = useEditorStore(
    (s) => s.project.pages.find((p) => p.id === s.project.activePageId) ?? s.project.pages[0]
  );
  const allNodes = useEditorStore((s) => s.project.nodes);
  const tokens = useEditorStore((s) => s.project.tokens);
  const projectFonts = useEditorStore((s) => s.project.fonts ?? []);
  const activeEditState = useEditorStore((s) => s.activeEditState);
  const setActiveEditState = useEditorStore((s) => s.setActiveEditState);
  const updateNode = useEditorStore((s) => s.updateNode);
  const deleteNodes = useEditorStore((s) => s.deleteNodes);
  const duplicateNodes = useEditorStore((s) => s.duplicateNodes);
  const reorderNode = useEditorStore((s) => s.reorderNode);
  const setWorkspaceMode = useEditorStore((s) => s.setWorkspaceMode);
  const setIsPlayingAnimation = useEditorStore((s) => s.setIsPlayingAnimation);
  const ensureTimeline = useEditorStore((s) => s.ensureTimeline);
  const [uiFxMsg, setUiFxMsg] = useState<string>('');
  const [selectedUiFxKind, setSelectedUiFxKind] = useState<UiFxKind>('shine');
  const t = translations[locale];

  const rootFrames = (activePage?.rootIds ?? [])
    .map((id) => allNodes[id])
    .filter((n): n is SceneNode => Boolean(n && n.type === 'frame'));

  if (workspaceMode === 'vfx') {
    return (
      <aside className="side-panel right">
        {node && (
          <div className="panel-section">
            <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 6 }}>
              <input
                value={node.name}
                onChange={(e) => updateNode(node.id, { name: e.target.value })}
                style={{ flex: 1, fontWeight: 700 }}
              />
              <button className="icon-btn" title={t.duplicateLayer} onClick={() => duplicateNodes([node.id])}>
                <Copy size={13} />
              </button>
              <button className="icon-btn" title={t.deleteLayer} onClick={() => deleteNodes([node.id])}>
                <Trash2 size={13} color="#ef233c" />
              </button>
            </div>
            <div className="prop-grid-4">
              <label className="num-field"><span className="num-field-axis">X</span><input type="number" value={node.x} onChange={(e) => updateNode(node.id, { x: Number(e.target.value) })} /></label>
              <label className="num-field"><span className="num-field-axis">Y</span><input type="number" value={node.y} onChange={(e) => updateNode(node.id, { y: Number(e.target.value) })} /></label>
              <label className="num-field"><span className="num-field-axis">W</span><input type="number" value={node.width} onChange={(e) => updateNode(node.id, { width: Math.max(1, Number(e.target.value)) })} /></label>
              <label className="num-field"><span className="num-field-axis">H</span><input type="number" value={node.height} onChange={(e) => updateNode(node.id, { height: Math.max(1, Number(e.target.value)) })} /></label>
            </div>
          </div>
        )}
        <VfxStudioPanel node={node} />
      </aside>
    );
  }

  if (workspaceMode === 'pixel' || node?.type === 'pixel-sprite') {
    return (
      <aside className="side-panel right">
        <PixelStudioPanel node={node} />
      </aside>
    );
  }

  if (!node || !primaryId) {
    const isTr = locale === 'tr';
    return (
      <aside className="side-panel right">
        <div className="empty-inspector">
          <PredatorLogo variant="mark" size={56} />
          <div className="empty-inspector-hint">{t.noSelection}</div>
          <button
            className="action-pill primary"
            style={{ marginBottom: 10 }}
            onClick={() => setWorkspaceMode('vfx')}
          >
            <Flame size={13} /> {isTr ? 'VFX & Efekt Stüdyosunu Aç' : 'Open VFX & Effect Studio'}
          </button>
          <div className="shortcut-card">
            <div className="shortcut-row">
              <span>{isTr ? 'Seçim / Taşıma' : 'Select / Move'}</span>
              <span className="kbd">V</span>
            </div>
            <div className="shortcut-row">
              <span>{isTr ? 'Yeni Frame / Ekran' : 'New Frame / Screen'}</span>
              <span className="kbd">F</span>
            </div>
            <div className="shortcut-row">
              <span>{isTr ? 'Parçacık Yayıcı (Emitter)' : 'Particle Emitter'}</span>
              <span className="kbd">K</span>
            </div>
            <div className="shortcut-row">
              <span>{isTr ? 'Mürekkep Fırçası' : 'Ink Brush'}</span>
              <span className="kbd">B</span>
            </div>
            <div className="shortcut-row">
              <span>{isTr ? 'Tuvali Kaydır' : 'Pan Canvas'}</span>
              <span className="kbd">Space</span>
            </div>
            <div className="shortcut-row">
              <span>{isTr ? 'Geri Al / Çoğalt' : 'Undo / Duplicate'}</span>
              <span className="kbd">Ctrl+Z / D</span>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const stateOverride = activeEditState !== 'default' ? node.states?.[activeEditState] : undefined;

  return (
    <aside className="side-panel right">
      {/* Node Name & Quick Actions */}
      <div className="panel-section">
        <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 7 }}>
          <input
            value={node.name}
            onChange={(e) => updateNode(node.id, { name: e.target.value })}
            style={{ flex: 1, fontWeight: 700 }}
          />
          <button
            className="icon-btn"
            title="Move Up"
            onClick={() => reorderNode(node.id, 'up')}
          >
            <ArrowUp size={13} />
          </button>
          <button
            className="icon-btn"
            title="Move Down"
            onClick={() => reorderNode(node.id, 'down')}
          >
            <ArrowDown size={13} />
          </button>
          <button
            className="icon-btn"
            title={t.duplicateLayer}
            onClick={() => duplicateNodes([node.id])}
          >
            <Copy size={13} />
          </button>
          <button
            className="icon-btn"
            title={t.deleteLayer}
            onClick={() => deleteNodes([node.id])}
          >
            <Trash2 size={13} color="#ef233c" />
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 10, color: 'var(--text-dim)' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            ID: <code>{node.id}</code>
          </span>
          <span className="node-type-badge">{node.type.toUpperCase()}</span>
        </div>
      </div>

      {/* Transform & Sizing */}
      <div className="panel-section">
        <div className="section-header">
          <span>{t.transform}</span>
        </div>
        <div className="prop-grid-4" style={{ marginBottom: 8 }}>
          <label className="num-field" title="X">
            <span className="num-field-axis">X</span>
            <input
              type="number"
              value={node.x}
              onChange={(e) => updateNode(node.id, { x: Number(e.target.value) })}
            />
          </label>
          <label className="num-field" title="Y">
            <span className="num-field-axis">Y</span>
            <input
              type="number"
              value={node.y}
              onChange={(e) => updateNode(node.id, { y: Number(e.target.value) })}
            />
          </label>
          <label className="num-field" title="W">
            <span className="num-field-axis">W</span>
            <input
              type="number"
              value={node.width}
              onChange={(e) => updateNode(node.id, { width: Math.max(1, Number(e.target.value)) })}
            />
          </label>
          <label className="num-field" title="H">
            <span className="num-field-axis">H</span>
            <input
              type="number"
              value={node.height}
              onChange={(e) => updateNode(node.id, { height: Math.max(1, Number(e.target.value)) })}
            />
          </label>
        </div>

        <div className="prop-grid-2" style={{ marginBottom: 8 }}>
          <label className="field-label">
            {t.sizingH}
            <select
              value={node.sizingHorizontal}
              onChange={(e) =>
                updateNode(node.id, { sizingHorizontal: e.target.value as SceneNode['sizingHorizontal'] })
              }
            >
              <option value="fixed">Fixed</option>
              <option value="hug">Hug Contents</option>
              <option value="fill">Fill Container</option>
            </select>
          </label>
          <label className="field-label">
            {t.sizingV}
            <select
              value={node.sizingVertical}
              onChange={(e) =>
                updateNode(node.id, { sizingVertical: e.target.value as SceneNode['sizingVertical'] })
              }
            >
              <option value="fixed">Fixed</option>
              <option value="hug">Hug Contents</option>
              <option value="fill">Fill Container</option>
            </select>
          </label>
        </div>

        <div className="prop-grid-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          <label className="field-label">
            {t.cornerRadius}
            <input
              type="number"
              value={Array.isArray(node.cornerRadius) ? node.cornerRadius[0] : node.cornerRadius}
              onChange={(e) => updateNode(node.id, { cornerRadius: Math.max(0, Number(e.target.value)) })}
            />
          </label>
          <label className="field-label">
            Rot (°)
            <input
              type="number"
              value={node.rotation}
              onChange={(e) => updateNode(node.id, { rotation: Number(e.target.value) })}
            />
          </label>
          <label className="field-label">
            {t.opacity}
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={node.opacity}
              onChange={(e) =>
                updateNode(node.id, { opacity: Math.min(1, Math.max(0, Number(e.target.value))) })
              }
            />
          </label>
        </div>

        <div className="prop-grid-3" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 6, marginTop: 8 }}>
          <label className="field-label">
            {locale === 'tr' ? 'Karışım (Blend)' : 'Blend Mode'}
            <select
              value={node.blendMode ?? 'normal'}
              onChange={(e) => updateNode(node.id, { blendMode: e.target.value as SceneNode['blendMode'] })}
            >
              <option value="normal">Normal</option>
              <option value="screen">Screen (Glow)</option>
              <option value="plus-lighter">Additive (HDR)</option>
              <option value="multiply">Multiply</option>
              <option value="overlay">Overlay</option>
            </select>
          </label>
          <label className="field-label">
            Pivot X (0..1)
            <input
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={node.pivotX ?? 0.5}
              onChange={(e) => updateNode(node.id, { pivotX: Math.min(1, Math.max(0, Number(e.target.value))) })}
            />
          </label>
          <label className="field-label">
            Pivot Y (0..1)
            <input
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={node.pivotY ?? 0.5}
              onChange={(e) => updateNode(node.id, { pivotY: Math.min(1, Math.max(0, Number(e.target.value))) })}
            />
          </label>
        </div>

        {(node.type === 'polygon' || node.type === 'star') && (
          <div className="prop-grid-2" style={{ marginTop: 8 }}>
            <label className="field-label">
              Sides / Points
              <input
                type="number"
                min={3}
                max={24}
                value={node.polygonSides ?? 6}
                onChange={(e) => updateNode(node.id, { polygonSides: Math.max(3, Number(e.target.value)) })}
              />
            </label>
            {node.type === 'star' && (
              <label className="field-label">
                Inner Ratio
                <input
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={0.95}
                  value={node.starInnerRadius ?? 0.45}
                  onChange={(e) => updateNode(node.id, { starInnerRadius: Number(e.target.value) })}
                />
              </label>
            )}
          </div>
        )}

        {node.type === 'path' && (
          <label className="field-label" style={{ marginTop: 8 }}>
            SVG Path (d)
            <textarea
              rows={2}
              value={node.svgPath ?? ''}
              onChange={(e) => updateNode(node.id, { svgPath: e.target.value, points: undefined })}
            />
          </label>
        )}
      </div>

      {/* Typography & Speech Bubble Content Section */}
      {(node.type === 'text' || node.type === 'speech-bubble') && node.text && (
        <div className="panel-section">
          <div className="section-header">
            <span>{node.type === 'speech-bubble' ? 'Konuşma Balonu & Diyalog' : t.typography}</span>
          </div>
          {node.type === 'speech-bubble' && node.speechBubble && (
            <div className="prop-grid-2" style={{ marginBottom: 8 }}>
              <label className="field-label">
                Konuşan (Speaker)
                <input
                  value={node.speechBubble.speaker ?? ''}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (d.speechBubble) d.speechBubble.speaker = e.target.value;
                    })
                  }
                />
              </label>
              <label className="field-label">
                Balon Tipi
                <select
                  value={node.speechBubble.style}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (d.speechBubble)
                        d.speechBubble.style = e.target.value as NonNullable<SceneNode['speechBubble']>['style'];
                    })
                  }
                >
                  <option value="speech">Speech (Normal)</option>
                  <option value="shout">Shout (Patlama)</option>
                  <option value="narration">Narration (Anlatıcı)</option>
                </select>
              </label>
            </div>
          )}
          <textarea
            rows={2}
            value={node.text.content}
            onChange={(e) =>
              updateNode(node.id, (d) => {
                if (d.text) d.text.content = e.target.value;
              })
            }
            style={{ width: '100%', marginBottom: 8 }}
          />
          <div className="prop-grid-2" style={{ marginBottom: 6 }}>
            <label className="field-label">
              Font Family
              <select
                value={node.text.fontFamily}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.fontFamily = e.target.value;
                  })
                }
              >
                <option value="Segoe UI, Inter, sans-serif">Segoe UI / Inter</option>
                <option value="Georgia, serif">Georgia Serif</option>
                <option value="Consolas, monospace">Consolas Mono</option>
                {projectFonts.map((pf) => (
                  <option key={pf.id} value={pf.family}>
                    ★ {pf.family}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Font Token
              <select
                value={node.text.fontTokenRef ?? ''}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.fontTokenRef = e.target.value || undefined;
                  })
                }
              >
                <option value="">{t.none}</option>
                {tokens
                  .filter((tk) => tk.category === 'font')
                  .map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.name} ({tk.value})
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <div className="prop-grid-2" style={{ marginBottom: 6 }}>
            <label className="field-label">
              Font Size
              <input
                type="number"
                value={node.text.fontSize}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.fontSize = Math.max(8, Number(e.target.value));
                  })
                }
              />
            </label>
            <label className="field-label">
              Weight
              <select
                value={node.text.fontWeight}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.fontWeight = Number(e.target.value);
                  })
                }
              >
                <option value={400}>400 Regular</option>
                <option value={600}>600 SemiBold</option>
                <option value={700}>700 Bold</option>
                <option value={800}>800 ExtraBold</option>
                <option value={900}>900 Black</option>
              </select>
            </label>
          </div>
          <div className="prop-grid-2">
            <label className="field-label">
              Letter Spacing
              <input
                type="number"
                step="0.2"
                value={node.text.letterSpacing}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.letterSpacing = Number(e.target.value);
                  })
                }
              />
            </label>
            <label className="field-label">
              Align
              <select
                value={node.text.textAlign}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    if (d.text) d.text.textAlign = e.target.value as 'left' | 'center' | 'right';
                  })
                }
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Auto-Layout Section (Frames & Groups) */}
      {(node.type === 'frame' || node.type === 'group') && (
        <div className="panel-section">
          <div className="section-header">
            <span>{t.autoLayout}</span>
            <input
              type="checkbox"
              checked={Boolean(node.autoLayout?.enabled)}
              onChange={(e) =>
                updateNode(node.id, (d) => {
                  if (!d.autoLayout) {
                    d.autoLayout = {
                      enabled: e.target.checked,
                      direction: 'vertical',
                      gap: 12,
                      padding: { top: 16, right: 16, bottom: 16, left: 16 },
                      justifyContent: 'center',
                      alignItems: 'center',
                    };
                  } else {
                    d.autoLayout.enabled = e.target.checked;
                  }
                })
              }
            />
          </div>
          {node.autoLayout?.enabled && (
            <>
              <div className="prop-grid-2" style={{ marginBottom: 6 }}>
                <label className="field-label">
                  {t.direction}
                  <select
                    value={node.autoLayout.direction}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.autoLayout)
                          d.autoLayout.direction = e.target.value as 'horizontal' | 'vertical' | 'wrap';
                      })
                    }
                  >
                    <option value="horizontal">Horizontal (Row)</option>
                    <option value="vertical">Vertical (Column)</option>
                    <option value="wrap">Grid Wrap</option>
                  </select>
                </label>
                <label className="field-label">
                  {t.gap}
                  <input
                    type="number"
                    value={node.autoLayout.gap}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.autoLayout) d.autoLayout.gap = Math.max(0, Number(e.target.value));
                      })
                    }
                  />
                </label>
              </div>
              <div className="prop-grid-2" style={{ marginBottom: 6 }}>
                <label className="field-label">
                  Justify
                  <select
                    value={node.autoLayout.justifyContent}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.autoLayout)
                          d.autoLayout.justifyContent = e.target.value as NonNullable<
                            SceneNode['autoLayout']
                          >['justifyContent'];
                      })
                    }
                  >
                    <option value="start">Start</option>
                    <option value="center">Center</option>
                    <option value="end">End</option>
                    <option value="space-between">Space Between</option>
                  </select>
                </label>
                <label className="field-label">
                  Align
                  <select
                    value={node.autoLayout.alignItems}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.autoLayout)
                          d.autoLayout.alignItems = e.target.value as NonNullable<
                            SceneNode['autoLayout']
                          >['alignItems'];
                      })
                    }
                  >
                    <option value="start">Start</option>
                    <option value="center">Center</option>
                    <option value="end">End</option>
                    <option value="stretch">Stretch</option>
                  </select>
                </label>
              </div>
              <div className="prop-grid-4">
                {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                  <label key={side} className="field-label">
                    P-{side[0].toUpperCase()}
                    <input
                      type="number"
                      value={node.autoLayout!.padding[side]}
                      onChange={(e) =>
                        updateNode(node.id, (d) => {
                          if (d.autoLayout) d.autoLayout.padding[side] = Math.max(0, Number(e.target.value));
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Multi-Fills Section */}
      <div className="panel-section">
        <div className="section-header">
          <span>{t.fills}</span>
          <button
            className="icon-btn"
            style={{ height: 22 }}
            onClick={() =>
              updateNode(node.id, (d) => {
                const newFill: FillLayer = {
                  id: makeId('fill'),
                  type: 'solid',
                  enabled: true,
                  color: '#38bdf8',
                  opacity: 1,
                };
                d.fills.push(newFill);
              })
            }
          >
            <Plus size={13} />
          </button>
        </div>
        {node.fills.map((fill, idx) => (
          <div
            key={fill.id}
            style={{
              background: 'var(--bg-surface)',
              padding: 7,
              borderRadius: 7,
              marginBottom: 6,
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
              <input
                type="checkbox"
                checked={fill.enabled}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    d.fills[idx].enabled = e.target.checked;
                  })
                }
              />
              <select
                value={fill.type}
                style={{ flex: 1 }}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    const tp = e.target.value as FillLayer['type'];
                    d.fills[idx].type = tp;
                    if (tp !== 'solid' && !d.fills[idx].stops) {
                      d.fills[idx].angle = 135;
                      d.fills[idx].stops = [
                        { offset: 0, color: fill.color ?? '#38bdf8' },
                        { offset: 1, color: '#6366f1' },
                      ];
                    }
                  })
                }
              >
                <option value="solid">Solid</option>
                <option value="linear-gradient">Linear Gradient</option>
                <option value="radial-gradient">Radial Gradient</option>
              </select>
              <Trash2
                size={12}
                style={{ cursor: 'pointer', opacity: 0.6 }}
                onClick={() =>
                  updateNode(node.id, (d) => {
                    d.fills.splice(idx, 1);
                  })
                }
              />
            </div>
            {fill.type === 'solid' ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="color"
                  value={fill.color ?? '#38bdf8'}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      d.fills[idx].color = e.target.value;
                    })
                  }
                  style={{ width: 32, height: 26, padding: 1 }}
                />
                <input
                  value={fill.color ?? '#38bdf8'}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      d.fills[idx].color = e.target.value;
                      d.fills[idx].tokenRef = undefined;
                    })
                  }
                  style={{ flex: 1 }}
                />
                <select
                  title={t.bindToken}
                  value={fill.tokenRef ?? ''}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      const refId = e.target.value || undefined;
                      d.fills[idx].tokenRef = refId;
                      const tk = tokens.find((x) => x.id === refId);
                      if (tk) d.fills[idx].color = String(tk.value);
                    })
                  }
                  style={{ width: 92 }}
                >
                  <option value="">{t.none}</option>
                  {tokens
                    .filter((tk) => tk.category === 'color')
                    .map((tk) => (
                      <option key={tk.id} value={tk.id}>
                        ● {tk.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {(fill.stops ?? []).slice(0, 3).map((st, sIdx) => (
                  <input
                    key={sIdx}
                    type="color"
                    value={st.color}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.fills[idx].stops?.[sIdx]) {
                          d.fills[idx].stops![sIdx].color = e.target.value;
                        }
                      })
                    }
                    style={{ width: 32, height: 26, padding: 1 }}
                  />
                ))}
                {fill.type === 'linear-gradient' && (
                  <input
                    type="number"
                    title="Gradient Angle"
                    value={fill.angle ?? 135}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        d.fills[idx].angle = Number(e.target.value);
                      })
                    }
                    style={{ width: 62 }}
                  />
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Multi-Strokes Section */}
      <div className="panel-section">
        <div className="section-header">
          <span>{t.strokes}</span>
          <button
            className="icon-btn"
            style={{ height: 22 }}
            onClick={() =>
              updateNode(node.id, (d) => {
                const st: StrokeLayer = {
                  id: makeId('stroke'),
                  enabled: true,
                  color: '#38bdf8',
                  width: 2,
                  opacity: 1,
                  align: 'inside',
                };
                d.strokes.push(st);
              })
            }
          >
            <Plus size={13} />
          </button>
        </div>
        {node.strokes.map((st, idx) => (
          <div key={st.id} style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 6 }}>
            <input
              type="color"
              value={st.color}
              onChange={(e) =>
                updateNode(node.id, (d) => {
                  d.strokes[idx].color = e.target.value;
                })
              }
              style={{ width: 28, height: 26, padding: 1 }}
            />
            <input
              type="number"
              step="0.5"
              min="0"
              value={st.width}
              onChange={(e) =>
                updateNode(node.id, (d) => {
                  d.strokes[idx].width = Number(e.target.value);
                })
              }
              style={{ width: 52 }}
            />
            <select
              value={st.align}
              onChange={(e) =>
                updateNode(node.id, (d) => {
                  d.strokes[idx].align = e.target.value as StrokeLayer['align'];
                })
              }
              style={{ flex: 1 }}
            >
              <option value="inside">Inside</option>
              <option value="center">Center</option>
              <option value="outside">Outside</option>
            </select>
            <Trash2
              size={12}
              style={{ cursor: 'pointer', opacity: 0.6 }}
              onClick={() =>
                updateNode(node.id, (d) => {
                  d.strokes.splice(idx, 1);
                })
              }
            />
          </div>
        ))}
      </div>

      {/* Inline Painted VFX Layer Editor when a Painted VFX node is selected */}
      {node.spriteClips?.paintedVfx && <VfxStudioPanel node={node} />}

      {/* Live Particle Emitter Inspector (when type === 'emitter') */}
      {node.type === 'emitter' && (
        <div className="panel-section" style={{ border: '1px solid rgba(251, 146, 60, 0.35)', borderRadius: 8 }}>
          <div className="section-header">
            <span style={{ color: '#fb923c', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Flame size={13} /> {locale === 'tr' ? 'Parçacık Yayıcı (Emitter)' : 'Particle Emitter'}
            </span>
          </div>
          {(() => {
            const em = node.emitter ?? getEmitterPresetConfig('embers');
            const patchEm = (patch: Partial<typeof em>) => {
              updateNode(node.id, { emitter: { ...em, ...patch } });
              ensureTimeline();
            };
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                <div className="prop-grid-2">
                  <label className="field-label">
                    {locale === 'tr' ? 'Şablon' : 'Preset'}
                    <select
                      value={em.preset}
                      onChange={(e) => {
                        const nextPreset = e.target.value as EmitterPresetName;
                        updateNode(node.id, {
                          name: `Emitter • ${nextPreset}`,
                          emitter: getEmitterPresetConfig(nextPreset, { seed: em.seed }),
                        });
                        ensureTimeline();
                        setIsPlayingAnimation(true);
                      }}
                    >
                      {EMITTER_PRESET_LIST.map((p) => (
                        <option key={p.id} value={p.id}>
                          {locale === 'tr' ? p.labelTr : p.labelEn}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Parlama Modu' : 'Glow Mode'}
                    <select
                      value={em.blendMode ?? 'normal'}
                      onChange={(e) => patchEm({ blendMode: e.target.value as 'normal' | 'lighter' })}
                    >
                      <option value="normal">Normal</option>
                      <option value="lighter">Additive Glow</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                  <label className="field-label">
                    {locale === 'tr' ? 'Sayı/sn' : 'Rate'}
                    <input
                      type="number"
                      min={0}
                      max={250}
                      value={em.rate}
                      onChange={(e) => patchEm({ rate: Math.max(0, Number(e.target.value)) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Ömür (Kare)' : 'Life (f)'}
                    <input
                      type="number"
                      min={4}
                      max={240}
                      value={em.lifetimeFrames}
                      onChange={(e) => patchEm({ lifetimeFrames: Math.max(4, Number(e.target.value)) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Hız' : 'Speed'}
                    <input
                      type="number"
                      step="0.3"
                      value={em.speed}
                      onChange={(e) => patchEm({ speed: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 5 }}>
                  <label className="field-label">
                    {locale === 'tr' ? 'Açı (°)' : 'Dir (°)'}
                    <input
                      type="number"
                      value={em.directionAngle}
                      onChange={(e) => patchEm({ directionAngle: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Dağılım' : 'Spread'}
                    <input
                      type="number"
                      min={0}
                      max={360}
                      value={em.spreadAngle}
                      onChange={(e) => patchEm({ spreadAngle: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Yerçekimi' : 'Gravity'}
                    <input
                      type="number"
                      step="0.02"
                      value={em.gravityY}
                      onChange={(e) => patchEm({ gravityY: Number(e.target.value) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Rüzgar X' : 'Wind X'}
                    <input
                      type="number"
                      step="0.2"
                      value={em.windX}
                      onChange={(e) => patchEm({ windX: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 5 }}>
                  <label className="field-label">
                    {locale === 'tr' ? 'İlk Boy' : 'Start Sz'}
                    <input
                      type="number"
                      min={1}
                      value={em.startSize}
                      onChange={(e) => patchEm({ startSize: Math.max(1, Number(e.target.value)) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Son Boy' : 'End Sz'}
                    <input
                      type="number"
                      min={0.5}
                      value={em.endSize}
                      onChange={(e) => patchEm({ endSize: Math.max(0.5, Number(e.target.value)) })}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Baş Renk' : 'Start Col'}
                    <input
                      type="color"
                      value={em.color}
                      onChange={(e) => patchEm({ color: e.target.value })}
                      style={{ width: '100%', height: 24, padding: 1 }}
                    />
                  </label>
                  <label className="field-label">
                    {locale === 'tr' ? 'Bitiş Renk' : 'End Col'}
                    <input
                      type="color"
                      value={em.endColor ?? em.color}
                      onChange={(e) => patchEm({ endColor: e.target.value })}
                      style={{ width: '100%', height: 24, padding: 1 }}
                    />
                  </label>
                </div>

                <button
                  className="action-pill"
                  style={{ justifyContent: 'center', fontSize: 10.5 }}
                  onClick={() => {
                    const tl = ensureTimeline();
                    const curF = tl.currentFrame ?? 0;
                    const bursts = [...(em.bursts ?? []), { frame: curF, count: 36, spreadAngle: 360 }];
                    patchEm({ bursts });
                    setIsPlayingAnimation(true);
                  }}
                >
                  <Sparkles size={11} color="#fbbf24" />
                  {locale === 'tr' ? `+ Mevcut Kareye Patlama Ekle (${em.bursts?.length ?? 0} Burst)` : `+ Add Burst at Current Frame (${em.bursts?.length ?? 0})`}
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* Game Layer Effects (Glow, Shadow, Bevel, Blur + Presets + X/Y/Spread) */}
      <div className="panel-section">
        <div className="section-header">
          <span>{t.effects}</span>
          <button
            className="icon-btn"
            style={{ height: 22 }}
            onClick={() =>
              updateNode(node.id, (d) => {
                const ef: LayerEffect = {
                  id: makeId('ef'),
                  type: 'outer-glow',
                  enabled: true,
                  color: '#38bdf8',
                  blur: 18,
                  spread: 0,
                  x: 0,
                  y: 0,
                };
                d.effects.push(ef);
              })
            }
          >
            <Plus size={13} />
          </button>
        </div>

        {/* Quick 1-Click Layer Effect Presets */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 7 }}>
          {[
            { label: 'Neon Glow', type: 'outer-glow' as const, color: '#38bdf8', blur: 22, spread: 2, x: 0, y: 0 },
            { label: 'Altın Aura', type: 'outer-glow' as const, color: '#f59e0b', blur: 26, spread: 3, x: 0, y: 0 },
            { label: 'Derin Gölge', type: 'drop-shadow' as const, color: '#000000', blur: 24, spread: 0, x: 0, y: 12 },
            { label: 'İç Işıltı', type: 'inner-glow' as const, color: '#a855f7', blur: 16, spread: 0, x: 0, y: 0 },
            { label: 'Kabartma', type: 'bevel' as const, color: '#ffffff', blur: 4, spread: 0, x: 0, y: 2 },
          ].map((pr) => (
            <button
              key={pr.label}
              className="action-pill"
              style={{ fontSize: 9.5, padding: '2px 6px' }}
              onClick={() =>
                updateNode(node.id, (d) => {
                  d.effects.push({
                    id: makeId('ef'),
                    type: pr.type,
                    enabled: true,
                    color: pr.color,
                    blur: pr.blur,
                    spread: pr.spread,
                    x: pr.x,
                    y: pr.y,
                  });
                })
              }
            >
              + {pr.label}
            </button>
          ))}
        </div>

        {node.effects.map((ef, idx) => (
          <div
            key={ef.id}
            style={{
              background: 'var(--bg-surface)',
              padding: 6,
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              marginBottom: 6,
            }}
          >
            <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={ef.enabled}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    d.effects[idx].enabled = e.target.checked;
                  })
                }
              />
              {ef.type !== 'layer-blur' && (
                <input
                  type="color"
                  value={ef.color ?? '#38bdf8'}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      d.effects[idx].color = e.target.value;
                    })
                  }
                  style={{ width: 26, height: 24, padding: 1 }}
                />
              )}
              <select
                value={ef.type}
                onChange={(e) =>
                  updateNode(node.id, (d) => {
                    d.effects[idx].type = e.target.value as LayerEffect['type'];
                  })
                }
                style={{ flex: 1 }}
              >
                <option value="outer-glow">Outer Glow (Dış Parlama)</option>
                <option value="inner-glow">Inner Glow (İç Parlama)</option>
                <option value="drop-shadow">Drop Shadow (Dış Gölge)</option>
                <option value="inner-shadow">Inner Shadow (İç Gölge)</option>
                <option value="bevel">Chisel Bevel (Kabartma)</option>
                <option value="layer-blur">Layer Blur (Bulanıklık)</option>
              </select>
              <Trash2
                size={12}
                style={{ cursor: 'pointer', opacity: 0.65 }}
                onClick={() =>
                  updateNode(node.id, (d) => {
                    d.effects.splice(idx, 1);
                  })
                }
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: ef.type === 'layer-blur' || ef.type === 'bevel' ? '1fr' : '1fr 1fr 1fr 1fr', gap: 4, marginTop: 5 }}>
              <label className="field-label" style={{ fontSize: 9.5 }}>
                Blur
                <input
                  type="number"
                  min={0}
                  value={ef.blur}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      d.effects[idx].blur = Math.max(0, Number(e.target.value));
                    })
                  }
                />
              </label>
              {ef.type !== 'layer-blur' && ef.type !== 'bevel' && (
                <>
                  <label className="field-label" style={{ fontSize: 9.5 }}>
                    Spread
                    <input
                      type="number"
                      min={0}
                      value={ef.spread ?? 0}
                      onChange={(e) =>
                        updateNode(node.id, (d) => {
                          d.effects[idx].spread = Math.max(0, Number(e.target.value));
                        })
                      }
                    />
                  </label>
                  <label className="field-label" style={{ fontSize: 9.5 }}>
                    X
                    <input
                      type="number"
                      value={ef.x ?? 0}
                      onChange={(e) =>
                        updateNode(node.id, (d) => {
                          d.effects[idx].x = Number(e.target.value);
                        })
                      }
                    />
                  </label>
                  <label className="field-label" style={{ fontSize: 9.5 }}>
                    Y
                    <input
                      type="number"
                      value={ef.y ?? (ef.type === 'drop-shadow' ? 8 : 0)}
                      onChange={(e) =>
                        updateNode(node.id, (d) => {
                          d.effects[idx].y = Number(e.target.value);
                        })
                      }
                    />
                  </label>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Animated Game UI / HUD Effects (shine, glow, reveal, cooldown, melt, damage, transition) */}
      <div className="panel-section">
        <div className="section-header">
          <span style={{ color: '#a78bfa', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={12} /> {locale === 'tr' ? 'Canlı Oyun UI Efektleri (UI FX)' : 'Live Game UI FX'}
          </span>
          {(node.uiFx?.length ?? 0) > 0 && (
            <button
              className="action-pill"
              style={{ height: 20, padding: '0 6px', fontSize: 9.5 }}
              onClick={() => {
                try {
                  runUiFx({ op: 'clear', nodeId: node.id });
                  setUiFxMsg(locale === 'tr' ? 'UI efektleri temizlendi.' : 'Cleared UI FX.');
                } catch (err: any) {
                  setUiFxMsg(err?.message ?? String(err));
                }
              }}
            >
              {locale === 'tr' ? 'Temizle' : 'Clear'}
            </button>
          )}
        </div>

        {node.type === 'frame' && node.parentId === null && (
          <button
            className="action-pill"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 6, borderColor: '#a78bfa', color: '#ede9fe', fontSize: 10.5 }}
            onClick={() => {
              try {
                const res = runUiFx({ op: 'auto', nodeId: node.id });
                const count = 'effects' in res ? (res.effects?.length ?? 0) : 0;
                setIsPlayingAnimation(true);
                setUiFxMsg(
                  locale === 'tr'
                    ? `${count} UI efekti otomatik eklendi ve oynatılıyor!`
                    : `Applied ${count} auto UI FX!`
                );
              } catch (err: any) {
                setUiFxMsg(err?.message ?? String(err));
              }
            }}
          >
            <Wand2 size={12} /> {locale === 'tr' ? 'Bu Ekrana Otomatik UI Efektleri Uygula' : 'Auto-Apply Screen UI FX'}
          </button>
        )}

        <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
          <select
            value={selectedUiFxKind}
            onChange={(e) => setSelectedUiFxKind(e.target.value as UiFxKind)}
            style={{ flex: 1, fontSize: 11 }}
          >
            <option value="shine">{locale === 'tr' ? 'Parıltı Geçişi (Shine)' : 'Button/Card Shine'}</option>
            <option value="glow">{locale === 'tr' ? 'Nadir Eşya Işıltısı (Glow)' : 'Rare Item Glow'}</option>
            <option value="reveal">{locale === 'tr' ? 'Giriş Animasyonu (Reveal)' : 'Entrance Reveal'}</option>
            <option value="cooldown">{locale === 'tr' ? 'Bekleme Sayacı (Cooldown)' : 'Skill Cooldown'}</option>
            <option value="melt">{locale === 'tr' ? 'Eriyen Can Barı (Melt)' : 'Melting Health Bar'}</option>
            <option value="damage">{locale === 'tr' ? 'Hasar Sayıları (Frame)' : 'Floating Damage Numbers'}</option>
            <option value="transition">{locale === 'tr' ? 'Ekran Geçişi (Transition)' : 'Screen Transition'}</option>
          </select>
          <button
            className="action-pill primary"
            style={{ fontSize: 10.5 }}
            onClick={() => {
              try {
                runUiFx({
                  op: 'add',
                  effects: [{ nodeId: node.id, kind: selectedUiFxKind }],
                });
                setIsPlayingAnimation(true);
                setUiFxMsg(locale === 'tr' ? `"${selectedUiFxKind}" eklendi ve oynatılıyor!` : `Added "${selectedUiFxKind}"!`);
              } catch (err: any) {
                setUiFxMsg(err?.message ?? String(err));
              }
            }}
          >
            <Plus size={12} /> {locale === 'tr' ? 'Ekle' : 'Add'}
          </button>
        </div>

        {(node.uiFx ?? []).map((fx, fIdx) => (
          <div
            key={`${fx.kind}-${fIdx}`}
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
              padding: 6,
              marginBottom: 5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <strong style={{ fontSize: 11, color: '#ddd6fe' }}>{fx.kind.toUpperCase()}</strong>
              <Trash2
                size={11}
                style={{ cursor: 'pointer', opacity: 0.65 }}
                onClick={() => {
                  try {
                    runUiFx({ op: 'clear', nodeId: node.id, kinds: [fx.kind] });
                  } catch {
                    updateNode(node.id, { uiFx: (node.uiFx ?? []).filter((_, i) => i !== fIdx) });
                  }
                }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '40px 1fr 1fr 1fr', gap: 4 }}>
              <label className="field-label" style={{ fontSize: 9.5 }}>
                Renk
                <input
                  type="color"
                  value={fx.color ?? '#ffd27a'}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (d.uiFx?.[fIdx]) d.uiFx[fIdx].color = e.target.value;
                    })
                  }
                  style={{ width: '100%', height: 22, padding: 0 }}
                />
              </label>
              <label className="field-label" style={{ fontSize: 9.5 }}>
                Süre (s)
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={fx.seconds ?? 0.8}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (d.uiFx?.[fIdx]) d.uiFx[fIdx].seconds = Math.max(0.1, Number(e.target.value));
                    })
                  }
                />
              </label>
              <label className="field-label" style={{ fontSize: 9.5 }}>
                Güç
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="2"
                  value={fx.strength ?? 1}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (d.uiFx?.[fIdx]) d.uiFx[fIdx].strength = Math.max(0.1, Number(e.target.value));
                    })
                  }
                />
              </label>
              {(fx.kind === 'reveal' || fx.kind === 'transition') ? (
                <label className="field-label" style={{ fontSize: 9.5 }}>
                  Stil
                  <select
                    value={fx.way ?? (fx.kind === 'reveal' ? 'pop' : 'wipe')}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.uiFx?.[fIdx]) d.uiFx[fIdx].way = e.target.value;
                      })
                    }
                  >
                    {(fx.kind === 'reveal' ? REVEAL_WAYS : TRANSITION_WAYS).map((w) => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field-label" style={{ fontSize: 9.5 }}>
                  Tekrar (s)
                  <input
                    type="number"
                    step="0.2"
                    min="0"
                    value={fx.every ?? 3.6}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.uiFx?.[fIdx]) d.uiFx[fIdx].every = Math.max(0, Number(e.target.value));
                      })
                    }
                  />
                </label>
              )}
            </div>
          </div>
        ))}

        {uiFxMsg && (
          <div style={{ fontSize: 10, color: '#c4b5fd', marginTop: 4 }}>{uiFxMsg}</div>
        )}
      </div>

      {/* Where the element hangs when the screen has another shape */}
      <div className="panel-section">
        <div className="section-header">
          <span>Ekrana Sabitleme</span>
        </div>
        <div className="prop-grid-2">
          {([['horizontal', 'Yatay', [['left', 'Sol'], ['center', 'Orta'], ['right', 'Sağ'], ['stretch', 'Esnet']]], ['vertical', 'Dikey', [['top', 'Üst'], ['middle', 'Orta'], ['bottom', 'Alt'], ['stretch', 'Esnet']]]] as const).map(([axis, label, sides]) => (
            <label key={axis} className="field-label">
              {label}
              <select value={node.anchor?.[axis] ?? ''} onChange={(e) => updateNode(node.id, { anchor: { ...node.anchor, [axis]: e.target.value || undefined } })}>
                <option value="">Otomatik</option>
                {sides.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      {/* 9-Slice Unity Sprite Borders */}
      <div className="panel-section">
        <div className="section-header">
          <span style={{ color: '#fb923c' }}>{t.nineSlice}</span>
          <input
            type="checkbox"
            checked={Boolean(node.nineSlice?.enabled)}
            onChange={(e) =>
              updateNode(node.id, (d) => {
                if (!d.nineSlice) {
                  d.nineSlice = { enabled: e.target.checked, top: 16, right: 16, bottom: 16, left: 16 };
                } else {
                  d.nineSlice.enabled = e.target.checked;
                }
              })
            }
          />
        </div>
        {node.nineSlice?.enabled && (
          <>
            <div className="prop-grid-4" style={{ marginBottom: 4 }}>
              {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                <label key={side} className="field-label">
                  {side[0].toUpperCase()}
                  <input
                    type="number"
                    min={0}
                    value={node.nineSlice![side]}
                    onChange={(e) =>
                      updateNode(node.id, (d) => {
                        if (d.nineSlice) d.nineSlice[side] = Math.max(0, Number(e.target.value));
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>{t.nineSliceHint}</div>
          </>
        )}
      </div>

      {/* Interactive States & Screen Navigation */}
      <div className="panel-section">
        <div className="section-header">
          <span>{t.interactiveStates}</span>
        </div>
        <div className="prop-grid-2" style={{ marginBottom: 8 }}>
          <label className="field-label">
            {t.editState}
            <select
              value={activeEditState}
              onChange={(e) => setActiveEditState(e.target.value as InteractionStateName)}
            >
              <option value="default">Default (Normal)</option>
              <option value="hover">Hover</option>
              <option value="pressed">Pressed</option>
              <option value="disabled">Disabled</option>
              <option value="focused">Focused</option>
              <option value="on">On</option>
            </select>
          </label>
          <label className="field-label">
            {t.navigateTarget}
            <select
              value={node.navigateToFrameId ?? ''}
              onChange={(e) => updateNode(node.id, { navigateToFrameId: e.target.value || undefined })}
            >
              <option value="">{t.none}</option>
              {rootFrames.map((rf) => (
                <option key={rf.id} value={rf.id}>
                  {rf.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {activeEditState !== 'default' && (
          <div
            style={{
              padding: 8,
              borderRadius: 7,
              background: 'rgba(56, 189, 248, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
            }}
          >
            <div className="prop-grid-2">
              <label className="field-label">
                {activeEditState.toUpperCase()} Scale
                <input
                  type="number"
                  step="0.02"
                  value={stateOverride?.scale ?? 1}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (!d.states) d.states = {};
                      d.states[activeEditState] = {
                        ...d.states[activeEditState],
                        scale: Number(e.target.value),
                      };
                    })
                  }
                />
              </label>
              <label className="field-label">
                Offset Y (px)
                <input
                  type="number"
                  value={stateOverride?.offsetY ?? 0}
                  onChange={(e) =>
                    updateNode(node.id, (d) => {
                      if (!d.states) d.states = {};
                      d.states[activeEditState] = {
                        ...d.states[activeEditState],
                        offsetY: Number(e.target.value),
                      };
                    })
                  }
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
