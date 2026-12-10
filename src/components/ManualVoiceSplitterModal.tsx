import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Volume2,
  X,
} from 'lucide-react';
import type { ComicProject, DialogueLine } from '../types/dialogue';
import type { BatchSegmentRangeRecord } from '../utils/persistentAudioCache';
import {
  applyManualBatchSegments,
  fetchOrLoadRawBatchVoice,
  previewWavSlice,
  type ActiveSpeakerId,
  type RawBatchVoiceData,
} from '../utils/ttsEngine';
import { computeWaveformPeaks } from '../utils/wavSlicer';

interface ManualVoiceSplitterModalProps {
  isOpen: boolean;
  project: ComicProject;
  initialSpeaker?: ActiveSpeakerId;
  lines: DialogueLine[];
  rakaVoiceName: string;
  nadiaVoiceName: string;
  onClose: () => void;
  onSaved?: (speaker: ActiveSpeakerId) => void;
}

export function ManualVoiceSplitterModal({
  isOpen,
  project,
  initialSpeaker,
  lines,
  rakaVoiceName,
  nadiaVoiceName,
  onClose,
  onSaved,
}: ManualVoiceSplitterModalProps) {
  const leftId = project.leftCharacter.id;
  const rightId = project.rightCharacter.id;
  const resolvedInitial = initialSpeaker ?? leftId;

  const [speaker, setSpeaker] = useState<ActiveSpeakerId>(resolvedInitial);
  const [batchData, setBatchData] = useState<RawBatchVoiceData | null>(null);
  const [segments, setSegments] = useState<BatchSegmentRangeRecord[]>([]);
  const [activeMarkerIdx, setActiveMarkerIdx] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [playingSegmentId, setPlayingSegmentId] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [draggingMarkerIdx, setDraggingMarkerIdx] = useState<number | null>(null);

  const waveformRef = useRef<HTMLDivElement | null>(null);
  const playCancelRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const activeVoiceName = speaker === leftId ? rakaVoiceName : nadiaVoiceName;
  const activeCharName =
    speaker === leftId ? project.leftCharacter.name : project.rightCharacter.name;

  const roleLines = useMemo(
    () =>
      lines
        .map((line, globalIndex) => ({ line, globalIndex }))
        .filter(
          ({ line }) =>
            line.speaker === speaker && line.text.trim().length > 0
        ),
    [lines, speaker]
  );

  const peaks = useMemo(() => {
    if (!batchData) return [];
    return computeWaveformPeaks(batchData.audioBuffer, 220);
  }, [batchData]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    playCancelRef.current?.();
    playCancelRef.current = null;
    setIsPlayingAudio(false);
    setPlayingSegmentId(null);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setSpeaker(resolvedInitial);
    } else {
      stopPlayback();
    }
  }, [isOpen, resolvedInitial, stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const loadBatch = useCallback(
    async (forceRealign = false) => {
      stopPlayback();
      setLoading(true);
      setError(null);
      setSavedNotice(null);
      try {
        const data = await fetchOrLoadRawBatchVoice({
          speaker,
          voiceName: activeVoiceName,
          lines,
          forceRealign,
        });
        setBatchData(data);
        setSegments(data.segments.map((s) => ({ ...s })));
        setActiveMarkerIdx(0);
        setPlayheadSec(0);
      } catch (err) {
        setBatchData(null);
        setSegments([]);
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat audio batch untuk pemotongan manual.'
        );
      } finally {
        setLoading(false);
      }
    },
    [speaker, activeVoiceName, lines, stopPlayback]
  );

  useEffect(() => {
    if (!isOpen) return;
    void loadBatch(false);
  }, [isOpen, loadBatch]);

  const startPlayRange = useCallback(
    (startSec: number, endSec: number, segId: string | null) => {
      if (!batchData) return;
      stopPlayback();

      const safeStart = Math.max(0, Math.min(batchData.durationSec - 0.15, startSec));
      const safeEnd = Math.max(
        safeStart + 0.15,
        Math.min(batchData.durationSec, endSec)
      );
      const startedAt = performance.now();

      setIsPlayingAudio(true);
      setPlayingSegmentId(segId);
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
          setIsPlayingAudio(false);
          setPlayingSegmentId(null);
          setPlayheadSec(safeEnd);
        },
      }).cancel;
    },
    [batchData, stopPlayback]
  );

  const handleTogglePlayFull = () => {
    if (!batchData) return;
    if (isPlayingAudio && playingSegmentId === null) {
      stopPlayback();
      return;
    }
    const startAt =
      playheadSec >= batchData.durationSec - 0.25 ? 0 : playheadSec;
    startPlayRange(startAt, batchData.durationSec, null);
  };

  const moveBoundary = useCallback(
    (markerIdx: number, targetSec: number) => {
      if (!batchData) return;
      setSegments((prev) => {
        if (markerIdx < 0 || markerIdx >= prev.length - 1) return prev;
        const next = prev.map((s) => ({ ...s }));
        const minSec = next[markerIdx].startSec + 0.25;
        const maxSec = next[markerIdx + 1].endSec - 0.25;
        if (minSec >= maxSec) return prev;
        const clamped = Number(
          Math.max(minSec, Math.min(maxSec, targetSec)).toFixed(2)
        );
        next[markerIdx].endSec = clamped;
        next[markerIdx + 1].startSec = clamped;
        return next;
      });
    },
    [batchData]
  );

  const nudgeSegmentEdge = (
    idx: number,
    edge: 'start' | 'end',
    deltaSec: number
  ) => {
    if (!batchData) return;
    setSegments((prev) => {
      const next = prev.map((s) => ({ ...s }));
      const seg = next[idx];
      if (!seg) return prev;
      if (edge === 'start') {
        const minVal = idx > 0 ? next[idx - 1].startSec + 0.2 : 0;
        const maxVal = seg.endSec - 0.2;
        seg.startSec = Number(
          Math.max(minVal, Math.min(maxVal, seg.startSec + deltaSec)).toFixed(2)
        );
      } else {
        const minVal = seg.startSec + 0.2;
        const maxVal =
          idx < next.length - 1
            ? next[idx + 1].endSec - 0.2
            : batchData.durationSec;
        seg.endSec = Number(
          Math.max(minVal, Math.min(maxVal, seg.endSec + deltaSec)).toFixed(2)
        );
      }
      return next;
    });
  };

  const handleDropMarkerAtPlayhead = useCallback(() => {
    if (!batchData || segments.length < 2) return;
    const marker = Math.max(0, Math.min(segments.length - 2, activeMarkerIdx));
    moveBoundary(marker, playheadSec);
    setSavedNotice(null);
    if (marker + 1 < segments.length - 1) {
      setActiveMarkerIdx(marker + 1);
    }
  }, [batchData, segments.length, activeMarkerIdx, playheadSec, moveBoundary]);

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
    if (draggingMarkerIdx === null) return;
    const onMove = (e: PointerEvent) => {
      const sec = secFromClientX(e.clientX);
      moveBoundary(draggingMarkerIdx, sec);
      setPlayheadSec(sec);
    };
    const onUp = () => {
      setDraggingMarkerIdx(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingMarkerIdx, secFromClientX, moveBoundary]);

  const handleSaveAll = async () => {
    if (!batchData || segments.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      await applyManualBatchSegments({
        speaker,
        voiceName: activeVoiceName,
        lines,
        audioBuffer: batchData.audioBuffer,
        segments,
      });
      setSavedNotice(
        `Semua ${segments.length} potongan suara ${activeCharName} berhasil disimpan permanen ke cache.`
      );
      onSaved?.(speaker);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan potongan suara manual.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Split Voice Manual & Pemberi Tanda"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] shadow-[6px_6px_0px_#18181B]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#18181B]/15 bg-[#F4F1EA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Scissors className="h-5 w-5 text-[#D9482B]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#18181B]">
                Split Voice Manual &amp; Pemberi Tanda
              </h2>
              <p className="text-xs text-[#52525B]">
                Geser penanda batas atau tandai langsung saat audio diputar, lalu simpan permanen ke cache.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              onClose();
            }}
            aria-label="Tutup editor split manual"
            className="rounded-lg border border-[#18181B]/20 bg-white p-1.5 text-[#18181B] hover:border-[#18181B] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Role Selector + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Pilih karakter suara batch"
              className="inline-flex items-center rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
            >
              <button
                type="button"
                onClick={() => setSpeaker(leftId)}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  speaker === leftId
                    ? 'bg-white text-[#D9482B] shadow-sm'
                    : 'text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                {project.leftCharacter.name} ({rakaVoiceName})
              </button>
              <button
                type="button"
                onClick={() => setSpeaker(rightId)}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  speaker === rightId
                    ? 'bg-white text-[#2D6A4F] shadow-sm'
                    : 'text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                {project.rightCharacter.name} ({nadiaVoiceName})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading || !batchData}
                onClick={() => void loadBatch(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deteksi Ulang (Teks)</span>
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#D9482B]/40 bg-[#FFF3F0] px-3.5 py-2.5 text-xs text-[#9F2D18]"
            >
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-[#2D6A4F]/40 bg-[#EFF7F2] px-3.5 py-2.5 text-xs font-semibold text-[#2D6A4F]">
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{savedNotice}</span>
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-[#18181B]/15 bg-white p-8 text-center text-sm text-[#52525B]">
              Memuat gelombang suara batch {activeCharName}...
            </div>
          ) : batchData ? (
            <>
              {/* Transport & Marker Placement Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#18181B]/20 bg-white px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePlayFull}
                    className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#27272A] cursor-pointer"
                  >
                    {isPlayingAudio && playingSegmentId === null ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Jeda Batch</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Putar Batch Penuh</span>
                      </>
                    )}
                  </button>

                  {segments.length > 1 && (
                    <button
                      type="button"
                      onClick={handleDropMarkerAtPlayhead}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9482B] bg-[#FFF3F0] px-3 py-1.5 text-xs font-bold text-[#D9482B] hover:bg-[#FFE4DE] cursor-pointer"
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Pasang Tanda #{activeMarkerIdx + 1} di{' '}
                        {playheadSec.toFixed(2)}s
                      </span>
                    </button>
                  )}
                </div>

                <div className="text-xs font-semibold text-[#52525B] tabular-nums">
                  Posisi {playheadSec.toFixed(2)}s /{' '}
                  {batchData.durationSec.toFixed(2)}s
                </div>
              </div>

              {/* Interactive Waveform Timeline with Draggable Boundary Pins */}
              <div className="rounded-xl border-2 border-[#18181B] bg-white p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#52525B]">
                  <span>
                    Klik gelombang untuk melompat · Seret garis tanda merah untuk menggeser batas dialog
                  </span>
                  {segments.length > 1 && (
                    <span className="tabular-nums">
                      {segments.length - 1} penanda batas
                    </span>
                  )}
                </div>

                <div
                  ref={waveformRef}
                  onClick={(e) => {
                    const sec = secFromClientX(e.clientX);
                    setPlayheadSec(sec);
                    startPlayRange(sec, batchData.durationSec, null);
                  }}
                  className="relative h-32 w-full select-none overflow-hidden rounded-lg border border-[#18181B]/15 bg-[#FAF8F3] cursor-pointer"
                >
                  {/* Colored Panel Regions */}
                  {segments.map((seg, idx) => {
                    const leftPct = (seg.startSec / batchData.durationSec) * 100;
                    const widthPct =
                      ((seg.endSec - seg.startSec) / batchData.durationSec) *
                      100;
                    const panelNo = roleLines[idx]
                      ? roleLines[idx].globalIndex + 1
                      : idx + 1;
                    const isEven = idx % 2 === 0;
                    return (
                      <div
                        key={seg.id}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute inset-y-0 border-r border-[#18181B]/10 ${
                          isEven ? 'bg-[#D9482B]/10' : 'bg-[#2D6A4F]/10'
                        }`}
                      >
                        <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold text-[#18181B]/80 tabular-nums">
                          Panel {String(panelNo).padStart(2, '0')}
                        </span>
                      </div>
                    );
                  })}

                  {/* Amplitude Bars */}
                  <div className="pointer-events-none absolute inset-0 flex items-center gap-[1px] px-0.5 pt-4 pb-2">
                    {peaks.map((amp, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-sm bg-[#18181B]/55"
                        style={{ height: `${Math.round(amp * 82)}%` }}
                      />
                    ))}
                  </div>

                  {/* Draggable Boundary Markers */}
                  {segments.slice(0, -1).map((seg, mIdx) => {
                    const leftPct = (seg.endSec / batchData.durationSec) * 100;
                    const isFocused = activeMarkerIdx === mIdx;
                    return (
                      <div
                        key={`marker-${seg.id}`}
                        style={{ left: `${leftPct}%` }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMarkerIdx(mIdx);
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setActiveMarkerIdx(mIdx);
                          setDraggingMarkerIdx(mIdx);
                        }}
                        title={`Geser Tanda #${mIdx + 1} (${seg.endSec.toFixed(
                          2
                        )}s)`}
                        className="group absolute inset-y-0 z-20 -ml-2.5 w-5 cursor-ew-resize"
                      >
                        <div
                          className={`mx-auto h-full w-[2px] ${
                            isFocused ? 'bg-[#D9482B]' : 'bg-[#18181B]/75'
                          }`}
                        />
                        <div
                          className={`absolute bottom-1 left-1/2 -translate-x-1/2 rounded px-1 py-0.5 text-[10px] font-extrabold text-white shadow-sm tabular-nums ${
                            isFocused ? 'bg-[#D9482B]' : 'bg-[#18181B]'
                          }`}
                        >
                          T{mIdx + 1}
                        </div>
                      </div>
                    );
                  })}

                  {/* Live Playhead */}
                  <div
                    style={{
                      left: `${Math.min(
                        100,
                        (playheadSec / Math.max(0.1, batchData.durationSec)) *
                          100
                      )}%`,
                    }}
                    className="pointer-events-none absolute inset-y-0 z-30 w-[2px] bg-[#2D6A4F]"
                  />
                </div>
              </div>

              {/* Per-Panel Segment Fine Adjustment List */}
              <div className="space-y-2">
                {roleLines.map(({ line, globalIndex }, idx) => {
                  const seg = segments[idx];
                  if (!seg) return null;
                  const isPlayingThis = playingSegmentId === line.id;
                  const dur = Math.max(0, seg.endSec - seg.startSec);

                  return (
                    <div
                      key={line.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[#18181B]/20 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-extrabold text-[#18181B] tabular-nums">
                            Panel {String(globalIndex + 1).padStart(2, '0')}
                          </span>
                          <span className="text-[#A1A1AA]" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-semibold text-[#52525B] tabular-nums">
                            {seg.startSec.toFixed(2)}s – {seg.endSec.toFixed(2)}s
                            ({dur.toFixed(2)}s)
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-snug text-[#18181B]">
                          {line.text}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <div className="inline-flex items-center rounded-md border border-[#18181B]/20 bg-[#FAF8F3] text-[11px] tabular-nums">
                          <button
                            type="button"
                            onClick={() => nudgeSegmentEdge(idx, 'start', -0.1)}
                            className="px-1.5 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                            title="Majukan awal 0.1 detik"
                          >
                            -0.1
                          </button>
                          <span className="px-1.5 font-semibold text-[#52525B]">
                            Awal
                          </span>
                          <button
                            type="button"
                            onClick={() => nudgeSegmentEdge(idx, 'start', 0.1)}
                            className="px-1.5 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                            title="Mundurkan awal 0.1 detik"
                          >
                            +0.1
                          </button>
                        </div>

                        <div className="inline-flex items-center rounded-md border border-[#18181B]/20 bg-[#FAF8F3] text-[11px] tabular-nums">
                          <button
                            type="button"
                            onClick={() => nudgeSegmentEdge(idx, 'end', -0.1)}
                            className="px-1.5 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                            title="Majukan akhir 0.1 detik"
                          >
                            -0.1
                          </button>
                          <span className="px-1.5 font-semibold text-[#52525B]">
                            Akhir
                          </span>
                          <button
                            type="button"
                            onClick={() => nudgeSegmentEdge(idx, 'end', 0.1)}
                            className="px-1.5 py-1 font-bold hover:bg-[#ECE7DC] cursor-pointer"
                            title="Mundurkan akhir 0.1 detik"
                          >
                            +0.1
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (isPlayingThis) {
                              stopPlayback();
                            } else {
                              startPlayRange(seg.startSec, seg.endSec, line.id);
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-bold cursor-pointer ${
                            isPlayingThis
                              ? 'border-[#D9482B] bg-[#D9482B] text-white'
                              : 'border-[#18181B] bg-white text-[#18181B] hover:bg-[#ECE7DC]'
                          }`}
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isPlayingThis ? 'Henti' : 'Dengar'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#18181B]/15 bg-[#F4F1EA] px-5 py-3.5">
          <span className="text-xs text-[#52525B]">
            Potongan yang disimpan akan menimpa klip per panel secara permanen di cache.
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
              Tutup
            </button>
            <button
              type="button"
              disabled={!batchData || saving || loading}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : 'Simpan Semua Potongan ke Cache Permanen'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
