import type { SpeakerId } from '../types/dialogue';

export interface PermanentAudioRecord {
  key: string;
  audioBuffer: ArrayBuffer;
  mimeType: string;
  leadInMs: number;
  modelUsed?: string;
  sizeBytes: number;
  savedAt: number;
}

export interface BatchSegmentRangeRecord {
  id: string;
  startSec: number;
  endSec: number;
}

export interface PermanentBatchRecord {
  key: string;
  speaker: Exclude<SpeakerId, 'none'>;
  voiceName: string;
  audioBuffer: ArrayBuffer;
  durationSec: number;
  segments: BatchSegmentRangeRecord[];
  savedAt: number;
}

const DB_NAME = 'raka_nadia_permanent_tts_cache';
const STORE_NAME = 'audio_clips';
const BATCH_STORE_NAME = 'raw_batches';
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(BATCH_STORE_NAME)) {
          db.createObjectStore(BATCH_STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        // Ask browser to mark this origin's IndexedDB as persistent (never auto-evicted)
        if (navigator.storage && typeof navigator.storage.persist === 'function') {
          navigator.storage.persist().catch(() => {});
        }
        resolve(request.result);
      };
      request.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

/**
 * Loads all permanently cached TTS clips from IndexedDB into memory on startup.
 * Clips are never evicted or auto-deleted.
 */
export async function loadAllPermanentClips(): Promise<PermanentAudioRecord[]> {
  const db = await openCacheDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as PermanentAudioRecord[]) : [];
        resolve(rows.filter((r) => r && r.key && r.audioBuffer instanceof ArrayBuffer));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * Saves a downloaded TTS audio clip permanently into IndexedDB.
 * Never overwrites with empty data and never auto-evicts older entries.
 */
export async function savePermanentClip(record: PermanentAudioRecord): Promise<void> {
  const db = await openCacheDb();
  if (!db || !record.audioBuffer || record.audioBuffer.byteLength === 0) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      // Clone ArrayBuffer so detached-buffer errors never occur
      const safeRecord: PermanentAudioRecord = {
        ...record,
        audioBuffer: record.audioBuffer.slice(0),
        sizeBytes: record.audioBuffer.byteLength,
      };
      store.put(safeRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAllPermanentBatches(): Promise<PermanentBatchRecord[]> {
  const db = await openCacheDb();
  if (!db || !db.objectStoreNames.contains(BATCH_STORE_NAME)) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BATCH_STORE_NAME, 'readonly');
      const store = tx.objectStore(BATCH_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result)
          ? (req.result as PermanentBatchRecord[])
          : [];
        resolve(
          rows.filter(
            (r) => r && r.key && r.audioBuffer instanceof ArrayBuffer
          )
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function savePermanentBatchRecord(
  record: PermanentBatchRecord
): Promise<void> {
  const db = await openCacheDb();
  if (
    !db ||
    !db.objectStoreNames.contains(BATCH_STORE_NAME) ||
    !record.audioBuffer ||
    record.audioBuffer.byteLength === 0
  ) {
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BATCH_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BATCH_STORE_NAME);
      const safeRecord: PermanentBatchRecord = {
        ...record,
        audioBuffer: record.audioBuffer.slice(0),
        segments: record.segments.map((s) => ({ ...s })),
      };
      store.put(safeRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function triggerWavDownload(arrayBuffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([arrayBuffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.wav') ? filename : `${filename}.wav`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
