import { BrushStroke, PredatorProject, SceneNode, StoryTimeline } from '../types/scene';

function baseNode(partial: Partial<SceneNode> & Pick<SceneNode, 'id' | 'name' | 'type'>): SceneNode {
  return {
    parentId: null,
    childIds: [],
    visible: true,
    locked: false,
    clipContent: partial.type === 'frame',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    sizingHorizontal: 'fixed',
    sizingVertical: 'fixed',
    opacity: 1,
    blendMode: 'normal',
    cornerRadius: 0,
    fills: [],
    strokes: [],
    effects: [],
    ...partial,
  };
}

export function createDefaultTimeline(): StoryTimeline {
  // Starter 12-frame dramatic sword-arc & cape-wind 2D line animation!
  const heroStrokesByFrame: Record<number, BrushStroke[]> = {};
  const fxStrokesByFrame: Record<number, BrushStroke[]> = {};

  for (let f = 0; f < 12; f++) {
    const capeWave = Math.sin((f / 12) * Math.PI * 2) * 26;
    const armAngle = -0.9 + (f / 11) * 1.9;
    const shoulder = { x: 460, y: 310 };
    const hand = {
      x: Math.round(shoulder.x + Math.cos(armAngle) * 75),
      y: Math.round(shoulder.y + Math.sin(armAngle) * 75),
    };
    const bladeTip = {
      x: Math.round(hand.x + Math.cos(armAngle - 0.15) * 195),
      y: Math.round(hand.y + Math.sin(armAngle - 0.15) * 195),
    };

    heroStrokesByFrame[f] = [
      // Hooded Wanderer Head & Cloak Silhouette
      {
        id: `hero-head-${f}`,
        color: '#f8fafc',
        width: 5,
        opacity: 1,
        taperStart: 0.3,
        taperEnd: 0.3,
        points: [
          { x: 432, y: 270 },
          { x: 455, y: 232 },
          { x: 484, y: 256 },
          { x: 472, y: 292 },
          { x: 432, y: 270 },
        ],
      },
      // Flowing Cape Line 1
      {
        id: `hero-cape1-${f}`,
        color: '#94a3b8',
        width: 4.5,
        opacity: 0.95,
        taperStart: 0.1,
        taperEnd: 0.85,
        points: [
          { x: 440, y: 292 },
          { x: 365, y: 350 + capeWave * 0.5 },
          { x: 270, y: 415 + capeWave },
          { x: 205, y: 440 - capeWave * 0.7 },
        ],
      },
      // Torso & Stance Legs
      {
        id: `hero-body-${f}`,
        color: '#f8fafc',
        width: 5.5,
        opacity: 1,
        points: [
          { x: 458, y: 290 },
          { x: 466, y: 392 },
          { x: 425, y: 495 },
        ],
      },
      {
        id: `hero-leg2-${f}`,
        color: '#f8fafc',
        width: 5.5,
        opacity: 1,
        points: [
          { x: 466, y: 392 },
          { x: 522, y: 495 },
        ],
      },
      // Sword Arm + Glowing Katana / Aether Blade
      {
        id: `hero-arm-${f}`,
        color: '#e2e8f0',
        width: 5,
        opacity: 1,
        points: [shoulder, hand],
      },
      {
        id: `hero-blade-${f}`,
        color: '#38bdf8',
        width: 6.5,
        opacity: 1,
        taperStart: 0.1,
        taperEnd: 0.9,
        points: [hand, bladeTip],
      },
    ];

    // Slash Arc FX on climax frames 4..9
    if (f >= 3 && f <= 9) {
      const arcPts = [];
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const a = -0.95 + ((f - 2) / 9) * (s / steps) * 2.1;
        arcPts.push({
          x: Math.round(shoulder.x + Math.cos(a) * 265),
          y: Math.round(shoulder.y + Math.sin(a) * 245),
        });
      }
      fxStrokesByFrame[f] = [
        {
          id: `fx-slash-${f}`,
          color: f === 6 || f === 7 ? '#fbbf24' : '#22d3ee',
          width: f === 6 ? 14 : 9,
          opacity: 0.9,
          taperStart: 0.85,
          taperEnd: 0.85,
          points: arcPts,
        },
      ];
    }
  }

  return {
    fps: 12,
    totalFrames: 12,
    currentFrame: 5,
    loop: true,
    stageWidth: 1280,
    stageHeight: 720,
    activeCelLayerId: 'cel-ink',
    onionSkin: {
      enabled: true,
      prevFrames: 2,
      nextFrames: 1,
      opacity: 0.32,
    },
    celLayers: [
      {
        id: 'cel-ink',
        name: '01 • Karakter Mürekkep (Line Art)',
        visible: true,
        locked: false,
        opacity: 1,
        holdPreviousCel: false,
        frames: heroStrokesByFrame,
      },
      {
        id: 'cel-fx',
        name: '02 • Enerji & Kılıç İzi (FX)',
        visible: true,
        locked: false,
        opacity: 1,
        holdPreviousCel: false,
        frames: fxStrokesByFrame,
      },
    ],
    cameraKeyframes: [
      { frame: 0, x: 0, y: 0, zoom: 1, rotation: 0, shake: 0, easing: 'ease-in-out' },
      { frame: 6, x: 35, y: 15, zoom: 1.12, rotation: -1.2, shake: 6, easing: 'spring' },
      { frame: 11, x: 0, y: 0, zoom: 1, rotation: 0, shake: 0, easing: 'ease-in-out' },
    ],
    nodeKeyframes: {},
    shots: [
      {
        id: 'shot-1',
        name: 'Shot 01 • Rüzgarda Yemin',
        startFrame: 0,
        endFrame: 5,
        speaker: 'KAEL',
        subtitle: 'Mühür kırıldığında... geriye yalnızca çizgiler ve çelik kalacak.',
        transition: 'cut',
      },
      {
        id: 'shot-2',
        name: 'Shot 02 • Aether Darbesi',
        startFrame: 6,
        endFrame: 11,
        speaker: 'KAEL',
        subtitle: 'ŞİMDİ! KARANLIĞI YAR!',
        transition: 'flash',
      },
    ],
  };
}

