import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStaticPath from 'ffmpeg-static';

export interface AudioMixSpec {
  filePath: string;
  startSec: number;
  volume: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  durationSec?: number;
}

export interface EncodeVideoOptions {
  framesDir: string;
  framePattern?: string; // default 'frame_%04d.png'
  fps: number;
  format: 'mp4' | 'webm' | 'gif';
  outputPath: string;
  crf?: number;
  audioBitrate?: string;
  audioTracks?: AudioMixSpec[];
}

export function resolveFfmpegBinary(): string {
  if (ffmpegStaticPath) {
    return ffmpegStaticPath;
  }
  const fallback = path.resolve(
    __dirname,
    '..',
    'node_modules',
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  );
  return fallback;
}

/**
 * Encodes numbered PNG frames (+ optional multi-track WAV/OGG audio with delay/volume/fade)
 * into frame-accurate H.264 MP4, VP9 Alpha WebM, or palette-optimized GIF via FFmpeg.
 */
export async function encodeFramesToVideo(opts: EncodeVideoOptions): Promise<{
  filePath: string;
  format: string;
  encodeDurationMs: number;
  fileSizeBytes: number;
}> {
  const t0 = Date.now();
  const ffmpegBin = resolveFfmpegBinary();
  const resolvedOut = path.resolve(opts.outputPath);
  await fs.mkdir(path.dirname(resolvedOut), { recursive: true });

  const tmpOut = path.join(
    os.tmpdir(),
    `pp_vid_${process.pid}_${Date.now()}.${opts.format}`
  );

  const inputPattern = path.join(opts.framesDir, opts.framePattern ?? 'frame_%04d.png');
  const args: string[] = [
    '-y',
    '-framerate',
    String(opts.fps),
    '-i',
    inputPattern,
  ];

  const validAudio: AudioMixSpec[] = [];
  if (opts.format !== 'gif' && opts.audioTracks?.length) {
    for (const tr of opts.audioTracks) {
      if (!tr.filePath) continue;
      try {
        await fs.access(tr.filePath);
        validAudio.push(tr);
        args.push('-i', tr.filePath);
      } catch {
        // skip missing audio file gracefully
      }
    }
  }

  const dirEntries = await fs.readdir(opts.framesDir);
  const pngCount = dirEntries.filter((f) => f.toLowerCase().endsWith('.png')).length;
  const videoDurationSec = pngCount > 0 ? pngCount / Math.max(1, opts.fps) : undefined;

  if (opts.format === 'gif') {
    args.push(
      '-vf',
      'split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5',
      '-loop',
      '0',
      tmpOut
    );
  } else if (opts.format === 'webm') {
    // VP9 with alpha channel support (yuva420p)
    const audioBr = opts.audioBitrate ?? '160k';
    if (validAudio.length > 0) {
      args.push(...buildAudioFilterComplex(validAudio, videoDurationSec));
      args.push('-map', '0:v', '-map', '[aout]', '-c:a', 'libopus', '-b:a', audioBr);
      if (!videoDurationSec) args.push('-shortest');
    }
    args.push(
      '-c:v',
      'libvpx-vp9',
      '-pix_fmt',
      'yuva420p',
      '-auto-alt-ref',
      '0',
      '-b:v',
      '0',
      '-crf',
      String(opts.crf ?? 28),
      ...(videoDurationSec ? ['-t', videoDurationSec.toFixed(4)] : []),
      tmpOut
    );
  } else {
    // H.264 MP4 (ensure even dimensions via pad filter so yuv420p never fails on odd-sized frames!)
    const vf = 'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv';
    const audioBr = opts.audioBitrate ?? '192k';
    if (validAudio.length > 0) {
      const audioFilter = buildAudioFilterComplexString(validAudio, videoDurationSec);
      args.push(
        '-filter_complex',
        `[0:v]${vf}[vout];${audioFilter}`,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:a',
        'aac',
        '-b:a',
        audioBr
      );
      if (!videoDurationSec) args.push('-shortest');
    } else {
      args.push('-vf', vf);
    }
    args.push(
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'veryfast',
      '-crf',
      String(opts.crf ?? 18),
      // Without these marks HD players guess the color matrix and shift reds and oranges.
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-movflags',
      '+faststart',
      ...(videoDurationSec ? ['-t', videoDurationSec.toFixed(4)] : []),
      tmpOut
    );
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderrLog = '';
    child.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString();
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${stderrLog.slice(-500)}`));
    });
  });

  // Move atomically into target output path
  await fs.copyFile(tmpOut, resolvedOut);
  await fs.unlink(tmpOut).catch(() => {});
  const stat = await fs.stat(resolvedOut);
  return {
    filePath: resolvedOut,
    format: opts.format,
    encodeDurationMs: Date.now() - t0,
    fileSizeBytes: stat.size,
  };
}

function buildAudioFilterComplexString(tracks: AudioMixSpec[], videoDurationSec?: number): string {
  const chains: string[] = [];
  const mixLabels: string[] = [];

  tracks.forEach((tr, idx) => {
    const inputIdx = idx + 1;
    const delayMs = Math.max(0, Math.round(tr.startSec * 1000));
    const filters: string[] = [`volume=${Number((tr.volume ?? 1).toFixed(3))}`];
    if (tr.fadeInSec && tr.fadeInSec > 0) {
      filters.push(`afade=t=in:st=0:d=${tr.fadeInSec.toFixed(2)}`);
    }
    if (tr.fadeOutSec && tr.fadeOutSec > 0 && tr.durationSec && tr.durationSec > tr.fadeOutSec) {
      filters.push(`afade=t=out:st=${(tr.durationSec - tr.fadeOutSec).toFixed(2)}:d=${tr.fadeOutSec.toFixed(2)}`);
    }
    if (delayMs > 0) {
      filters.push(`adelay=${delayMs}|${delayMs}`);
    }
    const lbl = `[a${idx}]`;
    chains.push(`[${inputIdx}:a]${filters.join(',')}${lbl}`);
    mixLabels.push(lbl);
  });

  const padTrim =
    videoDurationSec && videoDurationSec > 0
      ? `,apad,atrim=0:${videoDurationSec.toFixed(4)}`
      : '';

  if (tracks.length === 1) {
    return chains[0].replace('[a0]', `${padTrim}[aout]`);
  }
  return `${chains.join(';')};${mixLabels.join('')}amix=inputs=${tracks.length}:dropout_transition=0:normalize=0,alimiter=limit=0.95:level=disabled${padTrim}[aout]`;
}

function buildAudioFilterComplex(tracks: AudioMixSpec[], videoDurationSec?: number): string[] {
  return ['-filter_complex', buildAudioFilterComplexString(tracks, videoDurationSec)];
}

/**
 * Extracts PNG frames from any `.mp4`, `.webm`, `.mov`, or `.gif` video (e.g. Blender 3D renders,
 * Mixamo exports, or AI videos) at the requested FPS using bundled `ffmpeg-static`.
 */
export async function extractVideoFramesWithFfmpeg(
  videoPath: string,
  opts: {
    fps?: number;
    maxFrames?: number;
    startSec?: number;
    durationSec?: number;
  } = {}
): Promise<{ frameDataUrls: string[]; fps: number; extractedCount: number }> {
  const ffmpegBin = resolveFfmpegBinary();
  const fps = Math.max(1, Math.min(60, Number(opts.fps ?? 16)));
  const maxFrames = Math.max(1, Math.min(120, Math.round(Number(opts.maxFrames ?? 24))));
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pp-extract-'));

  try {
    const args: string[] = ['-y'];
    if (opts.startSec && opts.startSec > 0) {
      args.push('-ss', String(opts.startSec));
    }
    args.push('-i', path.resolve(videoPath));
    if (opts.durationSec && opts.durationSec > 0) {
      args.push('-t', String(opts.durationSec));
    }
    args.push('-vf', `fps=${fps}`, '-vframes', String(maxFrames), path.join(tmpDir, 'frame_%04d.png'));

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (c) => {
        stderr += c.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg frame extract failed (${code}): ${stderr.slice(-400)}`));
      });
    });

    const entries = (await fs.readdir(tmpDir)).filter((f) => f.endsWith('.png')).sort();
    const frameDataUrls: string[] = [];
    for (const fname of entries) {
      const buf = await fs.readFile(path.join(tmpDir, fname));
      frameDataUrls.push(`data:image/png;base64,${buf.toString('base64')}`);
    }
    return { frameDataUrls, fps, extractedCount: frameDataUrls.length };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
