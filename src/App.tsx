import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderPlus,
  Ghost,
  MessageSquarePlus,
  Monitor,
  Moon,
  Music,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Smartphone,
  Sofa,
  Square,
  Trash2,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CharacterStage } from './components/CharacterStage';
import { ComicStripGrid } from './components/ComicStripGrid';
import { CreateProjectModal } from './components/CreateProjectModal';
import { ManualVoiceSplitterModal } from './components/ManualVoiceSplitterModal';
import { PanelSliceModal } from './components/PanelSliceModal';
import { BUILTIN_PROJECTS } from './data/projects';
import type {
  BackgroundScene,
  BacksoundMood,
  CameraShotType,
  CharacterMood,
  ComicProject,
  DialogueLine,
  SoundEffectType,
  SpeakerId,
  StageAspectRatio,
} from './types/dialogue';
import { resolveContextualExpressions } from './utils/expressionContext';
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
  downloadAndCacheComicVoices,
  downloadFullComicWav,
  downloadLineWavToDevice,
  GEMINI_FEMALE_VOICES,
  GEMINI_MALE_VOICES,
  getAvailableVoices,
  getScriptCacheSummary,
  getVoiceGenderTag,
  hasCachedSpeechClip,
  hydratePermanentAudioCache,
  isGeminiInCooldown,
  isLeftCharacterSpeaker,
  isRightCharacterSpeaker,
  pickDefaultCharacterVoices,
  prefetchGeminiSpeechClip,
  speakWithWordSync,
  subscribeCacheChanges,
  type ActiveSpeakerId,
  type SpeechController,
  type TtsEngineMode,
} from './utils/ttsEngine';
import { exportStageVideo } from './utils/videoExporter';

const CUSTOM_PROJECTS_STORAGE_KEY = 'komik_studio_custom_projects_v1';
const CUSTOM_SCRIPTS_STORAGE_KEY = 'komik_studio_scripts_v1';
const ACTIVE_PROJECT_STORAGE_KEY = 'komik_studio_active_project_v1';
const PROJECT_VOICES_STORAGE_KEY = 'komik_studio_project_voices_v1';

const DEFAULT_PROJECT_ID = 'pocong-nyasar-pos-ronda';

const SHOT_LABELS: Record<CameraShotType, string> = {
  wide: 'Wide (Dua Karakter)',
  'closeup-raka': 'Zoom Wajah Raka',
  'closeup-nadia': 'Zoom Wajah Nadia',
  'closeup-suami': 'Zoom Wajah Suami',
  'closeup-istri': 'Zoom Wajah Istri',
  'closeup-jaka': 'Zoom Wajah Bang Jaka',
  'closeup-pocong': 'Zoom Wajah Mas Pocong',
  'punchline-zoom': 'Punchline Zoom-In',
  'camera-fourth-wall': 'Hadap Kamera (Punchline)',
  'object-book': 'Objek · Buku Anatomi',
  'object-printer': 'Objek · Printer Koperasi',
  'object-pdf': 'Objek · Layar PDF Skripsi',
  'object-lamp': 'Objek · Lampu Rak B-4',
  'object-phone': 'Objek · HP Berdering (ISTRI)',
};

const SFX_LABELS: Array<{ id: SoundEffectType; label: string }> = [
  { id: 'none', label: 'Tanpa Efek' },
  { id: 'kentongan', label: 'Kentongan Pos Ronda' },
  { id: 'pocong-loncat', label: 'Lompatan Pocong' },
  { id: 'piring-pecah', label: 'Piring Pecah (Dapur)' },
  { id: 'cekikikan', label: 'Cekikikan Perempuan' },
  { id: 'detak-jam', label: 'Detak Jam 02:13' },
  { id: 'telepon-dering', label: 'HP Berdering (ISTRI)' },
  { id: 'bisikan', label: 'Bisikan Mencekam' },
  { id: 'melotot', label: 'Istri Melotot!' },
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
  { id: 'horror-night', label: 'Horor Tengah Malam' },
  { id: 'comedy-home', label: 'Komedi Rumah Tangga' },
  { id: 'campus', label: 'Kampus Ceria' },
  { id: 'library', label: 'Perpustakaan Tenang' },
  { id: 'suspense', label: 'Tegangan / Creepy' },
  { id: 'none', label: 'Tanpa Backsound' },
];

interface StoredVoicePair {
  leftGemini: string;
  rightGemini: string;
  leftURI: string;
  rightURI: string;
}

function readStoredCustomProjects(): ComicProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ComicProject[]) : [];
  } catch {
    return [];
  }
}

function readStoredScripts(): Record<string, DialogueLine[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_SCRIPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, DialogueLine[]>)
      : {};
  } catch {
    return {};
  }
}

function readStoredActiveProjectId(): string {
  if (typeof window === 'undefined') return DEFAULT_PROJECT_ID;
  try {
    return (
      window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) ||
      DEFAULT_PROJECT_ID
    );
  } catch {
    return DEFAULT_PROJECT_ID;
  }
}

function readStoredProjectVoices(): Record<string, StoredVoicePair> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PROJECT_VOICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, StoredVoicePair>)
      : {};
  } catch {
    return {};
  }
}

function getSceneIcon(sceneId: BackgroundScene) {
  if (sceneId === 'pos-ronda' || sceneId === 'bedroom-night') return Moon;
  if (sceneId === 'gang-pisang') return Ghost;
  if (sceneId === 'under-bed-dark') return Eye;
  if (sceneId === 'living-room' || sceneId === 'family-room') return Sofa;
  if (sceneId === 'dining') return UtensilsCrossed;
  if (sceneId === 'library') return BookOpen;
  return Building2;
}

