import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Dedicated module-scope TTS client using v1beta as required by Gemini 3.8 TTS
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Use gemini-3.8-flash-lite-tts by default for higher throughput & lower latency
const PRIMARY_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const ALLOWED_VOICES = new Set([
  'Puck',
  'Fenrir',
  'Charon',
  'Orus',
  'Kore',
  'Aoede',
  'Leda',
  'Zephyr',
]);

interface CachedTtsEntry {
  audioBase64: string;
  mimeType: string;
  leadInMs: number;
}

interface BatchLineInput {
  id: string;
  text: string;
  mood: string;
}

interface PauseCluster {
  startSec: number;
  endSec: number;
  totalSilenceSec: number;
}

const ttsMemoryCache = new Map<string, CachedTtsEntry>();
const inflightServerJobs = new Map<string, Promise<CachedTtsEntry>>();
const inflightBatchJobs = new Map<string, Promise<Record<string, CachedTtsEntry>>>();
const MAX_CACHE_ENTRIES = 200;
const DISK_CACHE_DIR = path.join(os.tmpdir(), 'raka-nadia-tts-cache');

try {
  fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
} catch {
  // Ignore if tmpdir creation fails; memory cache still works
}

let quotaBlockedUntilMs = 0;
let quotaBlockReason = '';

function getCacheKey(
  speaker: string,
  mood: string,
  voiceName: string,
  text: string
): string {
  return `${PRIMARY_TTS_MODEL}|${speaker}|${mood}|${voiceName}|${text}`;
}

function getDiskCachePath(cacheKey: string): string {
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex');
  return path.join(DISK_CACHE_DIR, `${hash}.json`);
}

function readCachedEntry(cacheKey: string): CachedTtsEntry | null {
  const mem = ttsMemoryCache.get(cacheKey);
  if (mem) return mem;

  try {
    const filePath = getDiskCachePath(cacheKey);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as CachedTtsEntry;
      if (parsed && typeof parsed.audioBase64 === 'string') {
        ttsMemoryCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt disk cache file
  }
  return null;
}

function writeCachedEntry(cacheKey: string, value: CachedTtsEntry) {
  if (ttsMemoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = ttsMemoryCache.keys().next().value;
    if (oldestKey) ttsMemoryCache.delete(oldestKey);
  }
  ttsMemoryCache.set(cacheKey, value);

  try {
    fs.writeFileSync(getDiskCachePath(cacheKey), JSON.stringify(value), 'utf8');
  } catch {
    // Non-fatal
  }
}

function buildActingStyle(speaker: 'raka' | 'nadia', mood: string): string {
  if (speaker === 'raka') {
    switch (mood) {
      case 'panic':
        return 'Expressive young Indonesian male university student in comedic panic, urgent fast pacing, lively emotional rise and fall, theatrical human acting';
      case 'dramatic':
        return 'Over-the-top dramatic young Indonesian male college student, soap-opera theatrical emphasis, animated and expressive conversational tone';
      case 'scared':
        return 'Nervous trembling young Indonesian male student speaking anxiously in spooky suspense, hushed tense breathy delivery, genuine startled emotion';
      case 'sheepish':
        return 'Awkward embarrassed young Indonesian male student speaking shyly and apologetically with hesitant comedic timing';
      default:
        return 'Natural, lively, expressive young Indonesian male university student speaking casually in a campus comedy dialogue';
    }
  }

  switch (mood) {
    case 'deadpan':
      return 'Calm, composed young Indonesian female university student delivering dry deadpan sarcasm, unimpressed steady pacing, sharp witty timing';
    case 'smirk':
      return 'Confident, playfully smug young Indonesian female student speaking with amused teasing warmth and crisp comedic punchline delivery';
    case 'exasperated':
      return 'Patiently tired and exasperated young Indonesian female student speaking calmly with dry humor and subtle sighing tone';
    default:
      return 'Natural, articulate, warm young Indonesian female university student speaking calmly and clearly in a comedy dialogue';
  }
}

function buildBatchActingStyle(speaker: 'raka' | 'nadia'): string {
  if (speaker === 'raka') {
    return 'Expressive young Indonesian male university student performing comedy dialogue lines with vivid panic, soap-opera drama, nervous suspense, and sheepish humor according to each line punctuation. Leave a clear 1.5-second silent pause between each separate paragraph.';
  }
  return 'Calm, witty young Indonesian female university student performing comedy dialogue lines with composed deadpan sarcasm, confident smug punchlines, and exasperated dry humor according to each line punctuation. Leave a clear 1.5-second silent pause between each separate paragraph.';
}

function parsePcmWav(wavBuffer: Buffer): {
  sampleRate: number;
  samples: Int16Array;
} {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new Error('Format WAV dari TTS tidak valid.');
  }

  let sampleRate = 24000;
  let bitsPerSample = 16;
  let numChannels = 1;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= wavBuffer.length) {
      numChannels = wavBuffer.readUInt16LE(bodyStart + 2);
      sampleRate = wavBuffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = wavBuffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, wavBuffer.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16) {
    throw new Error('Chunk audio PCM 16-bit tidak ditemukan.');
  }

  const totalFrames = Math.floor(dataSize / (2 * numChannels));
  const mono = new Int16Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let acc = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      acc += wavBuffer.readInt16LE(dataOffset + (i * numChannels + ch) * 2);
    }
    mono[i] = Math.round(acc / numChannels);
  }

  return { sampleRate, samples: mono };
}

