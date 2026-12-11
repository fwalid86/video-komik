import type { CharacterMood, DialogueLine, SpeakerId } from '../types/dialogue';
import {
  loadAllPermanentBatches,
  loadAllPermanentClips,
  savePermanentBatchRecord,
  savePermanentClip,
  triggerWavDownload,
  type BatchSegmentRangeRecord,
} from './persistentAudioCache';
import { playVoiceWavBuffer } from './soundEffects';
import {
  computeWavLeadInMsClient,
  parseMonoWavClient,
  sliceMonoWavClient,
} from './wavSlicer';
import { stitchWavClips } from './wavStitcher';

export interface WordToken {
  word: string;
  index: number;
  startChar: number;
  endChar: number;
}

export type VoiceGender = 'male' | 'female' | 'unknown';
export type TtsEngineMode = 'gemini' | 'browser';

export interface GeminiVoiceOption {
  id: string;
  label: string;
  gender: 'male' | 'female';
  description: string;
}

export const GEMINI_MALE_VOICES: GeminiVoiceOption[] = [
  {
    id: 'Puck',
    label: 'Puck · Pria Muda Energik',
    gender: 'male',
    description: 'Lincah, ekspresif, cocok untuk Raka panik',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir · Pria Lantang Dramatis',
    gender: 'male',
    description: 'Tegas, berenergi tinggi, cocok untuk overacting',
  },
  {
    id: 'Charon',
    label: 'Charon · Pria Berat Serius',
    gender: 'male',
    description: 'Dalam, tegang, cocok untuk adegan seram',
  },
  {
    id: 'Orus',
    label: 'Orus · Pria Mantap',
    gender: 'male',
    description: 'Tenang, jelas, berwibawa',
  },
];

export const GEMINI_FEMALE_VOICES: GeminiVoiceOption[] = [
  {
    id: 'Kore',
    label: 'Kore · Wanita Jernih & Tegas',
    gender: 'female',
    description: 'Tenang, tajam, cocok untuk deadpan Nadia',
  },
  {
    id: 'Aoede',
    label: 'Aoede · Wanita Hangat Ekspresif',
    gender: 'female',
    description: 'Artikulatif, natural, luwes untuk komedi',
  },
  {
    id: 'Leda',
    label: 'Leda · Wanita Kalem Sabar',
    gender: 'female',
    description: 'Lembut, datar, pas untuk sindiran halus',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr · Wanita Cerah Satir',
    gender: 'female',
    description: 'Ringan, cepat tanggap, punchline tegas',
  },
];

export interface CachedGeminiClip {
  arrayBuffer: ArrayBuffer;
  leadInMs: number;
  modelUsed?: string;
  sizeBytes: number;
}

export type ActiveSpeakerId = Exclude<SpeakerId, 'none'>;

export function isLeftCharacterSpeaker(speaker: SpeakerId): boolean {
  return speaker === 'raka' || speaker === 'suami' || speaker === 'jaka';
}

export function isRightCharacterSpeaker(speaker: SpeakerId): boolean {
  return speaker === 'nadia' || speaker === 'istri' || speaker === 'pocong';
}

export interface RawBatchVoiceData {
  key: string;
  speaker: ActiveSpeakerId;
  voiceName: string;
  audioBuffer: ArrayBuffer;
  durationSec: number;
  segments: BatchSegmentRangeRecord[];
}

// Permanent in-memory mirror backed by IndexedDB (never auto-evicted or deleted)
const geminiClipCache = new Map<string, CachedGeminiClip>();
const rawBatchMemoryCache = new Map<string, RawBatchVoiceData>();
const inflightRequests = new Map<string, Promise<CachedGeminiClip>>();
const cacheListeners = new Set<() => void>();

let hydrationStarted = false;
let clientQuotaCooldownUntil = 0;
let lastQuotaMessage = '';
let lastQuotaCode = 'QUOTA_EXHAUSTED';

