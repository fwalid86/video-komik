import { isObjectShot, resolveLineSprites, STAGE_ASSETS } from '../components/CharacterStage';
import type {
  BackgroundScene,
  CameraShotType,
  ComicProject,
  DialogueLine,
  StageAspectRatio,
} from '../types/dialogue';
import { createTransparentCutout } from './cutoutProcessor';
import {
  playContextualSfx,
  prepareExportAudioGraph,
  setSpeechDucking,
  startBacksound,
  stopBacksound,
} from './soundEffects';
import {
  isLeftCharacterSpeaker,
  isRightCharacterSpeaker,
  prepareBatchRoleVoices,
  speakWithWordSync,
  tokenizeWords,
  TtsApiError,
  type TtsEngineMode,
} from './ttsEngine';

export interface VideoExportOptions {
  project: ComicProject;
  lines: DialogueLine[];
  aspectRatio: StageAspectRatio;
  fixedBackground?: BackgroundScene;
  autoSwitchScene: boolean;
  ttsMode: TtsEngineMode;
  rakaGeminiVoice: string;
  nadiaGeminiVoice: string;
  rakaVoiceURI?: string;
  nadiaVoiceURI?: string;
  rateMultiplier: number;
  enableBacksound: boolean;
  onProgress: (info: {
    currentLine: number;
    totalLines: number;
    actLabel: string;
  }) => void;
}

export interface VideoExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  voiceWarning?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cw: number,
  ch: number
) {
  const ir = img.naturalWidth / img.naturalHeight;
  const cr = cw / ch;
  let dw = cw;
  let dh = ch;
  let dx = 0;
  let dy = 0;
  if (ir > cr) {
    dh = ch;
    dw = ch * ir;
    dx = (cw - dw) / 2;
  } else {
    dw = cw;
    dh = cw / ir;
    dy = (ch - dh) / 2;
  }
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function pickRecorderMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const type of candidates) {
    if (
      typeof MediaRecorder !== 'undefined' &&
      MediaRecorder.isTypeSupported(type)
    ) {
      return type;
    }
  }
  return '';
}

function isCloseupShot(shot: CameraShotType): boolean {
  return (
    shot === 'closeup-raka' ||
    shot === 'closeup-nadia' ||
    shot === 'closeup-suami' ||
    shot === 'closeup-istri' ||
    shot === 'closeup-jaka' ||
    shot === 'closeup-pocong' ||
    shot === 'punchline-zoom' ||
    shot === 'camera-fourth-wall'
  );
}

