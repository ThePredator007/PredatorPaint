import fs from 'node:fs/promises';

export interface AnalyzedAudioInfo {
  durationSec: number;
  waveformPeaks: number[];
}

/**
 * Parses PCM WAV headers & samples to extract exact duration and 64 normalized waveform peaks (0..1)
 * for timeline visualization. Falls back gracefully for compressed OGG/MP3 containers.
 */
export async function analyzeAudioFile(filePath: string, bucketCount = 64): Promise<AnalyzedAudioInfo> {
  const buf = await fs.readFile(filePath);
  if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    const channels = Math.max(1, buf.readUInt16LE(22));
    const sampleRate = Math.max(8000, buf.readUInt32LE(24));
    const bitsPerSample = buf.readUInt16LE(34);

    // Find 'data' subchunk
    let offset = 12;
    let dataOffset = 44;
    let dataSize = buf.length - 44;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        dataOffset = offset + 8;
        dataSize = Math.min(chunkSize, buf.length - dataOffset);
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }

    const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
    const frameBytes = bytesPerSample * channels;
    const totalSampleFrames = Math.floor(dataSize / frameBytes);
    const durationSec = totalSampleFrames / sampleRate;

    const peaks: number[] = [];
    const samplesPerBucket = Math.max(1, Math.floor(totalSampleFrames / bucketCount));

    for (let b = 0; b < bucketCount; b++) {
      const startFrame = b * samplesPerBucket;
      const endFrame = Math.min(totalSampleFrames, startFrame + samplesPerBucket);
      let maxAmp = 0;
      const step = Math.max(1, Math.floor((endFrame - startFrame) / 64));

      for (let f = startFrame; f < endFrame; f += step) {
        const pos = dataOffset + f * frameBytes;
        if (pos + bytesPerSample > buf.length) break;
        let amp = 0;
        if (bitsPerSample === 16) {
          amp = Math.abs(buf.readInt16LE(pos)) / 32768;
        } else if (bitsPerSample === 8) {
          amp = Math.abs(buf.readUInt8(pos) - 128) / 128;
        } else if (bitsPerSample === 32) {
          amp = Math.min(1, Math.abs(buf.readFloatLE(pos)));
        }
        if (amp > maxAmp) maxAmp = amp;
      }
      peaks.push(Number(maxAmp.toFixed(3)));
    }

    return { durationSec: Number(durationSec.toFixed(3)), waveformPeaks: peaks };
  }

  // Fallback synthetic envelope for compressed containers (.ogg)
  const approxDuration = Math.max(0.5, buf.length / 16000);
  const fallbackPeaks = Array.from({ length: bucketCount }, (_, i) =>
    Number((0.25 + 0.55 * Math.abs(Math.sin(i * 0.45))).toFixed(2))
  );
  return { durationSec: Number(approxDuration.toFixed(2)), waveformPeaks: fallbackPeaks };
}