function notifyCacheListeners(): void {
  cacheListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeCacheChanges(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export function buildClipCacheKey(params: {
  speaker: ActiveSpeakerId;
  mood: CharacterMood;
  voiceName: string;
  text: string;
}): string {
  return `v4-id|${params.speaker}|${params.mood}|${params.voiceName}|${params.text.trim()}`;
}

export class TtsApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isGeminiInCooldown(): boolean {
  return Date.now() < clientQuotaCooldownUntil;
}

export function clearGeminiCooldown(): void {
  clientQuotaCooldownUntil = 0;
  lastQuotaMessage = '';
  lastQuotaCode = 'QUOTA_EXHAUSTED';
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function buildRawBatchKey(params: {
  speaker: ActiveSpeakerId;
  voiceName: string;
  lines: DialogueLine[];
}): string {
  const roleLines = params.lines.filter(
    (l) => l.speaker === params.speaker && l.text.trim().length > 0
  );
  return `v4-batch|${params.speaker}|${params.voiceName}|${roleLines
    .map((l) => `${l.id}:${l.mood}:${l.text.trim()}`)
    .join('||')}`;
}

export function getCachedRawBatchVoice(params: {
  speaker: ActiveSpeakerId;
  voiceName: string;
  lines: DialogueLine[];
}): RawBatchVoiceData | null {
  const key = buildRawBatchKey(params);
  return rawBatchMemoryCache.get(key) ?? null;
}

export function getLineSegmentRange(params: {
  lineId: string;
  speaker: SpeakerId;
  voiceName: string;
  lines: DialogueLine[];
}): BatchSegmentRangeRecord | null {
  if (params.speaker === 'none') return null;
  const batch = getCachedRawBatchVoice({
    speaker: params.speaker,
    voiceName: params.voiceName,
    lines: params.lines,
  });
  if (!batch) return null;
  return batch.segments.find((s) => s.id === params.lineId) ?? null;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

/**
 * Hydrates all permanently stored clips & raw batches from IndexedDB on startup, then checks
 * if the server disk cache has any pre-generated clips to pull into IndexedDB.
 */
export async function hydratePermanentAudioCache(params: {
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
}): Promise<void> {
  if (!hydrationStarted) {
    hydrationStarted = true;
    const [records, batches] = await Promise.all([
      loadAllPermanentClips(),
      loadAllPermanentBatches(),
    ]);

    let changed = false;
    if (records.length > 0) {
      for (const rec of records) {
        if (!geminiClipCache.has(rec.key)) {
          geminiClipCache.set(rec.key, {
            arrayBuffer: rec.audioBuffer,
            leadInMs: rec.leadInMs || 0,
            modelUsed: rec.modelUsed,
            sizeBytes: rec.sizeBytes || rec.audioBuffer.byteLength,
          });
          changed = true;
        }
      }
    }
    if (batches.length > 0) {
      for (const b of batches) {
        if (!rawBatchMemoryCache.has(b.key)) {
          rawBatchMemoryCache.set(b.key, {
            key: b.key,
            speaker: b.speaker,
            voiceName: b.voiceName,
            audioBuffer: b.audioBuffer,
            durationSec: b.durationSec,
            segments: b.segments,
          });
          changed = true;
        }
      }
    }
    if (changed) {
      notifyCacheListeners();
    }
  }

  // Pull any server-side disk-cached clips not yet in IndexedDB (0 Gemini API calls)
  const missingItems = params.lines
    .filter((l) => l.speaker !== 'none' && l.text.trim().length > 0)
    .map((l) => {
      const speaker = l.speaker as ActiveSpeakerId;
      const voiceName = isLeftCharacterSpeaker(speaker)
        ? params.rakaVoiceName
        : params.nadiaVoiceName;
      return {
        id: l.id,
        speaker,
        mood: l.mood,
        voiceName,
        text: l.text.trim(),
        key: buildClipCacheKey({
          speaker,
          mood: l.mood,
          voiceName,
          text: l.text,
        }),
      };
    })
    .filter((item) => !geminiClipCache.has(item.key));

  if (missingItems.length === 0) return;

  try {
    const res = await fetch('/api/tts/cache-sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        items: missingItems.map(({ id, speaker, mood, voiceName, text }) => ({
          id,
          speaker,
          mood,
          voiceName,
          text,
        })),
      }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) return;
    const data = (await res.json()) as {
      clips?: Record<
        string,
        {
          audioBase64: string;
          mimeType?: string;
          leadInMs?: number;
          modelUsed?: string;
        }
      >;
    };

    if (!data.clips) return;
    let added = false;

    for (const item of missingItems) {
      const entry = data.clips[item.id];
      if (!entry?.audioBase64) continue;
      const buf = base64ToArrayBuffer(entry.audioBase64);
      const clip: CachedGeminiClip = {
        arrayBuffer: buf,
        leadInMs: typeof entry.leadInMs === 'number' ? entry.leadInMs : 0,
        modelUsed: entry.modelUsed,
        sizeBytes: buf.byteLength,
      };
      geminiClipCache.set(item.key, clip);
      added = true;
      void savePermanentClip({
        key: item.key,
        audioBuffer: buf,
        mimeType: entry.mimeType || 'audio/wav',
        leadInMs: clip.leadInMs,
        modelUsed: entry.modelUsed,
        sizeBytes: buf.byteLength,
        savedAt: Date.now(),
      });
    }

    if (added) {
      notifyCacheListeners();
    }
  } catch {
    // Non-fatal; offline or server unreachable
  }
}

