import React, { useState } from 'react';
import { Play, X } from 'lucide-react';
import { SceneNode } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { CanvasArtboard } from '../canvas/CanvasArtboard';
import { translations } from '../../i18n/translations';

export const PrototypePlayerModal: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const locale = useEditorStore((s) => s.locale);
  const isPrototypeOpen = useEditorStore((s) => s.isPrototypeOpen);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const setModalOpen = useEditorStore((s) => s.setModalOpen);
  const t = translations[locale];

  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const frames = (activePage?.rootIds ?? [])
    .map((id) => project.nodes[id])
    .filter((n): n is SceneNode => Boolean(n && n.type === 'frame'));

  const initialFrameId =
    (selectedIds[0] && project.nodes[selectedIds[0]]?.type === 'frame'
      ? selectedIds[0]
      : frames[0]?.id) ?? '';

  const [currentFrameId, setCurrentFrameId] = useState<string>(initialFrameId);

  if (!isPrototypeOpen) return null;

  const activeFrame = project.nodes[currentFrameId] ?? frames[0];
  if (!activeFrame) return null;

  const scale = Math.min(1, 1080 / Math.max(400, activeFrame.width), 680 / Math.max(300, activeFrame.height));

  return (
    <div className="modal-backdrop" onClick={() => setModalOpen('prototype', false)}>
      <div
        className="modal-card"
        style={{ width: 1160, height: 790 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <Play size={16} color="#1db7f5" />
            <strong>{t.prototypeTitle}</strong>
            <span style={{ color: 'var(--text-dim)' }}>— {t.prototypeHint}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select value={activeFrame.id} onChange={(e) => setCurrentFrameId(e.target.value)}>
              {frames.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button className="action-pill" onClick={() => setModalOpen('prototype', false)}>
              <X size={14} /> {t.close}
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-void)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'relative',
              width: activeFrame.width,
              height: activeFrame.height,
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
              boxShadow: '0 24px 80px rgba(0,0,0,0.85)',
            }}
          >
            <CanvasArtboard
              rootNode={{ ...activeFrame, x: 0, y: 0 }}
              project={project}
              selectedIds={[]}
              activeEditState="default"
              showNineSliceGuides={false}
              interactiveMode={true}
              onNavigateFrame={(targetId) => {
                if (project.nodes[targetId]) {
                  setCurrentFrameId(targetId);
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
