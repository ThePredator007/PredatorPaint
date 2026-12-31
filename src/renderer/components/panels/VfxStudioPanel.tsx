import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Flame,
  Layers,
  AlertTriangle,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  DrawingLook,
  EmitterPresetName,
  PaintedVfxLayer,
  SceneNode,
} from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import {
  checkPaintedVfx,
  composePaintedVfxFromPrompt,
  createEmitterInStudio,
  createPaintedVfxInStudio,
  createPixelVfxInStudio,
  createVfxSkillInStudio,
  generateAiPixelVfxInStudio,
  PAINTED_LAYER_TYPES,
  PAINTED_VFX_CATEGORIES,
  PAINTED_VFX_PRESETS,
  updatePaintedVfxInStudio,
  VFX_ELEMENTS,
  VFX_LOOKS,
} from '../../bridge/vfxCommands';
import { VfxElement } from '../../engine/paintedVfx';
import { SKILL_KINDS, SkillKind } from '../../engine/vfxSkill';
import { EMITTER_PRESET_LIST } from '../../engine/emitterPresets';
import {
  PIXEL_VFX_ELEMENTS,
  PIXEL_VFX_PRESETS,
  PixelVfxElement,
  PixelVfxPreset,
} from '../../engine/pixelVfxGenerator';
import {
  buildGameCharacterBundle,
  buildVfx3dBundle,
  buildVfxSkillBundle,
  skillStages,
} from '../../export/gameCharacterExporter';
import { rgbaBufferToPngDataUrl } from '../../engine/spriteExtractor';
import { runUiFx } from '../../bridge/uiFxCommands';

const PRESET_TR_LABELS: Record<string, string> = {
  slash: 'Kılıç İzi (Slash)',
  'dagger-slash': 'Çift Hançer (Dagger)',
  'axe-cleave': 'Balta Yarma (Axe)',
  'spear-thrust': 'Mızrak Saplama (Spear)',
  'claw-swipe': 'Üçlü Pençe (Claw)',
  combo: '3\'lü Kombo (Combo)',
  impact: 'Çarpışma (Impact)',
  'blood-hit': 'Kanlı Darbe (Blood)',
  'muzzle-flash': 'Namlu Alevi (Muzzle)',
  explosion: 'Patlama (Explosion)',
  meteor: 'Meteor Yağmuru',
  beam: 'Enerji Işını (Beam)',
  projectile: 'Ateş/Büyü Topu',
  'ice-burst': 'Buz Patlaması',
  'lightning-strike': 'Yıldırım Düşmesi',
  'chain-lightning': 'Zincir Yıldırım',
  tornado: 'Hortum (Tornado)',
  'water-splash': 'Su Sıçraması',
  earthquake: 'Deprem & Kaya',
  blizzard: 'Tipi & Buz Fırtınası',
  heal: 'Şifa & İyileştirme',
  'magic-circle': 'Büyü Çemberi',
  teleport: 'Işınlanma (Teleport)',
  'level-up': 'Seviye Atlama',
  shield: 'Enerji Kalkanı',
  aura: 'Güç Aurası',
  'poison-cloud': 'Zehir Bulutu',
  burning: 'Yanma Durumu',
  frozen: 'Donma Durumu',
  poisoned: 'Zehirlenme',
  bleeding: 'Kanama',
  stunned: 'Sersemleme',
  sleeping: 'Uyku (Zzz)',
  buff: 'Güçlenme (Buff)',
  debuff: 'Zayıflama (Debuff)',
  flame: 'Kamp Alevi',
  torch: 'Meşale Alevi',
  waterfall: 'Şelale',
  fog: 'Çöken Sis',
  snow: 'Kar Yağışı',
  ash: 'Uçuşan Kül & Kor',
  dust: 'Toz Bulutu',
  portal: 'Boyut Portalı',
};

const ELEMENT_LIST = Object.keys(VFX_ELEMENTS) as VfxElement[];

