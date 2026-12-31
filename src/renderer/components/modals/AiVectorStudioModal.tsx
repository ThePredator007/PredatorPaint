import React, { useEffect, useState } from 'react';
import { Eye, ImagePlus, KeyRound, Layers, Sparkles, Wand2, X } from 'lucide-react';
import { TracedVectorLayer, vectorizeImageDataUrl } from '../../engine/imageVectorizer';
import { makeId, useEditorStore } from '../../store/editorStore';
import { translations } from '../../i18n/translations';

function createDemoRasterEmblemDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, 320, 320);

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(160, 26);
  ctx.lineTo(276, 78);
  ctx.lineTo(250, 214);
  ctx.lineTo(160, 294);
  ctx.lineTo(70, 214);
  ctx.lineTo(44, 78);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1e1b4b';
  ctx.beginPath();
  ctx.moveTo(160, 50);
  ctx.lineTo(252, 92);
  ctx.lineTo(230, 202);
  ctx.lineTo(160, 268);
  ctx.lineTo(90, 202);
  ctx.lineTo(68, 92);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.moveTo(176, 68);
  ctx.lineTo(116, 166);
  ctx.lineTo(162, 166);
  ctx.lineTo(140, 248);
  ctx.lineTo(208, 144);
  ctx.lineTo(162, 144);
  ctx.closePath();
  ctx.fill();

  return c.toDataURL('image/png');
}

