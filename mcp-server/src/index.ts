import { compareText, studyText } from './referenceText';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { WebSocket } from 'ws';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DUNGEON_PROPS, DUNGEON_THEMES, LIQUIDS } from './dungeonThemes';
import { creatureClipSchema, creaturePatchSchema, creatureSchema, mergeCreature, resolveCreatureClips } from './creatureDesign';
import { clipSchema, designPatchSchema, designSchema, EXPRESSIONS, faceSchema, HOLDS, holdFor, MATERIALS, PISTOLS, RIFLES, mergeDesign, resolveClips, slotFor } from './characterDesign';
import { ASPECTS, makeFamily, type Member } from './family';
import { checkMachine, machineClipSchema, machinePatchSchema, machineSchema, mergeMachine, resolveMachineClips } from './machineDesign';
import { partSchema, partsProblem } from './partsDesign';
import { checkStoryScene, DRAFT_SIZE, expandRows, FINE_SIZE, storySceneShape } from './sceneDesign';
import { ITEM_KINDS, itemDesignProblem, itemDesignSchema } from './weaponDesign';
import { lineWidth, LOOK_HELP, LOOKS, type Look } from './looks';
import { findingLines, frameCount, renderSprites, runJob, together, type Finding } from './render3d';
import { BRIDGE_PORT, BridgeRequest, BridgeResponse } from '../../src/shared/types/scene';
import { PREDATORPAINT_SCHEMA_DOC } from '../../src/shared/nodeValidation';
import { readBridgeToken } from '../../electron/security';
import { UI_KIT_STYLES } from '../../src/renderer/engine/uiKitStyles';
import { UI_ICONS } from '../../src/renderer/engine/uiKitIcons';
import { WIDGETS } from '../../src/renderer/engine/uiKitBuilder';
import { SCREENS } from '../../src/renderer/engine/uiScreens';
import { REVEAL_WAYS, TRANSITION_WAYS, UI_FX } from '../../src/renderer/engine/uiFx';
import { PIXEL_VFX_ELEMENTS, PIXEL_VFX_PRESETS } from '../../src/renderer/engine/pixelVfxGenerator';
import { getEmitterPresetConfig } from '../../src/renderer/engine/emitterPresets';
import { UI_CHECKS, UI_TARGETS } from '../../src/renderer/engine/uiCheck';

let wsClient: WebSocket | null = null;
const pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function getProjectRoot(): string {
  return path.resolve(__dirname, '..');
}

async function connectToStudio(autoLaunch = true): Promise<WebSocket> {
  if (wsClient && wsClient.readyState === WebSocket.OPEN) {
    return wsClient;
  }

  const tryOpen = async (): Promise<WebSocket> => {
    const token = await readBridgeToken();
    const targetPort = Number(process.env.PREDATORPAINT_BRIDGE_PORT || BRIDGE_PORT);
    return new Promise((resolve, reject) => {
      const sock = new WebSocket(`ws://127.0.0.1:${targetPort}`);
      const timer = setTimeout(() => {
        sock.terminate();
        reject(new Error('Connection timeout'));
      }, 2500);

      sock.once('open', () => {
        // Send mandatory first-message authentication token
        sock.send(JSON.stringify({ type: 'auth', token }));
      });

      const onInitialMessage = (raw: any) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === 'auth_ok') {
            clearTimeout(timer);
            sock.off('message', onInitialMessage);
            sock.on('message', (frame) => {
              try {
                const res = JSON.parse(frame.toString()) as BridgeResponse;
                const waiter = pending.get(res.requestId);
                if (waiter && !res.progress) {
                  pending.delete(res.requestId);
                  if (res.ok) waiter.resolve(res.data);
                  else waiter.reject(new Error(res.error ?? 'Bridge error'));
                }
              } catch {
                // ignore malformed frame
              }
            });
            sock.on('close', () => {
              wsClient = null;
            });
            wsClient = sock;
            resolve(sock);
          } else {
            clearTimeout(timer);
            sock.terminate();
            reject(new Error(msg?.error ?? 'Bridge authentication rejected'));
          }
        } catch (err: any) {
          clearTimeout(timer);
          sock.terminate();
          reject(err);
        }
      };

      sock.on('message', onInitialMessage);

      sock.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  };

  try {
    return await tryOpen();
  } catch (err) {
    if (!autoLaunch) throw err;

    const rootDir = getProjectRoot();
    const electronExe = path.join(
      rootDir,
      'node_modules',
      'electron',
      'dist',
      process.platform === 'win32' ? 'electron.exe' : 'electron'
    );
    const childEnv = { ...process.env };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronExe, ['.'], {
      cwd: rootDir,
      detached: true,
      stdio: 'ignore',
      env: childEnv,
    });
    child.unref();

    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((r) => setTimeout(r, 650));
      try {
        return await tryOpen();
      } catch {
        // wait for Electron window
      }
    }
    throw new Error('Could not connect to PredatorPaint Studio on port ' + BRIDGE_PORT);
  }
}

async function callStudio<T = any>(action: string, payload?: Record<string, unknown>): Promise<T> {
  const sock = await connectToStudio(true);
  const requestId = `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const req: BridgeRequest = { requestId, action, payload };

  const timeoutMs = Number(payload?.timeoutMs ?? 300000);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Studio action timed out: ${action}`));
    }, timeoutMs);

    pending.set(requestId, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    sock.send(JSON.stringify(req));
  });
}

function jsonText(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

const server = new McpServer({
  name: 'predatorpaint-mcp',
  version: '3.1.0',
});

// ============================================================================
// 0. MCP SCHEMA RESOURCE & STRICT ZOD SCENE SCHEMAS
// ============================================================================

server.resource('schema', 'predatorpaint://schema', async () => ({
  contents: [
    {
      uri: 'predatorpaint://schema',
      mimeType: 'text/markdown',
      text: PREDATORPAINT_SCHEMA_DOC,
    },
  ],
}));

const GradientStopZod = z
  .object({
    offset: z.number().min(0).max(1),
    color: z.string(),
    opacity: z.number().min(0).max(1).optional(),
    tokenRef: z.string().optional(),
  })
  .strict();

const FillLayerZod = z
  .object({
    id: z.string(),
    type: z.enum(['solid', 'linear-gradient', 'radial-gradient']),
    enabled: z.boolean(),
    color: z.string().optional(),
    tokenRef: z.string().optional(),
    opacity: z.number().min(0).max(1),
    angle: z.number().optional(),
    x1: z.number().optional(),
    y1: z.number().optional(),
    x2: z.number().optional(),
    y2: z.number().optional(),
    centerX: z.number().optional(),
    centerY: z.number().optional(),
    radius: z.number().optional(),
    stops: z.array(GradientStopZod).optional(),
  })
  .strict();

const StrokeLayerZod = z
  .object({
    id: z.string(),
    enabled: z.boolean(),
    color: z.string(),
    tokenRef: z.string().optional(),
    width: z.number(),
    opacity: z.number().min(0).max(1),
    align: z.enum(['inside', 'center', 'outside']),
    lineCap: z.enum(['butt', 'round', 'square']).optional(),
    lineJoin: z.enum(['miter', 'round', 'bevel']).optional(),
    dashArray: z.array(z.number()).optional(),
  })
  .strict();

const LayerEffectZod = z
  .object({
    id: z.string(),
    type: z.enum(['drop-shadow', 'inner-shadow', 'outer-glow', 'inner-glow', 'layer-blur', 'bevel']),
    enabled: z.boolean(),
    color: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    blur: z.number(),
    spread: z.number().optional(),
  })
  .strict();

const BrushStrokeZod = z
  .object({
    id: z.string().optional(),
    points: z.array(z.object({ x: z.number(), y: z.number(), pressure: z.number().optional() }).strict()),
    color: z.string(),
    width: z.number(),
    opacity: z.number(),
    taperStart: z.number().optional(),
    taperEnd: z.number().optional(),
    smoothing: z.number().optional(),
    cap: z.enum(['round', 'butt']).optional(),
    texture: z.enum(['solid', 'dry', 'pencil', 'gouache', 'paper', 'polygon-fill']).optional(),
    pressureCurve: z.number().optional(),
    closedFill: z.boolean().optional(),
    isEraser: z.boolean().optional(),
  })
  .strict();

const SceneNodePatchZod = z
  .object({
    id: z.string().optional(),
    index: z.number().int().min(0).optional(),
    name: z.string().optional(),
    type: z
      .enum([
        'frame',
        'group',
        'rectangle',
        'ellipse',
        'polygon',
        'star',
        'path',
        'drawing',
        'speech-bubble',
        'text',
        'image',
        'cel',
        'emitter',
      ])
      .optional(),
    parentId: z.string().nullable().optional(),
    childIds: z.array(z.string()).optional(),
    visible: z.boolean().optional(),
    locked: z.boolean().optional(),
    clipContent: z.boolean().optional(),
    maskNodeId: z.string().optional(),
    isMask: z.boolean().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    rotation: z.number().optional(),
    pivotX: z.number().min(0).max(1).optional(),
    pivotY: z.number().min(0).max(1).optional(),
    scaleX: z.number().optional(),
    scaleY: z.number().optional(),
    skewX: z.number().optional(),
    skewY: z.number().optional(),
    sizingHorizontal: z.enum(['fixed', 'hug', 'fill']).optional(),
    sizingVertical: z.enum(['fixed', 'hug', 'fill']).optional(),
    opacity: z.number().min(0).max(1).optional(),
    blendMode: z.enum(['normal', 'multiply', 'screen', 'overlay', 'plus-lighter']).optional(),
    cornerRadius: z.union([z.number(), z.tuple([z.number(), z.number(), z.number(), z.number()])]).optional(),
    fills: z.array(FillLayerZod).optional(),
    strokes: z.array(StrokeLayerZod).optional(),
    effects: z.array(LayerEffectZod).optional(),
    autoLayout: z
      .object({
        enabled: z.boolean(),
        direction: z.enum(['horizontal', 'vertical', 'wrap']),
        gap: z.number(),
        padding: z.object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() }).strict(),
        justifyContent: z.enum(['start', 'center', 'end', 'space-between']),
        alignItems: z.enum(['start', 'center', 'end', 'stretch']),
      })
      .strict()
      .optional(),
    nineSlice: z
      .object({
        enabled: z.boolean(),
        top: z.number(),
        right: z.number(),
        bottom: z.number(),
        left: z.number(),
      })
      .strict()
      .optional(),
    polygonSides: z.number().optional(),
    starInnerRadius: z.number().optional(),
    svgPath: z.string().optional(),
    intrinsicPathWidth: z.number().optional(),
    intrinsicPathHeight: z.number().optional(),
    points: z.array(z.record(z.any())).optional(),
    closedPath: z.boolean().optional(),
    brushStrokes: z.array(BrushStrokeZod).optional(),
    speechBubble: z
      .object({
        style: z.enum(['speech', 'shout', 'thought', 'narration']),
        speaker: z.string().optional(),
        tailPosition: z.enum(['bottom-left', 'bottom-right', 'top-left', 'none']),
        tailOffset: z.number(),
      })
      .strict()
      .optional(),
    imageUrl: z.string().optional(),
    assetId: z.string().optional(),
    celFrames: z.record(z.array(BrushStrokeZod)).optional(),
    holdPreviousCel: z.boolean().optional(),
    emitter: z
      .object({
        preset: z.enum([
          'smoke',
          'dust',
          'rain',
          'snow',
          'leaves',
          'fireflies',
          'embers',
          'sparks',
          'magic',
          'ash',
          'bubbles',
          'custom',
        ]),
        seed: z.number(),
        rate: z.number(),
        lifetimeFrames: z.number(),
        speed: z.number(),
        spreadAngle: z.number(),
        directionAngle: z.number(),
        gravityY: z.number(),
        windX: z.number(),
        startSize: z.number(),
        endSize: z.number(),
        startOpacity: z.number(),
        endOpacity: z.number(),
        color: z.string(),
        endColor: z.string().optional(),
        blendMode: z.enum(['normal', 'lighter']).optional(),
        stampPath: z.string().optional(),
        bursts: z
          .array(
            z
              .object({
                frame: z.number().int().min(0),
                count: z.number().int().min(1),
                x: z.number().optional(),
                y: z.number().optional(),
                speed: z.number().optional(),
                spreadAngle: z.number().optional(),
              })
              .strict()
          )
          .optional(),
      })
      .strict()
      .optional(),
    motions: z
      .array(
        z
          .object({
            type: z.enum(['sway', 'bob', 'flicker', 'boil', 'parallax']),
            enabled: z.boolean(),
            amplitude: z.number().optional(),
            speed: z.number().optional(),
            depth: z.number().optional(),
            seed: z.number().optional(),
          })
          .strict()
      )
      .optional(),
    text: z
      .object({
        content: z.string(),
        fontFamily: z.string(),
        fontTokenRef: z.string().optional(),
        fontSize: z.number(),
        fontWeight: z.number(),
        letterSpacing: z.number(),
        lineHeight: z.number(),
        textAlign: z.enum(['left', 'center', 'right']),
        verticalAlign: z.enum(['top', 'middle', 'bottom']),
        uppercase: z.boolean().optional(),
        wordWrap: z.boolean().optional(),
        strokeColor: z.string().optional(),
        strokeWidth: z.number().optional(),
        shadowColor: z.string().optional(),
        shadowBlur: z.number().optional(),
        shadowOffsetX: z.number().optional(),
        shadowOffsetY: z.number().optional(),
      })
      .strict()
      .optional(),
    states: z.record(z.any()).optional(),
    transition: z.object({ durationMs: z.number(), easing: z.string() }).strict().optional(),
    navigateToFrameId: z.string().optional(),
    componentTag: z.string().optional(),
    generatorMeta: z
      .object({
        kind: z.enum(['paint_over', 'ink_outline']),
        params: z.record(z.any()),
      })
      .optional(),
  })
  .strict();

const SceneNodeUpsertZod = SceneNodePatchZod.extend({ id: z.string() }).strict();

// ============================================================================
// 1. STUDIO, WORKSPACE, PAGE & SELECTION TOOLS
// ============================================================================

server.tool(
  'get_studio_status',
  'Returns active PredatorPaint project metadata, revision, workspaceMode (design|animation), pages, selectedIds, totalNodes, and design tokens.',
  {},
  async () => jsonText(await callStudio('get_studio_status'))
);

server.tool(
  'begin_batch',
  'Opens an atomic Undo/Redo transaction so multiple subsequent MCP calls collapse into a single Ctrl+Z undo step.',
  {},
  async () => jsonText(await callStudio('begin_batch'))
);

server.tool(
  'end_batch',
  'Closes an atomic Undo/Redo transaction opened by begin_batch.',
  {},
  async () => jsonText(await callStudio('end_batch'))
);

server.tool(
  'get_job_status',
  'Queries progress, status, and result of a long-running background export/render job (or lists all jobs when jobId is omitted).',
  { jobId: z.string().optional() },
  async (args) => jsonText(await callStudio('get_job_status', args))
);

server.tool(
  'cancel_job',
  'Cancels a running background export/video job by jobId.',
  { jobId: z.string() },
  async (args) => jsonText(await callStudio('cancel_job', args))
);

server.tool(
  'set_workspace_mode',
  'Switches PredatorPaint between "design" (UI/Vector/Logo), "animation" (2D Line Animation & Cutscene Storyboard), "vfx" (2D/3D Game VFX & Skill Studio), and "pixel" (PixelLab-grade Pixel Character & Sprite Studio) workspace modes.',
  { mode: z.enum(['design', 'animation', 'vfx', 'pixel']) },
  async (args) => jsonText(await callStudio('set_workspace_mode', args))
);

server.tool(
  'get_selection',
  'Returns the full SceneNode objects currently selected by the user.',
  {},
  async () => jsonText(await callStudio('get_selection'))
);

server.tool(
  'get_node_tree',
  'Reads the hierarchical SceneNode tree for a page or specific Frame/Group.',
  {
    pageId: z.string().optional(),
    nodeId: z.string().optional(),
    detailed: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('get_node_tree', args))
);

server.tool(
  'manage_page',
  'Creates, selects, renames, or deletes pages (set withTimeline=true for 2D animation/cutscene pages).',
  {
    op: z.enum(['create', 'select', 'rename', 'delete']),
    pageId: z.string().optional(),
    name: z.string().optional(),
    background: z.string().optional(),
    withTimeline: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('manage_page', args))
);

// ============================================================================
// 2. VISUAL LOOKDEV, AI REFERENCE MATCHING & IMAGE-TO-VECTOR TRACING
// ============================================================================

server.tool(
  'capture_screenshot',
  'Renders a crisp PNG visual preview of a target Frame/Logo/Node (supports crop, maxSize, multi-frame contact sheet `frames: [...]`, and side-by-side + diff heatmap `compareWith`!).',
  {
    targetNodeId: z.string().optional(),
    animationFrame: z.number().int().min(0).optional().describe('Optional 2D animation frame index (0-based)'),
    frames: z.array(z.number().int().min(0)).optional().describe('Render multiple frames onto a single contact-sheet image'),
    columns: z.number().int().min(1).max(16).optional().describe('Optional column count for multi-frame contact sheet'),
    labels: z.boolean().optional().describe('Set false to hide F#<frame> badges on contact sheet cells'),
    crop: z
      .object({
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .optional(),
    maxSize: z.number().int().min(64).max(4096).optional().describe('Downscales longest edge to <= maxSize px'),
    compareWith: z.string().optional().describe('Reference image path or dataUrl for side-by-side + diff heatmap'),
    includeSubtitles: z.boolean().optional(),
    scale: z.number().min(0.25).max(4).optional(),
    background: z.string().optional(),
  },
  async (args) => {
    const snap = await callStudio<{
      nodeId: string;
      name: string;
      animationFrame: number | null;
      diffPercent?: number;
      width: number;
      height: number;
      base64: string;
    }>('capture_screenshot', args);

    return {
      content: [
        {
          type: 'text' as const,
          text: `Captured "${snap.name}" (${snap.nodeId})${snap.animationFrame !== null ? ` @ frame ${snap.animationFrame}` : ''} [${snap.width}x${snap.height}px]${snap.diffPercent !== undefined ? ` | diff=${snap.diffPercent}%` : ''}.`,
        },
        {
          type: 'image' as const,
          data: snap.base64,
          mimeType: 'image/png',
        },
      ],
    };
  }
);

server.tool(
  'set_reference_image',
  'Places a local AI-generated photo/logo onto the canvas as a side-by-side or translucent underlay reference guide.',
  {
    imagePath: z.string().optional().describe('Absolute path to local PNG/JPG/WebP file'),
    imageDataUrl: z.string().optional(),
    name: z.string().optional(),
    mode: z.enum(['side-by-side', 'underlay']).default('side-by-side'),
    opacity: z.number().min(0.1).max(1).default(0.85),
    x: z.number().default(-480),
    y: z.number().default(100),
    width: z.number().default(420),
    height: z.number().default(420),
  },
  async (args) => jsonText(await callStudio('set_reference_image', args))
);

server.tool(
  'get_reference_image',
  'Returns the currently active reference image on the page as a PNG image block so you can visually analyze it and recreate an exact vector replica.',
  {},
  async () => {
    const ref = await callStudio<{ name: string; width: number; height: number; base64: string }>('get_reference_image');
    return {
      content: [
        { type: 'text' as const, text: `Reference "${ref.name}" (${ref.width}x${ref.height})` },
        { type: 'image' as const, data: ref.base64, mimeType: 'image/png' },
      ],
    };
  }
);

server.tool(
  'trace_image_to_vectors',
  'High-Fidelity 1:1 Logo Vectorizer! Automatically removes solid corner background via flood-fill and converts any PNG/JPG/WebP logo into crisp, corner-preserving, gap-free editable SVG vector layers (up to 64 perceptual K-Means++ colors & 1400px tracing resolution). Pass highFidelity=true for exact 1:1 game logo reproduction.',
  {
    imagePath: z.string().optional().describe('Absolute path to local PNG/JPG/WebP image (or omit to trace active reference image)'),
    name: z.string().default('Vectorized AI Logo'),
    parentId: z.string().nullable().optional(),
    x: z.number().default(80),
    y: z.number().default(60),
    width: z.number().optional().describe('Target width (auto-preserves image aspect ratio when omitted)'),
    height: z.number().optional().describe('Target height (auto-preserves image aspect ratio when omitted)'),
    highFidelity: z.boolean().default(false).describe('Enable 1:1 Logo preset (1024px resolution, 32 colors, tight 0.55px curves, seamBleed=true)'),
    colorCount: z.number().int().min(1).max(64).optional().describe('Number of perceptual K-Means++ colors (1..64)'),
    maxResolution: z.number().int().min(64).max(2048).optional().describe('Tracing sample resolution (default 1600 in highFidelity mode)'),
    removeBackground: z.boolean().default(true),
    bgTolerance: z.number().min(5).max(120).optional().describe('Corner flood-fill background tolerance (default 24 in highFidelity mode)'),
    simplifyEpsilon: z.number().min(0.2).max(3).optional().describe('RDP curve tightness (lower = sharper 1:1 fidelity; default 0.55 in highFidelity mode)'),
    cornerAngleDeg: z.number().min(10).max(90).optional().describe('Sharp corner preservation angle threshold in degrees (default 38)'),
    minRegionPixels: z.number().int().min(1).max(50).optional(),
    seamBleed: z.boolean().optional().describe('Add 0.8px matching-color stroke to eliminate hairline seams between adjacent color regions'),
    splitComponents: z.boolean().optional().describe('Split spatially disconnected islands into separate animatable vector nodes'),
    verbose: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('trace_image_to_vectors', args))
);

server.tool(
  'generate_ai_image',
  'Generates a brand-new AI logo/concept image via Gemini API (gemini-nano-banana-2.1 / gemini-3.1-flash-image) and optionally converts it straight into editable vector layers.',
  {
    prompt: z.string(),
    model: z.string().default('gemini-nano-banana-2.1'),
    apiKey: z.string().optional().describe('Optional Gemini API key if not set in GEMINI_API_KEY env'),
    vectorize: z.boolean().default(true),
    colorCount: z.number().int().min(2).max(8).default(4),
    x: z.number().default(160),
    y: z.number().default(120),
    width: z.number().default(420),
    height: z.number().default(420),
  },
  async (args) => jsonText(await callStudio('generate_ai_image', args))
);

// ============================================================================
// 3. VECTOR, SHAPE, BOOLEAN, INK BRUSH & SPEECH BUBBLE AUTHORING
// ============================================================================

// batch_upsert_nodes: one definition below (merged 2026-12-20, it was registered twice)

server.tool(
  'create_frame',
  'Creates a new screen Frame or Auto-Layout HUD container.',
  {
    id: z.string().optional(),
    name: z.string(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(100),
    y: z.number().default(100),
    width: z.number().default(1280),
    height: z.number().default(720),
    cornerRadius: z.number().default(0),
    fillHex: z.string().default('#0f172a'),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        node: {
          id: args.id,
          name: args.name,
          type: 'frame',
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          cornerRadius: args.cornerRadius,
          fills: [{ id: 'f-main', type: 'solid', enabled: true, color: args.fillHex, opacity: 1 }],
        },
      })
    )
);

server.tool(
  'create_shape',
  'Creates a geometric shape (rectangle, ellipse, polygon, or star).',
  {
    id: z.string().optional(),
    name: z.string(),
    type: z.enum(['rectangle', 'ellipse', 'polygon', 'star']),
    parentId: z.string().nullable().optional(),
    x: z.number().default(80),
    y: z.number().default(80),
    width: z.number().default(160),
    height: z.number().default(160),
    cornerRadius: z.number().default(8),
    polygonSides: z.number().optional(),
    starInnerRadius: z.number().optional(),
    fillHex: z.string().default('#38bdf8'),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        node: {
          id: args.id,
          name: args.name,
          type: args.type,
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          cornerRadius: args.cornerRadius,
          polygonSides: args.polygonSides,
          starInnerRadius: args.starInnerRadius,
          fills: [{ id: 'f-shape', type: 'solid', enabled: true, color: args.fillHex, opacity: 1 }],
        },
      })
    )
);