export async function fetchGeminiSpeechClip(params: {
  text: string;
  speaker: ActiveSpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): Promise<CachedGeminiClip> {
  const cleanText = params.text.trim();
  const key = buildClipCacheKey({
    speaker: params.speaker,
    mood: params.mood,
    voiceName: params.voiceName,
    text: cleanText,
  });

  // 1. Always check permanent in-memory / IndexedDB mirror first (instant 0ms, never blocked by cooldown)
  const existing = geminiClipCache.get(key);
  if (existing) return existing;

  if (isGeminiInCooldown()) {
    throw new TtsApiError(
      lastQuotaMessage ||
        'Suara AI sedang dalam jeda singkat; memakai suara Bahasa Indonesia bawaan browser.',
      429,
      lastQuotaCode
    );
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const reqPromise = (async () => {
    const postTts = async () =>
      fetch('/api/tts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          text: cleanText,
          speaker: params.speaker,
          mood: params.mood,
          voiceName: params.voiceName,
        }),
      });

    let res = await postTts();
    let contentType = (res.headers.get('content-type') || '').toLowerCase();
    let rawText = await res.text();

    // If a restart/proxy briefly returned HTML (warmup page), retry once cleanly
    if (
      !contentType.includes('application/json') ||
      rawText.trim().startsWith('<')
    ) {
      await new Promise((r) => window.setTimeout(r, 700));
      res = await postTts();
      contentType = (res.headers.get('content-type') || '').toLowerCase();
      rawText = await res.text();
    }

    if (
      !contentType.includes('application/json') &&
      rawText.trim().startsWith('<')
    ) {
      throw new TtsApiError(
        'Server suara AI belum merespons JSON (mengembalikan halaman HTML). Memakai suara Bahasa Indonesia bawaan browser.',
        503,
        'NON_JSON_RESPONSE'
      );
    }

    let data: {
      audioBase64?: string;
      mimeType?: string;
      leadInMs?: number;
      modelUsed?: string;
      error?: string;
      code?: string;
    } = {};

    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      data = {};
    }

    if (!res.ok || !data.audioBase64) {
      const msg =
        data.error ||
        `Gagal menghasilkan suara ekspresif (HTTP ${res.status}). Memakai suara Bahasa Indonesia bawaan browser.`;
      const code =
        data.code || (res.status === 429 ? 'QUOTA_EXHAUSTED' : 'API_ERROR');
      if (
        res.status === 422 ||
        res.status === 429 ||
        res.status === 503 ||
        code === 'NO_API_KEY' ||
        code === 'QUOTA_EXHAUSTED' ||
        code === 'NON_JSON_RESPONSE'
      ) {
        clientQuotaCooldownUntil = Date.now() + 20_000;
        lastQuotaMessage = msg;
        lastQuotaCode = code;
      }
      throw new TtsApiError(msg, res.status, code);
    }

    const arrayBuffer = base64ToArrayBuffer(data.audioBase64);
    const clip: CachedGeminiClip = {
      arrayBuffer,
      leadInMs: typeof data.leadInMs === 'number' ? data.leadInMs : 0,
      modelUsed: data.modelUsed,
      sizeBytes: arrayBuffer.byteLength,
    };

    // Save permanently to memory + IndexedDB (never deleted, never evicted)
    geminiClipCache.set(key, clip);
    await savePermanentClip({
      key,
      audioBuffer: arrayBuffer,
      mimeType: data.mimeType || 'audio/wav',
      leadInMs: clip.leadInMs,
      modelUsed: data.modelUsed,
      sizeBytes: arrayBuffer.byteLength,
      savedAt: Date.now(),
    });
    notifyCacheListeners();

    return clip;
  })();

  inflightRequests.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    inflightRequests.delete(key);
  }
}

