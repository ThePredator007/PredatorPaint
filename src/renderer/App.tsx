import React, { useEffect, useState } from 'react';
import { TopToolbar } from './components/layout/TopToolbar';
import { ToolRail } from './components/layout/ToolRail';
import { LeftSidebar } from './components/panels/LeftSidebar';
import { RightInspector } from './components/panels/RightInspector';
import { ViewportCanvas } from './components/canvas/ViewportCanvas';
import { TimelineDock } from './components/animation/TimelineDock';
import { PrototypePlayerModal } from './components/prototype/PrototypePlayerModal';
import { ExportModal } from './components/modals/ExportModal';
import { AiVectorStudioModal } from './components/modals/AiVectorStudioModal';
import { McpHubModal } from './components/mcp/McpHubModal';
import { attachRendererBridge } from './bridge/rendererBridge';
import { useEditorStore } from './store/editorStore';
import { translations } from './i18n/translations';
import { CrashRecoveryInfo } from '@shared/types/desktop';
import './styles/studio.css';

export const App: React.FC = () => {
  const locale = useEditorStore((s) => s.locale);
  const loadProject = useEditorStore((s) => s.loadProject);
  const t = translations[locale];
  const [recovery, setRecovery] = useState<CrashRecoveryInfo | null>(null);
  const isDesktopShell = typeof window !== 'undefined' && Boolean(window.predatorDesktop);

  useEffect(() => {
    const detach = attachRendererBridge();
    window.predatorDesktop?.checkCrashRecovery().then((info) => {
      if (info?.recoverable && info.project) {
        setRecovery(info);
      }
    });

    // 60-second automatic autosave snapshot loop
    const autosaveTimer = setInterval(() => {
      const st = useEditorStore.getState();
      if (st.isDirty) {
        window.predatorDesktop?.writeAutosave(st.project);
      }
    }, 60000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const st = useEditorStore.getState();
      if (st.isMcpModalOpen) st.setModalOpen('mcp', false);
      if (st.isExportModalOpen) st.setModalOpen('export', false);
      if (st.isAiModalOpen) st.setModalOpen('ai', false);
      if (st.isPrototypeOpen) st.setModalOpen('prototype', false);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearInterval(autosaveTimer);
      detach();
    };
  }, []);

  return (
    <div className={`studio-shell ${isDesktopShell ? 'is-desktop-shell' : ''}`}>
      <TopToolbar />
      {recovery?.recoverable && recovery.project && (
        <div className="recovery-banner">
          <span style={{ color: '#fde68a', fontWeight: 700 }}>
            {t.recoveryFound} &ldquo;{recovery.meta?.projectName}&rdquo; ({recovery.meta?.savedAt})
          </span>
          <button
            className="action-pill primary"
            onClick={() => {
              loadProject(recovery.project!);
              window.predatorDesktop?.dismissCrashRecovery();
              setRecovery(null);
            }}
          >
            {t.recoveryRestore}
          </button>
          <button
            className="action-pill"
            onClick={() => {
              window.predatorDesktop?.dismissCrashRecovery();
              setRecovery(null);
            }}
          >
            {t.recoveryDismiss}
          </button>
        </div>
      )}
      <div className="studio-body">
        <ToolRail />
        <LeftSidebar />
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            <ViewportCanvas />
          </div>
          <TimelineDock />
        </div>
        <RightInspector />
      </div>
      <PrototypePlayerModal />
      <ExportModal />
      <AiVectorStudioModal />
      <McpHubModal />
    </div>
  );
};
