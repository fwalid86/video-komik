import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  Download,
  EyeOff,
  Film,
  MessageSquarePlus,
  Monitor,
  Music,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CharacterStage } from './components/CharacterStage';
import { COMEDY_SCRIPT } from './data/comedyScript';
import type {
  BackgroundScene,
  BacksoundMood,
  CameraShotType,
  CharacterMood,
  DialogueLine,
  SoundEffectType,
  SpeakerId,
  StageAspectRatio,
} from './types/dialogue';
import {
  playContextualSfx,
  setBacksoundEnabled,
  setMasterAudioMuted,
  setSpeechDucking,
  startBacksound,
  stopBacksound,
} from './utils/soundEffects';
import {
  clearGeminiCooldown,
  GEMINI_FEMALE_VOICES,
  GEMINI_MALE_VOICES,
  getAvailableVoices,
  getVoiceGenderTag,
  hasCachedSpeechClip,
  pickDefaultCharacterVoices,
  prepareBatchRoleVoices,
  speakWithWordSync,
  type SpeechController,
  type TtsEngineMode,
} from './utils/ttsEngine';
import { resolveContextualExpressions } from './utils/expressionContext';
import { exportStageVideo } from './utils/videoExporter';

const SHOT_LABELS: Record<CameraShotType, string> = {
  wide: 'Wide (Dua Karakter)',
  'closeup-raka': 'Zoom Wajah Raka',
  'closeup-nadia': 'Zoom Wajah Nadia',
  'object-book': 'Objek · Buku Anatomi',
  'object-printer': 'Objek · Printer Koperasi',
  'object-pdf': 'Objek · Layar PDF Skripsi',
  'object-lamp': 'Objek · Lampu Rak B-4',
};

const SFX_LABELS: Array<{ id: SoundEffectType; label: string }> = [
  { id: 'none', label: 'Tanpa Efek' },
  { id: 'laugh', label: 'Ketawa Penonton' },
  { id: 'applause', label: 'Tepuk Tangan' },
  { id: 'boo', label: 'Suara "Huuu"' },
  { id: 'kocak', label: 'Efek Kocak' },
  { id: 'mencekam', label: 'Mencekam' },
  { id: 'creepy', label: 'Creepy / Horor' },
  { id: 'gasp', label: 'Kaget Penonton' },
  { id: 'cricket', label: 'Jangkrik Hening' },
];

const BACKSOUND_LABELS: Array<{ id: BacksoundMood; label: string }> = [
  { id: 'campus', label: 'Kampus Ceria' },
  { id: 'library', label: 'Perpustakaan Tenang' },
  { id: 'suspense', label: 'Tegangan / Creepy' },
  { id: 'none', label: 'Tanpa Backsound' },
];