server.tool(
  'create_vector_path',
  'Creates a custom vector logo/icon layer using an SVG d-path string in local coordinates (0..width, 0..height).',
  {
    id: z.string().optional(),
    name: z.string(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(100),
    y: z.number().default(100),
    width: z.number(),
    height: z.number(),
    svgPath: z.string(),
    fillHex: z.string().optional(),
    strokeHex: z.string().optional(),
    strokeWidth: z.number().default(2),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        node: {
          id: args.id,
          name: args.name,
          type: 'path',
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          svgPath: args.svgPath,
          fills: args.fillHex ? [{ id: 'f-vec', type: 'solid', enabled: true, color: args.fillHex, opacity: 1 }] : [],
          strokes: args.strokeHex
            ? [{ id: 's-vec', enabled: true, color: args.strokeHex, width: args.strokeWidth, opacity: 1, align: 'center' }]
            : [],
        },
      })
    )
);

server.tool(
  'create_ink_drawing',
  'Creates a static 2D calligraphic/tapered ink illustration layer from one or more freehand brush strokes.',
  {
    id: z.string().optional(),
    name: z.string().default('Ink Illustration'),
    parentId: z.string().nullable().optional(),
    x: z.number().default(0),
    y: z.number().default(0),
    width: z.number().default(600),
    height: z.number().default(600),
    strokes: z.array(
      z.object({
        points: z.array(z.object({ x: z.number(), y: z.number(), pressure: z.number().optional() })),
        color: z.string().default('#f8fafc'),
        width: z.number().default(5),
        opacity: z.number().default(1),
        taperStart: z.number().default(0.35),
        taperEnd: z.number().default(0.55),
        cap: z.enum(['round', 'butt']).optional(),
        texture: z.enum(['solid', 'dry', 'pencil', 'gouache', 'paper', 'polygon-fill']).optional(),
        pressureCurve: z.number().optional(),
        closedFill: z.boolean().optional(),
      })
    ),
    verbose: z.boolean().optional(),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        verbose: args.verbose,
        node: {
          id: args.id,
          name: args.name,
          type: 'drawing',
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          fills: [],
          strokes: [],
          brushStrokes: args.strokes.map((s, i) => ({ id: `st-${i}`, ...s })),
        },
      })
    )
);

server.tool(
  'create_speech_bubble',
  'Creates a comic / cutscene dialogue speech bubble (speech, shout starburst, or narration box) with speaker badge.',
  {
    id: z.string().optional(),
    name: z.string().default('Dialogue Bubble'),
    parentId: z.string().nullable().optional(),
    x: z.number().default(100),
    y: z.number().default(80),
    width: z.number().default(300),
    height: z.number().default(110),
    speaker: z.string().optional(),
    dialogue: z.string(),
    bubbleStyle: z.enum(['speech', 'shout', 'narration']).default('speech'),
    tailPosition: z.enum(['bottom-left', 'bottom-right', 'top-left', 'none']).default('bottom-left'),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        node: {
          id: args.id,
          name: args.name,
          type: 'speech-bubble',
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          speechBubble: {
            style: args.bubbleStyle,
            speaker: args.speaker,
            tailPosition: args.tailPosition,
            tailOffset: args.tailPosition === 'bottom-right' ? 0.75 : 0.25,
          },
          text: {
            content: args.dialogue,
            fontFamily: 'Segoe UI, Inter, sans-serif',
            fontSize: 16,
            fontWeight: 700,
            letterSpacing: 0.4,
            lineHeight: 1.25,
            textAlign: 'center',
            verticalAlign: 'middle',
          },
        },
      })
    )
);

server.tool(
  'boolean_operation',
  'Combines 2+ shapes/paths mathematically via Paper.js boolean geometry (union, subtract, intersect, exclude).',
  {
    operation: z.enum(['union', 'subtract', 'intersect', 'exclude']),
    nodeIds: z.array(z.string()).min(2),
  },
  async (args) => jsonText(await callStudio('boolean_operation', args))
);

server.tool(
  'create_text',
  'Creates a rich typography layer.',
  {
    id: z.string().optional(),
    name: z.string(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(40),
    y: z.number().default(40),
    width: z.number().default(280),
    height: z.number().default(44),
    content: z.string(),
    fontSize: z.number().default(20),
    fontWeight: z.number().default(700),
    letterSpacing: z.number().default(1.2),
    textAlign: z.enum(['left', 'center', 'right']).default('center'),
    colorHex: z.string().default('#f8fafc'),
    uppercase: z.boolean().optional(),
    strokeColor: z.string().optional().describe('Outline around the letters'),
    strokeWidth: z.number().min(0).optional().describe('Outline width in pixels, outside the letters'),
    shadowColor: z.string().optional(),
    shadowBlur: z.number().min(0).optional(),
    shadowOffsetX: z.number().optional(),
    shadowOffsetY: z.number().optional(),
  },
  async (args) =>
    jsonText(
      await callStudio('create_node', {
        parentId: args.parentId ?? null,
        node: {
          id: args.id,
          name: args.name,
          type: 'text',
          x: args.x,
          y: args.y,
          width: args.width,
          height: args.height,
          fills: [{ id: 'f-txt', type: 'solid', enabled: true, color: args.colorHex, opacity: 1 }],
          text: {
            content: args.content,
            fontFamily: 'Segoe UI, Inter, sans-serif',
            fontSize: args.fontSize,
            fontWeight: args.fontWeight,
            letterSpacing: args.letterSpacing,
            lineHeight: 1.2,
            textAlign: args.textAlign,
            verticalAlign: 'middle',
            uppercase: args.uppercase,
            strokeColor: args.strokeColor,
            strokeWidth: args.strokeWidth,
            shadowColor: args.shadowColor,
            shadowBlur: args.shadowBlur,
            shadowOffsetX: args.shadowOffsetX,
            shadowOffsetY: args.shadowOffsetY,
          },
        },
      })
    )
);

server.tool(
  'insert_game_preset',
  'Spawns a pre-styled game widget or prop template (button, slot, hp-bar, crest, hud-panel, wooden-board, letter) onto the active frame.',
  {
    preset: z.enum(['button', 'slot', 'hp-bar', 'crest', 'hud-panel', 'wooden-board', 'letter']),
    verbose: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('insert_game_preset', args))
);

// ============================================================================
// 3B. STAGE 6 AGENT POWER TOOLS (Z-ORDER, GROUP, ALIGN, SVG/IMAGE, PAINT/INK)
// ============================================================================

const widgetSchema = z
  .object({
    part: z.enum(WIDGETS),
    id: z.string().optional().describe('Own id for the widget; its parts get id_label, id_icon, id_fill ...'),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    text: z.string().optional().describe('Label, or the body of a tooltip or toast'),
    title: z.string().optional().describe('Heading of a tooltip or toast; body text of a window'),
    items: z.array(z.string()).min(1).max(8).optional().describe('tabs: their names'),
    active: z.number().int().min(0).optional().describe('tabs: which one is on'),
    icon: z.enum(UI_ICONS).optional(),
    second: z.boolean().optional().describe('button: the quiet version, for everything but the main action'),
    rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).optional().describe('slot, tooltip'),
    count: z.number().optional().describe('slot: number in the corner'),
    color: z.string().optional().describe('bar: health, mana, stamina, xp, shield or #rrggbb; icon: #rrggbb for a one-colored icon'),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Main color of this widget only, e.g. red for a delete button'),
    value: z.number().optional().describe('bar, slider'),
    max: z.number().positive().optional().describe('bar: with it the bar shows "value / max". Default 100'),
    on: z.boolean().optional().describe('checkbox, switch'),
    disabled: z.boolean().optional(),
    fontSize: z.number().positive().optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
  })
  .strict();

server.tool(
  'create_ui_kit',
  'Game UI in one of six drawn styles, with real materials, all button looks, working bars, tabs, checkboxes, switches and sliders. Styles: stone (stone and gold, dark fantasy), wood (wood and parchment, adventure), gothic (iron and blood red, horror), hologram (sci-fi), cartoon (glossy, mobile), modern (plain, strategy). op sheet: a new page with every widget. op add: puts the given widgets into a frame. op restyle: gives existing screens another style, accent or font, places stay. Parts are redrawn at any size, so resize them freely with transform_node; change words with patch_nodes on the text ids. Goes to Unity with export_unity_bundle as working prefabs. Use ONE style for a whole game. Returns a picture.',
  {
    op: z.enum(['sheet', 'add', 'restyle']).optional().describe('Default: add with widgets, restyle with nodeIds, else sheet'),
    style: z.enum(UI_KIT_STYLES).optional().describe('Needed for sheet and add'),
    accent: z.string().regex(/^(#[0-9a-fA-F]{6})?$/).optional().describe('Main color of buttons, tabs, switches; default from the style. Empty text on restyle = back to the default'),
    titleFont: z.string().optional().describe('Font family of titles and buttons, e.g. one loaded with load_font'),
    bodyFont: z.string().optional(),
    widgets: z.array(widgetSchema).min(1).max(120).optional(),
    parentId: z.string().optional().describe('add: frame or window that gets the widgets. Default: first frame of the page'),
    nodeIds: z.array(z.string()).min(1).optional().describe('restyle: screens or widgets'),
    picture: z.boolean().default(true),
  },
  async ({ picture, ...args }) => {
    const made = await callStudio<any>('create_ui_kit', args);
    const content: any[] = [{ type: 'text' as const, text: JSON.stringify(made) }];
    if (picture) {
      const snap = await callStudio<any>('capture_screenshot', { targetNodeId: made.nodeId, maxSize: 1280 });
      content.push({ type: 'image' as const, data: snap.base64, mimeType: 'image/png' });
    }
    return { content };
  }
);

server.tool(
  'undo',
  'Reverts the most recent project mutation or batch transaction.',
  {},
  async () => jsonText(await callStudio('undo'))
);

server.tool(
  'redo',
  'Re-applies a previously undone project mutation or batch transaction.',
  {},
  async () => jsonText(await callStudio('redo'))
);

server.tool(
  'reorder_nodes',
  'Controls exact Z-order of nodes inside their parent container (`toFront`, `toBack`, `before`, or `after`).',
  {
    ids: z.array(z.string()).min(1),
    before: z.string().optional(),
    after: z.string().optional(),
    toFront: z.boolean().optional(),
    toBack: z.boolean().optional(),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('reorder_nodes', args))
);

server.tool(
  'group_nodes',
  'Wraps the specified node IDs into a new `group` container while preserving their visual world coordinates.',
  {
    ids: z.array(z.string()).min(1),
    name: z.string().optional(),
    verbose: z.boolean().optional(),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('group_nodes', args))
);

server.tool(
  'ungroup',
  'Dissolves a `group` node and restores its children to the parent container in world coordinates.',
  {
    groupId: z.string(),
    verbose: z.boolean().optional(),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('ungroup', args))
);

server.tool(
  'align',
  'Aligns 2 or more nodes along `left`, `center-x`, `right`, `top`, `center-y`, or `bottom`.',
  {
    ids: z.array(z.string()).min(2),
    mode: z.enum(['left', 'center-x', 'right', 'top', 'center-y', 'bottom']),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('align_nodes', args))
);

server.tool(
  'distribute',
  'Distributes 3 or more nodes with equal spacing along `horizontal` or `vertical` axis.',
  {
    ids: z.array(z.string()).min(3),
    axis: z.enum(['horizontal', 'vertical']),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('distribute_nodes', args))
);

server.tool(
  'find_nodes',
  'Searches nodes by case-insensitive substring `name` and/or `type` (returns concise summaries by default; pass verbose=true for full objects).',
  {
    name: z.string().optional(),
    type: z
      .enum([
        'frame',
        'group',
        'rectangle',
        'ellipse',
        'polygon',
        'star',
        'path',
        'drawing',
        'speech-bubble',
        'text',
        'image',
        'cel',
        'emitter',
      ])
      .optional(),
    pageId: z.string().optional(),
    verbose: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('find_nodes', args))
);

server.tool(
  'get_nodes',
  'Fetches multiple SceneNodes by exact IDs (throws an error if any ID does not exist).',
  {
    ids: z.array(z.string()).min(1),
    verbose: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('get_nodes', args))
);

server.tool(
  'patch_nodes',
  'Applies partial SceneNode property updates across many nodes in one atomic call.',
  {
    patches: z.array(
      z
        .object({
          id: z.string(),
          patch: SceneNodePatchZod,
        })
        .strict()
    ),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('patch_nodes', args))
);

server.tool(
  'import_svg',
  'Imports raw SVG markup (`svg`) or a local `.svg` file (`path`) as editable PredatorPaint vector/group/shape/gradient nodes!',
  {
    svg: z.string().optional().describe('Raw <svg>...</svg> markup'),
    path: z.string().optional().describe('Absolute path to a local .svg file'),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(0),
    y: z.number().default(0),
    verbose: z.boolean().optional().describe('Set true to include full createdIds array'),
  },
  async (args) => jsonText(await callStudio('import_svg', args))
);

server.tool(
  'import_image',
  'Imports a local PNG/JPG/WebP file as an `image` SceneNode while deduplicating binary image data inside `project.assets` by SHA-256!',
  {
    imagePath: z.string().describe('Absolute path to local image file'),
    id: z.string().optional(),
    regenerateNodeId: z.string().optional().describe('Re-run paint_over in-place on an existing painterly node using its saved seed & params'),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(100),
    y: z.number().default(100),
    width: z.number().optional(),
    height: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('import_image', args))
);

server.tool(
  'paint_over',
  'Converts existing vector shapes (`nodeIds`) or an image (`imagePath`) into multi-pass Hertzmann (1998) curved painterly brush strokes that respect BOTH outer silhouettes AND internal color boundaries (`respectColorEdges=true`), adding soft volumetric lighting and organic colorNoise!',
  {
    id: z.string().optional(),
    regenerateNodeId: z.string().optional().describe('Re-run paint_over in-place on an existing painterly node using its saved seed & params'),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    nodeIds: z.array(z.string()).optional(),
    imagePath: z.string().optional(),
    brushRadii: z.array(z.number().positive()).optional().describe('Coarse-to-fine brush radii, e.g. [14, 7, 3.5]'),
    threshold: z.number().min(1).max(255).default(14),
    respectColorEdges: z.boolean().default(true).describe('Keep each brush at least its radius away from internal color boundaries'),
    edgeThreshold: z.number().min(1).max(255).default(26).describe('RGB color jump threshold defining an internal color edge'),
    lighting: z
      .object({
        x: z.number().optional(),
        y: z.number().optional(),
        strength: z.number().min(0).max(1).optional(),
      })
      .optional(),
    colorNoise: z.number().min(0).max(1).default(0.08),
    jitter: z.number().min(0).max(1).default(0.08),
    followEdges: z.boolean().default(true),
    seed: z.number().int().default(42),
    texture: z.enum(['solid', 'dry', 'pencil', 'gouache', 'paper']).default('gouache'),
    maxStrokes: z.number().int().min(10).max(50000).default(3500),
  },
  async (args) => jsonText(await callStudio('paint_over', args))
);

server.tool(
  'ink_outline',
  'Generates occlusion-aware hand-inked outlines along the visible silhouette edges of `nodeIds` (recursively outlines every child shape inside groups/frames by default when `recursive=true`, while omitting edges occluded by higher-Z shapes!).',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    nodeIds: z.array(z.string()).min(1),
    recursive: z.boolean().default(true).describe('Outline every visible child shape inside groups/frames'),
    minSize: z.number().min(0).optional().describe('Skip shapes smaller than minSize px'),
    widthBySize: z.boolean().optional().describe('Scale outline thickness down for small shapes'),
    skipTypes: z
      .array(
        z.enum([
          'frame',
          'group',
          'rectangle',
          'ellipse',
          'polygon',
          'star',
          'path',
          'drawing',
          'speech-bubble',
          'text',
          'image',
          'cel',
          'emitter',
        ])
      )
      .optional(),
    breakAtCorners: z.boolean().optional().describe('Split sharp corners into individual pen strokes'),
    closeGaps: z.number().min(0).max(4).optional().describe('Seal tiny 1-4px cracks between adjacent shapes'),
    width: z.number().min(0.5).max(40).default(4),
    color: z.string().default('#090d16'),
    taper: z.number().min(0).max(0.95).default(0.45),
    wobble: z.number().min(0).max(8).default(1.1),
    seed: z.number().int().default(77),
    regenerateNodeId: z.string().optional().describe('Re-run ink_outline in-place on an existing outline node using its saved seed & params'),
  },
  async (args) => jsonText(await callStudio('ink_outline', args))
);

server.tool(
  'regenerate_art',
  'Re-runs `paint_over` and/or `ink_outline` deterministically (using the saved `seed` and options in `generatorMeta`) after source vector shapes change.',
  {
    nodeIds: z.array(z.string()).optional().describe('Generated drawing node IDs to refresh (defaults to all generated layers in project)'),
  },
  async (args) => jsonText(await callStudio('regenerate_art', args))
);

server.tool(
  'transaction',
  'Executes a sequence of bridge actions (`operations: [{ action, payload }, ...]`) in a single atomic Undo/Redo step, rolling back automatically if any operation fails.',
  {
    operations: z.array(
      z.object({
        action: z.string(),
        payload: z.record(z.any()).optional(),
      })
    ),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('transaction', args))
);

// ============================================================================
// 4. STYLING, AUTO-LAYOUT, 9-SLICE, STATES & TOKENS
// ============================================================================

server.tool(
  'set_style',
  'Updates fills, multi-strokes, cornerRadius, opacity, and game UI effects (outer-glow, inner-glow, drop-shadow, inner-shadow, bevel, layer-blur).',
  {
    nodeId: z.string(),
    cornerRadius: z.union([z.number(), z.tuple([z.number(), z.number(), z.number(), z.number()])]).optional(),
    opacity: z.number().min(0).max(1).optional(),
    fills: z.array(z.record(z.any())).optional(),
    strokes: z.array(z.record(z.any())).optional(),
    effects: z.array(z.record(z.any())).optional(),
  },
  async ({ nodeId, ...patch }) => jsonText(await callStudio('update_node', { nodeId, patch }))
);

server.tool(
  'set_auto_layout',
  'Configures Flexbox Auto-Layout on a Frame/Group (horizontal, vertical, or wrap).',
  {
    nodeId: z.string(),
    enabled: z.boolean().default(true),
    direction: z.enum(['horizontal', 'vertical', 'wrap']).default('vertical'),
    gap: z.number().default(12),
    padding: z
      .object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() })
      .default({ top: 16, right: 16, bottom: 16, left: 16 }),
    justifyContent: z.enum(['start', 'center', 'end', 'space-between']).default('center'),
    alignItems: z.enum(['start', 'center', 'end', 'stretch']).default('center'),
  },
  async ({ nodeId, ...autoLayout }) => jsonText(await callStudio('update_node', { nodeId, patch: { autoLayout } }))
);

server.tool(
  'set_nine_slice',
  'Configures 9-Slice sprite border guides (top, right, bottom, left) for Unity game UI scaling.',
  {
    nodeId: z.string(),
    enabled: z.boolean().default(true),
    top: z.number(),
    right: z.number(),
    bottom: z.number(),
    left: z.number(),
  },
  async ({ nodeId, ...nineSlice }) => jsonText(await callStudio('update_node', { nodeId, patch: { nineSlice } }))
);

server.tool(
  'set_anchor',
  'Says where a UI element hangs when the screen has another shape (21:9, phone, tablet): on an edge, in the middle, or stretched. Without it the place in the design decides: corners keep to their corner, centered things stay centered, backgrounds and bars along an edge stretch. Use it when a preview of export_unity_bundle (previews/21x9.png, phone.png, tablet.png) shows something in the wrong place. Leave out a direction, or pass auto, to let the design decide.',
  {
    nodeId: z.string(),
    horizontal: z.enum(['auto', 'left', 'center', 'right', 'stretch']).default('auto'),
    vertical: z.enum(['auto', 'top', 'middle', 'bottom', 'stretch']).default('auto'),
  },
  async ({ nodeId, horizontal, vertical }) =>
    jsonText(await callStudio('update_node', { nodeId, patch: { anchor: { ...(horizontal !== 'auto' ? { horizontal } : {}), ...(vertical !== 'auto' ? { vertical } : {}) } } }))
);

server.tool(
  'set_interactive_states',
  'Defines interactive widget states (hover, pressed, disabled, focused = selected), micro-animation transition, and prototype target frame. Each state may hold fills, strokes, effects, opacity, scale, offsetX, offsetY, textColor (also colors the texts on the button). All of it reaches the Unity prefab; without a disabled state that one is shown faded. componentTag: button, slot, tab, toggle; progress-bar for a health bar (its filling is the child tagged bar-fill, or the shape itself).',
  {
    nodeId: z.string(),
    componentTag: z.string().optional(),
    navigateToFrameId: z.string().optional(),
    transition: z
      .object({
        durationMs: z.number().default(150),
        easing: z.enum(['linear', 'ease-out', 'ease-in-out', 'spring']).default('ease-out'),
      })
      .optional(),
    states: z.record(z.any()).optional(),
  },
  async ({ nodeId, ...patch }) => jsonText(await callStudio('update_node', { nodeId, patch }))
);

server.tool(
  'transform_node',
  'Moves, resizes, rotates, scales, skews, or sets the rotation/scale pivot (pivotX, pivotY in 0..1) of an existing SceneNode.',
  {
    nodeId: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    rotation: z.number().optional(),
    pivotX: z.number().min(0).max(1).optional(),
    pivotY: z.number().min(0).max(1).optional(),
    scaleX: z.number().optional(),
    scaleY: z.number().optional(),
    skewX: z.number().optional(),
    skewY: z.number().optional(),
  },
  async ({ nodeId, ...patch }) => {
    const updated = await callStudio<any>('update_node', { nodeId, patch });
    return jsonText({ id: updated.id, x: updated.x, y: updated.y, width: updated.width, height: updated.height, rotation: updated.rotation });
  }
);

server.tool(
  'duplicate_nodes',
  'Duplicates nodes, optionally in a rows x cols grid.',
  {
    nodeIds: z.array(z.string()).min(1),
    cols: z.number().int().min(1).optional(),
    rows: z.number().int().min(1).optional(),
    gapX: z.number().optional(),
    gapY: z.number().optional(),
    verbose: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('duplicate_nodes', args))
);

server.tool(
  'delete_nodes',
  'Deletes specified node IDs and their children. Pass keepKeyframes=true if you plan to recreate a node with the same ID without losing its animation track.',
  {
    nodeIds: z.array(z.string()).min(1),
    keepKeyframes: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('delete_nodes', args))
);

