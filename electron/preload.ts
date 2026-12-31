import { contextBridge, ipcRenderer } from 'electron';
import { BridgeRequest, BridgeResponse, PredatorProject } from '../src/shared/types/scene';
import { ExportFilePayload, PredatorDesktopApi } from '../src/shared/types/desktop';

const api: PredatorDesktopApi = {
  openProjectDialog: () => ipcRenderer.invoke('project:open-dialog'),
  saveProjectDialog: (project: PredatorProject) => ipcRenderer.invoke('project:save-dialog', project),
  readProjectDirect: (filePath: string) => ipcRenderer.invoke('project:read-direct', filePath),
  writeProjectDirect: (filePath: string, project: PredatorProject) =>
    ipcRenderer.invoke('project:write-direct', filePath, project),
  readImageAsDataUrl: (filePath: string) => ipcRenderer.invoke('image:read-data-url', filePath),
  readTextFileDirect: (filePath: string) => ipcRenderer.invoke('file:read-text-direct', filePath),
  readFontAsDataUrl: (filePath: string) => ipcRenderer.invoke('font:read-data-url', filePath),
  analyzeAudioFile: (filePath: string) => ipcRenderer.invoke('audio:analyze-file', filePath),
  saveApiKey: (apiKey: string) => ipcRenderer.invoke('ai:save-api-key', apiKey),
  hasSavedApiKey: () => ipcRenderer.invoke('ai:has-api-key'),
  generateAiImage: (args) => ipcRenderer.invoke('ai:generate-gemini-image', args),
  savePixelLabKey: (apiKey: string) => ipcRenderer.invoke('ai:save-pixellab-key', apiKey),
  hasPixelLabKey: () => ipcRenderer.invoke('ai:has-pixellab-key'),
  callPixelLabApi: (args) => ipcRenderer.invoke('ai:pixellab-request', args),
  writeAutosave: (project: PredatorProject) => ipcRenderer.invoke('project:autosave', project),
  checkCrashRecovery: () => ipcRenderer.invoke('project:check-recovery'),
  dismissCrashRecovery: () => ipcRenderer.invoke('project:dismiss-recovery'),
  setDirtyState: (isDirty: boolean) => ipcRenderer.send('project:dirty-state', isDirty),
  exportFilesDialog: (folderHint, files) => ipcRenderer.invoke('export:files-dialog', folderHint, files),
  writeMultipleFilesDirect: (outputDir, files) => ipcRenderer.invoke('export:multiple-direct', outputDir, files),
  saveSingleExport: (defaultFilename: string, payload: ExportFilePayload) =>
    ipcRenderer.invoke('export:save-single', defaultFilename, payload),
  writeExportDirect: (filePath: string, payload: ExportFilePayload) =>
    ipcRenderer.invoke('export:write-direct', filePath, payload),
  writeUnityBundleDirect: (outputDir, baseName, bundle) =>
    ipcRenderer.invoke('export:unity-direct', outputDir, baseName, bundle),
  exportSvgToPdf: (targetPathOrDefaultName, svgContent, width, height, directPath) =>
    ipcRenderer.invoke('export:svg-to-pdf', targetPathOrDefaultName, svgContent, width, height, directPath),
  encodeVideoWithFfmpeg: (args) => ipcRenderer.invoke('export:encode-video', args),
  extractVideoFramesWithFfmpeg: (args) => ipcRenderer.invoke('video:extract-frames', args),
  getMcpServerInfo: () => ipcRenderer.invoke('mcp:get-info'),
  installMcpConfig: (target) => ipcRenderer.invoke('mcp:install-config', target),
  onBridgeRequest: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, req: BridgeRequest) => cb(req);
    ipcRenderer.on('bridge:request', listener);
    return () => ipcRenderer.removeListener('bridge:request', listener);
  },
  sendBridgeResponse: (res: BridgeResponse) => {
    ipcRenderer.send('bridge:response', res);
  },
  notifyRendererReady: () => {
    ipcRenderer.send('bridge:renderer-ready');
  },
  onMcpClientsChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, count: number) => cb(count);
    ipcRenderer.on('mcp:clients-changed', listener);
    return () => ipcRenderer.removeListener('mcp:clients-changed', listener);
  },
};

contextBridge.exposeInMainWorld('predatorDesktop', api);
