import { PredatorProject, SceneNode, StoryTimeline } from '@shared/types/scene';
import { renderNodeToCanvas } from './rasterExporter';

export interface SpriteSheetAtlasPage {
  pageIndex: number;
  filename: string;
  base64DataUrl: string;
  columns: number;
  rows: number;
  atlasWidth: number;
  atlasHeight: number;
}

export interface SpriteSheetBundle {
  spriteSheetPngDataUrl: string;
  atlasPages: SpriteSheetAtlasPage[];
  unityCutsceneJson: string;
  framePngs: Array<{ filename: string; base64DataUrl: string }>;
}

const MAX_GPU_ATLAS_DIM = 4096;

export function buildUnityCutsceneManifest(
  stageNode: SceneNode,
  timeline: StoryTimeline,
  cols: number,
  rows: number,
  frameW: number,
  frameH: number,
  maxFramesPerAtlas = cols * rows
): string {
  const framesMeta = Array.from({ length: timeline.totalFrames }, (_, f) => {
    const atlasPage = Math.floor(f / Math.max(1, maxFramesPerAtlas));
    const localIdx = f % Math.max(1, maxFramesPerAtlas);
    const c = localIdx % cols;
    const r = Math.floor(localIdx / cols);
    return {
      frameIndex: f,
      atlasPage,
      x: c * frameW,
      y: r * frameH,
      width: frameW,
      height: frameH,
    };
  });

  const totalPages = Math.max(1, Math.ceil(timeline.totalFrames / Math.max(1, maxFramesPerAtlas)));

  return JSON.stringify(
    {
      generator: 'PredatorPaint v3.0 Story & Cutscene Exporter',
      unityMcpReady: true,
      stageName: stageNode.name,
      fps: timeline.fps,
      loop: timeline.loop,
      totalFrames: timeline.totalFrames,
      spriteSheet: {
        columns: cols,
        rows,
        frameWidth: frameW,
        frameHeight: frameH,
        atlasWidth: cols * frameW,
        atlasHeight: rows * frameH,
        totalAtlasPages: totalPages,
        maxTextureSize: MAX_GPU_ATLAS_DIM,
        frames: framesMeta,
      },
      cameraKeyframes: timeline.cameraKeyframes,
      audioTracks: timeline.audioTracks ?? [],
      shots: timeline.shots,
    },
    null,
    2
  );
}

/**
 * Renders all frames via the unified Canvas2D draw-list engine and automatically splits
 * Sprite Sheet Atlases into multiple pages whenever GPU texture limits (4096x4096) would be exceeded!
 */
export async function exportTimelineToSpriteSheetBundle(
  stageNode: SceneNode,
  project: PredatorProject,
  timeline: StoryTimeline,
  scale = 0.5,
  includeSubtitles = false,
  bakeCamera = true
): Promise<SpriteSheetBundle> {
  const total = Math.max(1, timeline.totalFrames);
  const fw = Math.max(16, Math.round(stageNode.width * scale));
  const fh = Math.max(16, Math.round(stageNode.height * scale));

  const maxCols = Math.max(1, Math.min(8, Math.floor(MAX_GPU_ATLAS_DIM / fw)));
  const maxRows = Math.max(1, Math.floor(MAX_GPU_ATLAS_DIM / fh));
  const cols = Math.min(maxCols, total);
  const framesPerPage = Math.max(1, cols * maxRows);
  const pageCount = Math.ceil(total / framesPerPage);

  const framePngs: Array<{ filename: string; base64DataUrl: string }> = [];
  const renderedFrames: HTMLCanvasElement[] = [];

  for (let f = 0; f < total; f++) {
    const singleCanvas = await renderNodeToCanvas(stageNode, project, scale, undefined, {
      animationFrame: f,
      bakeCamera,
      includeSubtitles,
    });
    renderedFrames.push(singleCanvas);
    framePngs.push({
      filename: `frame_${String(f).padStart(4, '0')}.png`,
      base64DataUrl: singleCanvas.toDataURL('image/png'),
    });
  }

  const atlasPages: SpriteSheetAtlasPage[] = [];
  for (let p = 0; p < pageCount; p++) {
    const startF = p * framesPerPage;
    const countOnPage = Math.min(framesPerPage, total - startF);
    const rowsOnPage = Math.max(1, Math.ceil(countOnPage / cols));

    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = cols * fw;
    atlasCanvas.height = rowsOnPage * fh;
    const actx = atlasCanvas.getContext('2d')!;

    for (let i = 0; i < countOnPage; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      actx.drawImage(renderedFrames[startF + i], col * fw, row * fh, fw, fh);
    }

    atlasPages.push({
      pageIndex: p,
      filename: pageCount === 1 ? 'spritesheet.png' : `spritesheet_page_${p}.png`,
      base64DataUrl: atlasCanvas.toDataURL('image/png'),
      columns: cols,
      rows: rowsOnPage,
      atlasWidth: atlasCanvas.width,
      atlasHeight: atlasCanvas.height,
    });
  }

  const rowsFirstPage = atlasPages[0]?.rows ?? 1;
  const unityCutsceneJson = buildUnityCutsceneManifest(
    stageNode,
    timeline,
    cols,
    rowsFirstPage,
    fw,
    fh,
    framesPerPage
  );

  return {
    spriteSheetPngDataUrl: atlasPages[0].base64DataUrl,
    atlasPages,
    unityCutsceneJson,
    framePngs,
  };
}

export async function exportTimelineToWebmDataUrl(
  stageNode: SceneNode,
  project: PredatorProject,
  timeline: StoryTimeline,
  scale = 1
): Promise<string> {
  const fw = Math.max(64, Math.round(stageNode.width * scale));
  const fh = Math.max(64, Math.round(stageNode.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = fw;
  canvas.height = fh;
  const ctx = canvas.getContext('2d')!;

  const preloaded: HTMLCanvasElement[] = [];
  for (let f = 0; f < timeline.totalFrames; f++) {
    preloaded.push(
      await renderNodeToCanvas(stageNode, project, scale, undefined, {
        animationFrame: f,
        bakeCamera: true,
        includeSubtitles: true,
      })
    );
  }

  const stream = canvas.captureStream(timeline.fps);
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<string>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    };
  });

  recorder.start();
  const frameDuration = Math.max(30, Math.round(1000 / Math.max(1, timeline.fps)));
  for (const frameCanvas of preloaded) {
    ctx.clearRect(0, 0, fw, fh);
    ctx.drawImage(frameCanvas, 0, 0, fw, fh);
    await new Promise((r) => setTimeout(r, frameDuration));
  }
  recorder.stop();
  return donePromise;
}