server.tool(
  'manage_art_style',
  'Locks one look for the whole game, saved in the project. Set it before making art. Generators then use its sizes, camera, outline, shading, directions and pixel scale for everything you leave out, and every pixel sprite you create or edit is moved to its palette (this cannot be bypassed per call). AI image prompts get the notes and colors. op "check" lists art that differs, "apply" recolors existing pixel sprites, "set" merges with the current style, "clear" removes the lock. Painted sprites are not recolored.',
  {
    op: z.enum(['get', 'set', 'check', 'apply', 'clear']).default('get'),
    nodeIds: z.array(z.string()).optional().describe('check and apply: only these nodes. Default: the whole project'),
    style: z
      .object({
        name: z.string(),
        medium: z.enum(['pixel', 'painted']).describe('Default for create_sprite_from_3d'),
        palette: z.union([z.string(), z.array(z.string())]).describe('Palette name (endesga32, pico8, sweetie16, gameboy, snes-fantasy, cyber-neon, horror-muted) or hex list'),
        paletteFromNodeIds: z.array(z.string()).describe('Take the palette from art you like in this project'),
        paletteImagePath: z.string().describe('Take the palette from an image file. An opaque background counts as a color, so crop it or make it transparent'),
        maxColors: z.number().int().min(4).max(128).describe('Limit for a palette taken from art. Default 32'),
        outline: z.enum(['none', 'black', 'selective']),
        shading: z.enum(['flat', 'cel', 'hue-shifted', 'dithered']),
        perspective: z.enum(['top-down', '3/4-top-down', 'side-view', 'isometric']),
        directions: z.union([z.literal(1), z.literal(4), z.literal(8)]),
        displayScale: z.number().int().min(1).max(12).describe('Screen size of one art pixel for all sprites'),
        sizes: z
          .object({
            character: z.number().int().min(24).max(128),
            item: z.number().int().min(16).max(64),
            tile: z.number().int().min(16).max(64),
            vfx: z.number().int().min(16).max(128),
            painted: z.number().int().min(24).max(384),
          })
          .partial(),
        camera: z
          .object({ elevation: z.number().min(0).max(85), look: z.enum(LOOKS), brightness: z.number().min(0.2).max(4) })
          .partial()
          .describe('For sprites from 3D models; elevation must match the game camera'),
        notes: z.string().max(600).describe('Added to AI image prompts, e.g. "dark fantasy, chunky shapes, light from top left"'),
      })
      .partial()
      .strict()
      .optional(),
  },
  async (args) => jsonText(await callStudio('manage_art_style', args))
);

server.tool(
  'manage_design_tokens',
  'Creates, updates, or deletes game design tokens.',
  {
    op: z.enum(['upsert', 'delete']).default('upsert'),
    tokenId: z.string().optional(),
    token: z
      .object({
        id: z.string().optional(),
        name: z.string(),
        category: z.enum(['color', 'spacing', 'radius', 'font']),
        value: z.union([z.string(), z.number()]),
        description: z.string().optional(),
      })
      .optional(),
  },
  async (args) => jsonText(await callStudio('manage_design_tokens', args))
);

// ============================================================================
// 5. 2D LINE ANIMATION, CEL DRAWING, CAMERA & STORYTELLING CUTSCENE TOOLS
// ============================================================================

server.tool(
  'get_timeline_info',
  'Returns FPS, totalFrames, currentFrame, onionSkin config, 2D celLayers, cameraKeyframes, and cutscene story shots.',
  { pageId: z.string().optional() },
  async (args) => jsonText(await callStudio('get_timeline_info', args))
);

server.tool(
  'configure_timeline',
  'Configures 2D animation FPS (8..60), totalFrames (up to 14400 = 10 min @ 24fps), currentFrame, loop, and Onion Skin settings.',
  {
    fps: z.number().min(1).max(60).optional(),
    totalFrames: z.number().int().min(1).max(14400).optional(),
    currentFrame: z.number().int().min(0).optional(),
    loop: z.boolean().optional(),
    onionSkin: z
      .object({
        enabled: z.boolean().optional(),
        prevFrames: z.number().int().min(0).max(5).optional(),
        nextFrames: z.number().int().min(0).max(5).optional(),
        opacity: z.number().min(0.05).max(0.9).optional(),
      })
      .optional(),
  },
  async (args) => {
    const tl = await callStudio<any>('configure_timeline', args);
    return jsonText({ fps: tl?.fps, totalFrames: tl?.totalFrames, currentFrame: tl?.currentFrame, loop: tl?.loop });
  }
);

// set_keyframes: one definition below (merged 2026-12-20, it was registered twice)

server.tool(
  'get_keyframes',
  'Retrieves keyframe tracks for specified nodeIds (or all animated nodes on the active page).',
  { nodeIds: z.array(z.string()).optional() },
  async (args) => jsonText(await callStudio('get_keyframes', args))
);

server.tool(
  'delete_keyframes',
  'Deletes keyframes by nodeIds, specific frame numbers, or [startFrame, endFrame] range.',
  {
    nodeIds: z.array(z.string()).optional(),
    frames: z.array(z.number().int().min(0)).optional(),
    frameRange: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
  },
  async (args) => jsonText(await callStudio('delete_keyframes', args))
);

server.tool(
  'set_ik',
  'Configures analytical 2-bone Inverse Kinematics with optional joint angle limits (`minRootAngle`, `maxRootAngle`, `minMidAngle`, `maxMidAngle`) and FK/IK blend `mix` (0..1)!',
  {
    id: z.string().optional(),
    root: z.string(),
    mid: z.string(),
    end: z.string(),
    target: z.string(),
    bend: z.union([z.literal(1), z.literal(-1)]).optional(),
    endRotation: z.enum(['follow', 'target', 'fixed']).optional(),
    minRootAngle: z.number().optional(),
    maxRootAngle: z.number().optional(),
    minMidAngle: z.number().optional(),
    maxMidAngle: z.number().optional(),
    mix: z.number().min(0).max(1).optional(),
    enabled: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('set_ik', args))
);

server.tool(
  'create_emitter',
  'Creates a deterministic particle emitter node (smoke, embers, sparks, magic, fireflies, rain, snow, leaves, dust, ash, bubbles, or custom stampPath) inside the scene tree.',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().default(0),
    y: z.number().default(0),
    width: z.number().default(1280),
    height: z.number().default(720),
    preset: z
      .enum([
        'smoke',
        'dust',
        'rain',
        'snow',
        'leaves',
        'fireflies',
        'embers',
        'sparks',
        'magic',
        'ash',
        'bubbles',
        'custom',
      ])
      .default('smoke'),
    seed: z.number().int().optional(),
    rate: z.number().optional(),
    lifetimeFrames: z.number().int().optional(),
    speed: z.number().optional(),
    spreadAngle: z.number().optional(),
    directionAngle: z.number().optional(),
    gravityY: z.number().optional(),
    windX: z.number().optional(),
    startSize: z.number().optional(),
    endSize: z.number().optional(),
    startOpacity: z.number().optional(),
    endOpacity: z.number().optional(),
    color: z.string().optional(),
    endColor: z.string().optional(),
    blendMode: z.enum(['normal', 'lighter']).optional(),
    stampPath: z.string().optional(),
    bursts: z
      .array(
        z.object({
          frame: z.number().int().min(0),
          count: z.number().int().min(1),
          x: z.number().optional(),
          y: z.number().optional(),
          speed: z.number().optional(),
          spreadAngle: z.number().optional(),
        })
      )
      .optional()
      .describe('One-shot particle bursts at specific impact frames (set rate=0 for burst-only dust puffs!)'),
  },
  async ({ id, name, parentId, x, y, width, height, preset, ...overrides }) => {
    const emitter = getEmitterPresetConfig(preset, overrides);
    return jsonText(
      await callStudio('create_node', {
        parentId: parentId ?? null,
        node: {
          id,
          name: name ?? `Particle Emitter (${preset})`,
          type: 'emitter',
          x,
          y,
          width,
          height,
          fills: [],
          strokes: [],
          emitter,
        },
      })
    );
  }
);

server.tool(
  'set_procedural_motion',
  'Attaches procedural secondary animation (sway, bob, flicker, boil line-jitter, or camera parallax depth) to a node.',
  {
    nodeId: z.string(),
    motions: z.array(
      z.object({
        type: z.enum(['sway', 'bob', 'flicker', 'boil', 'parallax']),
        enabled: z.boolean().default(true),
        amplitude: z.number().optional(),
        speed: z.number().optional(),
        depth: z.number().optional(),
        seed: z.number().optional(),
      })
    ),
  },
  async ({ nodeId, motions }) => jsonText(await callStudio('update_node', { nodeId, patch: { motions } }))
);

server.tool(
  'add_audio_track',
  'Adds a .wav or .ogg audio clip to the timeline with startFrame, volume, fade-in/out, and automatic waveform peak extraction.',
  {
    id: z.string().optional(),
    regenerateNodeId: z.string().optional().describe('Re-run paint_over in-place on an existing painterly node using its saved seed & params'),
    name: z.string().optional(),
    filePath: z.string(),
    startFrame: z.number().int().min(0).default(0),
    durationFrames: z.number().int().optional(),
    volume: z.number().min(0).max(2).default(1),
    fadeInFrames: z.number().int().min(0).default(0),
    fadeOutFrames: z.number().int().min(0).default(0),
  },
  async (args) => jsonText(await callStudio('add_audio_track', args))
);

server.tool(
  'set_sequence',
  'Defines a multi-page cinematic scene sequence with cut, dissolve, or fade-black transitions across pages.',
  {
    entries: z.array(
      z.object({
        id: z.string(),
        pageId: z.string(),
        startFrame: z.number().int().optional(),
        endFrame: z.number().int().optional(),
        transition: z.enum(['cut', 'dissolve', 'fade-black']).default('cut'),
        transitionFrames: z.number().int().min(0).default(12),
      })
    ),
  },
  async (args) => jsonText(await callStudio('set_sequence', args))
);

server.tool(
  'load_font',
  'Loads a custom .ttf or .otf font file from disk into the project (embedded in .ppaint by default).',
  {
    filePath: z.string(),
    family: z.string().optional(),
    embed: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('load_font', args))
);

server.tool(
  'manage_cel_layer',
  'Creates, selects, clears, or updates a 2D Frame-by-Frame Cel Animation layer (set holdPreviousCel=true to hold drawings across subsequent frames).',
  {
    op: z.enum(['create', 'select', 'clear', 'update']),
    layerId: z.string().optional(),
    name: z.string().optional(),
    holdPreviousCel: z.boolean().optional(),
    frame: z.number().int().min(0).optional(),
    patch: z.record(z.any()).optional(),
  },
  async (args) => jsonText(await callStudio('manage_cel_layer', args))
);

server.tool(
  'draw_cel_strokes',
  'Draws tapered calligraphic 2D line animation strokes onto a single frame OR across multiple frames at once via framesMap ({"0": [...], "1": [...]}). Coordinates are stage-local (0..stageWidth, 0..stageHeight).',
  {
    layerId: z.string().optional().describe('Target CelLayer ID (defaults to active cel layer)'),
    frame: z.number().int().min(0).optional().describe('Single frame index when passing strokes'),
    strokes: z
      .array(
        z.object({
          points: z.array(z.object({ x: z.number(), y: z.number(), pressure: z.number().optional() })),
          color: z.string().default('#f8fafc'),
          width: z.number().default(5),
          opacity: z.number().default(1),
          taperStart: z.number().default(0.3),
          taperEnd: z.number().default(0.6),
        })
      )
      .optional(),
    framesMap: z
      .record(z.array(z.record(z.any())))
      .optional()
      .describe('Batch multi-frame map: frameIndex string -> array of brush strokes'),
  },
  async (args) => jsonText(await callStudio('draw_cel_strokes', args))
);

server.tool(
  'set_camera_keyframe',
  'Adds or updates a 2D Cutscene Camera keyframe (pan x/y, zoom, rotation, and impact shake) at a specific frame.',
  {
    frame: z.number().int().min(0),
    x: z.number().default(0),
    y: z.number().default(0),
    zoom: z.number().min(0.2).max(5).default(1),
    rotation: z.number().default(0),
    shake: z.number().min(0).max(40).default(0),
    easing: z.enum(['linear', 'ease-in-out', 'spring']).default('ease-in-out'),
  },
  async (args) => jsonText(await callStudio('set_camera_keyframe', args))
);

server.tool(
  'set_node_keyframe',
  'Animates a background prop, character rig piece, logo, or speech bubble (x, y, scale, rotation, opacity) at a specific frame.',
  {
    nodeId: z.string(),
    frame: z.number().int().min(0),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    rotation: z.number().optional(),
    opacity: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('set_node_keyframe', args))
);

const SubtitleStyleZod = z
  .object({
    fontFamily: z.string().optional(),
    fontSize: z.number().min(8).max(140).optional(),
    fontWeight: z.number().optional(),
    textColor: z.string().optional(),
    speakerColor: z.string().optional(),
    strokeColor: z.string().optional(),
    strokeWidth: z.number().min(0).max(20).optional(),
    shadowColor: z.string().optional(),
    shadowBlur: z.number().min(0).optional(),
    shadowOffsetX: z.number().optional(),
    shadowOffsetY: z.number().optional(),
    backgroundMode: z.enum(['none', 'bar', 'box']).optional(),
    backgroundColor: z.string().optional(),
    borderColor: z.string().optional(),
    cornerRadius: z.number().min(0).optional(),
    position: z.enum(['bottom', 'top']).optional(),
    margin: z.number().min(0).optional(),
    paddingX: z.number().min(0).optional(),
    paddingY: z.number().min(0).optional(),
    maxWidth: z.number().positive().optional(),
    wordWrap: z.boolean().optional(),
    typewriter: z.boolean().optional(),
    charsPerSecond: z.number().positive().optional(),
    fadeInFrames: z.number().int().min(0).optional(),
    fadeOutFrames: z.number().int().min(0).optional(),
  })
  .strict();

server.tool(
  'manage_story_shot',
  'Creates, updates, or deletes a storytelling cutscene Shot and configures per-shot or project-wide `subtitleStyle` (custom fonts, stroke/shadow, none/bar/box background, top/bottom position, word-wrap, typewriter reveal, and fade in/out!).',
  {
    op: z.enum(['upsert', 'delete']).default('upsert'),
    shotId: z.string().optional(),
    projectSubtitleStyle: SubtitleStyleZod.optional().describe('Optional project-wide default subtitle style'),
    shot: z
      .object({
        id: z.string().optional(),
        name: z.string(),
        startFrame: z.number().int().min(0),
        endFrame: z.number().int().min(0),
        speaker: z.string().optional(),
        subtitle: z.string().optional(),
        transition: z.enum(['cut', 'fade', 'flash']).optional(),
        style: SubtitleStyleZod.optional(),
        subtitleStyle: SubtitleStyleZod.optional(),
      })
      .optional(),
  },
  async (args) => jsonText(await callStudio('manage_story_shot', args))
);

// ============================================================================
// 6. PROJECT PERSISTENCE & MULTI-ENGINE EXPORTERS
// ============================================================================

server.tool(
  'save_project',
  'Saves the current PredatorPaint project (.ppaint) to disk. Pass saveCopy=true to export a backup copy without changing the user\'s active filePath.',
  {
    filePath: z.string(),
    saveCopy: z.boolean().optional().describe('If true, writes a copy without mutating project.filePath'),
  },
  async (args) => jsonText(await callStudio('save_project', args))
);

server.tool(
  'open_project',
  'Opens an existing .ppaint project file from disk.',
  { filePath: z.string() },
  async (args) => jsonText(await callStudio('open_project', args))
);

server.tool(
  'export_asset',
  'Exports a Frame, Logo, Icon, or specific animation frame to disk as png, svg, webp, pdf, or html-css.',
  {
    nodeId: z.string(),
    format: z.enum(['png', 'svg', 'webp', 'pdf', 'html-css']),
    outputPath: z.string(),
    scale: z.number().default(2),
    animationFrame: z.number().int().min(0).optional(),
    includeSubtitles: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('export_asset', args))
);

server.tool(
  'export_frames',
  'Renders and saves a range of animation frames ([startFrame, endFrame]) to outputDir in one batch call.',
  {
    nodeId: z.string().optional(),
    range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    scale: z.number().default(1),
    format: z.enum(['png', 'webp']).default('png'),
    outputDir: z.string(),
    includeSubtitles: z.boolean().default(true),
    bakeCamera: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('export_frames', args))
);

server.tool(
  'export_layers',
  'Exports every layer of a Frame/Stage as an individual transparent PNG plus layers_manifest.json (positions, Z-order, pivots, blendModes, and keyframes) for layered playback in Unity.',
  {
    nodeId: z.string().optional(),
    outputDir: z.string(),
    scale: z.number().default(1),
    frame: z.number().int().min(0).default(0),
  },
  async (args) => jsonText(await callStudio('export_layers', args))
);

server.tool(
  'export_video',
  'Frame-accurate offline FFmpeg video encoder! Exports H.264 mp4 (+WAV/OGG audio tracks!), alpha-channel VP9 webm (transparent=true), or palette-optimized gif. Pass asyncJob=true for background rendering with get_job_status.',
  {
    nodeId: z.string().optional(),
    pageId: z.string().optional(),
    outputPath: z.string().describe('Absolute path ending in .mp4, .webm, or .gif'),
    format: z.enum(['mp4', 'webm', 'gif']).default('mp4'),
    fps: z.number().min(1).max(60).optional(),
    range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    scale: z.number().min(0.2).max(4).default(1),
    crf: z.number().int().min(0).max(51).optional().describe('FFmpeg CRF quality factor (lower = higher quality; default 18 for mp4, 28 for webm)'),
    audioBitrate: z.string().optional().describe('Audio bitrate, e.g. "192k" or "256k"'),
    transparent: z.boolean().optional().describe('Preserve alpha channel in VP9 webm'),
    includeSubtitles: z.boolean().default(true),
    subtitleStyle: SubtitleStyleZod.optional().describe('Optional subtitle style override for this video export'),
    bakeCamera: z.boolean().default(true),
    useSequence: z.boolean().optional().describe('Render entire multi-page project.sequence'),
    asyncJob: z.boolean().optional(),
  },
  async (args) => jsonText(await callStudio('export_video', args))
);

server.tool(
  'export_unity_bundle',
  'Exports a Game UI Frame into a Unity-ready folder (.uxml, .uss with 9-slice & hover states, .ugui.json, sprites and preview PNG) with a uGUI importer: copy the folder into Assets, then Tools > PredatorPaint > Import uGUI Prefab. That makes a canvas prefab with images, TextMeshPro texts with outline and shadow, buttons with their hover, pressed, selected and disabled looks (PredatorButton is a normal Button), bars that fill (GetComponent<PredatorBar>().Set(35, 100)), 9-slice panels at the given scale, and everything anchored for other screen shapes including the notch. Look at previews/*.png in the folder and correct with set_anchor. Export all screens of a game into the same folder: they share the scripts.',
  {
    nodeId: z.string(),
    outputDir: z.string(),
    scale: z.number().default(2),
  },
  async (args) => jsonText(await callStudio('export_unity_bundle', args))
);

server.tool(
  'export_cutscene_bundle',
  'Exports the active 2D Line Animation & Storyboard Timeline into a packed Sprite Sheet Atlas PNG + numbered PNG frame sequence + Unity Cutscene JSON manifest!',
  {
    nodeId: z.string().optional().describe('Stage root frame ID (defaults to first root frame on active page)'),
    outputDir: z.string().describe('Absolute target directory'),
    scale: z.number().default(0.5),
    includeSubtitles: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('export_cutscene_bundle', args))
);

// ============================================================================
// v4.0 PIXEL STUDIO MCP TOOLS (PixelLab-Grade Character, Animation & Export)
// ============================================================================

const PixelDirectionZod = z.enum(['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW']);

server.tool(
  'create_pixel_character',
  'Creates a game-ready pixel-art character node (16x16 to 128x128) with 1/4/8 directional views (top-down, 3/4-top-down, side-view, isometric), hue-shifted shading, selective 1px outline, and multi-clip skeleton animations (idle, walk, run, attack, jump, cast, hurt, death). Zero API key needed!',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    displayScale: z.number().min(1).max(32).optional().describe('Screen size of one pixel. Default: art style, else 8'),
    archetype: z.enum(['knight', 'mage', 'rogue', 'archer', 'robot', 'slime', 'skeleton', 'villager', 'humanoid']).default('knight'),
    bodyType: z.enum(['chibi', 'standard', 'tall', 'bulky']).optional(),
    gridSize: z.number().int().min(16).max(128).optional().describe('Default: art style, else 32'),
    gridWidth: z.number().int().min(16).max(128).optional(),
    gridHeight: z.number().int().min(16).max(128).optional(),
    perspective: z.enum(['top-down', '3/4-top-down', 'side-view', 'isometric']).optional().describe('Default: art style, else 3/4-top-down'),
    directions: z.union([z.literal(1), z.literal(4), z.literal(8), z.array(PixelDirectionZod)]).optional().describe('Default: art style, else 4'),
    animations: z.array(z.enum(['idle', 'walk', 'run', 'attack', 'jump', 'cast', 'hurt', 'death'])).default(['idle', 'walk', 'attack']),
    outlineStyle: z.enum(['none', 'black', 'selective']).optional().describe('Default: art style, else selective'),
    shadingStyle: z.enum(['flat', 'cel', 'hue-shifted', 'dithered']).optional().describe('Default: art style, else hue-shifted'),
    weapon: z.enum(['none', 'sword', 'staff', 'bow', 'dagger', 'axe', 'shield']).optional(),
    hat: z.enum(['none', 'helmet', 'wizard-hat', 'hood', 'crown', 'bandana']).optional(),
    cape: z.boolean().optional(),
    canvasFit: z.enum(['expand', 'clip']).default('expand').describe('expand: gridSize is the character size and the canvas grows so weapons/VFX are never cut (see gridWidth/gridHeight in the result). clip: canvas stays exactly gridSize'),
    colors: z
      .object({
        skin: z.string().optional(),
        hair: z.string().optional(),
        primary: z.string().optional(),
        secondary: z.string().optional(),
        accent: z.string().optional(),
        weapon: z.string().optional(),
        eye: z.string().optional(),
      })
      .optional(),
    seed: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('create_pixel_character', args))
);

server.tool(
  'animate_pixel_character',
  'Adds or regenerates a skeleton-driven pixel animation clip (idle, walk, run, attack, jump, cast, hurt, death) across all active directions of an existing pixel-sprite node.',
  {
    nodeId: z.string(),
    animation: z.enum(['idle', 'walk', 'run', 'attack', 'jump', 'cast', 'hurt', 'death']),
    frameCount: z.number().int().min(1).max(24).optional(),
    fps: z.number().int().min(1).max(30).optional(),
    loop: z.boolean().optional(),
    directions: z.array(PixelDirectionZod).optional(),
    setActive: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('animate_pixel_character', args))
);

server.tool(
  'rotate_pixel_character',
  'Expands a pixel-sprite character to 4-direction (S,E,N,W) or 8-direction (S,SE,E,NE,N,NW,W,SW) turnaround across all its animations.',
  {
    nodeId: z.string(),
    directions: z.union([z.literal(4), z.literal(8), z.array(PixelDirectionZod)]).default(8),
  },
  async (args) => jsonText(await callStudio('rotate_pixel_character', args))
);

