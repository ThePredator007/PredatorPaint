import React, { useEffect, useState } from 'react';
import { Check, Copy, Cpu, PlugZap, Terminal, X } from 'lucide-react';
import { BRIDGE_PORT } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';
import { PredatorLogo } from '../brand/PredatorLogo';

export const McpHubModal: React.FC = React.memo(() => {
  const isMcpModalOpen = useEditorStore((s) => s.isMcpModalOpen);
  if (!isMcpModalOpen) return null;
  return <McpHubModalInner />;
});

const McpHubModalInner: React.FC = () => {
  const locale = useEditorStore((s) => s.locale);
  const mcpConnectedClients = useEditorStore((s) => s.mcpConnectedClients);
  const mcpLogs = useEditorStore((s) => s.mcpLogs);
  const setModalOpen = useEditorStore((s) => s.setModalOpen);
  const t = translations[locale];
  const [mcpScriptPath, setMcpScriptPath] = useState<string>('dist-mcp/index.js');
  const [installMsg, setInstallMsg] = useState<string>('');
  const [copiedCmd, setCopiedCmd] = useState<boolean>(false);

  useEffect(() => {
    if (window.predatorDesktop) {
      window.predatorDesktop.getMcpServerInfo().then((info) => {
        setMcpScriptPath(info.mcpEntryPath);
      });
    }
  }, []);

  const claudeCodeCommand = `claude mcp add predatorpaint -s user -- node "${mcpScriptPath}"`;

  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        predatorpaint: {
          command: 'node',
          args: [mcpScriptPath],
        },
      },
    },
    null,
    2
  );

  const handleInstall = async (target: 'antigravity' | 'claude') => {
    if (!window.predatorDesktop) return;
    const res = await window.predatorDesktop.installMcpConfig(target);
    if (res.ok) {
      setInstallMsg(`${t.connectedSuccess} → ${res.configPath}`);
    } else {
      setInstallMsg(`Error: ${res.error}`);
    }
  };

  const handleCopyClaudeCode = async () => {
    await navigator.clipboard.writeText(claudeCodeCommand);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  return (
    <div className="modal-backdrop" onClick={() => setModalOpen('mcp', false)}>
      <div className="modal-card" style={{ width: 780 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <PredatorLogo variant="mark" size={24} />
            <Cpu size={16} color="#34d399" />
            <strong style={{ fontSize: 13.5 }}>{t.mcpTitle}</strong>
            <span className="status-chip">
              ws://127.0.0.1:{BRIDGE_PORT} • {mcpConnectedClients} client(s)
            </span>
          </div>
          <button className="icon-btn" aria-label={t.close} title={t.close} onClick={() => setModalOpen('mcp', false)}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ color: '#cbd5e1', lineHeight: 1.5 }}>{t.mcpDesc}</div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              className="action-pill primary"
              style={{ flex: 1, justifyContent: 'center', height: 38 }}
              onClick={() => handleInstall('antigravity')}
            >
              <PlugZap size={15} /> {t.connectAntigravity}
            </button>
            <button
              className="action-pill"
              style={{ flex: 1, justifyContent: 'center', height: 38 }}
              onClick={() => handleInstall('claude')}
            >
              <PlugZap size={15} color="#f59e0b" /> {t.connectClaude}
            </button>
          </div>

          {/* Claude Code 1-Command Registration */}
          <div>
            <div className="section-header">
              <span>{t.claudeCodeCmdTitle}</span>
              <button className="action-pill" style={{ height: 24, fontSize: 11 }} onClick={handleCopyClaudeCode}>
                <Copy size={12} /> {copiedCmd ? t.copied : t.copyCmd}
              </button>
            </div>
            <input
              readOnly
              value={claudeCodeCommand}
              className="code-box"
              style={{ fontSize: 11.5 }}
            />
          </div>

          {installMsg && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                color: '#6ee7b7',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Check size={15} /> {installMsg}
            </div>
          )}

          <div>
            <div className="section-header">
              <span>JSON Config (mcp_config.json / claude_desktop_config.json)</span>
            </div>
            <textarea
              readOnly
              rows={6}
              value={configSnippet}
              className="code-box"
            />
          </div>

          <div>
            <div className="section-header">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} color="#38bdf8" /> {t.recentAiActions}
              </span>
            </div>
            <div
              style={{
                maxHeight: 140,
                overflowY: 'auto',
                background: 'var(--bg-code)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 8,
                padding: 8,
              }}
            >
              {mcpLogs.length === 0 ? (
                <div style={{ color: '#64748b', padding: 8 }}>{t.noAiActions}</div>
              ) : (
                mcpLogs.map((lg) => (
                  <div
                    key={lg.id}
                    style={{
                      display: 'flex',
                      gap: 8,
                      padding: '4px 6px',
                      borderBottom: '1px solid #111827',
                      fontFamily: 'Consolas, monospace',
                      fontSize: 11,
                    }}
                  >
                    <span style={{ color: '#64748b' }}>[{lg.timestamp}]</span>
                    <strong style={{ color: lg.status === 'ok' ? '#38bdf8' : '#ef4444' }}>{lg.tool}</strong>
                    <span style={{ color: '#cbd5e1' }}>{lg.summary}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