export function getCachedSpeechClip(params: {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): CachedGeminiClip | null {
  if (params.speaker === 'none' || params.text.trim().length === 0) return null;
  const key = buildClipCacheKey({
    speaker: params.speaker,
    mood: params.mood,
    voiceName: params.voiceName,
    text: params.text,
  });
  return geminiClipCache.get(key) ?? null;
}

export function hasCachedSpeechClip(params: {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): boolean {
  if (params.speaker === 'none' || params.text.trim().length === 0) return true;
  return getCachedSpeechClip(params) !== null;
}

export function getScriptCacheSummary(params: {
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
}): {
  cachedCount: number;
  totalSpoken: number;
  totalBytes: number;
  allCached: boolean;
} {
  const spokenLines = params.lines.filter(
    (l) => l.speaker !== 'none' && l.text.trim().length > 0
  );
  let cachedCount = 0;
  let totalBytes = 0;

  for (const line of spokenLines) {
    const voiceName = isLeftCharacterSpeaker(line.speaker)
      ? params.rakaVoiceName
      : params.nadiaVoiceName;
    const clip = getCachedSpeechClip({
      text: line.text,
      speaker: line.speaker,
      mood: line.mood,
      voiceName,
    });
    if (clip) {
      cachedCount++;
      totalBytes += clip.sizeBytes;
    }
  }

  return {
    cachedCount,
    totalSpoken: spokenLines.length,
    totalBytes,
    allCached: spokenLines.length > 0 && cachedCount === spokenLines.length,
  };
}

/**
 * Downloads and permanently caches all uncached spoken lines in at most 2 batch requests
 * (1x left speaker + 1x right speaker).
 */
export async function downloadAndCacheComicVoices(params: {
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
  leftSpeakerId?: ActiveSpeakerId;
  rightSpeakerId?: ActiveSpeakerId;
  leftLabel?: string;
  rightLabel?: string;
  onProgress?: (info: {
    completed: number;
    total: number;
    currentLineId: string;
  }) => void;
  signal?: AbortSignal;
}): Promise<{ completed: number; total: number }> {
  const spokenLines = params.lines.filter(
    (l) => l.speaker !== 'none' && l.text.trim().length > 0
  );

  let completed = spokenLines.filter((l) =>
    hasCachedSpeechClip({
      text: l.text,
      speaker: l.speaker,
      mood: l.mood,
      voiceName: isLeftCharacterSpeaker(l.speaker)
        ? params.rakaVoiceName
        : params.nadiaVoiceName,
    })
  ).length;

  const total = spokenLines.length;
  params.onProgress?.({ completed, total, currentLineId: '' });

  // Detect active speaker IDs from lines (supports raka/nadia, suami/istri, and jaka/pocong)
  const detectedSpeakers = Array.from(
    new Set(spokenLines.map((l) => l.speaker as ActiveSpeakerId))
  );
  const roles: Array<{
    speaker: ActiveSpeakerId;
    voiceName: string;
    label: string;
  }> = detectedSpeakers.map((spk) => {
    const isLeft = isLeftCharacterSpeaker(spk);
    return {
      speaker: spk,
      voiceName: isLeft ? params.rakaVoiceName : params.nadiaVoiceName,
      label: isLeft
        ? params.leftLabel ?? (spk === 'suami' ? 'Suami' : spk === 'jaka' ? 'Bang Jaka' : 'Raka')
        : params.rightLabel ?? (spk === 'istri' ? 'Istri' : spk === 'pocong' ? 'Mas Pocong' : 'Nadia'),
    };
  });

  for (const role of roles) {
    if (params.signal?.aborted) break;

    const uncached = spokenLines.filter((l) => {
      if (l.speaker !== role.speaker) return false;
      return !hasCachedSpeechClip({
        text: l.text,
        speaker: role.speaker,
        mood: l.mood,
        voiceName: role.voiceName,
      });
    });

    if (uncached.length === 0) continue;

    params.onProgress?.({
      completed,
      total,
      currentLineId: uncached[0].id,
    });

    const postBatch = async () =>
      fetch('/api/tts-batch', {
        method: 'POST',
        credentials: 'same-origin',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          speaker: role.speaker,
          voiceName: role.voiceName,
          lines: uncached.map((l) => ({
            id: l.id,
            text: l.text.trim(),
            mood: l.mood,
          })),
        }),
      });

    let res = await postBatch();
    let contentType = (res.headers.get('content-type') || '').toLowerCase();
    let rawText = await res.text();

    if (
      !contentType.includes('application/json') ||
      rawText.trim().startsWith('<')
    ) {
      await new Promise((r) => window.setTimeout(r, 700));
      res = await postBatch();
      contentType = (res.headers.get('content-type') || '').toLowerCase();
      rawText = await res.text();
    }

    if (
      !contentType.includes('application/json') &&
      rawText.trim().startsWith('<')
    ) {
      throw new TtsApiError(
        `Server batch suara ${role.label} belum merespons JSON. Pastikan server aktif atau gunakan Suara Browser.`,
        503,
        'NON_JSON_RESPONSE'
      );
    }

    let data: {
      clips?: Record<
        string,
        {
          audioBase64: string;
          mimeType?: string;
          leadInMs?: number;
          modelUsed?: string;
        }
      >;
      error?: string;
      code?: string;
    } = {};

    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      data = {};
    }

    if (!res.ok || !data.clips) {
      const msg =
        data.error ||
        `Gagal menyiapkan batch suara ${role.label} (HTTP ${res.status}).`;
      const code =
        data.code || (res.status === 429 ? 'QUOTA_EXHAUSTED' : 'API_ERROR');
      if (
        res.status === 422 ||
        res.status === 429 ||
        res.status === 503 ||
        code === 'NO_API_KEY' ||
        code === 'QUOTA_EXHAUSTED' ||
        code === 'NON_JSON_RESPONSE'
      ) {
        clientQuotaCooldownUntil = Date.now() + 20_000;
        lastQuotaMessage = msg;
        lastQuotaCode = code;
      }
      throw new TtsApiError(msg, res.status, code);
    }

    for (const line of uncached) {
      const clipData = data.clips[line.id];
      if (!clipData?.audioBase64) continue;

      const key = buildClipCacheKey({
        speaker: role.speaker,
        mood: line.mood,
        voiceName: role.voiceName,
        text: line.text,
      });
      const arrayBuffer = base64ToArrayBuffer(clipData.audioBase64);
      const clip: CachedGeminiClip = {
        arrayBuffer,
        leadInMs: typeof clipData.leadInMs === 'number' ? clipData.leadInMs : 0,
        modelUsed: clipData.modelUsed,
        sizeBytes: arrayBuffer.byteLength,
      };

      geminiClipCache.set(key, clip);
      await savePermanentClip({
        key,
        audioBuffer: arrayBuffer,
        mimeType: clipData.mimeType || 'audio/wav',
        leadInMs: clip.leadInMs,
        modelUsed: clipData.modelUsed,
        sizeBytes: arrayBuffer.byteLength,
        savedAt: Date.now(),
      });
      completed++;
    }

    notifyCacheListeners();
    params.onProgress?.({
      completed,
      total,
      currentLineId: uncached[uncached.length - 1].id,
    });
  }

  return { completed, total };
}

/**
 * Backwards-compatible wrapper used by video exporter & autoplay.
 * Uses expressive per-line synthesis & permanent cache so moods & audio quality stay crisp.
 */
export async function prepareBatchRoleVoices(params: {
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
  onStatus?: (message: string) => void;
}): Promise<void> {
  await downloadAndCacheComicVoices({
    lines: params.lines,
    rakaVoiceName: params.rakaVoiceName,
    nadiaVoiceName: params.nadiaVoiceName,
    onProgress: ({ completed, total }) => {
      params.onStatus?.(
        `Menyiapkan suara ekspresif (${completed}/${total} dialog tersimpan di cache)...`
      );
    },
  });
}