export const VfxStudioPanel: React.FC<{ node?: SceneNode }> = ({ node }) => {
  const locale = useEditorStore((s) => s.locale);
  const project = useEditorStore((s) => s.project);
  const isTr = locale === 'tr';

  const [activeTab, setActiveTab] = useState<'painted' | 'custom' | 'skill' | 'particles'>('painted');
  const [categoryId, setCategoryId] = useState<string>('spells');
  const [preset, setPreset] = useState<string>('explosion');
  const [element, setElement] = useState<VfxElement>('fire');
  const [look, setLook] = useState<DrawingLook>('soft');
  const [gridSize, setGridSize] = useState<number>(192);
  const [blendMode, setBlendMode] = useState<SceneNode['blendMode']>('normal');
  const [attachCharId, setAttachCharId] = useState<string>('');

  // Custom prompt composer state
  const [customPrompt, setCustomPrompt] = useState<string>(
    'mor yıldırım sütunu, yerde büyü çemberi, dönen enerji şeritleri ve şok halkası'
  );
  const [newLayerType, setNewLayerType] = useState<PaintedVfxLayer['type']>('ring');
  const [expandedLayerIdx, setExpandedLayerIdx] = useState<number | null>(0);

  // Skill Chain state
  const [skillKind, setSkillKind] = useState<SkillKind>('projectile');
  const [skillSize, setSkillSize] = useState<number>(1.0);
  const [skillName, setSkillName] = useState<string>('');

  // Particles & Pixel VFX quick state
  const [emitterPreset, setEmitterPreset] = useState<EmitterPresetName>('embers');
  const [pxPreset, setPxPreset] = useState<PixelVfxPreset>('explosion');
  const [pxElement, setPxElement] = useState<PixelVfxElement>('default');
  const [pxGrid, setPxGrid] = useState<number>(48);
  const [aiVfxPrompt, setAiVfxPrompt] = useState<string>('golden divine sword slash shockwave with sparks');
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const paintedRecipe = node?.spriteClips?.paintedVfx;
  const isSkillGroup = Boolean(node && node.type === 'group' && skillStages(node, project).length > 0);

  // Available 3D-rendered painted characters in project for attachment
  const paintedCharacters = useMemo(
    () =>
      Object.values(project.nodes).filter((n) => Boolean(n.spriteClips?.render3d && n.spriteClips.render3d.style === 'painted')),
    [project.nodes]
  );

  const qualityReport = useMemo(() => {
    if (!paintedRecipe) return null;
    try {
      return checkPaintedVfx(paintedRecipe);
    } catch {
      return null;
    }
  }, [paintedRecipe]);

  const currentCat = PAINTED_VFX_CATEGORIES.find((c) => c.id === categoryId) ?? PAINTED_VFX_CATEGORIES[0];

  const handleCreatePresetVfx = () => {
    try {
      const charNode = attachCharId ? project.nodes[attachCharId] : undefined;
      const defaultClip = charNode
        ? [...new Set(Object.keys(charNode.spriteClips?.clips ?? {}).map((k) => k.replace(/_[A-Z]+$/, '')))][0]
        : undefined;
      const created = createPaintedVfxInStudio({
        preset,
        element,
        look,
        gridSize,
        blendMode,
        attachTo: charNode?.id,
        clip: defaultClip,
      });
      setStatusMsg(
        isTr
          ? `"${created.name}" oluşturuldu ve canlı oynatılıyor!`
          : `Created & playing "${created.name}"!`
      );
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    }
  };

  const handleCreateCustomPromptVfx = () => {
    try {
      const composed = composePaintedVfxFromPrompt(customPrompt, element);
      const created = createPaintedVfxInStudio({
        name: `Özel VFX • ${customPrompt.slice(0, 22)}`,
        layers: composed.layers,
        element: composed.element,
        look,
        frames: composed.frames,
        fps: composed.fps,
        loop: composed.loop,
        gridSize,
        blendMode,
      });
      setStatusMsg(
        isTr
          ? `Özel Efekt üretildi: ${composed.summary} (${created.name})`
          : `Custom VFX built: ${composed.summary}`
      );
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    }
  };

  const handleCreateSkillChain = () => {
    try {
      const grp = createVfxSkillInStudio({
        kind: skillKind,
        element,
        look,
        size: skillSize,
        name: skillName || undefined,
        gridSize: Math.min(224, gridSize),
      });
      setStatusMsg(
        isTr
          ? `4 aşamalı yetenek zinciri oluşturuldu: "${grp.name}"`
          : `Created skill chain: "${grp.name}"`
      );
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    }
  };

  const handleAddLayerToSelected = () => {
    if (!node || !paintedRecipe) return;
    const pal = VFX_ELEMENTS[element];
    const nextLayers = structuredClone(paintedRecipe.layers);
    const newL: PaintedVfxLayer = {
      name: `${newLayerType}-${nextLayers.length + 1}`,
      type: newLayerType,
      colors: [...(newLayerType === 'smoke' || newLayerType === 'mist' ? pal.smoke : pal.colors)],
      size:
        newLayerType === 'sparks' || newLayerType === 'trails' || newLayerType === 'ribbon'
          ? 0.04
          : newLayerType === 'rays' || newLayerType === 'beam' || newLayerType === 'thrust'
            ? 0.14
            : 0.65,
      count: 10,
      spread: 0.55,
      rise: newLayerType === 'fire' || newLayerType === 'smoke' || newLayerType === 'rays' || newLayerType === 'ribbon' ? 0.8 : 0.2,
      up: newLayerType === 'slash' || newLayerType === 'beam' ? 0.5 : 0.15,
      halo: 0.5,
      outline: newLayerType === 'fire' || newLayerType === 'shards',
    };
    nextLayers.push(newL);
    updatePaintedVfxInStudio(node.id, { layers: nextLayers });
    setExpandedLayerIdx(nextLayers.length - 1);
  };

  const handlePatchSelectedLayer = (idx: number, patch: Partial<PaintedVfxLayer>) => {
    if (!node || !paintedRecipe) return;
    const next = structuredClone(paintedRecipe.layers);
    if (!next[idx]) return;
    next[idx] = { ...next[idx], ...patch };
    updatePaintedVfxInStudio(node.id, { layers: next });
  };

  const handleMoveSelectedLayer = (idx: number, dir: -1 | 1) => {
    if (!node || !paintedRecipe) return;
    const target = idx + dir;
    if (target < 0 || target >= paintedRecipe.layers.length) return;
    const next = structuredClone(paintedRecipe.layers);
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    updatePaintedVfxInStudio(node.id, { layers: next });
    setExpandedLayerIdx(target);
  };

  const handleRemoveSelectedLayer = (idx: number) => {
    if (!node || !paintedRecipe || paintedRecipe.layers.length <= 1) return;
    const next = structuredClone(paintedRecipe.layers);
    next.splice(idx, 1);
    updatePaintedVfxInStudio(node.id, { layers: next });
    setExpandedLayerIdx(null);
  };

  const handleExportUnityVfx = async (mode: '2d' | '3d') => {
    if (!node || !window.predatorDesktop) return;
    try {
      const safeBase = (node.name || node.id).replace(/[^a-zA-Z0-9_-]/g, '_') || 'PredatorVFX';
      const threeDOpts = {
        height: 1.8,
        particles: 'auto' as const,
        toPng: (pic: { width: number; height: number; data: Uint8ClampedArray }) => rgbaBufferToPngDataUrl(pic),
      };

      const bundle = isSkillGroup
        ? buildVfxSkillBundle(node, project, mode === '3d' ? { threeD: threeDOpts } : {})
        : mode === '3d'
          ? buildVfx3dBundle(node, threeDOpts)
          : buildGameCharacterBundle(node, project, { includePlayableHtml: true });

      const res = await window.predatorDesktop.exportFilesDialog(
        `${safeBase}_Unity${mode.toUpperCase()}`,
        bundle.files
      );
      if (res?.savedDir) {
        setStatusMsg(isTr ? `Unity ${mode.toUpperCase()} VFX aktarıldı: ${res.savedDir}` : `Exported Unity ${mode.toUpperCase()} VFX: ${res.savedDir}`);
      }
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    }
  };

  const handleAutoScreenUiFx = () => {
    try {
      const page = project.pages.find((p) => p.id === project.activePageId) ?? project.pages[0];
      const targetId =
        node?.type === 'frame'
          ? node.id
          : page?.rootIds.find((id) => project.nodes[id]?.type === 'frame');
      if (!targetId) {
        setStatusMsg(isTr ? 'Önce sahnede bir UI Frame / Ekran seçin.' : 'Select a UI Frame / Screen first.');
        return;
      }
      const res = runUiFx({ op: 'auto', nodeId: targetId });
      const count = 'effects' in res ? (res.effects?.length ?? 0) : 0;
      useEditorStore.getState().setIsPlayingAnimation(true);
      setStatusMsg(
        isTr
          ? `${count} adet otomatik UI efekti eklendi ve oynatılıyor!`
          : `Applied & playing ${count} UI FX!`
      );
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* ACTIVE PAINTED VFX / SKILL LIVE INSPECTOR */}
      {(paintedRecipe || isSkillGroup) && node && (
        <div className="panel-section" style={{ border: '1px solid rgba(251, 146, 60, 0.35)', borderRadius: 8 }}>
          <div className="section-header" style={{ marginBottom: 6 }}>
            <span style={{ color: '#fb923c', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Flame size={13} />
              {isSkillGroup
                ? isTr
                  ? `Seçili Yetenek: ${node.name}`
                  : `Selected Skill: ${node.name}`
                : isTr
                  ? `Canlı VFX Düzenleyici (${paintedRecipe!.layers.length} Katman)`
                  : `Live VFX Editor (${paintedRecipe!.layers.length} Layers)`}
            </span>
          </div>

          {paintedRecipe && (
            <>
              {/* Quality Verdict Badge */}
              {qualityReport && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 8px',
                    borderRadius: 6,
                    marginBottom: 8,
                    fontSize: 10.5,
                    background: qualityReport.pass ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.14)',
                    border: `1px solid ${qualityReport.pass ? 'rgba(16, 185, 129, 0.35)' : 'rgba(245, 158, 11, 0.4)'}`,
                    color: qualityReport.pass ? '#6ee7b7' : '#fde68a',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                    {qualityReport.pass ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                    {isTr ? 'VFX Kalite Puanı:' : 'VFX Quality:'} {qualityReport.score}/100
                  </span>
                  <span>{qualityReport.seconds}s • Zirve %{Math.round(qualityReport.peakAt * 100)}</span>
                </div>
              )}

              {/* Timing & Drawing Look Controls */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5, marginBottom: 6 }}>
                <label className="field-label" style={{ fontSize: 10 }}>
                  {isTr ? 'Çizim Stili' : 'Style'}
                  <select
                    value={paintedRecipe.look ?? 'soft'}
                    onChange={(e) => updatePaintedVfxInStudio(node.id, { look: e.target.value as DrawingLook })}
                  >
                    {VFX_LOOKS.map((lk) => (
                      <option key={lk} value={lk}>{lk}</option>
                    ))}
                  </select>
                </label>
                <label className="field-label" style={{ fontSize: 10 }}>
                  {isTr ? 'Kare' : 'Frames'}
                  <input
                    type="number"
                    min={4}
                    max={32}
                    value={paintedRecipe.frames}
                    onChange={(e) =>
                      updatePaintedVfxInStudio(node.id, { frames: Math.max(4, Math.min(32, Number(e.target.value))) })
                    }
                  />
                </label>
                <label className="field-label" style={{ fontSize: 10 }}>
                  FPS
                  <input
                    type="number"
                    min={6}
                    max={30}
                    value={paintedRecipe.fps}
                    onChange={(e) =>
                      updatePaintedVfxInStudio(node.id, { fps: Math.max(6, Math.min(30, Number(e.target.value))) })
                    }
                  />
                </label>
              </div>

              {/* 1-Click Element Recolor Bar */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                {ELEMENT_LIST.map((el) => (
                  <button
                    key={el}
                    title={`${isTr ? 'Element Rengi:' : 'Recolor:'} ${el}`}
                    onClick={() => updatePaintedVfxInStudio(node.id, { element: el })}
                    style={{
                      width: 19,
                      height: 19,
                      borderRadius: 4,
                      background: `linear-gradient(135deg, ${VFX_ELEMENTS[el].colors[0]}, ${VFX_ELEMENTS[el].colors[2]})`,
                      border: '1px solid rgba(255,255,255,0.35)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>

              {/* Layer Stack List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 270, overflowY: 'auto', paddingRight: 2 }}>
                {paintedRecipe.layers.map((ly, idx) => {
                  const isOpen = expandedLayerIdx === idx;
                  return (
                    <div
                      key={`${ly.name}-${idx}`}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '5px 7px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                        <span
                          style={{ cursor: 'pointer', display: 'inline-flex' }}
                          onClick={() => setExpandedLayerIdx(isOpen ? null : idx)}
                        >
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </span>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            background: ly.colors[1] ?? ly.colors[0] ?? '#fff',
                            flexShrink: 0,
                          }}
                        />
                        <strong
                          style={{ flex: 1, cursor: 'pointer', opacity: ly.hidden ? 0.45 : 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          onClick={() => setExpandedLayerIdx(isOpen ? null : idx)}
                        >
                          {ly.name} <span style={{ color: '#94a3b8', fontWeight: 400 }}>({ly.type})</span>
                        </strong>
                        <button
                          className="icon-btn"
                          style={{ height: 18, padding: '0 3px' }}
                          onClick={() => handleMoveSelectedLayer(idx, -1)}
                          disabled={idx === 0}
                        >
                          <ArrowUp size={10} />
                        </button>
                        <button
                          className="icon-btn"
                          style={{ height: 18, padding: '0 3px' }}
                          onClick={() => handleMoveSelectedLayer(idx, 1)}
                          disabled={idx === paintedRecipe.layers.length - 1}
                        >
                          <ArrowDown size={10} />
                        </button>
                        <button
                          className="icon-btn"
                          style={{ height: 18, padding: '0 3px' }}
                          onClick={() => handlePatchSelectedLayer(idx, { hidden: !ly.hidden })}
                        >
                          {ly.hidden ? <EyeOff size={11} color="#64748b" /> : <Eye size={11} />}
                        </button>
                        {paintedRecipe.layers.length > 1 && (
                          <button
                            className="icon-btn"
                            style={{ height: 18, padding: '0 3px' }}
                            onClick={() => handleRemoveSelectedLayer(idx)}
                          >
                            <Trash2 size={11} color="#ef4444" />
                          </button>
                        )}
                      </div>

                      {isOpen && (
                        <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 4 }}>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Tip
                              <select
                                value={ly.type}
                                onChange={(e) =>
                                  handlePatchSelectedLayer(idx, { type: e.target.value as PaintedVfxLayer['type'] })
                                }
                              >
                                {PAINTED_LAYER_TYPES.map((lt) => (
                                  <option key={lt} value={lt}>{lt}</option>
                                ))}
                              </select>
                            </label>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Boyut (Size)
                              <input
                                type="number"
                                step="0.05"
                                min="0.01"
                                max="3"
                                value={ly.size}
                                onChange={(e) => handlePatchSelectedLayer(idx, { size: Math.max(0.01, Number(e.target.value)) })}
                              />
                            </label>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Adet (Count)
                              <input
                                type="number"
                                min="1"
                                max="60"
                                value={ly.count ?? 8}
                                onChange={(e) => handlePatchSelectedLayer(idx, { count: Math.max(1, Number(e.target.value)) })}
                              />
                            </label>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 4 }}>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Yayılma
                              <input
                                type="number"
                                step="0.05"
                                value={ly.spread ?? 0}
                                onChange={(e) => handlePatchSelectedLayer(idx, { spread: Number(e.target.value) })}
                              />
                            </label>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Yükseliş
                              <input
                                type="number"
                                step="0.1"
                                value={ly.rise ?? 0}
                                onChange={(e) => handlePatchSelectedLayer(idx, { rise: Number(e.target.value) })}
                              />
                            </label>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Halo
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                max="2"
                                value={ly.halo ?? 0}
                                onChange={(e) => handlePatchSelectedLayer(idx, { halo: Math.max(0, Number(e.target.value)) })}
                              />
                            </label>
                            <label className="field-label" style={{ fontSize: 9.5 }}>
                              Opaklık
                              <input
                                type="number"
                                step="0.1"
                                min="0.05"
                                max="1"
                                value={ly.opacity ?? 1}
                                onChange={(e) => handlePatchSelectedLayer(idx, { opacity: Math.min(1, Math.max(0.05, Number(e.target.value))) })}
                              />
                            </label>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                              {ly.colors.slice(0, 4).map((hex, cIdx) => (
                                <input
                                  key={cIdx}
                                  type="color"
                                  value={hex}
                                  onChange={(e) => {
                                    const nextCols = [...ly.colors];
                                    nextCols[cIdx] = e.target.value;
                                    handlePatchSelectedLayer(idx, { colors: nextCols });
                                  }}
                                  style={{ width: 22, height: 18, padding: 0, border: 'none' }}
                                />
                              ))}
                            </div>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(ly.outline)}
                                onChange={(e) => handlePatchSelectedLayer(idx, { outline: e.target.checked })}
                              />
                              Kontur
                            </label>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(ly.inward)}
                                onChange={(e) => handlePatchSelectedLayer(idx, { inward: e.target.checked })}
                              />
                              İçe
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Layer Row */}
              <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
                <select
                  value={newLayerType}
                  onChange={(e) => setNewLayerType(e.target.value as PaintedVfxLayer['type'])}
                  style={{ flex: 1, height: 26, fontSize: 11 }}
                >
                  {PAINTED_LAYER_TYPES.map((lt) => (
                    <option key={lt} value={lt}>+ {lt}</option>
                  ))}
                </select>
                <button className="action-pill" style={{ height: 26, fontSize: 10.5 }} onClick={handleAddLayerToSelected}>
                  <Plus size={12} /> {isTr ? 'Katman Ekle' : 'Add Layer'}
                </button>
              </div>
            </>
          )}

          {/* Direct Unity 2D & 3D Export Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 8 }}>
            <button
              className="action-pill primary"
              style={{ justifyContent: 'center', fontSize: 10.5 }}
              onClick={() => handleExportUnityVfx('2d')}
            >
              <Download size={12} /> Unity 2D Prefab
            </button>
            <button
              className="action-pill"
              style={{ justifyContent: 'center', fontSize: 10.5, borderColor: '#38bdf8', color: '#bae6fd' }}
              onClick={() => handleExportUnityVfx('3d')}
            >
              <Box size={12} /> Unity 3D Billboard
            </button>
          </div>
        </div>
      )}

      {/* GENERATOR NAVIGATION TABS */}
      <div className="panel-section">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginBottom: 10 }}>
          <button
            className={`action-pill ${activeTab === 'painted' ? 'primary' : ''}`}
            style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 4px' }}
            onClick={() => setActiveTab('painted')}
          >
            <Flame size={11} /> {isTr ? '39 Şablon' : 'Presets'}
          </button>
          <button
            className={`action-pill ${activeTab === 'custom' ? 'primary' : ''}`}
            style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 4px' }}
            onClick={() => setActiveTab('custom')}
          >
            <Wand2 size={11} /> {isTr ? 'Özel Tarif' : 'Custom'}
          </button>
          <button
            className={`action-pill ${activeTab === 'skill' ? 'primary' : ''}`}
            style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 4px' }}
            onClick={() => setActiveTab('skill')}
          >
            <Zap size={11} /> {isTr ? 'Yetenek' : 'Skill'}
          </button>
          <button
            className={`action-pill ${activeTab === 'particles' ? 'primary' : ''}`}
            style={{ justifyContent: 'center', fontSize: 10.5, padding: '4px 4px' }}
            onClick={() => setActiveTab('particles')}
          >
            <Sparkles size={11} /> {isTr ? 'Parçacık' : 'Particles'}
          </button>
        </div>

        {/* Shared Element & Style Bar for Painted / Custom / Skill */}
        {activeTab !== 'particles' && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 4, fontWeight: 700 }}>
              {isTr ? 'Element Paleti & Çizim Stili (9 Stil)' : 'Element Palette & Art Look (9 Styles)'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 7 }}>
              {ELEMENT_LIST.map((el) => (
                <button
                  key={el}
                  onClick={() => setElement(el)}
                  title={el}
                  style={{
                    padding: '2px 6px',
                    borderRadius: 5,
                    fontSize: 10,
                    fontWeight: element === el ? 800 : 500,
                    cursor: 'pointer',
                    color: '#fff',
                    background: `linear-gradient(135deg, ${VFX_ELEMENTS[el].colors[1]}, ${VFX_ELEMENTS[el].colors[3]})`,
                    border: element === el ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.2)',
                    textShadow: '0 1px 2px rgba(0,0,0,0.85)',
                  }}
                >
                  {el}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Çizim Stili' : 'Art Style'}
                <select value={look} onChange={(e) => setLook(e.target.value as DrawingLook)}>
                  {VFX_LOOKS.map((lk) => (
                    <option key={lk} value={lk}>{lk}</option>
                  ))}
                </select>
              </label>
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Çözünürlük' : 'Resolution'}
                <select value={gridSize} onChange={(e) => setGridSize(Number(e.target.value))}>
                  {[96, 128, 160, 192, 256].map((sz) => (
                    <option key={sz} value={sz}>{sz}px</option>
                  ))}
                </select>
              </label>
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Karışım' : 'Blend'}
                <select value={blendMode} onChange={(e) => setBlendMode(e.target.value as SceneNode['blendMode'])}>
                  <option value="normal">Normal</option>
                  <option value="screen">Screen (Glow)</option>
                  <option value="plus-lighter">Additive</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* TAB 1: 39 PAINTED VFX PRESETS */}
        {activeTab === 'painted' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
              {PAINTED_VFX_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  className={`preset-btn ${categoryId === cat.id ? 'selected' : ''}`}
                  style={{
                    fontSize: 10.5,
                    borderColor: categoryId === cat.id ? '#38bdf8' : undefined,
                    color: categoryId === cat.id ? '#e0f2fe' : undefined,
                  }}
                  onClick={() => {
                    setCategoryId(cat.id);
                    if (!cat.presets.includes(preset)) setPreset(cat.presets[0]);
                  }}
                >
                  {isTr ? cat.labelTr : cat.labelEn}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
              {currentCat.presets.map((p) => (
                <button
                  key={p}
                  className="preset-btn"
                  style={{
                    justifyContent: 'flex-start',
                    fontSize: 10.5,
                    background: preset === p ? 'rgba(56, 189, 248, 0.18)' : undefined,
                    borderColor: preset === p ? '#38bdf8' : undefined,
                    color: preset === p ? '#ffffff' : undefined,
                  }}
                  onClick={() => setPreset(p)}
                >
                  {isTr ? PRESET_TR_LABELS[p] ?? p : p}
                </button>
              ))}
            </div>

            {paintedCharacters.length > 0 && (
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Karaktere Bağla (İsteğe Bağlı)' : 'Attach to Character (Optional)'}
                <select value={attachCharId} onChange={(e) => setAttachCharId(e.target.value)}>
                  <option value="">{isTr ? 'Bağımsız Efekt (Sahneye Koy)' : 'Standalone Effect'}</option>
                  {paintedCharacters.map((ch) => (
                    <option key={ch.id} value={ch.id}>{ch.name}</option>
                  ))}
                </select>
              </label>
            )}

            <button
              className="action-pill primary"
              style={{ width: '100%', justifyContent: 'center', height: 34 }}
              onClick={handleCreatePresetVfx}
            >
              <Flame size={14} /> {isTr ? `Efekti Sahneye Ekle (${PRESET_TR_LABELS[preset] ?? preset})` : `Add "${preset}" VFX`}
            </button>
          </div>
        )}

        {/* TAB 2: CUSTOM NATURAL-LANGUAGE RECIPE COMPOSER */}
        {activeTab === 'custom' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 10.5, color: '#cbd5e1', lineHeight: 1.4 }}>
              {isTr
                ? 'İstediğiniz özel efekti Türkçe veya İngilizce tarif edin; çok katmanlı VFX motoru katmanları birleştirip sahneye ekler ve yukarıdan her katmanı tek tek düzenleyebilirsiniz:'
                : 'Describe any bespoke multi-layer effect; the composer synthesizes editable layers on canvas:'}
            </div>
            <textarea
              rows={3}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder={isTr ? 'Örn: kanlı üçlü pençe darbesi, şok halkası ve duman...' : 'e.g. arcane lightning pillar with rune sigil and shockwave...'}
              style={{ width: '100%', fontSize: 11 }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {[
                ['+ Şok Halkası', ' şok halkası'],
                ['+ Yıldırım', ' yıldırım arkları'],
                ['+ Sarmal Şerit', ' dönen enerji şeritleri'],
                ['+ Büyü Çemberi', ' yerde büyü çemberi'],
                ['+ Işık Huzmesi', ' yükselen ışık huzmeleri'],
                ['+ Kristal Diken', ' kristal dikenler'],
                ['+ Kılıç İzi', ' kılıç kesik izi'],
                ['+ Zemin Çatlağı', ' yerde çatlak'],
              ].map(([lbl, addTxt]) => (
                <button
                  key={lbl}
                  className="action-pill"
                  style={{ fontSize: 9.5, padding: '2px 6px' }}
                  onClick={() => setCustomPrompt((prev) => `${prev.trim()},${addTxt}`)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              className="action-pill primary"
              style={{ width: '100%', justifyContent: 'center', height: 34 }}
              onClick={handleCreateCustomPromptVfx}
            >
              <Wand2 size={14} /> {isTr ? 'Tariften Çok Katmanlı Özel Efekt Üret' : 'Compose Custom Multi-Layer VFX'}
            </button>
          </div>
        )}

        {/* TAB 3: 4-STAGE SKILL CHAIN */}
        {activeTab === 'skill' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 10.5, color: '#cbd5e1' }}>
              {isTr
                ? 'Tek tıkla birbirine uyumlu 4 aşamalı yetenek seti üretir: Hazırlık (Cast) → Uçuş (Travel) → Çarpma (Impact) → Kalıntı (Residue).'
                : 'Generates a 4-stage matching skill chain: Cast → Travel → Impact → Residue.'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 6 }}>
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Yetenek Tipi' : 'Skill Kind'}
                <select value={skillKind} onChange={(e) => setSkillKind(e.target.value as SkillKind)}>
                  {SKILL_KINDS.map((sk) => (
                    <option key={sk} value={sk}>
                      {sk === 'projectile'
                        ? isTr ? 'Mermi / Top (Projectile)' : 'Projectile'
                        : sk === 'beam'
                          ? isTr ? 'Lazer / Işın (Beam)' : 'Beam'
                          : sk === 'sky'
                            ? isTr ? 'Gökten Düşen (Sky)' : 'Sky Strike'
                            : isTr ? 'Alan Patlaması (Nova)' : 'Nova Burst'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label" style={{ fontSize: 10 }}>
                {isTr ? 'Ölçek (1.6 = Ultimate)' : 'Scale'}
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="2"
                  value={skillSize}
                  onChange={(e) => setSkillSize(Math.max(0.5, Math.min(2, Number(e.target.value))))}
                />
              </label>
            </div>
            <input
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              placeholder={isTr ? 'Yetenek adı (Örn: Ejder Nefesi)...' : 'Skill name (e.g. Arcane Nova)...'}
              style={{ fontSize: 11 }}
            />
            <button
              className="action-pill primary"
              style={{ width: '100%', justifyContent: 'center', height: 34 }}
              onClick={handleCreateSkillChain}
            >
              <Zap size={14} /> {isTr ? '4 Aşamalı Yetenek Zinciri Üret' : 'Generate 4-Stage Skill Chain'}
            </button>
          </div>
        )}

        {/* TAB 4: PARTICLE EMITTERS, PIXEL VFX & UI FX */}
        {activeTab === 'particles' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {/* Particle Emitters */}
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#fb923c', marginBottom: 4 }}>
                <Flame size={11} style={{ marginRight: 4 }} />
                {isTr ? 'Canlı Parçacık Yayıcılar (12 Emitter Şablonu)' : 'Live Particle Emitters (12 Presets)'}
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <select
                  value={emitterPreset}
                  onChange={(e) => setEmitterPreset(e.target.value as EmitterPresetName)}
                  style={{ flex: 1 }}
                >
                  {EMITTER_PRESET_LIST.map((em) => (
                    <option key={em.id} value={em.id}>{isTr ? em.labelTr : em.labelEn}</option>
                  ))}
                </select>
                <button
                  className="action-pill primary"
                  onClick={() => {
                    const n = createEmitterInStudio(emitterPreset);
                    setStatusMsg(isTr ? `${n.name} eklendi ve oynatılıyor!` : `Added & playing ${n.name}!`);
                  }}
                >
                  <Plus size={12} /> {isTr ? 'Yayıcı Ekle' : 'Add'}
                </button>
              </div>
            </div>

            {/* 20 Pixel VFX + AI Pixel VFX */}
            <div style={{ paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#2dd4bf', marginBottom: 4 }}>
                <Layers size={11} style={{ marginRight: 4 }} />
                {isTr ? 'Piksel VFX (20 Şablon + Gemini AI Sprite Sheet)' : 'Pixel VFX (20 Presets + AI)'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 72px', gap: 4, marginBottom: 5 }}>
                <select value={pxPreset} onChange={(e) => setPxPreset(e.target.value as PixelVfxPreset)}>
                  {PIXEL_VFX_PRESETS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <select value={pxElement} onChange={(e) => setPxElement(e.target.value as PixelVfxElement)}>
                  {PIXEL_VFX_ELEMENTS.map((el) => (
                    <option key={el} value={el}>{el}</option>
                  ))}
                </select>
                <select value={pxGrid} onChange={(e) => setPxGrid(Number(e.target.value))}>
                  {[32, 48, 64, 96].map((g) => (
                    <option key={g} value={g}>{g}px</option>
                  ))}
                </select>
              </div>
              <button
                className="action-pill"
                style={{ width: '100%', justifyContent: 'center', borderColor: '#2dd4bf', color: '#99f6e4' }}
                onClick={() => {
                  const n = createPixelVfxInStudio({ preset: pxPreset, element: pxElement, gridSize: pxGrid });
                  setStatusMsg(isTr ? `${n.name} eklendi!` : `Added ${n.name}!`);
                }}
              >
                <Sparkles size={12} /> {isTr ? 'Piksel VFX Sahneye Ekle' : 'Add Pixel VFX'}
              </button>

              <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                <input
                  value={aiVfxPrompt}
                  onChange={(e) => setAiVfxPrompt(e.target.value)}
                  placeholder={isTr ? 'Gemini AI VFX tarifi...' : 'Gemini AI VFX prompt...'}
                  style={{ flex: 1, fontSize: 10.5 }}
                />
                <button
                  className="action-pill"
                  disabled={isBusy}
                  style={{ fontSize: 10.5 }}
                  onClick={async () => {
                    setIsBusy(true);
                    setStatusMsg(isTr ? 'AI VFX üretiliyor...' : 'Generating AI VFX...');
                    try {
                      await generateAiPixelVfxInStudio({ prompt: aiVfxPrompt, gridSize: pxGrid });
                      setStatusMsg(isTr ? 'AI VFX sahneye eklendi!' : 'AI VFX added!');
                    } catch (err: any) {
                      setStatusMsg(err?.message ?? String(err));
                    } finally {
                      setIsBusy(false);
                    }
                  }}
                >
                  AI VFX
                </button>
              </div>
            </div>

            {/* UI Screen Auto-FX */}
            <div style={{ paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#a78bfa', marginBottom: 4 }}>
                <Sparkles size={11} style={{ marginRight: 4 }} />
                {isTr ? 'Oyun Arayüzü (HUD / UI) Canlı Efektleri' : 'Game UI / HUD Live Effects'}
              </div>
              <button
                className="action-pill"
                style={{ width: '100%', justifyContent: 'center', borderColor: '#a78bfa', color: '#ddd6fe' }}
                onClick={handleAutoScreenUiFx}
              >
                <Wand2 size={12} /> {isTr ? 'Aktif UI Ekranına Otomatik Parıltı & Geçiş Ekle' : 'Auto-Apply UI FX to Active Screen'}
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div
            style={{
              marginTop: 8,
              padding: '6px 8px',
              borderRadius: 6,
              background: 'var(--bg-input)',
              color: '#38bdf8',
              border: '1px solid var(--border-subtle)',
              fontSize: 10.5,
            }}
          >
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
};