const item3dShape = {
  slot: z.enum(['main-hand', 'off-hand', 'back']).optional().describe('Default: main-hand; off-hand for bow, shield, book, orb, lantern and torch'),
  name: z.string().optional(),
  kind: z.enum(ITEM_KINDS).optional().describe('Built-in 3D item'),
  parts: z.array(partSchema(MATERIALS)).min(1).max(60).optional().describe('Your own item built from simple shapes, instead of kind: laser rifles, chainsaws, guitars, microphones, tools. In cm next to a person of 180 cm, hand at [0,0,0]. Melee: up = towards the tip, forward = cutting edge. Guns (hold pistol or rifle): forward = barrel, up = top, handle hanging down from the hand; the left hand of a rifle lies 30 cm ahead. Build guns a third larger than real, or the fist hides them. Colors color, accent, handle, gem come from design. Try it with create_item_icons'),
  hold: z.enum(HOLDS).optional().describe('How own items (parts, path) are carried. Default one-hand. pistol and rifle turn the item so that its barrel points ahead'),
  tier: z.enum(['iron', 'steel', 'gold', 'fire', 'ice', 'poison', 'arcane', 'shadow']).default('steel').describe('Ready set of colors for a built-in item'),
  design: itemDesignSchema.optional().describe('Changes to a built-in item: shape, size, colors, materials, wear, glow, runes'),
  path: z.string().optional().describe('Your own item model (FBX/GLB/BLEND) instead of kind'),
  axis: z.enum(['x', '-x', 'y', '-y', 'z', '-z']).optional().describe('Own model: direction from grip to tip in Blender axes (Z up). Default: the longest side, positive'),
  gripAt: z.number().min(0).max(1).optional().describe('Own model: where the hand holds it, 0 = bottom end, 1 = tip. Default 0.15'),
  length: z.number().min(0.05).max(3).optional().describe('Own model: length relative to character height. Default 0.55'),
  sizeFactor: z.number().min(0.2).max(4).default(1),
};
type Item3d = z.infer<z.ZodObject<typeof item3dShape>>;

function checkItems3d(items: Item3d[]) {
  const placed = nameItems3d(items).map((item) => ({ ...item, slot: item.slot ?? slotFor(item.kind) }));
  if (new Set(placed.map((i) => i.slot)).size !== placed.length) throw new Error('Only one item per slot.');
  return placed;
}

function nameItems3d<T extends Omit<Item3d, 'slot'>>(items: T[]) {
  return items.map((item) => {
    if ([item.kind, item.path, item.parts].filter(Boolean).length !== 1) throw new Error('Each item needs one of kind (built-in), parts (built from shapes) and path (your own model).');
    if (item.path && item.design) throw new Error('design is for built-in items (kind) and parts, not for your own model.');
    if (item.kind && item.hold && [...PISTOLS, ...RIFLES].includes(item.kind) !== ['pistol', 'dual', 'rifle'].includes(item.hold)) throw new Error(`${item.kind} cannot be carried like ${item.hold}.`);
    const problem = (item.parts && partsProblem(item.parts, false)) || (item.design ? itemDesignProblem(item.kind ?? 'own', item.design) : null);
    if (problem) throw new Error(`${item.name ?? item.kind ?? 'Item'}: ${problem}`);
    const name = item.name ?? (item.parts ? 'own item' : item.kind ? `${item.tier} ${item.kind}` : path.basename(item.path!, path.extname(item.path!)));
    return { ...item, name };
  });
}

const referenceShape = {
  imagePath: z.string().min(1).describe('Absolute path of a PNG, JPG or WebP file'),
  box: z
    .tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)])
    .refine(([x0, y0, x1, y1]) => x1 - x0 >= 0.01 && y1 - y0 >= 0.01, 'box is [left, top, right, bottom] with left < right and top < bottom')
    .optional()
    .describe('Part of the picture to use: [left, top, right, bottom] from 0 to 1'),
  figure: z.number().int().min(1).default(1).describe('Which figure when the picture shows several, counted from the left'),
};

const renderScript = (file = 'render_sprites.py') => path.join(getProjectRoot(), 'mcp-server', 'blender', file);

/** Everything about the sprite itself; shared by the tools that make a character. */
const renderShape = {
    items: z.array(z.object(item3dShape)).max(3).default([]).describe('Worn items; more can be added or swapped later with equip_3d_item'),
    style: z.enum(['pixel', 'painted']).optional().describe('Default: art style, else pixel'),
    name: z.string().optional(),
    id: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    displayScale: z.number().min(0.25).max(16).optional(),
    directions: z.union([z.literal(1), z.literal(4), z.literal(8)]).optional().describe('Default: art style, else 8'),
    gridSize: z.number().int().min(24).max(384).optional().describe('Base canvas in px and Unity pixels per unit. Default: art style, else 64 pixel, 192 painted. Keep it equal for all characters'),
    bodyHeight: z.number().min(0.2).max(3).default(0.8).describe('Character height relative to gridSize; raise it for bosses'),
    cameraElevation: z.number().min(0).max(85).optional().describe('Camera angle above the horizon. Default: art style, else 40. Must match the game camera and stay the same for all art'),
    look: z.enum(LOOKS).optional().describe(`${LOOK_HELP}. Default: art style, else cel for pixel, soft for painted`),
    brightness: z.number().min(0.2).max(4).optional().describe('Default: art style, else 1'),
    texture: z.number().min(0).max(2).optional().describe('Painted look only: strength of the surface texture (weave, folds, grain, fur, scratches). 1 = normal, 0 = plain surfaces, 2 = rough'),
    maxColors: z.number().int().min(4).max(64).default(32).describe('Pixel style only'),
    lockPalette: z.union([z.string(), z.array(z.string())]).optional().describe('Pixel style only: palette name or hex list'),
    outline: z.boolean().optional().describe('Default: art style, else what belongs to the look'),
};
type AnyClip = z.infer<typeof clipSchema> | z.infer<typeof creatureClipSchema> | z.infer<typeof machineClipSchema>;
const isMachine = (model?: { design?: object }) => Boolean(model?.design && 'machine' in model.design);
/** Everything built here that has no hands: creatures and machines. */
const isCreature = (model?: { design?: object }) => Boolean(model?.design && 'species' in model.design) || isMachine(model);

/** Characters and creatures have their own motions and pose fields. */
function clipJobs(clips: AnyClip[], model: { design?: object } | undefined, hold: ReturnType<typeof holdFor>) {
  if (isMachine(model)) return resolveMachineClips(clips);
  if (isCreature(model)) return resolveCreatureClips(clips);
  for (const c of clips) {
    if (!clipSchema.safeParse(c).success) throw new Error(`Clip ${typeof c === 'string' ? c : c.name}: this is written for creatures or machines and does not fit a character with hands.`);
  }
  return resolveClips(clips as z.infer<typeof clipSchema>[], hold);
}

function noItemsOnCreatures(model: { design?: object } | undefined, items: unknown[]) {
  if (isCreature(model) && items.length) throw new Error(isMachine(model) ? 'Machines carry no items. Give them guns and tools as joints: { name: "gun", type: "gun", at: [0, 40, 80] }.' : 'Creatures have no hands, so they cannot carry items.');
}

/** Built-in motions are known to be clean; written ones and files are checked while they are drawn. */
const ownMotions = (clips: any[]) => clips.filter((c) => c.keys || c.path || c.adjust || c.exaggerate || c.manner || c.chain || c.legs).map((c) => c.name as string);
const motionReport = (findings: Finding[]) => (findings.length ? { motionCheck: findingLines(findings) } : {});

type RenderArgs = z.infer<z.ZodObject<typeof renderShape>> & {
  clips: AnyClip[];
  model?: { path?: string; parts?: string[]; design?: z.infer<typeof designSchema> | z.infer<typeof creatureSchema> | z.infer<typeof machineSchema> };
  tints?: Record<string, string>;
  frontYaw?: number;
  boneMap?: Record<string, string | undefined>;
};

/** Each rendered layer remembers its item, so it can be drawn again when the character changes. */
const withSpecs = (layers: any[], specs: unknown[]) => layers.map((layer, i) => ({ ...layer, spec: specs[i] }));

async function renderCharacter({ clips, model, tints, items, bodyHeight, frontYaw, boneMap, ...args }: RenderArgs, inTurn: <T>(work: () => Promise<T>) => Promise<T> = (work) => work()) {
  // Connecting first also reports a closed studio before a long render.
  const art = (await callStudio('manage_art_style', { op: 'get' })).artStyle ?? {};
  const {
    style = (art.medium ?? 'pixel') as 'pixel' | 'painted',
    directions = art.directions ?? 8,
    gridSize,
    look = art.camera?.look,
    outline = art.outline && art.outline !== 'none' ? true : art.outline ? false : undefined,
    cameraElevation = art.camera?.elevation ?? 40,
    brightness = art.camera?.brightness ?? 1,
    texture = 1,
    displayScale = style === 'pixel' ? art.displayScale : undefined,
    ...rest
  } = args;
  const drawn: Look = look ?? (style === 'pixel' ? 'cel' : 'soft');
  const outlineStyle = lineWidth(drawn, 1, outline) ? (art.outline === 'black' ? 'black' : 'selective') : 'none';
  const size = gridSize ?? (style === 'pixel' ? (art.sizes?.character ?? 64) : (art.sizes?.painted ?? 192));
  noItemsOnCreatures(model, items);
  const worn = checkItems3d(items);
  const job = {
    model,
    tints,
    clips: clipJobs(clips, model, holdFor(worn)).map((c) => ({ ...c, boneMap })),
    directions: directions === 1 ? ['S'] : directions === 4 ? ['S', 'E', 'N', 'W'] : ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'],
    gridSize: size,
    supersample: style === 'pixel' ? 6 : 1,
    look: drawn,
    outline3d: style === 'painted' ? lineWidth(drawn, size / 120, outline) : 0,
    bodyHeight,
    cameraElevation,
    frontYaw,
    brightness,
    texture,
  };
  return renderSprites(renderScript(), { ...job, items: worn, check: ownMotions(job.clips) }, async (dir, { boneNames, warnings, findings, body, items: layers }) => {
    const res = await inTurn(() => callStudio('import_rendered_sprites', {
      ...rest,
      displayScale,
      dir,
      body,
      items: withSpecs(layers, worn),
      job: { ...job, outlineStyle },
      style,
      gridSize: size,
      outlineStyle,
    }));
    Object.assign(res, { warnings, ...motionReport(findings) });
    return res.hasSkeleton || isCreature(model) ? res : { ...res, note: 'Hands were not found, so items need a boneMap.', boneNames };
  });
}

