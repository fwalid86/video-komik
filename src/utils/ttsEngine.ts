import type { CharacterMood, SpeakerId } from '../types/dialogue';
import { playVoiceWavBuffer } from './soundEffects';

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

interface CachedGeminiClip {
  arrayBuffer: ArrayBuffer;
  leadInMs: number;
}

const geminiClipCache = new Map<string, CachedGeminiClip>();
const inflightRequests = new Map<string, Promise<CachedGeminiClip>>();
let clientQuotaCooldownUntil = 0;
let lastQuotaMessage = '';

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
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function fetchGeminiSpeechClip(params: {
  text: string;
  speaker: 'raka' | 'nadia';
  mood: CharacterMood;
  voiceName: string;
}): Promise<CachedGeminiClip> {
  const cleanText = params.text.trim();
  const key = `${params.speaker}|${params.mood}|${params.voiceName}|${cleanText}`;

  const existing = geminiClipCache.get(key);
  if (existing) return existing;

  if (Date.now() < clientQuotaCooldownUntil) {
    throw new TtsApiError(
      lastQuotaMessage ||
        'Kuota Gemini TTS sedang dibatasi. Memakai suara browser otomatis.',
      429,
      'QUOTA_EXHAUSTED'
    );
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const reqPromise = (async () => {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        speaker: params.speaker,
        mood: params.mood,
        voiceName: params.voiceName,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      audioBase64?: string;
      leadInMs?: number;
      error?: string;
      code?: string;
    };

    if (!res.ok || !data.audioBase64) {
      const msg =
        data.error || `Gagal menghasilkan suara ekspresif (HTTP ${res.status}).`;
      const code = data.code || (res.status === 429 ? 'QUOTA_EXHAUSTED' : 'API_ERROR');
      if (res.status === 429 || res.status === 503) {
        clientQuotaCooldownUntil = Date.now() + 60_000;
        lastQuotaMessage = msg;
      }
      throw new TtsApiError(msg, res.status, code);
    }

    const clip: CachedGeminiClip = {
      arrayBuffer: base64ToArrayBuffer(data.audioBase64),
      leadInMs: typeof data.leadInMs === 'number' ? data.leadInMs : 0,
    };

    if (geminiClipCache.size >= 80) {
      const oldest = geminiClipCache.keys().next().value;
      if (oldest) geminiClipCache.delete(oldest);
    }
    geminiClipCache.set(key, clip);
    return clip;
  })();

  inflightRequests.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    inflightRequests.delete(key);
  }
}

export function hasCachedSpeechClip(params: {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): boolean {
  if (params.speaker === 'none' || params.text.trim().length === 0) return true;
  const key = `${params.speaker}|${params.mood}|${params.voiceName}|${params.text.trim()}`;
  return geminiClipCache.has(key);
}

/**
 * Combines all uncached lines per character role (at most 1 request for Raka
 * and 1 request for Nadia = 2 requests total for an entire script) and caches
 * the automatically split per-line WAV clips in geminiClipCache.
 */
export async function prepareBatchRoleVoices(params: {
  lines: Array<{
    id: string;
    speaker: SpeakerId;
    mood: CharacterMood;
    text: string;
  }>;
  rakaVoiceName: string;
  nadiaVoiceName: string;
  onStatus?: (message: string) => void;
}): Promise<void> {
  const { lines, rakaVoiceName, nadiaVoiceName, onStatus } = params;

  const roles: Array<{
    speaker: 'raka' | 'nadia';
    voiceName: string;
    label: string;
  }> = [
    { speaker: 'raka', voiceName: rakaVoiceName, label: 'Raka' },
    { speaker: 'nadia', voiceName: nadiaVoiceName, label: 'Nadia' },
  ];

  for (const role of roles) {
    const uncached = lines.filter((l) => {
      if (l.speaker !== role.speaker) return false;
      const clean = l.text.trim();
      if (!clean) return false;
      const key = `${role.speaker}|${l.mood}|${role.voiceName}|${clean}`;
      return !geminiClipCache.has(key);
    });

    if (uncached.length === 0) continue;

    if (Date.now() < clientQuotaCooldownUntil) {
      throw new TtsApiError(
        lastQuotaMessage ||
          'Kuota Gemini TTS sedang dibatasi. Memakai suara browser otomatis.',
        429,
        'QUOTA_EXHAUSTED'
      );
    }

    onStatus?.(`Menyiapkan suara ${role.label} (${uncached.length} dialog dalam 1 panggilan)...`);

    const res = await fetch('/api/tts-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

    const data = (await res.json().catch(() => ({}))) as {
      clips?: Record<string, { audioBase64: string; leadInMs?: number }>;
      error?: string;
      code?: string;
    };

    if (!res.ok || !data.clips) {
      const msg =
        data.error || `Gagal menyiapkan batch suara ${role.label} (HTTP ${res.status}).`;
      const code = data.code || (res.status === 429 ? 'QUOTA_EXHAUSTED' : 'API_ERROR');
      if (res.status === 429 || res.status === 503) {
        clientQuotaCooldownUntil = Date.now() + 60_000;
        lastQuotaMessage = msg;
      }
      throw new TtsApiError(msg, res.status, code);
    }

    for (const line of uncached) {
      const clipData = data.clips[line.id];
      if (!clipData?.audioBase64) continue;
      const key = `${role.speaker}|${line.mood}|${role.voiceName}|${line.text.trim()}`;
      if (geminiClipCache.size >= 120) {
        const oldest = geminiClipCache.keys().next().value;
        if (oldest) geminiClipCache.delete(oldest);
      }
      geminiClipCache.set(key, {
        arrayBuffer: base64ToArrayBuffer(clipData.audioBase64),
        leadInMs: typeof clipData.leadInMs === 'number' ? clipData.leadInMs : 0,
      });
    }
  }
}

export function prefetchGeminiSpeechClip(params: {
  text: string;
  speaker: SpeakerId;
  mood: CharacterMood;
  voiceName: string;
}): void {
  if (params.speaker === 'none' || params.text.trim().length === 0) return;
  void fetchGeminiSpeechClip({
    text: params.text,
    speaker: params.speaker,
    mood: params.mood,
    voiceName: params.voiceName,
  }).catch(() => {
    // Prefetch errors are non-fatal; active playback handles error reporting cleanly.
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

  const raka = maleId ?? maleMs ?? maleAny ?? voices.find(isId) ?? voices[0];
  const nadia =
    femaleId ??
    femaleMs ??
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
 *   routed through Web Audio so AudioContext + video export capture exact speech & timing.
 * - 'browser': Free zero-quota system Web Speech API fallback at natural 1.0 pitch.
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

  const baseRate =
    speaker === 'raka'
      ? mood === 'panic'
        ? 1.08
        : mood === 'dramatic'
        ? 1.03
        : mood === 'scared'
        ? 0.92
        : mood === 'sheepish'
        ? 0.95
        : 1.0
      : mood === 'deadpan'
      ? 0.95
      : mood === 'exasperated'
      ? 0.92
      : 0.98;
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

  // Expressive Gemini AI Neural TTS Mode
  const resolvedVoice =
    geminiVoiceName || (speaker === 'nadia' ? 'Kore' : 'Puck');

  void (async () => {
    try {
      const clip = await fetchGeminiSpeechClip({
        text,
        speaker,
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
      // Audible Browser TTS fallback so the scene keeps speaking instead of silent highlights
      runBrowserFallback();
    }
  })();

  return { cancel };
}
