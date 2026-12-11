import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Standard multimodal/text client for text-based audio alignment
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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

// Flagship expressive neural acting model (supports Voice Design & vocal bursts like <breath>, <gasp>, <laugh>)
const PRIMARY_TTS_MODEL = 'gemini-3.8-flash-tts';
const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const ALIGNMENT_MODEL = 'gemini-4-hydrogen';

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

export interface CachedTtsEntry {
  audioBase64: string;
  mimeType: string;
  leadInMs: number;
  modelUsed?: string;
  cachedAt?: number;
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

// Permanent in-memory & disk cache (never evicted, never deleted)
const ttsMemoryCache = new Map<string, CachedTtsEntry>();
const inflightServerJobs = new Map<string, Promise<CachedTtsEntry>>();
const inflightBatchJobs = new Map<string, Promise<Record<string, CachedTtsEntry>>>();
const DISK_CACHE_DIR = path.join(process.cwd(), '.tts-cache');

try {
  fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
} catch {
  // Non-fatal if directory cannot be created
}

let quotaBlockedUntilMs = 0;
let quotaBlockReason = '';

function getCacheKey(
  speaker: string,
  mood: string,
  voiceName: string,
  text: string
): string {
  return `v4-id|${PRIMARY_TTS_MODEL}|${speaker}|${mood}|${voiceName}|${text}`;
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
      if (parsed && typeof parsed.audioBase64 === 'string' && parsed.audioBase64.length > 0) {
        ttsMemoryCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore unreadable cache file
  }
  return null;
}

function writeCachedEntry(cacheKey: string, value: CachedTtsEntry): void {
  // Permanent cache: store in memory and write durably to disk without eviction or deletion
  ttsMemoryCache.set(cacheKey, value);

  try {
    fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
    fs.writeFileSync(getDiskCachePath(cacheKey), JSON.stringify(value), 'utf8');
  } catch {
    // Non-fatal if disk write fails
  }
}

type ActiveServerSpeaker = 'raka' | 'nadia' | 'suami' | 'istri' | 'jaka' | 'pocong';

function parseActiveSpeaker(raw: unknown): ActiveServerSpeaker | null {
  if (
    raw === 'raka' ||
    raw === 'nadia' ||
    raw === 'suami' ||
    raw === 'istri' ||
    raw === 'jaka' ||
    raw === 'pocong'
  ) {
    return raw;
  }
  return null;
}

function getDefaultVoiceForSpeaker(speaker: ActiveServerSpeaker | null): string {
  if (speaker === 'nadia' || speaker === 'istri') return 'Kore';
  if (speaker === 'pocong') return 'Charon';
  return 'Puck';
}

function buildActingStyle(
  speaker: ActiveServerSpeaker,
  mood: string
): string {
  const nativePrefix =
    'Penutur asli bahasa Indonesia dengan logat, nada bicara, dan intonasi alami sehari-hari di Indonesia (bukan aksen Inggris atau asing), pelafalan huruf R dan vokal bahasa Indonesia yang fasih dan natural.';

  if (speaker === 'jaka') {
    switch (mood) {
      case 'panik':
        return `${nativePrefix} Penjaga pos ronda Betawi-Jawa muda yang kaget setengah mati dan teriak kocak sambil mukul kentongan, intonasi naik heboh dan penuh komedi.`;
      case 'ketakutan':
        return `${nativePrefix} Penjaga pos ronda muda Indonesia yang merinding tegang di tengah malam berkabut, suara sedikit gemetar tapi masih berusaha bercanda.`;
      case 'sok-berani':
        return `${nativePrefix} Penjaga pos ronda Indonesia yang sok berani, nyablak, dan sinis jenaka menyorot senter ke hantu seolah-olah menghadapi preman kampung.`;
      default:
        return `${nativePrefix} Penjaga pos ronda Indonesia yang santai, ceplas-ceplos, dan heran kocak ngobrol tengah malam dengan hantu nyasar.`;
    }
  }

  if (speaker === 'pocong') {
    switch (mood) {
      case 'galau':
        return `${nativePrefix} Sosok pocong pria Indonesia yang capek melompat-lompat, suaranya berat serak menggema tapi curhat melas dan kocak seperti anak rantau salah alamat.`;
      case 'cengengesan':
        return `${nativePrefix} Sosok pocong pria Indonesia yang cengengesan jenaka, jahil santai, dan sok gaul menimpali obrolan ronda dengan humor ringan.`;
      case 'kesal-kocak':
        return `${nativePrefix} Sosok pocong pria Indonesia yang kesel kocak karena dikira maling seprai, nada agak berat seram di awal tapi ujungnya curhat lucu.`;
      default:
        return `${nativePrefix} Sosok pocong pria Indonesia dalam horor komedi yang suaranya agak dalam menggema namun logatnya santai, akrab, dan bikin ngakak.`;
    }
  }

  if (speaker === 'suami') {
    switch (mood) {
      case 'panik':
        return `${nativePrefix} Suami muda Indonesia yang mendadak panik, kaget, dan membela diri dalam komedi rumah tangga, intonasi kocak ekspresif, ritme cepat dan hidup.`;
      case 'canggung':
        return `${nativePrefix} Suami muda Indonesia yang salah tingkah, gugup, dan canggung sambil menggaruk kepala, bicara agak hati-hati seperti takut salah ngomong ke istri.`;
      case 'sok-bijak':
        return `${nativePrefix} Suami muda Indonesia yang sok bijak dan penuh percaya diri menjelaskan logika konyolnya seolah-olah paling benar, nada jenaka dan sok serius.`;
      case 'pasrah':
        return `${nativePrefix} Suami muda Indonesia yang pasrah curhat menghadap kamera ke penonton dengan nada lelah namun kocak dan dramatis.`;
      case 'punchline':
        return `${nativePrefix} Suami muda Indonesia yang sok pintar dan nyeletuk santai melempar punchline komedi ke kamera dengan nada jenaka dan penuh percaya diri.`;
      case 'ketakutan':
        return `${nativePrefix} Suami muda Indonesia yang sangat ketakutan, tegang, dan gemetar di tengah malam yang mencekam, suara cemas bergetar dan penuh napas panik.`;
      case 'berbisik':
        return `${nativePrefix} Suami muda Indonesia yang berbisik sangat lirih dan tegang di tengah kegelapan malam agar tidak ketahuan, tempo pelan dan mendesak.`;
      default:
        return `${nativePrefix} Suami muda Indonesia yang santai, sok pintar, dan suka mencari pembelaan ringan dalam obrolan rumah tangga sehari-hari dengan istri.`;
    }
  }

  if (speaker === 'istri') {
    switch (mood) {
      case 'glare':
      case 'melotot':
        return `${nativePrefix} Istri muda Indonesia yang cerewet, tegas, dan meledak gemas saat melotot ke suaminya, nada naik penuh penekanan komedi rumah tangga yang natural.`;
      case 'curiga':
        return `${nativePrefix} Istri muda Indonesia yang menatap tajam penuh curiga dan menginterogasi suaminya dengan nada datar menyelidik dan tajam.`;
      case 'kesal':
        return `${nativePrefix} Istri muda Indonesia yang kesal, cemberut, dan menuntut tegas sambil menahan gemas kepada suaminya.`;
      case 'awww':
        return `${nativePrefix} Istri muda Indonesia yang tersanjung manis, ceria, dan menggoda dengan senyum manja sebelum menguji suaminya.`;
      case 'punchline':
        return `${nativePrefix} Istri muda Indonesia yang cerdas, ceplas-ceplos, dan puas melontarkan argumen skakmat yang tak terbantahkan dengan nada santai tapi tajam.`;
      case 'pucat':
        return `${nativePrefix} Istri muda Indonesia yang pucat ketakutan, merinding, dan berbisik cemas di tengah malam horor, suara bergetar lirih dan penuh ketegangan.`;
      case 'teror-senyum':
        return `${nativePrefix} Sosok perempuan misterius menyeramkan di tengah malam yang tersenyum lebar dan berbisik dingin mengancam, tempo lambat, tenang, mencekam, dan bikin merinding.`;
      case 'telepon':
        return `${nativePrefix} Istri muda Indonesia yang menelepon dari kamar mandi dengan nada cemas, bingung, dan tergesa seolah terdengar lewat sambungan telepon.`;
      default:
        return `${nativePrefix} Istri muda Indonesia yang cerewet, cerdas, ceplas-ceplos, dan selalu punya jawaban cepat dalam percakapan komedi suami istri.`;
    }
  }

  if (speaker === 'raka') {
    switch (mood) {
      case 'panic':
        return `${nativePrefix} Mahasiswa pria muda Indonesia yang sedang panik heboh dan kocak, ritme cepat bersemangat, nada naik-turun penuh ekspresi manusiawi, tidak kaku seperti robot.`;
      case 'dramatic':
        return `${nativePrefix} Mahasiswa pria muda Indonesia yang berbicara sangat dramatis ala sinetron komedi, penekanan emosional kuat, jeda teatrikal yang hidup dan jenaka.`;
      case 'scared':
        return `${nativePrefix} Mahasiswa pria muda Indonesia yang gugup merinding dan ketakutan di suasana horor komedi, suara bergetar lirih, tegang, dan penuh napas cemas alami.`;
      case 'sheepish':
        return `${nativePrefix} Mahasiswa pria muda Indonesia yang berbicara canggung, salah tingkah, dan malu-malu dengan nada santai meminta maaf dan tawa kecil canggung.`;
      default:
        return `${nativePrefix} Mahasiswa pria muda Indonesia yang berbicara santai, ceria, dan ekspresif dalam percakapan komedi kampus sehari-hari.`;
    }
  }

  switch (mood) {
    case 'deadpan':
      return `${nativePrefix} Mahasiswi wanita muda Indonesia yang tenang, datar, dan sarkastis cerdas, tempo mantap tidak terkesan heboh, intonasi menyindir yang tajam dan natural.`;
    case 'smirk':
      return `${nativePrefix} Mahasiswi wanita muda Indonesia yang percaya diri, santai, dan menyindir dengan nada geli hangat penuh senyum, punchline komedi terasa tajam dan luwes.`;
    case 'exasperated':
      return `${nativePrefix} Mahasiswi wanita muda Indonesia yang lelah sabar dan menghela napas menghadapi tingkah konyol temannya, bicara kalem dengan humor kering yang alami.`;
    default:
      return `${nativePrefix} Mahasiswi wanita muda Indonesia yang ramah, jelas, dan ekspresif berbicara bahasa Indonesia sehari-hari dalam dialog komedi.`;
  }
}

/**
 * Normalizes Indonesian casual comic spellings and enriches ONLY the prompt
 * sent to gemini-3.8-flash-tts with natural vocal bursts (<breath>, <gasp>),
 * keeping the displayed comic speech bubble text completely unchanged.
 */
function buildExpressivePromptText(
  rawText: string,
  speaker: ActiveServerSpeaker,
  mood: string
): string {
  const clean = rawText
    .trim()
    .replace(/\bnge-print\b/gi, 'ngeprint')
    .replace(/\bB-4\b/g, 'B empat');
  if (!clean) return clean;

  if (speaker === 'pocong') {
    if (mood === 'cengengesan') {
      return `<laugh> ${clean}`;
    }
    if (mood === 'galau' || mood === 'kesal-kocak') {
      return `<breath> ${clean}`;
    }
    return clean;
  }

  if (speaker === 'raka' || speaker === 'suami' || speaker === 'jaka') {
    if (mood === 'panic' || mood === 'panik') {
      if (clean.includes('!')) {
        return `<gasp> ${clean}`;
      }
      return `<breath> ${clean}`;
    }
    if (
      mood === 'scared' ||
      mood === 'dramatic' ||
      mood === 'pasrah' ||
      mood === 'ketakutan' ||
      mood === 'berbisik'
    ) {
      return `<breath> ${clean}`;
    }
    if (
      (mood === 'sheepish' || mood === 'canggung') &&
      /^(eh|anu|maaf|hehe|ya\.\.\.)/i.test(clean)
    ) {
      return `<breath> ${clean}`;
    }
  } else if (
    mood === 'exasperated' ||
    mood === 'glare' ||
    mood === 'melotot' ||
    mood === 'kesal' ||
    mood === 'pucat' ||
    mood === 'teror-senyum' ||
    mood === 'telepon'
  ) {
    if (clean.includes('!') && mood !== 'teror-senyum') {
      return `<gasp> ${clean}`;
    }
    return `<breath> ${clean}`;
  }

  return clean;
}

function stripVocalTags(text: string): string {
  return text
    .replace(/<(breath|gasp|laugh|sigh)>/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function computeWavLeadInMs(wavBuffer: Buffer): number {
  try {
    if (
      wavBuffer.length < 44 ||
      wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
      wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
    ) {
      return 0;
    }

    let sampleRate = 24000;
    let numChannels = 1;
    let bitsPerSample = 16;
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

    if (dataOffset < 0 || bitsPerSample !== 16 || sampleRate <= 0) {
      return 0;
    }

    const totalFrames = Math.floor(dataSize / (2 * numChannels));
    const winFrames = Math.max(1, Math.floor(sampleRate * 0.015));
    const maxScanFrames = Math.min(totalFrames, Math.floor(sampleRate * 1.2));

    for (let f = 0; f + winFrames <= maxScanFrames; f += winFrames) {
      let sumSq = 0;
      for (let i = 0; i < winFrames; i++) {
        const sample = wavBuffer.readInt16LE(dataOffset + (f + i) * numChannels * 2) / 32768;
        sumSq += sample * sample;
      }
      const rms = Math.sqrt(sumSq / winFrames);
      if (rms >= 0.018) {
        return Math.max(0, Math.round((f / sampleRate) * 1000));
      }
    }
  } catch {
    return 0;
  }
  return 0;
}

async function callGeminiTtsWithRetry(params: {
  model: string;
  text: string;
  style: string;
  voiceName: string;
}): Promise<{ base64Audio: string; mimeType: string; modelUsed: string }> {
  const { model, text, style, voiceName } = params;

  const attempt = async (withLanguageCode: boolean) => {
    const response = await ttsAi.models.generateContent({
      model,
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
          ...(withLanguageCode ? { languageCode: 'id-ID' } : {}),
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((p) => Boolean(p.inlineData?.data));
    const inlineData = audioPart?.inlineData;
    const base64Audio = inlineData?.data;
    if (!base64Audio) {
      throw new Error('Model TTS tidak mengembalikan data audio.');
    }

    return {
      base64Audio,
      mimeType: inlineData?.mimeType || 'audio/wav',
      modelUsed: model,
    };
  };

  try {
    return await attempt(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (
      msg.includes('language') ||
      msg.includes('invalid_argument') ||
      msg.includes('400')
    ) {
      return await attempt(false);
    }

    const isTransientRate =
      msg.includes('429') ||
      msg.includes('503') ||
      msg.includes('unavailable') ||
      msg.includes('per minute');
    if (isTransientRate) {
      await new Promise((r) => setTimeout(r, 1400));
      return await attempt(true);
    }
    throw err;
  }
}

async function generateTtsClip(params: {
  cacheKey: string;
  speaker: ActiveServerSpeaker;
  mood: string;
  voiceName: string;
  text: string;
}): Promise<CachedTtsEntry> {
  const { cacheKey, speaker, mood, voiceName, text } = params;
  const style = buildActingStyle(speaker, mood);
  const expressiveText = buildExpressivePromptText(text, speaker, mood);

  let audioResult: { base64Audio: string; mimeType: string; modelUsed: string };
  try {
    audioResult = await callGeminiTtsWithRetry({
      model: PRIMARY_TTS_MODEL,
      text: expressiveText,
      style,
      voiceName,
    });
  } catch (primaryErr) {
    const msg = primaryErr instanceof Error ? primaryErr.message.toLowerCase() : '';
    const shouldTryLiteFallback =
      msg.includes('404') ||
      msg.includes('not found') ||
      msg.includes('unsupported') ||
      msg.includes('429') ||
      msg.includes('quota') ||
      msg.includes('resource_exhausted');

    if (!shouldTryLiteFallback) {
      throw primaryErr;
    }

    // Fallback to flash-lite-tts with vocal burst tags stripped so tags aren't read aloud
    audioResult = await callGeminiTtsWithRetry({
      model: FALLBACK_TTS_MODEL,
      text: stripVocalTags(expressiveText),
      style,
      voiceName,
    });
  }

  const wavBuf = Buffer.from(audioResult.base64Audio, 'base64');
  const leadInMs = computeWavLeadInMs(wavBuf);

  const entry: CachedTtsEntry = {
    audioBase64: audioResult.base64Audio,
    mimeType: audioResult.mimeType,
    leadInMs,
    modelUsed: audioResult.modelUsed,
    cachedAt: Date.now(),
  };

  writeCachedEntry(cacheKey, entry);
  return entry;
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

function encodeMonoWav(
  samples: Int16Array,
  sampleRate: number,
  startIdx: number,
  endIdx: number
): Buffer {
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
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataBytes, 40);

  const fadeSamples = Math.min(
    Math.floor(sampleRate * 0.012),
    Math.floor(count / 4)
  );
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

interface FineSilenceGap {
  id: number;
  startSec: number;
  endSec: number;
  quietestSec: number;
  durationSec: number;
}

interface AlignedSegment {
  lineIndex: number;
  startSec: number;
  endSec: number;
  endGapId: number;
}

function analyzeWavSilenceGaps(samples: Int16Array, sampleRate: number): {
  winSec: number;
  numFrames: number;
  frameRms: Float64Array;
  isSilent: Uint8Array;
  gaps: FineSilenceGap[];
  audioStartSec: number;
  audioEndSec: number;
} {
  const winSec = 0.01;
  const winSamples = Math.max(1, Math.floor(sampleRate * winSec));
  const numFrames = Math.floor(samples.length / winSamples);
  const frameRms = new Float64Array(numFrames);
  const activeRmsValues: number[] = [];

  for (let f = 0; f < numFrames; f++) {
    let sumSq = 0;
    const base = f * winSamples;
    for (let j = 0; j < winSamples; j++) {
      const s = samples[base + j] / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / winSamples);
    frameRms[f] = rms;
    if (rms >= 0.015) {
      activeRmsValues.push(rms);
    }
  }

  activeRmsValues.sort((a, b) => a - b);
  const medianActiveRms =
    activeRmsValues.length > 0
      ? activeRmsValues[Math.floor(activeRmsValues.length * 0.5)]
      : 0.1;
  const silenceThreshold = Math.max(
    0.006,
    Math.min(0.016, medianActiveRms * 0.085)
  );

  const isSilent = new Uint8Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    isSilent[f] = frameRms[f] < silenceThreshold ? 1 : 0;
  }

  const gaps: FineSilenceGap[] = [];
  let inSil = false;
  let silStartFrame = 0;

  const pushGap = (startFrame: number, endFrame: number) => {
    const dur = (endFrame - startFrame) * winSec;
    if (dur < 0.08) return;

    // Pick the quietest interior 3-frame average inside this silence gap
    const pad = Math.min(2, Math.floor((endFrame - startFrame) / 4));
    let bestFrame = Math.floor((startFrame + endFrame) / 2);
    let bestScore = Number.POSITIVE_INFINITY;
    for (let f = startFrame + pad; f < endFrame - pad; f++) {
      const prev = f > 0 ? frameRms[f - 1] : frameRms[f];
      const next = f + 1 < numFrames ? frameRms[f + 1] : frameRms[f];
      const localAvg = (prev + frameRms[f] + next) / 3;
      if (localAvg < bestScore) {
        bestScore = localAvg;
        bestFrame = f;
      }
    }

    gaps.push({
      id: gaps.length,
      startSec: startFrame * winSec,
      endSec: endFrame * winSec,
      quietestSec: (bestFrame + 0.5) * winSec,
      durationSec: dur,
    });
  };

  for (let f = 0; f < numFrames; f++) {
    if (isSilent[f]) {
      if (!inSil) {
        inSil = true;
        silStartFrame = f;
      }
    } else if (inSil) {
      pushGap(silStartFrame, f);
      inSil = false;
    }
  }
  if (inSil) {
    pushGap(silStartFrame, numFrames);
  }

  let firstActive = 0;
  while (firstActive < numFrames && isSilent[firstActive]) firstActive++;
  let lastActive = numFrames - 1;
  while (lastActive > firstActive && isSilent[lastActive]) lastActive--;

  const totalSec = samples.length / sampleRate;
  const audioStartSec = Math.max(0, firstActive * winSec - 0.065);
  const audioEndSec = Math.min(totalSec, (lastActive + 1) * winSec + 0.085);

  return {
    winSec,
    numFrames,
    frameRms,
    isSilent,
    gaps,
    audioStartSec,
    audioEndSec,
  };
}

async function alignBatchWavByText(params: {
  base64Audio: string;
  totalSec: number;
  lines: BatchLineInput[];
  gaps: FineSilenceGap[];
}): Promise<AlignedSegment[] | null> {
  const { base64Audio, totalSec, lines, gaps } = params;

  try {
    const interiorGaps = gaps.filter(
      (g) => g.startSec > 0.2 && g.endSec < totalSec - 0.2
    );
    const rankedGaps =
      interiorGaps.length <= 64
        ? interiorGaps
        : [...interiorGaps]
            .sort((a, b) => b.durationSec - a.durationSec)
            .slice(0, 64)
            .sort((a, b) => a.id - b.id);

    const gapListText = rankedGaps
      .map(
        (g) =>
          `G${g.id}: ${g.startSec.toFixed(2)}s - ${g.endSec.toFixed(
            2
          )}s (durasi ${g.durationSec.toFixed(2)}s)`
      )
      .join('\n');

    const linesText = lines
      .map((l, idx) => `[${idx}] ${l.text}`)
      .join('\n');

    const prompt = [
      `Dengarkan audio dialog bahasa Indonesia berdurasi total ${totalSec.toFixed(
        2
      )} detik ini.`,
      `Pembicara mengucapkan tepat ${lines.length} baris naskah secara berurutan dari indeks 0 sampai ${
        lines.length - 1
      }:`,
      linesText,
      '',
      'Berikut daftar jeda hening (silence gap) yang terdeteksi secara akustik di file audio:',
      gapListText || '(tidak ada jeda panjang yang terdeteksi)',
      '',
      'Tugas Anda:',
      'Cocokkan kata-kata yang terdengar di audio dengan tiap baris naskah [0..N-1] secara tepat.',
      '- Berikan startSec (detik saat kata pertama baris i mulai diucapkan) dan endSec (detik saat kata terakhir baris i selesai diucapkan).',
      '- Untuk endGapId: pilih nomor ID jeda (angka integer saja dari G<id>) yang TEPAT berada sesudah kata terakhir baris i dan sebelum kata pertama baris i+1. JANGAN memilih jeda di tengah-tengah kalimat baris itu sendiri! Untuk baris terakhir, isi endGapId dengan -1.',
      '- Pastikan startSec dan endSec urut naik (monoton) dari baris 0 sampai baris terakhir.',
    ].join('\n');

    const runAlign = async (modelName: string, useLowThinking: boolean) => {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/wav',
                data: base64Audio,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          ...(useLowThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                lineIndex: {
                  type: Type.INTEGER,
                  description: 'Indeks baris dialog 0..N-1',
                },
                startSec: {
                  type: Type.NUMBER,
                  description: 'Detik dimulainya kata pertama baris ini',
                },
                endSec: {
                  type: Type.NUMBER,
                  description: 'Detik selesainya kata terakhir baris ini',
                },
                endGapId: {
                  type: Type.INTEGER,
                  description:
                    'ID integer jeda G# tepat setelah kata terakhir baris ini (-1 untuk baris terakhir)',
                },
              },
              required: ['lineIndex', 'startSec', 'endSec', 'endGapId'],
            },
          },
        },
      });
      return (response.text ?? '[]').trim();
    };

    let rawJson = '[]';
    try {
      rawJson = await runAlign(ALIGNMENT_MODEL, true);
    } catch {
      rawJson = await runAlign('gemini-3.5-flash-lite', false);
    }

    const parsed = JSON.parse(rawJson) as Array<Partial<AlignedSegment>>;
    if (!Array.isArray(parsed) || parsed.length < lines.length) {
      return null;
    }

    const normalized: AlignedSegment[] = [];
    for (let i = 0; i < lines.length; i++) {
      const match = parsed.find((item) => Number(item.lineIndex) === i) ?? parsed[i];
      if (!match) return null;
      const startSec = Number(match.startSec);
      const endSec = Number(match.endSec);
      const endGapId = Number.isInteger(Number(match.endGapId))
        ? Number(match.endGapId)
        : -1;
      if (
        !Number.isFinite(startSec) ||
        !Number.isFinite(endSec) ||
        startSec < 0 ||
        endSec <= startSec ||
        startSec > totalSec + 0.5
      ) {
        return null;
      }
      normalized.push({
        lineIndex: i,
        startSec: Math.max(0, Math.min(totalSec, startSec)),
        endSec: Math.max(0, Math.min(totalSec, endSec)),
        endGapId,
      });
    }

    for (let i = 1; i < normalized.length; i++) {
      if (normalized[i].startSec < normalized[i - 1].startSec + 0.15) {
        return null;
      }
    }

    return normalized;
  } catch (err) {
    console.warn(
      '[/api/tts-batch] Text alignment fallback to acoustic DP:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

function resolveTextAlignedCuts(params: {
  aligned: AlignedSegment[];
  gaps: FineSilenceGap[];
  frameRms: Float64Array;
  winSec: number;
  audioStartSec: number;
  audioEndSec: number;
  count: number;
}): number[] | null {
  const { aligned, gaps, frameRms, winSec, audioStartSec, audioEndSec, count } =
    params;
  const neededCuts = count - 1;
  const cuts: number[] = [];
  let prevCut = audioStartSec;

  for (let i = 0; i < neededCuts; i++) {
    const curr = aligned[i];
    const next = aligned[i + 1];
    const minAllowed = prevCut + 0.25;
    const maxAllowed = audioEndSec - (neededCuts - i) * 0.25;
    if (minAllowed >= maxAllowed) return null;

    const hasValidPair =
      curr.endSec > 0 &&
      next.startSec > curr.endSec - 0.25 &&
      next.startSec <= audioEndSec;
    const textMid = hasValidPair
      ? (curr.endSec + next.startSec) / 2
      : Math.min(maxAllowed, Math.max(minAllowed, curr.endSec + 0.04));

    let chosenCut: number | null = null;

    // 1. Prefer the exact gap ID selected by text alignment if consistent with textMid
    if (curr.endGapId >= 0 && curr.endGapId < gaps.length) {
      const g = gaps[curr.endGapId];
      const dist = Math.abs(g.quietestSec - textMid);
      if (
        g.quietestSec >= minAllowed &&
        g.quietestSec <= maxAllowed &&
        dist <= 1.2
      ) {
        chosenCut = g.quietestSec;
      }
    }

    // 2. Otherwise snap to the cleanest acoustic silence gap near textMid
    if (chosenCut === null) {
      let bestScore = Number.POSITIVE_INFINITY;
      for (const g of gaps) {
        if (g.quietestSec < minAllowed || g.quietestSec > maxAllowed) continue;
        const dist = Math.abs(g.quietestSec - textMid);
        if (dist > 0.75) continue;
        const score = dist - Math.min(0.45, g.durationSec) * 0.4;
        if (score < bestScore) {
          bestScore = score;
          chosenCut = g.quietestSec;
        }
      }
    }

    // 3. Otherwise pick the quietest 10ms RMS frame near textMid
    if (chosenCut === null) {
      const searchStartF = Math.max(
        Math.ceil(minAllowed / winSec),
        Math.floor((textMid - 0.25) / winSec)
      );
      const searchEndF = Math.min(
        Math.floor(maxAllowed / winSec),
        Math.ceil((textMid + 0.25) / winSec),
        frameRms.length - 1
      );
      let bestFrame = Math.min(
        frameRms.length - 1,
        Math.max(0, Math.round(textMid / winSec))
      );
      let minRms = Number.POSITIVE_INFINITY;
      for (let f = searchStartF; f <= searchEndF; f++) {
        if (frameRms[f] < minRms) {
          minRms = frameRms[f];
          bestFrame = f;
        }
      }
      chosenCut = Math.max(
        minAllowed,
        Math.min(maxAllowed, (bestFrame + 0.5) * winSec)
      );
    }

    cuts.push(chosenCut);
    prevCut = chosenCut;
  }

  return cuts;
}

function splitBatchWavAcousticFallback(params: {
  samples: Int16Array;
  sampleRate: number;
  winSec: number;
  numFrames: number;
  isSilent: Uint8Array;
  gaps: FineSilenceGap[];
  audioStartSec: number;
  audioEndSec: number;
  lines: BatchLineInput[];
}): number[] {
  const {
    samples,
    sampleRate,
    winSec,
    numFrames,
    isSilent,
    gaps,
    audioStartSec,
    audioEndSec,
    lines,
  } = params;
  const totalSec = samples.length / sampleRate;
  const count = lines.length;
  const neededCuts = count - 1;

  const activePrefix = new Float64Array(numFrames + 1);
  for (let f = 0; f < numFrames; f++) {
    activePrefix[f + 1] = activePrefix[f] + (isSilent[f] ? 0 : winSec);
  }

  // Group very close gaps ONLY for DP candidate selection
  const pauses: PauseCluster[] = [];
  for (const g of gaps) {
    if (g.durationSec < 0.12) continue;
    const prev = pauses[pauses.length - 1];
    if (prev && g.startSec - prev.endSec < 0.22) {
      prev.endSec = g.endSec;
      prev.totalSilenceSec += g.durationSec;
    } else {
      pauses.push({
        startSec: g.startSec,
        endSec: g.endSec,
        totalSilenceSec: g.durationSec,
      });
    }
  }

  const candidates = pauses.filter(
    (p) => p.startSec > audioStartSec + 0.3 && p.endSec < audioEndSec - 0.3
  );
  const weights = lines.map((l) => estimateLineSpeechWeight(l.text));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const activeBetween = (sSec: number, eSec: number): number => {
    const sf = Math.max(0, Math.min(numFrames, Math.round(sSec / winSec)));
    const ef = Math.max(sf, Math.min(numFrames, Math.round(eSec / winSec)));
    return Math.max(0.05, activePrefix[ef] - activePrefix[sf]);
  };
  const totalActiveSpeech = activeBetween(audioStartSec, audioEndSec);

  if (candidates.length >= neededCuts) {
    const M = candidates.length;
    const INF = 1e12;
    const dp: number[][] = Array.from({ length: neededCuts }, () =>
      new Array<number>(M).fill(INF)
    );
    const parent: number[][] = Array.from({ length: neededCuts }, () =>
      new Array<number>(M).fill(-1)
    );

    const scoreSegment = (
      segIdx: number,
      segStart: number,
      segEnd: number,
      pauseSec: number
    ) => {
      const segActive = activeBetween(segStart, segEnd);
      const expectedActive = (weights[segIdx] / totalWeight) * totalActiveSpeech;
      const ratioErr = Math.pow(
        (segActive - expectedActive) / Math.max(0.65, expectedActive),
        2
      );
      const shortPenalty = segActive < 0.45 ? 18 : 0;
      const pauseReward = Math.min(2.6, pauseSec) * 2.8;
      return ratioErr * 8.5 + shortPenalty - pauseReward;
    };

    for (let j = 0; j < M; j++) {
      const mid = (candidates[j].startSec + candidates[j].endSec) / 2;
      dp[0][j] = scoreSegment(
        0,
        audioStartSec,
        mid,
        candidates[j].totalSilenceSec
      );
    }

    for (let c = 1; c < neededCuts; c++) {
      for (let j = c; j < M; j++) {
        const mid = (candidates[j].startSec + candidates[j].endSec) / 2;
        for (let p = c - 1; p < j; p++) {
          if (dp[c - 1][p] >= INF / 2) continue;
          const prevMid = (candidates[p].startSec + candidates[p].endSec) / 2;
          if (mid <= prevMid + 0.25) continue;
          const cost =
            dp[c - 1][p] +
            scoreSegment(c, prevMid, mid, candidates[j].totalSilenceSec);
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
      const lastStart = (candidates[j].startSec + candidates[j].endSec) / 2;
      const lastActive = activeBetween(lastStart, audioEndSec);
      const expectedLast =
        (weights[count - 1] / totalWeight) * totalActiveSpeech;
      const lastCost =
        Math.pow(
          (lastActive - expectedLast) / Math.max(0.65, expectedLast),
          2
        ) *
          8.5 +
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
      return indices.map(
        (idx) => (candidates[idx].startSec + candidates[idx].endSec) / 2
      );
    }
  }

  const fallbackCuts: number[] = [];
  let accumWeight = 0;
  for (let i = 0; i < neededCuts; i++) {
    accumWeight += weights[i];
    const targetSec =
      audioStartSec +
      (accumWeight / totalWeight) * (audioEndSec - audioStartSec);
    fallbackCuts.push(Math.min(totalSec - 0.1, Math.max(0.1, targetSec)));
  }
  return fallbackCuts;
}

async function splitBatchWavIntoClips(
  wavBuffer: Buffer,
  base64Audio: string,
  lines: BatchLineInput[]
): Promise<{
  buffers: Buffer[];
  ranges: Array<{ id: string; startSec: number; endSec: number }>;
  method: 'text-aligned' | 'acoustic-dp';
}> {
  const { sampleRate, samples } = parsePcmWav(wavBuffer);
  const totalSec = samples.length / sampleRate;
  const count = lines.length;

  if (count <= 1) {
    return {
      buffers: [wavBuffer],
      ranges: lines.map((l) => ({
        id: l.id,
        startSec: 0,
        endSec: Number(totalSec.toFixed(2)),
      })),
      method: 'text-aligned',
    };
  }

  const {
    winSec,
    numFrames,
    frameRms,
    isSilent,
    gaps,
    audioStartSec,
    audioEndSec,
  } = analyzeWavSilenceGaps(samples, sampleRate);

  if (numFrames < count * 8) {
    const ranges: Array<{ id: string; startSec: number; endSec: number }> = [];
    const buffers = lines.map((l, i) => {
      const s = Math.floor((i / count) * samples.length);
      const e = Math.floor(((i + 1) / count) * samples.length);
      ranges.push({
        id: l.id,
        startSec: Number((s / sampleRate).toFixed(2)),
        endSec: Number((e / sampleRate).toFixed(2)),
      });
      return encodeMonoWav(samples, sampleRate, s, e);
    });
    return {
      buffers,
      ranges,
      method: 'acoustic-dp',
    };
  }

  let cutPoints: number[] | null = null;
  let method: 'text-aligned' | 'acoustic-dp' = 'acoustic-dp';

  const aligned = await alignBatchWavByText({
    base64Audio,
    totalSec,
    lines,
    gaps,
  });

  if (aligned) {
    cutPoints = resolveTextAlignedCuts({
      aligned,
      gaps,
      frameRms,
      winSec,
      audioStartSec,
      audioEndSec,
      count,
    });
    if (cutPoints && cutPoints.length === count - 1) {
      method = 'text-aligned';
    } else {
      cutPoints = null;
    }
  }

  if (!cutPoints) {
    cutPoints = splitBatchWavAcousticFallback({
      samples,
      sampleRate,
      winSec,
      numFrames,
      isSilent,
      gaps,
      audioStartSec,
      audioEndSec,
      lines,
    });
  }

  const buffers: Buffer[] = [];
  const ranges: Array<{ id: string; startSec: number; endSec: number }> = [];
  for (let i = 0; i < count; i++) {
    const rawStartSec = i === 0 ? audioStartSec : cutPoints[i - 1];
    const rawEndSec = i === count - 1 ? audioEndSec : cutPoints[i];

    // Trim long dead air on boundaries while keeping 65ms lead-in and 85ms tail cushion
    const sfStart = Math.max(0, Math.floor(rawStartSec / winSec));
    const sfEnd = Math.min(numFrames - 1, Math.ceil(rawEndSec / winSec));

    let activeStartF = sfStart;
    while (activeStartF < sfEnd && isSilent[activeStartF]) activeStartF++;
    let activeEndF = sfEnd;
    while (activeEndF > activeStartF && isSilent[activeEndF]) activeEndF--;

    const trimmedStartSec = Math.max(
      rawStartSec,
      activeStartF * winSec - 0.065
    );
    const trimmedEndSec = Math.min(
      rawEndSec,
      (activeEndF + 1) * winSec + 0.085
    );

    const finalStart =
      trimmedEndSec > trimmedStartSec + 0.2 ? trimmedStartSec : rawStartSec;
    const finalEnd =
      trimmedEndSec > trimmedStartSec + 0.2 ? trimmedEndSec : rawEndSec;

    const sSample = Math.floor(finalStart * sampleRate);
    const eSample = Math.max(
      sSample + Math.floor(sampleRate * 0.25),
      Math.floor(finalEnd * sampleRate)
    );
    ranges.push({
      id: lines[i].id,
      startSec: Number((sSample / sampleRate).toFixed(2)),
      endSec: Number((eSample / sampleRate).toFixed(2)),
    });
    buffers.push(encodeMonoWav(samples, sampleRate, sSample, eSample));
  }

  return { buffers, ranges, method };
}

function buildCombinedBatchStyle(speaker: ActiveServerSpeaker): string {
  const nativePrefix =
    'Penutur asli bahasa Indonesia dengan logat, nada bicara, dan intonasi alami sehari-hari Indonesia (bukan aksen Inggris atau asing).';
  if (speaker === 'jaka') {
    return `${nativePrefix} Penjaga pos ronda pria Indonesia yang memerankan komedi horor tengah malam: kadang kaget panik mukul kentongan, kadang sok berani dan nyablak santai ngobrol dengan pocong nyasar. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
  }
  if (speaker === 'pocong') {
    return `${nativePrefix} Sosok pocong pria Indonesia dalam horor komedi yang suaranya agak dalam menggema namun pembawaannya capek galau, melas, kesel kocak, dan cengengesan jenaka. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
  }
  if (speaker === 'suami') {
    return `${nativePrefix} Suami muda Indonesia yang memerankan dialog sesuai konteks per paragraf: mulai dari obrolan santai atau panik komedi rumah tangga hingga bisikan gemetar ketakutan di tengah malam horor. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
  }
  if (speaker === 'istri') {
    return `${nativePrefix} Perempuan muda Indonesia yang memerankan tiap paragraf sesuai emosi naskah: istri cerewet/manja dalam komedi, bisikan pucat ketakutan atau suara telepon cemas, hingga bisikan dingin menyeramkan pada adegan horor. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
  }
  if (speaker === 'raka') {
    return `${nativePrefix} Mahasiswa pria muda Indonesia yang memerankan tiap paragraf dengan ekspresi komedi yang berubah-ubah sesuai tanda baca dan napas (<gasp>, <breath>): ada dialog panik heboh, drama sinetron, bisikan merinding ketakutan, dan canggung malu-malu. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
  }
  return `${nativePrefix} Mahasiswi wanita muda Indonesia yang memerankan tiap paragraf dengan ekspresi tajam yang sesuai konteks: ada dialog datar sarkastis, menyindir penuh senyum, dan hela napas lelah sabar. WAJIB berikan jeda diam hening penuh sekitar 1,5 detik di antara setiap paragraf terpisah.`;
}

async function callGeminiTtsBatchWithRetry(params: {
  speaker: ActiveServerSpeaker;
  voiceName: string;
  lines: BatchLineInput[];
}): Promise<{ base64Audio: string; modelUsed: string }> {
  const { speaker, voiceName, lines } = params;

  const multiParts = lines.map((line, idx) => {
    const expressive = buildExpressivePromptText(line.text, speaker, line.mood);
    const pauseRule =
      idx < lines.length - 1
        ? ' Setelah selesai kalimat ini, WAJIB berikan jeda diam hening sekitar 1,5 detik sebelum kalimat berikutnya.'
        : '';
    return {
      text: idx < lines.length - 1 ? `${expressive}\n\n\n` : expressive,
      speechMetadata: {
        style: `${buildActingStyle(speaker, line.mood)}${pauseRule}`,
      },
    };
  });

  const singlePartText = lines
    .map((line) => buildExpressivePromptText(line.text, speaker, line.mood))
    .join('\n\n\n');
  const singlePartStyle = buildCombinedBatchStyle(speaker);

  const runAttempt = async (
    model: string,
    useMultiParts: boolean,
    withLanguageCode: boolean,
    stripTags: boolean
  ) => {
    const partsPayload = useMultiParts
      ? multiParts.map((p) => ({
          text: stripTags ? stripVocalTags(p.text) : p.text,
          speechMetadata: p.speechMetadata,
        }))
      : [
          {
            text: stripTags ? stripVocalTags(singlePartText) : singlePartText,
            speechMetadata: { style: singlePartStyle },
          },
        ];

    const response = await ttsAi.models.generateContent({
      model,
      contents: [{ role: 'user', parts: partsPayload }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          ...(withLanguageCode ? { languageCode: 'id-ID' } : {}),
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((p) => Boolean(p.inlineData?.data));
    const base64Audio = audioPart?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Model TTS batch tidak mengembalikan data audio.');
    }
    return { base64Audio, modelUsed: model };
  };

  try {
    return await runAttempt(PRIMARY_TTS_MODEL, true, true, false);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (
      msg.includes('invalid_argument') ||
      msg.includes('400') ||
      msg.includes('language') ||
      msg.includes('part')
    ) {
      try {
        return await runAttempt(PRIMARY_TTS_MODEL, false, true, false);
      } catch (err2) {
        const msg2 = err2 instanceof Error ? err2.message.toLowerCase() : '';
        if (msg2.includes('language') || msg2.includes('400')) {
          return await runAttempt(PRIMARY_TTS_MODEL, false, false, false);
        }
        throw err2;
      }
    }

    const shouldFallbackLite =
      msg.includes('404') ||
      msg.includes('not found') ||
      msg.includes('unsupported') ||
      msg.includes('429') ||
      msg.includes('quota') ||
      msg.includes('resource_exhausted');

    if (shouldFallbackLite) {
      if (msg.includes('429') || msg.includes('per minute')) {
        await new Promise((r) => setTimeout(r, 1200));
      }
      return await runAttempt(FALLBACK_TTS_MODEL, false, true, true);
    }

    throw err;
  }
}

async function generateBatchRoleClips(params: {
  speaker: ActiveServerSpeaker;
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

  const rawBatchCacheKey = `raw-batch|${PRIMARY_TTS_MODEL}|${speaker}|${voiceName}|${uncached
    .map((l) => `${l.id}:${l.mood}:${l.text}`)
    .join('||')}`;

  let batchAudio: { base64Audio: string; modelUsed: string };
  const cachedRaw = readCachedEntry(rawBatchCacheKey);
  if (cachedRaw) {
    batchAudio = {
      base64Audio: cachedRaw.audioBase64,
      modelUsed: cachedRaw.modelUsed || PRIMARY_TTS_MODEL,
    };
  } else {
    batchAudio = await callGeminiTtsBatchWithRetry({
      speaker,
      voiceName,
      lines: uncached,
    });
    writeCachedEntry(rawBatchCacheKey, {
      audioBase64: batchAudio.base64Audio,
      mimeType: 'audio/wav',
      leadInMs: 0,
      modelUsed: batchAudio.modelUsed,
      cachedAt: Date.now(),
    });
  }

  const fullWav = Buffer.from(batchAudio.base64Audio, 'base64');
  const { buffers: splitBuffers, ranges, method } = await splitBatchWavIntoClips(
    fullWav,
    batchAudio.base64Audio,
    uncached
  );
  console.log(
    `[/api/tts-batch] ${speaker} split ${uncached.length} lines via ${method}`
  );

  // Persist detected segment boundaries alongside raw batch
  try {
    const splitMetaPath = getDiskCachePath(`split-ranges|${rawBatchCacheKey}`);
    fs.writeFileSync(splitMetaPath, JSON.stringify(ranges), 'utf8');
  } catch {
    // non-fatal
  }

  uncached.forEach((line, idx) => {
    const clipBuf = splitBuffers[idx];
    const entry: CachedTtsEntry = {
      audioBase64: clipBuf.toString('base64'),
      mimeType: 'audio/wav',
      leadInMs: computeWavLeadInMs(clipBuf),
      modelUsed: batchAudio.modelUsed,
      cachedAt: Date.now(),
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
    const cooldownMs = isPerMinute ? 20_000 : 10 * 60_000;
    quotaBlockedUntilMs = Date.now() + cooldownMs;
    quotaBlockReason = isPerMinute
      ? 'Batas permintaan per menit Gemini TTS tercapai. Suara yang sudah terunduh tetap aman di cache; tunggu sebentar untuk baris baru.'
      : 'Kuota harian Gemini TTS tercapai. Suara yang sudah terunduh tetap aman di cache dan siap diputar.';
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
    res.status(401).json({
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
  app.use(express.json({ limit: '16mb' }));

  // Sync any clips already stored permanently on server disk to the browser's IndexedDB cache
  app.post('/api/tts/cache-sync', (req, res) => {
    const body = req.body as {
      items?: Array<{
        id?: unknown;
        speaker?: unknown;
        mood?: unknown;
        voiceName?: unknown;
        text?: unknown;
      }>;
    };

    const items = Array.isArray(body.items) ? body.items : [];
    const clips: Record<string, CachedTtsEntry> = {};

    for (const item of items) {
      const id = typeof item.id === 'string' ? item.id : '';
      const speaker = parseActiveSpeaker(item.speaker);
      const mood = typeof item.mood === 'string' ? item.mood : 'speak';
      const voiceName =
        typeof item.voiceName === 'string' && ALLOWED_VOICES.has(item.voiceName)
          ? item.voiceName
          : getDefaultVoiceForSpeaker(speaker);
      const text = typeof item.text === 'string' ? item.text.trim() : '';

      if (!id || !speaker || !text) continue;
      const cacheKey = getCacheKey(speaker, mood, voiceName, text);
      const cached = readCachedEntry(cacheKey);
      if (cached) {
        clips[id] = cached;
      }
    }

    res.json({ clips });
  });

  app.post('/api/tts', async (req, res) => {
    try {
      const body = req.body as {
        text?: unknown;
        speaker?: unknown;
        mood?: unknown;
        voiceName?: unknown;
      };

      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const speaker = parseActiveSpeaker(body.speaker);
      const mood = typeof body.mood === 'string' ? body.mood : 'speak';
      const defaultVoice = getDefaultVoiceForSpeaker(speaker);
      const voiceName =
        typeof body.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName)
          ? body.voiceName
          : defaultVoice;

      if (!text || !speaker) {
        res.status(400).json({
          error: 'Parameter text dan speaker wajib diisi.',
        });
        return;
      }

      if (text.length > 600) {
        res.status(400).json({
          error: 'Teks dialog terlalu panjang (maksimal 600 karakter per baris).',
        });
        return;
      }

      // Always serve from permanent disk/memory cache first (even if quota is in cooldown)
      const cacheKey = getCacheKey(speaker, mood, voiceName, text);
      const cached = readCachedEntry(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(422).json({
          code: 'NO_API_KEY',
          error:
            'GEMINI_API_KEY belum dikonfigurasi pada Secrets AI Studio. Memakai suara Bahasa Indonesia bawaan browser.',
        });
        return;
      }

      if (Date.now() < quotaBlockedUntilMs) {
        res.status(429).json({
          code: 'QUOTA_EXHAUSTED',
          error:
            quotaBlockReason ||
            'Kuota Gemini TTS sedang dalam jeda singkat. Suara yang sudah tercache tetap siap diputar.',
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

  // Per-line expressive batch preparation: preserves exact mood & vocal acting per line,
  // immediately caches each generated clip permanently to disk as it completes.
  app.post('/api/tts-batch', async (req, res) => {
    try {
      const body = req.body as {
        speaker?: unknown;
        voiceName?: unknown;
        lines?: unknown;
      };

      const speaker = parseActiveSpeaker(body.speaker);
      const defaultVoice = getDefaultVoiceForSpeaker(speaker);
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

      const allCached = lines.every(
        (l) => readCachedEntry(getCacheKey(speaker, l.mood, voiceName, l.text)) !== null
      );

      if (!allCached) {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
          res.status(422).json({
            code: 'NO_API_KEY',
            error:
              'GEMINI_API_KEY belum dikonfigurasi pada Secrets AI Studio. Memakai suara Bahasa Indonesia bawaan browser.',
          });
          return;
        }

        if (Date.now() < quotaBlockedUntilMs) {
          res.status(429).json({
            code: 'QUOTA_EXHAUSTED',
            error:
              quotaBlockReason ||
              'Kuota Gemini TTS sedang dalam jeda singkat. Suara yang sudah tercache tetap aman.',
          });
          return;
        }
      }

      const batchKey = `${speaker}|${voiceName}|${lines
        .map((l) => `${l.id}:${l.mood}:${l.text}`)
        .join('||')}`;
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

  // Fetch or generate the full unsplit batch audio + initial/saved segment markers for manual splitting
  app.post('/api/tts-batch/raw', async (req, res) => {
    try {
      const body = req.body as {
        speaker?: unknown;
        voiceName?: unknown;
        lines?: unknown;
        forceRealign?: unknown;
      };

      const speaker = parseActiveSpeaker(body.speaker);
      const defaultVoice = getDefaultVoiceForSpeaker(speaker);
      const voiceName =
        typeof body.voiceName === 'string' && ALLOWED_VOICES.has(body.voiceName)
          ? body.voiceName
          : defaultVoice;
      const forceRealign = Boolean(body.forceRealign);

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

      const rawBatchCacheKey = `raw-batch|${PRIMARY_TTS_MODEL}|${speaker}|${voiceName}|${lines
        .map((l) => `${l.id}:${l.mood}:${l.text}`)
        .join('||')}`;

      let cachedRaw = readCachedEntry(rawBatchCacheKey);
      if (!cachedRaw) {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
          res.status(422).json({
            code: 'NO_API_KEY',
            error:
              'GEMINI_API_KEY belum dikonfigurasi pada Secrets AI Studio. Memakai suara Bahasa Indonesia bawaan browser.',
          });
          return;
        }

        if (Date.now() < quotaBlockedUntilMs) {
          res.status(429).json({
            code: 'QUOTA_EXHAUSTED',
            error:
              quotaBlockReason ||
              'Kuota Gemini TTS sedang dalam jeda singkat.',
          });
          return;
        }

        const generated =
          lines.length === 1
            ? await generateTtsClip({
                cacheKey: getCacheKey(
                  speaker,
                  lines[0].mood,
                  voiceName,
                  lines[0].text
                ),
                speaker,
                mood: lines[0].mood,
                voiceName,
                text: lines[0].text,
              })
            : null;

        if (generated) {
          cachedRaw = generated;
          writeCachedEntry(rawBatchCacheKey, generated);
        } else {
          const batchAudio = await callGeminiTtsBatchWithRetry({
            speaker,
            voiceName,
            lines,
          });
          cachedRaw = {
            audioBase64: batchAudio.base64Audio,
            mimeType: 'audio/wav',
            leadInMs: 0,
            modelUsed: batchAudio.modelUsed,
            cachedAt: Date.now(),
          };
          writeCachedEntry(rawBatchCacheKey, cachedRaw);
        }
      }

      const fullWav = Buffer.from(cachedRaw.audioBase64, 'base64');
      const { sampleRate, samples } = parsePcmWav(fullWav);
      const durationSec = Number((samples.length / sampleRate).toFixed(2));
      const splitMetaPath = getDiskCachePath(`split-ranges|${rawBatchCacheKey}`);

      let segments: Array<{ id: string; startSec: number; endSec: number }> = [];
      if (!forceRealign && fs.existsSync(splitMetaPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(splitMetaPath, 'utf8'));
          if (Array.isArray(parsed) && parsed.length === lines.length) {
            segments = parsed;
          }
        } catch {
          segments = [];
        }
      }

      if (segments.length !== lines.length) {
        const splitRes = await splitBatchWavIntoClips(
          fullWav,
          cachedRaw.audioBase64,
          lines
        );
        segments = splitRes.ranges;
        try {
          fs.writeFileSync(splitMetaPath, JSON.stringify(segments), 'utf8');
        } catch {
          // non-fatal
        }
      }

      res.json({
        audioBase64: cachedRaw.audioBase64,
        durationSec,
        segments,
        modelUsed: cachedRaw.modelUsed || PRIMARY_TTS_MODEL,
      });
    } catch (err) {
      handleTtsErrorResponse(err, res);
    }
  });

  // Apply user's manual split markers or per-card slice selection and persist permanently
  app.post('/api/tts-batch/apply-split', async (req, res) => {
    try {
      const body = req.body as {
        speaker?: unknown;
        voiceName?: unknown;
        lines?: unknown;
        segments?: unknown;
        audioBase64?: unknown;
      };

      const speaker = parseActiveSpeaker(body.speaker);
      const defaultVoice = getDefaultVoiceForSpeaker(speaker);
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

      const rawSegments = Array.isArray(body.segments) ? body.segments : [];
      const segments = rawSegments
        .map((item) => {
          const obj = item as {
            id?: unknown;
            startSec?: unknown;
            endSec?: unknown;
          };
          return {
            id: typeof obj.id === 'string' ? obj.id : '',
            startSec: Number(obj.startSec),
            endSec: Number(obj.endSec),
          };
        })
        .filter(
          (s) =>
            s.id.length > 0 &&
            Number.isFinite(s.startSec) &&
            Number.isFinite(s.endSec) &&
            s.endSec > s.startSec
        );

      if (!speaker || lines.length === 0 || segments.length === 0) {
        res.status(400).json({
          error: 'Parameter speaker, lines, dan segments wajib diisi.',
        });
        return;
      }

      const rawBatchCacheKey = `raw-batch|${PRIMARY_TTS_MODEL}|${speaker}|${voiceName}|${lines
        .map((l) => `${l.id}:${l.mood}:${l.text}`)
        .join('||')}`;

      let cachedRaw = readCachedEntry(rawBatchCacheKey);
      if (!cachedRaw && typeof body.audioBase64 === 'string' && body.audioBase64.length > 100) {
        cachedRaw = {
          audioBase64: body.audioBase64,
          mimeType: 'audio/wav',
          leadInMs: 0,
          modelUsed: PRIMARY_TTS_MODEL,
          cachedAt: Date.now(),
        };
        writeCachedEntry(rawBatchCacheKey, cachedRaw);
      }

      if (!cachedRaw) {
        res.status(404).json({
          error: 'Audio batch mentah belum tersedia di server.',
        });
        return;
      }

      const fullWav = Buffer.from(cachedRaw.audioBase64, 'base64');
      const { sampleRate, samples } = parsePcmWav(fullWav);
      const totalSec = samples.length / sampleRate;

      const clips: Record<string, CachedTtsEntry> = {};
      for (const seg of segments) {
        const line = lines.find((l) => l.id === seg.id);
        if (!line) continue;

        const clampedStart = Math.max(0, Math.min(totalSec - 0.15, seg.startSec));
        const clampedEnd = Math.max(
          clampedStart + 0.15,
          Math.min(totalSec, seg.endSec)
        );
        const sSample = Math.floor(clampedStart * sampleRate);
        const eSample = Math.min(samples.length, Math.floor(clampedEnd * sampleRate));
        const clipBuf = encodeMonoWav(samples, sampleRate, sSample, eSample);

        const entry: CachedTtsEntry = {
          audioBase64: clipBuf.toString('base64'),
          mimeType: 'audio/wav',
          leadInMs: computeWavLeadInMs(clipBuf),
          modelUsed: cachedRaw.modelUsed || PRIMARY_TTS_MODEL,
          cachedAt: Date.now(),
        };
        writeCachedEntry(
          getCacheKey(speaker, line.mood, voiceName, line.text),
          entry
        );
        clips[line.id] = entry;
      }

      // Persist updated manual marker ranges alongside existing ranges
      try {
        const splitMetaPath = getDiskCachePath(`split-ranges|${rawBatchCacheKey}`);
        let merged = segments;
        if (fs.existsSync(splitMetaPath)) {
          const prev = JSON.parse(fs.readFileSync(splitMetaPath, 'utf8'));
          if (Array.isArray(prev)) {
            const byId = new Map<string, { id: string; startSec: number; endSec: number }>();
            for (const p of prev) {
              if (p?.id) byId.set(p.id, p);
            }
            for (const s of segments) {
              byId.set(s.id, s);
            }
            merged = lines
              .map((l) => byId.get(l.id))
              .filter((x): x is { id: string; startSec: number; endSec: number } => Boolean(x));
          }
        }
        fs.writeFileSync(splitMetaPath, JSON.stringify(merged), 'utf8');
      } catch {
        // non-fatal
      }

      res.json({ clips });
    } catch (err) {
      handleTtsErrorResponse(err, res);
    }
  });

  app.get('/api/tts/health', (_req, res) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({ ok: true, hasKey, primaryModel: PRIMARY_TTS_MODEL });
  });

  // Prevent any /api/* request from falling through to Vite SPA HTML (HTTP 200 text/html)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API TTS tidak ditemukan.' });
  });

  const httpServer = http.createServer(app);

  if (!IS_PRODUCTION) {
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(isHmrDisabled
          ? { hmr: false, ws: false }
          : { hmr: { server: httpServer }, ws: { server: httpServer } }),
      },
      appType: 'spa',
    });

    if (isHmrDisabled || vite.config.server.hmr === false) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`);
      });
    } else {
      app.get('/@vite/client', async (req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          // Fix Vite 8 middlewareMode empty port (`hostname:` -> `host`) behind HTTPS reverse proxies
          // and prevent unhandled rejection if WebSocket upgrades are blocked by a proxy.
          const patchedCode = result.code
            .replace(
              /const socketHost = `\$\{null \|\| importMetaUrl\.hostname\}:\$\{hmrPort \|\| importMetaUrl\.port\}\$\{"\/"\}`;/,
              'const socketHost = `${hmrPort ? `${importMetaUrl.hostname}:${hmrPort}` : importMetaUrl.host}/`;'
            )
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              'Promise.resolve(transport.connect(createHMRHandler(handleMessage))).catch(() => {});'
            );
          res.type('application/javascript').send(patchedCode);
        } catch {
          next();
        }
      });
    }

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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