server.tool(
  'create_sprite_from_3d',
  'Best quality for characters, monsters and bosses: renders an animated 3D model (FBX, GLB, glTF or BLEND, e.g. from Meshy or Mixamo) into 1-8 direction sprites with real turning and animation. style "pixel" makes a normal pixel-sprite (check_pixel_quality, equip_pixel_item and export_pixel_spritesheet work on it); "painted" makes full-color clips named <clip>_<direction> for export_game_character_bundle. Clips can also be written motions (motion or keys) that play on any humanoid skeleton. Without a model file use create_character instead. Pass every animation in one call so all share one scale, pivot and palette; list idle first, it sets the character height. When animations live in a library file, give the character as model and pick each clip with action (the skeletons may differ, both must be humanoid). items puts weapons on as separate layers. Blender runs in the background; source files are never changed. Takes about 0.2 s per frame per direction. Afterwards look at capture_screenshot: if S does not face the viewer, set frontYaw.',
  {
    clips: z.array(clipSchema).min(1).max(24).describe('Each clip is an animation file (path, action), a built-in motion or your own key poses'),
    model: z
      .object({ path: z.string(), parts: z.array(z.string()).optional().describe('Hair, beard or armor files skinned to the same skeleton') })
      .optional()
      .describe('Character mesh, when the clips come from an animation library'),
    tints: z
      .record(z.string().regex(/^#[0-9a-fA-F]{6}$/))
      .optional()
      .describe('Recolor by material name part, e.g. { "Hair": "#5a3a22" }; multiplies the texture. A wrong name lists the materials'),
    ...renderShape,
    frontYaw: z.number().optional().describe('Turn of the model so that it faces the viewer in S. Default: read from the skeleton, 0 without one'),
    boneMap: z
      .object({ hips: z.string(), head: z.string(), neck: z.string(), leftHand: z.string(), rightHand: z.string(), leftFoot: z.string(), rightFoot: z.string() })
      .partial()
      .optional()
      .describe('Bone names for rigs that are not Mixamo or Unreal style. hips, leftHand and rightHand are needed for equip_pixel_item'),
  },
  async (args) => jsonText(await renderCharacter(args))
);

server.tool(
  'equip_3d_item',
  'Puts a 3D weapon, shield or stowed item on a character made by create_character or create_sprite_from_3d (pixel or painted), as its own layer that follows the hand in every clip, direction and frame. Parts behind the body are really cut away, so games draw the layer on top. The same slot again swaps the item; delete the layer node to unequip. Only the item is rendered, the character is untouched. Export the layer like the character: both share scale and pivot. The original 3D files must still be in place.',
  { characterNodeId: z.string(), ...item3dShape },
  async ({ characterNodeId, ...item }) => {
    const items = checkItems3d([item]);
    const { job, style } = await callStudio('get_render_source', { nodeId: characterNodeId });
    noItemsOnCreatures(job.model, items);
    return renderSprites(renderScript(), { ...job, items, itemsOnly: true }, async (dir, manifest) =>
      jsonText(
        await callStudio('import_rendered_sprites', {
          characterNodeId,
          dir,
          body: null,
          items: withSpecs(manifest.items, items),
          style,
          gridSize: job.gridSize,
          outlineStyle: job.outlineStyle,
        })
      )
    );
  }
);

const FACING = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'] as const;

server.tool(
  'create_character',
  'Builds an original, animated character from a description alone: body, face, hair, clothes, armor, weapons and motions. Free, offline, no model or animation files; needs Blender, takes 10-40 s. Works for heroes, villagers, orcs, elves, goblins, demons, skeletons and other two-legged characters. Clips are built-in motions, your own key poses or animation files, and every clip works on every character. Output is the same as create_sprite_from_3d (pixel or painted, up to 8 directions). Try the design first with preview_character, change it later with edit_3d_character, get the 3D model with export_character_model. For animals and monsters use create_creature.',
  {
    design: designSchema,
    clips: z.array(clipSchema).min(1).max(24).default(['idle', 'walk', 'run', 'slash', 'hurt', 'death']).describe('Names of built-in motions, or objects for own names, timing, key poses and files. The first is shown first'),
    ...renderShape,
  },
  async ({ design, ...args }) => jsonText(await renderCharacter({ ...args, name: args.name ?? 'Character', model: { design } }))
);

const choiceShape = {
  design: designPatchSchema.optional().describe('Characters: changes to the look, as in edit_3d_character (wear, takeOff, hair...)'),
  creature: creaturePatchSchema.optional().describe('Creatures: changes to the look'),
  machine: machinePatchSchema.optional().describe('Machines: changes to the look'),
  items: z.array(z.object(item3dShape)).max(3).optional().describe('Put on besides, or instead of an item in the same slot'),
};

server.tool(
  'create_character_family',
  'Makes many characters or creatures out of one design that belong together but are not alike: villagers, soldiers, bandits, a goblin tribe, a wolf pack. Body, skin, hair, face, colors of clothes, dirt and walk differ by themselves; roles and options add what you choose. First call without create: returns one picture of all members with their numbers (about 2.5 s each) and changes nothing. Then call again with the same recipe and create: true, and make: [numbers] to take only the best. The same recipe and seed always give the same members, and members keep their look when count grows. Every member becomes a normal character that edit_3d_character, equip_3d_item and the exports work on.',
  {
    characterNodeId: z.string().optional().describe('Make more like this one: takes its design, items and clips'),
    design: designSchema.optional().describe('What all have in common. For an old way of walking, a uniform and so on set it here'),
    creature: creatureSchema.optional(),
    machine: machineSchema.optional(),
    items: z.array(z.object(item3dShape)).max(3).optional().describe('Items all of them carry'),
    name: z.string().min(1).default('Member'),
    count: z.number().int().min(1).max(24).default(8),
    roles: z.array(z.object({ name: z.string().min(1), count: z.number().int().min(1).max(24).default(1), ...choiceShape }).strict()).min(1).max(12).optional()
      .describe('Instead of count: groups with their own looks, e.g. [{ name: "Guard", count: 5 }, { name: "Captain", design: { height: 1.1, wear: [{ type: "cape" }] }, items: [{ kind: "greatsword" }] }]'),
    options: z.array(z.array(z.object(choiceShape).strict()).min(2).max(12)).max(8).default([])
      .describe('Each inner list is dealt out evenly, one entry per member; {} = no change. E.g. [[{ items: [{ kind: "axe" }] }, { items: [{ kind: "spear" }] }], [{ design: { wear: [{ type: "hood" }] } }, {}]]'),
    amount: z.number().min(0).max(1).default(0.5).describe('How different: 0.2 = brothers in uniform, 0.5 = one people, 0.8 = colorful crowd'),
    keep: z.array(z.enum(ASPECTS)).default([]).describe('What stays equal for all: clothes for a uniform, skin for a clan. gender is only mixed for humans when the design leaves it out'),
    seed: z.number().int().default(1).describe('Another number gives other members'),
    create: z.boolean().default(false).describe('false = only the picture'),
    make: z.array(z.number().int().min(1)).min(1).optional().describe('Only these members, by number'),
    clips: z.array(z.union([clipSchema, creatureClipSchema, machineClipSchema])).min(1).max(24).optional().describe('For create. Default: those of characterNodeId, else idle, walk, run, an attack, hurt, death'),
    direction: z.enum(FACING).default('SE').describe('Picture only'),
    size: z.number().int().min(64).max(256).default(180).describe('Picture only: canvas of one member, px'),
    ...Object.fromEntries(Object.entries(renderShape).filter(([k]) => !['items', 'name', 'id'].includes(k))) as Omit<typeof renderShape, 'items' | 'name' | 'id'>,
  },
  async ({ characterNodeId, design, creature, machine, items, name, count, roles, options, amount, keep, seed, create, make, clips, direction, size, ...shape }) => {
    if ([characterNodeId, design, creature, machine].filter(Boolean).length !== 1) throw new Error('Pass exactly one of characterNodeId, design, creature and machine.');
    if (machine) checkMachine(machine);
    let source: Record<string, any> = { model: { design: design ?? creature ?? machine } };
    let worn = checkItems3d(items ?? []);
    if (characterNodeId) {
      const from = await callStudio('get_render_source', { nodeId: characterNodeId });
      source = from.job;
      if (!source.model?.design) throw new Error('This character comes from a model file, so it has no design to vary. Use one made by create_character, create_creature or create_machine.');
      if (!items) worn = from.worn;
    }
    const base = source.model.design;
    const beast = isCreature(source.model);
    const checked = <T extends { items?: Item3d[] }>(c: T) => ({ ...c, items: checkItems3d(c.items ?? []) });
    const family = makeFamily({
      base, items: worn, amount, keep, seed,
      roles: (roles ?? [{ name, count }]).map(checked),
      options: options.map((group) => group.map(checked)),
    });
    if (family.length > 24) throw new Error(`${family.length} members is too much for one family (limit 24).`);
    const wrong = make?.filter((n) => n > family.length);
    if (wrong?.length) throw new Error(`make: there is no member ${wrong.join(', ')}. The family has ${family.length}.`);
    const chosen = make ? family.filter((m) => make.includes(m.number)) : family;
    for (const m of chosen) noItemsOnCreatures({ design: m.design }, m.items);
    return create ? createFamily(chosen) : previewFamily(chosen);

    async function previewFamily(members: Member[]) {
      const art = (await callStudio('manage_art_style', { op: 'get' })).artStyle ?? {};
      const drawn: Look = shape.look ?? source?.look ?? art.camera?.look ?? 'soft';
      const view = { look: drawn, bodyHeight: shape.bodyHeight, cameraElevation: shape.cameraElevation ?? art.camera?.elevation ?? 40, brightness: shape.brightness ?? 1, texture: shape.texture ?? source?.texture ?? 1, directions: [direction], gridSize: size, supersample: 1, outline3d: lineWidth(drawn, size / 120, shape.outline), sheet: true, check: false };
      const dir = await mkdtemp(path.join(os.tmpdir(), 'predatorpaint-family-'));
      try {
        const done = await Promise.allSettled(members.map((m) => {
          const job = { ...view, model: { design: m.design }, items: m.items, clips: clipJobs([{ name: 'idle', frames: 1 }], { design: m.design }, holdFor(m.items)) };
          return runJob(renderScript(), job, async (from, { body }) => {
            const file = path.join(dir, `${m.number}.png`);
            await copyFile(path.join(from, 'sheet.png'), file);
            return { file, number: m.number, width: body.gridWidth, foot: body.pivotFromBottom };
          });
        }));
        const cells = done.map((r, i) => {
          if (r.status === 'rejected') throw new Error(`${members[i].name}: ${(r.reason as Error).message}`);
          return r.value;
        });
        return await runJob(renderScript('lineup.py'), { cells, perRow: members.length > 12 ? 8 : 6 }, async (from) => ({
          content: [
            { type: 'text' as const, text: [...members.map((m) => `${m.number}. ${m.name}: ${m.traits}`), 'Nothing was added to the project. Call again with the same recipe and create: true (make: [numbers] for some of them).'].join('\n') },
            { type: 'image' as const, data: (await readFile(path.join(from, 'sheet.png'))).toString('base64'), mimeType: 'image/png' },
          ],
        }));
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }

    async function createFamily(members: Member[]) {
      const motions: AnyClip[] = clips ?? (source.clips as AnyClip[] | undefined)?.map((c: any) => (({ hold: _h, boneMap: _b, ...rest }) => rest)(c)) ?? (isMachine(source.model) ? ['idle', 'move', 'attack', 'hurt', 'explode'] : beast ? ['idle', 'walk', 'attack', 'hurt', 'death'] : ['idle', 'walk', 'run', 'slash', 'hurt', 'death']);
      const turns = shape.directions ?? source.directions?.length ?? 8;
      const pictures = members.reduce((n, m) => n + clipJobs(motions, { design: m.design }, holdFor(m.items)).reduce((k, c) => k + frameCount(c), 0) * turns * (1 + m.items.length), 0);
      if (pictures > 3000) throw new Error(`About ${pictures} pictures is too much for one call (limit 3000, about 4 minutes). Make the family in parts with make: [1, 2, 3], or use fewer clips or directions.`);
      const { x = 80, y = 80, ...rest } = shape;
      const inherited = characterNodeId ? { directions: source.directions.length, gridSize: source.gridSize, bodyHeight: source.bodyHeight, cameraElevation: source.cameraElevation, look: source.look, brightness: source.brightness, texture: source.texture } : {};
      const args = { ...inherited, ...Object.fromEntries(Object.entries(rest).filter(([k, v]) => v !== undefined && !(k === 'bodyHeight' && characterNodeId))) } as Omit<RenderArgs, 'clips' | 'items'>;
      const perRow = members.length > 12 ? 8 : 6;
      let left = x, top = y, tallest = 0, finished = false;
      let before: number | undefined;
      const queue = together(members.length, async () => {
        before = (await callStudio('begin_batch')).revision;
      });
      try {
        const done = await Promise.allSettled(members.map((m, i) =>
          renderCharacter({ ...args, clips: motions, items: m.items as RenderArgs['items'], name: m.name, model: { design: m.design } }, (work) => queue.inTurn(i, work))
            .catch((err) => {
              queue.fail(new Error(`${m.name}: ${(err as Error).message}`));
              throw err;
            })
            .then((res) => ({ ...res, member: m, index: i }))
        ));
        const failed = done.find((r) => r.status === 'rejected');
        if (failed) throw (failed as PromiseRejectedResult).reason;
        const made = done.map((r) => (r as PromiseFulfilledResult<any>).value);
        // Sizes are only known now: bigger members need a wider canvas.
        const scale = shape.displayScale ?? 1;
        for (const [i, r] of made.entries()) {
          if (i && i % perRow === 0) [left, top, tallest] = [x, top + tallest + 24, 0];
          await callStudio('update_node', { nodeId: r.nodeId, patch: { x: left, y: top } });
          left += r.gridWidth * scale + 24;
          tallest = Math.max(tallest, r.gridHeight * scale);
        }
        finished = true;
        return jsonText({
          members: made.map((r) => ({ number: r.member.number, name: r.member.name, nodeId: r.nodeId, look: r.member.traits, ...(r.warnings?.length ? { warnings: r.warnings } : {}), ...(r.quality && !r.quality.pass ? { quality: r.quality } : {}), ...(r.motionCheck ? { motionCheck: r.motionCheck } : {}) })),
          style: made[0].style, directions: made[0].directions, clips: made[0].clips,
        });
      } finally {
        if (before !== undefined) {
          const { revision } = await callStudio('end_batch');
          if (!finished && revision !== before) await callStudio('undo'); // no half families
        }
      }
    }
  }
);

const { items: _items, ...creatureShape } = renderShape;

server.tool(
  'create_creature',
  'Builds an original, animated animal or monster from a species and changes to it: wolves, bears, boars, horses, lizards, raptors, dragons, spiders, scorpions, crabs, snakes, worms, bats, birds, slimes, mushrooms, floating eyes, ghosts and anything you make of them with colors, wings, horns, spikes, tails and proportions. Free, offline, no model files; needs Blender, takes 10-40 s. Output, preview (preview_character with creature), editing (edit_3d_character with creature), effects and 3D export work as for create_character, at the same scale. Not every species has every motion; a wrong one lists what it can do.',
  {
    creature: creatureSchema,
    clips: z.array(creatureClipSchema).min(1).max(24).default(['idle', 'walk', 'attack', 'hurt', 'death']).describe('Names of built-in motions, or objects for own names, timing and key poses'),
    ...creatureShape,
  },
  async ({ creature, ...args }) => jsonText(await renderCharacter({ ...args, items: [], name: args.name ?? creature.species, model: { design: creature } }))
);

server.tool(
  'create_machine',
  'Builds an original, animated vehicle, robot or other machine: cars, trucks, jeeps, motorcycles, tanks, helicopters, planes, boats, spaceships, drones, gun turrets, walking mechs, robots, robot dogs, spider robots, tracked and hovering robots, and with machine "own" anything else out of simple shapes on moving joints: excavators, trains, carts, submarines, robot arms, clockwork monsters. Wheels and tracks roll as far as the machine drives, legs step, turrets turn, guns recoil, rotors spin, wrecks fall apart. Free, offline, no model files; needs Blender, takes 10-90 s. Output, preview (preview_character), edits (edit_3d_character), exports and effects work as with create_character; it carries no items. create_painted_vfx muzzle-flash finds the muzzle by itself (at off-hand = second gun); explode goes with explosion and smoke. Try the design first with preview_character: directions S, SE, N, clip idle with 1 frame. Game speed: moveSpeed of each clip',
  {
    machine: machineSchema,
    clips: z.array(machineClipSchema).min(1).max(24).default(['idle', 'move', 'attack', 'hurt', 'explode']).describe('Names of built-in motions, or objects for own names, timing and key poses. A motion the machine cannot do lists those it can'),
    ...creatureShape,
  },
  async ({ machine, ...args }) => jsonText(await renderCharacter({ ...args, items: [], name: args.name ?? machine.machine, model: { design: checkMachine(machine) } }))
);

server.tool(
  'edit_3d_character',
  'Changes a character, creature or machine made by create_character, create_creature, create_machine or create_sprite_from_3d and draws it again in place: look, clothes, clips. Weapons, attached effects, position and size stay. One undo step. Clips you do not mention stay as they are. Hand-painted pixel edits are lost.',
  {
    characterNodeId: z.string(),
    design: designPatchSchema.optional().describe('Only for create_character. Fields you leave out stay; null removes hair, beard, horns, eyes or facePaint settings'),
    creature: creaturePatchSchema.optional().describe('Only for create_creature. Fields you leave out stay; null puts eyes, horns, tail or wings back to the normal ones of the species'),
    machine: machinePatchSchema.optional().describe('Only for create_machine. Fields you leave out stay; joints are changed by name, parts replaces your own list of parts'),
    setClips: z.array(z.union([clipSchema, creatureClipSchema, machineClipSchema])).max(24).optional().describe('Adds clips, or replaces those with the same name'),
    removeClips: z.array(z.string()).optional(),
    hold: z.enum(HOLDS).optional().describe('How all written motions carry the weapon; set it after swapping e.g. a sword for a greatsword. Default: from the worn weapon'),
    tints: z.record(z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional().describe('Only for model files'),
    look: z.enum(LOOKS).optional().describe(`Draws the character and its items in another style. ${LOOK_HELP}`),
    brightness: z.number().min(0.2).max(4).optional(),
    texture: z.number().min(0).max(2).optional().describe('Strength of the surface texture, see create_character'),
  },
  async ({ characterNodeId, design, creature, machine, setClips = [], removeClips = [], hold, tints, look, brightness, texture }) => {
    const { job: old, style, worn, wornWithoutSpec, maxColors, lockPalette } = await callStudio('get_render_source', { nodeId: characterNodeId });
    if (wornWithoutSpec.length) throw new Error(`These items were made by an older version; put them on again with equip_3d_item first: ${wornWithoutSpec.join(', ')}`);
    const job = structuredClone(old);
    const beast = isCreature(job.model);
    if (creature) {
      if (!beast || isMachine(job.model)) throw new Error('creature only fits nodes made by create_creature. Use design for characters, machine for machines.');
      job.model.design = mergeCreature(job.model.design, creature);
    }
    if (machine) {
      if (!isMachine(job.model)) throw new Error('machine only fits nodes made by create_machine.');
      job.model.design = mergeMachine(job.model.design, machine);
    }
    if (design) {
      if (beast) throw new Error(isMachine(job.model) ? 'This is a machine: use machine instead of design.' : 'This is a creature: use creature instead of design.');
      if (!job.model?.design) throw new Error('This character comes from a model file, so it has no design. Use tints, or build it with create_character.');
      job.model.design = mergeDesign(job.model.design, design);
    }
    const carry = hold ?? holdFor(worn);
    for (const name of removeClips) {
      if (!job.clips.some((c: any) => c.name === name)) throw new Error(`removeClips: no clip ${name}. Clips: ${job.clips.map((c: any) => c.name).join(', ')}`);
    }
    job.clips = job.clips.filter((c: any) => !removeClips.includes(c.name)).map((c: any) => (c.path || beast ? c : { ...c, hold: carry }));
    const boneMap = old.clips[0]?.boneMap;
    for (const clip of clipJobs(setClips, job.model, carry)) {
      const at = job.clips.findIndex((c: any) => c.name === clip.name);
      if (at < 0) job.clips.push({ ...clip, boneMap });
      else job.clips[at] = { ...clip, boneMap };
    }
    if (!job.clips.length) throw new Error('A character needs at least one clip.');
    if (tints) job.tints = { ...job.tints, ...tints };
    if (look) {
      job.look = look;
      if (style === 'painted') job.outline3d = lineWidth(look, job.gridSize / 120);
      job.outlineStyle = lineWidth(look, 1) ? (job.outlineStyle === 'black' ? 'black' : 'selective') : 'none';
    }
    if (brightness !== undefined) job.brightness = brightness;
    if (texture !== undefined) job.texture = texture;
    const fresh = ownMotions(job.clips).filter((n) => design || creature || machine || setClips.some((c) => typeof c !== 'string' && c.name === n));
    return renderSprites(renderScript(), { ...job, items: worn, check: fresh }, async (dir, { warnings, findings, body, items }) => {
      const res = await callStudio('import_rendered_sprites', {
        replaceNodeId: characterNodeId,
        dir,
        body,
        items: withSpecs(items, worn),
        job,
        style,
        gridSize: job.gridSize,
        outlineStyle: job.outlineStyle,
        maxColors,
        lockPalette,
      });
      return jsonText({ ...res, warnings: [...warnings, ...(res.warnings ?? [])], ...motionReport(findings) });
    });
  }
);

server.tool(
  'preview_character',
  'Fast look at a character or motion without touching the project (4-10 s): returns one picture with all frames side by side, one row per clip and direction. Use it to try designs and to write key poses: look, correct, look again, then create_character or edit_3d_character. Give a design (character), a creature, a machine, or characterNodeId for an existing character with its look and weapons. Every frame is also measured: problems are listed with frame, amount and a fix, and marked in the picture with a red (fix) or yellow (look) bar.',
  {
    characterNodeId: z.string().optional(),
    design: designSchema.optional(),
    creature: creatureSchema.optional(),
    machine: machineSchema.optional(),
    clips: z.array(z.union([clipSchema, creatureClipSchema, machineClipSchema])).min(1).max(6).default(['idle']),
    items: z.array(z.object(item3dShape)).max(3).optional().describe('Default: what the existing character wears'),
    directions: z.array(z.enum(FACING)).min(1).max(8).default(['SE']).describe('For a design, look at S, SE and N with one frame, and at the face with create_portraits'),
    size: z.number().int().min(64).max(384).default(160).describe('Character canvas in the picture, px'),
    look: z.enum(LOOKS).optional().describe(`${LOOK_HELP}. Default: the character's own, else art style, else soft`),
    check: z.boolean().default(true).describe('Measure the motions too. false is a little faster when only the look matters'),
  },
  async ({ characterNodeId, design, creature, machine, clips, items, directions, size, look, check }) => {
    if ([characterNodeId, design, creature, machine].filter(Boolean).length !== 1) throw new Error('Pass exactly one of characterNodeId, design, creature and machine.');
    if (machine) checkMachine(machine);
    let base: Record<string, any> = { model: { design: design ?? creature ?? machine }, look: 'soft', bodyHeight: 0.8, cameraElevation: 40, brightness: 1 };
    let worn: any[] = [];
    if (characterNodeId) {
      const source = await callStudio('get_render_source', { nodeId: characterNodeId });
      base = source.job;
      worn = source.worn;
    } else {
      const art = (await callStudio('manage_art_style', { op: 'get' })).artStyle ?? {};
      base.cameraElevation = art.camera?.elevation ?? 40;
      base.look = art.camera?.look ?? 'soft';
    }
    // An existing character keeps its line, or its lack of one, unless another style is tried on it.
    const line = lineWidth(look ?? base.look, size / 120, !look && base.outline3d !== undefined ? base.outline3d > 0 : undefined);
    if (look) base = { ...base, look };
    noItemsOnCreatures(base.model, items ?? []);
    if (items) worn = checkItems3d(items);
    const resolved = clipJobs(clips, base.model, holdFor(worn)).map((c) => ({ ...c, boneMap: base.clips?.[0]?.boneMap }));
    const cells = resolved.reduce((n, c) => n + frameCount(c), 0) * directions.length;
    if (cells > 160) throw new Error(`About ${cells} pictures is too much for a preview (limit 160). Use fewer clips, frames or directions.`);
    // Without the character's own first clip, a model file would be measured by whatever pose comes first.
    const job = { ...base, clips: resolved, library: base.clips, items: worn, directions, gridSize: size, supersample: 1, outline3d: line, sheet: true, check };
    return runJob(renderScript(), job, async (dir, { body, warnings, findings }) => {
      const data = (await readFile(path.join(dir, 'sheet.png'))).toString('base64');
      const rows = body.clips.flatMap((c: any) => body.directions.map((d: string) => `${c.name} ${d}: ${c.frames} frames at ${c.fps} fps${c.hitFrame === null ? '' : `, hit on frame ${(c.hitFrames ?? [c.hitFrame]).map((f: number) => f + 1).join(', ')}`}`));
      return {
        content: [
          { type: 'text' as const, text: [`Rows from top to bottom (${body.gridWidth}x${body.gridHeight} px per frame):`, ...rows, ...warnings, ...(check ? [findings.length ? 'Motion check:' : 'Motion check: no problems found.', ...findingLines(findings)] : [])].join('\n') },
          { type: 'image' as const, data, mimeType: 'image/png' },
        ],
      };
    });
  }
);

server.tool(
  'study_reference',
  'First step for building a character that looks like a picture (concept art, drawing, screenshot, photo of a figure): cuts the figure out of a plain or transparent background and returns it large, with a line at every 10 % of its height and its main colors as chips, plus numbers: colors with the height range they cover and the value to write in a design, width at each height, all figures when the sheet shows several. Look at the picture yourself and decide build, proportions, hair, face, clothes, materials and weapons; call again with box to see the face or details larger, and with points to read single colors. Then write a design and check it with compare_reference. Nothing is uploaded; takes about 2 s.',
  { ...referenceShape, points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).max(20).optional().describe('Read the color at these places: [x, y] from 0 to 1 within the picture, or within box when given') },
  async (args) =>
    runJob(renderScript('reference.py'), args, async (dir, r) => ({
      content: [
        { type: 'text' as const, text: studyText(r) },
        { type: 'image' as const, data: (await readFile(path.join(dir, 'study.png'))).toString('base64'), mimeType: 'image/png' },
      ],
    }))
);

server.tool(
  'compare_reference',
  'Shows a character next to the picture it should look like: reference, character, and both outlines on top of each other (red = only in the reference, blue = only in the character), at the same height with lines every 10 %. Lists colors that are missing, wrong or too much, with the value to write in the design, and where the outline is wider or narrower. Use it in a loop: correct the design, compare again, until the picture looks right to you; 2-4 rounds are normal. Outlines only match in the same pose, so pass clip with one key pose like the one in the picture (or judge only colors and proportions). zoom [0, 0.3] compares head and shoulders. Nothing in the project changes; about 5 s.',
  {
    ...referenceShape,
    design: designSchema.optional(),
    creature: creatureSchema.optional(),
    machine: machineSchema.optional(),
    characterNodeId: z.string().optional(),
    items: z.array(z.object(item3dShape)).max(3).optional().describe('Weapons to hold. Default: what the existing character wears'),
    direction: z.enum(FACING).default('S').describe('Side the reference shows: S = front, SE or SW = three-quarter view, E = profile, N = back'),
    elevation: z.number().min(0).max(60).default(10).describe('Camera height of the reference: 0-10 for normal drawings, 30-45 for pictures from above'),
    clip: z.union([clipSchema, creatureClipSchema, machineClipSchema]).default('idle').describe('Pose: the first frame is compared. { name: "pose", keys: [{ at: 0, ... }] } imitates the pose of the reference'),
    zoom: z.tuple([z.number().min(0).max(0.95), z.number().min(0.05).max(1)]).optional().describe('Height range to look at, 0 = top, 1 = feet'),
  },
  async ({ imagePath, box, figure, design, creature, machine, characterNodeId, items, direction, elevation, clip, zoom }) => {
    if ([characterNodeId, design, creature, machine].filter(Boolean).length !== 1) throw new Error('Pass exactly one of characterNodeId, design, creature and machine.');
    if (machine) checkMachine(machine);
    if (zoom && zoom[1] - zoom[0] < 0.05) throw new Error('zoom: the second value must be at least 0.05 larger than the first.');
    let base: Record<string, any> = { model: { design: design ?? creature ?? machine }, look: 'soft', bodyHeight: 0.8, brightness: 1 };
    let worn: any[] = [];
    if (characterNodeId) {
      const source = await callStudio('get_render_source', { nodeId: characterNodeId });
      base = source.job;
      worn = source.worn;
    }
    noItemsOnCreatures(base.model, items ?? []);
    if (items) worn = checkItems3d(items);
    const [pose] = clipJobs([clip], base.model, holdFor(worn)).map((c) => ({ ...c, boneMap: base.clips?.[0]?.boneMap }));
    const sharp = zoom ? Math.min(5, Math.ceil(2 / (zoom[1] - zoom[0]))) : 2; // the canvas itself is limited
    const job = {
      ...base, clips: [pose], library: base.clips, items: worn, directions: [direction], cameraElevation: elevation, gridSize: 220, supersample: sharp, outline3d: 1.1,
      sheet: true, check: false, reference: { imagePath, box, figure, zoom },
    };
    return runJob(renderScript(), job, async (dir, { reference }) => ({
      content: [
        { type: 'text' as const, text: compareText(reference) },
        { type: 'image' as const, data: (await readFile(path.join(dir, 'compare.png'))).toString('base64'), mimeType: 'image/png' },
      ],
    }));
  }
);

server.tool(
  'check_motion',
  'Measures every frame of a character\'s or creature\'s clips in 3D and lists what an animator would correct: feet sliding on the floor, weapon, hands, legs or cape going through the body, body or weapon in the floor, floating, loops that jump, limbs that flip, shake or jump in one frame, a two-handed weapon the left hand lets go of, missing wind-up, hit marked at the wrong time, actions too small to read. Each line gives frames, their time (at) and the pose field to change. Nothing is drawn or changed; about 1 s per clip. Use it after equipping another weapon and before exporting; correct with edit_3d_character setClips. Works for built characters, creatures and model files with a skeleton.',
  {
    characterNodeId: z.string(),
    clips: z.array(z.string()).optional().describe('Names of clips. Default: all'),
  },
  async ({ characterNodeId, clips }) => {
    const { job, worn } = await callStudio('get_render_source', { nodeId: characterNodeId });
    const missing = clips?.filter((n) => !job.clips.some((c: any) => c.name === n)) ?? [];
    if (missing.length) throw new Error(`No clip ${missing.join(', ')}. Clips: ${job.clips.map((c: any) => c.name).join(', ')}`);
    return runJob(renderScript(), { ...job, items: worn, renderClips: clips, check: 'only' }, async (_dir, manifest) => {
      const findings: Finding[] = manifest.findings;
      const bad = new Set(findings.map((f) => f.clip));
      return jsonText({
        clean: manifest.clips.map((c: any) => c.name).filter((n: string) => (!clips || clips.includes(n)) && !bad.has(n)),
        toFix: findings.filter((f) => f.level === 'fix').length,
        toLookAt: findings.filter((f) => f.level === 'hint').length,
        findings: findingLines(findings),
      });
    });
  }
);

/** Renders single pictures, places and saves them when asked, and shows all of them in one. */
function picturesFrom(job: object, kind: 'portraits' | 'icons', label: string, { size, place, x, y, outputDir }: { size: number; place: boolean; x: number; y: number; outputDir?: string }) {
  return runJob(renderScript(), job, async (dir, manifest) => {
    const made: Array<{ name: string; file: string }> = manifest[kind];
    const nodes: Record<string, string> = {};
    if (place) {
      await callStudio('begin_batch');
      try {
        for (const [i, p] of made.entries()) {
          const res = await callStudio('import_image', { imagePath: `${dir}/${p.file}`, name: `${label} ${p.name}`, x: x + i * (size + 16), y });
          nodes[p.name] = res.nodeId;
        }
      } finally {
        await callStudio('end_batch');
      }
    }
    const saved: string[] = [];
    if (outputDir) {
      await mkdir(outputDir, { recursive: true });
      for (const p of made) {
        saved.push(path.join(outputDir, p.file));
        await copyFile(path.join(dir, p.file), saved[saved.length - 1]);
      }
    }
    const data = (await readFile(path.join(dir, 'sheet.png'))).toString('base64');
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify({ size, order: made.map((p) => p.name), perRow: manifest.perRow, ...(place ? { nodes } : {}), ...(saved.length ? { saved } : {}) }, null, 2) },
        { type: 'image' as const, data, mimeType: 'image/png' },
      ],
    };
  });
}

const { slot: _slot, name: _name, ...iconItemShape } = item3dShape;

server.tool(
  'create_item_icons',
  'Pictures of weapons, shields and other items on a transparent background, for inventories, shops, loot and skill trees. Exactly the item the character holds: same kind, tier and design as in create_character and equip_3d_item, or your own model. Also the quickest way to try item designs, about 5 s for 20. Returns a picture of all; also places them as image layers and/or saves PNG files when asked.',
  {
    items: z.array(z.object({ name: z.string().min(1).optional().describe('Default: tier and kind'), ...iconItemShape })).min(1).max(40),
    size: z.number().int().min(32).max(1024).default(256).describe('Width and height, px'),
    look: z.enum(LOOKS).optional().describe(`${LOOK_HELP}. Default: art style, else soft`),
    outline: z.boolean().optional().describe('Dark outline. Default: what belongs to the look'),
    place: z.boolean().default(false).describe('Add them to the project side by side, as one undo step'),
    x: z.number().default(100),
    y: z.number().default(100),
    outputDir: z.string().optional().describe('Absolute folder for PNG files named after the items'),
  },
  async ({ items, size, look, outline, place, x, y, outputDir }) => {
    if (outputDir && !path.isAbsolute(outputDir)) throw new Error('outputDir must be absolute.');
    const used = new Set<string>();
    const named = nameItems3d(items).map((item) => {
      const base = item.name.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase();
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
      used.add(name);
      return { ...item, name };
    });
    const drawn: Look = look ?? (await callStudio('manage_art_style', { op: 'get' })).artStyle?.camera?.look ?? 'soft';
    const job = { icons: true, items: named, iconSize: size, look: drawn, brightness: 1, outline3d: lineWidth(drawn, Math.max(1, size / 128), outline), directions: [], gridSize: size, supersample: 1 };
    return picturesFrom(job, 'icons', 'Icon', { size, place, x, y, outputDir });
  }
);

