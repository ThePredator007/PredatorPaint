import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FolderOutput, X } from 'lucide-react';
import { SceneNode } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import { exportNodeToSvg } from '../../export/svgExporter';
import { renderNodeToRasterDataUrl } from '../../export/rasterExporter';
import { exportNodeToWebHtmlCss } from '../../export/webCssExporter';
import { exportNodeToUnityBundle, unityBundleFiles } from '../../export/unityExporter';
import {
  buildGameCharacterBundle,
  buildVfx3dBundle,
  buildVfxSkillBundle,
  skillStages,
} from '../../export/gameCharacterExporter';
import { buildPixelSpriteSheetBundle } from '../../export/pixelExporter';
import { rgbaBufferToPngDataUrl } from '../../engine/spriteExtractor';
import {
  buildUnityCutsceneManifest,
  exportTimelineToSpriteSheetBundle,
  exportTimelineToWebmDataUrl,
} from '../../export/animationExporter';
import { translations } from '../../i18n/translations';

type ExportFormat =
  | 'unity-bundle'
  | 'vfx-unity-2d'
  | 'vfx-unity-3d'
  | 'pixel-spritesheet'
  | 'animation-spritesheet'
  | 'animation-webm'
  | 'png'
  | 'svg'
  | 'webp'
  | 'pdf'
  | 'html-css';

export const ExportModal: React.FC = React.memo(() => {
  const isExportModalOpen = useEditorStore((s) => s.isExportModalOpen);
  if (!isExportModalOpen) return null;
  return <ExportModalInner />;
});