export function exportStageVideo(options: VideoExportOptions): {
  promise: Promise<VideoExportResult>;
  cancel: () => void;
} {
  let cancelled = false;
  let activeSpeechCancel: (() => void) | null = null;
  let activeTimeout: number | null = null;
  let activeRaf: number | null = null;
  let recorder: MediaRecorder | null = null;
  let stopKeepaliveFn: () => void = () => {};

  const cancel = () => {
    cancelled = true;
    activeSpeechCancel?.();
    if (activeTimeout !== null) window.clearTimeout(activeTimeout);
    if (activeRaf !== null) window.cancelAnimationFrame(activeRaf);
    stopBacksound();
    setSpeechDucking(false);
    stopKeepaliveFn();
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
  };

  const promise = (async (): Promise<VideoExportResult> => {
    const {
      project,
      lines,
      aspectRatio,
      fixedBackground = project.scenes[0]?.id ?? 'courtyard',
      autoSwitchScene,
      ttsMode,
      rakaGeminiVoice,
      nadiaGeminiVoice,
      rakaVoiceURI,
      nadiaVoiceURI,
      rateMultiplier,
      enableBacksound,
      onProgress,
    } = options;

    const isVertical = aspectRatio === '9:16';
    const width = isVertical ? 720 : 1280;
    const height = isVertical ? 1280 : 720;
    const isPasutri = project.castMode === 'pasutri';
    const isHororKocak = project.castMode === 'horor-kocak';

    // Trigger audio graph resume synchronously inside user gesture call stack
    const exportAudioPromise = prepareExportAudioGraph();

    const uniqueSpriteUrls = Array.from(
      new Set(
        isHororKocak
          ? [
              ...Object.values(STAGE_ASSETS.jakaSprites),
              ...Object.values(STAGE_ASSETS.pocongSprites),
            ]
          : isPasutri
          ? [
              ...Object.values(STAGE_ASSETS.suamiSprites),
              ...Object.values(STAGE_ASSETS.istriSprites),
            ]
          : [
              ...Object.values(STAGE_ASSETS.rakaSprites),
              ...Object.values(STAGE_ASSETS.nadiaSprites),
            ]
      )
    );

    const bgEntries = Object.entries(STAGE_ASSETS.backgrounds);
    const objectShotEntries = Object.entries(STAGE_ASSETS.objectShots);

    const [exportAudio, bgImages, objectImages, spriteResults] =
      await Promise.all([
        exportAudioPromise,
        Promise.all(
          bgEntries.map(async ([key, bg]) => {
            const img = await loadImage(bg.src);
            return [key, img] as const;
          })
        ),
        Promise.all(
          objectShotEntries.map(async ([key, obj]) => {
            const img = await loadImage(obj.src);
            return [key, img] as const;
          })
        ),
        Promise.all(
          uniqueSpriteUrls.map(async (rawUrl) => {
            const transparentUrl = await createTransparentCutout(rawUrl);
            const img = await loadImage(transparentUrl);
            return [rawUrl, img] as const;
          })
        ),
      ]);

    stopKeepaliveFn = exportAudio.stopKeepalive;
    const bgMap = new Map<string, HTMLImageElement>(bgImages);
    const objectShotMap = new Map<string, HTMLImageElement>(objectImages);
    const spriteMap = new Map<string, HTMLImageElement>(spriteResults);

    if (cancelled) {
      stopKeepaliveFn();
      throw new Error('Ekspor dibatalkan');
    }

    let effectiveTtsMode: TtsEngineMode = ttsMode;
    let voiceWarning: string | undefined;

    if (effectiveTtsMode === 'gemini') {
      onProgress({
        currentLine: 1,
        totalLines: lines.length,
        actLabel: 'Menyiapkan suara ekspresif & cache permanen...',
      });
      try {
        await prepareBatchRoleVoices({
          lines,
          rakaVoiceName: rakaGeminiVoice,
          nadiaVoiceName: nadiaGeminiVoice,
          onStatus: (msg) =>
            onProgress({
              currentLine: 1,
              totalLines: lines.length,
              actLabel: msg,
            }),
        });
      } catch (err) {
        if (
          err instanceof TtsApiError &&
          (err.status === 422 ||
            err.status === 429 ||
            err.status === 503 ||
            err.code === 'NO_API_KEY' ||
            err.code === 'QUOTA_EXHAUSTED')
        ) {
          voiceWarning =
            err.code === 'NO_API_KEY'
              ? 'GEMINI_API_KEY belum dikonfigurasi; dialog yang sudah tersimpan di cache tetap memakai suara AI, sisanya memakai cadangan.'
              : 'Sebagian suara belum terunduh karena batas kuota; dialog yang sudah tersimpan di cache tetap memakai suara AI ekspresif.';
        } else {
          stopKeepaliveFn();
          throw err;
        }
      }
    } else {
      voiceWarning =
        'Mode Suara Browser dipilih; browser tidak menyalurkan suara sistem ke file rekaman video. Gunakan Suara AI Ekspresif agar dialog ikut terekam.';
    }

    if (cancelled) {
      stopKeepaliveFn();
      throw new Error('Ekspor dibatalkan');
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      stopKeepaliveFn();
      throw new Error('Canvas 2D tidak didukung browser');
    }

    const videoStream = canvas.captureStream(30);
    const audioStream = exportAudio.stream;
    const combinedStream = new MediaStream();
    videoStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));
    if (audioStream) {
      audioStream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
    }

    const mimeType = pickRecorderMimeType();
    const chunks: BlobPart[] = [];
    recorder = mimeType
      ? new MediaRecorder(combinedStream, {
          mimeType,
          videoBitsPerSecond: 4_500_000,
          audioBitsPerSecond: 128_000,
        })
      : new MediaRecorder(combinedStream);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const recordingStopped = new Promise<void>((resolve) => {
      recorder!.onstop = () => resolve();
    });

    let currentLine: DialogueLine = lines[0];
    let currentBg: BackgroundScene = autoSwitchScene
      ? lines[0].suggestedScene
      : fixedBackground;
    let activeWordIndex = -1;
    let isBubbleVisible = true;
    let isPrePause = false;
    let lineStartTime = performance.now();
    const startTime = performance.now();

    const renderFrame = () => {
      if (cancelled) return;
      const nowMs = performance.now();
      const t = (nowMs - startTime) / 1000;
      const lineElapsedSec = (nowMs - lineStartTime) / 1000;
      const lineElapsed = Math.min(1, lineElapsedSec / 4.5);
      ctx.clearRect(0, 0, width, height);

      const shot = currentLine.cameraShot ?? 'wide';
      const objectMode = isObjectShot(shot);
      const isBlackout =
        Boolean(currentLine.blackoutScreen) ||
        currentLine.stageAction === 'cut-to-black';

      const isLeftSpeaking =
        !isBlackout &&
        isBubbleVisible &&
        !isPrePause &&
        isLeftCharacterSpeaker(currentLine.speaker) &&
        currentLine.text.trim().length > 0;
      const isRightSpeaking =
        !isBlackout &&
        isBubbleVisible &&
        !isPrePause &&
        isRightCharacterSpeaker(currentLine.speaker) &&
        currentLine.text.trim().length > 0;

      const { leftSrc, rightSrc } = resolveLineSprites(
        project.castMode,
        currentLine
      );
      const leftImg = spriteMap.get(leftSrc)!;
      const rightImg = spriteMap.get(rightSrc)!;

      if (isBlackout) {
        ctx.fillStyle = '#040406';
        ctx.fillRect(0, 0, width, height);
      } else if (objectMode) {
        const objImg = objectShotMap.get(shot)!;
        const pushScale = 1 + lineElapsed * 0.045;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(pushScale, pushScale);
        ctx.translate(-width / 2, -height / 2);
        drawCoverImage(ctx, objImg, width, height);
        ctx.restore();

        const grad = ctx.createLinearGradient(0, height - 140, 0, height);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, height - 140, width, 140);

        if (isLeftSpeaking || isRightSpeaking) {
          const insetSize = isVertical ? 120 : 124;
          const ix = isLeftSpeaking ? 22 : width - insetSize - 22;
          const iy = height - insetSize - 22;
          const speakerImg = isLeftSpeaking ? leftImg : rightImg;

          ctx.save();
          ctx.fillStyle = '#18181B';
          drawRoundedRectPath(ctx, ix + 4, iy + 5, insetSize, insetSize, 14);
          ctx.fill();

          ctx.fillStyle = '#FAF8F3';
          drawRoundedRectPath(ctx, ix, iy, insetSize, insetSize, 14);
          ctx.fill();
          ctx.clip();

          const imgAspect = speakerImg.naturalWidth / speakerImg.naturalHeight;
          const drawW = insetSize * 1.1;
          const drawH = drawW / imgAspect;
          ctx.drawImage(
            speakerImg,
            ix + (insetSize - drawW) / 2,
            iy + 4,
            drawW,
            drawH
          );
          ctx.restore();

          ctx.save();
          ctx.strokeStyle = '#18181B';
          ctx.lineWidth = 4;
          drawRoundedRectPath(ctx, ix, iy, insetSize, insetSize, 14);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        // WIDE, CLOSE-UP, OR PUNCHLINE ZOOM CAMERA RIG
        const isZoomLeft =
          shot === 'closeup-raka' ||
          shot === 'closeup-suami' ||
          shot === 'closeup-jaka' ||
          ((shot === 'punchline-zoom' || shot === 'camera-fourth-wall') &&
            isLeftCharacterSpeaker(currentLine.speaker));
        const isZoomRight =
          shot === 'closeup-nadia' ||
          shot === 'closeup-istri' ||
          shot === 'closeup-pocong' ||
          (shot === 'punchline-zoom' &&
            isRightCharacterSpeaker(currentLine.speaker));
        const isPunchZoom =
          shot === 'punchline-zoom' || shot === 'camera-fourth-wall';
        const zoomScale = isPunchZoom
          ? isVertical
            ? 1.88
            : 1.92
          : isVertical
          ? 1.72
          : 1.75;

        ctx.save();
        if (isZoomLeft) {
          const ox = width * (isVertical ? 0.24 : 0.23);
          const oy = height * (isVertical ? 0.66 : 0.5);
          const tx = width * (isVertical ? 0.14 : 0.09);
          const ty = height * (isVertical ? -0.1 : 0.04);
          ctx.translate(ox + tx, oy + ty);
          ctx.scale(zoomScale, zoomScale);
          ctx.translate(-ox, -oy);
        } else if (isZoomRight) {
          const ox = width * (isVertical ? 0.76 : 0.77);
          const oy = height * (isVertical ? 0.66 : 0.5);
          const tx = width * (isVertical ? -0.14 : -0.09);
          const ty = height * (isVertical ? -0.1 : 0.04);
          ctx.translate(ox + tx, oy + ty);
          ctx.scale(zoomScale, zoomScale);
          ctx.translate(-ox, -oy);
        }

        const isHorrorSlowPan =
          currentLine.stageAction === 'lihat-bawah-ranjang' ||
          currentBg === 'under-bed-dark';

        if (isHorrorSlowPan) {
          const panScale = 1.02 + lineElapsed * 0.06;
          const panShiftY = lineElapsed * (height * 0.03);
          ctx.translate(width / 2, height / 2 + panShiftY);
          ctx.scale(panScale, panScale);
          ctx.translate(-width / 2, -height / 2);
        }

        const bgImg = bgMap.get(currentBg) ?? bgMap.values().next().value!;
        ctx.save();
        if (currentLine.backsound === 'horror-night') {
          ctx.filter = 'brightness(0.76) contrast(1.1) saturate(0.85)';
        } else if (currentLine.backsound === 'suspense') {
          ctx.filter = 'brightness(0.82) contrast(1.06)';
        }
        drawCoverImage(ctx, bgImg, width, height);
        ctx.restore();

        const grad = ctx.createLinearGradient(0, height - 140, 0, height);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.32)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, height - 140, width, 140);

        const isKaburEnding =
          isPasutri &&
          (currentLine.stageAction === 'kabur-bantal' ||
            currentLine.stageAction === 'lempar-bantal' ||
            currentLine.suamiExpression === 'kabur');

        const drawCharacter = (
          img: HTMLImageElement,
          side: 'left' | 'right',
          speaking: boolean,
          dimmed: boolean
        ) => {
          const targetH = isVertical ? height * 0.49 : height * 0.72;
          const aspect = img.naturalWidth / img.naturalHeight;
          const drawW = targetH * aspect;
          const drawH = targetH;

          const baseX =
            side === 'left'
              ? isVertical
                ? width * 0.22
                : width * 0.23
              : isVertical
              ? width * 0.78
              : width * 0.77;
          const baseY = height + 4;

          let offsetX = 0;
          let offsetY = 0;
          let rot = 0;
          let alpha = 1;
          let scale = speaking ? 1.045 : dimmed ? 0.975 : 1.0;

          if (side === 'left') {
            if (isHororKocak) {
              if (currentLine.jakaExpression === 'panik') {
                offsetX = Math.sin(t * 28) * 4;
                offsetY = -Math.abs(Math.sin(t * 15)) * 8;
                rot = Math.sin(t * 22) * 0.022;
              } else if (currentLine.jakaExpression === 'ketakutan') {
                offsetX = Math.sin(t * 32) * 3.5;
                offsetY = -Math.abs(Math.sin(t * 18)) * 3;
                rot = Math.sin(t * 26) * 0.014;
              } else if (speaking && currentLine.jakaExpression === 'sok-berani') {
                offsetY = -Math.abs(Math.sin(t * 5)) * 5;
                rot = Math.sin(t * 4) * 0.02;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 8)) * 5;
                rot = Math.sin(t * 5) * 0.014;
              } else {
                offsetY = -Math.sin(t * 1.8) * 3;
              }
            } else if (isPasutri) {
              if (isKaburEnding) {
                const dashP = Math.min(1, Math.max(0, (lineElapsedSec - 0.3) / 1.1));
                offsetX = -dashP * width * 0.65;
                offsetY = -Math.sin(dashP * Math.PI) * 18;
                rot = -dashP * 0.2;
                alpha = Math.max(0, 1 - Math.max(0, (dashP - 0.6) / 0.4));
              } else if (currentLine.suamiExpression === 'ketakutan') {
                offsetX = Math.sin(t * 32) * 3.5;
                offsetY = -Math.abs(Math.sin(t * 18)) * 3;
                rot = Math.sin(t * 26) * 0.014;
              } else if (currentLine.suamiExpression === 'berbisik') {
                offsetX = 4;
                offsetY = Math.sin(t * 2.4) * 2.5;
                rot = 0.015;
              } else if (currentLine.suamiExpression === 'panik') {
                offsetX = Math.sin(t * 26) * 4;
                offsetY = -Math.abs(Math.sin(t * 14)) * 9;
                rot = Math.sin(t * 22) * 0.022;
              } else if (currentLine.suamiExpression === 'canggung') {
                offsetX = Math.sin(t * 3) * 2;
                offsetY = -Math.abs(Math.sin(t * 3)) * 3;
                rot = Math.sin(t * 3) * 0.015;
              } else if (currentLine.suamiExpression === 'sok-bijak') {
                offsetY = -Math.abs(Math.sin(t * 5)) * 6;
                rot = Math.sin(t * 4) * 0.022;
              } else if (currentLine.suamiExpression === 'pasrah') {
                offsetY = Math.sin(t * 2.2) * 3.5;
                rot = -0.015 + Math.sin(t * 2.2) * 0.008;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 8.5)) * 6;
                rot = Math.sin(t * 5) * 0.015;
              } else {
                offsetY = -Math.sin(t * 1.8) * 3;
                rot = Math.sin(t * 1.8) * 0.005;
              }
            } else {
              const expr = currentLine.rakaExpression;
              if (expr === 'scared') {
                offsetX = Math.sin(t * 34) * 3;
                offsetY = -Math.abs(Math.sin(t * 20)) * 2.5;
                rot = Math.sin(t * 28) * 0.014;
              } else if (speaking && (expr === 'panic' || expr === 'dramatic')) {
                offsetX = Math.sin(t * 26) * 4;
                offsetY = -Math.abs(Math.sin(t * 14)) * 10;
                rot = Math.sin(t * 22) * 0.025;
              } else if (expr === 'sheepish') {
                offsetX = Math.sin(t * 3) * 2;
                offsetY = -Math.abs(Math.sin(t * 3)) * 3;
                rot = Math.sin(t * 3) * 0.015;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 9.5)) * 8;
                rot = Math.sin(t * 6) * 0.015;
              } else {
                offsetY = -Math.sin(t * 1.8) * 3.5;
                rot = Math.sin(t * 1.8) * 0.006;
              }
            }
          } else {
            if (isHororKocak) {
              if (
                currentLine.introSfx === 'pocong-loncat' ||
                (speaking && currentLine.pocongExpression === 'cengengesan')
              ) {
                offsetY = -Math.abs(Math.sin(t * 6.5)) * 18;
                rot = Math.sin(t * 4.5) * 0.025;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 4)) * 5;
                rot = Math.sin(t * 3.5) * 0.014;
              } else {
                offsetY = -Math.sin(t * 1.6) * 2.5;
              }
            } else if (isPasutri) {
              if (currentLine.istriExpression === 'teror-senyum') {
                scale = 1.04 + Math.sin(t * 2.4) * 0.018;
                offsetY = -Math.abs(Math.sin(t * 2.4)) * 3;
                rot = -0.02 + Math.sin(t * 1.8) * 0.008;
              } else if (currentLine.istriExpression === 'pucat') {
                offsetX = Math.sin(t * 28) * 2.5;
                offsetY = Math.sin(t * 4) * 2;
                rot = Math.sin(t * 22) * 0.01;
              } else if (speaking && currentLine.istriExpression === 'melotot') {
                offsetX = Math.sin(t * 24) * 3.5;
                offsetY = -Math.abs(Math.sin(t * 12)) * 9;
                rot = Math.sin(t * 18) * 0.024;
              } else if (speaking && currentLine.istriExpression === 'awww') {
                offsetY = -Math.abs(Math.sin(t * 4.5)) * 5;
                rot = Math.sin(t * 3.5) * 0.018;
              } else if (currentLine.istriExpression === 'curiga') {
                offsetX = -3;
                offsetY = -Math.abs(Math.sin(t * 3)) * 2.5;
                rot = -0.02;
              } else if (currentLine.istriExpression === 'kesal') {
                offsetY = Math.sin(t * 4.5) * 4;
                rot = Math.sin(t * 4.5) * 0.018;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 5)) * 4;
                rot = Math.sin(t * 4) * 0.012;
              } else {
                offsetY = -Math.sin(t * 1.6) * 2.5;
              }
            } else {
              const expr = currentLine.nadiaExpression;
              if (expr === 'exasperated') {
                offsetY = Math.sin(t * 2.5) * 3.5;
                rot = Math.sin(t * 2.5) * 0.018;
              } else if (expr === 'smirk') {
                offsetY = -Math.abs(Math.sin(t * 4)) * 4;
                rot = -0.02 + Math.sin(t * 4) * 0.008;
              } else if (speaking) {
                offsetY = -Math.abs(Math.sin(t * 3.5)) * 3;
                rot = Math.sin(t * 3.5) * 0.012;
              } else {
                offsetY = -Math.sin(t * 1.5) * 2.5;
                rot = Math.sin(t * 1.5) * -0.004;
              }
            }
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(baseX + offsetX, baseY + offsetY);
          ctx.rotate(rot);
          ctx.scale(scale, scale);
          ctx.filter = dimmed
            ? 'brightness(0.91)'
            : speaking
            ? 'brightness(1.04)'
            : 'none';
          ctx.shadowColor = 'rgba(24,24,27,0.34)';
          ctx.shadowBlur = 18;
          ctx.shadowOffsetY = 8;
          ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
          ctx.restore();
        };

        if (isLeftSpeaking) {
          drawCharacter(rightImg, 'right', false, true);
          drawCharacter(leftImg, 'left', true, false);
        } else if (isRightSpeaking) {
          drawCharacter(leftImg, 'left', false, true);
          drawCharacter(rightImg, 'right', true, false);
        } else {
          drawCharacter(leftImg, 'left', false, false);
          drawCharacter(rightImg, 'right', false, false);
        }

        ctx.restore();

        // Flying Throw Pillow when Istri throws pillow
        if (isPasutri && currentLine.stageAction === 'lempar-bantal') {
          const p = Math.min(1, Math.max(0, lineElapsedSec / 1.1));
          if (p < 1) {
            const px =
              width * (isVertical ? 0.72 : 0.7) - p * width * 0.56;
            const py =
              height * (isVertical ? 0.65 : 0.58) - Math.sin(p * Math.PI) * (height * 0.16);
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(-p * 5.2);
            ctx.fillStyle = '#FDE68A';
            ctx.strokeStyle = '#18181B';
            ctx.lineWidth = 4;
            drawRoundedRectPath(ctx, -30, -24, 60, 48, 12);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      if (
        ((!isBubbleVisible ||
          currentLine.speaker === 'none' ||
          currentLine.text.trim().length === 0) ||
          (isBlackout && isPrePause)) &&
        currentLine.sfxCue
      ) {
        ctx.save();
        ctx.font = `800 ${isVertical ? 32 : 30}px "Bricolage Grotesque", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = isBlackout ? '#09090B' : '#18181B';
        ctx.fillStyle = isBlackout ? '#94A3B8' : '#FFFDF7';
        const cueY = isBlackout
          ? height * 0.5
          : currentLine.endingCardText
          ? isVertical
            ? height * 0.14
            : height * 0.12
          : isVertical
          ? height * 0.25
          : height * 0.18;
        ctx.strokeText(currentLine.sfxCue, width / 2, cueY);
        ctx.fillText(currentLine.sfxCue, width / 2, cueY);
        ctx.restore();
      }

      // Comedic 1-2s Pre-Punchline Anticipation Bubble ("...") — suppressed during Cut To Black 2s silence
      if (isPrePause && !isBlackout && currentLine.speaker !== 'none') {
        const isLeft = isLeftCharacterSpeaker(currentLine.speaker);
        const dotW = 92;
        const dotH = 54;
        const dx = isVertical
          ? isLeft
            ? width * 0.1
            : width - dotW - width * 0.1
          : isLeft
          ? width * 0.14
          : width - dotW - width * 0.14;
        const dy = isVertical ? height * 0.18 : height * 0.14;

        ctx.save();
        ctx.fillStyle = '#18181B';
        drawRoundedRectPath(ctx, dx + 4, dy + 5, dotW, dotH, 16);
        ctx.fill();

        ctx.fillStyle = '#FFFDF7';
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 4;
        drawRoundedRectPath(ctx, dx, dy, dotW, dotH, 16);
        ctx.fill();
        ctx.stroke();

        ctx.font = `800 28px "Bricolage Grotesque", sans-serif`;
        ctx.fillStyle = '#18181B';
        ctx.textAlign = 'center';
        ctx.fillText('...', dx + dotW / 2, dy + 35);
        ctx.restore();
      }

      // Ending Punchline / Plot Twist Text Card Overlay
      if (currentLine.endingCardText && (!isBlackout || !isPrePause)) {
        const cardW = isVertical ? width * 0.88 : width * 0.72;
        const cardPadX = 28;
        const cardPadY = 24;
        const cardFont = isVertical ? 28 : 26;
        const cardLineH = cardFont * 1.35;
        ctx.font = `800 ${cardFont}px "Bricolage Grotesque", sans-serif`;

        const cardWords = currentLine.endingCardText.split(' ');
        const cardLines: string[] = [];
        let curr = '';
        for (const w of cardWords) {
          const test = curr ? `${curr} ${w}` : w;
          if (ctx.measureText(test).width > cardW - cardPadX * 2 && curr) {
            cardLines.push(curr);
            curr = w;
          } else {
            curr = test;
          }
        }
        if (curr) cardLines.push(curr);

        const cardH = cardPadY * 2 + cardLines.length * cardLineH;
        const cx = (width - cardW) / 2;
        const cy = isBlackout
          ? isVertical
            ? height * 0.56
            : height * 0.56
          : isVertical
          ? height * 0.23
          : height * 0.22;

        ctx.save();
        ctx.fillStyle = isBlackout ? '#450A0A' : '#18181B';
        drawRoundedRectPath(ctx, cx + 6, cy + 7, cardW, cardH, 20);
        ctx.fill();

        ctx.fillStyle = isBlackout ? '#09090B' : '#FFFDF4';
        ctx.strokeStyle = isBlackout ? '#DC2626' : '#18181B';
        ctx.lineWidth = 4.5;
        drawRoundedRectPath(ctx, cx, cy, cardW, cardH, 20);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isBlackout ? '#FEE2E2' : '#18181B';
        ctx.textAlign = 'center';
        cardLines.forEach((txt, idx) => {
          ctx.fillText(
            txt,
            width / 2,
            cy + cardPadY + cardFont + idx * cardLineH
          );
        });
        ctx.restore();
      }

      // LAYER 3: Conditional Word-Highlighted Comic Speech Bubble
      if (
        isBubbleVisible &&
        !isPrePause &&
        currentLine.speaker !== 'none' &&
        currentLine.text.trim().length > 0
      ) {
        const isLeft = isLeftCharacterSpeaker(currentLine.speaker);
        const speakerName =
          currentLine.speakerDisplayOverride ??
          (isLeft ? project.leftCharacter.name : project.rightCharacter.name);
        const isEnergetic =
          currentLine.mood === 'panic' ||
          currentLine.mood === 'panik' ||
          currentLine.mood === 'dramatic' ||
          currentLine.mood === 'glare' ||
          currentLine.mood === 'melotot' ||
          currentLine.mood === 'kesal' ||
          currentLine.mood === 'kesal-kocak' ||
          currentLine.mood === 'cengengesan' ||
          currentLine.mood === 'punchline';
        const isTeror = currentLine.mood === 'teror-senyum';
        const isPhone = currentLine.mood === 'telepon';
        const isHorror =
          isBlackout ||
          (!isHororKocak && currentLine.backsound === 'horror-night') ||
          currentLine.mood === 'ketakutan' ||
          currentLine.mood === 'berbisik' ||
          currentLine.mood === 'pucat' ||
          isTeror ||
          isPhone;
        const isScared =
          currentLine.mood === 'scared' ||
          currentLine.mood === 'pasrah' ||
          currentLine.mood === 'canggung' ||
          currentLine.mood === 'galau';
        const isSweet = currentLine.mood === 'awww';
        const isSuspicious =
          currentLine.mood === 'curiga' || currentLine.mood === 'sok-berani';
        const isCloseup = isCloseupShot(shot);

        const bubbleW = isVertical ? width * 0.86 : width * 0.44;
        const padX = 24;
        const padY = 20;
        const fontSize = isVertical ? 26 : 22;
        const lineHeight = fontSize * 1.42;
        const words = tokenizeWords(currentLine.text);

        ctx.font = `${isEnergetic || isTeror ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", sans-serif`;

        const wrappedLines: Array<Array<{ word: string; index: number; w: number }>> = [];
        let row: Array<{ word: string; index: number; w: number }> = [];
        let rowW = 0;
        const maxTextW = bubbleW - padX * 2;
        const spaceW = ctx.measureText(' ').width;

        words.forEach((tok) => {
          const w = ctx.measureText(tok.word).width;
          if (row.length > 0 && rowW + spaceW + w > maxTextW) {
            wrappedLines.push(row);
            row = [{ word: tok.word, index: tok.index, w }];
            rowW = w;
          } else {
            if (row.length > 0) rowW += spaceW;
            row.push({ word: tok.word, index: tok.index, w });
            rowW += w;
          }
        });
        if (row.length > 0) wrappedLines.push(row);

        const headerH = 28;
        const bubbleH = padY * 2 + headerH + wrappedLines.length * lineHeight;

        const bx = isBlackout
          ? (width - bubbleW) / 2
          : isVertical
          ? (width - bubbleW) / 2
          : isCloseup
          ? isLeft
            ? width - bubbleW - width * 0.05
            : width * 0.05
          : isLeft
          ? width * 0.055
          : width - bubbleW - width * 0.055;
        const by = isBlackout
          ? isVertical
            ? height * 0.25
            : height * 0.22
          : isVertical
          ? height * 0.06
          : height * 0.07;

        const bubbleFill = isTeror
          ? '#14070A'
          : isPhone
          ? '#0B1320'
          : isHorror
          ? '#0F1117'
          : isScared
          ? '#F3F6FA'
          : isSweet
          ? '#FFF7FA'
          : isSuspicious
          ? '#FEFCE8'
          : isEnergetic
          ? '#FFFDF4'
          : '#FFFDF9';
        const bubbleStroke = isTeror
          ? '#DC2626'
          : isPhone
          ? '#38BDF8'
          : isHorror
          ? '#334155'
          : '#18181B';
        const bubbleShadow = isTeror
          ? '#450A0A'
          : isHorror
          ? '#020617'
          : '#18181B';

        ctx.save();
        ctx.fillStyle = bubbleShadow;
        drawRoundedRectPath(ctx, bx + 5, by + 6, bubbleW, bubbleH, 22);
        ctx.fill();

        ctx.fillStyle = bubbleFill;
        ctx.strokeStyle = bubbleStroke;
        ctx.lineWidth = 4;
        drawRoundedRectPath(ctx, bx, by, bubbleW, bubbleH, 22);
        ctx.fill();
        ctx.stroke();

        if (!isBlackout) {
          if (!isVertical && isCloseup) {
            const tailTopY = by + 34;
            const tailTipY = tailTopY + 12;
            const tailBaseX = isLeft ? bx + 2 : bx + bubbleW - 2;
            const tailTipX = isLeft ? bx - 22 : bx + bubbleW + 22;
            ctx.beginPath();
            ctx.moveTo(tailBaseX, tailTopY);
            ctx.lineTo(tailTipX, tailTipY);
            ctx.lineTo(tailBaseX, tailTopY + 24);
            ctx.closePath();
            ctx.fillStyle = bubbleFill;
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(tailBaseX, tailTopY);
            ctx.lineTo(tailTipX, tailTipY);
            ctx.lineTo(tailBaseX, tailTopY + 24);
            ctx.strokeStyle = bubbleStroke;
            ctx.lineWidth = 4;
            ctx.stroke();
          } else {
            const tailBaseX = isLeft ? bx + 54 : bx + bubbleW - 54;
            const tailTipX = isLeft ? tailBaseX - 10 : tailBaseX + 10;
            const tailTopY = by + bubbleH - 2;
            const tailTipY = by + bubbleH + 24;
            ctx.beginPath();
            ctx.moveTo(tailBaseX - 14, tailTopY);
            ctx.lineTo(tailTipX, tailTipY);
            ctx.lineTo(tailBaseX + 14, tailTopY);
            ctx.closePath();
            ctx.fillStyle = bubbleFill;
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(tailBaseX - 14, tailTopY + 1);
            ctx.lineTo(tailTipX, tailTipY);
            ctx.lineTo(tailBaseX + 14, tailTopY + 1);
            ctx.strokeStyle = bubbleStroke;
            ctx.lineWidth = 4;
            ctx.stroke();
          }
        }

        ctx.font = `700 17px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = isTeror
          ? '#F87171'
          : isPhone
          ? '#38BDF8'
          : isHorror
          ? '#94A3B8'
          : isScared
          ? '#334155'
          : isLeft
          ? project.leftCharacter.accentColor
          : project.rightCharacter.accentColor;
        ctx.fillText(speakerName, bx + padX, by + padY + 14);

        ctx.font = `${isEnergetic || isTeror ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
        wrappedLines.forEach((lineTokens, rIdx) => {
          let cursorX = bx + padX;
          const textY = by + padY + headerH + fontSize + rIdx * lineHeight;

          lineTokens.forEach((tok) => {
            const isActive = activeWordIndex >= 0 && tok.index === activeWordIndex;
            const isUpcoming = activeWordIndex >= 0 && tok.index > activeWordIndex;

            if (isActive) {
              ctx.fillStyle = isTeror
                ? '#991B1B'
                : isPhone
                ? '#0369A1'
                : isHorror
                ? '#334155'
                : isScared
                ? '#CBD5E1'
                : '#FDE047';
              drawRoundedRectPath(
                ctx,
                cursorX - 4,
                textY - fontSize + 2,
                tok.w + 8,
                fontSize + 7,
                5
              );
              ctx.fill();
            }

            ctx.fillStyle = isHorror
              ? isActive
                ? '#FFFFFF'
                : isUpcoming
                ? 'rgba(248,250,252,0.52)'
                : '#F8FAFC'
              : isUpcoming
              ? 'rgba(24,24,27,0.52)'
              : '#18181B';
            ctx.fillText(tok.word, cursorX, textY);
            cursorX += tok.w + spaceW;
          });
        });

        ctx.restore();
      }

      activeRaf = window.requestAnimationFrame(renderFrame);
    };

    recorder.start(250);
    activeRaf = window.requestAnimationFrame(renderFrame);

    await new Promise((r) => window.setTimeout(r, 150));

    for (let i = 0; i < lines.length; i++) {
      if (cancelled) break;
      const line = lines[i];
      currentLine = line;
      lineStartTime = performance.now();
      currentBg = autoSwitchScene ? line.suggestedScene : fixedBackground;
      activeWordIndex = -1;
      isBubbleVisible = line.speaker !== 'none' && line.text.trim().length > 0;

      onProgress({
        currentLine: i + 1,
        totalLines: lines.length,
        actLabel: line.act,
      });

      if (enableBacksound) {
        startBacksound(line.backsound);
      }

      if (line.introSfx && line.introSfx !== 'none') {
        playContextualSfx(line.introSfx);
      }

      if (line.speaker !== 'none' && line.text.trim().length > 0) {
        const preWaitMs =
          line.preDelayMs && line.preDelayMs > 0
            ? Math.round(line.preDelayMs / Math.max(0.75, rateMultiplier))
            : 0;
        if (preWaitMs > 0) {
          isPrePause = true;
          await new Promise<void>((resolve) => {
            activeTimeout = window.setTimeout(resolve, preWaitMs);
          });
          isPrePause = false;
        }
        if (cancelled) break;

        setSpeechDucking(true);
        await new Promise<void>((resolve) => {
          const ctrl = speakWithWordSync({
            text: line.text,
            speaker: line.speaker,
            mood: line.mood,
            ttsMode: effectiveTtsMode,
            geminiVoiceName: isLeftCharacterSpeaker(line.speaker)
              ? rakaGeminiVoice
              : nadiaGeminiVoice,
            voiceURI: isLeftCharacterSpeaker(line.speaker)
              ? rakaVoiceURI
              : nadiaVoiceURI,
            rateMultiplier,
            muted: false,
            onWordChange: (idx) => {
              activeWordIndex = idx;
            },
            onFinish: () => resolve(),
            onError: () => {},
          });
          activeSpeechCancel = ctrl.cancel;
        });
        setSpeechDucking(false);
      }

      if (cancelled) break;

      if (line.reactionSfx && line.reactionSfx !== 'none') {
        playContextualSfx(line.reactionSfx);
      }

      await new Promise<void>((resolve) => {
        activeTimeout = window.setTimeout(resolve, Math.max(240, line.postDelayMs));
      });
    }

    await new Promise((r) => window.setTimeout(r, 320));

    stopBacksound();
    setSpeechDucking(false);
    if (activeRaf !== null) window.cancelAnimationFrame(activeRaf);

    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    await recordingStopped;
    stopKeepaliveFn();

    if (cancelled) {
      throw new Error('Ekspor dibatalkan');
    }

    const actualType = recorder.mimeType || mimeType || 'video/webm';
    const ext = actualType.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: actualType });
    const filename = `${project.id}-${aspectRatio.replace(':', 'x')}.${ext}`;

    return { blob, filename, mimeType: actualType, voiceWarning };
  })();

  return { promise, cancel };
}