server.tool(
  'create_portraits',
  'Head-and-shoulders pictures of a character made by create_character, one for each expression, for dialog boxes, party frames and menus. Same face, hair and clothes as the sprite, transparent background, takes about 5 s. Returns a picture of all; also places them as image layers and/or saves PNG files when asked. For a first look at a face pass a design instead of a node. Not for creatures and model files.',
  {
    characterNodeId: z.string().optional(),
    design: designSchema.optional().describe('Look at a design that is not in the project yet'),
    expressions: z
      .array(z.union([z.enum(EXPRESSIONS), z.object({ name: z.string().min(1), face: faceSchema }).strict()]))
      .min(1)
      .max(20)
      .default(['neutral', 'happy', 'angry', 'sad', 'surprised', 'pain'])
      .describe('Names, or your own mixture: { name: "smirk", face: { like: "happy", eyeOpen: 0.7 } }'),
    size: z.number().int().min(96).max(1024).default(256).describe('Width and height, px'),
    look: z.enum(LOOKS).optional().describe(`${LOOK_HELP}. Default: the character's own, else art style, else soft`),
    turn: z.number().min(-90).max(90).default(25).describe('Degrees; 0 looks at the viewer, + turns to the right side of the picture'),
    place: z.boolean().default(false).describe('Add them to the project side by side, as one undo step'),
    x: z.number().default(100),
    y: z.number().default(100),
    outputDir: z.string().optional().describe('Absolute folder for PNG files named <expression>.png'),
  },
  async ({ characterNodeId, design, expressions, size, look, turn, place, x, y, outputDir }) => {
    if (Boolean(characterNodeId) === Boolean(design)) throw new Error('Pass exactly one of characterNodeId and design.');
    if (outputDir && !path.isAbsolute(outputDir)) throw new Error('outputDir must be absolute.');
    const wanted = expressions.map((e) => (typeof e === 'string' ? { name: e, face: e } : e));
    const names = wanted.map((e) => e.name.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase());
    if (new Set(names).size !== names.length) throw new Error('Expression names must be unique.');
    const source = characterNodeId ? (await callStudio('get_render_source', { nodeId: characterNodeId })).job : { model: { design }, look: (await callStudio('manage_art_style', { op: 'get' })).artStyle?.camera?.look ?? 'soft', brightness: 1 };
    const drawn: Look = look ?? source.look;
    if (!source.model?.design || isCreature(source.model)) throw new Error('Portraits need a character made by create_character.');
    const job = {
      ...source, clips: [{ name: 'idle', motion: 'idle', blink: false }], items: [], directions: ['S'], gridSize: 160, supersample: 1,
      look: drawn, outline3d: lineWidth(drawn, size / 115, !look && source.outline3d !== undefined ? source.outline3d > 0 : undefined), check: false, renderClips: undefined, portraits: wanted, portraitSize: size, portraitYaw: turn,
    };
    return picturesFrom(job, 'portraits', 'Portrait', { size, place, x, y, outputDir });
  }
);

const pictureRef = z.string().min(1);
const screenItem = z
  .object({
    name: z.string().optional(),
    icon: z.enum(UI_ICONS).optional(),
    picture: pictureRef.optional().describe('Own picture instead of the icon: id of any layer, or absolute path of an image file'),
    model: z.object(iconItemShape).strict().optional().describe('A 3D item as in create_item_icons (kind, tier, design ...): drawn and put into its slot by itself'),
    rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).optional(),
    count: z.number().optional(),
    price: z.number().optional().describe('shop'),
    text: z.string().optional().describe('Description'),
    key: z.string().max(3).optional().describe('hud: key that uses it. Default 1, 2, 3 ...'),
    level: z.number().int().min(0).optional().describe('skill-tree'),
    max: z.number().int().min(1).optional().describe('skill-tree'),
    needs: z.array(z.string()).optional().describe('skill-tree: names of the skills before it. Places and lines come from this'),
  })
  .strict();
const amount = z.object({ value: z.number().min(0), max: z.number().positive() });
const settingRow = z.object({ label: z.string(), kind: z.enum(['switch', 'slider', 'choice']), on: z.boolean().optional(), value: z.union([z.number(), z.string()]).optional().describe('slider 0-100, choice: the text shown') }).strict();

server.tool(
  'create_ui_screen',
  'A whole game screen in a style of create_ui_kit, laid out and ready for Unity, on a page of its own: main-menu, pause, hud, inventory, shop, skill-tree, dialog, settings, victory, defeat, reward (a chest and what comes out of it). Everything has a sensible default, so `screen` and `style` are enough for a first look; then pass the real words, items and numbers of the game. Pictures place themselves: items with `model` get the picture of the 3D item, `characterNodeId` puts the face of the character into its frame. All parts are normal kit widgets: change them with patch_nodes, transform_node, add more with create_ui_kit parentId, another style with create_ui_kit nodeIds. In Unity buttons, bars, tabs with their pages, switches and sliders work, and every part keeps to its side of the display. Then create_ui_fx makes it move. Returns a picture.',
  {
    screen: z.enum(SCREENS),
    style: z.enum(UI_KIT_STYLES),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    titleFont: z.string().optional(),
    bodyFont: z.string().optional(),
    upright: z.boolean().default(false).describe('Phone held upright, 540 x 960. Default 1280 x 720; Unity fits both to the real display'),
    language: z.enum(['tr', 'en']).default('tr').describe('Of the default words. For other languages pass all words'),
    name: z.string().optional().describe('Name of the screen and its prefab'),
    title: z.string().optional(),
    subtitle: z.string().optional().describe('main-menu, victory, defeat'),
    text: z.string().optional().describe('dialog: the line; shop: greeting of the seller'),
    buttons: z.array(z.string()).min(1).max(7).optional().describe('main-menu, pause: from top to bottom, the first is the main one; settings, victory, defeat: two'),
    background: z.string().optional().describe('scene (painted place in the style), dim (dark veil over the game), none, or a picture: layer id or absolute path. Default: scene for main-menu, none for hud and dialog, else dim'),
    logo: pictureRef.optional().describe('main-menu: picture instead of the title; layer id or path'),
    characterNodeId: z.string().optional().describe('Character made by create_character: its portrait is drawn and placed (hud, dialog, inventory, shop seller, main-menu)'),
    expression: z.enum(EXPRESSIONS).default('neutral'),
    portrait: pictureRef.optional().describe('Instead of characterNodeId: any layer or image file'),
    person: z.string().optional().describe('Name of the hero, speaker or seller'),
    level: z.number().int().optional().describe('hud, inventory'),
    health: amount.optional(),
    mana: amount.optional(),
    xp: z.number().min(0).max(100).optional(),
    money: z.number().optional(),
    boss: z.object({ name: z.string(), value: z.number().min(0).max(100) }).nullable().optional().describe('hud; null = no boss'),
    quest: z.object({ title: z.string(), steps: z.array(z.object({ text: z.string(), done: z.boolean().optional() })).min(1).max(5) }).optional(),
    items: z.array(screenItem).max(60).optional().describe('inventory: bag; shop: goods; hud: skill bar; skill-tree: skills; victory, reward: rewards'),
    equipment: z.array(screenItem.nullable()).max(6).optional().describe('inventory: helmet, armor, boots, weapon, shield, ring; null = empty'),
    stats: z.array(z.object({ label: z.string(), value: z.string() })).max(8).optional().describe('inventory, victory, defeat'),
    tabs: z.array(z.union([z.string(), z.object({ name: z.string(), rows: z.array(settingRow).min(1).max(9) }).strict()])).min(1).max(6).optional().describe('settings: tabs with their rows; inventory, shop: names'),
    selected: z.number().int().min(0).optional().describe('Index of the chosen item, skill or tab'),
    points: z.number().int().optional().describe('skill-tree'),
    choices: z.array(z.string()).max(5).optional().describe('dialog: answers; [] = none'),
    stars: z.number().int().min(0).max(3).optional().describe('victory'),
    look: z.enum(LOOKS).optional().describe('Look of the drawn items and portrait. Default: art style, else soft'),
  },
  async ({ screen, style, accent, titleFont, bodyFont, upright, language, name, characterNodeId, expression, look, person, ...content }) => {
    const c: any = { ...content, name: person };
    const drawn: Look = look ?? (await callStudio('manage_art_style', { op: 'get' })).artStyle?.camera?.look ?? 'soft';
    const read = async (file: string) => `data:image/png;base64,${(await readFile(file)).toString('base64')}`;
    // Items with a 3D model are drawn together, once for equal ones.
    const all = [...(c.items ?? []), ...(c.equipment ?? [])].filter((it: any) => it?.model);
    const designs = [...new Set(all.map((it: any) => JSON.stringify(it.model)))];
    const jobs: Array<Promise<void>> = [];
    if (designs.length) {
      const items = nameItems3d(designs.map((d) => JSON.parse(d))).map((it: any, i: number) => ({ ...it, name: `item_${i}` }));
      const job = { icons: true, items, iconSize: 192, look: drawn, brightness: 1, outline3d: lineWidth(drawn, 1.5), directions: [], gridSize: 192, supersample: 1 };
      jobs.push(
        runJob(renderScript(), job, async (dir, manifest) => {
          const made = new Map<string, string>();
          for (const p of manifest.icons) made.set(p.name, await read(`${dir}/${p.file}`));
          for (const it of all) it.picture = made.get(`item_${designs.indexOf(JSON.stringify(it.model))}`);
        })
      );
    }
    if (characterNodeId && !c.portrait) {
      const source = (await callStudio('get_render_source', { nodeId: characterNodeId })).job;
      if (!source.model?.design || isCreature(source.model)) throw new Error('characterNodeId must be a character made by create_character. For others pass portrait.');
      const size = 512;
      const own: Look = look ?? source.look ?? drawn;
      const job = {
        ...source, clips: [{ name: 'idle', motion: 'idle', blink: false }], items: [], directions: ['S'], gridSize: 160, supersample: 1, look: own, outline3d: lineWidth(own, size / 115), check: false, renderClips: undefined,
        portraits: [{ name: expression, face: expression }], portraitSize: size, portraitYaw: 25,
      };
      jobs.push(runJob(renderScript(), job, async (dir, manifest) => { c.portrait = await read(`${dir}/${manifest.portraits[0].file}`); }));
    }
    await Promise.all(jobs);
    for (const it of all) delete it.model;
    const made = await callStudio<any>('create_ui_screen', { screen, style, accent, titleFont, bodyFont, upright, language, name, content: c });
    const snap = await callStudio<any>('capture_screenshot', { targetNodeId: made.nodeId, maxSize: 1280 });
    return { content: [{ type: 'text' as const, text: JSON.stringify(made) }, { type: 'image' as const, data: snap.base64, mimeType: 'image/png' }] };
  }
);

server.tool(
  'check_ui',
  'Checks game screens for what players would stumble over, and marks it on a picture: text that is cut, spills, overlaps or is covered; weak contrast against what is really drawn behind it; buttons and texts too small for the device; crooked rows and uneven gaps; parts too near the edge or under the notch; parts that collide or drift apart on 16:9, 21:9, phones and tablets. Closed pages of tabs are checked too. Run it on every finished screen before export_unity_bundle. fix: true repairs what is safe to repair (font sizes, text colors and outlines, small offsets) as one undo step and tells what is left. Works on every frame, not only on kit screens.',
  {
    nodeIds: z.array(z.string()).optional().describe('Screens. Default: all screens of the project'),
    target: z.enum(UI_TARGETS).optional().describe('Device: sets the least sizes and the displays. Default: phone for upright screens, else desktop. Pass phone for mobile games held sideways, tv for consoles'),
    checks: z.array(z.enum(UI_CHECKS)).optional().describe('Only these. Default: all'),
    fix: z.boolean().default(false).describe('Repair what can be repaired without moving things around'),
    picture: z.boolean().default(true).describe('Picture with numbered marks (red = error, yellow = warning; numbers = mark)'),
  },
  async (args) => {
    const { base64, ...found } = await callStudio<any>('check_ui', args);
    return { content: [{ type: 'text' as const, text: JSON.stringify(found) }, ...(base64 ? [{ type: 'image' as const, data: base64, mimeType: 'image/png' }] : [])] };
  }
);

server.tool(
  'create_ui_fx',
  'Brings a game screen to life with effects that fit its style, and shows them as a row of moments: light over the main button (shine), glow and glints on rare items (glow), damage numbers (damage), health bars that melt after a hit (melt), cooldown clocks on skills (cooldown), entrances (reveal: pop, stamp, rise, unfold, fly, chest that opens, numbers that count up), screen changes (transition: fade, wipe, iris, slices, burn, tiles). op "auto" with the nodeId of a screen does what suits it; screen "reward" of create_ui_screen is made for the chest. op "add" puts single effects on single layers, also on own art. In Unity (export_unity_bundle) every effect works by itself or with one call: bar.Set(35, 100), cooldown.Use(5), numbers.ShowAt(enemy.position, 148), transition.Load("Level 2"), reveal.Play(). Effects play on the timeline: look with capture_screenshot frames, film with export_video. A picture without a frame shows the finished screen. Calling it again on the same layer replaces its effect of that kind.',
  {
    op: z.enum(['auto', 'add', 'clear']).default('auto'),
    nodeId: z.string().optional().describe('auto, clear: the screen, or one part of it'),
    effects: z.array(z.object({
      nodeId: z.string().describe('The layer. damage and transition: the screen; they get a layer of their own'),
      kind: z.enum(UI_FX),
      way: z.enum([...REVEAL_WAYS, ...TRANSITION_WAYS]).optional().describe('reveal: pop (default), stamp (stars, titles), rise (buttons), unfold (panels), fly (out of fromNodeId), chest (children tagged chest-closed and chest-open), count (text with a number). transition: default by style'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Default: from the style, or the rarity of a slot. melt: color of the lost part'),
      delay: z.number().min(0).max(30).optional().describe('Seconds after the screen appears'),
      every: z.number().min(0.5).max(60).optional().describe('shine: seconds from one time to the next. Default 4; much less looks cheap'),
      seconds: z.number().min(0.05).max(600).optional().describe('Length; cooldown: until ready'),
      strength: z.number().min(0).max(1.5).optional().describe('glow, shine: 1. reveal: sparks when it lands, from 0.75 on with rays behind it; default none'),
      style: z.enum(UI_KIT_STYLES).optional().describe('Default: the style of the screen'),
      fromNodeId: z.string().optional().describe('reveal fly'),
      x: z.number().optional().describe('damage: middle of the numbers'),
      y: z.number().optional(),
      size: z.number().min(12).max(200).optional().describe('damage: height of a normal number. Default 32'),
    }).strict()).min(1).max(60).optional().describe('op add'),
    kinds: z.array(z.enum(UI_FX)).optional().describe('clear: only these'),
    columns: z.number().int().min(1).max(5).default(3),
  },
  async ({ columns, ...args }) => {
    const made = await callStudio<any>('create_ui_fx', { ...args, op: args.effects && args.op === 'auto' ? 'add' : args.op });
    const text = { type: 'text' as const, text: JSON.stringify(made) };
    if (!made.frames?.length) return { content: [text] };
    const snap = await callStudio<any>('capture_screenshot', { targetNodeId: made.nodeId, frames: made.frames, columns, maxSize: 1800, scale: 1, background: '#46524c' });
    return { content: [text, { type: 'image' as const, data: snap.base64, mimeType: 'image/png' }] };
  }
);

server.tool(
  'create_story_scene',
  'Draws a story scene for a cutscene, intro or trailer and lays it on the timeline: you describe ONE place (time of day, ground or room, things, people, lights) and as many camera shots of it as you like, and every shot is drawn like a painting from that camera with real light, shadows and haze. In the timeline each shot has layers that move with depth, lights that really blink, people who act (act), cars that drive (travel), rain or snow, subtitles and transitions. Things come from ready props, your own shapes (parts) or model files of the game, so the story looks like the game. Work like a film maker: vary the sizes (wide to show the place, close for feelings, detail for an important thing), low cameras and foregrounds, leave out what can be guessed. ALWAYS look first with draft: true (a few seconds, returns all shots in one picture, puts nothing into the project), correct positions and cameras, then draw it with draft: false. Calling it again with the same stageNodeId puts further shots behind; shots with a name that already exists there are replaced in place. Then manage_story_shot (subtitle style), add_audio_track, capture_screenshot with frames, export_video or export_cutscene_bundle.',
  {
    ...storySceneShape,
    draft: z.boolean().default(true).describe('true: small quick pictures only to look at. false: full quality, on the timeline'),
    only: z.array(z.string()).optional().describe('Draw only these shots, to correct single ones'),
    name: z.string().default('Story'),
    stageNodeId: z.string().optional().describe('Go on with a story made before. Default: a new page'),
    fps: z.number().int().min(12).max(60).default(30).describe('New story only'),
    width: z.number().int().min(320).max(3840).default(FINE_SIZE.width).describe('Final size'),
    height: z.number().int().min(240).max(2160).default(FINE_SIZE.height),
    subtitleStyle: SubtitleStyleZod.optional().describe('Look of all subtitles'),
    outputDir: z.string().optional().describe('Absolute folder for the finished pictures and all layers as PNG'),
  },
  async ({ draft, only, name, stageNodeId, fps, width, height, subtitleStyle, outputDir, ...given }) => {
    const scene = expandRows(given);
    checkStoryScene(scene);
    if (outputDir && !path.isAbsolute(outputDir)) throw new Error('outputDir must be absolute.');
    const shots = only ? scene.shots.filter((s) => only.includes(s.name)) : scene.shots;
    if (only && shots.length !== new Set(only).size) throw new Error(`only: there are the shots ${scene.shots.map((s) => s.name).join(', ')}.`);
    if (!draft && stageNodeId) await callStudio('get_nodes', { ids: [stageNodeId] });
    const people = await Promise.all(
      scene.people.map(async ({ characterNodeId, design, creature, machine, model, ...p }) => {
        if (characterNodeId) {
          const { job, worn } = await callStudio('get_render_source', { nodeId: characterNodeId });
          return { ...p, ...job.model, boneMap: job.clips?.[0]?.boneMap, items: worn, hold: p.hold ?? holdFor(worn) };
        }
        return { ...p, ...(model ? { path: model } : { design: design ?? creature ?? (machine && checkMachine(machine)) }) };
      })
    );
    const small = { width: Math.round((DRAFT_SIZE.height * width) / height / 2) * 2, height: DRAFT_SIZE.height, samples: DRAFT_SIZE.samples };
    const job = { ...scene, people, shots: shots.map((s) => (draft ? { ...s, act: undefined, move: { ...s.move, ...mergeActs(s) } } : s)), ...(draft ? small : { width, height, samples: FINE_SIZE.samples }), sheet: true };
    return runJob(renderScript('render_scene.py'), job, async (dir, manifest) => {
      const saved: string[] = [];
      if (outputDir) {
        await mkdir(outputDir, { recursive: true });
        for (const file of await readdir(dir)) {
          if (!file.endsWith('.png') || file === 'raw.png' || file === 'sheet.png') continue;
          saved.push(path.join(outputDir, file));
          await copyFile(path.join(dir, file), saved[saved.length - 1]);
        }
      }
      const laid = draft
        ? {}
        : await callStudio('place_story_scene', {
            dir, name, stageNodeId, fps, width, height, subtitleStyle,
            shots: manifest.shots.map((made: any, i: number) => {
              const { seconds, cameraMove, shake, subtitle, speaker, transition } = shots[i];
              return { name: made.name, layers: made.layers, seconds, cameraMove, shake, subtitle, speaker, transition };
            }),
          });
      const report = {
        ...laid,
        draft,
        shots: manifest.shots.map((s: any) => ({ name: s.name, camera: s.camera, layers: s.layers.map((l: any) => l.layer), ...(s.notes.length ? { notes: s.notes } : {}) })),
        ...(saved.length ? { saved } : {}),
      };
      const data = (await readFile(path.join(dir, 'sheet.png'))).toString('base64');
      return { content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }, { type: 'image' as const, data, mimeType: 'image/png' }] };
    });
  }
);

/** A draft shows acting people in one pose of what they are going to do. */
function mergeActs(shot: { act?: Record<string, any>; move?: Record<string, any> }) {
  return Object.fromEntries(
    Object.entries(shot.act ?? {}).map(([who, { speed: _speed, fps: _fps, loop: _loop, ...a }]) => [who, { moment: 0.35, ...shot.move?.[who], ...a }])
  );
}

server.tool(
  'export_character_model',
  'With look lowpoly the model really has few flat triangles (about 11000 for a knight in armor; a lower triangles value reduces it further), ready for a low poly 3D game. Saves a character, creature or machine made by create_character, create_creature or create_machine (or any create_sprite_from_3d character with a skeleton) as a 3D model with all its clips and facial expressions (face bones), for 3D use in Unity, Godot, Unreal or Blender. Weapons are not included. Built characters are colored by vertex colors: GLB shows them everywhere, FBX needs a vertex color material in Unity.',
  {
    characterNodeId: z.string(),
    filePath: z.string().regex(/\.(glb|fbx|blend)$/i).describe('Absolute path ending in .glb, .fbx or .blend'),
    triangles: z.number().int().min(1000).max(200000).default(20000).describe('Built characters are reduced to this'),
  },
  async ({ characterNodeId, filePath, triangles }) => {
    if (!path.isAbsolute(filePath)) throw new Error('filePath must be absolute.');
    const { job } = await callStudio('get_render_source', { nodeId: characterNodeId });
    await mkdir(path.dirname(filePath), { recursive: true });
    return runJob(renderScript(), { ...job, exportModel: filePath, triangles }, async (_dir, manifest) => jsonText({ filePath, ...manifest }));
  }
);

server.tool(
  'equip_pixel_item',
  'Puts a weapon or shield on a pixel character as a separate layer that follows the hand in every animation, direction and frame, so one character works with any number of weapons. Use kind+tier for a built-in item or itemNodeId for your own art. Equipping the same slot again swaps the item; delete the layer node to unequip. A weapon drawn into the character is removed automatically (delete does not bring it back). The layer has body-hidden pixels already cut, so games draw it on top of the character; export it with export_pixel_spritesheet using the same options as the character. Capture the character node to preview.',
  {
    characterNodeId: z.string(),
    slot: z.enum(['main-hand', 'off-hand', 'back']).default('main-hand'),
    kind: z.enum(['sword', 'greatsword', 'bow', 'staff', 'dagger', 'axe', 'shield', 'potion']).optional().describe('Built-in item'),
    tier: z.enum(['iron', 'steel', 'gold', 'fire', 'ice', 'poison', 'arcane', 'shadow']).default('steel'),
    itemNodeId: z.string().optional().describe('Your own item: any pixel-sprite node'),
    gripX: z.number().optional().describe('Own item: where the hand holds it, in item grid pixels. Default: node pivot'),
    gripY: z.number().optional(),
    itemAngleDeg: z.number().optional().describe('Own item: direction the art points, 0 = right, -90 = up. Default: from grip to the farthest pixel'),
    rotate: z.boolean().optional().describe('Own item: false keeps it upright (shield, lantern)'),
    sizeFactor: z.number().min(0.2).max(4).optional().describe('1 = normal size for the character'),
    anchors: z
      .record(z.object({ x: z.number(), y: z.number(), angleDeg: z.number() }))
      .optional()
      .describe('Hand position per direction in character grid pixels. Required for AI or imported characters, which have no skeleton'),
    allowRegenerate: z.boolean().default(false).describe('Allow redrawing a hand-edited character when its drawn-in weapon must be removed'),
  },
  async (args) => jsonText(await callStudio('equip_pixel_item', args))
);

server.tool(
  'check_pixel_quality',
  'Automatic quality check for a pixel-sprite. Reports cut-off frames, foot sliding, jitter, missing/duplicate directions, size changes, empty or static frames and palette errors with exact animation/direction/frame numbers. Run it after every generation or edit and fix errors before exporting. It measures technical defects only: look at capture_screenshot to judge the art itself.',
  {
    nodeId: z.string(),
    animations: z.array(z.string()).optional(),
    profile: z.enum(['character', 'equipment', 'vfx', 'prop', 'tile']).optional().describe('Detected automatically when omitted'),
    allowedPalette: z.union([z.string(), z.array(z.string())]).optional().describe('Palette name or hex list; other colors are reported'),
  },
  async (args) => jsonText(await callStudio('check_pixel_quality', args))
);

server.tool(
  'get_pixel_grid',
  'Reads a specific pixel-sprite frame as a compact token-efficient ASCII grid + color legend so you can inspect and sculpt individual pixels accurately.',
  {
    nodeId: z.string(),
    animation: z.string().optional(),
    direction: PixelDirectionZod.optional(),
    frameIndex: z.number().int().min(0).default(0),
  },
  async (args) => jsonText(await callStudio('get_pixel_grid', args))
);

