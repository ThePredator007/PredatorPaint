import React, { useState } from 'react';
import { runUiKit } from '../../bridge/uiKitCommands';
import { createEmitterInStudio, createPaintedVfxInStudio } from '../../bridge/vfxCommands';
import { KIT_NAMES } from '../../engine/uiKitBuilder';
import { UI_KIT_STYLES, UiKitStyle } from '../../engine/uiKitStyles';
import {
  Bone,
  Box,
  Brush,
  ChevronDown,
  ChevronRight,
  Circle,
  Eye,
  EyeOff,
  FilePlus2,
  Film,
  Folder,
  Flame,
  Grid3X3,
  Hexagon,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Lock,
  MessageSquare,
  PenTool,
  Plus,
  Sparkles,
  Square,
  Star,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { NodeType, SceneNode } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';

export const LeftSidebar: React.FC = React.memo(() => {
  const pages = useEditorStore((s) => s.project.pages);
  const activePageId = useEditorStore((s) => s.project.activePageId);
  const nodes = useEditorStore((s) => s.project.nodes);
  const tokens = useEditorStore((s) => s.project.tokens);
  const locale = useEditorStore((s) => s.locale);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const selectPage = useEditorStore((s) => s.selectPage);
  const addPage = useEditorStore((s) => s.addPage);
  const deletePage = useEditorStore((s) => s.deletePage);
  const updateNode = useEditorStore((s) => s.updateNode);
  const insertGamePreset = useEditorStore((s) => s.insertGamePreset);
  const setWorkspaceMode = useEditorStore((s) => s.setWorkspaceMode);
  const upsertToken = useEditorStore((s) => s.upsertToken);
  const t = translations[locale];
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sectionsOpen, setSectionsOpen] = useState({ pages: true, presets: true, tokens: true });
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenColor, setNewTokenColor] = useState('#1db7f5');

  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0];
  const toggleSection = (key: keyof typeof sectionsOpen) =>
    setSectionsOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  const iconForType = (type: NodeType) => {
    switch (type) {
      case 'frame':
        return <LayoutTemplate size={13} color="#1db7f5" />;
      case 'group':
        return <Folder size={13} color="#60a5fa" />;
      case 'rectangle':
        return <Square size={13} color="#94a3b8" />;
      case 'ellipse':
        return <Circle size={13} color="#94a3b8" />;
      case 'polygon':
        return <Hexagon size={13} color="#a78bfa" />;
      case 'star':
        return <Star size={13} color="#fbbf24" />;
      case 'path':
        return <PenTool size={13} color="#f472b6" />;
      case 'drawing':
        return <Brush size={13} color="#fb7185" />;
      case 'speech-bubble':
        return <MessageSquare size={13} color="#fde047" />;
      case 'text':
        return <Type size={13} color="#34d399" />;
      case 'image':
        return <ImageIcon size={13} color="#38bdf8" />;
      case 'cel':
        return <Film size={13} color="#c084fc" />;
      case 'emitter':
        return <Flame size={13} color="#fb923c" />;
      case 'pixel-sprite':
        return <Grid3X3 size={13} color="#2dd4bf" />;
      case 'bone':
        return <Bone size={13} color="#facc15" />;
      case 'slot':
        return <Layers size={13} color="#818cf8" />;
      default:
        return <Box size={13} color="#94a3b8" />;
    }
  };

  const renderLayerTree = (nodeId: string, depth = 0): React.ReactNode => {
    const node: SceneNode | undefined = nodes[nodeId];
    if (!node) return null;
    const hasChildren = node.childIds.length > 0;
    const isCollapsed = collapsed[node.id];
    const isSelected = selectedIds.includes(node.id);
    const hasPinnedFlags = node.locked || !node.visible;

    return (
      <div key={node.id}>
        <div
          className={`layer-row ${isSelected ? 'selected' : ''}`}
          style={{ paddingLeft: 7 + depth * 13 }}
          onClick={(e) => {
            if (e.shiftKey) {
              setSelectedIds(
                selectedIds.includes(node.id)
                  ? selectedIds.filter((id) => id !== node.id)
                  : [...selectedIds, node.id]
              );
            } else {
              setSelectedIds([node.id]);
            }
          }}
        >
          <span
            style={{ width: 13, display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
            onClick={(e) => {
              if (hasChildren) {
                e.stopPropagation();
                setCollapsed((c) => ({ ...c, [node.id]: !c[node.id] }));
              }
            }}
          >
            {hasChildren ? isCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} /> : null}
          </span>
          <span style={{ display: 'inline-flex', flexShrink: 0 }}>{iconForType(node.type)}</span>
          <span
            style={{
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              opacity: node.visible ? 1 : 0.42,
            }}
          >
            {node.name}
          </span>
          {node.skin && <span className="micro-tag skin">UI</span>}
          {(Boolean(node.uiFx?.length) || Boolean(node.spriteClips?.paintedVfx) || node.type === 'emitter') && (
            <span className="micro-tag fx">FX</span>
          )}
          {node.nineSlice?.enabled && <span className="micro-tag slice">9S</span>}
          <span className={`layer-row-actions ${hasPinnedFlags ? 'pinned' : ''}`}>
            <span
              onClick={(e) => {
                e.stopPropagation();
                updateNode(node.id, { locked: !node.locked }, false);
              }}
              title={node.locked ? 'Kilidi Aç' : 'Kilitle'}
            >
              {node.locked ? <Lock size={11} color="#f59e0b" /> : <Unlock size={11} />}
            </span>
            <span
              onClick={(e) => {
                e.stopPropagation();
                updateNode(node.id, { visible: !node.visible }, false);
              }}
              title={node.visible ? 'Gizle' : 'Göster'}
            >
              {node.visible ? <Eye size={11} /> : <EyeOff size={11} color="#64748b" />}
            </span>
          </span>
        </div>
        {hasChildren && !isCollapsed && node.childIds.map((cid) => renderLayerTree(cid, depth + 1))}
      </div>
    );
  };

  return (
    <aside className="side-panel left">
      {/* Pages Section */}
      <div className="panel-section">
        <div className="section-header clickable" onClick={() => toggleSection('pages')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {sectionsOpen.pages ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {t.pages}
            <span className="badge-count">{pages.length}</span>
          </span>
          <button
            className="icon-btn"
            style={{ height: 22, padding: '0 5px' }}
            title={t.addPage}
            onClick={(e) => {
              e.stopPropagation();
              addPage(`0${pages.length + 1} • Yeni Sahne`);
            }}
          >
            <FilePlus2 size={13} />
          </button>
        </div>
        {sectionsOpen.pages && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8 }}>
            {pages.map((p) => {
              const active = p.id === activePageId;
              return (
                <div
                  key={p.id}
                  className={`layer-row ${active ? 'selected' : ''}`}
                  onClick={() => selectPage(p.id)}
                >
                  <span style={{ flex: 1, fontWeight: active ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </span>
                  {pages.length > 1 && (
                    <Trash2
                      size={11}
                      style={{ opacity: 0.45, flexShrink: 0 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        deletePage(p.id);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Game UI Presets & UI Kit */}
      <div className="panel-section">
        <div className="section-header clickable" onClick={() => toggleSection('presets')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {sectionsOpen.presets ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <Sparkles size={11} color="#1db7f5" /> {t.gamePresets}
          </span>
        </div>
        {sectionsOpen.presets && (
          <div style={{ marginTop: 8 }}>
            <select
              aria-label="UI Kit"
              value=""
              style={{ width: '100%', height: 28, fontSize: 11, marginBottom: 6 }}
              onChange={(e) => {
                if (e.target.value) runUiKit({ op: 'sheet', style: e.target.value as UiKitStyle });
              }}
            >
              <option value="">+ UI Kit (6 Stil)...</option>
              {UI_KIT_STYLES.map((s) => (
                <option key={s} value={s}>
                  {KIT_NAMES[s]}
                </option>
              ))}
            </select>
            <div className="prop-grid-2">
              <button className="preset-btn" onClick={() => insertGamePreset('hud-panel')}>
                {t.presetHudPanel}
              </button>
              <button className="preset-btn" onClick={() => insertGamePreset('wooden-board')}>
                {t.presetWoodenBoard}
              </button>
              <button className="preset-btn" onClick={() => insertGamePreset('letter')}>
                {t.presetLetter}
              </button>
              <button className="preset-btn" onClick={() => insertGamePreset('slot')}>
                {t.presetSlot}
              </button>
              <button className="preset-btn" onClick={() => insertGamePreset('button')}>
                {t.presetButton}
              </button>
              <button className="preset-btn" onClick={() => insertGamePreset('hp-bar')}>
                {t.presetHpBar}
              </button>
              <button className="preset-btn" style={{ gridColumn: 'span 2', justifyContent: 'center' }} onClick={() => insertGamePreset('crest')}>
                {t.presetBadge}
              </button>
            </div>
            <div style={{ marginTop: 8, paddingTop: 7, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: '#fb923c', fontWeight: 700, marginBottom: 5 }}>
                <span><Flame size={11} style={{ marginRight: 3 }} /> {locale === 'tr' ? 'Hızlı Oyun Efektleri (VFX)' : 'Quick Game VFX'}</span>
                <button
                  className="action-pill"
                  style={{ height: 19, padding: '0 6px', fontSize: 9.5 }}
                  onClick={() => setWorkspaceMode('vfx')}
                >
                  {locale === 'tr' ? 'VFX Stüdyo →' : 'VFX Studio →'}
                </button>
              </div>
              <div className="prop-grid-2">
                <button className="preset-btn" onClick={() => createPaintedVfxInStudio({ preset: 'explosion', element: 'fire' })}>
                  {locale === 'tr' ? '+ Patlama VFX' : '+ Explosion'}
                </button>
                <button className="preset-btn" onClick={() => createPaintedVfxInStudio({ preset: 'slash', element: 'lightning' })}>
                  {locale === 'tr' ? '+ Kılıç İzi VFX' : '+ Slash VFX'}
                </button>
                <button className="preset-btn" onClick={() => createPaintedVfxInStudio({ preset: 'magic-circle', element: 'arcane' })}>
                  {locale === 'tr' ? '+ Büyü Çemberi' : '+ Magic Circle'}
                </button>
                <button className="preset-btn" onClick={() => createEmitterInStudio('embers')}>
                  {locale === 'tr' ? '+ Ateş Parçacık' : '+ Fire Embers'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Hierarchical Layers Tree */}
      <div className="panel-section" style={{ flex: 1, overflowY: 'auto' }}>
        <div className="section-header">
          <span>{t.layers}</span>
          <span className="badge-count">{Object.keys(nodes).length}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {activePage?.rootIds.map((rid) => renderLayerTree(rid, 0))}
        </div>
      </div>

      {/* Game Design Tokens */}
      <div className="panel-section">
        <div className="section-header clickable" onClick={() => toggleSection('tokens')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {sectionsOpen.tokens ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {t.tokens}
          </span>
          <span className="badge-count">{tokens.filter((tk) => tk.category === 'color').length}</span>
        </div>
        {sectionsOpen.tokens && (
          <div style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
              {tokens
                .filter((tk) => tk.category === 'color')
                .map((tk) => (
                  <div
                    key={tk.id}
                    className="token-chip"
                    title={`${tk.name}: ${tk.value} (Tıkla: seçili katmana canlı bağla)`}
                    onClick={() => {
                      const selId = selectedIds[0];
                      if (!selId) return;
                      updateNode(selId, (draft) => {
                        if (draft.fills.length > 0) {
                          draft.fills[0].type = 'solid';
                          draft.fills[0].color = String(tk.value);
                          draft.fills[0].tokenRef = tk.id;
                        } else {
                          draft.fills.push({
                            id: `f-${Date.now()}`,
                            type: 'solid',
                            enabled: true,
                            color: String(tk.value),
                            tokenRef: tk.id,
                            opacity: 1,
                          });
                        }
                      });
                    }}
                  >
                    <input
                      type="color"
                      value={String(tk.value)}
                      title="Token rengini değiştir (bağlı tüm düğümler güncellenir!)"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        upsertToken({ id: tk.id, name: tk.name, category: 'color', value: e.target.value })
                      }
                      style={{ width: 14, height: 14, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                    />
                    <span>{tk.name}</span>
                  </div>
                ))}
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                type="color"
                value={newTokenColor}
                onChange={(e) => setNewTokenColor(e.target.value)}
                style={{ width: 28, height: 26, padding: 1 }}
              />
              <input
                placeholder="token-adi"
                value={newTokenName}
                onChange={(e) => setNewTokenName(e.target.value)}
                style={{ flex: 1, height: 26 }}
              />
              <button
                className="icon-btn"
                style={{ height: 26, border: '1px solid var(--border-subtle)' }}
                onClick={() => {
                  if (!newTokenName.trim()) return;
                  upsertToken({ name: newTokenName.trim(), category: 'color', value: newTokenColor });
                  setNewTokenName('');
                }}
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