const ExportModalInner: React.FC = () => {
  const { project, locale, selectedIds, setModalOpen } = useEditorStore();
  const t = translations[locale];

  const activePage = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
  const candidateNodes: SceneNode[] = useMemo(() => {
    const list: SceneNode[] = [];
    for (const rid of activePage?.rootIds ?? []) {
      const rn = project.nodes[rid];
      if (!rn) continue;
      list.push(rn);
      for (const cid of rn.childIds) {
        const cn = project.nodes[cid];
        if (
          cn &&
          (cn.spriteClips?.paintedVfx ||
            cn.type === 'pixel-sprite' ||
            (cn.type === 'group' && skillStages(cn, project).length > 0))
        ) {
          list.push(cn);
        }
      }
    }
    if (selectedIds[0] && project.nodes[selectedIds[0]] && !list.some((n) => n.id === selectedIds[0])) {
      list.unshift(project.nodes[selectedIds[0]]);
    }
    return list;
  }, [activePage, project, selectedIds]);

  const [targetId, setTargetId] = useState<string>('');
  const [format, setFormat] = useState<ExportFormat>('unity-bundle');
  const [scale, setScale] = useState<number>(2);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const targetNode =
    project.nodes[targetId] ??
    (selectedIds[0] ? project.nodes[selectedIds[0]] : undefined) ??
    candidateNodes[0];

  if (!targetNode) return null;

  const previewText = (() => {
    if (format === 'svg') return exportNodeToSvg(targetNode, project);
    if (format === 'html-css') {
      const w = exportNodeToWebHtmlCss(targetNode, project);
      return `/* === styles.css === */\n${w.css}\n\n<!-- === index.html === -->\n${w.html}`;
    }
    if (format === 'unity-bundle') {
      const u = exportNodeToUnityBundle(targetNode, project, scale);
      return `<!-- === ${targetNode.name}.uxml === -->\n${u.uxml}\n\n/* === ${targetNode.name}.uss === */\n${u.uss}\n\n// === ugui-layout.json ===\n${u.uguiJson}`;
    }
    if (format === 'vfx-unity-2d' || format === 'vfx-unity-3d') {
      const isSkill = targetNode.type === 'group' && skillStages(targetNode, project).length > 0;
      const hasPainted = Boolean(targetNode.spriteClips?.paintedVfx) || isSkill;
      const hasClips = Boolean(targetNode.spriteClips && Object.keys(targetNode.spriteClips.clips).length > 0);
      if (!hasPainted && !(format === 'vfx-unity-2d' && hasClips)) {
        return locale === 'tr'
          ? 'Bu format için lütfen bir Boyalı VFX, Yetenek Zinciri (Skill) veya Karakter katmanı seçin.'
          : 'Please select a Painted VFX, Skill Chain, or Character layer for this format.';
      }
      return `Unity 6 ${format === 'vfx-unity-3d' ? '3D Billboard + ParticleSystem' : '2D Sprite + HDR Glow Shader + Camera Shake'} Prefab Bundle → ${targetNode.name}`;
    }
    if (format === 'pixel-spritesheet') {
      if (targetNode.type !== 'pixel-sprite' || !targetNode.pixelSprite) {
        return locale === 'tr'
          ? 'Bu format için lütfen bir Piksel VFX veya Piksel Karakter katmanı seçin.'
          : 'Please select a Pixel VFX or Pixel Character layer for this format.';
      }
      const b = buildPixelSpriteSheetBundle(targetNode.name, targetNode.pixelSprite, { scale: Math.max(1, Math.round(scale)) });
      return b.asepriteJson;
    }
    if (format === 'animation-spritesheet' && activePage?.timeline) {
      const tl = activePage.timeline;
      const cols = Math.min(4, tl.totalFrames);
      const rows = Math.ceil(tl.totalFrames / cols);
      return buildUnityCutsceneManifest(
        targetNode,
        tl,
        cols,
        rows,
        Math.round(targetNode.width * 0.5),
        Math.round(targetNode.height * 0.5)
      );
    }
    return `${format.toUpperCase()} (${Math.round(targetNode.width * scale)} x ${Math.round(targetNode.height * scale)} px)`;
  })();

  const handleExport = async () => {
    setStatusMsg('Hazırlanıyor...');
    const safeBase = targetNode.name.replace(/[^a-zA-Z0-9_-]/g, '_') || targetNode.id;
    const api = window.predatorDesktop;
    if (!api) return;

    if (format === 'vfx-unity-2d' || format === 'vfx-unity-3d') {
      try {
        const isSkill = targetNode.type === 'group' && skillStages(targetNode, project).length > 0;
        const threeDOpts = {
          height: 1.8,
          particles: 'auto' as const,
          toPng: (pic: { width: number; height: number; data: Uint8ClampedArray }) => rgbaBufferToPngDataUrl(pic),
        };
        const bundle = isSkill
          ? buildVfxSkillBundle(targetNode, project, format === 'vfx-unity-3d' ? { threeD: threeDOpts } : {})
          : format === 'vfx-unity-3d'
            ? buildVfx3dBundle(targetNode, threeDOpts)
            : buildGameCharacterBundle(targetNode, project, { includePlayableHtml: true });
        const res = await api.exportFilesDialog(`${safeBase}_Unity${format === 'vfx-unity-3d' ? '3D' : '2D'}`, bundle.files);
        if (res.savedDir) setStatusMsg(`Unity VFX Paketi Kaydedildi: ${res.savedDir}`);
        else setStatusMsg('');
      } catch (err: any) {
        setStatusMsg(err?.message ?? String(err));
      }
      return;
    }

    if (format === 'pixel-spritesheet') {
      if (!targetNode.pixelSprite) {
        setStatusMsg('Lütfen bir Piksel VFX / Sprite katmanı seçin.');
        return;
      }
      const b = buildPixelSpriteSheetBundle(safeBase, targetNode.pixelSprite, { scale: Math.max(1, Math.round(scale)) });
      const res = await api.exportFilesDialog(`${safeBase}_PixelUnity`, [
        { filename: `${safeBase}_sheet.png`, base64DataUrl: b.pngDataUrl },
        { filename: `${safeBase}_aseprite.json`, content: b.asepriteJson },
        { filename: `Editor/PredatorPixelImporter_${safeBase}.cs`, content: b.unityImporterCs },
      ]);
      if (res.savedDir) setStatusMsg(`Piksel Sprite Sheet + Unity Paketi Kaydedildi: ${res.savedDir}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'animation-spritesheet') {
      const tl = useEditorStore.getState().ensureTimeline();
      const bundle = await exportTimelineToSpriteSheetBundle(targetNode, project, tl, scale >= 2 ? 1 : 0.5, true);
      const res = await api.exportFilesDialog(`${safeBase}_Cutscene`, [
        { filename: `${safeBase}_spritesheet.png`, base64DataUrl: bundle.spriteSheetPngDataUrl },
        { filename: `${safeBase}_cutscene_unity.json`, content: bundle.unityCutsceneJson },
        ...bundle.framePngs,
      ]);
      if (res.savedDir) setStatusMsg(`Sprite Sheet + Kare Dizisi Kaydedildi: ${res.savedDir}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'animation-webm') {
      const tl = useEditorStore.getState().ensureTimeline();
      const webmDataUrl = await exportTimelineToWebmDataUrl(targetNode, project, tl, 1);
      const res = await api.saveSingleExport(`${safeBase}_cutscene.webm`, { base64DataUrl: webmDataUrl });
      if (res.filePath) setStatusMsg(`WebM Video Kaydedildi: ${res.filePath}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'unity-bundle') {
      const bundle = exportNodeToUnityBundle(targetNode, project, scale);
      const pngDataUrl = await renderNodeToRasterDataUrl(targetNode, project, 'png', scale);
      const res = await api.exportFilesDialog(safeBase, [
        { filename: `${safeBase}.uxml`, content: bundle.uxml },
        { filename: `${safeBase}.uss`, content: bundle.uss },
        { filename: `${safeBase}.ugui.json`, content: bundle.uguiJson },
        { filename: `${safeBase}_preview.png`, base64DataUrl: pngDataUrl },
        ...(await unityBundleFiles(bundle, targetNode, project, scale)),
      ]);
      if (res.savedDir) setStatusMsg(`Kaydedildi: ${res.savedDir}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'svg') {
      const svg = exportNodeToSvg(targetNode, project);
      const res = await api.saveSingleExport(`${safeBase}.svg`, { content: svg });
      if (res.filePath) setStatusMsg(`Kaydedildi: ${res.filePath}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'html-css') {
      const web = exportNodeToWebHtmlCss(targetNode, project);
      const res = await api.exportFilesDialog(safeBase, [
        { filename: 'index.html', content: web.html },
        { filename: 'styles.css', content: web.css },
      ]);
      if (res.savedDir) setStatusMsg(`Kaydedildi: ${res.savedDir}`);
      else setStatusMsg('');
      return;
    }

    if (format === 'pdf') {
      const svg = exportNodeToSvg(targetNode, project);
      const res = await api.exportSvgToPdf(`${safeBase}.pdf`, svg, targetNode.width, targetNode.height);
      if (res.filePath) setStatusMsg(`PDF Kaydedildi: ${res.filePath}`);
      else setStatusMsg('');
      return;
    }

    const dataUrl = await renderNodeToRasterDataUrl(targetNode, project, format, scale);
    const res = await api.saveSingleExport(`${safeBase}.${format}`, { base64DataUrl: dataUrl });
    if (res.filePath) setStatusMsg(`Kaydedildi: ${res.filePath}`);
    else setStatusMsg('');
  };

  return (
    <div className="modal-backdrop" onClick={() => setModalOpen('export', false)}>
      <div className="modal-card" style={{ width: 840 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <FolderOutput size={17} color="#1db7f5" />
            <strong style={{ fontSize: 14 }}>{t.exportTitle}</strong>
          </div>
          <button className="icon-btn" aria-label={t.close} title={t.close} onClick={() => setModalOpen('export', false)}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 110px', gap: 10 }}>
            <label className="field-label">
              {t.exportTargetNode}
              <select value={targetNode.id} onChange={(e) => setTargetId(e.target.value)}>
                {candidateNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({n.width}x{n.height})
                  </option>
                ))}
              </select>
            </label>

            <label className="field-label">
              {t.exportFormat}
              <select value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
                <option value="unity-bundle">Unity UI Paketi (UXML + USS + uGUI JSON + 9-Slice + UI FX C#)</option>
                <option value="vfx-unity-2d">Unity 2D VFX / Yetenek Paketi (Prefab + HDR Glow Shader + Shake C#)</option>
                <option value="vfx-unity-3d">Unity 3D VFX Paketi (Billboard Kartlar + ParticleSystem Prefab)</option>
                <option value="pixel-spritesheet">Piksel VFX / Karakter Paketi (Sprite Sheet + Unity 6 + Aseprite JSON)</option>
                <option value="animation-spritesheet">2D Çizgi Animasyon Paketi (Sprite Sheet + PNG Dizisi + Unity Cutscene JSON)</option>
                <option value="animation-webm">Hikaye / Cutscene Video (.webm)</option>
                <option value="png">PNG Sprite / Görsel</option>
                <option value="svg">SVG Saf Vektör (Logo / İkon)</option>
                <option value="webp">WebP Yüksek Sıkıştırma</option>
                <option value="pdf">PDF Vektör Doküman</option>
                <option value="html-css">HTML + Flexbox CSS</option>
              </select>
            </label>

            <label className="field-label">
              {t.exportScale}
              <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
                <option value={1}>1x</option>
                <option value={2}>2x (HD)</option>
                <option value={4}>4x (4K)</option>
              </select>
            </label>
          </div>

          <textarea
            readOnly
            value={previewText}
            rows={12}
            className="code-box"
          />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {statusMsg && (
                <>
                  <CheckCircle2 size={14} /> {statusMsg}
                </>
              )}
            </span>
            <button className="action-pill primary" style={{ height: 36, padding: '0 18px' }} onClick={handleExport}>
              <Download size={15} /> {t.exportNow}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
