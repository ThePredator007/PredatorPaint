import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { BRIDGE_PORT, BridgeRequest, BridgeResponse, PredatorProject } from '../src/shared/types/scene';
import { migrateProjectToV3 } from '../src/shared/migration';
import { atomicWriteDataUrlOrText, atomicWriteFile } from './atomicFs';
import { generateAndSaveBridgeToken, getDefaultBridgeTokenPath, WritePathPolicy } from './security';
import { startSecureBridgeServer, SecureBridgeHandle } from './bridgeServer';
import {
  checkPendingCrashRecovery,
  hasNamedSecretKey,
  hasSavedSecretKey,
  loadNamedSecretKey,
  loadSecretKey,
  markAutosaveCleanShutdown,
  saveNamedSecretKey,
  saveSecretKey,
  writeAutosaveSnapshot,
} from './autosaveManager';

let mainWindow: BrowserWindow | null = null;
let bridgeHandle: SecureBridgeHandle | null = null;
let writePolicy: WritePathPolicy;
let isRendererDirty = false;
let allowWindowCloseOnce = false;
const pendingBridgeResolvers = new Map<string, (res: BridgeResponse) => void>();

function getAppRoot(): string {
  return app.isPackaged ? path.dirname(app.getPath('exe')) : path.resolve(__dirname, '..');
}

function getMcpEntryPath(): string {
  return path.join(getAppRoot(), 'dist-mcp', 'index.js');
}

function getAutosaveDir(): string {
  return path.join(app.getPath('userData'), 'autosave');
}

async function ensureWritePathAllowed(targetPath: string): Promise<void> {
  if (writePolicy.isPathAllowed(targetPath)) return;

  if (process.env.PREDATORPAINT_NONINTERACTIVE_DENY === '1') {
    throw new Error(`Security policy blocked write outside allowed directories: ${targetPath}`);
  }

  const targetDir = path.dirname(path.resolve(targetPath));
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error(`Cannot write to unapproved directory while window is unavailable: ${targetDir}`);
  }

  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'PredatorPaint Dosya Yazma İzni / File Write Permission',
    message: 'Harici bir klasöre dosya yazma isteği geldi. Bu oturum için izin verilsin mi?',
    detail: `Hedef klasör:\n${targetDir}\n\nDosya:\n${path.basename(targetPath)}`,
    buttons: ['İzin Ver (Allow)', 'Reddet (Deny)'],
    defaultId: 0,
    cancelId: 1,
  });

  if (response === 0) {
    writePolicy.allowDirectory(targetDir);
    return;
  }
  throw new Error(`Write denied by user for path: ${targetPath}`);
}