server.tool(
  'draw_pixels',
  'Draws or edits pixels on a specific animation frame of a pixel-sprite node using individual pixels, ASCII patches, Bresenham lines, rects, ellipses, flood fill, and optional X-axis mirror symmetry.',
  {
    nodeId: z.string(),
    animation: z.string().optional(),
    direction: PixelDirectionZod.optional(),
    frameIndex: z.number().int().min(0).default(0),
    clear: z.boolean().optional(),
    mirrorX: z.boolean().optional(),
    asciiPatch: z
      .object({
        rows: z.array(z.string()),
        legend: z.record(z.string()),
        offsetX: z.number().int().optional(),
        offsetY: z.number().int().optional(),
      })
      .optional(),
    pixels: z.array(z.object({ x: z.number().int(), y: z.number().int(), color: z.union([z.string(), z.number()]) })).optional(),
    lines: z.array(z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(), color: z.union([z.string(), z.number()]), size: z.number().int().optional() })).optional(),
    rects: z.array(z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number(), color: z.union([z.string(), z.number()]), filled: z.boolean().optional() })).optional(),
    ellipses: z.array(z.object({ cx: z.number(), cy: z.number(), rx: z.number(), ry: z.number(), color: z.union([z.string(), z.number()]), filled: z.boolean().optional() })).optional(),
    floodFill: z.object({ x: z.number().int(), y: z.number().int(), color: z.union([z.string(), z.number()]) }).optional(),
  },
  async (args) => jsonText(await callStudio('draw_pixels', args))
);

server.tool(
  'pixel_postprocess',
  'Applies pixel-art post-processing across all or selected frames of a pixel-sprite: 1px black/selective outline, de-orphan stray pixel removal, directional auto-shading, and live palette color swapping.',
  {
    nodeId: z.string(),
    animation: z.string().optional(),
    direction: PixelDirectionZod.optional(),
    outline: z.enum(['none', 'black', 'selective']).optional(),
    outlineColor: z.string().optional(),
    deorphan: z.boolean().optional(),
    autoShade: z.boolean().optional(),
    swapPalette: z.record(z.string()).optional().describe('Map of old hex -> new hex for instant palette swap'),
  },
  async (args) => jsonText(await callStudio('pixel_postprocess', args))
);

server.tool(
  'pixelize_image',
  'Converts an image file, data URL, or existing image node into a crisp mixel-free pixel-sprite (or slices a uniform sprite sheet via sheetCols x sheetRows) with automatic background removal and palette quantization.',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    filePath: z.string().optional(),
    sourceNodeId: z.string().optional(),
    gridWidth: z.number().int().min(8).max(128).default(32),
    gridHeight: z.number().int().min(8).max(128).default(32),
    maxColors: z.number().int().min(2).max(64).default(16),
    lockPalette: z.union([z.string(), z.array(z.string())]).optional().describe('Palette name (endesga32, pico8, sweetie16, gameboy, snes-fantasy, cyber-neon, horror-muted) or custom hex array'),
    removeBackground: z.boolean().default(true),
    bgTolerance: z.number().min(0).max(180).default(38),
    outlineStyle: z.enum(['none', 'black', 'selective']).optional().describe('Default: art style, else none'),
    deorphan: z.boolean().default(true),
    sheetCols: z.number().int().min(1).max(32).optional(),
    sheetRows: z.number().int().min(1).max(32).optional(),
    perspective: z.enum(['top-down', '3/4-top-down', 'side-view', 'isometric']).optional().describe('Default: art style, else 3/4-top-down'),
    displayScale: z.number().min(1).max(32).optional().describe('Default: art style, else 8'),
  },
  async (args) => jsonText(await callStudio('pixelize_image', args))
);

server.tool(
  'generate_pixel_ai',
  'Creates a pixel-sprite from a text prompt, optionally matching a reference image. provider "gemini" draws every requested direction as one turnaround (left-facing views are mirrored unless mirrorLeft=false) with shared scale, ground line and palette. "auto" uses Gemini when a key is saved, otherwise a built-in template and says so in `warnings`. A failed AI request is an error, never a silent template. "pixellab" is single-direction. AI results have one idle pose: animate_pixel_character does not work on them. Always check `provider` and `warnings` in the result.',
  {
    prompt: z.string().describe('Character or sprite description'),
    provider: z.enum(['auto', 'local', 'gemini', 'pixellab']).default('auto'),
    gridSize: z.number().int().min(16).max(128).optional().describe('Default: art style, else 32'),
    gridWidth: z.number().int().min(16).max(128).optional(),
    gridHeight: z.number().int().min(16).max(128).optional(),
    perspective: z.enum(['top-down', '3/4-top-down', 'side-view', 'isometric']).optional().describe('Default: art style, else 3/4-top-down'),
    directions: z.union([z.literal(1), z.literal(4), z.literal(8)]).optional().describe('Default: art style, else 4 (side-view: E and W; pixellab: 1)'),
    mirrorLeft: z.boolean().default(true).describe('Mirror E/SE/NE into W/SW/NW. Set false for asymmetric characters (draws every direction, less reliable)'),
    referenceImagePath: z.string().optional().describe('Absolute path of an image the character must match (Gemini only)'),
    referenceNodeId: z.string().optional().describe('Existing image or pixel-sprite node the character must match (Gemini only)'),
    maxColors: z.number().int().min(2).max(64).default(16),
    lockPalette: z.union([z.string(), z.array(z.string())]).optional(),
    outlineStyle: z.enum(['none', 'black', 'selective']).optional().describe('Default: art style, else selective'),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('generate_pixel_ai', args))
);

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const mapRows = z.array(z.string().max(80)).min(3).max(80);
const legendShape = z
  .record(z.string().length(1), z.string())
  .optional()
  .describe('Extra map characters: prop name, or "marker:<name>" for spawn points and the like (exported, not drawn), e.g. {"G":"marker:goblin","v":"my-statue"}');
const placeShape = z
  .array(z.object({ nodeId: z.string(), x: z.number(), y: z.number() }))
  .optional()
  .describe('Characters or effects to stand in the room, by map cell (fractions allowed). Walls and props in front cover them');

server.tool(
  'create_dungeon_kit',
  'Renders a full dungeon set from 3D geometry with the camera, light and scale of painted characters: seamless floor variants, tall and low walls and pits that join automatically (47 autotiles each), soft contact shadows, props with collision areas, and normal maps for 2D lights. Takes about 10 to 20 seconds. Then draw rooms with build_dungeon_room. Free and offline; needs Blender.',
  {
    theme: z.enum(Object.keys(DUNGEON_THEMES) as [string, ...string[]]).default('crypt'),
    colors: z
      .object({ floor: hexColor, wall: hexColor, trim: hexColor, top: hexColor, mortar: hexColor, moss: hexColor, wood: hexColor, metal: hexColor, accent: hexColor, cloth: hexColor, clay: hexColor })
      .partial()
      .optional()
      .describe('Changes single colors of the theme. Keep the floor darker than the characters'),
    moss: z.number().min(0).max(1.5).optional().describe('Amount of growth, snow or stains; 0 = none'),
    pit: z.enum(Object.keys(LIQUIDS) as [string, ...string[]]).optional().describe('What fills the pits. Default: fits the theme'),
    wallHeight: z.number().min(0.6).max(2).default(1).describe('In character heights'),
    props: z.array(z.enum(DUNGEON_PROPS)).optional().describe('Default: all built-in props'),
    models: z
      .array(
        z.object({
          name: z.string().regex(/^[a-z0-9-]+$/),
          path: z.string().describe('Absolute path of a .glb, .gltf, .fbx or .blend file'),
          height: z.number().min(0.05).max(4).describe('In character heights'),
          yaw: z.number().optional().describe('Turns the model, in degrees; 180 if it shows its back'),
          solid: z.boolean().optional().describe('false = can be walked over. Default true'),
        })
      )
      .max(24)
      .optional()
      .describe('Your own 3D models as extra props'),
    gridSize: z.number().int().min(64).max(320).optional().describe('Pixels per character height; must equal the characters. Default: art style, else 192'),
    elevation: z.number().min(25).max(70).optional().describe('Camera angle; must equal the characters. Default: art style, else 40'),
    outline: z.boolean().optional().describe('Default: art style, else true'),
    seed: z.number().int().default(1),
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async ({ theme, colors, moss, pit, wallHeight, props, models, seed, ...args }) => {
    const art = (await callStudio('manage_art_style', { op: 'get' })).artStyle ?? {};
    const { gridSize = art.sizes?.painted ?? 192, elevation = art.camera?.elevation ?? 40, outline = art.outline !== 'none', name = `${theme} kit`, ...rest } = args;
    const base = DUNGEON_THEMES[theme as keyof typeof DUNGEON_THEMES];
    const names = [...(props ?? DUNGEON_PROPS), ...(models ?? []).map((m) => m.name)];
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new Error(`Prop names must be unique: ${twice}`);
    for (const m of models ?? []) if (!existsSync(m.path)) throw new Error(`File not found: ${m.path}`);
    const job = {
      gridSize,
      elevation,
      wallHeight,
      lowHeight: 0.22,
      floorVariants: 8,
      outline: outline ? 2 : 0,
      seed,
      theme: { ...base, ...colors, mossAmount: moss ?? base.mossAmount, liquid: pit ? LIQUIDS[pit] : base.liquid, brightness: base.brightness * (art.camera?.brightness ?? 1) },
      props: [...(props ?? DUNGEON_PROPS).map((n) => ({ name: n })), ...(models ?? [])],
    };
    return runJob(renderScript('render_dungeon.py'), job, async (dir, manifest) =>
      jsonText(await callStudio('import_dungeon_kit', { ...rest, name, dir, manifest, job: { ...job, themeName: theme } }))
    );
  }
);

server.tool(
  'build_dungeon_room',
  'Draws a room from a text map with a dungeon kit; walls, corners, pits and shadows join by themselves. Characters: # wall, . floor, ~ pit, space nothing, W always tall wall, w always low wall, D closed door, d open door, T torch and F banner (hang on the wall above their cell), b barrel, c crate, C chest, o open chest, u urn, P pillar, p broken pillar, B brazier, r rubble, ^ spikes, A altar, S bookshelf, K coffin, t table, > stairs down, < stairs up, @ player marker. Props stand on floor. Doors face the viewer, so they belong in walls running left to right. Look at it with capture_screenshot.',
  {
    map: mapRows.describe('One string per row, top to bottom, e.g. ["#######","#T...T#","#..C..#","#.....#","###.###"]'),
    legend: legendShape,
    kitId: z.string().optional().describe('Needed when the project has several kits'),
    place: placeShape,
    cutaway: z.boolean().optional().describe('Lowers walls that would hide the floor behind them. Default true'),
    flames: z.boolean().optional().describe('Animated fire on torches and braziers. Default true'),
    seed: z.number().int().optional().describe('Another mix of floor slabs'),
    displayScale: z.number().min(0.1).max(4).optional(),
    id: z.string().optional(),
    name: z.string().optional().describe('Also the name of the room in Unity'),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('build_dungeon_room', args))
);

server.tool(
  'edit_dungeon_room',
  'Changes a room made by build_dungeon_room and draws it again in place; neighbors rejoin by themselves. Characters standing in it stay.',
  {
    nodeId: z.string(),
    setCells: z
      .array(z.object({ x: z.number().int().min(0).max(79), y: z.number().int().min(0).max(79), w: z.number().int().min(1).max(80).optional(), h: z.number().int().min(1).max(80).optional(), char: z.string().length(1) }))
      .optional()
      .describe('Overwrites map cells, or blocks of w by h cells, counted from 0 at the top left'),
    map: mapRows.optional().describe('Replaces the whole map'),
    legend: legendShape,
    place: placeShape,
    kitId: z.string().optional().describe('Redraws the room with another kit'),
    cutaway: z.boolean().optional(),
    flames: z.boolean().optional(),
    seed: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('edit_dungeon_room', args))
);

server.tool(
  'export_dungeon_bundle',
  'Exports a dungeon kit and all rooms drawn with it for Unity: textures with normal maps, tiles that join by themselves while painting, props as prefabs with colliders, triggers and flames, and every room as a ready prefab with collision. An importer script sets everything up from the menu Tools > PredatorPaint.',
  { kitId: z.string().optional(), outputDir: z.string().describe('Absolute path of the folder to write') },
  async (args) => jsonText(await callStudio('export_dungeon_bundle', args))
);

const vfxElement = z.enum(['fire', 'ice', 'poison', 'arcane', 'holy', 'shadow', 'lightning', 'water', 'earth', 'nature', 'blood', 'steel']);
const VFX_LOOK_HELP =
  'Drawing style, as in create_character. lowpoly: flat triangles. anime: few bright colors and glow. comic: thick ink and printing dots. clay: kneaded. flat: two colors, no line. rendered: soft and glowing';
const vfxLayerShape = {
  name: z.string(),
  type: z
    .enum(['fire', 'smoke', 'sparks', 'ring', 'slash', 'flash', 'bolt', 'shards', 'sigil', 'glow', 'comet', 'beam', 'vortex', 'dome', 'pool', 'crack', 'orbit', 'trails', 'rays', 'ribbon', 'thrust', 'fall', 'mist', 'portal'])
    .describe('fire: melting flames. smoke: shaded clouds. sparks: particles (rise > 0.5 floats up). ring: shockwave. slash: weapon arc. flash: star burst. bolt: lightning from the sky, or to the point drift ahead. shards: crystals or rocks out of the ground. sigil: magic circle. glow: soft light. comet: burning ball whose tail points along drift and rise; without a loop it flies in from there. beam: ray of radius size to the point drift ahead and rise above. vortex: whirlwind of height size and radius spread. dome: see-through shield bubble. pool: puddle on the ground. crack: broken ground. orbit: particles circling the body at radius spread, climbing by rise. trails: glowing pieces thrown out in arcs with long tails. rays: shafts of light of width size and height rise standing in a circle of radius spread, or with plane screen shooting out of one point. ribbon: bands of energy winding up around the body at radius spread to height rise, spin = degrees they wind. thrust: thin lance shooting to the point drift ahead; with count, speed lines around it (spread). fall: sheet of falling water of height size, spread wide to each side. mist: soft veil of radius size drifting along the ground. portal: upright gate of half height size around the point up'),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(2).max(8).optional().describe('Brightest to darkest. Default: element colors'),
  size: z.number().min(0.005).max(3).describe('Radius of the shape or of one particle; height for bolt and shards'),
  start: z.number().min(0).max(1).optional().describe('When the layer begins, 0..1 of the clip'),
  end: z.number().min(0).max(1).optional(),
  forward: z.number().min(-3).max(3).optional().describe('Offset in the facing direction'),
  side: z.number().min(-3).max(3).optional(),
  up: z.number().min(-1).max(3).optional().describe('Height above the ground; 0.5 = chest'),
  count: z.number().int().min(1).max(60).optional().describe('Particles, spikes, branches or star points'),
  spread: z.number().min(0).max(3).optional().describe('How far particles spread; radius for vortex, orbit, rays and ribbon'),
  rise: z.number().min(-2).max(3).optional().describe('How far particles move up; below 0 they fall. comet, beam, thrust: direction upward. rays, ribbon: height'),
  drift: z.number().min(-3).max(3).optional().describe('Movement in the facing direction, negative trails behind'),
  thickness: z.number().min(0.004).max(1).optional().describe('ring, slash, bolt, shards, sigil lines'),
  angle: z.number().optional().describe('slash: start angle, 0 = ahead. flash, sigil: rotation'),
  arc: z.number().min(-340).max(340).optional().describe('slash: degrees swept, negative swings the other way'),
  tilt: z.number().min(-60).max(60).optional().describe('slash, ring, sigil: lean sideways, for diagonal cuts'),
  spin: z.number().optional().describe('sigil: degrees turned over the clip; for loops use a multiple of 360 / count. ribbon: degrees wound'),
  plane: z.enum(['ground', 'screen']).optional().describe('ring, sigil, glow, rays: lying flat or facing the viewer'),
  shape: z.enum(['streak', 'dot', 'plus', 'star', 'drop', 'arrow', 'zed']).optional().describe('sparks and orbit. arrow points the way it moves, zed is a sleeping Z'),
  roughness: z.number().min(0).max(2).optional().describe('How ragged the edge is'),
  opacity: z.number().min(0).max(1).optional(),
  blend: z.enum(['normal', 'add']).optional(),
  halo: z.number().min(0).max(2).optional().describe('Soft light around the layer'),
  outline: z.boolean().optional().describe('Dark contour like the characters have'),
  hidden: z.boolean().optional(),
  seed: z.number().int().optional().describe('Another random arrangement'),
  behind: z.boolean().optional().describe('With attachTo: drawn behind the character, for what lies on the ground around it. Such layers become a second node, returned as behindNodeId'),
  inward: z.boolean().optional().describe('ring, trails: moves towards the middle, for charging up'),
};
const vfxFeel = z
  .object({
    at: z.number().min(0).max(1).describe('Moment of the hit, 0..1 of the effect'),
    shake: z.number().min(0).max(3).optional().describe('Camera shake: 0.2 light hit, 0.8 explosion, 1.5 earthquake'),
    stop: z.number().min(0).max(0.3).optional().describe('Hit stop in seconds: 0.03 to 0.1'),
    light: z.number().min(0).max(5).optional().describe('Flash of light on the surroundings'),
  })
  .optional()
  .describe('What the game does at the strongest moment, for Unity. Presets that hit bring their own');

server.tool(
  'create_painted_vfx',
  'Creates an animated effect in the look of painted 3D-rendered characters, built from layers you can change later with edit_painted_vfx. Start from a preset, or give your own layers (drawn back to front). All lengths are in character heights and use the game camera, so effects fit the characters. Slashes, projectiles and other directional effects are drawn for every direction. attachTo + clip ties the effect to a character animation. Look at it with capture_screenshot, export with export_game_character_bundle.',
  {
    preset: z
      .enum([
        'explosion', 'slash', 'impact', 'projectile', 'ice-burst', 'lightning-strike', 'heal', 'magic-circle', 'poison-cloud', 'flame', 'dust', 'level-up',
        'meteor', 'beam', 'chain-lightning', 'tornado', 'water-splash', 'earthquake', 'blizzard', 'shield', 'aura', 'teleport', 'blood-hit',
        'burning', 'frozen', 'poisoned', 'bleeding', 'stunned', 'sleeping', 'buff', 'debuff', 'muzzle-flash',
        'dagger-slash', 'axe-cleave', 'spear-thrust', 'claw-swipe', 'combo', 'torch', 'waterfall', 'fog', 'snow', 'ash', 'portal',
      ])
      .optional()
      .describe('Weapon trails: slash (sword), dagger-slash, axe-cleave, spear-thrust, claw-swipe, combo (three cuts). Surroundings, all loops: torch, waterfall, fog, snow, ash, portal. Other loops: projectile, magic-circle, poison-cloud, flame, tornado, blizzard, shield, aura and the states of a character: burning, frozen, poisoned, bleeding, stunned, sleeping, buff, debuff (attach these with attachTo + clip)'),
    look: z.enum(LOOKS).optional().describe(`${VFX_LOOK_HELP}. Default: the character's own, else art style, else soft`),
    element: vfxElement.optional().describe('Recolors the preset, e.g. projectile + ice'),
    layers: z.array(z.object(vfxLayerShape)).min(1).max(12).optional().describe('Own effect instead of a preset'),
    prompt: z.string().optional().describe('Natural-language custom multi-layer effect description (TR/EN) instead of preset or layers'),
    attachTo: z.string().optional().describe('Painted character from create_sprite_from_3d; the effect becomes its child and follows its clip and direction'),
    clip: z.string().optional().describe('With attachTo: character animation, e.g. attack'),
    at: z.enum(['main-hand', 'off-hand', 'ground']).optional().describe('With attachTo: layers start at the tip of the blade or staff or the muzzle of the gun in that hand, found by itself at the hit of the clip (forward, side and up are then counted from there). On a machine main-hand is its first gun, off-hand the second one. muzzle-flash does this by itself; default for all others: ground under the character'),
    delay: z.number().min(0).max(5).optional().describe('With attachTo: seconds after the animation starts, e.g. when the blade swings. Default: one-shots find the hit of the clip by themselves (a slash starts just before it), loops 0'),
    frames: z.number().int().min(2).max(32).optional(),
    fps: z.number().int().min(4).max(30).optional(),
    loop: z.boolean().optional(),
    directions: z.union([z.literal(1), z.literal(4), z.literal(8)]).optional().describe('Directional effects only. Default: art style, else 8'),
    gridSize: z.number().int().min(48).max(384).optional().describe('Same meaning as in create_sprite_from_3d. Default: the character, art style, else 192'),
    elevation: z.number().min(0).max(85).optional().describe('Camera angle. Default: the character, art style, else 40'),
    seed: z.number().int().optional(),
    feel: vfxFeel,
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional().describe('Ground point of the effect'),
    y: z.number().optional(),
    displayScale: z.number().min(0.25).max(8).optional(),
  },
  async (args) => jsonText(await callStudio('create_painted_vfx', args))
);

server.tool(
  'edit_painted_vfx',
  'Changes an effect made by create_painted_vfx and draws it again in place: tune, add, remove, hide or reorder layers, recolor it, change timing.',
  {
    nodeId: z.string(),
    updateLayers: z
      .array(z.object({ ...z.object(vfxLayerShape).partial().shape, name: z.string(), newName: z.string().optional() }))
      .optional()
      .describe('Found by name; only the given values change'),
    addLayers: z.array(z.object(vfxLayerShape)).optional().describe('Drawn in front'),
    removeLayers: z.array(z.string()).optional(),
    order: z.array(z.string()).optional().describe('Layer names from back to front'),
    element: vfxElement.optional().describe('Recolors all layers'),
    look: z.enum(LOOKS).optional().describe(VFX_LOOK_HELP),
    behind: z.boolean().optional().describe('Attached effects: draw the whole node behind or in front of the character'),
    frames: z.number().int().min(2).max(32).optional(),
    fps: z.number().int().min(4).max(30).optional(),
    loop: z.boolean().optional(),
    delay: z.number().min(0).max(5).optional(),
    seed: z.number().int().optional(),
    feel: vfxFeel,
  },
  async (args) => jsonText(await callStudio('edit_painted_vfx', args))
);

server.tool(
  'create_vfx_skill',
  'Creates a whole skill in one call: matching effects of one element for cast (charging up), travel, impact and residue (what stays on the ground for a moment), side by side in one group. projectile flies to its target, beam reaches it at once, sky falls on it, nova bursts around the caster and has no travel. Change single effects with edit_painted_vfx. export_game_character_bundle with the group makes one Unity prefab: Cast(from, target) plays all of it, onImpact is the place for damage. Returns the measured quality of each effect',
  {
    kind: z.enum(['projectile', 'beam', 'sky', 'nova']).default('projectile'),
    element: vfxElement.default('fire'),
    name: z.string().optional().describe('Name of the skill, e.g. Fireball'),
    size: z.number().min(0.4).max(2).optional().describe('1 = normal, 1.6 = ultimate'),
    stages: z.array(z.enum(['cast', 'travel', 'impact', 'residue'])).min(1).optional().describe('Default: all'),
    look: z.enum(LOOKS).optional().describe(`${VFX_LOOK_HELP}. Default: art style, else soft`),
    directions: z.union([z.literal(1), z.literal(4), z.literal(8)]).optional().describe('For travel. Default: art style, else 8'),
    gridSize: z.number().int().min(48).max(384).optional().describe('Same as the characters. Default: art style, else 192'),
    elevation: z.number().min(0).max(85).optional(),
    seed: z.number().int().optional(),
    id: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    displayScale: z.number().min(0.25).max(8).optional(),
  },
  async (args) => jsonText(await callStudio('create_vfx_skill', args))
);

server.tool(
  'check_vfx_quality',
  'Measures painted effects: cut off at the edge, loops that jump, vanishing at once at the end, starting late, too long, hard to see on bright, green or dark ground, layers nobody sees, shake at the wrong moment. error lines must be fixed, look lines are for your judgement; each says what to change with edit_painted_vfx. It cannot tell whether an effect is beautiful, so also look at capture_screenshot',
  {
    nodeId: z.string().optional().describe('An effect, a skill, or a character with effects'),
    nodeIds: z.array(z.string()).min(1).optional(),
  },
  async (args) => {
    if (!args.nodeId && !args.nodeIds) throw new Error('Give nodeId or nodeIds.');
    return jsonText(await callStudio('check_vfx_quality', args));
  }
);

server.tool(
  'create_pixel_vfx',
  'Creates a standalone animated pixel-art VFX sprite node (16x16 to 128x128) ready for timeline playback, GIF/MP4 export, or Unity 6 / Aseprite sprite sheet export! 20 Presets including explosion, fire, lightning, slash, hit-spark, heal-aura, portal, smoke-puff, splash, level-up, beam, shield, tornado, meteor, ice-spikes, blood-splat, claw-swipe, shockwave, aura, poison-cloud.',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    displayScale: z.number().min(1).max(32).optional().describe('Default: art style, else 6'),
    preset: z.enum(PIXEL_VFX_PRESETS).default('explosion'),
    element: z.enum(PIXEL_VFX_ELEMENTS).default('default'),
    gridSize: z.number().int().min(16).max(128).optional().describe('Default: art style, else 32'),
    gridWidth: z.number().int().min(16).max(128).optional(),
    gridHeight: z.number().int().min(16).max(128).optional(),
    frameCount: z.number().int().min(4).max(24).optional(),
    fps: z.number().int().min(4).max(30).optional(),
    loop: z.boolean().optional(),
    primaryColor: z.string().optional(),
    secondaryColor: z.string().optional(),
    coreColor: z.string().optional(),
    outlineStyle: z.enum(['none', 'black', 'selective']).default('none'),
    blendMode: z.enum(['normal', 'multiply', 'screen', 'overlay', 'plus-lighter']).optional(),
    seed: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('create_pixel_vfx', args))
);