/**
 * Downloads a single comic line's expressive WAV file (ensuring it's also saved
 * permanently in IndexedDB cache so it is never deleted).
 */
export async function downloadLineWavToDevice(params: {
  line: DialogueLine;
  voiceName: string;
}): Promise<void> {
  if (params.line.speaker === 'none' || params.line.text.trim().length === 0) {
    return;
  }
  const clip = await fetchGeminiSpeechClip({
    text: params.line.text,
    speaker: params.line.speaker,
    mood: params.line.mood,
    voiceName: params.voiceName,
  });
  const slug = `${params.line.id}-${params.line.speaker}-${params.line.mood}.wav`;
  triggerWavDownload(clip.arrayBuffer, slug);
}

/**
 * Downloads all cached expressive comic lines stitched into a single .wav file
 * (downloading any missing lines first if needed), keeping everything cached permanently.
 */
export async function downloadFullComicWav(params: {
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
  filename?: string;
  onProgress?: (info: { completed: number; total: number }) => void;
}): Promise<boolean> {
  await downloadAndCacheComicVoices({
    lines: params.lines,
    rakaVoiceName: params.rakaVoiceName,
    nadiaVoiceName: params.nadiaVoiceName,
    onProgress: (info) =>
      params.onProgress?.({ completed: info.completed, total: info.total }),
  });

  const segments: Array<{ buffer: ArrayBuffer; pauseAfterMs: number }> = [];
  for (const line of params.lines) {
    if (line.speaker === 'none' || line.text.trim().length === 0) continue;
    const voiceName = isLeftCharacterSpeaker(line.speaker)
      ? params.rakaVoiceName
      : params.nadiaVoiceName;
    const clip = getCachedSpeechClip({
      text: line.text,
      speaker: line.speaker,
      mood: line.mood,
      voiceName,
    });
    if (clip) {
      segments.push({
        buffer: clip.arrayBuffer,
        pauseAfterMs: Math.max(300, line.postDelayMs * 0.65),
      });
    }
  }

  const stitched = stitchWavClips(segments);
  if (!stitched) return false;
  triggerWavDownload(
    stitched,
    params.filename || 'komik-suara-ekspresif.wav'
  );
  return true;
}

export async function fetchOrLoadRawBatchVoice(params: {
  speaker: ActiveSpeakerId;
  voiceName: string;
  lines: DialogueLine[];
  forceRealign?: boolean;
}): Promise<RawBatchVoiceData> {
  const roleLines = params.lines.filter(
    (l) => l.speaker === params.speaker && l.text.trim().length > 0
  );
  if (roleLines.length === 0) {
    throw new Error(`Tidak ada baris dialog untuk ${params.speaker}.`);
  }

  const key = buildRawBatchKey(params);
  if (!params.forceRealign) {
    const existing = rawBatchMemoryCache.get(key);
    if (existing) return existing;
  }

  const postRaw = async () =>
    fetch('/api/tts-batch/raw', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        speaker: params.speaker,
        voiceName: params.voiceName,
        forceRealign: Boolean(params.forceRealign),
        lines: roleLines.map((l) => ({
          id: l.id,
          text: l.text.trim(),
          mood: l.mood,
        })),
      }),
    });

  let res = await postRaw();
  let contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = await res.text();

  if (
    !contentType.includes('application/json') ||
    rawText.trim().startsWith('<')
  ) {
    await new Promise((r) => window.setTimeout(r, 700));
    res = await postRaw();
    contentType = (res.headers.get('content-type') || '').toLowerCase();
    rawText = await res.text();
  }

  if (
    !contentType.includes('application/json') &&
    rawText.trim().startsWith('<')
  ) {
    throw new TtsApiError(
      'Server audio batch belum merespons JSON. Pastikan server aktif.',
      503,
      'NON_JSON_RESPONSE'
    );
  }

  let data: {
    audioBase64?: string;
    durationSec?: number;
    segments?: BatchSegmentRangeRecord[];
    error?: string;
    code?: string;
  } = {};
  try {
    data = JSON.parse(rawText) as typeof data;
  } catch {
    data = {};
  }

  if (!res.ok || !data.audioBase64) {
    throw new TtsApiError(
      data.error || `Gagal memuat audio batch (${res.status}).`,
      res.status,
      data.code || 'API_ERROR'
    );
  }

  const audioBuffer = base64ToArrayBuffer(data.audioBase64);
  const parsed = parseMonoWavClient(audioBuffer);
  const segments =
    Array.isArray(data.segments) && data.segments.length === roleLines.length
      ? data.segments
      : roleLines.map((l, idx) => ({
          id: l.id,
          startSec: Number(
            ((idx / roleLines.length) * parsed.durationSec).toFixed(2)
          ),
          endSec: Number(
            (((idx + 1) / roleLines.length) * parsed.durationSec).toFixed(2)
          ),
        }));

  const record: RawBatchVoiceData = {
    key,
    speaker: params.speaker,
    voiceName: params.voiceName,
    audioBuffer,
    durationSec: parsed.durationSec,
    segments,
  };

  rawBatchMemoryCache.set(key, record);
  await savePermanentBatchRecord({
    ...record,
    savedAt: Date.now(),
  });
  notifyCacheListeners();
  return record;
}