export default function App() {
  const [customProjects, setCustomProjects] = useState<ComicProject[]>(() =>
    readStoredCustomProjects()
  );
  const [savedScripts, setSavedScripts] = useState<
    Record<string, DialogueLine[]>
  >(() => readStoredScripts());
  const [activeProjectId, setActiveProjectId] = useState<string>(() =>
    readStoredActiveProjectId()
  );
  const [projectVoicesMap, setProjectVoicesMap] = useState<
    Record<string, StoredVoicePair>
  >(() => readStoredProjectVoices());
  const [showCreateProjectModal, setShowCreateProjectModal] =
    useState<boolean>(false);
  const [captionCopied, setCaptionCopied] = useState<boolean>(false);

  const allProjects = useMemo<ComicProject[]>(
    () => [...BUILTIN_PROJECTS, ...customProjects],
    [customProjects]
  );

  const activeProject = useMemo<ComicProject>(() => {
    return (
      allProjects.find((p) => p.id === activeProjectId) ??
      allProjects.find((p) => p.id === DEFAULT_PROJECT_ID) ??
      allProjects[0]
    );
  }, [allProjects, activeProjectId]);

  const scriptLines = useMemo<DialogueLine[]>(() => {
    const override = savedScripts[activeProject.id];
    if (override && override.length > 0) return override;
    return activeProject.lines;
  }, [savedScripts, activeProject]);

  const hasEditedScript = Boolean(savedScripts[activeProject.id]);

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [background, setBackground] = useState<BackgroundScene>(
    () => activeProject.scenes[0]?.id ?? 'living-room'
  );
  const [aspectRatio, setAspectRatio] = useState<StageAspectRatio>(
    () => activeProject.defaultAspectRatio
  );
  const [autoSwitchScene, setAutoSwitchScene] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [backsoundOn, setBacksoundOn] = useState<boolean>(true);
  const [showBubble, setShowBubble] = useState<boolean>(true);
  const [activeWordIndex, setActiveWordIndex] = useState<number>(-1);
  const [isPrePause, setIsPrePause] = useState<boolean>(false);
  const [speakToken, setSpeakToken] = useState<number>(0);

  // Expressive Gemini AI Voice & Permanent Cache Settings
  const [ttsMode, setTtsMode] = useState<TtsEngineMode>('gemini');
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState<number>(0);
  const [isCachingAll, setIsCachingAll] = useState<boolean>(false);
  const [cacheProgress, setCacheProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [downloadingLineId, setDownloadingLineId] = useState<string | null>(
    null
  );
  const [isDownloadingComicWav, setIsDownloadingComicWav] =
    useState<boolean>(false);
  const [showManualSplitter, setShowManualSplitter] = useState<boolean>(false);
  const [splitterSpeaker, setSplitterSpeaker] = useState<ActiveSpeakerId>(
    activeProject.leftCharacter.id
  );
  const [editingPanelSlice, setEditingPanelSlice] = useState<{
    line: DialogueLine;
    panelIndex: number;
  } | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [showVoicePanel, setShowVoicePanel] = useState<boolean>(false);

  // Active voices resolved per project
  const activeVoicePair: StoredVoicePair = useMemo(() => {
    const stored = projectVoicesMap[activeProject.id];
    const browserDefaults =
      voices.length > 0
        ? pickDefaultCharacterVoices(voices)
        : { rakaVoiceURI: '', nadiaVoiceURI: '' };
    return {
      leftGemini:
        stored?.leftGemini || activeProject.leftCharacter.defaultGeminiVoice,
      rightGemini:
        stored?.rightGemini || activeProject.rightCharacter.defaultGeminiVoice,
      leftURI: stored?.leftURI || browserDefaults.rakaVoiceURI,
      rightURI: stored?.rightURI || browserDefaults.nadiaVoiceURI,
    };
  }, [projectVoicesMap, activeProject, voices]);

  const leftGeminiVoice = activeVoicePair.leftGemini;
  const rightGeminiVoice = activeVoicePair.rightGemini;
  const leftVoiceURI = activeVoicePair.leftURI;
  const rightVoiceURI = activeVoicePair.rightURI;

  const updateActiveVoiceField = useCallback(
    (patch: Partial<StoredVoicePair>) => {
      setProjectVoicesMap((prev) => {
        const current = prev[activeProject.id] ?? {
          leftGemini: activeProject.leftCharacter.defaultGeminiVoice,
          rightGemini: activeProject.rightCharacter.defaultGeminiVoice,
          leftURI: '',
          rightURI: '',
        };
        const nextMap = {
          ...prev,
          [activeProject.id]: { ...current, ...patch },
        };
        try {
          window.localStorage.setItem(
            PROJECT_VOICES_STORAGE_KEY,
            JSON.stringify(nextMap)
          );
        } catch {
          // ignore storage quota errors
        }
        return nextMap;
      });
    },
    [activeProject]
  );

  // Custom line tester state
  const [customSpeaker, setCustomSpeaker] = useState<SpeakerId>(
    () => activeProject.leftCharacter.id
  );
  const [customMood, setCustomMood] = useState<CharacterMood | 'auto'>('auto');
  const [customShot, setCustomShot] = useState<CameraShotType | 'auto'>('auto');
  const [customSfx, setCustomSfx] = useState<SoundEffectType>(() =>
    activeProject.castMode === 'horor-kocak'
      ? 'kentongan'
      : activeProject.id === 'jangan-lihat-ke-belakang'
      ? 'cekikikan'
      : activeProject.castMode === 'pasutri'
      ? 'melotot'
      : 'laugh'
  );
  const [customBacksound, setCustomBacksound] = useState<BacksoundMood>(() =>
    activeProject.id === 'jangan-lihat-ke-belakang' ||
    activeProject.castMode === 'horor-kocak'
      ? 'horror-night'
      : activeProject.castMode === 'pasutri'
      ? 'comedy-home'
      : 'campus'
  );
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
  const [exportScope, setExportScope] = useState<'all' | BackgroundScene>(
    'all'
  );

  const preDelayTimerRef = useRef<number | null>(null);
  const postDelayTimerRef = useRef<number | null>(null);
  const speechCtrlRef = useRef<SpeechController | null>(null);
  const exportCancelRef = useRef<(() => void) | null>(null);

  // Persist custom projects & scripts
  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_PROJECTS_STORAGE_KEY,
        JSON.stringify(customProjects)
      );
    } catch {
      // ignore storage errors
    }
  }, [customProjects]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_SCRIPTS_STORAGE_KEY,
        JSON.stringify(savedScripts)
      );
    } catch {
      // ignore storage errors
    }
  }, [savedScripts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, activeProject.id);
    } catch {
      // ignore storage errors
    }
  }, [activeProject.id]);

  const activeLine: DialogueLine = useMemo(() => {
    if (customPreviewLine) return customPreviewLine;
    return scriptLines[currentIndex] ?? scriptLines[0];
  }, [customPreviewLine, scriptLines, currentIndex]);

  const cacheSummary = useMemo(() => {
    void cacheVersion;
    return getScriptCacheSummary({
      lines: scriptLines,
      rakaVoiceName: leftGeminiVoice,
      nadiaVoiceName: rightGeminiVoice,
    });
  }, [scriptLines, leftGeminiVoice, rightGeminiVoice, cacheVersion]);

  // Subscribe to permanent IndexedDB cache updates & hydrate on startup / project / voice change
  useEffect(() => {
    const unsubscribe = subscribeCacheChanges(() => {
      setCacheVersion((v) => v + 1);
    });
    void hydratePermanentAudioCache({
      lines: scriptLines,
      rakaVoiceName: leftGeminiVoice,
      nadiaVoiceName: rightGeminiVoice,
    });
    return unsubscribe;
  }, [scriptLines, leftGeminiVoice, rightGeminiVoice]);

  // Load installed system Web Speech voices (zero-quota free TTS)
  useEffect(() => {
    const syncVoices = () => {
      const list = getAvailableVoices();
      if (list.length === 0) return;
      setVoices(list);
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
    if (preDelayTimerRef.current !== null) {
      window.clearTimeout(preDelayTimerRef.current);
      preDelayTimerRef.current = null;
    }
    if (postDelayTimerRef.current !== null) {
      window.clearTimeout(postDelayTimerRef.current);
      postDelayTimerRef.current = null;
    }
    if (speechCtrlRef.current) {
      speechCtrlRef.current.cancel();
      speechCtrlRef.current = null;
    }
    setIsPrePause(false);
    setSpeechDucking(false);
  }, []);

  const handleSelectProject = useCallback(
    (nextProject: ComicProject) => {
      if (isExporting) return;
      setIsPlaying(false);
      setSpeakToken(0);
      clearLinePlayback();
      stopBacksound();

      setActiveProjectId(nextProject.id);
      setCustomPreviewLine(null);
      setCurrentIndex(0);
      setShowBubble(true);
      setActiveWordIndex(-1);
      setAutoSwitchScene(true);
      setBackground(nextProject.scenes[0]?.id ?? 'living-room');
      setAspectRatio(nextProject.defaultAspectRatio);
      setExportScope('all');
      setExportError(null);
      setTtsError(null);
      setCaptionCopied(false);

      setCustomSpeaker(nextProject.leftCharacter.id);
      setCustomMood('auto');
      setCustomShot('auto');
      setCustomSfx(
        nextProject.castMode === 'horor-kocak'
          ? 'kentongan'
          : nextProject.id === 'jangan-lihat-ke-belakang'
          ? 'cekikikan'
          : nextProject.castMode === 'pasutri'
          ? 'melotot'
          : 'laugh'
      );
      setCustomBacksound(
        nextProject.id === 'jangan-lihat-ke-belakang' ||
          nextProject.castMode === 'horor-kocak'
          ? 'horror-night'
          : nextProject.castMode === 'pasutri'
          ? 'comedy-home'
          : 'campus'
      );
      setSplitterSpeaker(nextProject.leftCharacter.id);
    },
    [isExporting, clearLinePlayback]
  );

  const handleCreateProject = useCallback(
    (newProj: ComicProject) => {
      setCustomProjects((prev) => [...prev, newProj]);
      handleSelectProject(newProj);
    },
    [handleSelectProject]
  );

  const handleDeleteCustomProject = useCallback(
    (projId: string) => {
      if (isExporting) return;
      setCustomProjects((prev) => prev.filter((p) => p.id !== projId));
      setSavedScripts((prev) => {
        if (!(projId in prev)) return prev;
        const copy = { ...prev };
        delete copy[projId];
        return copy;
      });
      if (activeProject.id === projId) {
        const fallback =
          BUILTIN_PROJECTS.find((p) => p.id === DEFAULT_PROJECT_ID) ??
          BUILTIN_PROJECTS[0];
        handleSelectProject(fallback);
      }
    },
    [isExporting, activeProject.id, handleSelectProject]
  );

  const handleResetCurrentScript = useCallback(() => {
    setSavedScripts((prev) => {
      if (!(activeProject.id in prev)) return prev;
      const copy = { ...prev };
      delete copy[activeProject.id];
      return copy;
    });
    setCurrentIndex(0);
    setCustomPreviewLine(null);
  }, [activeProject.id]);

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
        }, Math.max(400, activeLine.postDelayMs));
      } else {
        postDelayTimerRef.current = window.setTimeout(() => {
          if (!cancelled && !isPlaying) stopBacksound();
        }, Math.max(550, activeLine.postDelayMs));
      }
    };

    if (
      !showBubble ||
      activeLine.speaker === 'none' ||
      activeLine.text.trim().length === 0
    ) {
      setIsPrePause(false);
      setActiveWordIndex(-1);
      handleAfterSpeech();
    } else {
      const startSpeech = () => {
        if (cancelled) return;
        setIsPrePause(false);
        setTtsError(null);
        setSpeechDucking(true);
        setActiveWordIndex(0);

        const useLeft = isLeftCharacterSpeaker(activeLine.speaker);

        speechCtrlRef.current = speakWithWordSync({
          text: activeLine.text,
          speaker: activeLine.speaker,
          mood: activeLine.mood,
          ttsMode,
          geminiVoiceName: useLeft ? leftGeminiVoice : rightGeminiVoice,
          voiceURI: useLeft ? leftVoiceURI : rightVoiceURI,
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
      };

      const preWaitMs =
        activeLine.preDelayMs && activeLine.preDelayMs > 0
          ? Math.round(activeLine.preDelayMs / Math.max(0.75, speechRate))
          : 0;

      if (preWaitMs > 0) {
        setIsPrePause(true);
        setActiveWordIndex(-1);
        preDelayTimerRef.current = window.setTimeout(() => {
          preDelayTimerRef.current = null;
          startSpeech();
        }, preWaitMs);
      } else {
        startSpeech();
      }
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
    leftGeminiVoice,
    rightGeminiVoice,
    leftVoiceURI,
    rightVoiceURI,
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

  // Background prefetch next spoken line so playback flows seamlessly & persists in cache
  useEffect(() => {
    if (ttsMode !== 'gemini' || !isPlaying || customPreviewLine) return;
    const nextLine = scriptLines[currentIndex + 1];
    if (nextLine && nextLine.speaker !== 'none' && nextLine.text.trim()) {
      prefetchGeminiSpeechClip({
        text: nextLine.text,
        speaker: nextLine.speaker,
        mood: nextLine.mood,
        voiceName: isLeftCharacterSpeaker(nextLine.speaker)
          ? leftGeminiVoice
          : rightGeminiVoice,
      });
    }
  }, [
    ttsMode,
    isPlaying,
    customPreviewLine,
    currentIndex,
    scriptLines,
    leftGeminiVoice,
    rightGeminiVoice,
  ]);

  const prepareBatchBeforePlay = useCallback(async () => {
    if (
      ttsMode !== 'gemini' ||
      cacheSummary.allCached ||
      isGeminiInCooldown() ||
      isCachingAll
    ) {
      return;
    }

    setIsCachingAll(true);
    setTtsError(null);
    try {
      await downloadAndCacheComicVoices({
        lines: scriptLines,
        rakaVoiceName: leftGeminiVoice,
        nadiaVoiceName: rightGeminiVoice,
        onProgress: ({ completed, total }) => {
          setCacheProgress({ completed, total });
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Sebagian suara belum siap dari server; memutar dengan suara yang tersedia.';
      setTtsError(msg);
    } finally {
      setIsCachingAll(false);
      setCacheProgress(null);
    }
  }, [
    ttsMode,
    cacheSummary.allCached,
    isCachingAll,
    scriptLines,
    leftGeminiVoice,
    rightGeminiVoice,
  ]);

  const handleTogglePlay = useCallback(async () => {
    if (isExporting || isCachingAll) return;
    setCustomPreviewLine(null);
    setShowBubble(true);

    if (isPlaying) {
      clearLinePlayback();
      stopBacksound();
      setSpeakToken(0);
      setIsPlaying(false);
      return;
    }

    if (currentIndex >= scriptLines.length - 1) {
      setCurrentIndex(0);
    }

    await prepareBatchBeforePlay();
    setIsPlaying(true);
  }, [
    currentIndex,
    scriptLines.length,
    isPlaying,
    isExporting,
    isCachingAll,
    clearLinePlayback,
    prepareBatchBeforePlay,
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
    if (isExporting || isCachingAll) return;
    setCustomPreviewLine(null);
    setShowBubble(true);
    setCurrentIndex(0);
    await prepareBatchBeforePlay();
    setIsPlaying(true);
  }, [isExporting, isCachingAll, prepareBatchBeforePlay]);

  const handleCacheAllVoices = useCallback(async () => {
    if (isExporting || isCachingAll) return;
    clearGeminiCooldown();
    setIsCachingAll(true);
    setTtsError(null);
    try {
      await downloadAndCacheComicVoices({
        lines: scriptLines,
        rakaVoiceName: leftGeminiVoice,
        nadiaVoiceName: rightGeminiVoice,
        onProgress: ({ completed, total }) => {
          setCacheProgress({ completed, total });
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mengunduh sebagian suara ke cache permanen.';
      setTtsError(msg);
    } finally {
      setIsCachingAll(false);
      setCacheProgress(null);
    }
  }, [
    isExporting,
    isCachingAll,
    scriptLines,
    leftGeminiVoice,
    rightGeminiVoice,
  ]);

  const handleDownloadLineWav = useCallback(
    async (line: DialogueLine) => {
      if (line.speaker === 'none' || isExporting) return;
      setDownloadingLineId(line.id);
      setTtsError(null);
      try {
        await downloadLineWavToDevice({
          line,
          voiceName: isLeftCharacterSpeaker(line.speaker)
            ? leftGeminiVoice
            : rightGeminiVoice,
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengunduh audio WAV baris ini.';
        setTtsError(msg);
      } finally {
        setDownloadingLineId(null);
      }
    },
    [isExporting, leftGeminiVoice, rightGeminiVoice]
  );

  const handleDownloadFullComicWav = useCallback(async () => {
    if (isExporting || isDownloadingComicWav || isCachingAll) return;
    clearGeminiCooldown();
    setIsDownloadingComicWav(true);
    setTtsError(null);
    try {
      await downloadFullComicWav({
        lines: scriptLines,
        rakaVoiceName: leftGeminiVoice,
        nadiaVoiceName: rightGeminiVoice,
        filename: `komik-${activeProject.id}-tts-ekspresif.wav`,
        onProgress: (info) => setCacheProgress(info),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menggabungkan audio komik (.wav).';
      setTtsError(msg);
    } finally {
      setIsDownloadingComicWav(false);
      setCacheProgress(null);
    }
  }, [
    isExporting,
    isDownloadingComicWav,
    isCachingAll,
    scriptLines,
    leftGeminiVoice,
    rightGeminiVoice,
    activeProject.id,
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
        suamiExpression: resolved.suamiExpression,
        istriExpression: resolved.istriExpression,
        jakaExpression: resolved.jakaExpression,
        pocongExpression: resolved.pocongExpression,
        text: '',
        sfxCue: resolved.suggestedCue ?? 'HENYAP...',
        introSfx: customSfx === 'none' ? 'cricket' : customSfx,
        postDelayMs: 1600,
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
      suamiExpression: resolved.suamiExpression,
      istriExpression: resolved.istriExpression,
      jakaExpression: resolved.jakaExpression,
      pocongExpression: resolved.pocongExpression,
      text: trimmed,
      sfxCue: resolved.suggestedCue,
      introSfx:
        customSfx === 'mencekam' ||
        customSfx === 'creepy' ||
        customSfx === 'gasp' ||
        customSfx === 'melotot' ||
        customSfx === 'piring-pecah' ||
        customSfx === 'cekikikan' ||
        customSfx === 'detak-jam' ||
        customSfx === 'telepon-dering' ||
        customSfx === 'bisikan' ||
        customSfx === 'kentongan' ||
        customSfx === 'pocong-loncat'
          ? customSfx
          : undefined,
      reactionSfx:
        customSfx === 'laugh' ||
        customSfx === 'applause' ||
        customSfx === 'boo' ||
        customSfx === 'kocak'
          ? customSfx
          : undefined,
      postDelayMs: 1200,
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

    const activeSceneMeta = activeProject.scenes.find(
      (s) => s.id === background
    );

    const newLine: DialogueLine = {
      id: `line-custom-${Date.now()}`,
      act: activeSceneMeta?.label ?? 'Adegan Kustom',
      suggestedScene: background,
      backsound: customBacksound,
      cameraShot: resolved.cameraShot,
      speaker: customSpeaker,
      mood: customSpeaker === 'none' ? 'idle' : resolved.speakerMood,
      rakaExpression: resolved.rakaExpression,
      nadiaExpression: resolved.nadiaExpression,
      suamiExpression: resolved.suamiExpression,
      istriExpression: resolved.istriExpression,
      jakaExpression: resolved.jakaExpression,
      pocongExpression: resolved.pocongExpression,
      text: customSpeaker === 'none' ? '' : trimmed,
      sfxCue: resolved.suggestedCue,
      introSfx:
        customSpeaker === 'none'
          ? customSfx === 'none'
            ? 'cricket'
            : customSfx
          : customSfx === 'mencekam' ||
            customSfx === 'creepy' ||
            customSfx === 'gasp' ||
            customSfx === 'melotot' ||
            customSfx === 'piring-pecah' ||
            customSfx === 'cekikikan' ||
            customSfx === 'detak-jam' ||
            customSfx === 'telepon-dering' ||
            customSfx === 'bisikan' ||
            customSfx === 'kentongan' ||
            customSfx === 'pocong-loncat'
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
      postDelayMs: 1200,
    };

    const updatedLines = [...scriptLines, newLine];
    setSavedScripts((prev) => ({
      ...prev,
      [activeProject.id]: updatedLines,
    }));
    setCurrentIndex(updatedLines.length - 1);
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
      project: activeProject,
      lines: linesToExport,
      aspectRatio,
      fixedBackground: background,
      autoSwitchScene: exportScope === 'all',
      ttsMode,
      rakaGeminiVoice: leftGeminiVoice,
      nadiaGeminiVoice: rightGeminiVoice,
      rakaVoiceURI: leftVoiceURI,
      nadiaVoiceURI: rightVoiceURI,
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

  const handleCopySocialCaption = async () => {
    if (!activeProject.socialCaption) return;
    try {
      await navigator.clipboard.writeText(activeProject.socialCaption);
      setCaptionCopied(true);
      window.setTimeout(() => setCaptionCopied(false), 2200);
    } catch {
      // ignore clipboard errors gracefully
    }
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
      : activeLine.speakerDisplayOverride
      ? `${activeLine.speakerDisplayOverride} berbicara`
      : isLeftCharacterSpeaker(activeLine.speaker)
      ? `${activeProject.leftCharacter.name} berbicara`
      : `${activeProject.rightCharacter.name} berbicara`;

  const indonesianFirstVoices = useMemo(() => {
    const sorted = [...voices].sort((a, b) => {
      const aId = a.lang.toLowerCase().startsWith('id') ? 0 : 1;
      const bId = b.lang.toLowerCase().startsWith('id') ? 0 : 1;
      if (aId !== bId) return aId - bId;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [voices]);

  const filteredShotOptions = useMemo(() => {
    const entries = Object.entries(SHOT_LABELS) as Array<
      [CameraShotType, string]
    >;
    if (activeProject.castMode === 'horor-kocak') {
      return entries.filter(
        ([id]) =>
          id === 'wide' ||
          id === 'closeup-jaka' ||
          id === 'closeup-pocong' ||
          id === 'punchline-zoom' ||
          id === 'camera-fourth-wall'
      );
    }
    if (activeProject.castMode === 'pasutri') {
      return entries.filter(
        ([id]) =>
          id === 'wide' ||
          id === 'closeup-suami' ||
          id === 'closeup-istri' ||
          id === 'punchline-zoom' ||
          id === 'camera-fourth-wall' ||
          id === 'object-phone'
      );
    }
    return entries.filter(
      ([id]) =>
        id !== 'closeup-suami' &&
        id !== 'closeup-istri' &&
        id !== 'closeup-jaka' &&
        id !== 'closeup-pocong' &&
        id !== 'camera-fourth-wall' &&
        id !== 'object-phone'
    );
  }, [activeProject.castMode]);

  const customExpressionOptions = useMemo(() => {
    const isLeft = isLeftCharacterSpeaker(customSpeaker);
    if (activeProject.castMode === 'horor-kocak') {
      return isLeft
        ? [
            { id: 'auto', label: 'Otomatis (Konteks)' },
            { id: 'panik', label: 'Panik / Pukul Kentongan' },
            { id: 'ketakutan', label: 'Ketakutan / Merinding' },
            { id: 'sok-berani', label: 'Sok Berani / Senter' },
            { id: 'santai', label: 'Heran Santai' },
          ]
        : [
            { id: 'auto', label: 'Otomatis (Konteks)' },
            { id: 'galau', label: 'Galau / Melas Kocak' },
            { id: 'cengengesan', label: 'Cengengesan / Jahil' },
            { id: 'kesal-kocak', label: 'Kesal Kocak (Kain Ori)' },
          ];
    }
    if (activeProject.castMode === 'pasutri') {
      return isLeft
        ? [
            { id: 'auto', label: 'Otomatis (Konteks)' },
            { id: 'ketakutan', label: 'Ketakutan / Merinding' },
            { id: 'berbisik', label: 'Berbisik Lirih' },
            { id: 'santai', label: 'Santai' },
            { id: 'canggung', label: 'Canggung / Garuk Kepala' },
            { id: 'sok-bijak', label: 'Sok Bijak / Punchline' },
            { id: 'pasrah', label: 'Pasrah / Hadap Kamera' },
            { id: 'panik', label: 'Panik / Peluk Bantal' },
            { id: 'kabur', label: 'Kabur ke Sofa' },
          ]
        : [
            { id: 'auto', label: 'Otomatis (Konteks)' },
            { id: 'pucat', label: 'Pucat / Ketakutan' },
            { id: 'teror-senyum', label: 'Senyum Mata Hitam (Teror)' },
            { id: 'telepon', label: 'Suara di Telepon' },
            { id: 'smirk', label: 'Cerdas / Ceplas-ceplos' },
            { id: 'curiga', label: 'Curiga / Tatap Tajam' },
            { id: 'kesal', label: 'Kesal / Cemberut' },
            { id: 'melotot', label: 'Melotot / Tunjuk' },
            { id: 'awww', label: 'Tersipu / Terharu' },
          ];
    }
    return isLeft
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
        ];
  }, [activeProject.castMode, customSpeaker]);

  const activeExpressionSummary = useMemo(() => {
    if (activeProject.castMode === 'horor-kocak') {
      const leftExpr = activeLine.jakaExpression ?? 'sok-berani';
      const rightExpr = activeLine.pocongExpression ?? 'galau';
      return `${activeProject.leftCharacter.name}: ${leftExpr} · ${activeProject.rightCharacter.name}: ${rightExpr}`;
    }
    if (activeProject.castMode === 'pasutri') {
      const leftExpr = activeLine.suamiExpression ?? 'santai';
      const rightExpr = activeLine.istriExpression ?? 'smirk';
      return `${activeProject.leftCharacter.name}: ${leftExpr} · ${activeProject.rightCharacter.name}: ${rightExpr}`;
    }
    return `${activeProject.leftCharacter.name}: ${activeLine.rakaExpression} · ${activeProject.rightCharacter.name}: ${activeLine.nadiaExpression}`;
  }, [activeProject, activeLine]);

  const firstScene = activeProject.scenes[0];
  const secondScene = activeProject.scenes[1];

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
            Studio Komedi 2D
          </a>

          <nav
            aria-label="Navigasi adegan"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#52525B]"
          >
            <a
              href="#panel-komik"
              className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Panel Komik
            </a>
            {firstScene && (
              <button
                type="button"
                onClick={() => handleJumpAct(firstScene.id)}
                className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {firstScene.shortLabel}
              </button>
            )}
            {secondScene && (
              <button
                type="button"
                onClick={() => handleJumpAct(secondScene.id)}
                className="hover:text-[#18181B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {secondScene.shortLabel}
              </button>
            )}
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
              disabled={isExporting}
              className="inline-flex items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] active:translate-y-[1px] disabled:opacity-50 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? (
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
            MULTI-PROJECT SWITCHER & EPISODE WORKSPACE BAR
            ============================================================ */}
        <section
          aria-label="Pemilih Projek Komedi"
          className="rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-3.5 sm:p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {allProjects.map((proj) => {
                const isSelected = proj.id === activeProject.id;
                return (
                  <div key={proj.id} className="inline-flex items-center">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => handleSelectProject(proj)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                        isSelected
                          ? 'border-[#18181B] bg-[#18181B] text-white shadow-[2px_2px_0px_#D9482B]'
                          : 'border-[#18181B]/20 bg-white text-[#52525B] hover:border-[#18181B] hover:text-[#18181B]'
                      }`}
                    >
                      <span className="tabular-nums">
                        Projek {proj.projectNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{proj.title}</span>
                    </button>
                    {proj.isCustom && (
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => handleDeleteCustomProject(proj.id)}
                        aria-label={`Hapus ${proj.title}`}
                        title={`Hapus ${proj.title}`}
                        className="ml-1 rounded-md border border-[#18181B]/15 bg-white p-1.5 text-[#71717A] hover:border-[#D9482B] hover:text-[#D9482B] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => setShowCreateProjectModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#18181B] bg-white px-3 py-2 text-xs font-bold text-[#18181B] hover:bg-[#ECE7DC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[#D9482B]" aria-hidden="true" />
              <span>Projek Baru</span>
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#18181B]/10 pt-2.5 text-xs text-[#52525B]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[#18181B]">
                Projek {activeProject.projectNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeProject.genre}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{activeProject.durationLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeProject.leftCharacter.name} &amp;{' '}
                {activeProject.rightCharacter.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{scriptLines.length} panel</span>
            </div>

            {hasEditedScript && (
              <button
                type="button"
                onClick={handleResetCurrentScript}
                className="text-xs font-semibold text-[#D9482B] hover:underline cursor-pointer"
              >
                Reset Naskah Asli
              </button>
            )}
          </div>
        </section>

        {/* ============================================================
            STAGE VIEWPORT (FOCAL ANCHOR: 16:9 OR 9:16)
            ============================================================ */}
        <section id="panggung" aria-label="Panggung Dialog Komedi">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#18181B] text-balance">
                {activeProject.title}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-[#52525B]">
                {activeProject.subtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#52525B] tabular-nums">
              <span className="font-semibold text-[#18181B]">
                {customPreviewLine
                  ? 'Pratinjau Kustom'
                  : `Baris ${String(currentIndex + 1).padStart(2, '0')} / ${String(
                      scriptLines.length
                    ).padStart(2, '0')}`}
              </span>
              {activeLine.timecode && !customPreviewLine && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeLine.timecode}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{SHOT_LABELS[activeLine.cameraShot]}</span>
              <span aria-hidden="true">·</span>
              <span>{aspectRatio}</span>
              <span aria-hidden="true">·</span>
              <span>{speakerLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{activeExpressionSummary}</span>
            </div>
          </div>

          <CharacterStage
            project={activeProject}
            background={background}
            aspectRatio={aspectRatio}
            currentLine={activeLine}
            showBubble={showBubble}
            activeWordIndex={activeWordIndex}
            isPrePause={isPrePause}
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
                  disabled={isExporting}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-4 py-2 text-xs font-bold text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPlaying ? (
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

                {/* Dynamic Project Scene Switcher */}
                <div
                  role="group"
                  aria-label="Pilih latar statis"
                  className="inline-flex items-center rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
                >
                  {activeProject.scenes.map((scene) => {
                    const SceneIcon = getSceneIcon(scene.id);
                    return (
                      <button
                        key={scene.id}
                        type="button"
                        onClick={() => handleManualBackground(scene.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          background === scene.id
                            ? 'bg-white text-[#18181B] shadow-sm'
                            : 'text-[#52525B] hover:text-[#18181B]'
                        }`}
                      >
                        <SceneIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{scene.shortLabel}</span>
                      </button>
                    );
                  })}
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
                    className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[#18181B]/20 bg-[#ECE7DC] p-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        clearGeminiCooldown();
                        setTtsMode('gemini');
                        setTtsError(null);
                      }}
                      className={`rounded-md px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                      className={`rounded-md px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                      ? 'Akting suara natural sesuai emosi panik, melotot, santai & punchline.'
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
                        htmlFor="left-voice-select"
                        className="text-xs font-semibold text-[#52525B]"
                      >
                        {activeProject.leftCharacter.name} (Suara Pria)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setTtsError(null);
                          const sampleText =
                            activeProject.castMode === 'horor-kocak'
                              ? 'ALLAHUAKBAR! POCONG! Jangan deket-deket, saya sudah bayar iuran sampah!'
                              : activeProject.id === 'jangan-lihat-ke-belakang'
                              ? 'Sayang... jangan bergerak. Kita keluar pelan-pelan.'
                              : activeProject.castMode === 'pasutri'
                              ? 'Logika perempuan memang di luar jangkauan Google.'
                              : 'Gawat Nadia! Daftar pustaka skripsiku hilang sepuluh halaman!';
                          speakWithWordSync({
                            text: sampleText,
                            speaker: activeProject.leftCharacter.id,
                            mood:
                              activeProject.castMode === 'horor-kocak'
                                ? 'panik'
                                : activeProject.id === 'jangan-lihat-ke-belakang'
                                ? 'berbisik'
                                : activeProject.castMode === 'pasutri'
                                ? 'santai'
                                : 'panic',
                            ttsMode,
                            geminiVoiceName: leftGeminiVoice,
                            voiceURI: leftVoiceURI,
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
                        id="left-voice-select"
                        value={leftGeminiVoice}
                        onChange={(e) =>
                          updateActiveVoiceField({ leftGemini: e.target.value })
                        }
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
                        id="left-voice-select"
                        value={leftVoiceURI}
                        onChange={(e) =>
                          updateActiveVoiceField({ leftURI: e.target.value })
                        }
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
                        htmlFor="right-voice-select"
                        className="text-xs font-semibold text-[#52525B]"
                      >
                        {activeProject.rightCharacter.name} (
                        {activeProject.castMode === 'horor-kocak'
                          ? 'Suara Hantu Pria'
                          : 'Suara Wanita'}
                        )
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setTtsError(null);
                          const sampleText =
                            activeProject.castMode === 'horor-kocak'
                              ? 'Santai dulu, Bang... saya bukan mau nakut-nakutin. Saya nyasar.'
                              : activeProject.id === 'jangan-lihat-ke-belakang'
                              ? 'Mas... kamu kan yang ngajak aku tidur di sini...'
                              : activeProject.castMode === 'pasutri'
                              ? 'Lha aku ini bagian dari rumah tangga, Mas!'
                              : 'Raka, coba tenang dulu. Filenya ada di folder unduhan, bukan di dunia lain.';
                          speakWithWordSync({
                            text: sampleText,
                            speaker: activeProject.rightCharacter.id,
                            mood:
                              activeProject.castMode === 'horor-kocak'
                                ? 'galau'
                                : activeProject.id === 'jangan-lihat-ke-belakang'
                                ? 'teror-senyum'
                                : activeProject.castMode === 'pasutri'
                                ? 'smirk'
                                : 'deadpan',
                            ttsMode,
                            geminiVoiceName: rightGeminiVoice,
                            voiceURI: rightVoiceURI,
                            rateMultiplier: speechRate,
                            muted: false,
                            onWordChange: () => {},
                            onFinish: () => {},
                            onError: (msg) => setTtsError(msg),
                          });
                        }}
                        className="text-[11px] font-bold text-[#2D6A4F] hover:underline cursor-pointer"
                      >
                        {activeProject.castMode === 'horor-kocak'
                          ? 'Tes Suara Pocong'
                          : 'Tes Suara Wanita'}
                      </button>
                    </div>

                    {ttsMode === 'gemini' ? (
                      <select
                        id="right-voice-select"
                        value={rightGeminiVoice}
                        onChange={(e) =>
                          updateActiveVoiceField({
                            rightGemini: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {(activeProject.castMode === 'horor-kocak'
                          ? GEMINI_MALE_VOICES
                          : GEMINI_FEMALE_VOICES
                        ).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id="right-voice-select"
                        value={rightVoiceURI}
                        onChange={(e) =>
                          updateActiveVoiceField({ rightURI: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
                      >
                        {indonesianFirstVoices.length === 0 ? (
                          <option value="">
                            {activeProject.castMode === 'horor-kocak'
                              ? 'Suara Pria Bawaan (id-ID)'
                              : 'Suara Wanita Bawaan (id-ID)'}
                          </option>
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

            {/* Permanent Expressive TTS Cache & Audio Download Strip */}
            {ttsMode === 'gemini' && (
              <div className="flex flex-col gap-2.5 border-t border-[#18181B]/12 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#52525B] tabular-nums">
                  <span className="font-semibold text-[#18181B]">
                    Cache Suara Permanen
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {cacheSummary.cachedCount} / {cacheSummary.totalSpoken} dialog tersimpan
                  </span>
                  {cacheSummary.totalBytes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {(cacheSummary.totalBytes / (1024 * 1024)).toFixed(2)} MB
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Tersimpan permanen (tidak terhapus)</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!cacheSummary.allCached && (
                    <button
                      type="button"
                      disabled={isExporting || isCachingAll || isDownloadingComicWav}
                      onClick={handleCacheAllVoices}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#18181B] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#ECE7DC] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[#D9482B]" aria-hidden="true" />
                      <span>
                        {isCachingAll && cacheProgress
                          ? `Batch Split (${cacheProgress.completed}/${cacheProgress.total})...`
                          : 'Unduh Batch & Cache Permanen'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isExporting || isCachingAll || isDownloadingComicWav}
                    onClick={() => {
                      clearGeminiCooldown();
                      setSplitterSpeaker(
                        isRightCharacterSpeaker(activeLine.speaker)
                          ? activeProject.rightCharacter.id
                          : activeProject.leftCharacter.id
                      );
                      setShowManualSplitter(true);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Scissors className="h-3.5 w-3.5 text-[#D9482B]" aria-hidden="true" />
                    <span>Split Manual &amp; Penanda</span>
                  </button>

                  <button
                    type="button"
                    disabled={isExporting || isCachingAll || isDownloadingComicWav}
                    onClick={handleDownloadFullComicWav}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#2D6A4F]" aria-hidden="true" />
                    <span>
                      {isDownloadingComicWav
                        ? 'Menyiapkan WAV...'
                        : 'Unduh Audio Komik (.wav)'}
                    </span>
                  </button>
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
            VISUAL COMIC PANEL STRIP WITH EXPRESSIVE TTS & CACHE
            ============================================================ */}
        <ComicStripGrid
          project={activeProject}
          lines={scriptLines}
          currentIndex={currentIndex}
          isCustomPreview={Boolean(customPreviewLine)}
          rakaVoiceName={leftGeminiVoice}
          nadiaVoiceName={rightGeminiVoice}
          ttsMode={ttsMode}
          isExporting={isExporting}
          downloadingLineId={downloadingLineId}
          onSelectPanel={handleJumpToLine}
          onDownloadLineWav={handleDownloadLineWav}
          onOpenPanelSlice={(line, panelIndex) => {
            clearGeminiCooldown();
            setEditingPanelSlice({ line, panelIndex });
          }}
          onOpenManualSplitter={() => {
            clearGeminiCooldown();
            setSplitterSpeaker(
              isRightCharacterSpeaker(activeLine.speaker)
                ? activeProject.rightCharacter.id
                : activeProject.leftCharacter.id
            );
            setShowManualSplitter(true);
          }}
        />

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
                Rekam otomatis sesuai rasio panggung aktif ({aspectRatio}), sinkron dengan narasi suara tanpa terpotong, highlight kata per kata, backsound, dan efek suara komedi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                aria-label="Pilih cakupan ekspor video"
                value={exportScope}
                disabled={isExporting}
                onChange={(e) =>
                  setExportScope(e.target.value as 'all' | BackgroundScene)
                }
                className="min-h-[40px] rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#18181B]"
              >
                <option value="all">
                  Semua Adegan ({scriptLines.length} baris)
                </option>
                {activeProject.scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {scene.label}
                  </option>
                ))}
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
                      {
                        id: activeProject.leftCharacter.id,
                        label: activeProject.leftCharacter.name,
                      },
                      {
                        id: activeProject.rightCharacter.id,
                        label: activeProject.rightCharacter.name,
                      },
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
                    {customExpressionOptions.map((m) => (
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
                    {filteredShotOptions.map(([id, label]) => (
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
                      : activeProject.castMode === 'horor-kocak'
                      ? `Tulis dialog horor kocak untuk ${activeProject.leftCharacter.name} atau ${activeProject.rightCharacter.name}...`
                      : activeProject.id === 'jangan-lihat-ke-belakang'
                      ? `Tulis dialog horor untuk ${activeProject.leftCharacter.name} atau ${activeProject.rightCharacter.name}...`
                      : `Tulis dialog komedi untuk ${activeProject.leftCharacter.name} atau ${activeProject.rightCharacter.name}...`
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
                const isLeft = isLeftCharacterSpeaker(line.speaker);
                const isRight = isRightCharacterSpeaker(line.speaker);
                const speakerName =
                  line.speakerDisplayOverride ??
                  (isLeft
                    ? activeProject.leftCharacter.name
                    : isRight
                    ? activeProject.rightCharacter.name
                    : 'Aksi / Hening');
                const sceneMeta = activeProject.scenes.find(
                  (s) => s.id === line.suggestedScene
                );
                const fxSummary = [line.introSfx, line.reactionSfx]
                  .filter((fx): fx is SoundEffectType => !!fx && fx !== 'none')
                  .map(
                    (fx) =>
                      SFX_LABELS.find((item) => item.id === fx)?.label ?? fx
                  )
                  .join(' · ');

                const isSpoken =
                  line.speaker !== 'none' && line.text.trim().length > 0;
                const lineVoiceName = isLeft
                  ? leftGeminiVoice
                  : rightGeminiVoice;
                const isCached =
                  ttsMode === 'gemini' &&
                  isSpoken &&
                  hasCachedSpeechClip({
                    text: line.text,
                    speaker: line.speaker,
                    mood: line.mood,
                    voiceName: lineVoiceName,
                  });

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
                          className="font-bold"
                          style={{
                            color:
                              line.mood === 'teror-senyum'
                                ? '#DC2626'
                                : line.mood === 'telepon'
                                ? '#0284C7'
                                : isLeft
                                ? activeProject.leftCharacter.accentColor
                                : isRight
                                ? activeProject.rightCharacter.accentColor
                                : '#71717A',
                          }}
                        >
                          {speakerName}
                        </span>
                        {line.timecode && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[#52525B] tabular-nums">
                              {line.timecode}
                            </span>
                          </>
                        )}
                        <span className="text-[#A1A1AA]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#71717A]">
                          {sceneMeta?.shortLabel ?? line.suggestedScene}
                        </span>
                        <span className="text-[#A1A1AA]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#52525B] capitalize">
                          {activeProject.castMode === 'horor-kocak'
                            ? `${line.jakaExpression ?? 'sok-berani'} / ${
                                line.pocongExpression ?? 'galau'
                              }`
                            : activeProject.castMode === 'pasutri'
                            ? `${line.suamiExpression ?? 'santai'} / ${
                                line.istriExpression ?? 'smirk'
                              }`
                            : `${line.rakaExpression} / ${line.nadiaExpression}`}
                        </span>
                        {line.preDelayMs && line.preDelayMs > 0 && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-semibold text-[#D9482B] tabular-nums">
                              Jeda {(line.preDelayMs / 1000).toFixed(1)}d
                            </span>
                          </>
                        )}
                        {fxSummary && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[#52525B]">{fxSummary}</span>
                          </>
                        )}
                        {isCached && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-[#2D6A4F]">
                              Tersimpan di cache
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm leading-snug text-[#18181B] line-clamp-2">
                        {line.speaker === 'none'
                          ? line.endingCardText ||
                            line.sfxCue ||
                            '(Aksi panggung — tanpa balon kata pada kedua karakter)'
                          : line.text}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* ============================================================
            ARAHAN EKSEKUSI & CAPTION MEDIA SOSIAL (PROJECT 2+)
            ============================================================ */}
        {(activeProject.socialCaption || activeProject.directionNotes) && (
          <section
            aria-label="Arahan Eksekusi dan Caption Media Sosial"
            className="grid grid-cols-1 gap-6 lg:grid-cols-12"
          >
            {activeProject.directionNotes &&
              activeProject.directionNotes.length > 0 && (
                <div className="lg:col-span-6 rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5">
                  <h2 className="font-display text-lg font-bold text-[#18181B]">
                    Arahan Eksekusi
                  </h2>
                  <ul className="mt-3 space-y-2 text-sm text-[#3F3F46] list-disc pl-5">
                    {activeProject.directionNotes.map((note, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            {activeProject.socialCaption && (
              <div className="lg:col-span-6 rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold text-[#18181B]">
                    Caption Media Sosial
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopySocialCaption}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#18181B]/25 bg-white px-3 py-1.5 text-xs font-bold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {captionCopied ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-[#2D6A4F]"
                          aria-hidden="true"
                        />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salin Caption</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-3 whitespace-pre-line rounded-lg border border-[#18181B]/15 bg-white p-3.5 text-sm leading-relaxed text-[#18181B]">
                  {activeProject.socialCaption}
                </p>
              </div>
            )}
          </section>
        )}
      </main>

      <ManualVoiceSplitterModal
        isOpen={showManualSplitter}
        project={activeProject}
        initialSpeaker={splitterSpeaker}
        lines={scriptLines}
        rakaVoiceName={leftGeminiVoice}
        nadiaVoiceName={rightGeminiVoice}
        onClose={() => setShowManualSplitter(false)}
      />

      <PanelSliceModal
        line={editingPanelSlice?.line ?? null}
        panelNumber={(editingPanelSlice?.panelIndex ?? 0) + 1}
        allLines={scriptLines}
        rakaVoiceName={leftGeminiVoice}
        nadiaVoiceName={rightGeminiVoice}
        onClose={() => setEditingPanelSlice(null)}
      />

      <CreateProjectModal
        isOpen={showCreateProjectModal}
        nextProjectNumber={allProjects.length + 1}
        onClose={() => setShowCreateProjectModal(false)}
        onCreateProject={handleCreateProject}
      />
    </div>
  );
}