export default function App() {
  const [scriptLines, setScriptLines] = useState<DialogueLine[]>(COMEDY_SCRIPT);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [background, setBackground] = useState<BackgroundScene>('courtyard');
  const [aspectRatio, setAspectRatio] = useState<StageAspectRatio>('16:9');
  const [autoSwitchScene, setAutoSwitchScene] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [backsoundOn, setBacksoundOn] = useState<boolean>(true);
  const [showBubble, setShowBubble] = useState<boolean>(true);
  const [activeWordIndex, setActiveWordIndex] = useState<number>(-1);
  const [speakToken, setSpeakToken] = useState<number>(0);

  // Expressive Gemini TTS & Browser Fallback Settings
  const [ttsMode, setTtsMode] = useState<TtsEngineMode>('gemini');
  const [rakaGeminiVoice, setRakaGeminiVoice] = useState<string>('Puck');
  const [nadiaGeminiVoice, setNadiaGeminiVoice] = useState<string>('Kore');
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [isPreparingBatch, setIsPreparingBatch] = useState<boolean>(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [rakaVoiceURI, setRakaVoiceURI] = useState<string>('');
  const [nadiaVoiceURI, setNadiaVoiceURI] = useState<string>('');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [showVoicePanel, setShowVoicePanel] = useState<boolean>(false);

  // Custom line tester state
  const [customSpeaker, setCustomSpeaker] = useState<SpeakerId>('raka');
  const [customMood, setCustomMood] = useState<CharacterMood | 'auto'>('auto');
  const [customShot, setCustomShot] = useState<CameraShotType | 'auto'>('auto');
  const [customSfx, setCustomSfx] = useState<SoundEffectType>('laugh');
  const [customBacksound, setCustomBacksound] =
    useState<BacksoundMood>('campus');
  const [customText, setCustomText] = useState<string>('');
  const [customPreviewLine, setCustomPreviewLine] =
    useState<DialogueLine | null>(null);

  // Video export state
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<{
    currentLine: number;
    totalLines: number;
    actLabel: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedVideo, setExportedVideo] = useState<{
    url: string;
    filename: string;
    voiceWarning?: string;
  } | null>(null);
  const [exportScope, setExportScope] = useState<'all' | 'courtyard' | 'library'>(
    'all'
  );

  const postDelayTimerRef = useRef<number | null>(null);
  const speechCtrlRef = useRef<SpeechController | null>(null);
  const exportCancelRef = useRef<(() => void) | null>(null);

  const activeLine: DialogueLine = useMemo(() => {
    if (customPreviewLine) return customPreviewLine;
    return scriptLines[currentIndex] ?? scriptLines[0];
  }, [customPreviewLine, scriptLines, currentIndex]);

  // Load installed system Web Speech voices (zero-quota free TTS)
  useEffect(() => {
    const syncVoices = () => {
      const list = getAvailableVoices();
      if (list.length === 0) return;
      setVoices(list);
      const defaults = pickDefaultCharacterVoices(list);
      setRakaVoiceURI((prev) => prev || defaults.rakaVoiceURI);
      setNadiaVoiceURI((prev) => prev || defaults.nadiaVoiceURI);
    };

    syncVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', syncVoices);
      return () => {
        window.speechSynthesis.removeEventListener('voiceschanged', syncVoices);
      };
    }
  }, []);

  // Sync mute & backsound flags
  useEffect(() => {
    setMasterAudioMuted(!soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    setBacksoundEnabled(backsoundOn && soundEnabled);
  }, [backsoundOn, soundEnabled]);

  // Clean up object URL on unmount or replace
  useEffect(() => {
    return () => {
      if (exportedVideo?.url) URL.revokeObjectURL(exportedVideo.url);
    };
  }, [exportedVideo]);

  const clearLinePlayback = useCallback(() => {
    if (postDelayTimerRef.current !== null) {
      window.clearTimeout(postDelayTimerRef.current);
      postDelayTimerRef.current = null;
    }
    if (speechCtrlRef.current) {
      speechCtrlRef.current.cancel();
      speechCtrlRef.current = null;
    }
    setSpeechDucking(false);
  }, []);

  // Sync static background with active line when autoSwitchScene is active
  useEffect(() => {
    if (autoSwitchScene && !customPreviewLine) {
      setBackground(activeLine.suggestedScene);
    }
  }, [activeLine.suggestedScene, autoSwitchScene, customPreviewLine]);

  // Voice-driven dialogue execution: NEVER cuts off narration!
  // Shot/line advances strictly AFTER speech finishes + reaction SFX delay.
  useEffect(() => {
    if (isExporting) return;
    clearLinePlayback();

    const shouldSpeakNow = isPlaying || speakToken > 0;
    if (!shouldSpeakNow) {
      setActiveWordIndex(-1);
      if (!isPlaying) stopBacksound();
      return;
    }

    if (soundEnabled && backsoundOn) {
      startBacksound(activeLine.backsound);
    } else {
      stopBacksound();
    }

    if (soundEnabled && activeLine.introSfx && activeLine.introSfx !== 'none') {
      playContextualSfx(activeLine.introSfx);
    }

    let cancelled = false;

    const handleAfterSpeech = () => {
      if (cancelled) return;
      setSpeechDucking(false);

      if (
        soundEnabled &&
        activeLine.reactionSfx &&
        activeLine.reactionSfx !== 'none'
      ) {
        playContextualSfx(activeLine.reactionSfx);
      }

      if (isPlaying && !customPreviewLine) {
        postDelayTimerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          setCurrentIndex((prev) => {
            if (prev + 1 >= scriptLines.length) {
              setIsPlaying(false);
              stopBacksound();
              return prev;
            }
            return prev + 1;
          });
        }, Math.max(450, activeLine.postDelayMs));
      } else {
        // Single-shot line finished; keep backsound calm or stop after reaction
        postDelayTimerRef.current = window.setTimeout(() => {
          if (!cancelled && !isPlaying) stopBacksound();
        }, Math.max(600, activeLine.postDelayMs));
      }
    };

    if (
      !showBubble ||
      activeLine.speaker === 'none' ||
      activeLine.text.trim().length === 0
    ) {
      setActiveWordIndex(-1);
      handleAfterSpeech();
    } else {
      setTtsError(null);
      setSpeechDucking(true);
      setActiveWordIndex(0);

      speechCtrlRef.current = speakWithWordSync({
        text: activeLine.text,
        speaker: activeLine.speaker,
        mood: activeLine.mood,
        ttsMode,
        geminiVoiceName:
          activeLine.speaker === 'raka' ? rakaGeminiVoice : nadiaGeminiVoice,
        voiceURI:
          activeLine.speaker === 'raka' ? rakaVoiceURI : nadiaVoiceURI,
        rateMultiplier: speechRate,
        muted: !soundEnabled,
        onWordChange: (idx) => {
          if (!cancelled) setActiveWordIndex(idx);
        },
        onFinish: () => {
          if (!cancelled) handleAfterSpeech();
        },
        onError: (msg) => {
          if (!cancelled) setTtsError(msg);
        },
      });
    }

    return () => {
      cancelled = true;
      clearLinePlayback();
    };
  }, [
    isPlaying,
    speakToken,
    currentIndex,
    customPreviewLine,
    activeLine,
    showBubble,
    soundEnabled,
    backsoundOn,
    ttsMode,
    rakaGeminiVoice,
    nadiaGeminiVoice,
    rakaVoiceURI,
    nadiaVoiceURI,
    speechRate,
    scriptLines,
    isExporting,
    clearLinePlayback,
  ]);

  // Stop backsound when paused
  useEffect(() => {
    if (!isPlaying && speakToken === 0 && !isExporting) {
      stopBacksound();
    }
  }, [isPlaying, speakToken, isExporting]);

  const handleTogglePlay = useCallback(async () => {
    if (isExporting || isPreparingBatch) return;
    setCustomPreviewLine(null);
    setShowBubble(true);

    if (isPlaying) {
      clearLinePlayback();
      stopBacksound();
      setSpeakToken(0);
      setIsPlaying(false);
      return;
    }

    if (ttsMode === 'gemini') {
      const needsPrep = scriptLines.some(
        (l) =>
          !hasCachedSpeechClip({
            text: l.text,
            speaker: l.speaker,
            mood: l.mood,
            voiceName:
              l.speaker === 'raka' ? rakaGeminiVoice : nadiaGeminiVoice,
          })
      );

      if (needsPrep) {
        setIsPreparingBatch(true);
        setTtsError(null);
        try {
          await prepareBatchRoleVoices({
            lines: scriptLines,
            rakaVoiceName: rakaGeminiVoice,
            nadiaVoiceName: nadiaGeminiVoice,
          });
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Gagal menyiapkan suara AI batch.';
          setTtsError(msg);
        } finally {
          setIsPreparingBatch(false);
        }
      }
    }

    if (currentIndex >= scriptLines.length - 1) {
      setCurrentIndex(0);
    }
    setIsPlaying(true);
  }, [
    currentIndex,
    scriptLines,
    isPlaying,
    isExporting,
    isPreparingBatch,
    ttsMode,
    rakaGeminiVoice,
    nadiaGeminiVoice,
    clearLinePlayback,
  ]);

  const handleNext = useCallback(() => {
    if (isExporting) return;
    setCustomPreviewLine(null);
    setShowBubble(true);
    setCurrentIndex((prev) => (prev + 1 < scriptLines.length ? prev + 1 : 0));
    if (!isPlaying) setSpeakToken((t) => t + 1);
  }, [scriptLines.length, isPlaying, isExporting]);

  const handlePrev = useCallback(() => {
    if (isExporting) return;
    setCustomPreviewLine(null);
    setShowBubble(true);
    setCurrentIndex((prev) =>
      prev - 1 >= 0 ? prev - 1 : scriptLines.length - 1
    );
    if (!isPlaying) setSpeakToken((t) => t + 1);
  }, [scriptLines.length, isPlaying, isExporting]);

  const handleRestart = useCallback(async () => {
    if (isExporting || isPreparingBatch) return;
    setCustomPreviewLine(null);
    setShowBubble(true);

    if (ttsMode === 'gemini') {
      const needsPrep = scriptLines.some(
        (l) =>
          !hasCachedSpeechClip({
            text: l.text,
            speaker: l.speaker,
            mood: l.mood,
            voiceName:
              l.speaker === 'raka' ? rakaGeminiVoice : nadiaGeminiVoice,
          })
      );

      if (needsPrep) {
        setIsPreparingBatch(true);
        setTtsError(null);
        try {
          await prepareBatchRoleVoices({
            lines: scriptLines,
            rakaVoiceName: rakaGeminiVoice,
            nadiaVoiceName: nadiaGeminiVoice,
          });
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Gagal menyiapkan suara AI batch.';
          setTtsError(msg);
        } finally {
          setIsPreparingBatch(false);
        }
      }
    }

    setCurrentIndex(0);
    setIsPlaying(true);
  }, [
    isExporting,
    isPreparingBatch,
    ttsMode,
    scriptLines,
    rakaGeminiVoice,
    nadiaGeminiVoice,
  ]);

  const handleJumpToLine = useCallback(
    (index: number) => {
      if (isExporting) return;
      setCustomPreviewLine(null);
      setShowBubble(true);
      setCurrentIndex(index);
      if (!isPlaying) setSpeakToken((t) => t + 1);
    },
    [isPlaying, isExporting]
  );

  const handleManualBackground = useCallback((scene: BackgroundScene) => {
    setAutoSwitchScene(false);
    setBackground(scene);
  }, []);

  const handleJumpAct = useCallback(
    (actScene: BackgroundScene) => {
      if (isExporting) return;
      setCustomPreviewLine(null);
      setShowBubble(true);
      setAutoSwitchScene(true);
      setBackground(actScene);
      const targetIndex = scriptLines.findIndex(
        (line) => line.suggestedScene === actScene
      );
      if (targetIndex >= 0) {
        setCurrentIndex(targetIndex);
        if (!isPlaying) setSpeakToken((t) => t + 1);
      }
    },
    [scriptLines, isPlaying, isExporting]
  );

  const handleToggleSilentTest = useCallback(() => {
    setIsPlaying(false);
    setSpeakToken(0);
    clearLinePlayback();
    stopBacksound();
    setShowBubble((prev) => !prev);
  }, [clearLinePlayback]);

  const handlePreviewCustomLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (isExporting) return;
    setIsPlaying(false);
    const trimmed = customText.trim();
    const resolved = resolveContextualExpressions({
      speaker: customSpeaker,
      text: trimmed,
      explicitMood: customMood,
      explicitShot: customShot,
      sfx: customSfx,
      backsound: customBacksound,
    });

    if (customSpeaker === 'none' || trimmed.length === 0) {
      setShowBubble(false);
      setCustomPreviewLine({
        id: `custom-silent-${Date.now()}`,
        act: 'Uji Dialog Kustom',
        suggestedScene: background,
        backsound: customBacksound,
        cameraShot: resolved.cameraShot,
        speaker: 'none',
        mood: 'idle',
        rakaExpression: resolved.rakaExpression,
        nadiaExpression: resolved.nadiaExpression,
        text: '',
        sfxCue: resolved.suggestedCue ?? 'HENYAP...',
        introSfx: customSfx === 'none' ? 'cricket' : customSfx,
        postDelayMs: 1800,
      });
      setSpeakToken((t) => t + 1);
      return;
    }

    setShowBubble(true);
    setCustomPreviewLine({
      id: `custom-${Date.now()}`,
      act: 'Uji Dialog Kustom',
      suggestedScene: background,
      backsound: customBacksound,
      cameraShot: resolved.cameraShot,
      speaker: customSpeaker,
      mood: resolved.speakerMood,
      rakaExpression: resolved.rakaExpression,
      nadiaExpression: resolved.nadiaExpression,
      text: trimmed,
      sfxCue: resolved.suggestedCue,
      introSfx:
        customSfx === 'mencekam' || customSfx === 'creepy' || customSfx === 'gasp'
          ? customSfx
          : undefined,
      reactionSfx:
        customSfx === 'laugh' ||
        customSfx === 'applause' ||
        customSfx === 'boo' ||
        customSfx === 'kocak'
          ? customSfx
          : undefined,
      postDelayMs: 1300,
    });
    setSpeakToken((t) => t + 1);
  };

  const handleAddToScript = () => {
    const trimmed = customText.trim();
    if (customSpeaker !== 'none' && trimmed.length === 0) return;

    const resolved = resolveContextualExpressions({
      speaker: customSpeaker,
      text: trimmed,
      explicitMood: customMood,
      explicitShot: customShot,
      sfx: customSfx,
      backsound: customBacksound,
    });

    const newLine: DialogueLine = {
      id: `line-custom-${Date.now()}`,
      act:
        background === 'courtyard'
          ? 'Babak 1 · Halaman Kampus'
          : 'Babak 2 · Perpustakaan Kampus',
      suggestedScene: background,
      backsound: customBacksound,
      cameraShot: resolved.cameraShot,
      speaker: customSpeaker,
      mood: customSpeaker === 'none' ? 'idle' : resolved.speakerMood,
      rakaExpression: resolved.rakaExpression,
      nadiaExpression: resolved.nadiaExpression,
      text: customSpeaker === 'none' ? '' : trimmed,
      sfxCue: resolved.suggestedCue,
      introSfx:
        customSpeaker === 'none'
          ? customSfx === 'none'
            ? 'cricket'
            : customSfx
          : customSfx === 'mencekam' ||
            customSfx === 'creepy' ||
            customSfx === 'gasp'
          ? customSfx
          : undefined,
      reactionSfx:
        customSpeaker !== 'none' &&
        (customSfx === 'laugh' ||
          customSfx === 'applause' ||
          customSfx === 'boo' ||
          customSfx === 'kocak')
          ? customSfx
          : undefined,
      postDelayMs: 1300,
    };

    setScriptLines((prev) => {
      const updated = [...prev, newLine];
      setCurrentIndex(updated.length - 1);
      return updated;
    });
    setCustomPreviewLine(null);
    setShowBubble(true);
    setCustomText('');
    setSpeakToken((t) => t + 1);
  };

  const handleClearCustomPreview = () => {
    setIsPlaying(false);
    setSpeakToken(0);
    clearLinePlayback();
    stopBacksound();
    setCustomPreviewLine(null);
    setShowBubble(false);
  };

  const handleStartVideoExport = async () => {
    if (isExporting) return;
    setIsPlaying(false);
    setSpeakToken(0);
    clearLinePlayback();
    stopBacksound();
    setExportError(null);
    if (exportedVideo?.url) {
      URL.revokeObjectURL(exportedVideo.url);
      setExportedVideo(null);
    }

    const linesToExport =
      exportScope === 'all'
        ? scriptLines
        : scriptLines.filter((l) => l.suggestedScene === exportScope);

    if (linesToExport.length === 0) {
      setExportError('Tidak ada baris adegan yang dipilih untuk diekspor.');
      return;
    }

    setIsExporting(true);
    setExportProgress({
      currentLine: 1,
      totalLines: linesToExport.length,
      actLabel: linesToExport[0].act,
    });

    const job = exportStageVideo({
      lines: linesToExport,
      aspectRatio,
      fixedBackground: background,
      autoSwitchScene: exportScope === 'all' ? true : false,
      ttsMode,
      rakaGeminiVoice,
      nadiaGeminiVoice,
      rakaVoiceURI,
      nadiaVoiceURI,
      rateMultiplier: speechRate,
      enableBacksound: backsoundOn,
      onProgress: (info) => setExportProgress(info),
    });

    exportCancelRef.current = job.cancel;

    try {
      const result = await job.promise;
      const url = URL.createObjectURL(result.blob);
      setExportedVideo({
        url,
        filename: result.filename,
        voiceWarning: result.voiceWarning,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal mengekspor video.';
      if (!msg.includes('dibatalkan')) {
        setExportError(msg);
      }
    } finally {
      setIsExporting(false);
      setExportProgress(null);
      exportCancelRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportCancelRef.current?.();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleNext, handlePrev]);

  const speakerLabel =
    !showBubble || activeLine.speaker === 'none'
      ? 'Hening (Tanpa Balon)'
      : activeLine.speaker === 'raka'
      ? 'Raka berbicara'
      : 'Nadia berbicara';

  const indonesianFirstVoices = useMemo(() => {
    const sorted = [...voices].sort((a, b) => {
      const aId = a.lang.toLowerCase().startsWith('id') ? 0 : 1;
      const bId = b.lang.toLowerCase().startsWith('id') ? 0 : 1;
      if (aId !== bId) return aId - bId;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [voices]);

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#18181B]">
      {/* ============================================================
          TOP BAR CONTRACT: 3 Zones (Wordmark — 4 Nav Links — 1 CTA)
          ============================================================ */}
      <header className="border-b border-[#18181B]/12 bg-[#FAF8F3]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <a
            href="#panggung"
            className="font-display text-lg font-extrabold tracking-tight text-[#18181B] whitespace-nowrap shrink-0"
          >
            Raka &amp; Nadia
          </a>

          <nav
            aria-label="Navigasi adegan"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#52525B]"
          >
            <button
              type="button"
              onClick={() => handleJumpAct('courtyard')}
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Babak Kampus
            </button>
            <button
              type="button"
              onClick={() => handleJumpAct('library')}
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Babak Perpustakaan
            </button>
            <a
              href="#uji-dialog"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Uji Dialog
            </a>
            <a
              href="#ekspor-video"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Ekspor Video
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={isExporting || isPreparingBatch}
              className="inline-flex items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] active:translate-y-[1px] disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPreparingBatch ? (
                <>
                  <Play className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                  <span>Menyiapkan Suara...</span>
                </>
              ) : isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Jeda Adegan</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Putar Adegan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-6 space-y-6">
        {/* ============================================================
            STAGE VIEWPORT (FOCAL ANCHOR: 16:9 OR 9:16)
            ============================================================ */}
        <section id="panggung" aria-label="Panggung Dialog Komedi">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#18181B] text-balance">
              Panggung Komedi Kampus
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#52525B] tabular-nums">
              <span className="font-semibold text-[#18181B]">
                {customPreviewLine
                  ? 'Pratinjau Kustom'
                  : `Baris ${String(currentIndex + 1).padStart(2, '0')} / ${String(
                      scriptLines.length
                    ).padStart(2, '0')}`}
              </span>
              <span aria-hidden="true">·</span>
              <span>{SHOT_LABELS[activeLine.cameraShot]}</span>
              <span aria-hidden="true">·</span>
              <span>{aspectRatio}</span>
              <span aria-hidden="true">·</span>
              <span>{speakerLabel}</span>
            </div>
          </div>

          <CharacterStage
            background={background}
            aspectRatio={aspectRatio}
            currentLine={activeLine}
            showBubble={showBubble}
            activeWordIndex={activeWordIndex}
          />

          {/* ============================================================
              COMPACT PLAYBACK, RATIO, AUDIO & STAGE CONTROL BAR
              ============================================================ */}
          <div className="mt-4 space-y-3 rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-3 sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              {/* Transport Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={isExporting}
                  aria-label="Baris sebelumnya"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#F4F1EA] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SkipBack className="h-4 w-4" aria-hidden="true" />
                  <span>Sebelumnya</span>
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={isExporting || isPreparingBatch}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-4 py-2 text-xs font-bold text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPreparingBatch ? (
                    <>
                      <Play className="h-4 w-4 animate-pulse" aria-hidden="true" />
                      <span>Menyiapkan Suara (2x TTS)...</span>
                    </>
                  ) : isPlaying ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      <span>Jeda</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Putar Otomatis</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleNext}
                  disabled={isExporting}
                  aria-label="Baris berikutnya"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#F4F1EA] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={handleRestart}
                  disabled={isExporting}
                  aria-label="Ulangi dari awal"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#18181B]/20 bg-transparent px-3 py-2 text-xs font-medium text-[#52525B] hover:border-[#18181B]/40 hover:text-[#18181B] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ulangi</span>
                </button>
              </div>

              {/* Aspect Ratio, Backdrop Switcher, Audio & Voice Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {/* 16:9 / 9:16 Aspect Ratio Switcher */}
                <div
                  role="group"
                  aria-label="Pilih rasio panggung"
                  className="inline-flex items-center rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
                >
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setAspectRatio('16:9')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      aspectRatio === '16:9'
                        ? 'bg-white text-[#18181B] shadow-sm'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>16:9</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setAspectRatio('9:16')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      aspectRatio === '9:16'
                        ? 'bg-white text-[#18181B] shadow-sm'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>9:16</span>
                  </button>
                </div>

                {/* Background Segmented Control */}
                <div
                  role="group"
                  aria-label="Pilih latar statis"
                  className="inline-flex items-center rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
                >
                  <button
                    type="button"
                    onClick={() => handleManualBackground('courtyard')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      background === 'courtyard'
                        ? 'bg-white text-[#18181B] shadow-sm'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kampus</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleManualBackground('library')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      background === 'library'
                        ? 'bg-white text-[#18181B] shadow-sm'
                        : 'text-[#52525B] hover:text-[#18181B]'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Perpustakaan</span>
                  </button>
                </div>

                {/* Silent Pause / Clear Bubble Toggle */}
                <button
                  type="button"
                  onClick={handleToggleSilentTest}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !showBubble
                      ? 'border-[#18181B] bg-[#18181B] text-white'
                      : 'border-[#18181B]/25 bg-white text-[#18181B] hover:border-[#18181B]'
                  }`}
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{showBubble ? 'Sembunyikan Balon' : 'Tampilkan Balon'}</span>
                </button>

                {/* Backsound Toggle */}
                <button
                  type="button"
                  onClick={() => setBacksoundOn((prev) => !prev)}
                  aria-pressed={backsoundOn}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    backsoundOn
                      ? 'border-[#18181B]/25 bg-white text-[#18181B] hover:border-[#18181B]'
                      : 'border-[#18181B]/15 bg-[#ECE7DC] text-[#71717A]'
                  }`}
                >
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Backsound</span>
                </button>

                {/* Mute / TTS + SFX Cue */}
                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  aria-pressed={soundEnabled}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {soundEnabled ? (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-[#D9482B]" aria-hidden="true" />
                      <span>Suara &amp; FX</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-3.5 w-3.5 text-[#71717A]" aria-hidden="true" />
                      <span>Bisu</span>
                    </>
                  )}
                </button>

                {/* TTS Voice Settings toggle */}
                <button
                  type="button"
                  onClick={() => setShowVoicePanel((v) => !v)}
                  aria-expanded={showVoicePanel}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showVoicePanel
                      ? 'border-[#18181B] bg-[#18181B] text-white'
                      : 'border-[#18181B]/25 bg-white text-[#18181B] hover:border-[#18181B]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Suara TTS</span>
                </button>
              </div>
            </div>

            {/* Expressive Gemini AI Voice & Browser Fallback Panel */}
            {showVoicePanel && (
              <div className="border-t border-[#18181B]/12 pt-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Pilih mesin suara"
                    className="inline-flex items-center rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        clearGeminiCooldown();
                        setTtsMode('gemini');
                        setTtsError(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        ttsMode === 'gemini'
                          ? 'bg-white text-[#18181B] shadow-sm'
                          : 'text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      Suara AI Ekspresif (Natural)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTtsMode('browser');
                        setTtsError(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        ttsMode === 'browser'
                          ? 'bg-white text-[#18181B] shadow-sm'
                          : 'text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      Suara Browser (Cadangan)
                    </button>
                  </div>

                  <p className="text-xs text-[#52525B]">
                    {ttsMode === 'gemini'
                      ? 'Akting suara natural sesuai emosi panik, datar, seram & gender karakter.'
                      : 'Menggunakan suara bawaan sistem tanpa kuota server.'}
                  </p>
                </div>

                {ttsError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D9482B]/40 bg-[#FFF3F0] px-3 py-2 text-xs text-[#9F2D18]"
                  >
                    <span>{ttsError}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTtsMode('browser');
                        setTtsError(null);
                      }}
                      className="font-bold underline hover:no-underline cursor-pointer shrink-0"
                    >
                      Pakai Suara Browser
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="raka-voice-select"
                        className="text-xs font-semibold text-[#52525B]"
                      >
                        Raka (Suara Pria)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setTtsError(null);
                          speakWithWordSync({
                            text: 'Gawat Nadia! Daftar pustaka skripsiku hilang sepuluh halaman!',
                            speaker: 'raka',
                            mood: 'panic',
                            ttsMode,
                            geminiVoiceName: rakaGeminiVoice,
                            voiceURI: rakaVoiceURI,
                            rateMultiplier: speechRate,
                            muted: false,
                            onWordChange: () => {},
                            onFinish: () => {},
                            onError: (msg) => setTtsError(msg),
                          });
                        }}
                        className="text-[11px] font-bold text-[#D9482B] hover:underline cursor-pointer"
                      >
                        Tes Suara Pria
                      </button>
                    </div>

                    {ttsMode === 'gemini' ? (
                      <select
                        id="raka-voice-select"
                        value={rakaGeminiVoice}
                        onChange={(e) => setRakaGeminiVoice(e.target.value)}
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {GEMINI_MALE_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id="raka-voice-select"
                        value={rakaVoiceURI}
                        onChange={(e) => setRakaVoiceURI(e.target.value)}
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {indonesianFirstVoices.length === 0 ? (
                          <option value="">Suara Pria Bawaan (id-ID)</option>
                        ) : (
                          indonesianFirstVoices.map((v) => (
                            <option key={v.voiceURI} value={v.voiceURI}>
                              [{getVoiceGenderTag(v.name)}] {v.name} ({v.lang})
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="nadia-voice-select"
                        className="text-xs font-semibold text-[#52525B]"
                      >
                        Nadia (Suara Wanita)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setTtsError(null);
                          speakWithWordSync({
                            text: 'Raka, coba tenang dulu. Filenya ada di folder unduhan, bukan di dunia lain.',
                            speaker: 'nadia',
                            mood: 'deadpan',
                            ttsMode,
                            geminiVoiceName: nadiaGeminiVoice,
                            voiceURI: nadiaVoiceURI,
                            rateMultiplier: speechRate,
                            muted: false,
                            onWordChange: () => {},
                            onFinish: () => {},
                            onError: (msg) => setTtsError(msg),
                          });
                        }}
                        className="text-[11px] font-bold text-[#2D6A4F] hover:underline cursor-pointer"
                      >
                        Tes Suara Wanita
                      </button>
                    </div>

                    {ttsMode === 'gemini' ? (
                      <select
                        id="nadia-voice-select"
                        value={nadiaGeminiVoice}
                        onChange={(e) => setNadiaGeminiVoice(e.target.value)}
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {GEMINI_FEMALE_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id="nadia-voice-select"
                        value={nadiaVoiceURI}
                        onChange={(e) => setNadiaVoiceURI(e.target.value)}
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {indonesianFirstVoices.length === 0 ? (
                          <option value="">Suara Wanita Bawaan (id-ID)</option>
                        ) : (
                          indonesianFirstVoices.map((v) => (
                            <option key={v.voiceURI} value={v.voiceURI}>
                              [{getVoiceGenderTag(v.name)}] {v.name} ({v.lang})
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="tts-speed-range"
                      className="block text-xs font-semibold text-[#52525B] mb-1 tabular-nums"
                    >
                      Kecepatan Bicara ({speechRate.toFixed(2)}x)
                    </label>
                    <input
                      id="tts-speed-range"
                      type="range"
                      min="0.8"
                      max="1.25"
                      step="0.05"
                      value={speechRate}
                      onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                      className="w-full accent-[#D9482B] cursor-pointer mt-1.5"
                    />
                  </div>
                </div>

                {/* Quick Contextual SFX Soundboard */}
                <div>
                  <span className="block text-xs font-semibold text-[#52525B] mb-1.5">
                    Uji Cepat Efek Suara Panggung
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {SFX_LABELS.filter((s) => s.id !== 'none').map((sfx) => (
                      <button
                        key={sfx.id}
                        type="button"
                        onClick={() => playContextualSfx(sfx.id)}
                        className="rounded-md border border-[#18181B]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {sfx.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {!showVoicePanel && ttsError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D9482B]/40 bg-[#FFF3F0] px-3 py-2 text-xs text-[#9F2D18]"
              >
                <span>{ttsError}</span>
                <button
                  type="button"
                  onClick={() => setShowVoicePanel(true)}
                  className="font-bold underline hover:no-underline cursor-pointer shrink-0"
                >
                  Atur Suara TTS
                </button>
              </div>
            )}
          </div>
        </section>

        {/* ============================================================
            VIDEO EXPORT PANEL (16:9 & 9:16 WITH SYNCED WORD HIGHLIGHT + FX)
            ============================================================ */}
        <section
          id="ekspor-video"
          className="rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-[#18181B]">
                Ekspor Video Adegan
              </h2>
              <p className="mt-1 text-sm text-[#52525B]">
                Rekam otomatis sesuai rasio panggung aktif ({aspectRatio}), sinkron dengan narasi suara tanpa terpotong, highlight kata per kata, backsound, dan efek penonton.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                aria-label="Pilih cakupan ekspor video"
                value={exportScope}
                disabled={isExporting}
                onChange={(e) =>
                  setExportScope(
                    e.target.value as 'all' | 'courtyard' | 'library'
                  )
                }
                className="min-h-[40px] rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#18181B]"
              >
                <option value="all">Semua Babak ({scriptLines.length} baris)</option>
                <option value="courtyard">Babak 1 · Halaman Kampus</option>
                <option value="library">Babak 2 · Perpustakaan</option>
              </select>

              {!isExporting ? (
                <button
                  type="button"
                  onClick={handleStartVideoExport}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-4 py-2 text-xs font-bold text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  <span>Ekspor Video ({aspectRatio})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white hover:bg-[#C23B20] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Batalkan Ekspor</span>
                </button>
              )}
            </div>
          </div>

          {isExporting && exportProgress && (
            <div className="mt-4 rounded-lg border border-[#18181B]/20 bg-white p-3.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#18181B] tabular-nums">
                <span>
                  Merekam baris {exportProgress.currentLine} dari{' '}
                  {exportProgress.totalLines} · {exportProgress.actLabel}
                </span>
                <span>
                  {Math.round(
                    (exportProgress.currentLine / exportProgress.totalLines) *
                      100
                  )}
                  %
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#ECE7DC]">
                <div
                  className="h-full bg-[#D9482B] transition-all duration-300"
                  style={{
                    width: `${
                      (exportProgress.currentLine / exportProgress.totalLines) *
                      100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {exportError && (
            <p className="mt-3 text-xs font-semibold text-[#D9482B]">
              {exportError}
            </p>
          )}

          {exportedVideo && (
            <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#18181B]/20 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#18181B]">
                  Video siap diunduh ({exportedVideo.filename})
                </p>
                {exportedVideo.voiceWarning && (
                  <p className="mt-1 text-xs font-medium text-[#9F2D18]">
                    {exportedVideo.voiceWarning}
                  </p>
                )}
                <video
                  src={exportedVideo.url}
                  controls
                  className="mt-2 max-h-56 rounded-lg border border-[#18181B]/20 bg-black"
                />
              </div>
              <a
                href={exportedVideo.url}
                download={exportedVideo.filename}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Unduh Video</span>
              </a>
            </div>
          )}
        </section>

        {/* ============================================================
            LOWER WORKSPACE: CUSTOM LINE TESTER + SCRIPT TIMELINE
            ============================================================ */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Custom Line Tester */}
          <section
            id="uji-dialog"
            className="lg:col-span-5 rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5"
          >
            <h2 className="font-display text-lg font-bold text-[#18181B]">
              Uji Dialog &amp; Efek Kustom
            </h2>
            <p className="mt-1 text-sm text-[#52525B]">
              Uji sinkronisasi suara TTS, highlight kata, balon bicara, dan efek suara kontekstual.
            </p>

            <form onSubmit={handlePreviewCustomLine} className="mt-4 space-y-4">
              <div>
                <span className="block text-xs font-semibold text-[#52525B] mb-1.5">
                  Pembicara Aktif
                </span>
                <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#18181B]/15 bg-[#ECE7DC] p-1">
                  {(
                    [
                      { id: 'raka', label: 'Raka' },
                      { id: 'nadia', label: 'Nadia' },
                      { id: 'none', label: 'Hening' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setCustomSpeaker(opt.id);
                        setCustomMood('auto');
                      }}
                      className={`rounded-md px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        customSpeaker === opt.id
                          ? 'bg-white text-[#18181B] shadow-sm'
                          : 'text-[#52525B] hover:text-[#18181B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {customSpeaker !== 'none' && (
                <div>
                  <span className="block text-xs font-semibold text-[#52525B] mb-1.5">
                    Ekspresi Karakter
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(customSpeaker === 'raka'
                      ? [
                          { id: 'auto', label: 'Otomatis (Konteks)' },
                          { id: 'panic', label: 'Panik / Teriak' },
                          { id: 'scared', label: 'Takut / Merinding' },
                          { id: 'sheepish', label: 'Canggung / Malu' },
                          { id: 'dramatic', label: 'Dramatis' },
                        ]
                      : [
                          { id: 'auto', label: 'Otomatis (Konteks)' },
                          { id: 'deadpan', label: 'Datar / Tenang' },
                          { id: 'smirk', label: 'Menyindir / Puas' },
                          { id: 'exasperated', label: 'Lelah / Hela Napas' },
                        ]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setCustomMood(m.id as CharacterMood | 'auto')
                        }
                        className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          customMood === m.id
                            ? 'border-[#18181B] bg-[#18181B] text-white'
                            : 'border-[#18181B]/20 bg-white text-[#52525B] hover:border-[#18181B]/50 hover:text-[#18181B]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="custom-shot-select"
                    className="block text-xs font-semibold text-[#52525B] mb-1"
                  >
                    Shot Kamera
                  </label>
                  <select
                    id="custom-shot-select"
                    value={customShot}
                    onChange={(e) =>
                      setCustomShot(e.target.value as CameraShotType | 'auto')
                    }
                    className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                  >
                    <option value="auto">Otomatis (Konteks)</option>
                    {Object.entries(SHOT_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="custom-sfx-select"
                    className="block text-xs font-semibold text-[#52525B] mb-1"
                  >
                    Efek Suara
                  </label>
                  <select
                    id="custom-sfx-select"
                    value={customSfx}
                    onChange={(e) =>
                      setCustomSfx(e.target.value as SoundEffectType)
                    }
                    className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                  >
                    {SFX_LABELS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="custom-bgmusic-select"
                    className="block text-xs font-semibold text-[#52525B] mb-1"
                  >
                    Backsound
                  </label>
                  <select
                    id="custom-bgmusic-select"
                    value={customBacksound}
                    onChange={(e) =>
                      setCustomBacksound(e.target.value as BacksoundMood)
                    }
                    className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                  >
                    {BACKSOUND_LABELS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-dialogue-input"
                  className="block text-xs font-semibold text-[#52525B] mb-1.5"
                >
                  Teks Dialog
                </label>
                <textarea
                  id="custom-dialogue-input"
                  rows={3}
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  disabled={customSpeaker === 'none'}
                  placeholder={
                    customSpeaker === 'none'
                      ? 'Mode hening: kedua karakter diam tanpa balon kata.'
                      : 'Tulis dialog komedi atau seram untuk Raka atau Nadia...'
                  }
                  className="w-full rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#18181B] focus:outline-none disabled:bg-[#ECE7DC] disabled:text-[#71717A]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isExporting}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white hover:bg-[#C23B20] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tampilkan &amp; Ucapkan</span>
                </button>

                <button
                  type="button"
                  onClick={handleAddToScript}
                  disabled={
                    isExporting ||
                    (customSpeaker !== 'none' && customText.trim().length === 0)
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:border-[#18181B] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah ke Naskah</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearCustomPreview}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-[#18181B]/20 bg-transparent px-3 py-2 text-xs font-medium text-[#52525B] hover:text-[#18181B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Kosongkan Balon
                </button>
              </div>
            </form>
          </section>

          {/* Script Line Selector */}
          <section
            id="daftar-naskah"
            className="lg:col-span-7 rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5"
          >
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-lg font-bold text-[#18181B]">
                Daftar Baris Naskah
              </h2>
              <span className="text-xs text-[#52525B] tabular-nums">
                {scriptLines.length} ketukan adegan
              </span>
            </div>

            <div className="mt-3 max-h-[380px] overflow-y-auto divide-y divide-[#18181B]/10 pr-1">
              {scriptLines.map((line, idx) => {
                const isActive = !customPreviewLine && idx === currentIndex;
                const speakerName =
                  line.speaker === 'raka'
                    ? 'Raka'
                    : line.speaker === 'nadia'
                    ? 'Nadia'
                    : 'Jeda Hening';
                const fxSummary = [line.introSfx, line.reactionSfx]
                  .filter((fx): fx is SoundEffectType => !!fx && fx !== 'none')
                  .map(
                    (fx) =>
                      SFX_LABELS.find((item) => item.id === fx)?.label ?? fx
                  )
                  .join(' · ');

                return (
                  <button
                    key={line.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() => handleJumpToLine(idx)}
                    className={`w-full text-left px-3 py-2.5 transition-colors flex items-start gap-3 cursor-pointer disabled:opacity-60 ${
                      isActive
                        ? 'bg-[#ECE7DC] text-[#18181B]'
                        : 'hover:bg-[#F1EDE4] text-[#3F3F46]'
                    }`}
                  >
                    <span className="mt-0.5 text-xs font-bold text-[#71717A] tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`font-bold ${
                            line.speaker === 'raka'
                              ? 'text-[#D9482B]'
                              : line.speaker === 'nadia'
                              ? 'text-[#2D6A4F]'
                              : 'text-[#71717A]'
                          }`}
                        >
                          {speakerName}
                        </span>
                        <span className="text-[#A1A1AA]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#71717A]">
                          {line.suggestedScene === 'courtyard'
                            ? 'Halaman Kampus'
                            : 'Perpustakaan'}
                        </span>
                        {fxSummary && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[#52525B]">{fxSummary}</span>
                          </>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm leading-snug text-[#18181B] line-clamp-2">
                        {line.speaker === 'none'
                          ? '(Hening sejenak — tanpa balon kata pada kedua karakter)'
                          : line.text}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