export async function applyManualBatchSegments(params: {
  speaker: ActiveSpeakerId;
  voiceName: string;
  lines: DialogueLine[];
  audioBuffer: ArrayBuffer;
  segments: BatchSegmentRangeRecord[];
}): Promise<void> {
  const roleLines = params.lines.filter(
    (l) => l.speaker === params.speaker && l.text.trim().length > 0
  );
  const key = buildRawBatchKey({
    speaker: params.speaker,
    voiceName: params.voiceName,
    lines: params.lines,
  });

  for (const seg of params.segments) {
    const line = roleLines.find((l) => l.id === seg.id);
    if (!line) continue;

    const sliced = sliceMonoWavClient(
      params.audioBuffer,
      seg.startSec,
      seg.endSec
    );
    const leadInMs = computeWavLeadInMsClient(sliced);
    const clipKey = buildClipCacheKey({
      speaker: params.speaker,
      mood: line.mood,
      voiceName: params.voiceName,
      text: line.text,
    });

    const clip: CachedGeminiClip = {
      arrayBuffer: sliced,
      leadInMs,
      modelUsed: 'manual-split',
      sizeBytes: sliced.byteLength,
    };
    geminiClipCache.set(clipKey, clip);
    await savePermanentClip({
      key: clipKey,
      audioBuffer: sliced,
      mimeType: 'audio/wav',
      leadInMs,
      modelUsed: 'manual-split',
      sizeBytes: sliced.byteLength,
      savedAt: Date.now(),
    });
  }

  const parsed = parseMonoWavClient(params.audioBuffer);
  const existingBatch = rawBatchMemoryCache.get(key);
  const mergedSegments = roleLines.map((l) => {
    const updated = params.segments.find((s) => s.id === l.id);
    if (updated) return updated;
    const prev = existingBatch?.segments.find((s) => s.id === l.id);
    return (
      prev ?? {
        id: l.id,
        startSec: 0,
        endSec: Number(parsed.durationSec.toFixed(2)),
      }
    );
  });

  const batchRecord: RawBatchVoiceData = {
    key,
    speaker: params.speaker,
    voiceName: params.voiceName,
    audioBuffer: params.audioBuffer,
    durationSec: parsed.durationSec,
    segments: mergedSegments,
  };
  rawBatchMemoryCache.set(key, batchRecord);
  await savePermanentBatchRecord({
    ...batchRecord,
    savedAt: Date.now(),
  });
  notifyCacheListeners();

  // Sync updated slices to server disk cache too (non-blocking if offline)
  try {
    await fetch('/api/tts-batch/apply-split', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        speaker: params.speaker,
        voiceName: params.voiceName,
        lines: roleLines.map((l) => ({
          id: l.id,
          text: l.text.trim(),
          mood: l.mood,
        })),
        segments: params.segments,
        audioBase64: arrayBufferToBase64(params.audioBuffer),
      }),
    });
  } catch {
    // IndexedDB already saved permanently
  }
}

export async function applySinglePanelSlice(params: {
  line: DialogueLine;
  voiceName: string;
  allLines: DialogueLine[];
  audioBuffer: ArrayBuffer;
  startSec: number;
  endSec: number;
}): Promise<void> {
  if (params.line.speaker === 'none') return;
  await applyManualBatchSegments({
    speaker: params.line.speaker,
    voiceName: params.voiceName,
    lines: params.allLines,
    audioBuffer: params.audioBuffer,
    segments: [
      {
        id: params.line.id,
        startSec: Number(params.startSec.toFixed(2)),
        endSec: Number(params.endSec.toFixed(2)),
      },
    ],
  });
}

export function previewWavSlice(params: {
  audioBuffer: ArrayBuffer;
  startSec: number;
  endSec: number;
  rateMultiplier?: number;
  onStart?: (durationMs: number) => void;
  onEnd?: () => void;
}): { cancel: () => void } {
  const sliced = sliceMonoWavClient(
    params.audioBuffer,
    params.startSec,
    params.endSec
  );
  return playVoiceWavBuffer({
    arrayBuffer: sliced,
    playbackRate: params.rateMultiplier ?? 1,
    muted: false,
    onStart: (durMs) => params.onStart?.(durMs),
    onEnd: () => params.onEnd?.(),
    onDecodeError: () => params.onEnd?.(),
  });
}

export function prefetchGeminiSpeechClip(params: {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): void {
  if (params.speaker === 'none' || params.text.trim().length === 0) return;
  if (hasCachedSpeechClip(params)) return;
  void fetchGeminiSpeechClip({
    text: params.text,
    speaker: params.speaker,
    mood: params.mood,
    voiceName: params.voiceName,
  }).catch(() => {
    // Prefetch errors are non-fatal
  });
}

export function inferVoiceGender(voiceName: string): VoiceGender {
  const n = voiceName.toLowerCase();
  if (
    /\b(ardi|osman|andika|rizal|male|pria|laki|cowok|david|mark|alex|daniel|george|james|ryan|guy|reed|rocko|eddy|grandpa|fred|aaron|arthur|thomas|oliver|william|liam|rishi|albert|bruce|ralph)\b/i.test(
      n
    )
  ) {
    return 'male';
  }
  if (
    /\b(gadis|damayanti|yasmin|female|wanita|perempuan|cewek|samantha|zira|karen|victoria|moira|tessa|shelley|sandy|flo|grandma|aria|jenny|natasha|siti|putri|ayu|lekha|veena|kathy|alice|amelie|ellen)\b/i.test(
      n
    ) ||
    n.includes('google bahasa indonesia')
  ) {
    return 'female';
  }
  return 'unknown';
}

export function getVoiceGenderTag(voiceName: string): string {
  const g = inferVoiceGender(voiceName);
  if (g === 'male') return 'Pria';
  if (g === 'female') return 'Wanita';
  return 'Umum';
}

export function tokenizeWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null) {
    tokens.push({
      word: match[0],
      index: idx++,
      startChar: match.index,
      endChar: match.index + match[0].length,
    });
  }
  return tokens;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  return window.speechSynthesis.getVoices();
}

