import { BridgeRequest, BridgeResponse, PredatorProject } from './scene';

export interface ExportFilePayload {
  filename?: string;
  content?: string;
  base64DataUrl?: string;
}

export interface CrashRecoveryInfo {
  recoverable: boolean;
  meta?: {
    hadUncleanExit: boolean;
    savedAt: string;
    projectName: string;
    originalFilePath?: string;
  };
  project?: PredatorProject;
}

export interface PredatorDesktopApi {
  openProjectDialog: () => Promise<{ project?: PredatorProject; canceled?: boolean }>;
  saveProjectDialog: (project: PredatorProject) => Promise<{ filePath?: string; name?: string; canceled?: boolean }>;
  readProjectDirect: (filePath: string) => Promise<{ project: PredatorProject }>;
  writeProjectDirect: (filePath: string, project: PredatorProject) => Promise<{ filePath: string }>;
  readImageAsDataUrl: (filePath: string) => Promise<{ dataUrl: string; sha256?: string; mimeType?: string; name?: string }>;
  readTextFileDirect?: (filePath: string) => Promise<{ content: string; name: string }>;
  readFontAsDataUrl?: (filePath: string) => Promise<{ dataUrl: string; family: string }>;
  analyzeAudioFile?: (filePath: string) => Promise<{ durationSec: number; waveformPeaks: number[] }>;
  saveApiKey: (apiKey: string) => Promise<{ ok: boolean }>;
  hasSavedApiKey: () => Promise<{ hasKey: boolean }>;
  generateAiImage: (args: {
    apiKey?: string;
    model?: string;
    prompt: string;
    referenceImageDataUrl?: string;
  }) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
  savePixelLabKey?: (apiKey: string) => Promise<{ ok: boolean }>;
  hasPixelLabKey?: () => Promise<{ hasKey: boolean }>;
  callPixelLabApi?: (args: {
    endpoint: string;
    body: Record<string, any>;
    apiKey?: string;
  }) => Promise<{ ok: boolean; data?: any; error?: string }>;
  writeAutosave: (project: PredatorProject) => Promise<{ ok: boolean }>;
  checkCrashRecovery: () => Promise<CrashRecoveryInfo>;
  dismissCrashRecovery: () => Promise<{ ok: boolean }>;
  setDirtyState: (isDirty: boolean) => void;
  exportFilesDialog: (
    folderHint: string,
    files: Array<{ filename: string; content?: string; base64DataUrl?: string }>
  ) => Promise<{ savedDir?: string; canceled?: boolean }>;
  writeMultipleFilesDirect: (
    outputDir: string,
    files: Array<{ filename: string; content?: string; base64DataUrl?: string }>
  ) => Promise<{ outputDir: string; files: string[] }>;
  saveSingleExport: (
    defaultFilename: string,
    payload: ExportFilePayload
  ) => Promise<{ filePath?: string; canceled?: boolean }>;
  writeExportDirect: (filePath: string, payload: ExportFilePayload) => Promise<{ filePath: string }>;
  writeUnityBundleDirect: (
    outputDir: string,
    baseName: string,
    bundle: { uxml: string; uss: string; uguiJson: string; previewDataUrl: string; extraFiles?: Array<{ filename: string; content?: string; base64DataUrl?: string }> }
  ) => Promise<{ outputDir: string; files: string[] }>;
  exportSvgToPdf: (
    targetPathOrDefaultName: string,
    svgContent: string,
    width: number,
    height: number,
    directPath?: boolean
  ) => Promise<{ filePath?: string; canceled?: boolean }>;
  encodeVideoWithFfmpeg?: (args: {
    framesDir?: string;
    frameBase64List?: string[];
    fps: number;
    format: 'mp4' | 'webm' | 'gif';
    outputPath: string;
    crf?: number;
    audioBitrate?: string;
    audioTracks?: Array<{ filePath: string; startSec: number; volume: number; fadeInSec?: number; fadeOutSec?: number; durationSec?: number }>;
  }) => Promise<{ filePath: string; format: string; encodeDurationMs?: number; fileSizeBytes?: number }>;
  extractVideoFramesWithFfmpeg?: (args: {
    videoPath: string;
    fps?: number;
    maxFrames?: number;
    startSec?: number;
    durationSec?: number;
  }) => Promise<{ frameDataUrls: string[]; fps: number; extractedCount: number }>;
  getMcpServerInfo: () => Promise<{ mcpEntryPath: string; port: number }>;
  installMcpConfig: (target: 'antigravity' | 'claude') => Promise<{ ok: boolean; configPath?: string; error?: string }>;
  onBridgeRequest: (cb: (req: BridgeRequest) => void) => () => void;
  sendBridgeResponse: (res: BridgeResponse) => void;
  notifyRendererReady?: () => void;
  onMcpClientsChanged: (cb: (count: number) => void) => () => void;
}

declare global {
  interface Window {
    predatorDesktop?: PredatorDesktopApi;
  }
}