function encodeMonoWav(samples: Int16Array, sampleRate: number, startIdx: number, endIdx: number): Buffer {
  const start = Math.max(0, Math.min(samples.length, startIdx));
  const end = Math.max(start, Math.min(samples.length, endIdx));
  const count = end - start;
  const dataBytes = count * 2;
  const out = Buffer.allocUnsafe(44 + dataBytes);

  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // Mono
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataBytes, 40);

  const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), Math.floor(count / 4));
  for (let i = 0; i < count; i++) {
    let val = samples[start + i];
    if (fadeSamples > 0) {
      if (i < fadeSamples) {
        val = Math.round(val * (i / fadeSamples));
      } else if (i >= count - fadeSamples) {
        val = Math.round(val * ((count - 1 - i) / fadeSamples));
      }
    }
    out.writeInt16LE(val, 44 + i * 2);
  }

  return out;
}

function estimateLineSpeechWeight(text: string): number {
  const cleanChars = Math.max(6, text.replace(/[^\p{L}\p{N}]/gu, '').length);
  const commas = (text.match(/[,;:—-]/g) || []).length;
  const sentences = (text.match(/[.!?…]+/g) || []).length;
  return cleanChars + commas * 3.5 + sentences * 6;
}

function splitBatchWavIntoClips(wavBuffer: Buffer, lines: BatchLineInput[]): Buffer[] {
  const { sampleRate, samples } = parsePcmWav(wavBuffer);
  const totalSec = samples.length / sampleRate;
  const count = lines.length;

  if (count <= 1) {
    return [wavBuffer];
  }

  const winSec = 0.02;
  const winSamples = Math.max(1, Math.floor(sampleRate * winSec));
  const numFrames = Math.floor(samples.length / winSamples);
  if (numFrames < count * 4) {
    return lines.map((_, i) => {
      const s = Math.floor((i / count) * samples.length);
      const e = Math.floor(((i + 1) / count) * samples.length);
      return encodeMonoWav(samples, sampleRate, s, e);
    });
  }

  const isSilent = new Uint8Array(numFrames);
  const activePrefix = new Float64Array(numFrames + 1);

  for (let f = 0; f < numFrames; f++) {
    let sumSq = 0;
    const base = f * winSamples;
    for (let j = 0; j < winSamples; j++) {
      const s = samples[base + j] / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / winSamples);
    const silent = rms < 0.013 ? 1 : 0;
    isSilent[f] = silent;
    activePrefix[f + 1] = activePrefix[f] + (silent ? 0 : winSec);
  }

  const rawSilences: PauseCluster[] = [];
  let inSil = false;
  let silStartFrame = 0;
  for (let f = 0; f < numFrames; f++) {
    if (isSilent[f]) {
      if (!inSil) {
        inSil = true;
        silStartFrame = f;
      }
    } else if (inSil) {
      const dur = (f - silStartFrame) * winSec;
      if (dur >= 0.12) {
        rawSilences.push({
          startSec: silStartFrame * winSec,
          endSec: f * winSec,
          totalSilenceSec: dur,
        });
      }
      inSil = false;
    }
  }
  if (inSil) {
    const dur = (numFrames - silStartFrame) * winSec;
    if (dur >= 0.12) {
      rawSilences.push({
        startSec: silStartFrame * winSec,
        endSec: numFrames * winSec,
        totalSilenceSec: dur,
      });
    }
  }

  // Merge silence clusters separated only by tiny breath/click artifacts (< 0.36s)
  const pauses: PauseCluster[] = [];
  for (const sil of rawSilences) {
    const prev = pauses[pauses.length - 1];
    if (prev && sil.startSec - prev.endSec < 0.36) {
      prev.endSec = sil.endSec;
      prev.totalSilenceSec += sil.totalSilenceSec;
    } else {
      pauses.push({ ...sil });
    }
  }

  let firstActiveFrame = 0;
  while (firstActiveFrame < numFrames && isSilent[firstActiveFrame]) firstActiveFrame++;
  let lastActiveFrame = numFrames - 1;
  while (lastActiveFrame > firstActiveFrame && isSilent[lastActiveFrame]) lastActiveFrame--;

  const audioStartSec = Math.max(0, firstActiveFrame * winSec - 0.06);
  const audioEndSec = Math.min(totalSec, (lastActiveFrame + 1) * winSec + 0.08);

  const candidates = pauses.filter(
    (p) => p.startSec > audioStartSec + 0.35 && p.endSec < audioEndSec - 0.35
  );

  const weights = lines.map((l) => estimateLineSpeechWeight(l.text));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const activeBetween = (sSec: number, eSec: number): number => {
    const sf = Math.max(0, Math.min(numFrames, Math.round(sSec / winSec)));
    const ef = Math.max(sf, Math.min(numFrames, Math.round(eSec / winSec)));
    return Math.max(0.05, activePrefix[ef] - activePrefix[sf]);
  };
  const totalActiveSpeech = activeBetween(audioStartSec, audioEndSec);

  const neededCuts = count - 1;
  const chosenCuts: PauseCluster[] = [];

  if (candidates.length >= neededCuts) {
    // Dynamic Programming: choose K-1 pause clusters maximizing pause duration & duration-ratio match
    const M = candidates.length;
    const INF = 1e12;
    const dp: number[][] = Array.from({ length: neededCuts }, () =>
      new Array<number>(M).fill(INF)
    );
    const parent: number[][] = Array.from({ length: neededCuts }, () =>
      new Array<number>(M).fill(-1)
    );

    const scoreSegment = (segIdx: number, segStart: number, segEnd: number, pauseSec: number) => {
      const segActive = activeBetween(segStart, segEnd);
      const expectedActive = (weights[segIdx] / totalWeight) * totalActiveSpeech;
      const ratioErr = Math.pow((segActive - expectedActive) / Math.max(0.65, expectedActive), 2);
      const shortPenalty = segActive < 0.45 ? 18 : 0;
      const pauseReward = Math.min(2.6, pauseSec) * 2.4;
      return ratioErr * 8.5 + shortPenalty - pauseReward;
    };

    for (let j = 0; j < M; j++) {
      const cutEnd = Math.min(totalSec, candidates[j].startSec + 0.06);
      dp[0][j] = scoreSegment(0, audioStartSec, cutEnd, candidates[j].totalSilenceSec);
    }

    for (let c = 1; c < neededCuts; c++) {
      for (let j = c; j < M; j++) {
        const cutEnd = Math.min(totalSec, candidates[j].startSec + 0.06);
        for (let p = c - 1; p < j; p++) {
          if (dp[c - 1][p] >= INF / 2) continue;
          const prevStart = Math.max(0, candidates[p].endSec - 0.06);
          if (cutEnd <= prevStart + 0.25) continue;
          const cost =
            dp[c - 1][p] +
            scoreSegment(c, prevStart, cutEnd, candidates[j].totalSilenceSec);
          if (cost < dp[c][j]) {
            dp[c][j] = cost;
            parent[c][j] = p;
          }
        }
      }
    }

    let bestLast = -1;
    let bestTotalCost = INF;
    for (let j = neededCuts - 1; j < M; j++) {
      if (dp[neededCuts - 1][j] >= INF / 2) continue;
      const lastStart = Math.max(0, candidates[j].endSec - 0.06);
      const lastActive = activeBetween(lastStart, audioEndSec);
      const expectedLast = (weights[count - 1] / totalWeight) * totalActiveSpeech;
      const lastCost =
        Math.pow((lastActive - expectedLast) / Math.max(0.65, expectedLast), 2) * 8.5 +
        (lastActive < 0.45 ? 18 : 0);
      const totalCost = dp[neededCuts - 1][j] + lastCost;
      if (totalCost < bestTotalCost) {
        bestTotalCost = totalCost;
        bestLast = j;
      }
    }

    if (bestLast >= 0) {
      const indices = new Array<number>(neededCuts);
      let curr = bestLast;
      for (let c = neededCuts - 1; c >= 0; c--) {
        indices[c] = curr;
        curr = parent[c][curr];
      }
      indices.forEach((idx) => chosenCuts.push(candidates[idx]));
    }
  }

  // Fallback proportional cuts if too few pauses existed in waveform
  if (chosenCuts.length !== neededCuts) {
    chosenCuts.length = 0;
    let accumWeight = 0;
    for (let i = 0; i < neededCuts; i++) {
      accumWeight += weights[i];
      const targetSec = audioStartSec + (accumWeight / totalWeight) * (audioEndSec - audioStartSec);
      chosenCuts.push({
        startSec: targetSec,
        endSec: targetSec,
        totalSilenceSec: 0,
      });
    }
  }

  const buffers: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const startSec =
      i === 0 ? audioStartSec : Math.max(0, chosenCuts[i - 1].endSec - 0.06);
    const endSec =
      i === count - 1
        ? audioEndSec
        : Math.min(totalSec, chosenCuts[i].startSec + 0.06);
    const sSample = Math.floor(startSec * sampleRate);
    const eSample = Math.max(sSample + Math.floor(sampleRate * 0.25), Math.floor(endSec * sampleRate));
    buffers.push(encodeMonoWav(samples, sampleRate, sSample, eSample));
  }

  return buffers;
}

