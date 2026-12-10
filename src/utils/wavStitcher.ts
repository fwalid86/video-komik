interface ParsedWav {
  sampleRate: number;
  samples: Int16Array;
}

function parseMono16Wav(buffer: ArrayBuffer): ParsedWav | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);

  const readAscii = (offset: number, len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(view.getUint8(offset + i));
    }
    return out;
  };

  if (readAscii(0, 4) !== 'RIFF' || readAscii(8, 4) !== 'WAVE') {
    return null;
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= buffer.byteLength) {
      numChannels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buffer.byteLength - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || numChannels < 1) {
    return null;
  }

  const totalFrames = Math.floor(dataSize / (2 * numChannels));
  const mono = new Int16Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let acc = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      acc += view.getInt16(dataOffset + (i * numChannels + ch) * 2, true);
    }
    mono[i] = Math.round(acc / numChannels);
  }

  return { sampleRate, samples: mono };
}

/**
 * Stitches multiple cached WAV clips into a single continuous WAV file
 * with natural silence pauses between comic lines.
 */
export function stitchWavClips(
  segments: Array<{ buffer: ArrayBuffer; pauseAfterMs: number }>
): ArrayBuffer | null {
  const parsedSegments: Array<{ samples: Int16Array; sampleRate: number; pauseAfterMs: number }> = [];

  for (const seg of segments) {
    const parsed = parseMono16Wav(seg.buffer);
    if (parsed && parsed.samples.length > 0) {
      parsedSegments.push({
        samples: parsed.samples,
        sampleRate: parsed.sampleRate,
        pauseAfterMs: seg.pauseAfterMs,
      });
    }
  }

  if (parsedSegments.length === 0) return null;

  const targetRate = parsedSegments[0].sampleRate;
  let totalSamples = 0;
  for (const seg of parsedSegments) {
    const pauseSamples = Math.round((Math.max(250, seg.pauseAfterMs) / 1000) * targetRate);
    totalSamples += seg.samples.length + pauseSamples;
  }

  const out = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(out);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  const dataBytes = totalSamples * 2;
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let writeIdx = 0;
  for (const seg of parsedSegments) {
    for (let i = 0; i < seg.samples.length; i++) {
      view.setInt16(44 + writeIdx * 2, seg.samples[i], true);
      writeIdx++;
    }
    const pauseSamples = Math.round((Math.max(250, seg.pauseAfterMs) / 1000) * targetRate);
    writeIdx += pauseSamples;
  }

  return out;
}