export function createStarterProject(): PredatorProject {
  const nodes: Record<string, SceneNode> = {};

  const add = (n: SceneNode) => {
    nodes[n.id] = n;
    return n;
  };

  // =========================================================================
  // PAGE 1: GAME UI & HUD SHOWCASE
  // =========================================================================
  const menuFrame = add(
    baseNode({
      id: 'frame-main-menu',
      name: 'Main Menu (1280x720)',
      type: 'frame',
      x: 80,
      y: 80,
      width: 1280,
      height: 720,
      childIds: ['menu-bg-orb', 'menu-card', 'menu-version-badge'],
      fills: [
        {
          id: 'f-bg-1',
          type: 'radial-gradient',
          enabled: true,
          opacity: 1,
          stops: [
            { offset: 0, color: '#172038' },
            { offset: 0.55, color: '#0b0f1c' },
            { offset: 1, color: '#05070e' },
          ],
        },
      ],
      strokes: [{ id: 's-frame', enabled: true, color: '#273659', width: 2, opacity: 0.8, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'menu-bg-orb',
      name: 'Ambient Energy Halo',
      type: 'ellipse',
      parentId: menuFrame.id,
      x: 410,
      y: 60,
      width: 460,
      height: 460,
      opacity: 0.35,
      blendMode: 'screen',
      fills: [
        {
          id: 'f-orb',
          type: 'radial-gradient',
          enabled: true,
          opacity: 1,
          stops: [
            { offset: 0, color: '#38bdf8' },
            { offset: 0.5, color: '#6366f1' },
            { offset: 1, color: '#000000', opacity: 0 },
          ],
        },
      ],
      effects: [{ id: 'ef-orb', type: 'layer-blur', enabled: true, blur: 36 }],
    })
  );

  const menuCard = add(
    baseNode({
      id: 'menu-card',
      name: 'HUD Menu Panel (9-Slice)',
      type: 'frame',
      parentId: menuFrame.id,
      x: 420,
      y: 110,
      width: 440,
      height: 500,
      cornerRadius: 16,
      componentTag: 'panel',
      childIds: ['menu-emblem', 'menu-title', 'menu-subtitle', 'btn-play', 'btn-inventory', 'btn-settings'],
      nineSlice: { enabled: true, top: 24, right: 24, bottom: 24, left: 24 },
      autoLayout: {
        enabled: true,
        direction: 'vertical',
        gap: 16,
        padding: { top: 34, right: 36, bottom: 34, left: 36 },
        justifyContent: 'center',
        alignItems: 'center',
      },
      fills: [
        {
          id: 'f-card',
          type: 'linear-gradient',
          enabled: true,
          opacity: 0.94,
          angle: 165,
          stops: [
            { offset: 0, color: '#131c31' },
            { offset: 1, color: '#0a0f1d' },
          ],
        },
      ],
      strokes: [
        { id: 's-card-1', enabled: true, color: '#38bdf8', width: 2, opacity: 0.65, align: 'inside' },
        { id: 's-card-2', enabled: true, color: '#f59e0b', width: 1, opacity: 0.35, align: 'outside' },
      ],
      effects: [
        { id: 'ef-card-sh', type: 'drop-shadow', enabled: true, color: '#000000', x: 0, y: 20, blur: 40, spread: 0 },
        { id: 'ef-card-gl', type: 'outer-glow', enabled: true, color: '#0ea5e9', blur: 24 },
      ],
    })
  );

  add(
    baseNode({
      id: 'menu-emblem',
      name: 'Predator Crest Vector',
      type: 'path',
      parentId: menuCard.id,
      x: 0,
      y: 0,
      width: 72,
      height: 72,
      svgPath: 'M 36 4 L 66 20 L 58 56 L 36 68 L 14 56 L 6 20 Z M 36 16 L 22 44 L 36 38 L 50 44 Z',
      fills: [
        {
          id: 'f-emb',
          type: 'linear-gradient',
          enabled: true,
          opacity: 1,
          angle: 135,
          stops: [
            { offset: 0, color: '#fbbf24' },
            { offset: 0.5, color: '#f97316' },
            { offset: 1, color: '#ef4444' },
          ],
        },
      ],
      strokes: [{ id: 's-emb', enabled: true, color: '#fef3c7', width: 1.5, opacity: 0.9, align: 'center' }],
      effects: [{ id: 'ef-emb', type: 'outer-glow', enabled: true, color: '#f97316', blur: 16 }],
    })
  );

  add(
    baseNode({
      id: 'menu-title',
      name: 'Game Title',
      type: 'text',
      parentId: menuCard.id,
      width: 360,
      height: 44,
      fills: [{ id: 'f-title', type: 'solid', enabled: true, color: '#f8fafc', opacity: 1 }],
      effects: [{ id: 'ef-title', type: 'outer-glow', enabled: true, color: '#38bdf8', blur: 12 }],
      text: {
        content: 'AETHER VANGUARD',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 30,
        fontWeight: 800,
        letterSpacing: 3.2,
        lineHeight: 1.2,
        textAlign: 'center',
        verticalAlign: 'middle',
        uppercase: true,
      },
    })
  );

  add(
    baseNode({
      id: 'menu-subtitle',
      name: 'Subtitle',
      type: 'text',
      parentId: menuCard.id,
      width: 340,
      height: 22,
      fills: [{ id: 'f-sub', type: 'solid', enabled: true, color: '#94a3b8', opacity: 1 }],
      text: {
        content: 'TACTICAL ARPG • SEASON I',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: 2.4,
        lineHeight: 1.2,
        textAlign: 'center',
        verticalAlign: 'middle',
        uppercase: true,
      },
    })
  );

  const makeMenuButton = (id: string, label: string, primary: boolean, targetFrameId?: string): SceneNode => {
    const labelId = `${id}-label`;
    add(
      baseNode({
        id: labelId,
        name: `${label} Label`,
        type: 'text',
        parentId: id,
        width: 320,
        height: 28,
        fills: [{ id: `${id}-tf`, type: 'solid', enabled: true, color: primary ? '#06131f' : '#e2e8f0', opacity: 1 }],
        text: {
          content: label,
          fontFamily: 'Segoe UI, Inter, sans-serif',
          fontSize: 15,
          fontWeight: 800,
          letterSpacing: 1.8,
          lineHeight: 1.2,
          textAlign: 'center',
          verticalAlign: 'middle',
          uppercase: true,
        },
      })
    );

    return add(
      baseNode({
        id,
        name: `Button — ${label}`,
        type: 'frame',
        parentId: menuCard.id,
        width: 368,
        height: 54,
        sizingHorizontal: 'fill',
        cornerRadius: 10,
        componentTag: 'button',
        navigateToFrameId: targetFrameId,
        childIds: [labelId],
        nineSlice: { enabled: true, top: 12, right: 12, bottom: 12, left: 12 },
        autoLayout: {
          enabled: true,
          direction: 'horizontal',
          gap: 8,
          padding: { top: 12, right: 20, bottom: 12, left: 20 },
          justifyContent: 'center',
          alignItems: 'center',
        },
        fills: primary
          ? [
              {
                id: `${id}-f`,
                type: 'linear-gradient',
                enabled: true,
                opacity: 1,
                angle: 90,
                stops: [
                  { offset: 0, color: '#38bdf8' },
                  { offset: 1, color: '#22d3ee' },
                ],
              },
            ]
          : [{ id: `${id}-f`, type: 'solid', enabled: true, color: '#1e293b', opacity: 0.9 }],
        strokes: [
          {
            id: `${id}-s`,
            enabled: true,
            color: primary ? '#bae6fd' : '#475569',
            width: 1.5,
            opacity: 0.9,
            align: 'inside',
          },
        ],
        effects: primary ? [{ id: `${id}-gl`, type: 'outer-glow', enabled: true, color: '#38bdf8', blur: 18 }] : [],
        transition: { durationMs: 160, easing: 'ease-out' },
        states: {
          hover: {
            scale: 1.03,
            fills: primary
              ? [
                  {
                    id: `${id}-fh`,
                    type: 'linear-gradient',
                    enabled: true,
                    opacity: 1,
                    angle: 90,
                    stops: [
                      { offset: 0, color: '#7dd3fc' },
                      { offset: 1, color: '#67e8f9' },
                    ],
                  },
                ]
              : [{ id: `${id}-fh`, type: 'solid', enabled: true, color: '#293852', opacity: 1 }],
            effects: [{ id: `${id}-glh`, type: 'outer-glow', enabled: true, color: primary ? '#7dd3fc' : '#38bdf8', blur: 24 }],
          },
          pressed: { scale: 0.97, offsetY: 2 },
        },
      })
    );
  };

  makeMenuButton('btn-play', 'OYUNA BAŞLA / PLAY', true, 'frame-inventory-hud');
  makeMenuButton('btn-inventory', 'ENVANTER / LOADOUT', false, 'frame-inventory-hud');
  makeMenuButton('btn-settings', 'AYARLAR / SETTINGS', false);

  add(
    baseNode({
      id: 'menu-version-badge',
      name: 'Build Badge',
      type: 'text',
      parentId: menuFrame.id,
      x: 1090,
      y: 682,
      width: 165,
      height: 24,
      fills: [{ id: 'f-ver', type: 'solid', enabled: true, color: '#64748b', opacity: 1 }],
      text: {
        content: 'v2.0 • PredatorPaint',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: 0.6,
        lineHeight: 1.2,
        textAlign: 'right',
        verticalAlign: 'middle',
      },
    })
  );

  const invFrame = add(
    baseNode({
      id: 'frame-inventory-hud',
      name: 'Inventory & HUD (1280x720)',
      type: 'frame',
      x: 1460,
      y: 80,
      width: 1280,
      height: 720,
      childIds: ['hud-top-bar', 'inv-grid-panel', 'btn-back-menu'],
      fills: [
        {
          id: 'f-inv-bg',
          type: 'linear-gradient',
          enabled: true,
          opacity: 1,
          angle: 140,
          stops: [
            { offset: 0, color: '#0f172a' },
            { offset: 1, color: '#050811' },
          ],
        },
      ],
      strokes: [{ id: 's-inv-fr', enabled: true, color: '#334155', width: 2, opacity: 0.8, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'hud-top-bar',
      name: 'HUD Top Status Bar',
      type: 'frame',
      parentId: invFrame.id,
      x: 48,
      y: 36,
      width: 1184,
      height: 68,
      cornerRadius: 12,
      childIds: ['hp-bar-fill', 'hud-gold-text'],
      nineSlice: { enabled: true, top: 14, right: 14, bottom: 14, left: 14 },
      autoLayout: {
        enabled: true,
        direction: 'horizontal',
        gap: 24,
        padding: { top: 14, right: 24, bottom: 14, left: 24 },
        justifyContent: 'space-between',
        alignItems: 'center',
      },
      fills: [{ id: 'f-top', type: 'solid', enabled: true, color: '#111a2e', opacity: 0.92 }],
      strokes: [{ id: 's-top', enabled: true, color: '#38bdf8', width: 1.5, opacity: 0.5, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'hp-bar-fill',
      name: 'HP Bar (850 / 1000)',
      type: 'rectangle',
      parentId: 'hud-top-bar',
      width: 320,
      height: 26,
      cornerRadius: 6,
      fills: [
        {
          id: 'f-hp',
          type: 'linear-gradient',
          enabled: true,
          opacity: 1,
          angle: 90,
          stops: [
            { offset: 0, color: '#ef4444' },
            { offset: 1, color: '#f97316' },
          ],
        },
      ],
      strokes: [{ id: 's-hp', enabled: true, color: '#fecaca', width: 1, opacity: 0.7, align: 'inside' }],
      effects: [{ id: 'ef-hp', type: 'outer-glow', enabled: true, color: '#ef4444', blur: 12 }],
    })
  );

  add(
    baseNode({
      id: 'hud-gold-text',
      name: 'Currency Readout',
      type: 'text',
      parentId: 'hud-top-bar',
      width: 220,
      height: 28,
      fills: [{ id: 'f-gold', type: 'solid', enabled: true, color: '#fbbf24', opacity: 1 }],
      text: {
        content: '14,850 ALTIN • LVL 42',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 15,
        fontWeight: 800,
        letterSpacing: 1.4,
        lineHeight: 1.2,
        textAlign: 'right',
        verticalAlign: 'middle',
      },
    })
  );

  const slotIds: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const sid = `inv-slot-${i}`;
    slotIds.push(sid);
    const isLegendary = i === 1 || i === 4;
    add(
      baseNode({
        id: sid,
        name: `Item Slot 0${i}`,
        type: 'rectangle',
        parentId: 'inv-grid-panel',
        width: 112,
        height: 112,
        cornerRadius: 12,
        componentTag: 'slot',
        nineSlice: { enabled: true, top: 12, right: 12, bottom: 12, left: 12 },
        fills: [{ id: `${sid}-f`, type: 'solid', enabled: true, color: '#0f172a', opacity: 0.95 }],
        strokes: [
          {
            id: `${sid}-s`,
            enabled: true,
            color: isLegendary ? '#f59e0b' : '#334155',
            width: isLegendary ? 2 : 1.5,
            opacity: 0.95,
            align: 'inside',
          },
        ],
        effects: isLegendary ? [{ id: `${sid}-gl`, type: 'outer-glow', enabled: true, color: '#f59e0b', blur: 16 }] : [],
        transition: { durationMs: 140, easing: 'ease-out' },
        states: { hover: { scale: 1.06 } },
      })
    );
  }

  add(
    baseNode({
      id: 'inv-grid-panel',
      name: 'Equipment Grid (Auto-Layout Wrap)',
      type: 'frame',
      parentId: invFrame.id,
      x: 340,
      y: 160,
      width: 600,
      height: 320,
      cornerRadius: 16,
      childIds: slotIds,
      nineSlice: { enabled: true, top: 20, right: 20, bottom: 20, left: 20 },
      autoLayout: {
        enabled: true,
        direction: 'wrap',
        gap: 20,
        padding: { top: 32, right: 36, bottom: 32, left: 36 },
        justifyContent: 'center',
        alignItems: 'center',
      },
      fills: [{ id: 'f-invp', type: 'solid', enabled: true, color: '#131c31', opacity: 0.92 }],
      strokes: [{ id: 's-invp', enabled: true, color: '#475569', width: 1.5, opacity: 0.7, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'btn-back-menu-lbl',
      name: 'Back Label',
      type: 'text',
      parentId: 'btn-back-menu',
      width: 220,
      height: 24,
      fills: [{ id: 'f-bkl', type: 'solid', enabled: true, color: '#f8fafc', opacity: 1 }],
      text: {
        content: '← ANA MENÜYE DÖN',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 14,
        fontWeight: 700,
        letterSpacing: 1.4,
        lineHeight: 1.2,
        textAlign: 'center',
        verticalAlign: 'middle',
      },
    })
  );

  add(
    baseNode({
      id: 'btn-back-menu',
      name: 'Back To Menu Button',
      type: 'frame',
      parentId: invFrame.id,
      x: 500,
      y: 540,
      width: 280,
      height: 50,
      cornerRadius: 10,
      componentTag: 'button',
      navigateToFrameId: 'frame-main-menu',
      childIds: ['btn-back-menu-lbl'],
      autoLayout: {
        enabled: true,
        direction: 'horizontal',
        gap: 8,
        padding: { top: 12, right: 20, bottom: 12, left: 20 },
        justifyContent: 'center',
        alignItems: 'center',
      },
      fills: [{ id: 'f-bk', type: 'solid', enabled: true, color: '#1e293b', opacity: 0.95 }],
      strokes: [{ id: 's-bk', enabled: true, color: '#38bdf8', width: 1.5, opacity: 0.85, align: 'inside' }],
      transition: { durationMs: 150, easing: 'ease-out' },
      states: { hover: { scale: 1.04 }, pressed: { scale: 0.96 } },
    })
  );

  // =========================================================================
  // PAGE 2: VECTOR LOGO & AI VECTORIZER LAB
  // =========================================================================
  const logoFrame = add(
    baseNode({
      id: 'frame-logo-artboard',
      name: 'Logo Artboard (600x600)',
      type: 'frame',
      x: 160,
      y: 100,
      width: 600,
      height: 600,
      cornerRadius: 28,
      childIds: ['logo-shield-outer', 'logo-star-core', 'logo-wordmark'],
      fills: [
        {
          id: 'f-lg-bg',
          type: 'radial-gradient',
          enabled: true,
          opacity: 1,
          stops: [
            { offset: 0, color: '#1e1b4b' },
            { offset: 1, color: '#090d16' },
          ],
        },
      ],
      strokes: [{ id: 's-lg-b', enabled: true, color: '#4f46e5', width: 2, opacity: 0.6, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'logo-shield-outer',
      name: 'Hexagon Shield Base',
      type: 'polygon',
      parentId: logoFrame.id,
      x: 160,
      y: 85,
      width: 280,
      height: 280,
      polygonSides: 6,
      fills: [
        {
          id: 'f-hex',
          type: 'linear-gradient',
          enabled: true,
          opacity: 1,
          angle: 135,
          stops: [
            { offset: 0, color: '#38bdf8' },
            { offset: 0.5, color: '#6366f1' },
            { offset: 1, color: '#ec4899' },
          ],
        },
      ],
      strokes: [{ id: 's-hex', enabled: true, color: '#e0e7ff', width: 4, opacity: 0.9, align: 'inside' }],
      effects: [{ id: 'ef-hex', type: 'outer-glow', enabled: true, color: '#6366f1', blur: 32 }],
    })
  );

  add(
    baseNode({
      id: 'logo-star-core',
      name: 'Nova Emblem Star',
      type: 'star',
      parentId: logoFrame.id,
      x: 215,
      y: 140,
      width: 170,
      height: 170,
      polygonSides: 8,
      starInnerRadius: 0.42,
      fills: [{ id: 'f-st', type: 'solid', enabled: true, color: '#fef08a', opacity: 1 }],
      effects: [{ id: 'ef-st', type: 'outer-glow', enabled: true, color: '#facc15', blur: 20 }],
    })
  );

  add(
    baseNode({
      id: 'logo-wordmark',
      name: 'Studio Wordmark',
      type: 'text',
      parentId: logoFrame.id,
      x: 70,
      y: 430,
      width: 460,
      height: 70,
      fills: [{ id: 'f-wm', type: 'solid', enabled: true, color: '#ffffff', opacity: 1 }],
      effects: [{ id: 'ef-wm', type: 'drop-shadow', enabled: true, color: '#000000', x: 0, y: 8, blur: 16 }],
      text: {
        content: 'PREDATOR PAINT',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 40,
        fontWeight: 900,
        letterSpacing: 4,
        lineHeight: 1.1,
        textAlign: 'center',
        verticalAlign: 'middle',
        uppercase: true,
      },
    })
  );

  // =========================================================================
  // PAGE 3: STORYBOARD & 2D LINE ANIMATION CUTSCENE STAGE
  // =========================================================================
  const storyStage = add(
    baseNode({
      id: 'frame-story-stage',
      name: 'Cutscene Stage (1280x720)',
      type: 'frame',
      x: 80,
      y: 60,
      width: 1280,
      height: 720,
      childIds: ['story-moon', 'story-horizon', 'story-speech-1'],
      fills: [
        {
          id: 'f-st-bg',
          type: 'linear-gradient',
          enabled: true,
          opacity: 1,
          angle: 180,
          stops: [
            { offset: 0, color: '#090d1f' },
            { offset: 0.7, color: '#141c36' },
            { offset: 1, color: '#060913' },
          ],
        },
      ],
      strokes: [{ id: 's-st-fr', enabled: true, color: '#38bdf8', width: 2, opacity: 0.4, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'story-moon',
      name: 'Crimson Eclipse Moon',
      type: 'ellipse',
      parentId: storyStage.id,
      x: 830,
      y: 70,
      width: 240,
      height: 240,
      fills: [
        {
          id: 'f-moon',
          type: 'radial-gradient',
          enabled: true,
          opacity: 0.85,
          stops: [
            { offset: 0, color: '#fda4af' },
            { offset: 0.65, color: '#e11d48' },
            { offset: 1, color: '#4c0519' },
          ],
        },
      ],
      effects: [{ id: 'ef-moon', type: 'outer-glow', enabled: true, color: '#f43f5e', blur: 48 }],
    })
  );

  add(
    baseNode({
      id: 'story-horizon',
      name: 'Ruined Cliff Ground',
      type: 'path',
      parentId: storyStage.id,
      x: 0,
      y: 492,
      width: 1280,
      height: 228,
      svgPath: 'M 0 25 L 340 4 L 680 18 L 1040 0 L 1280 28 L 1280 228 L 0 228 Z',
      fills: [{ id: 'f-cliff', type: 'solid', enabled: true, color: '#070a14', opacity: 1 }],
      strokes: [{ id: 's-cliff', enabled: true, color: '#334155', width: 2, opacity: 0.8, align: 'inside' }],
    })
  );

  add(
    baseNode({
      id: 'story-speech-1',
      name: 'Comic Dialogue Bubble',
      type: 'speech-bubble',
      parentId: storyStage.id,
      x: 110,
      y: 90,
      width: 300,
      height: 105,
      cornerRadius: 18,
      speechBubble: {
        style: 'speech',
        speaker: 'KAEL',
        tailPosition: 'bottom-right',
        tailOffset: 0.78,
      },
      fills: [{ id: 'f-bub', type: 'solid', enabled: true, color: '#0f172a', opacity: 0.94 }],
      strokes: [{ id: 's-bub', enabled: true, color: '#38bdf8', width: 2.5, opacity: 1, align: 'inside' }],
      effects: [{ id: 'ef-bub', type: 'outer-glow', enabled: true, color: '#0ea5e9', blur: 16 }],
      text: {
        content: 'Mühür kırılıyor... Kılıcımı takip et!',
        fontFamily: 'Segoe UI, Inter, sans-serif',
        fontSize: 16,
        fontWeight: 700,
        letterSpacing: 0.4,
        lineHeight: 1.3,
        textAlign: 'center',
        verticalAlign: 'middle',
      },
    })
  );

  return {
    version: '2.0.0',
    name: 'Aether Vanguard — UI, Logo & Cutscene Studio',
    activePageId: 'page-game-ui',
    pages: [
      {
        id: 'page-game-ui',
        name: '01 • Oyun UI & HUD',
        rootIds: ['frame-main-menu', 'frame-inventory-hud'],
        background: '#070a12',
      },
      {
        id: 'page-logo-lab',
        name: '02 • Vektör Logo & İkon',
        rootIds: ['frame-logo-artboard'],
        background: '#070a12',
      },
      {
        id: 'page-story-anim',
        name: '03 • Hikaye & Çizgi Animasyon',
        rootIds: ['frame-story-stage'],
        background: '#05070e',
        timeline: createDefaultTimeline(),
      },
    ],
    nodes,
    tokens: [
      { id: 'tok-primary', name: 'aether-cyan', category: 'color', value: '#38bdf8', description: 'Ana enerji vurgusu' },
      { id: 'tok-gold', name: 'legendary-gold', category: 'color', value: '#f59e0b', description: 'Efsanevi eşya kenarlığı' },
      { id: 'tok-crimson', name: 'vitality-red', category: 'color', value: '#ef4444', description: 'Can barı rengi' },
      { id: 'tok-surface', name: 'hud-obsidian', category: 'color', value: '#131c31', description: 'Ana HUD panel zemini' },
    ],
    updatedAt: new Date().toISOString(),
  };
}
