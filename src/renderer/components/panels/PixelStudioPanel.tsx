import React, { useEffect, useState } from 'react';
import {
  Compass,
  Download,
  Film,
  Grid3X3,
  KeyRound,
  Palette,
  Play,
  Plus,
  RotateCw,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { PixelDirection, PixelPerspective, PixelSpriteData, SceneNode } from '@shared/types/scene';
import { useEditorStore } from '../../store/editorStore';
import {
  ALL_8_DIRECTIONS,
  applyPixelOutline,
  autoShadePixels,
  decodePixelGridRle,
  deorphanPixels,
  encodePixelGridRle,
  FOUR_DIRECTIONS,
  PIXEL_PALETTES,
} from '../../engine/pixelEngine';
import {
  addCharacterClips,
  generatePixelCharacterSprite,
  hasCharacterRecipe,
  resizeForCanvasPad,
  PixelAnimationName,
  PixelArchetype,
  PixelBodyType,
  PixelHatType,
  PixelWeaponType,
} from '../../engine/pixelCharacterGenerator';
import { pixelizeImageDataUrl } from '../../engine/pixelizerEngine';
import {
  generatePixelVfxSprite,
  PIXEL_VFX_ELEMENTS,
  PIXEL_VFX_PRESETS,
  PixelVfxElement,
  PixelVfxPreset,
} from '../../engine/pixelVfxGenerator';
import { createPixelVfxInStudio, generateAiPixelVfxInStudio } from '../../bridge/vfxCommands';
import { buildPixelSpriteSheetBundle } from '../../export/pixelExporter';

const COMPASS_GRID: Array<PixelDirection | null> = ['NW', 'N', 'NE', 'W', null, 'E', 'SW', 'S', 'SE'];
const ALL_ANIMS: PixelAnimationName[] = ['idle', 'walk', 'run', 'attack', 'jump', 'cast', 'hurt', 'death'];

export const PixelStudioPanel: React.FC<{ node?: SceneNode }> = ({ node }) => {
  const locale = useEditorStore((s) => s.locale);
  const pixelBrushColor = useEditorStore((s) => s.pixelBrushColor);
  const setPixelBrushColor = useEditorStore((s) => s.setPixelBrushColor);
  const pixelActiveFrameIndex = useEditorStore((s) => s.pixelActiveFrameIndex);
  const setPixelActiveFrameIndex = useEditorStore((s) => s.setPixelActiveFrameIndex);
  const createNode = useEditorStore((s) => s.createNode);
  const updateNode = useEditorStore((s) => s.updateNode);
  const isPlayingAnimation = useEditorStore((s) => s.isPlayingAnimation);
  const setIsPlayingAnimation = useEditorStore((s) => s.setIsPlayingAnimation);

  const isTr = locale === 'tr';

  // Character Wizard State
  const [archetype, setArchetype] = useState<PixelArchetype>('knight');
  const [bodyType, setBodyType] = useState<PixelBodyType>('chibi');
  const [gridSize, setGridSize] = useState<number>(32);
  const [perspective, setPerspective] = useState<PixelPerspective>('3/4-top-down');
  const [dirCount, setDirCount] = useState<1 | 4 | 8>(8);
  const [weapon, setWeapon] = useState<PixelWeaponType>('sword');
  const [hat, setHat] = useState<PixelHatType>('helmet');
  const [cape, setCape] = useState<boolean>(true);
  const [outlineStyle, setOutlineStyle] = useState<'selective' | 'black' | 'none'>('selective');
  const [shadingStyle, setShadingStyle] = useState<'hue-shifted' | 'cel' | 'dithered' | 'flat'>('hue-shifted');
  const [aiPrompt, setAiPrompt] = useState<string>('cute armored dark fantasy knight with glowing cyan sword');
  const [vfxPreset, setVfxPreset] = useState<PixelVfxPreset>('explosion');
  const [vfxElement, setVfxElement] = useState<PixelVfxElement>('default');
  const [vfxFrames, setVfxFrames] = useState<number>(10);
  const [vfxFps, setVfxFps] = useState<number>(15);
  const [vfxLoop, setVfxLoop] = useState<boolean>(true);
  const [vfxOutline, setVfxOutline] = useState<'none' | 'selective' | 'black'>('none');
  const [vfxUseCustomColor, setVfxUseCustomColor] = useState<boolean>(false);
  const [vfxPrimaryColor, setVfxPrimaryColor] = useState<string>('#38bdf8');
  const [vfxCoreColor, setVfxCoreColor] = useState<string>('#ffffff');
  const [vfxAiPrompt, setVfxAiPrompt] = useState<string>('purple arcane lightning explosion with glowing runes');
  const [pixelLabKey, setPixelLabKey] = useState<string>('');
  const [hasPixelLabKey, setHasPixelLabKey] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [isBusy, setIsBusy] = useState<boolean>(false);

  useEffect(() => {
    window.predatorDesktop?.hasPixelLabKey?.().then((r) => setHasPixelLabKey(Boolean(r?.hasKey)));
  }, []);

  const ps: PixelSpriteData | undefined = node?.type === 'pixel-sprite' ? node.pixelSprite : undefined;

  const handleGenerateLocal = () => {
    const sprite = generatePixelCharacterSprite({
      archetype,
      bodyType,
      gridSize,
      perspective,
      directions: dirCount,
      animations: ['idle', 'walk', 'attack'],
      weapon,
      hat,
      cape,
      outlineStyle,
      shadingStyle,
      canvasFit: 'expand',
    });
    const scale = Math.max(4, Math.round(256 / gridSize));
    createNode({
      type: 'pixel-sprite',
      name: `Pixel ${archetype} (${gridSize}px)`,
      x: 120,
      y: 100,
      width: sprite.gridWidth * scale,
      height: sprite.gridHeight * scale,
      fills: [],
      strokes: [],
      pixelSprite: sprite,
    });
    setStatusMsg(isTr ? `${dirCount} yönlü ${gridSize}×${gridSize} piksel karakter üretildi!` : `Generated ${dirCount}-dir ${gridSize}×${gridSize} pixel character!`);
  };

  const handleGenerateVfx = () => {
    createPixelVfxInStudio({
      preset: vfxPreset,
      element: vfxElement,
      gridSize,
      frameCount: vfxFrames,
      fps: vfxFps,
      loop: vfxLoop,
      outlineStyle: vfxOutline,
      primaryColor: vfxUseCustomColor ? vfxPrimaryColor : undefined,
      coreColor: vfxUseCustomColor ? vfxCoreColor : undefined,
    });
    setStatusMsg(
      isTr
        ? `${vfxPreset} (${vfxFrames} kare @ ${vfxFps} FPS) piksel efekti sahneye eklendi ve oynatılıyor!`
        : `Added & playing ${vfxPreset} (${vfxFrames}f @ ${vfxFps} FPS) pixel VFX!`
    );
  };

  const handleGenerateAiVfx = async () => {
    if (!vfxAiPrompt.trim()) return;
    setIsBusy(true);
    setStatusMsg(isTr ? 'Gemini ile 4 kareli Piksel VFX üretiliyor...' : 'Generating 4-frame AI Pixel VFX...');
    try {
      await generateAiPixelVfxInStudio({
        prompt: vfxAiPrompt.trim(),
        gridSize,
        fps: vfxFps,
        loop: vfxLoop,
        outlineStyle: vfxOutline,
      });
      setStatusMsg(isTr ? 'AI Piksel VFX sahneye eklendi!' : 'AI Pixel VFX created!');
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleGenerateAi = async (provider: 'gemini' | 'pixellab') => {
    setIsBusy(true);
    setStatusMsg(isTr ? `${provider.toUpperCase()} ile üretiliyor...` : `Generating with ${provider.toUpperCase()}...`);
    try {
      let dataUrl = '';
      if (provider === 'pixellab') {
        const res = await window.predatorDesktop?.callPixelLabApi?.({
          endpoint: '/v1/generate-image-pixflux',
          body: { description: aiPrompt, image_size: { width: gridSize, height: gridSize }, no_background: true },
          apiKey: pixelLabKey || undefined,
        });
        if (!res?.ok) throw new Error(res?.error ?? 'PixelLab API error');
        const b64 = res.data?.image?.base64 ?? res.data?.images?.[0]?.base64;
        if (!b64) throw new Error('No image returned from PixelLab');
        dataUrl = `data:image/png;base64,${b64}`;
      } else {
        const res = await window.predatorDesktop?.generateAiImage({
          prompt: `Crisp 2D game pixel art character sprite of ${aiPrompt}, ${perspective} view, solid flat chroma-key background, limited 16-color palette, no anti-aliasing`,
        });
        if (!res?.ok || !res.dataUrl) throw new Error(res?.error ?? 'Gemini generation failed');
        dataUrl = res.dataUrl;
      }

      const pix = await pixelizeImageDataUrl(dataUrl, {
        gridWidth: gridSize,
        gridHeight: gridSize,
        maxColors: 16,
        removeBackground: provider !== 'pixellab',
        outlineStyle,
        deorphan: true,
      });
      const sprite: PixelSpriteData = {
        gridWidth: pix.gridWidth,
        gridHeight: pix.gridHeight,
        perspective,
        directions: ['S'],
        palette: pix.palette,
        activeAnimation: 'idle',
        activeDirection: 'S',
        outlineStyle,
        shadingStyle: 'cel',
        animations: {
          idle: {
            name: 'idle',
            fps: 8,
            loop: true,
            framesByDirection: { S: pix.frames.map((rleBase64) => ({ rleBase64 })) },
          },
        },
      };
      const scale = Math.max(4, Math.round(256 / gridSize));
      createNode({
        type: 'pixel-sprite',
        name: `AI Pixel (${gridSize}px)`,
        x: 140,
        y: 100,
        width: sprite.gridWidth * scale,
        height: sprite.gridHeight * scale,
        fills: [],
        strokes: [],
        pixelSprite: sprite,
      });
      setStatusMsg(isTr ? 'AI görsel piksel sprite olarak eklendi!' : 'AI pixel sprite created!');
    } catch (err: any) {
      setStatusMsg(err?.message ?? String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleSavePixelLabKey = async () => {
    if (!pixelLabKey.trim()) return;
    await window.predatorDesktop?.savePixelLabKey?.(pixelLabKey.trim());
    setHasPixelLabKey(true);
    setPixelLabKey('');
    setStatusMsg(isTr ? 'PixelLab API anahtarı şifreli kaydedildi.' : 'PixelLab API key saved encrypted.');
  };

  const patchSprite = (mutator: (draft: PixelSpriteData) => void) => {
    if (!node || !ps) return;
    const next = structuredClone(ps);
    mutator(next);
    updateNode(node.id, { pixelSprite: next, ...resizeForCanvasPad(node, ps, next) });
  };

  const handleExpandDirections = (targetCount: 4 | 8) => {
    patchSprite((draft) => {
      const targetDirs = targetCount === 8 ? [...ALL_8_DIRECTIONS] : [...FOUR_DIRECTIONS];
      draft.directions = targetDirs;
      if (hasCharacterRecipe(draft)) {
        addCharacterClips(
          draft,
          Object.entries(draft.animations).map(([name, clip]) => ({
            name,
            frameCount: Object.values(clip.framesByDirection)[0]?.length ?? 4,
            fps: clip.fps,
            loop: clip.loop,
          })),
          targetDirs
        );
      }
      if (!targetDirs.includes(draft.activeDirection)) draft.activeDirection = targetDirs[0];
    });
  };

  const handleAddOrSelectAnim = (anim: PixelAnimationName) => {
    if (ps && !ps.animations[anim] && !hasCharacterRecipe(ps)) {
      setStatusMsg(isTr ? 'Bu sprite iskeletsiz; animasyon şablonu eklenemez.' : 'This sprite has no skeleton, so template animations cannot be added.');
      return;
    }
    patchSprite((draft) => {
      if (!draft.animations[anim]) addCharacterClips(draft, [{ name: anim }]);
      draft.activeAnimation = anim;
    });
    setPixelActiveFrameIndex(0);
  };

  const handlePostProcess = (kind: 'outline' | 'shade' | 'deorphan') => {
    patchSprite((draft) => {
      for (const clip of Object.values(draft.animations)) {
        for (const d of Object.keys(clip.framesByDirection) as PixelDirection[]) {
          clip.framesByDirection[d] = (clip.framesByDirection[d] ?? []).map((f) => {
            let g = decodePixelGridRle(f.rleBase64, draft.gridWidth, draft.gridHeight);
            if (kind === 'outline') g = applyPixelOutline(g, draft.gridWidth, draft.gridHeight, draft.palette, 'selective');
            if (kind === 'shade') g = autoShadePixels(g, draft.gridWidth, draft.gridHeight, draft.palette);
            if (kind === 'deorphan') g = deorphanPixels(g, draft.gridWidth, draft.gridHeight).grid;
            return { ...f, rleBase64: encodePixelGridRle(g) };
          });
        }
      }
    });
  };

  const handleExportPixelBundle = async () => {
    if (!node || !ps) return;
    const safeBase = node.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const bundle = buildPixelSpriteSheetBundle(safeBase, ps, { scale: 1 });
    const res = await window.predatorDesktop?.exportFilesDialog(`${safeBase}_PixelUnity`, [
      { filename: `${safeBase}_sheet.png`, base64DataUrl: bundle.pngDataUrl },
      { filename: `${safeBase}_aseprite.json`, content: bundle.asepriteJson },
      { filename: `Editor/PredatorPixelImporter_${safeBase}.cs`, content: bundle.unityImporterCs },
    ]);
    if (res?.savedDir) {
      setStatusMsg(isTr ? `Dışa aktarıldı: ${res.savedDir}` : `Exported to: ${res.savedDir}`);
    }
  };

  const activeClip = ps?.animations[ps.activeAnimation];
  const activeFrames = activeClip?.framesByDirection[ps?.activeDirection ?? 'S'] ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Active Pixel Sprite Controls (Direction Compass + Animation Clips + Palette + Export) */}
      {ps && node && (
        <>
          <div className="panel-section">
            <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><Compass size={12} style={{ marginRight: 4 }} /> {isTr ? 'Yön Pusulası' : 'Direction Compass'} ({ps.gridWidth}×{ps.gridHeight})</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button className="action-pill" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => handleExpandDirections(4)}>4-Dir</button>
                <button className="action-pill" style={{ padding: '2px 6px', fontSize: 10 }} onClick={() => handleExpandDirections(8)}>8-Dir</button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginTop: 6 }}>
              {COMPASS_GRID.map((dir, i) =>
                dir ? (
                  <button
                    key={dir}
                    className={`action-pill ${ps.activeDirection === dir ? 'primary' : ''}`}
                    disabled={!ps.directions.includes(dir)}
                    style={{ opacity: ps.directions.includes(dir) ? 1 : 0.3, justifyContent: 'center', fontSize: 11, padding: '4px 0' }}
                    onClick={() => patchSprite((d) => { d.activeDirection = dir; })}
                  >
                    {dir}
                  </button>
                ) : (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#64748b' }}>
                    <RotateCw size={12} />
                  </div>
                )
              )}
            </div>
          </div>

          <div className="panel-section">
            <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><Film size={12} style={{ marginRight: 4 }} /> {isTr ? 'Piksel Animasyonları' : 'Pixel Animations'}</span>
              <button
                className={`action-pill ${isPlayingAnimation ? 'primary' : ''}`}
                style={{ padding: '2px 8px', fontSize: 10 }}
                onClick={() => setIsPlayingAnimation(!isPlayingAnimation)}
              >
                {isPlayingAnimation ? <Square size={10} /> : <Play size={10} />}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
              {ALL_ANIMS.map((anim) => {
                const exists = Boolean(ps.animations[anim]);
                const active = ps.activeAnimation === anim;
                return (
                  <button
                    key={anim}
                    className={`action-pill ${active ? 'primary' : ''}`}
                    style={{ fontSize: 10.5, padding: '3px 7px', opacity: exists ? 1 : 0.55 }}
                    onClick={() => handleAddOrSelectAnim(anim)}
                  >
                    {exists ? '' : <Plus size={9} />} {anim}
                  </button>
                );
              })}
            </div>
            {activeFrames.length > 0 && (
              <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
                {activeFrames.map((_, idx) => (
                  <button
                    key={idx}
                    className={`action-pill ${pixelActiveFrameIndex === idx ? 'primary' : ''}`}
                    style={{ fontSize: 10, padding: '2px 7px' }}
                    onClick={() => setPixelActiveFrameIndex(idx)}
                  >
                    F{idx + 1}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="panel-section">
            <div className="section-title"><Palette size={12} style={{ marginRight: 4 }} /> {isTr ? 'Palet & Son İşlem' : 'Palette & Post-Process'}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, marginBottom: 6 }}>
              <input
                type="color"
                value={pixelBrushColor}
                onChange={(e) => setPixelBrushColor(e.target.value)}
                style={{ width: 28, height: 24, padding: 0, border: 'none' }}
              />
              <span style={{ fontSize: 11, color: '#cbd5e1', fontFamily: 'monospace' }}>{pixelBrushColor}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
              {ps.palette.map((hex, i) => (
                <button
                  key={`${hex}-${i}`}
                  title={hex}
                  onClick={() => setPixelBrushColor(hex)}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 3,
                    background: hex,
                    border: pixelBrushColor.toLowerCase() === hex.toLowerCase() ? '2px solid #fff' : '1px solid #334155',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="action-pill" style={{ fontSize: 10 }} onClick={() => handlePostProcess('outline')}>1px Outline</button>
              <button className="action-pill" style={{ fontSize: 10 }} onClick={() => handlePostProcess('shade')}>Auto-Shade</button>
              <button className="action-pill" style={{ fontSize: 10 }} onClick={() => handlePostProcess('deorphan')}>De-Orphan</button>
            </div>
            <button
              className="action-pill primary"
              style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
              onClick={handleExportPixelBundle}
            >
              <Download size={13} /> {isTr ? 'Sprite Sheet + Unity & Aseprite Aktar' : 'Export Sprite Sheet + Unity & Aseprite'}
            </button>
          </div>
        </>
      )}

      {/* Character Generator Wizard (Always available in Pixel Studio!) */}
      <div className="panel-section">
        <div className="section-title"><Grid3X3 size={12} style={{ marginRight: 4 }} /> {isTr ? 'Piksel Karakter Sihirbazı' : 'Pixel Character Wizard'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
          <select value={archetype} onChange={(e) => setArchetype(e.target.value as PixelArchetype)}>
            {['knight', 'mage', 'rogue', 'archer', 'robot', 'slime', 'skeleton', 'villager', 'humanoid'].map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <select value={gridSize} onChange={(e) => setGridSize(Number(e.target.value))}>
            {[16, 24, 32, 48, 64, 96, 128].map((sz) => (
              <option key={sz} value={sz}>{sz}×{sz} px</option>
            ))}
          </select>
          <select value={perspective} onChange={(e) => setPerspective(e.target.value as PixelPerspective)}>
            <option value="3/4-top-down">3/4 Top-Down</option>
            <option value="top-down">Top-Down</option>
            <option value="side-view">Side-View</option>
            <option value="isometric">Isometric</option>
          </select>
          <select value={dirCount} onChange={(e) => setDirCount(Number(e.target.value) as 1 | 4 | 8)}>
            <option value={1}>1 Dir</option>
            <option value={4}>4 Directions</option>
            <option value={8}>8 Directions</option>
          </select>
          <select value={bodyType} onChange={(e) => setBodyType(e.target.value as PixelBodyType)}>
            <option value="chibi">Chibi</option>
            <option value="standard">Standard</option>
            <option value="tall">Tall</option>
            <option value="bulky">Bulky</option>
          </select>
          <select value={weapon} onChange={(e) => setWeapon(e.target.value as PixelWeaponType)}>
            {['sword', 'staff', 'bow', 'dagger', 'axe', 'shield', 'none'].map((w) => (
              <option key={w} value={w}>{w}</option>
            ))}
          </select>
          <select value={hat} onChange={(e) => setHat(e.target.value as PixelHatType)}>
            {['helmet', 'wizard-hat', 'hood', 'crown', 'bandana', 'none'].map((h) => (
              <option key={h} value={h}>{h}</option>
            ))}
          </select>
          <select value={outlineStyle} onChange={(e) => setOutlineStyle(e.target.value as any)}>
            <option value="selective">Selective Outline</option>
            <option value="black">Black Outline</option>
            <option value="none">No Outline</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6, fontSize: 11 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={cape} onChange={(e) => setCape(e.target.checked)} />
            {isTr ? 'Pelerin' : 'Cape'}
          </label>
          <select value={shadingStyle} onChange={(e) => setShadingStyle(e.target.value as any)} style={{ flex: 1 }}>
            <option value="hue-shifted">Hue-Shifted</option>
            <option value="cel">Cel</option>
            <option value="dithered">Dithered</option>
            <option value="flat">Flat</option>
          </select>
        </div>

        <button
          className="action-pill primary"
          style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
          onClick={handleGenerateLocal}
        >
          <Wand2 size={13} /> {isTr ? 'Anında Piksel Karakter Üret (Yerel)' : 'Generate Pixel Character (Local)'}
        </button>

        {/* Standalone Pixel VFX Generator (20 Presets + Custom Colors + AI VFX!) */}
        <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: 10.5, color: '#fbbf24', fontWeight: 700, marginBottom: 4 }}>
            <Sparkles size={11} style={{ marginRight: 4 }} />
            {isTr ? 'Piksel Efekt (VFX) Üreticisi (20 Şablon + Özel Renk)' : 'Pixel VFX Generator (20 Presets + Custom)'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <select value={vfxPreset} onChange={(e) => setVfxPreset(e.target.value as PixelVfxPreset)}>
              {PIXEL_VFX_PRESETS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select value={vfxElement} onChange={(e) => setVfxElement(e.target.value as PixelVfxElement)}>
              {PIXEL_VFX_ELEMENTS.map((el) => (
                <option key={el} value={el}>{el}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5, marginTop: 6 }}>
            <label className="field-label" style={{ fontSize: 10 }}>
              {isTr ? 'Kare' : 'Frames'}
              <input
                type="number"
                min={4}
                max={24}
                value={vfxFrames}
                onChange={(e) => setVfxFrames(Math.max(4, Math.min(24, Number(e.target.value))))}
              />
            </label>
            <label className="field-label" style={{ fontSize: 10 }}>
              FPS
              <input
                type="number"
                min={4}
                max={30}
                value={vfxFps}
                onChange={(e) => setVfxFps(Math.max(4, Math.min(30, Number(e.target.value))))}
              />
            </label>
            <label className="field-label" style={{ fontSize: 10 }}>
              {isTr ? 'Kontur' : 'Outline'}
              <select value={vfxOutline} onChange={(e) => setVfxOutline(e.target.value as any)}>
                <option value="none">None</option>
                <option value="selective">Selective</option>
                <option value="black">Black</option>
              </select>
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 6, fontSize: 10.5 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={vfxLoop} onChange={(e) => setVfxLoop(e.target.checked)} />
              {isTr ? 'Döngü (Loop)' : 'Loop'}
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={vfxUseCustomColor} onChange={(e) => setVfxUseCustomColor(e.target.checked)} />
              {isTr ? 'Özel Renk' : 'Custom Color'}
            </label>
            {vfxUseCustomColor && (
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  type="color"
                  title={isTr ? 'Ana Renk' : 'Primary Color'}
                  value={vfxPrimaryColor}
                  onChange={(e) => setVfxPrimaryColor(e.target.value)}
                  style={{ width: 22, height: 20, padding: 0, border: 'none' }}
                />
                <input
                  type="color"
                  title={isTr ? 'Çekirdek Rengi' : 'Core Highlight Color'}
                  value={vfxCoreColor}
                  onChange={(e) => setVfxCoreColor(e.target.value)}
                  style={{ width: 22, height: 20, padding: 0, border: 'none' }}
                />
              </div>
            )}
          </div>

          <button
            className="action-pill"
            style={{ width: '100%', justifyContent: 'center', marginTop: 6, borderColor: '#f59e0b', color: '#fde68a' }}
            onClick={handleGenerateVfx}
          >
            <Sparkles size={12} /> {isTr ? 'Piksel Efekt Ekle & Oynat (VFX)' : 'Add & Play Pixel VFX'}
          </button>

          <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
            <input
              value={vfxAiPrompt}
              onChange={(e) => setVfxAiPrompt(e.target.value)}
              placeholder={isTr ? 'AI Piksel VFX tarifi...' : 'AI Pixel VFX prompt...'}
              style={{ flex: 1, fontSize: 10.5 }}
            />
            <button
              className="action-pill"
              disabled={isBusy}
              style={{ fontSize: 10, padding: '2px 8px', flexShrink: 0 }}
              onClick={handleGenerateAiVfx}
              title={isTr ? 'Gemini ile 4 kareli animasyonlu Piksel VFX üret' : 'Generate 4-frame animated AI Pixel VFX'}
            >
              AI VFX
            </button>
          </div>
        </div>

        {/* Hybrid AI Prompt (Gemini / Optional PixelLab API) */}
        <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4 }}>
            <Sparkles size={11} style={{ marginRight: 4 }} />
            {isTr ? 'AI Piksel Üretimi (Gemini / İsteğe Bağlı PixelLab)' : 'AI Pixel Generation (Gemini / Optional PixelLab)'}
          </div>
          <textarea
            rows={2}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            style={{ width: '100%', fontSize: 11, resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <button
              className="action-pill"
              disabled={isBusy}
              style={{ flex: 1, justifyContent: 'center', fontSize: 10.5 }}
              onClick={() => handleGenerateAi('gemini')}
            >
              Gemini + Pixelize
            </button>
            <button
              className="action-pill"
              disabled={isBusy}
              style={{ flex: 1, justifyContent: 'center', fontSize: 10.5 }}
              onClick={() => handleGenerateAi('pixellab')}
            >
              PixelLab API
            </button>
          </div>

          <div style={{ display: 'flex', gap: 4, marginTop: 6, alignItems: 'center' }}>
            <KeyRound size={12} color={hasPixelLabKey ? '#22c55e' : '#64748b'} />
            <input
              type="password"
              placeholder={hasPixelLabKey ? 'PixelLab key saved (update...)' : 'Optional PixelLab API key'}
              value={pixelLabKey}
              onChange={(e) => setPixelLabKey(e.target.value)}
              style={{ flex: 1, fontSize: 10.5 }}
            />
            <button className="action-pill" style={{ fontSize: 10, padding: '2px 7px' }} onClick={handleSavePixelLabKey}>
              {isTr ? 'Kaydet' : 'Save'}
            </button>
          </div>
        </div>

        {/* Built-in Game Palette Quick Swatches */}
        <div style={{ marginTop: 8, fontSize: 10, color: '#64748b' }}>
          {isTr ? 'Hazır Paletler:' : 'Preset Palettes:'} {Object.keys(PIXEL_PALETTES).join(', ')}
        </div>

        {statusMsg && (
          <div style={{ marginTop: 6, padding: '5px 7px', borderRadius: 6, background: 'var(--bg-input)', color: 'var(--accent)', border: '1px solid var(--border-subtle)', fontSize: 10.5 }}>
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
};
