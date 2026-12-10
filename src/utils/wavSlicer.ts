export interface ParsedMonoWav {
  sampleRate: number;
  samples: Int16Array;
  durationSec: number;
}

export interface DetectedAudioChunk {
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export function parseMonoWavClient(wavBuffer: ArrayBuffer): ParsedMonoWav {
  const view = new DataView(wavBuffer);
  if (wavBuffer.byteLength < 44) {
    throw new Error('Format audio WAV tidak valid.');
  }

  const readAscii = (offset: number, len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(view.getUint8(offset + i));
    }
    return out;
  };

  if (readAscii(0, 4) !== 'RIFF' || readAscii(8, 4) !== 'WAVE') {
    throw new Error('Header WAV tidak valid.');
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= wavBuffer.byteLength) {
    const chunkId = readAscii(offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= wavBuffer.byteLength) {
      numChannels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, wavBuffer.byteLength - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || sampleRate <= 0) {
    throw new Error('Data audio PCM 16-bit tidak ditemukan.');
  }

  const totalFrames = Math.floor(dataSize / (2 * numChannels));
  const samples = new Int16Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let acc = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      acc += view.getInt16(dataOffset + (i * numChannels + ch) * 2, true);
    }
    samples[i] = Math.round(acc / numChannels);
  }

  return {
    sampleRate,
    samples,
    durationSec: totalFrames / sampleRate,
  };
}

export function sliceMonoWavClient(
  wavBuffer: ArrayBuffer,
  startSec: number,
  endSec: number
): ArrayBuffer {
  const { sampleRate, samples } = parseMonoWavClient(wavBuffer);
  const startSample = Math.max(
    0,
    Math.min(samples.length - 1, Math.floor(startSec * sampleRate))
  );
  const endSample = Math.max(
    startSample + Math.floor(sampleRate * 0.12),
    Math.min(samples.length, Math.floor(endSec * sampleRate))
  );
  const count = Math.max(0, endSample - startSample);
  const dataBytes = count * 2;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const fadeSamples = Math.min(
    Math.floor(sampleRate * 0.012),
    Math.floor(count / 4)
  );
  for (let i = 0; i < count; i++) {
    let val = samples[startSample + i];
    if (fadeSamples > 0) {
      if (i < fadeSamples) {
        val = Math.round(val * (i / fadeSamples));
      } else if (i >= count - fadeSamples) {
        val = Math.round(val * ((count - 1 - i) / fadeSamples));
      }
    }
    view.setInt16(44 + i * 2, val, true);
  }

  return out;
}

export function computeWavLeadInMsClient(wavBuffer: ArrayBuffer): number {
  try {
    const { sampleRate, samples } = parseMonoWavClient(wavBuffer);
    const winFrames = Math.max(1, Math.floor(sampleRate * 0.015));
    const maxScan = Math.min(samples.length, Math.floor(sampleRate * 1.2));
    for (let f = 0; f + winFrames <= maxScan; f += winFrames) {
      let sumSq = 0;
      for (let i = 0; i < winFrames; i++) {
        const s = samples[f + i] / 32768;
        sumSq += s * s;
      }
      if (Math.sqrt(sumSq / winFrames) >= 0.018) {
        return Math.max(0, Math.round((f / sampleRate) * 1000));
      }
    }
  } catch {
    return 0;
  }
  return 0;
}

export function computeWaveformPeaks(
  wavBuffer: ArrayBuffer,
  barCount = 220
): number[] {
  try {
    const { samples } = parseMonoWavClient(wavBuffer);
    if (samples.length === 0) return new Array(barCount).fill(0.05);
    const peaks = new Array<number>(barCount).fill(0);
    const step = samples.length / barCount;
    let maxPeak = 0.01;

    for (let b = 0; b < barCount; b++) {
      const start = Math.floor(b * step);
      const end = Math.min(samples.length, Math.ceil((b + 1) * step));
      let peak = 0;
      const stride = Math.max(1, Math.floor((end - start) / 48));
      for (let i = start; i < end; i += stride) {
        const v = Math.abs(samples[i]) / 32768;
        if (v > peak) peak = v;
      }
      peaks[b] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }

    return peaks.map((p) => Math.max(0.04, Math.min(1, p / maxPeak)));
  } catch {
    return new Array(barCount).fill(0.08);
  }
}

/**
 * Detects natural speech phrase chunks separated by silence valleys so users
 * can quickly audition and assign chunks per comic panel card.
 */
export function detectAcousticChunksClient(
  wavBuffer: ArrayBuffer
): DetectedAudioChunk[] {
  try {
    const { sampleRate, samples, durationSec } = parseMonoWavClient(wavBuffer);
    const winSec = 0.02;
    const winSamples = Math.max(1, Math.floor(sampleRate * winSec));
    const numFrames = Math.floor(samples.length / winSamples);
    if (numFrames < 10) {
      return [
        { index: 0, startSec: 0, endSec: durationSec, durationSec },
      ];
    }

    const frameRms = new Float64Array(numFrames);
    const activeRms: number[] = [];
    for (let f = 0; f < numFrames; f++) {
      let sumSq = 0;
      const base = f * winSamples;
      for (let j = 0; j < winSamples; j++) {
        const s = samples[base + j] / 32768;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / winSamples);
      frameRms[f] = rms;
      if (rms >= 0.015) activeRms.push(rms);
    }

    activeRms.sort((a, b) => a - b);
    const medianActive =
      activeRms.length > 0 ? activeRms[Math.floor(activeRms.length * 0.5)] : 0.1;
    const threshold = Math.max(0.007, Math.min(0.016, medianActive * 0.09));

    const isSilent = new Uint8Array(numFrames);
    for (let f = 0; f < numFrames; f++) {
      isSilent[f] = frameRms[f] < threshold ? 1 : 0;
    }

    const gapMids: number[] = [];
    let inSil = false;
    let silStart = 0;
    for (let f = 0; f < numFrames; f++) {
      if (isSilent[f]) {
        if (!inSil) {
          inSil = true;
          silStart = f;
        }
      } else if (inSil) {
        const dur = (f - silStart) * winSec;
        const midSec = ((silStart + f) * 0.5) * winSec;
        if (dur >= 0.22 && midSec > 0.35 && midSec < durationSec - 0.35) {
          gapMids.push(midSec);
        }
        inSil = false;
      }
    }

    let firstActive = 0;
    while (firstActive < numFrames && isSilent[firstActive]) firstActive++;
    let lastActive = numFrames - 1;
    while (lastActive > firstActive && isSilent[lastActive]) lastActive--;

    const startBound = Math.max(0, firstActive * winSec - 0.06);
    const endBound = Math.min(durationSec, (lastActive + 1) * winSec + 0.08);
    const bounds = [startBound, ...gapMids, endBound];

    const chunks: DetectedAudioChunk[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const s = Number(bounds[i].toFixed(2));
      const e = Number(bounds[i + 1].toFixed(2));
      if (e - s < 0.25) continue;
      chunks.push({
        index: chunks.length,
        startSec: s,
        endSec: e,
        durationSec: Number((e - s).toFixed(2)),
      });
    }

    return chunks.length > 0
      ? chunks
      : [{ index: 0, startSec: 0, endSec: durationSec, durationSec }];
  } catch {
    return [{ index: 0, startSec: 0, endSec: 1, durationSec: 1 }];
  }
}