async function createMainWindow() {
  const isHeadless = process.env.PREDATORPAINT_HEADLESS_TEST === '1';
  const iconPath = path.join(getAppRoot(), 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  mainWindow = new BrowserWindow({
    show: !isHeadless,
    width: 1560,
    height: 950,
    minWidth: 1120,
    minHeight: 700,
    icon: iconPath,
    backgroundColor: '#0b0d14',
    title: 'PredatorPaint Studio — AI Game UI, Sprite, VFX & Animation',
    autoHideMenuBar: true,
    ...(isHeadless
      ? {}
      : {
          titleBarStyle: 'hidden',
          titleBarOverlay: {
            color: '#0d1019',
            symbolColor: '#cbd5e1',
            height: 46,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(getAppRoot(), 'dist', 'index.html'));
  }

  mainWindow.on('close', async (e) => {
    if (allowWindowCloseOnce || !isRendererDirty || process.env.PREDATORPAINT_HEADLESS_TEST === '1') {
      await markAutosaveCleanShutdown(getAutosaveDir());
      return;
    }

    e.preventDefault();
    const { response } = await dialog.showMessageBox(mainWindow!, {
      type: 'question',
      title: 'Kaydedilmemiş Değişiklikler / Unsaved Changes',
      message: 'Projedeki kaydedilmemiş değişiklikler kapatmadan önce kaydedilsin mi?',
      buttons: ['Kaydetmeden Çık (Don\'t Save)', 'İptal (Cancel)'],
      defaultId: 1,
      cancelId: 1,
    });

    if (response === 0) {
      allowWindowCloseOnce = true;
      await markAutosaveCleanShutdown(getAutosaveDir());
      mainWindow?.close();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

let isRendererReady = false;
let resolveRendererReady: (() => void) | null = null;
let rendererReadyPromise: Promise<void> = new Promise((res) => {
  resolveRendererReady = res;
});

function waitForRendererReady(maxWaitMs = 15000): Promise<boolean> {
  if (isRendererReady) return Promise.resolve(true);
  return Promise.race([
    rendererReadyPromise.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), maxWaitMs)),
  ]);
}

async function bootSecureBridge() {
  const tokenPath = getDefaultBridgeTokenPath(app.getPath('userData'));
  const expectedToken = await generateAndSaveBridgeToken(tokenPath);
  const port = Number(process.env.PREDATORPAINT_BRIDGE_PORT || BRIDGE_PORT);

  bridgeHandle = await startSecureBridgeServer({
    port,
    expectedToken,
    onClientCountChanged: (count) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:clients-changed', count);
      }
    },
    onAuthorizedRequest: (req: BridgeRequest, reply) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        reply({
          requestId: req.requestId,
          ok: false,
          error: 'PredatorPaint window is not ready yet.',
        });
        return;
      }

      const dispatch = () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          reply({
            requestId: req.requestId,
            ok: false,
            error: 'PredatorPaint window closed before handling request.',
          });
          return;
        }

        if (req.action === 'capture_studio_window') {
          mainWindow.webContents.capturePage().then((img) => {
            reply({
              requestId: req.requestId,
              ok: true,
              data: { base64: img.toPNG().toString('base64') },
            });
          });
          return;
        }

        const timeoutMs = Number((req.payload as any)?.timeoutMs ?? 120000);
        const timeout = setTimeout(() => {
          pendingBridgeResolvers.delete(req.requestId);
          reply({
            requestId: req.requestId,
            ok: false,
            error: `Timed out waiting for renderer action: ${req.action}`,
          });
        }, timeoutMs);

        pendingBridgeResolvers.set(req.requestId, (res) => {
          clearTimeout(timeout);
          reply(res);
        });

        mainWindow.webContents.send('bridge:request', req);
      };

      if (!isRendererReady) {
        waitForRendererReady(15000).then((ready) => {
          if (!ready) {
            reply({
              requestId: req.requestId,
              ok: false,
              error: `PredatorPaint renderer did not signal ready within 15s for action: ${req.action}`,
            });
            return;
          }
          dispatch();
        });
        return;
      }

      dispatch();
    },
  });
}