server.tool(
  'export_pixel_spritesheet',
  'Exports a pixel-sprite node into a 100% crisp nearest-neighbor PNG sprite sheet, Aseprite-compatible JSON metadata, and a Unity 6 importer: copy the folder into Assets, then PredatorPaint > Import Pixel Sprite. That slices the sheet (FilterMode.Point, uncompressed) and makes AnimationClips, a prefab and an animator with one state for each motion, turned by DirX and DirY, as with export_game_character_bundle. Hits call OnHit(string motion).',
  {
    nodeId: z.string(),
    outputDir: z.string().describe('Absolute target directory'),
    baseName: z.string().optional(),
    scale: z.number().int().min(1).max(8).default(1),
    padding: z.number().int().min(0).max(16).default(0),
    animations: z.array(z.string()).optional(),
    directions: z.array(PixelDirectionZod).optional(),
    pixelsPerUnit: z.number().int().min(8).max(256).optional(),
    includeUnityImporter: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('export_pixel_spritesheet', args))
);

// ============================================================================
// PredatorPaint v4.5 — Spine-Class 2.5D Rigging, Skinned Mesh & Spring Physics
// ============================================================================

server.tool(
  'create_skeleton',
  'Creates a clean hierarchical bone skeleton (`humanoid-2.5d`, `cape-chain`, `quadruped`, or `custom`) with optional auto-wired angle-limited 2-Bone IK and Spring Bone physics chains.',
  {
    template: z.enum(['humanoid-2.5d', 'cape-chain', 'quadruped', 'custom']).default('humanoid-2.5d'),
    parentId: z.string().nullable().optional(),
    pageId: z.string().optional(),
    prefix: z.string().default('skel'),
    originX: z.number().default(400),
    originY: z.number().default(420),
    scale: z.number().min(0.1).max(10).default(1),
    applyRecommendedConstraints: z.boolean().default(true),
    customBones: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          parentId: z.string().optional(),
          x: z.number(),
          y: z.number(),
          length: z.number(),
          rotation: z.number().optional(),
          color: z.string().optional(),
        })
      )
      .optional(),
  },
  async (args) => jsonText(await callStudio('create_skeleton', args))
);

server.tool(
  'bind_mesh_weights',
  'Generates a 2D subdivided triangle cage mesh over an image node and automatically computes smooth normalized bone skinning weights (up to 4 bones/vertex) for organic limb bending and S-wave cloth deformation!',
  {
    nodeId: z.string().describe('Target image SceneNode ID'),
    boneIds: z.array(z.string()).min(1).describe('Ordered list of bone node IDs influencing this mesh'),
    cols: z.number().int().min(2).max(24).default(6),
    rows: z.number().int().min(2).max(24).default(6),
    falloff: z.number().positive().optional().describe('Heat-diffusion falloff radius in px'),
    bindFrame: z.number().int().min(0).default(0),
  },
  async (args) => jsonText(await callStudio('bind_mesh_weights', args))
);

server.tool(
  'set_spring_bone',
  'Attaches deterministic Verlet/Spring pendulum physics to a multi-bone chain (cape, hair, scarf, tail) so cloth billows naturally with character acceleration and wind.',
  {
    id: z.string().optional(),
    boneIds: z.array(z.string()).min(1),
    stiffness: z.number().min(0.02).max(1).default(0.3),
    damping: z.number().min(0.05).max(0.98).default(0.78),
    gravity: z.number().default(0.4),
    windX: z.number().default(-0.4),
    windAmp: z.number().default(1.2),
    windFreq: z.number().default(1.4),
    seed: z.number().int().default(17),
    enabled: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('set_spring_bone', args))
);

server.tool(
  'set_rig_constraint',
  'Creates a Transform Constraint (e.g. pauldron follows upper arm rotation by 25%) or Aim Constraint (e.g. head tracks lookTarget) with optional angle limits.',
  {
    id: z.string().optional(),
    type: z.enum(['transform', 'aim']).default('transform'),
    sourceNodeId: z.string(),
    targetNodeId: z.string(),
    rotateMix: z.number().min(-2).max(2).default(0.5),
    translateMix: z.number().min(-2).max(2).default(0),
    scaleMix: z.number().min(-2).max(2).default(0),
    offsetRotation: z.number().default(0),
    minAngle: z.number().optional(),
    maxAngle: z.number().optional(),
    enabled: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('set_rig_constraint', args))
);

server.tool(
  'set_draw_order_keyframe',
  'Dynamically reorders sibling Z-order at a specific timeline frame (e.g. weapon swinging behind torso then in front).',
  {
    frame: z.number().int().min(0),
    parentId: z.string(),
    childOrder: z.array(z.string()),
  },
  async (args) => jsonText(await callStudio('set_draw_order_keyframe', args))
);

server.tool(
  'extract_sprite_parts',
  'In-app Chroma-Key + Despill background removal and connected-component auto-splitter! Extracts cleanly separated transparent PNG limb/cape/weapon parts from a puppet sheet and imports them into the scene with exact joint anchor metadata.',
  {
    imagePath: z.string().optional().describe('Absolute path to puppet parts sheet PNG/JPG'),
    sourceNodeId: z.string().optional().describe('Or existing image node ID already in the project'),
    parentId: z.string().nullable().optional(),
    prefix: z.string().default('part'),
    removeBackground: z.boolean().default(true),
    keyColor: z.enum(['auto', 'green', 'magenta', 'white']).default('auto'),
    tolerance: z.number().min(5).max(180).default(55),
    feather: z.number().min(1).max(120).default(35),
    despill: z.boolean().default(true),
    minAreaPx: z.number().int().min(10).default(160),
    maxParts: z.number().int().min(1).max(24).default(12),
    scale: z.number().min(0.05).max(4).default(0.5),
    x: z.number().default(120),
    y: z.number().default(120),
  },
  async (args) => jsonText(await callStudio('extract_sprite_parts', args))
);

server.tool(
  'analyze_joint_anchors',
  'Analyzes an image node opaque pixel bounds and returns exact normalized (0..1) joint anchor candidates (topCenter, bottomCenter, topLeft, topRight, center) so AI never guesses pivots blindly.',
  {
    nodeId: z.string(),
    alphaThreshold: z.number().int().min(1).max(255).default(24),
  },
  async (args) => jsonText(await callStudio('analyze_joint_anchors', args))
);

server.tool(
  'export_rig_bundle',
  'Exports a rigged 2.5D character hierarchy as Spine-compatible `character_rig.json` (bones, slots, 2D skinned meshes, baked animations), transparent part PNGs, and a Unity 6 importer (Tools > PredatorPaint > Import 2.5D Rig) that makes a prefab of joints with the animation. Meshes stay stiff in Unity.',
  {
    rootNodeId: z.string().optional(),
    outputDir: z.string().optional().describe('Absolute target directory to write files directly'),
    clipName: z.string().default('combat_clip'),
    scale: z.number().min(0.25).max(4).default(1),
    sampleEvery: z.number().int().min(1).max(12).default(1),
    includeUnityImporter: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('export_rig_bundle', args))
);

server.tool(
  'batch_upsert_nodes',
  'Upserts multiple SceneNodes in one atomic Undo/Redo step (supports `bone`, `slot`, `image`, shapes, groups, and `index` Z-order).',
  {
    nodes: z.array(z.record(z.any())).min(1),
    pageId: z.string().optional(),
    verbose: z.boolean().optional(),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('batch_upsert_nodes', args))
);

server.tool(
  'set_keyframes',
  'Sets bulk animation keyframe tracks across multiple nodes in one atomic call (supports `x`, `y`, `rotation`, `scaleX`, `scaleY`, `skewX`, `skewY`, `opacity`, `fillColor`, `svgPath`, `activeAttachment`, `activeClip`, `easing`).',
  {
    tracks: z.record(z.array(z.record(z.any()))),
    replace: z.boolean().optional(),
    // merged with the earlier set_keyframes (2026-12-20): its bake options, inline nodes and revision check
    bake: z
      .union([
        z.boolean(),
        z.object({
          nodeIds: z.array(z.string()).optional(),
          range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
          sampleEvery: z.number().int().min(1).optional(),
        }),
      ])
      .optional(),
    sampleEvery: z.number().int().min(1).optional(),
    range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    bakeNodeIds: z.array(z.string()).optional(),
    nodes: z.array(z.record(z.any())).optional(),
    expectedRevision: z.number().int().optional(),
  },
  async (args) => jsonText(await callStudio('set_keyframes', args))
);

// ============================================================================
// PredatorPaint v4.6 — Game-Feel Sprite Clips, Stabilizer & Playable Arena
// ============================================================================

server.tool(
  'import_sprite_sheet',
  'In-app Grid Sprite Sheet Slicer with Chroma-Key Despill, Core-Mass Scale Stabilization (torso never shrinks when swords extend!), and Foot-Mass Centroid Locking (zero foot-sliding!). Creates or appends a named animation clip (`run`, `attack`, `idle`, `dash`) on a character node.',
  {
    imagePath: z.string().optional(),
    sourceNodeId: z.string().optional(),
    nodeId: z.string().optional().describe('Existing character node ID to append clip to, or new ID to create'),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    clipName: z.string().default('run'),
    cols: z.number().int().min(1).max(32).default(3),
    rows: z.number().int().min(1).max(32).default(2),
    frameCount: z.number().int().min(1).optional(),
    cellSize: z.number().int().min(32).max(1024).default(320),
    targetBodyHeight: z.number().int().min(24).optional(),
    displaySize: z.number().min(32).max(1024).default(280),
    fps: z.number().min(1).max(60).default(24),
    loop: z.boolean().default(true),
    defaultFrameDuration: z.number().int().min(1).max(24).default(2),
    frameDurations: z.array(z.number().int().min(1)).optional(),
    removeBackground: z.boolean().default(true),
    keyColor: z.enum(['auto', 'green', 'magenta', 'white']).default('auto'),
    despill: z.boolean().default(true),
    setActive: z.boolean().default(true),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('import_sprite_sheet', args))
);

server.tool(
  'configure_sprite_clip',
  'Configures game-feel timing (`durationFrames` per pose for snappy anticipation/smear/hit-stop), per-frame squash & stretch (`scaleX/scaleY`), `AnimationEvents` (`footstep`, `hit`, `vfx`, `sfx`), and `ghostTrail` afterimages on a sprite clip.',
  {
    nodeId: z.string(),
    clipName: z.string(),
    fps: z.number().min(1).max(60).optional(),
    loop: z.boolean().optional(),
    setActive: z.boolean().optional(),
    ghostTrail: z
      .object({
        enabled: z.boolean(),
        count: z.number().int().min(1).max(5).default(3),
        stepFrames: z.number().int().min(1).max(6).default(1),
        tintColor: z.string().default('#f97316'),
        opacity: z.number().min(0.05).max(0.85).default(0.42),
      })
      .optional(),
    frames: z
      .array(
        z.object({
          durationFrames: z.number().int().min(1).optional(),
          offsetX: z.number().optional(),
          offsetY: z.number().optional(),
          scaleX: z.number().optional(),
          scaleY: z.number().optional(),
          events: z
            .array(
              z.object({
                type: z.enum(['footstep', 'hit', 'vfx', 'sfx', 'custom']),
                name: z.string().optional(),
                payload: z.record(z.any()).optional(),
              })
            )
            .optional(),
        })
      )
      .optional(),
  },
  async (args) => jsonText(await callStudio('configure_sprite_clip', args))
);

server.tool(
  'export_playable_preview',
  'Generates a standalone 60 FPS playable WASD + Space + Shift 2.5D Dungeon Test Arena HTML file driven directly by a character node spriteClips (with hit-stop, ghost trails, squash/stretch, and AnimationEvents!).',
  {
    nodeId: z.string(),
    outputPath: z.string().optional().describe('Absolute path for .html file'),
    title: z.string().optional(),
    heroName: z.string().optional(),
  },
  async (args) => jsonText(await callStudio('export_playable_preview', args))
);

server.tool(
  'export_game_character_bundle',
  'Exports a painted character, creature or machine for a game engine: all frames as transparent PNGs, `character_clips.json` (timings and events for any engine), `playable_preview.html` and a Unity 6 importer. In Unity: copy the folder into Assets, then Tools > PredatorPaint > Import Game Character. That makes a prefab with sprite atlas, animation clips, attached painted effects as layers in step with the clips, and an animator with one state for each motion, turned by DirX and DirY: SetFloat("DirX", 1), SetFloat("DirY", 0), Play("walk"). One-shots return to idle. Hits call OnHit(string motion) on scripts of the prefab. Ground speed is `moveSpeed` in unity_character.json, units per second. Export and import again after changes: prefab and animator keep what was added to them. A painted effect of its own becomes a prefab that shakes the camera, stops for a moment, flashes light and plays your sounds at its hit, then removes itself (component PredatorEffect_*); effects attached to a character do that when you call Play("effect name"). A group from create_vfx_skill becomes one skill prefab (Tools > PredatorPaint > Import Skill)',
  {
    nodeId: z.string(),
    outputDir: z.string().optional(),
    includeUnityImporter: z.boolean().default(true),
    includePlayableHtml: z.boolean().default(true),
    space: z.enum(['2d', '3d']).default('2d').describe('3d: only for painted effects and skills, for games with a 3D camera. The effect is drawn again: what lies on the ground or swings becomes a flat plane, the rest cards that turn to the camera, sparks, trails and haze real particle systems. It points along its forward axis, so every direction works'),
    characterHeight: z.number().min(0.1).max(20).optional().describe('With space 3d: height of a character in the game in units. Default 1.8'),
    particles: z.enum(['auto', 'none', 'all']).optional().describe('With space 3d. auto: sparks, trails and smoke without outline; all: also painted clouds; none: everything on cards'),
    wornItems: z.boolean().default(true).describe('Draws worn weapons and shields into the pictures. false = body only; export each item layer by its own nodeId to swap weapons in the game'),
  },
  async (args) => jsonText(await callStudio('export_game_character_bundle', args))
);

// ============================================================================
// PredatorPaint v5.0 — 60 FPS Biomechanical Auto-Rig & FFmpeg Video-to-Sprite
// ============================================================================

server.tool(
  'auto_rig_humanoid',
  'Automatically chroma-keys an A-Pose or T-Pose character image, segments it into 10 anatomical limbs with circular joint-overlap rounding (zero tearing on 90deg bends!), and assembles a full hierarchical 2.5D skeletal rig ready for 60 FPS biomechanical animation.',
  {
    imagePath: z.string().optional(),
    sourceNodeId: z.string().optional(),
    parentId: z.string().nullable().optional(),
    prefix: z.string().default('hero'),
    name: z.string().optional(),
    height: z.number().min(64).max(1200).default(380),
    x: z.number().default(320),
    y: z.number().default(160),
    removeBackground: z.boolean().default(true),
    keyColor: z.enum(['auto', 'green', 'magenta', 'white']).default('auto'),
    despill: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('auto_rig_humanoid', args))
);

server.tool(
  'generate_skeletal_animation',
  'Generates biomechanically accurate 24..60 FPS 14-bone animation tracks (`idle`, `walk`, `run`, `melee_combo`, `cast`, `dash`, `hurt`, `death`) with true 180-degree out-of-phase alternating leg strides, knee flexion, double-frequency pelvis bounce, torso counter-rotation, and weighted combat arcs.',
  {
    prefix: z.string().default('hero'),
    clip: z.enum(['idle', 'walk', 'run', 'melee_combo', 'cast', 'dash', 'hurt', 'death']).default('run'),
    style: z.enum(['heavy', 'agile', 'heroic']).default('heroic'),
    fps: z.number().int().min(12).max(60).default(24),
    totalFrames: z.number().int().min(8).max(240).optional(),
    sampleStep: z.number().int().min(1).max(6).default(1),
    replace: z.boolean().default(true),
    configureTimeline: z.boolean().default(true),
  },
  async (args) => jsonText(await callStudio('generate_skeletal_animation', args))
);

server.tool(
  'import_video_to_sprite_clip',
  'Extracts 16..24 FPS frames from any `.mp4`, `.webm`, `.mov`, or `.gif` (e.g. Blender 3D / Mixamo / AI Video) via bundled FFmpeg, removes background with despill, and applies Core-Mass Foot-Lock stabilization to create a buttery-smooth multi-clip game sprite!',
  {
    videoPath: z.string().describe('Absolute path to source video file'),
    nodeId: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    clipName: z.string().default('run'),
    fps: z.number().min(1).max(60).default(16),
    maxFrames: z.number().int().min(1).max(120).default(24),
    startSec: z.number().min(0).optional(),
    durationSec: z.number().positive().optional(),
    cellSize: z.number().int().min(32).max(1024).default(320),
    targetBodyHeight: z.number().int().min(24).optional(),
    displaySize: z.number().min(32).max(1024).default(280),
    removeBackground: z.boolean().default(true),
    keyColor: z.enum(['auto', 'green', 'magenta', 'white']).default('auto'),
    despill: z.boolean().default(true),
    loop: z.boolean().default(true),
    setActive: z.boolean().default(true),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('import_video_to_sprite_clip', args))
);

server.tool(
  'export_skeletal_playable',
  'Exports a rigged 14-bone character as a standalone **60 FPS HTML5 Canvas Skeletal Playable 2.5D Dungeon Arena** with 0.12s smooth Cross-Fade Pose Blending between `idle`, `run`, `melee_combo`, and `dash`!',
  {
    prefix: z.string().default('hero'),
    rootNodeId: z.string().optional(),
    style: z.enum(['heavy', 'agile', 'heroic']).default('heroic'),
    outputPath: z.string().optional(),
    heroName: z.string().optional(),
    title: z.string().optional(),
  },
  async (args) => jsonText(await callStudio('export_skeletal_playable', args))
);

// ============================================================================
// PredatorPaint v5.1 — Modular 2D RPG Equipment, Tier Variants & Dungeon Tiles
// ============================================================================

server.tool(
  'create_rpg_equipment',
  'Procedurally generates a crisp pixel-art RPG equipment sprite (`sword`, `greatsword`, `bow`, `staff`, `dagger`, `axe`, `shield`, `helmet`, `potion`) across 8 rarity/element tiers (`iron`, `steel`, `gold`, `fire`, `ice`, `poison`, `arcane`, `shadow`) with exact grip/mount socket pivot for Paper-Doll attachment!',
  {
    id: z.string().optional(),
    name: z.string().optional(),
    parentId: z.string().nullable().optional(),
    kind: z.enum(['sword', 'greatsword', 'bow', 'staff', 'dagger', 'axe', 'shield', 'helmet', 'potion']).default('sword'),
    tier: z.enum(['iron', 'steel', 'gold', 'fire', 'ice', 'poison', 'arcane', 'shadow']).default('steel'),
    gridSize: z.number().int().min(16).max(64).optional().describe('Default: art style, else 32'),
    displayScale: z.number().min(1).max(16).optional().describe('Default: art style, else 4'),
    outlineStyle: z.enum(['none', 'black', 'selective']).optional().describe('Default: art style, else selective'),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  async (args) => jsonText(await callStudio('create_rpg_equipment', args))
);

server.tool(
  'generate_palette_variants',
  'Zero-cost HSL-preserving palette tier cloner: converts ANY existing pixel-sprite (character, armor, weapon, or boss) into multiple rarity/element variants (`fire`, `ice`, `poison`, `shadow`, `gold`, `holy`, `arcane`) while preserving shading luminosity and 1px dark outlines!',
  {
    sourceNodeId: z.string().describe('Existing pixel-sprite node ID to clone'),
    tiers: z.array(z.enum(['iron', 'steel', 'gold', 'fire', 'ice', 'poison', 'arcane', 'shadow', 'holy'])).default(['fire', 'ice', 'poison', 'shadow', 'gold']),
    parentId: z.string().nullable().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    gap: z.number().default(24),
  },
  async (args) => jsonText(await callStudio('generate_palette_variants', args))
);

server.tool(
  'create_dungeon_tileset',
  'Generates a cohesive procedural dungeon tileset (`floor`, `wall`, `chest`, `spikes`, `boss_portal`) for 5 dungeon biomes (`crypt`, `lava`, `ice`, `arcane`, `forest`), ready for Unity Tilemap / Godot TileSet!',
  {
    biome: z.enum(['crypt', 'lava', 'ice', 'arcane', 'forest']).default('crypt'),
    tileSize: z.number().int().min(16).max(64).optional().describe('Default: art style, else 32'),
    displayScale: z.number().min(1).max(12).optional().describe('Default: art style, else 3'),
    prefix: z.string().default('tile'),
    parentId: z.string().nullable().optional(),
    seed: z.number().int().default(42),
    x: z.number().optional(),
    y: z.number().optional(),
    gap: z.number().default(16),
  },
  async (args) => jsonText(await callStudio('create_dungeon_tileset', args))
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[predatorpaint-mcp fatal]', err);
  process.exit(1);
});