export const AiVectorStudioModal: React.FC = () => {
  const locale = useEditorStore((s) => s.locale);
  const isAiModalOpen = useEditorStore((s) => s.isAiModalOpen);
  const setModalOpen = useEditorStore((s) => s.setModalOpen);
  const batchUpsertNodes = useEditorStore((s) => s.batchUpsertNodes);
  const createNode = useEditorStore((s) => s.createNode);
  const setPageReference = useEditorStore((s) => s.setPageReference);
  const t = translations[locale];

  const [tab, setTab] = useState<'trace' | 'generate'>('trace');
  const [sourceDataUrl, setSourceDataUrl] = useState<string>('');
  const [cleanedDataUrl, setCleanedDataUrl] = useState<string>('');
  const [tracedLayers, setTracedLayers] = useState<TracedVectorLayer[]>([]);
  const [removeBg, setRemoveBg] = useState<boolean>(true);
  const [highFidelity, setHighFidelity] = useState<boolean>(true);
  const [bgTolerance, setBgTolerance] = useState<number>(24);
  const [colorCount, setColorCount] = useState<number>(24);
  const [simplifyEps, setSimplifyEps] = useState<number>(0.6);

  const [prompt, setPrompt] = useState<string>(
    'Minimalist flat vector game guild emblem logo, glowing cyan wolf blade inside golden hexagonal crest, clean solid dark background, sharp silhouette'
  );
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [hasEncryptedKey, setHasEncryptedKey] = useState<boolean>(false);
  const [modelName, setModelName] = useState<string>('gemini-nano-banana-2.1');
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');

  useEffect(() => {
    if (!isAiModalOpen) return;
    // Migrate away any legacy plaintext localStorage key if present
    try {
      localStorage.removeItem('pp_gemini_key');
    } catch {
      // ignore
    }
    window.predatorDesktop?.hasSavedApiKey().then((res) => {
      setHasEncryptedKey(res.hasKey);
    });
    if (!sourceDataUrl) {
      setSourceDataUrl(createDemoRasterEmblemDataUrl());
    }
  }, [isAiModalOpen, sourceDataUrl]);

  useEffect(() => {
    if (!isAiModalOpen || !sourceDataUrl) return;
    let cancelled = false;
    vectorizeImageDataUrl(sourceDataUrl, 420, 420, {
      highFidelity,
      colorCount,
      removeBackground: removeBg,
      bgTolerance,
      simplifyEpsilon: simplifyEps,
      maxResolution: highFidelity ? 960 : 420,
    })
      .then((res) => {
        if (!cancelled) {
          setCleanedDataUrl(res.cleanedDataUrl);
          setTracedLayers(res.layers);
        }
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(`Trace error: ${err?.message ?? String(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [isAiModalOpen, sourceDataUrl, removeBg, highFidelity, bgTolerance, colorCount, simplifyEps]);

  if (!isAiModalOpen) return null;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceDataUrl(reader.result);
        setTab('trace');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCommitVectorsToScene = () => {
    if (tracedLayers.length === 0) return;
    const groupId = makeId('traced-logo');
    const nodesPayload: Array<Record<string, any>> = [
      {
        id: groupId,
        name: 'AI Vectorized Logo',
        type: 'frame',
        x: 220,
        y: 120,
        width: 420,
        height: 420,
        fills: [],
        strokes: [],
        clipContent: false,
      },
    ];

    tracedLayers.forEach((ly, idx) => {
      nodesPayload.push({
        id: makeId(`vec-layer-${idx + 1}`),
        name: `Vector Layer ${idx + 1} (${ly.colorHex})`,
        type: 'path',
        parentId: groupId,
        x: 0,
        y: 0,
        width: 420,
        height: 420,
        intrinsicPathWidth: 420,
        intrinsicPathHeight: 420,
        svgPath: ly.svgPath,
        fills: [{ id: makeId('f'), type: 'solid', enabled: true, color: ly.colorHex, opacity: 1 }],
        strokes: [],
      });
    });

    batchUpsertNodes(nodesPayload as any);
    setModalOpen('ai', false);
  };

  const handlePlaceReference = () => {
    if (!cleanedDataUrl && !sourceDataUrl) return;
    setPageReference({
      enabled: true,
      imageDataUrl: cleanedDataUrl || sourceDataUrl,
      name: 'AI Logo Reference',
      mode: 'side-by-side',
      x: -480,
      y: 100,
      width: 420,
      height: 420,
      opacity: 0.9,
    });
    setModalOpen('ai', false);
  };

  const handleInsertCleanPng = () => {
    if (!cleanedDataUrl && !sourceDataUrl) return;
    createNode({
      type: 'image',
      name: 'AI Logo PNG',
      x: 240,
      y: 140,
      width: 360,
      height: 360,
      imageUrl: cleanedDataUrl || sourceDataUrl,
      fills: [],
      strokes: [],
    });
    setModalOpen('ai', false);
  };

  const handleSaveKey = async () => {
    if (!window.predatorDesktop || !apiKeyInput.trim()) return;
    await window.predatorDesktop.saveApiKey(apiKeyInput.trim());
    setApiKeyInput('');
    setHasEncryptedKey(true);
    setStatusMsg(t.apiKeySavedEncrypted);
  };

  const handleGenerateAi = async () => {
    if (!prompt.trim() || !window.predatorDesktop) return;
    if (!hasEncryptedKey && !apiKeyInput.trim()) {
      setStatusMsg('Gemini API key missing.');
      return;
    }

    setIsBusy(true);
    setStatusMsg('Generating...');
    try {
      const res = await window.predatorDesktop.generateAiImage({
        apiKey: apiKeyInput.trim() || undefined,
        model: modelName,
        prompt: prompt.trim(),
      });
      if (apiKeyInput.trim()) {
        setApiKeyInput('');
        setHasEncryptedKey(true);
      }
      if (res.ok && res.dataUrl) {
        setSourceDataUrl(res.dataUrl);
        setTab('trace');
        setStatusMsg('');
      } else {
        setStatusMsg(`Error: ${res.error ?? 'Unknown error'}`);
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setModalOpen('ai', false)}>
      <div className="modal-card" style={{ width: 920 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Wand2 size={17} color="#fb7185" />
            <strong style={{ fontSize: 14 }}>{t.aiModalTitle}</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className={`action-pill ${tab === 'trace' ? 'primary' : ''}`} onClick={() => setTab('trace')}>
              <Layers size={14} /> {t.aiTraceTab}
            </button>
            <button className={`action-pill ${tab === 'generate' ? 'primary' : ''}`} onClick={() => setTab('generate')}>
              <Sparkles size={14} /> {t.aiGenerateTab}
            </button>
            <button className="icon-btn" aria-label={t.close} title={t.close} onClick={() => setModalOpen('ai', false)}>
              <X size={16} />
            </button>
          </div>
        </div>

        {tab === 'trace' ? (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <label className="action-pill primary" style={{ cursor: 'pointer' }}>
                <ImagePlus size={14} /> {t.uploadImage}
                <input type="file" accept="image/*" onChange={handleFileSelect} style={{ display: 'none' }} />
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} />
                <span>{t.removeBg}</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Tolerance:</span>
                <input
                  type="range"
                  min={10}
                  max={95}
                  value={bgTolerance}
                  onChange={(e) => setBgTolerance(Number(e.target.value))}
                  style={{ width: 75 }}
                />
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={highFidelity} onChange={(e) => setHighFidelity(e.target.checked)} />
                <span style={{ color: '#fbbf24', fontWeight: 700 }}>1:1 HD Logo</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>{t.colorCount}:</span>
                <select value={colorCount} onChange={(e) => setColorCount(Number(e.target.value))} style={{ width: 64 }}>
                  {[2, 4, 6, 8, 12, 16, 24, 32, 48, 64].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Smooth:</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.4}
                  step={0.1}
                  value={simplifyEps}
                  onChange={(e) => setSimplifyEps(Number(e.target.value))}
                  style={{ width: 75 }}
                />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div
                style={{
                  background: 'repeating-conic-gradient(#10131d 0% 25%, #181d2d 0% 50%) 50% / 20px 20px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  height: 330,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                }}
              >
                {cleanedDataUrl && (
                  <img src={cleanedDataUrl} alt="Cleaned" style={{ maxWidth: 270, maxHeight: 270, objectFit: 'contain' }} />
                )}
              </div>

              <div
                style={{
                  background: 'var(--bg-void)',
                  borderRadius: 10,
                  border: '1px solid var(--border-glow-cyan)',
                  height: 330,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                }}
              >
                <svg width={270} height={270} viewBox="0 0 420 420">
                  {tracedLayers.map((ly, i) => (
                    <path key={i} d={ly.svgPath} fill={ly.colorHex} />
                  ))}
                </svg>
                <div style={{ position: 'absolute', bottom: 8, display: 'flex', gap: 6 }}>
                  {tracedLayers.map((ly, i) => (
                    <span
                      key={i}
                      title={ly.colorHex}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        background: ly.colorHex,
                        border: '1px solid rgba(255,255,255,0.4)',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="action-pill" onClick={handlePlaceReference}>
                  <Eye size={14} color="#fbbf24" /> {t.placeAsRef}
                </button>
                <button className="action-pill" onClick={handleInsertCleanPng}>
                  PNG Layer
                </button>
              </div>
              <button className="action-pill primary" style={{ height: 38, padding: '0 20px' }} onClick={handleCommitVectorsToScene}>
                <Wand2 size={15} /> {t.traceNow}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 220px', gap: 10, alignItems: 'end' }}>
              <label className="field-label">
                Gemini API Key {hasEncryptedKey ? `(${t.apiKeySavedEncrypted})` : ''}
                <input
                  type="password"
                  placeholder={hasEncryptedKey ? '•••••••••••••••• (safeStorage)' : 'AIzaSy...'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                />
              </label>
              <button className="action-pill" style={{ height: 30 }} onClick={handleSaveKey}>
                <KeyRound size={13} color="#34d399" /> {t.saveApiKeyBtn}
              </button>
              <label className="field-label">
                Model
                <select value={modelName} onChange={(e) => setModelName(e.target.value)}>
                  <option value="gemini-nano-banana-2.1">gemini-nano-banana-2.1</option>
                  <option value="gemini-3.1-flash-image">gemini-3.1-flash-image</option>
                  <option value="gemini-2.5-flash-image">gemini-2.5-flash-image</option>
                </select>
              </label>
            </div>

            <label className="field-label">
              Prompt
              <textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            </label>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <span style={{ color: '#fbbf24' }}>{statusMsg}</span>
              <button
                className="action-pill primary"
                style={{ height: 38, padding: '0 20px' }}
                disabled={isBusy}
                onClick={handleGenerateAi}
              >
                <Sparkles size={15} /> {isBusy ? '...' : t.generateAiBtn}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
