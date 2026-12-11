import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Flag,
  Pause,
  Play,
  Scissors,
  Volume2,
  X,
} from 'lucide-react';
import type { DialogueLine } from '../types/dialogue';
import {
  applySinglePanelSlice,
  fetchOrLoadRawBatchVoice,
  isLeftCharacterSpeaker,
  previewWavSlice,
  type ActiveSpeakerId,
  type RawBatchVoiceData,
} from '../utils/ttsEngine';
import {
  computeWaveformPeaks,
  detectAcousticChunksClient,
} from '../utils/wavSlicer';

interface PanelSliceModalProps {
  line: DialogueLine | null;
  panelNumber: number;
  allLines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
  onClose: () => void;
  onSaved?: () => void;
}

export function PanelSliceModal({
  line,
  panelNumber,
  allLines,
  rakaVoiceName,
  nadiaVoiceName,
  onClose,
  onSaved,
}: PanelSliceModalProps) {
  const [batchData, setBatchData] = useState<RawBatchVoiceData | null>(null);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playingChunkKey, setPlayingChunkKey] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [draggingEdge, setDraggingEdge] = useState<'start' | 'end' | null>(null);

  const waveformRef = useRef<HTMLDivElement | null>(null);
  const playCancelRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const speaker: ActiveSpeakerId | null =
    line && line.speaker !== 'none' ? line.speaker : null;
  const isLeft = speaker ? isLeftCharacterSpeaker(speaker) : true;
  const voiceName = isLeft ? rakaVoiceName : nadiaVoiceName;
  const speakerDisplayName =
    speaker === 'raka'
      ? 'Raka'
      : speaker === 'nadia'
      ? 'Nadia'
      : speaker === 'suami'
      ? 'Suami'
      : speaker === 'istri'
      ? 'Istri'
      : speaker === 'jaka'
      ? 'Bang Jaka'
      : speaker === 'pocong'
      ? 'Mas Pocong'
      : '';

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    playCancelRef.current?.();
    playCancelRef.current = null;
    setIsPlaying(false);
    setPlayingChunkKey(null);
  }, []);

  useEffect(() => {
    return () => stopPlayback();
  }, [stopPlayback]);

  useEffect(() => {
    if (!line || !speaker) {
      stopPlayback();
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void fetchOrLoadRawBatchVoice({
      speaker,
      voiceName,
      lines: allLines,
      forceRealign: false,
    })
      .then((data) => {
        if (cancelled) return;
        setBatchData(data);
        const existing = data.segments.find((s) => s.id === line.id);
        const initStart = existing ? existing.startSec : 0;
        const initEnd = existing
          ? existing.endSec
          : Math.min(data.durationSec, 3);
        setStartSec(initStart);
        setEndSec(initEnd);
        setPlayheadSec(initStart);
      })
      .catch((err) => {
        if (cancelled) return;
        setBatchData(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat audio batch untuk kartu panel ini.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      stopPlayback();
    };
  }, [line, speaker, voiceName, allLines, stopPlayback]);

  const peaks = useMemo(() => {
    if (!batchData) return [];
    return computeWaveformPeaks(batchData.audioBuffer, 200);
  }, [batchData]);

  // Combine saved segment boundaries + acoustically detected phrase chunks so the user can pick cleanly per card
  const candidateChunks = useMemo(() => {
    if (!batchData) return [];
    const acoustic = detectAcousticChunksClient(batchData.audioBuffer).map(
      (c, idx) => ({
        key: `ac-${idx}`,
        label: `Frasa Terdeteksi ${idx + 1}`,
        startSec: c.startSec,
        endSec: c.endSec,
      })
    );
    const roleLines = allLines.filter(
      (l) => l.speaker === speaker && l.text.trim().length > 0
    );
    const saved = batchData.segments.map((seg, idx) => {
      const targetLine = roleLines.find((l) => l.id === seg.id);
      const globalIdx = targetLine
        ? allLines.findIndex((x) => x.id === targetLine.id)
        : idx;
      return {
        key: `seg-${seg.id}`,
        label: `Batas Panel ${String(globalIdx + 1).padStart(2, '0')}`,
        startSec: seg.startSec,
        endSec: seg.endSec,
      };
    });

    // Deduplicate very similar ranges while keeping saved boundaries first
    const combined = [...saved];
    for (const ac of acoustic) {
      const dup = combined.some(
        (existing) =>
          Math.abs(existing.startSec - ac.startSec) < 0.35 &&
          Math.abs(existing.endSec - ac.endSec) < 0.35
      );
      if (!dup) combined.push(ac);
    }
    return combined;
  }, [batchData, allLines, speaker]);

  const startPlayRange = useCallback(
    (s: number, e: number, chunkKey: string | null) => {
      if (!batchData) return;
      stopPlayback();

      const safeStart = Math.max(0, Math.min(batchData.durationSec - 0.15, s));
      const safeEnd = Math.max(
        safeStart + 0.15,
        Math.min(batchData.durationSec, e)
      );
      const startedAt = performance.now();

      setIsPlaying(true);
      setPlayingChunkKey(chunkKey);
      setPlayheadSec(safeStart);

      const tick = () => {
        const elapsed = (performance.now() - startedAt) / 1000;
        const curr = Math.min(safeEnd, safeStart + elapsed);
        setPlayheadSec(curr);
        if (curr < safeEnd) {
          rafRef.current = window.requestAnimationFrame(tick);
        }
      };
      rafRef.current = window.requestAnimationFrame(tick);

      playCancelRef.current = previewWavSlice({
        audioBuffer: batchData.audioBuffer,
        startSec: safeStart,
        endSec: safeEnd,
        onEnd: () => {
          if (rafRef.current !== null) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          setIsPlaying(false);
          setPlayingChunkKey(null);
          setPlayheadSec(safeEnd);
        },
      }).cancel;
    },
    [batchData, stopPlayback]
  );

  const secFromClientX = useCallback(
    (clientX: number) => {
      if (!waveformRef.current || !batchData) return 0;
      const rect = waveformRef.current.getBoundingClientRect();
      const ratio = Math.max(
        0,
        Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))
      );
      return Number((ratio * batchData.durationSec).toFixed(2));
    },
    [batchData]
  );

  useEffect(() => {
    if (!draggingEdge || !batchData) return;
    const onMove = (e: PointerEvent) => {
      const sec = secFromClientX(e.clientX);
      if (draggingEdge === 'start') {
        setStartSec(
          Number(Math.max(0, Math.min(endSec - 0.2, sec)).toFixed(2))
        );
      } else {
        setEndSec(
          Number(
            Math.max(startSec + 0.2, Math.min(batchData.durationSec, sec)).toFixed(
              2
            )
          )
        );
      }
      setPlayheadSec(sec);
    };
    const onUp = () => setDraggingEdge(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingEdge, batchData, startSec, endSec, secFromClientX]);

  const handleSavePanelSlice = async () => {
    if (!line || !batchData || saving) return;
    setSaving(true);
    setError(null);
    try {
      await applySinglePanelSlice({
        line,
        voiceName,
        allLines,
        audioBuffer: batchData.audioBuffer,
        startSec,
        endSec,
      });
      stopPlayback();
      onSaved?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan potongan suara untuk panel ini.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!line || !speaker) return null;

  const selectionDuration = Math.max(0, endSec - startSec);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pilih Potongan Suara Panel ${panelNumber}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] shadow-[6px_6px_0px_#18181B]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#18181B]/15 bg-[#F4F1EA] px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="text-[#18181B] tabular-nums">
                Panel {String(panelNumber).padStart(2, '0')}
              </span>
              <span className="text-[#A1A1AA]" aria-hidden="true">
                ·
              </span>
              <span
                className={
                  isLeft ? 'text-[#D9482B]' : 'text-[#2D6A4F]'
                }
              >
                {speakerDisplayName} ({voiceName})
              </span>
            </div>
            <h2 className="mt-0.5 font-display text-base sm:text-lg font-extrabold text-[#18181B]">
              Pilih Potongan Suara untuk Kartu Ini
            </h2>
            <p className="mt-1 text-xs leading-snug text-[#52525B]">
              “{line.text}”
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              stopPlayback();
              onClose();
            }}
            aria-label="Tutup pemilih potongan suara"
            className="rounded-lg border border-[#18181B]/20 bg-white p-1.5 text-[#18181B] hover:border-[#18181B] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#D9482B]/40 bg-[#FFF3F0] px-3.5 py-2.5 text-xs text-[#9F2D18]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-[#18181B]/15 bg-white p-8 text-center text-sm text-[#52525B]">
              Memuat rekaman batch &amp; mendeteksi potongan suara...
            </div>
          ) : batchData ? (
            <>
              {/* Quick Audio Chunk Picker */}
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#18181B]">
                    1. Pilih Cepat dari Potongan Suara Terdeteksi
                  </h3>
                  <span className="text-[11px] text-[#52525B]">
                    Klik dengar lalu pilih yang cocok untuk dialog ini
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {candidateChunks.map((chunk) => {
                    const isSelected =
                      Math.abs(chunk.startSec - startSec) < 0.12 &&
                      Math.abs(chunk.endSec - endSec) < 0.12;
                    const isPlayingChunk = playingChunkKey === chunk.key;
                    const chunkDur = Math.max(0, chunk.endSec - chunk.startSec);

                    return (
                      <div
                        key={chunk.key}
                        className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors ${
                          isSelected
                            ? 'border-[#D9482B] bg-[#FFF3F0]'
                            : 'border-[#18181B]/20 bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#18181B] truncate">
                            {chunk.label}
                          </div>
                          <div className="text-[11px] text-[#52525B] tabular-nums">
                            {chunk.startSec.toFixed(2)}s –{' '}
                            {chunk.endSec.toFixed(2)}s ({chunkDur.toFixed(2)}s)
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isPlayingChunk) {
                                stopPlayback();
                              } else {
                                startPlayRange(
                                  chunk.startSec,
                                  chunk.endSec,
                                  chunk.key
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[#18181B]/25 bg-white px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:border-[#18181B] cursor-pointer"
                          >
                            <Volume2 className="h-3 w-3" aria-hidden="true" />
                            <span>{isPlayingChunk ? 'Henti' : 'Dengar'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setStartSec(chunk.startSec);
                              setEndSec(chunk.endSec);
                              setPlayheadSec(chunk.startSec);
                            }}
                            className={`rounded px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-[#D9482B] text-white'
                                : 'bg-[#18181B] text-white hover:bg-[#27272A]'
                            }`}
                          >
                            {isSelected ? 'Dipilih' : 'Pilih'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Manual Fine-Tuning Waveform with Draggable Start/End Markers */}
              <div className="rounded-xl border-2 border-[#18181B] bg-white p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#18181B]">
                      2. Sesuaikan Batas Awal &amp; Akhir Secara Manual
                    </h3>
                    <p className="text-[11px] text-[#52525B] tabular-nums">
                      Terpilih: {startSec.toFixed(2)}s – {endSec.toFixed(2)}s (durasi{' '}
                      {selectionDuration.toFixed(2)}s)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPlaying && playingChunkKey === 'panel-selection') {
                          stopPlayback();
                        } else {
                          startPlayRange(startSec, endSec, 'panel-selection');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C23B20] cursor-pointer"
                    >
                      {isPlaying && playingChunkKey === 'panel-selection' ? (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Jeda Potongan</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Dengar Potongan Panel</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isPlaying && playingChunkKey === 'full-scrub') {
                          stopPlayback();
                        } else {
                          const s =
                            playheadSec >= batchData.durationSec - 0.2
                              ? 0
                              : playheadSec;
                          startPlayRange(s, batchData.durationSec, 'full-scrub');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] cursor-pointer"
                    >
                      <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isPlaying && playingChunkKey === 'full-scrub'
                          ? 'Henti'
                          : 'Putar Penuh'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Mini Waveform */}
                <div
                  ref={waveformRef}
                  onClick={(e) => {
                    const sec = secFromClientX(e.clientX);
                    setPlayheadSec(sec);
                    startPlayRange(sec, batchData.durationSec, 'full-scrub');
                  }}
                  className="relative h-28 w-full select-none overflow-hidden rounded-lg border border-[#18181B]/15 bg-[#FAF8F3] cursor-pointer"
                >
                  {/* Selected Highlight Region */}
                  <div
                    style={{
                      left: `${(startSec / batchData.durationSec) * 100}%`,
                      width: `${
                        ((endSec - startSec) / batchData.durationSec) * 100
                      }%`,
                    }}
                    className="absolute inset-y-0 bg-[#D9482B]/18 border-x-2 border-[#D9482B]"
                  />

                  {/* Peaks */}
                  <div className="pointer-events-none absolute inset-0 flex items-center gap-[1px] px-0.5 py-2">
                    {peaks.map((amp, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-sm bg-[#18181B]/60"
                        style={{ height: `${Math.round(amp * 82)}%` }}
                      />
                    ))}
                  </div>

                  {/* Start Handle */}
                  <div
                    style={{
                      left: `${(startSec / batchData.durationSec) * 100}%`,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDraggingEdge('start');
                    }}
                    className="absolute inset-y-0 z-20 -ml-2.5 w-5 cursor-ew-resize"
                    title="Geser batas awal"
                  >
                    <div className="mx-auto h-full w-[2px] bg-[#2D6A4F]" />
                    <div className="absolute top-1 left-1/2 -translate-x-1/2 rounded bg-[#2D6A4F] px-1 py-0.5 text-[10px] font-bold text-white">
                      Mulai
                    </div>
                  </div>

                  {/* End Handle */}
                  <div
                    style={{
                      left: `${(endSec / batchData.durationSec) * 100}%`,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDraggingEdge('end');
                    }}
                    className="absolute inset-y-0 z-20 -ml-2.5 w-5 cursor-ew-resize"
                    title="Geser batas akhir"
                  >
                    <div className="mx-auto h-full w-[2px] bg-[#D9482B]" />
                    <div className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded bg-[#D9482B] px-1 py-0.5 text-[10px] font-bold text-white">
                      Akhir
                    </div>
                  </div>

                  {/* Playhead */}
                  <div
                    style={{
                      left: `${Math.min(
                        100,
                        (playheadSec / Math.max(0.1, batchData.durationSec)) *
                          100
                      )}%`,
                    }}
                    className="pointer-events-none absolute inset-y-0 z-30 w-[2px] bg-[#18181B]"
                  />
                </div>

                {/* Precision Nudge & Drop-at-Cursor Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-md border border-[#18181B]/20 bg-[#FAF8F3] tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          setStartSec((s) =>
                            Number(Math.max(0, s - 0.1).toFixed(2))
                          )
                        }
                        className="px-2 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                      >
                        -0.1s
                      </button>
                      <span className="px-2 font-semibold text-[#2D6A4F]">
                        Mulai {startSec.toFixed(2)}s
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setStartSec((s) =>
                            Number(Math.min(endSec - 0.2, s + 0.1).toFixed(2))
                          )
                        }
                        className="px-2 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                      >
                        +0.1s
                      </button>
                    </div>

                    <div className="inline-flex items-center rounded-md border border-[#18181B]/20 bg-[#FAF8F3] tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          setEndSec((e) =>
                            Number(Math.max(startSec + 0.2, e - 0.1).toFixed(2))
                          )
                        }
                        className="px-2 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                      >
                        -0.1s
                      </button>
                      <span className="px-2 font-semibold text-[#D9482B]">
                        Akhir {endSec.toFixed(2)}s
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEndSec((e) =>
                            Number(
                              Math.min(batchData.durationSec, e + 0.1).toFixed(2)
                            )
                          )
                        }
                        className="px-2 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                      >
                        +0.1s
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setStartSec(
                          Number(
                            Math.max(
                              0,
                              Math.min(endSec - 0.2, playheadSec)
                            ).toFixed(2)
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[#2D6A4F]/40 bg-[#EFF7F2] px-2.5 py-1 text-[11px] font-bold text-[#2D6A4F] hover:bg-[#DFEFE5] cursor-pointer"
                    >
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>Tandai Mulai ({playheadSec.toFixed(2)}s)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEndSec(
                          Number(
                            Math.max(
                              startSec + 0.2,
                              Math.min(batchData.durationSec, playheadSec)
                            ).toFixed(2)
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[#D9482B]/40 bg-[#FFF3F0] px-2.5 py-1 text-[11px] font-bold text-[#D9482B] hover:bg-[#FFE4DE] cursor-pointer"
                    >
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>Tandai Akhir ({playheadSec.toFixed(2)}s)</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#18181B]/15 bg-[#F4F1EA] px-5 py-3.5">
          <span className="text-xs text-[#52525B]">
            Potongan suara yang dipilih akan langsung disimpan permanen untuk Panel{' '}
            {String(panelNumber).padStart(2, '0')}.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                onClose();
              }}
              className="rounded-lg border border-[#18181B]/25 bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:border-[#18181B] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!batchData || saving || loading}
              onClick={handleSavePanelSlice}
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : 'Simpan Potongan Panel Ini'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
