import React from 'react';
import {
  Download,
  FilePlus,
  Film,
  Flame,
  FolderOpen,
  Grid3X3,
  Languages,
  Layers,
  Play,
  Redo2,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';
import { PredatorLogo } from '../brand/PredatorLogo';

export const TopToolbar: React.FC = React.memo(() => {
  const projectName = useEditorStore((s) => s.project.name);
  const isDirty = useEditorStore((s) => s.isDirty);
  const locale = useEditorStore((s) => s.locale);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const mcpConnectedClients = useEditorStore((s) => s.mcpConnectedClients);
  const setLocale = useEditorStore((s) => s.setLocale);
  const setWorkspaceMode = useEditorStore((s) => s.setWorkspaceMode);
  const setModalOpen = useEditorStore((s) => s.setModalOpen);
  const newProject = useEditorStore((s) => s.newProject);
  const loadProject = useEditorStore((s) => s.loadProject);
  const setProjectFilePath = useEditorStore((s) => s.setProjectFilePath);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const t = translations[locale];

  const handleOpenProject = async () => {
    if (!window.predatorDesktop) return;
    const res = await window.predatorDesktop.openProjectDialog();
    if (res.project) loadProject(res.project);
  };

  const handleSaveProject = async () => {
    if (!window.predatorDesktop) return;
    const res = await window.predatorDesktop.saveProjectDialog(useEditorStore.getState().project);
    if (res.filePath) setProjectFilePath(res.filePath, res.name);
  };

  return (
    <header className="top-toolbar">
      {/* Left: Predator Brand Crest + File & History Controls */}
      <div className="toolbar-left">
        <div className="no-drag">
          <PredatorLogo variant="lockup" size={28} subtitle={projectName} dirty={isDirty} />
        </div>

        <div className="toolbar-divider" />

        <div className="tool-strip no-drag">
          <button className="icon-btn" title={t.fileNew} onClick={() => newProject()}>
            <FilePlus size={14} />
          </button>
          <button className="icon-btn" title={t.fileOpen} onClick={handleOpenProject}>
            <FolderOpen size={14} />
          </button>
          <button className="icon-btn" title={t.fileSave} onClick={handleSaveProject}>
            <Save size={14} />
          </button>
          <div className="toolbar-divider" style={{ height: 14, margin: '0 2px' }} />
          <button className="icon-btn" title={t.undo} disabled={!canUndo} onClick={undo}>
            <Undo2 size={14} style={{ opacity: canUndo ? 1 : 0.3 }} />
          </button>
          <button className="icon-btn" title={t.redo} disabled={!canRedo} onClick={redo}>
            <Redo2 size={14} style={{ opacity: canRedo ? 1 : 0.3 }} />
          </button>
        </div>
      </div>

      {/* Center: Segmented Workspace Mode Switcher */}
      <div className="toolbar-center">
        <div className="segmented-control no-drag">
          <button
            className={`seg-btn ${workspaceMode === 'design' ? 'active' : ''}`}
            title={t.modeDesign}
            onClick={() => setWorkspaceMode('design')}
          >
            <Layers size={13} /> {locale === 'tr' ? 'Tasarım' : 'Design'}
          </button>
          <button
            className={`seg-btn ${workspaceMode === 'animation' ? 'active' : ''}`}
            title={t.modeAnimation}
            onClick={() => setWorkspaceMode('animation')}
          >
            <Film size={13} /> {locale === 'tr' ? 'Animasyon' : 'Animation'}
          </button>
          <button
            className={`seg-btn ${workspaceMode === 'vfx' ? 'active' : ''}`}
            title={t.modeVfx}
            onClick={() => setWorkspaceMode('vfx')}
          >
            <Flame size={13} color={workspaceMode === 'vfx' ? '#fb923c' : undefined} /> {locale === 'tr' ? 'Efekt (VFX)' : 'VFX'}
          </button>
          <button
            className={`seg-btn ${workspaceMode === 'pixel' ? 'active' : ''}`}
            title={t.modePixel}
            onClick={() => setWorkspaceMode('pixel')}
          >
            <Grid3X3 size={13} /> {locale === 'tr' ? 'Piksel' : 'Pixel'}
          </button>
        </div>
      </div>

      {/* Right: AI Studio, MCP Status, Prototype, Export & Language */}
      <div className="toolbar-right">
        <button className="action-pill ai-accent" onClick={() => setModalOpen('ai', true)}>
          <Sparkles size={13} color="#fb7185" />
          AI Logo
        </button>

        <button className="action-pill emerald" onClick={() => setModalOpen('mcp', true)}>
          <span className="pulse-dot" />
          MCP {mcpConnectedClients > 0 ? `(${mcpConnectedClients})` : ''}
        </button>

        <button className="action-pill" onClick={() => setModalOpen('prototype', true)}>
          <Play size={13} color="#1db7f5" />
          {locale === 'tr' ? 'Prototip' : 'Play'}
        </button>

        <button className="action-pill primary" onClick={() => setModalOpen('export', true)}>
          <Download size={13} />
          Export
        </button>

        <button
          className="icon-btn no-drag"
          style={{ border: '1px solid var(--border-subtle)', padding: '0 7px', height: 29 }}
          onClick={() => setLocale(locale === 'tr' ? 'en' : 'tr')}
          title="Türkçe / English"
        >
          <Languages size={13} color="#1db7f5" />
          <span style={{ fontSize: 10.5, fontWeight: 700 }}>{locale.toUpperCase()}</span>
        </button>
      </div>
    </header>
  );
});