function registerIpcHandlers() {
  ipcMain.on('bridge:renderer-ready', () => {
    isRendererReady = true;
    resolveRendererReady?.();
  });

  ipcMain.on('bridge:response', (_event, res: BridgeResponse) => {
    const resolver = pendingBridgeResolvers.get(res.requestId);
    if (resolver) {
      if (!res.progress) {
        pendingBridgeResolvers.delete(res.requestId);
      }
      resolver(res);
    }
  });

  ipcMain.on('project:dirty-state', (_e, dirty: boolean) => {
    isRendererDirty = Boolean(dirty);
  });

  ipcMain.handle('project:autosave', async (_e, project: PredatorProject) => {
    await writeAutosaveSnapshot(getAutosaveDir(), project);
    return { ok: true };
  });

  ipcMain.handle('project:check-recovery', async () => {
    return checkPendingCrashRecovery(getAutosaveDir());
  });

  ipcMain.handle('project:dismiss-recovery', async () => {
    await markAutosaveCleanShutdown(getAutosaveDir());
    return { ok: true };
  });

  ipcMain.handle('ai:save-api-key', async (_e, apiKey: string) => {
    await saveSecretKey(app.getPath('userData'), apiKey, safeStorage);
    return { ok: true };
  });

  ipcMain.handle('ai:has-api-key', async () => {
    const hasKey = await hasSavedSecretKey(app.getPath('userData'));
    return { hasKey: hasKey || Boolean(process.env.GEMINI_API_KEY) };
  });

  ipcMain.handle('image:read-data-url', async (_e, filePath: string) => {
    const buf = await fs.readFile(filePath);
    const crypto = await import('node:crypto');
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.svg'
            ? 'image/svg+xml'
            : 'image/png';
    return {
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      sha256,
      mimeType: mime,
      name: path.basename(filePath),
    };
  });

  ipcMain.handle('file:read-text-direct', async (_e, filePath: string) => {
    const content = await fs.readFile(filePath, 'utf-8');
    return { content, name: path.basename(filePath) };
  });

  ipcMain.handle('font:read-data-url', async (_e, filePath: string) => {
    const buf = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime = ext === '.otf' ? 'font/otf' : ext === '.woff2' ? 'font/woff2' : 'font/ttf';
    const family = path.basename(filePath, ext).replace(/[^a-zA-Z0-9_-]/g, ' ').trim() || 'CustomFont';
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, family };
  });

  ipcMain.handle('audio:analyze-file', async (_e, filePath: string) => {
    const { analyzeAudioFile } = await import('./audioAnalyzer');
    return analyzeAudioFile(filePath);
  });

  ipcMain.handle(
    'video:extract-frames',
    async (
      _e,
      args: { videoPath: string; fps?: number; maxFrames?: number; startSec?: number; durationSec?: number }
    ) => {
      const { extractVideoFramesWithFfmpeg } = await import('./ffmpegEncoder');
      return extractVideoFramesWithFfmpeg(args.videoPath, args);
    }
  );

  ipcMain.handle(
    'export:encode-video',
    async (
      _e,
      args: {
        framesDir?: string;
        frameBase64List?: string[];
        fps: number;
        format: 'mp4' | 'webm' | 'gif';
        outputPath: string;
        crf?: number;
        audioBitrate?: string;
        audioTracks?: Array<{ filePath: string; startSec: number; volume: number; fadeInSec?: number; fadeOutSec?: number; durationSec?: number }>;
      }
    ) => {
      await ensureWritePathAllowed(args.outputPath);
      const { encodeFramesToVideo } = await import('./ffmpegEncoder');
      let tempFramesDir = args.framesDir;
      let shouldCleanupDir = false;

      if (!tempFramesDir && args.frameBase64List?.length) {
        tempFramesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-vidframes-'));
        shouldCleanupDir = true;
        for (let i = 0; i < args.frameBase64List.length; i++) {
          const b64 = args.frameBase64List[i].replace(/^data:[^;]+;base64,/, '');
          await fs.writeFile(
            path.join(tempFramesDir, `frame_${String(i).padStart(4, '0')}.png`),
            Buffer.from(b64, 'base64')
          );
        }
      }

      if (!tempFramesDir) {
        throw new Error('Either framesDir or frameBase64List must be provided to encodeVideoWithFfmpeg');
      }

      try {
        return await encodeFramesToVideo({
          framesDir: tempFramesDir,
          fps: args.fps,
          format: args.format,
          outputPath: args.outputPath,
          crf: args.crf,
          audioBitrate: args.audioBitrate,
          audioTracks: args.audioTracks,
        });
      } finally {
        if (shouldCleanupDir) {
          await fs.rm(tempFramesDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    }
  );

  ipcMain.handle(
    'ai:generate-gemini-image',
    async (_e, args: { apiKey?: string; model?: string; prompt: string; referenceImageDataUrl?: string }) => {
      try {
        if (args.apiKey && args.apiKey.trim()) {
          await saveSecretKey(app.getPath('userData'), args.apiKey.trim(), safeStorage);
        }
        const storedKey = await loadSecretKey(app.getPath('userData'), safeStorage);
        const key = args.apiKey?.trim() || storedKey || process.env.GEMINI_API_KEY || '';
        if (!key) {
          return { ok: false, error: 'GEMINI_API_KEY missing (save key in AI Studio first)' };
        }
        const model = args.model || 'gemini-nano-banana-2.1';
        const inputParts: any[] = [{ type: 'text', text: args.prompt }];
        if (args.referenceImageDataUrl) {
          const ref = /^data:([^;]+);base64,(.+)$/s.exec(args.referenceImageDataUrl);
          if (!ref) return { ok: false, error: 'Reference image must be a base64 data URL' };
          inputParts.push({ type: 'image', mime_type: ref[1], data: ref[2] });
        }
        const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: {
            'x-goog-api-key': key,
            'Content-Type': 'application/json',
            'Api-Revision': '2026-05-20',
          },
          body: JSON.stringify({
            model,
            input: inputParts,
          }),
        });

        const json: any = await resp.json();
        if (!resp.ok) {
          return { ok: false, error: json?.error?.message ?? `HTTP ${resp.status}` };
        }

        const b64 =
          json?.output_image?.data ??
          json?.interaction?.output_image?.data ??
          json?.outputs?.find((o: any) => o.type === 'image')?.data;

        if (!b64) {
          return { ok: false, error: 'Model yanıtında görsel verisi bulunamadı.' };
        }
        return { ok: true, dataUrl: `data:image/png;base64,${b64}` };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? String(err) };
      }
    }
  );

  ipcMain.handle('ai:save-pixellab-key', async (_e, apiKey: string) => {
    await saveNamedSecretKey(app.getPath('userData'), 'pixellab_key.enc', apiKey, safeStorage);
    return { ok: true };
  });

  ipcMain.handle('ai:has-pixellab-key', async () => {
    const hasKey = await hasNamedSecretKey(app.getPath('userData'), 'pixellab_key.enc');
    return { hasKey: hasKey || Boolean(process.env.PIXELLAB_API_KEY) };
  });

  ipcMain.handle(
    'ai:pixellab-request',
    async (_e, args: { endpoint: string; body: Record<string, any>; apiKey?: string }) => {
      try {
        if (args.apiKey && args.apiKey.trim()) {
          await saveNamedSecretKey(app.getPath('userData'), 'pixellab_key.enc', args.apiKey.trim(), safeStorage);
        }
        const storedKey = await loadNamedSecretKey(app.getPath('userData'), 'pixellab_key.enc', safeStorage);
        const key = args.apiKey?.trim() || storedKey || process.env.PIXELLAB_API_KEY || '';
        if (!key) {
          return { ok: false, error: 'PIXELLAB_API_KEY missing (save optional key in Pixel Studio or use local/Gemini mode)' };
        }
        const cleanEp = args.endpoint.startsWith('/') ? args.endpoint : `/${args.endpoint}`;
        const resp = await fetch(`https://api.pixellab.ai${cleanEp}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(args.body ?? {}),
        });
        const json: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          return { ok: false, error: json?.detail ?? json?.error ?? `PixelLab HTTP ${resp.status}` };
        }
        return { ok: true, data: json };
      } catch (err: any) {
        return { ok: false, error: err?.message ?? String(err) };
      }
    }
  );

  ipcMain.handle('project:open-dialog', async () => {
    if (!mainWindow) return { canceled: true };
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Open PredatorPaint Project',
      filters: [{ name: 'PredatorPaint Project', extensions: ['ppaint', 'ppaintz', 'json'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    writePolicy.allowFileParent(filePaths[0]);
    const buf = await fs.readFile(filePaths[0]);
    const { decodeProjectBuffer } = await import('../src/shared/projectCodec');
    const project = decodeProjectBuffer(buf);
    project.filePath = filePaths[0];
    return { project };
  });

  ipcMain.handle('project:save-dialog', async (_e, project: PredatorProject) => {
    if (!mainWindow) return { canceled: true };
    let targetPath = project.filePath;
    if (!targetPath) {
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Save PredatorPaint Project',
        defaultPath: `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.ppaint`,
        filters: [{ name: 'PredatorPaint Project', extensions: ['ppaint'] }],
      });
      if (canceled || !filePath) return { canceled: true };
      targetPath = filePath;
    }
    writePolicy.allowFileParent(targetPath);
    const updated: PredatorProject = {
      ...project,
      filePath: targetPath,
      updatedAt: new Date().toISOString(),
    };
    const { encodeProjectBuffer } = await import('../src/shared/projectCodec');
    await atomicWriteFile(targetPath, encodeProjectBuffer(updated));
    isRendererDirty = false;
    await markAutosaveCleanShutdown(getAutosaveDir());
    return { filePath: targetPath, name: path.basename(targetPath, path.extname(targetPath)) };
  });

  ipcMain.handle('project:read-direct', async (_e, filePath: string) => {
    const buf = await fs.readFile(filePath);
    const { decodeProjectBuffer } = await import('../src/shared/projectCodec');
    const project = decodeProjectBuffer(buf);
    project.filePath = filePath;
    writePolicy.allowFileParent(filePath);
    return { project };
  });

  ipcMain.handle('project:write-direct', async (_e, filePath: string, project: PredatorProject) => {
    await ensureWritePathAllowed(filePath);
    const { encodeProjectBuffer } = await import('../src/shared/projectCodec');
    await atomicWriteFile(filePath, encodeProjectBuffer({ ...project, filePath }));
    return { filePath };
  });

  ipcMain.handle(
    'export:files-dialog',
    async (_e, folderHint: string, files: Array<{ filename: string; content?: string; base64DataUrl?: string }>) => {
      if (!mainWindow) return { canceled: true };
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: `Select Export Destination Folder (${folderHint})`,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (canceled || !filePaths[0]) return { canceled: true };
      writePolicy.allowDirectory(filePaths[0]);
      const outDir = path.join(filePaths[0], folderHint);
      await fs.mkdir(outDir, { recursive: true });
      for (const f of files) {
        await atomicWriteDataUrlOrText(path.join(outDir, f.filename), f);
      }
      return { savedDir: outDir };
    }
  );

  ipcMain.handle(
    'export:multiple-direct',
    async (_e, outputDir: string, files: Array<{ filename: string; content?: string; base64DataUrl?: string }>) => {
      await ensureWritePathAllowed(path.join(outputDir, 'index'));
      await fs.mkdir(outputDir, { recursive: true });
      const written: string[] = [];
      for (const f of files) {
        const fp = path.join(outputDir, f.filename);
        await atomicWriteDataUrlOrText(fp, f);
        written.push(fp);
      }
      return { outputDir, files: written };
    }
  );

  ipcMain.handle('export:save-single', async (_e, defaultFilename: string, payload) => {
    if (!mainWindow) return { canceled: true };
    const ext = path.extname(defaultFilename).replace('.', '') || 'png';
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultFilename,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (canceled || !filePath) return { canceled: true };
    writePolicy.allowFileParent(filePath);
    await atomicWriteDataUrlOrText(filePath, payload);
    return { filePath };
  });

  ipcMain.handle('export:write-direct', async (_e, filePath: string, payload) => {
    await ensureWritePathAllowed(filePath);
    await atomicWriteDataUrlOrText(filePath, payload);
    return { filePath };
  });

  ipcMain.handle(
    'export:unity-direct',
    async (
      _e,
      outputDir: string,
      baseName: string,
      bundle: {
        uxml: string;
        uss: string;
        uguiJson: string;
        previewDataUrl: string;
        extraFiles?: Array<{ filename: string; content?: string; base64DataUrl?: string }>;
      }
    ) => {
      await ensureWritePathAllowed(path.join(outputDir, `${baseName}.uxml`));
      await fs.mkdir(outputDir, { recursive: true });
      const uxmlPath = path.join(outputDir, `${baseName}.uxml`);
      const ussPath = path.join(outputDir, `${baseName}.uss`);
      const uguiPath = path.join(outputDir, `${baseName}.ugui.json`);
      const pngPath = path.join(outputDir, `${baseName}_preview.png`);

      await atomicWriteFile(uxmlPath, bundle.uxml);
      await atomicWriteFile(ussPath, bundle.uss);
      await atomicWriteFile(uguiPath, bundle.uguiJson);
      await atomicWriteDataUrlOrText(pngPath, { base64DataUrl: bundle.previewDataUrl });

      const files = [uxmlPath, ussPath, uguiPath, pngPath];
      for (const extra of bundle.extraFiles ?? []) {
        const ep = path.join(outputDir, extra.filename);
        await atomicWriteDataUrlOrText(ep, extra);
        files.push(ep);
      }

      return { outputDir, files };
    }
  );

  ipcMain.handle(
    'export:svg-to-pdf',
    async (_e, targetPathOrDefault: string, svgContent: string, width: number, height: number, directPath?: boolean) => {
      let filePath = targetPathOrDefault;
      if (!directPath) {
        if (!mainWindow) return { canceled: true };
        const res = await dialog.showSaveDialog(mainWindow, {
          defaultPath: targetPathOrDefault,
          filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
        });
        if (res.canceled || !res.filePath) return { canceled: true };
        writePolicy.allowFileParent(res.filePath);
        filePath = res.filePath;
      } else {
        await ensureWritePathAllowed(filePath);
      }

      const pdfWin = new BrowserWindow({
        show: false,
        width: Math.max(200, Math.ceil(width)),
        height: Math.max(200, Math.ceil(height)),
      });

      try {
        const htmlDoc = `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;overflow:hidden;}</style></head><body>${svgContent}</body></html>`;
        await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlDoc)}`);
        const pdfBuffer = await pdfWin.webContents.printToPDF({ printBackground: true });
        await atomicWriteFile(filePath, pdfBuffer);
        return { filePath };
      } finally {
        pdfWin.destroy();
      }
    }
  );

  ipcMain.handle('mcp:get-info', async () => ({
    mcpEntryPath: getMcpEntryPath(),
    port: bridgeHandle?.port ?? BRIDGE_PORT,
  }));

  ipcMain.handle('mcp:install-config', async (_e, target: 'antigravity' | 'claude') => {
    try {
      const configPath =
        target === 'antigravity'
          ? path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json')
          : path.join(
              process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
              'Claude',
              'claude_desktop_config.json'
            );

      await fs.mkdir(path.dirname(configPath), { recursive: true });
      let existing: Record<string, any> = {};
      try {
        const raw = await fs.readFile(configPath, 'utf-8');
        existing = JSON.parse(raw);
      } catch {
        existing = {};
      }

      if (!existing.mcpServers || typeof existing.mcpServers !== 'object') {
        existing.mcpServers = {};
      }
      existing.mcpServers.predatorpaint = {
        command: 'node',
        args: [getMcpEntryPath()],
      };

      await atomicWriteFile(configPath, JSON.stringify(existing, null, 2));
      return { ok: true, configPath };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? String(err) };
    }
  });
}

if (process.env.PREDATORPAINT_USER_DATA_DIR) {
  app.setPath('userData', process.env.PREDATORPAINT_USER_DATA_DIR);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock && process.env.PREDATORPAINT_HEADLESS_TEST !== '1') {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    writePolicy = new WritePathPolicy([getAppRoot(), getAutosaveDir()]);
    registerIpcHandlers();
    await bootSecureBridge();
    await createMainWindow();
  });
}

app.on('window-all-closed', async () => {
  if (bridgeHandle) await bridgeHandle.close();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