async function generateTtsClip(params: {
  cacheKey: string;
  speaker: 'raka' | 'nadia';
  mood: string;
  voiceName: string;
  text: string;
}): Promise<CachedTtsEntry> {
  const { cacheKey, speaker, mood, voiceName, text } = params;
  const style = buildActingStyle(speaker, mood);

  const response = await ttsAi.models.generateContent({
    model: PRIMARY_TTS_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: {
              style,
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const inlineData =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  const base64Audio = inlineData?.data;

  if (!base64Audio) {
    throw new Error('Model TTS tidak mengembalikan data audio.');
  }

  const entry: CachedTtsEntry = {
    audioBase64: base64Audio,
    mimeType: inlineData?.mimeType || 'audio/wav',
    leadInMs: 0,
  };
  writeCachedEntry(cacheKey, entry);
  return entry;
}

async function generateBatchRoleClips(params: {
  speaker: 'raka' | 'nadia';
  voiceName: string;
  lines: BatchLineInput[];
}): Promise<Record<string, CachedTtsEntry>> {
  const { speaker, voiceName, lines } = params;
  const result: Record<string, CachedTtsEntry> = {};
  const uncached: BatchLineInput[] = [];

  for (const line of lines) {
    const key = getCacheKey(speaker, line.mood, voiceName, line.text);
    const cached = readCachedEntry(key);
    if (cached) {
      result[line.id] = cached;
    } else {
      uncached.push(line);
    }
  }

  if (uncached.length === 0) {
    return result;
  }

  if (uncached.length === 1) {
    const single = uncached[0];
    const key = getCacheKey(speaker, single.mood, voiceName, single.text);
    result[single.id] = await generateTtsClip({
      cacheKey: key,
      speaker,
      mood: single.mood,
      voiceName,
      text: single.text,
    });
    return result;
  }

  const joinedText = uncached.map((l) => l.text).join('\n\n\n');
  const style = buildBatchActingStyle(speaker);

  const response = await ttsAi.models.generateContent({
    model: PRIMARY_TTS_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: joinedText,
            speechMetadata: {
              style,
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const inlineData =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  const base64Audio = inlineData?.data;

  if (!base64Audio) {
    throw new Error('Model TTS batch tidak mengembalikan data audio.');
  }

  const fullWav = Buffer.from(base64Audio, 'base64');
  const splitBuffers = splitBatchWavIntoClips(fullWav, uncached);

  uncached.forEach((line, idx) => {
    const entry: CachedTtsEntry = {
      audioBase64: splitBuffers[idx].toString('base64'),
      mimeType: 'audio/wav',
      leadInMs: 0,
    };
    const key = getCacheKey(speaker, line.mood, voiceName, line.text);
    writeCachedEntry(key, entry);
    result[line.id] = entry;
  });

  return result;
}

function handleTtsErrorResponse(err: unknown, res: express.Response) {
  const message =
    err instanceof Error ? err.message : 'Gagal membuat suara TTS ekspresif.';
  const lower = message.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted')
  ) {
    const isPerMinute =
      lower.includes('per minute') || lower.includes('perminute');
    const cooldownMs = isPerMinute ? 30_000 : 10 * 60_000;
    quotaBlockedUntilMs = Date.now() + cooldownMs;
    quotaBlockReason = isPerMinute
      ? 'Batas permintaan per menit Gemini TTS tercapai. Tunggu 30 detik atau gunakan Suara Browser.'
      : 'Kuota harian gratis Gemini TTS habis untuk hari ini. Gunakan Suara Browser atau coba lagi nanti.';
    console.warn(
      `[/api/tts] Quota limit reached (${isPerMinute ? 'RPM' : 'RPD'}). Cooldown ${cooldownMs / 1000}s.`
    );
    res.status(429).json({
      code: 'QUOTA_EXHAUSTED',
      error: quotaBlockReason,
    });
    return;
  }

  console.error('[/api/tts] Error:', message);

  if (lower.includes('401') || lower.includes('403') || lower.includes('api key')) {
    res.status(403).json({
      code: 'AUTH_ERROR',
      error:
        'Autentikasi Gemini API ditolak. Periksa GEMINI_API_KEY pada Secrets AI Studio.',
    });
    return;
  }

  res.status(500).json({ error: message });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.post('/api/tts', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          code: 'NO_API_KEY',
          error:
            'GEMINI_API_KEY belum dikonfigurasi. Memakai suara browser otomatis.',
        });
        return;
      }

      const body = req.body as {
        text?: unknown;
        speaker?: unknown;
        mood?: unknown;
        voiceName?: unknown;
      };

      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const speaker =
        body.speaker === 'raka' || body.speaker === 'nadia'
          ? body.speaker
          : null;
      const mood = typeof body.mood === 'string' ? body.mood : 'speak';
      const defaultVoice = speaker === 'nadia' ? 'Kore' : 'Puck';
      const voiceName =
        typeof body.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName)
          ? body.voiceName
          : defaultVoice;

      if (!text || !speaker) {
        res.status(400).json({
          error: 'Parameter text dan speaker (raka/nadia) wajib diisi.',
        });
        return;
      }

      if (text.length > 600) {
        res.status(400).json({
          error: 'Teks dialog terlalu panjang (maksimal 600 karakter per baris).',
        });
        return;
      }

      const cacheKey = getCacheKey(speaker, mood, voiceName, text);
      const cached = readCachedEntry(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      if (Date.now() < quotaBlockedUntilMs) {
        res.status(429).json({
          code: 'QUOTA_EXHAUSTED',
          error:
            quotaBlockReason ||
            'Kuota harian/menit Gemini TTS gratis sedang penuh. Beralih sementara ke Suara Browser.',
        });
        return;
      }

      let job = inflightServerJobs.get(cacheKey);
      if (!job) {
        job = generateTtsClip({ cacheKey, speaker, mood, voiceName, text });
        inflightServerJobs.set(cacheKey, job);
      }

      try {
        const entry = await job;
        res.json(entry);
      } finally {
        inflightServerJobs.delete(cacheKey);
      }
    } catch (err) {
      handleTtsErrorResponse(err, res);
    }
  });

  app.post('/api/tts-batch', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          code: 'NO_API_KEY',
          error:
            'GEMINI_API_KEY belum dikonfigurasi. Memakai suara browser otomatis.',
        });
        return;
      }

      const body = req.body as {
        speaker?: unknown;
        voiceName?: unknown;
        lines?: unknown;
      };

      const speaker =
        body.speaker === 'raka' || body.speaker === 'nadia'
          ? body.speaker
          : null;
      const defaultVoice = speaker === 'nadia' ? 'Kore' : 'Puck';
      const voiceName =
        typeof body.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName)
          ? body.voiceName
          : defaultVoice;

      const rawLines = Array.isArray(body.lines) ? body.lines : [];
      const lines: BatchLineInput[] = rawLines
        .map((item) => {
          const obj = item as { id?: unknown; text?: unknown; mood?: unknown };
          return {
            id: typeof obj.id === 'string' ? obj.id : '',
            text: typeof obj.text === 'string' ? obj.text.trim() : '',
            mood: typeof obj.mood === 'string' ? obj.mood : 'speak',
          };
        })
        .filter((item) => item.id.length > 0 && item.text.length > 0);

      if (!speaker || lines.length === 0) {
        res.status(400).json({
          error: 'Parameter speaker dan daftar lines wajib diisi.',
        });
        return;
      }

      // Serve immediately if all lines are already cached without hitting cooldown
      const allCached = lines.every(
        (l) => readCachedEntry(getCacheKey(speaker, l.mood, voiceName, l.text)) !== null
      );
      if (!allCached && Date.now() < quotaBlockedUntilMs) {
        res.status(429).json({
          code: 'QUOTA_EXHAUSTED',
          error:
            quotaBlockReason ||
            'Kuota harian/menit Gemini TTS gratis sedang penuh.',
        });
        return;
      }

      const batchKey = `${speaker}|${voiceName}|${lines.map((l) => `${l.id}:${l.mood}:${l.text}`).join('||')}`;
      let batchJob = inflightBatchJobs.get(batchKey);
      if (!batchJob) {
        batchJob = generateBatchRoleClips({ speaker, voiceName, lines });
        inflightBatchJobs.set(batchKey, batchJob);
      }

      try {
        const clips = await batchJob;
        res.json({ clips });
      } finally {
        inflightBatchJobs.delete(batchKey);
      }
    } catch (err) {
      handleTtsErrorResponse(err, res);
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