export function pickDefaultCharacterVoices(voices: SpeechSynthesisVoice[]): {
  rakaVoiceURI: string;
  nadiaVoiceURI: string;
} {
  if (voices.length === 0) {
    return { rakaVoiceURI: '', nadiaVoiceURI: '' };
  }

  const isId = (v: SpeechSynthesisVoice) =>
    v.lang.toLowerCase().startsWith('id');
  const isMs = (v: SpeechSynthesisVoice) =>
    v.lang.toLowerCase().startsWith('ms');

  const maleId = voices.find(
    (v) => isId(v) && inferVoiceGender(v.name) === 'male'
  );
  const maleMs = voices.find(
    (v) => isMs(v) && inferVoiceGender(v.name) === 'male'
  );
  const maleAny = voices.find((v) => inferVoiceGender(v.name) === 'male');

  const femaleId = voices.find(
    (v) => isId(v) && inferVoiceGender(v.name) === 'female'
  );
  const femaleMs = voices.find(
    (v) => isMs(v) && inferVoiceGender(v.name) === 'female'
  );
  const femaleAny = voices.find((v) => inferVoiceGender(v.name) === 'female');

  // Always prioritize Indonesian (id) voices over foreign English voices so speech never sounds English-accented
  const raka =
    maleId ??
    voices.find(isId) ??
    maleMs ??
    voices.find(isMs) ??
    maleAny ??
    voices[0];
  const nadia =
    femaleId ??
    voices.find((v) => isId(v) && v.voiceURI !== raka.voiceURI) ??
    voices.find(isId) ??
    femaleMs ??
    voices.find(isMs) ??
    femaleAny ??
    voices.find((v) => v.voiceURI !== raka.voiceURI) ??
    voices[0];

  return {
    rakaVoiceURI: raka?.voiceURI ?? '',
    nadiaVoiceURI: nadia?.voiceURI ?? '',
  };
}

export interface SpeakLineOptions {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  ttsMode?: TtsEngineMode;
  geminiVoiceName?: string;
  voiceURI?: string;
  rateMultiplier?: number;
  muted?: boolean;
  onWordChange: (wordIndex: number) => void;
  onFinish: () => void;
  onError?: (message: string) => void;
}

export interface SpeechController {
  cancel: () => void;
}

function computeWordWeights(tokens: WordToken[], effectiveRate: number): number[] {
  return tokens.map((t) => {
    const cleanLen = Math.max(2, t.word.replace(/[^\w]/g, '').length);
    let ms = (170 + cleanLen * 48) / effectiveRate;
    if (/[.!?…]$/.test(t.word)) ms += 240 / effectiveRate;
    else if (/[,;:—-]$/.test(t.word)) ms += 130 / effectiveRate;
    return ms;
  });
}

/**
 * Dual-mode TTS engine with synchronized word-by-word highlighting:
 * - 'gemini': Expressive human-acting neural voices via /api/tts (gemini-3.8-flash-tts)
 *   cached permanently in IndexedDB & server disk so downloaded audio is never lost.
 * - 'browser': Free zero-quota system Web Speech API fallback.
 */
export function speakWithWordSync(options: SpeakLineOptions): SpeechController {
  const {
    text,
    speaker,
    mood,
    ttsMode = 'gemini',
    geminiVoiceName,
    voiceURI,
    rateMultiplier = 1,
    muted = false,
    onWordChange,
    onFinish,
    onError,
  } = options;

  const tokens = tokenizeWords(text);
  let cancelled = false;
  let finished = false;
  let nativeBoundaryActive = false;
  let fallbackTimers: number[] = [];
  let safetyTimer: number | null = null;
  let wavCancel: (() => void) | null = null;

  const clearTimers = () => {
    fallbackTimers.forEach((id) => window.clearTimeout(id));
    fallbackTimers = [];
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  };

  const finishOnce = () => {
    if (cancelled || finished) return;
    finished = true;
    clearTimers();
    if (tokens.length > 0) {
      onWordChange(tokens.length - 1);
    }
    onFinish();
  };

  const cancel = () => {
    cancelled = true;
    clearTimers();
    wavCancel?.();
    wavCancel = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  if (tokens.length === 0 || speaker === 'none') {
    onWordChange(-1);
    finishOnce();
    return { cancel };
  }

  const baseRate = isLeftCharacterSpeaker(speaker)
    ? mood === 'panic' || mood === 'panik'
      ? 1.08
      : mood === 'dramatic' || mood === 'punchline' || mood === 'sok-bijak'
      ? 1.03
      : mood === 'berbisik'
      ? 0.88
      : mood === 'scared' || mood === 'pasrah' || mood === 'ketakutan'
      ? 0.92
      : mood === 'sheepish' || mood === 'canggung'
      ? 0.95
      : 1.0
    : mood === 'teror-senyum'
    ? 0.9
    : mood === 'deadpan' || mood === 'curiga'
    ? 0.95
    : mood === 'glare' || mood === 'melotot'
    ? 1.06
    : mood === 'exasperated' || mood === 'kesal' || mood === 'pucat' || mood === 'telepon'
    ? 0.94
    : 0.99;
  const effectiveRate = Math.max(0.75, Math.min(1.35, baseRate * rateMultiplier));

  const wordWeights = computeWordWeights(tokens, effectiveRate);
  const totalEstimatedMs = wordWeights.reduce((a, b) => a + b, 0);

  const scheduleWeightedHighlights = (
    totalAudioMs: number,
    leadInMs: number,
    allowBoundaryOverride: boolean
  ) => {
    clearTimers();
    const usableMs = Math.max(350, totalAudioMs - leadInMs - 140);
    const weightSum = wordWeights.reduce((a, b) => a + b, 0) || 1;
    let elapsed = leadInMs;

    tokens.forEach((token, idx) => {
      const sliceMs = (wordWeights[idx] / weightSum) * usableMs;
      const tid = window.setTimeout(() => {
        if (
          !cancelled &&
          !finished &&
          (!allowBoundaryOverride || !nativeBoundaryActive)
        ) {
          onWordChange(token.index);
        }
      }, elapsed);
      fallbackTimers.push(tid);
      elapsed += sliceMs;
    });
  };

  const runBrowserFallback = () => {
    const hasSpeechApi =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';

    if (!hasSpeechApi || muted) {
      scheduleWeightedHighlights(totalEstimatedMs, 0, true);
      safetyTimer = window.setTimeout(finishOnce, totalEstimatedMs + 150);
      return;
    }

    try {
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const chosenVoice =
        voices.find((v) => v.voiceURI === voiceURI) ??
        voices.find((v) => v.lang.toLowerCase().startsWith('id'));

      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
      } else {
        utterance.lang = 'id-ID';
      }

      utterance.rate = effectiveRate;
      utterance.pitch = 1.0;
      utterance.volume = 1;

      utterance.onstart = () => {
        if (cancelled) return;
        onWordChange(0);
        scheduleWeightedHighlights(totalEstimatedMs, 0, true);
      };

      utterance.onboundary = (event: SpeechSynthesisEvent) => {
        if (cancelled || finished) return;
        if (typeof event.charIndex === 'number') {
          nativeBoundaryActive = true;
          const found = tokens.find(
            (t) =>
              event.charIndex >= t.startChar && event.charIndex <= t.endChar
          );
          const nextIdx = found
            ? found.index
            : tokens.reduce(
                (best, t) =>
                  t.startChar <= event.charIndex ? t.index : best,
                0
              );
          onWordChange(nextIdx);
        }
      };

      utterance.onend = () => {
        finishOnce();
      };

      utterance.onerror = () => {
        if (!finished) {
          scheduleWeightedHighlights(totalEstimatedMs, 0, true);
          safetyTimer = window.setTimeout(finishOnce, totalEstimatedMs + 120);
        }
      };

      safetyTimer = window.setTimeout(() => {
        finishOnce();
      }, Math.max(4500, totalEstimatedMs * 1.9 + 2200));

      window.speechSynthesis.speak(utterance);
    } catch {
      scheduleWeightedHighlights(totalEstimatedMs, 0, true);
      safetyTimer = window.setTimeout(finishOnce, totalEstimatedMs + 150);
    }
  };

  if (ttsMode === 'browser') {
    runBrowserFallback();
    return { cancel };
  }

  const resolvedVoice =
    geminiVoiceName ||
    (isRightCharacterSpeaker(speaker) ? 'Kore' : 'Puck');

  void (async () => {
    try {
      const clip = await fetchGeminiSpeechClip({
        text,
        speaker: speaker as ActiveSpeakerId,
        mood,
        voiceName: resolvedVoice,
      });
      if (cancelled) return;

      const handle = playVoiceWavBuffer({
        arrayBuffer: clip.arrayBuffer,
        playbackRate: rateMultiplier,
        muted,
        onStart: (actualDurationMs) => {
          if (cancelled) return;
          onWordChange(0);
          scheduleWeightedHighlights(
            actualDurationMs,
            clip.leadInMs / Math.max(0.75, rateMultiplier),
            false
          );
        },
        onEnd: () => {
          finishOnce();
        },
        onDecodeError: (err) => {
          const msg =
            err instanceof Error
              ? err.message
              : 'Gagal memutar audio WAV dari Gemini TTS.';
          onError?.(msg);
          if (!cancelled) {
            runBrowserFallback();
          }
        },
      });
      wavCancel = handle.cancel;
    } catch (err) {
      if (cancelled) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mengambil suara ekspresif dari server.';
      onError?.(msg);
      runBrowserFallback();
    }
  })();

  return { cancel };
}
