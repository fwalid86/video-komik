import { STAGE_ASSETS } from '../components/CharacterStage';
import type {
  BackgroundScene,
  CameraShotType,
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
  prepareBatchRoleVoices,
  speakWithWordSync,
  tokenizeWords,
  TtsApiError,
  type TtsEngineMode,
} from './ttsEngine';

export interface VideoExportOptions {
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

function isObjectShot(
  shot: CameraShotType
): shot is keyof typeof STAGE_ASSETS.objectShots {
  return (
    shot === 'object-book' ||
    shot === 'object-printer' ||
    shot === 'object-pdf' ||
    shot === 'object-lamp'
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
      lines,
      aspectRatio,
      fixedBackground = 'courtyard',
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

    // Trigger audio graph resume synchronously inside user gesture call stack
    const exportAudioPromise = prepareExportAudioGraph();

    const uniqueSpriteUrls = Array.from(
      new Set([
        ...Object.values(STAGE_ASSETS.rakaSprites),
        ...Object.values(STAGE_ASSETS.nadiaSprites),
      ])
    );

    const objectShotEntries = Object.entries(STAGE_ASSETS.objectShots);

    const [exportAudio, courtyardImg, libraryImg, objectImages, spriteResults] =
      await Promise.all([
        exportAudioPromise,
        loadImage(STAGE_ASSETS.backgrounds.courtyard.src),
        loadImage(STAGE_ASSETS.backgrounds.library.src),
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
    const objectShotMap = new Map<string, HTMLImageElement>(objectImages);
    const spriteMap = new Map<string, HTMLImageElement>(spriteResults);

    if (cancelled) {
      stopKeepaliveFn();
      throw new Error('Ekspor dibatalkan');
    }

    // Batch-prepare all character voices in at most 2 API requests (1 Raka + 1 Nadia)
    let effectiveTtsMode: TtsEngineMode = ttsMode;
    let voiceWarning: string | undefined;

    if (effectiveTtsMode === 'gemini') {
      onProgress({
        currentLine: 1,
        totalLines: lines.length,
        actLabel: 'Menyiapkan suara dialog per karakter (2 permintaan)...',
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
        if (err instanceof TtsApiError && (err.status === 429 || err.status === 503)) {
          effectiveTtsMode = 'browser';
          voiceWarning =
            'Kuota AI TTS penuh, jadi video hanya merekam backsound & efek suara (suara browser tidak ikut terekam oleh browser).';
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
    let lineStartTime = performance.now();
    const startTime = performance.now();

    const renderFrame = () => {
      if (cancelled) return;
      const nowMs = performance.now();
      const t = (nowMs - startTime) / 1000;
      const lineElapsed = Math.min(1, (nowMs - lineStartTime) / 4500);
      ctx.clearRect(0, 0, width, height);

      const shot = currentLine.cameraShot ?? 'wide';
      const objectMode = isObjectShot(shot);

      const isRakaSpeaking =
        isBubbleVisible &&
        currentLine.speaker === 'raka' &&
        currentLine.text.trim().length > 0;
      const isNadiaSpeaking =
        isBubbleVisible &&
        currentLine.speaker === 'nadia' &&
        currentLine.text.trim().length > 0;

      const rakaRaw = STAGE_ASSETS.rakaSprites[currentLine.rakaExpression];
      const nadiaRaw = STAGE_ASSETS.nadiaSprites[currentLine.nadiaExpression];
      const rakaImg = spriteMap.get(rakaRaw)!;
      const nadiaImg = spriteMap.get(nadiaRaw)!;

      if (objectMode) {
        // OBJECT INSERT SHOT WITH SUBTLE PUSH-IN + SPEAKER CORNER INSET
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

        if (isRakaSpeaking || isNadiaSpeaking) {
          const insetSize = isVertical ? 120 : 124;
          const ix = isRakaSpeaking ? 22 : width - insetSize - 22;
          const iy = height - insetSize - 22;
          const speakerImg = isRakaSpeaking ? rakaImg : nadiaImg;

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
        // WIDE OR FACE CLOSE-UP CAMERA RIG
        ctx.save();
        if (shot === 'closeup-raka') {
          const ox = width * (isVertical ? 0.24 : 0.23);
          const oy = height * (isVertical ? 0.66 : 0.5);
          const tx = width * (isVertical ? 0.14 : 0.09);
          const ty = height * (isVertical ? -0.1 : 0.04);
          const sc = isVertical ? 1.72 : 1.75;
          ctx.translate(ox + tx, oy + ty);
          ctx.scale(sc, sc);
          ctx.translate(-ox, -oy);
        } else if (shot === 'closeup-nadia') {
          const ox = width * (isVertical ? 0.76 : 0.77);
          const oy = height * (isVertical ? 0.66 : 0.5);
          const tx = width * (isVertical ? -0.14 : -0.09);
          const ty = height * (isVertical ? -0.1 : 0.04);
          const sc = isVertical ? 1.72 : 1.75;
          ctx.translate(ox + tx, oy + ty);
          ctx.scale(sc, sc);
          ctx.translate(-ox, -oy);
        }

        // LAYER 1: Static locked background
        const bgImg = currentBg === 'courtyard' ? courtyardImg : libraryImg;
        ctx.save();
        if (currentLine.backsound === 'suspense') {
          ctx.filter = 'brightness(0.82) contrast(1.06)';
        }
        drawCoverImage(ctx, bgImg, width, height);
        ctx.restore();

        const grad = ctx.createLinearGradient(0, height - 140, 0, height);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.32)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, height - 140, width, 140);

        // LAYER 2: Animated Cut-Out Characters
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
          const scale = speaking ? 1.045 : dimmed ? 0.975 : 1.0;

          if (side === 'left') {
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

          ctx.save();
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

        if (isRakaSpeaking) {
          drawCharacter(nadiaImg, 'right', false, true);
          drawCharacter(rakaImg, 'left', true, false);
        } else if (isNadiaSpeaking) {
          drawCharacter(rakaImg, 'left', false, true);
          drawCharacter(nadiaImg, 'right', true, false);
        } else {
          drawCharacter(rakaImg, 'left', false, false);
          drawCharacter(nadiaImg, 'right', false, false);
        }

        ctx.restore();
      }

      if (
        (!isBubbleVisible ||
          currentLine.speaker === 'none' ||
          currentLine.text.trim().length === 0) &&
        currentLine.sfxCue
      ) {
        ctx.save();
        ctx.font = `800 ${isVertical ? 34 : 30}px "Bricolage Grotesque", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#18181B';
        ctx.fillStyle = '#FFFDF7';
        const cueY = isVertical ? height * 0.25 : height * 0.18;
        ctx.strokeText(currentLine.sfxCue, width / 2, cueY);
        ctx.fillText(currentLine.sfxCue, width / 2, cueY);
        ctx.restore();
      }

      // LAYER 3: Conditional Word-Highlighted Comic Speech Bubble
      if (
        isBubbleVisible &&
        (currentLine.speaker === 'raka' || currentLine.speaker === 'nadia') &&
        currentLine.text.trim().length > 0
      ) {
        const isRaka = currentLine.speaker === 'raka';
        const isEnergetic =
          currentLine.mood === 'panic' || currentLine.mood === 'dramatic';
        const isScared = currentLine.mood === 'scared';
        const isCloseup =
          shot === 'closeup-raka' || shot === 'closeup-nadia';

        const bubbleW = isVertical ? width * 0.86 : width * 0.44;
        const padX = 24;
        const padY = 20;
        const fontSize = isVertical ? 26 : 22;
        const lineHeight = fontSize * 1.42;
        const words = tokenizeWords(currentLine.text);

        ctx.font = `${isEnergetic ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", sans-serif`;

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

        const bx = isVertical
          ? (width - bubbleW) / 2
          : isCloseup
          ? isRaka
            ? width - bubbleW - width * 0.05
            : width * 0.05
          : isRaka
          ? width * 0.055
          : width - bubbleW - width * 0.055;
        const by = isVertical ? height * 0.06 : height * 0.07;

        const bubbleFill = isScared
          ? '#F3F6FA'
          : isEnergetic
          ? '#FFFDF4'
          : '#FFFDF9';

        ctx.save();
        ctx.fillStyle = '#18181B';
        drawRoundedRectPath(ctx, bx + 5, by + 6, bubbleW, bubbleH, 22);
        ctx.fill();

        ctx.fillStyle = bubbleFill;
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 4;
        drawRoundedRectPath(ctx, bx, by, bubbleW, bubbleH, 22);
        ctx.fill();
        ctx.stroke();

        // Tail: sideways for 16:9 closeups, downward otherwise
        if (!isVertical && isCloseup) {
          const tailTopY = by + 34;
          const tailTipY = tailTopY + 12;
          const tailBaseX = isRaka ? bx + 2 : bx + bubbleW - 2;
          const tailTipX = isRaka ? bx - 22 : bx + bubbleW + 22;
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
          ctx.strokeStyle = '#18181B';
          ctx.lineWidth = 4;
          ctx.stroke();
        } else {
          const tailBaseX = isRaka ? bx + 54 : bx + bubbleW - 54;
          const tailTipX = isRaka ? tailBaseX - 10 : tailBaseX + 10;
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
          ctx.strokeStyle = '#18181B';
          ctx.lineWidth = 4;
          ctx.stroke();
        }

        ctx.font = `700 17px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = isScared
          ? '#334155'
          : isRaka
          ? '#D9482B'
          : '#2D6A4F';
        const headerLabel = currentLine.sfxCue
          ? `${isRaka ? 'Raka' : 'Nadia'} · ${currentLine.sfxCue}`
          : isRaka
          ? 'Raka'
          : 'Nadia';
        ctx.fillText(headerLabel, bx + padX, by + padY + 14);

        ctx.font = `${isEnergetic ? '700' : '600'} ${fontSize}px "Plus Jakarta Sans", sans-serif`;
        wrappedLines.forEach((lineTokens, rIdx) => {
          let cursorX = bx + padX;
          const textY = by + padY + headerH + fontSize + rIdx * lineHeight;

          lineTokens.forEach((tok) => {
            const isActive = activeWordIndex >= 0 && tok.index === activeWordIndex;
            const isUpcoming = activeWordIndex >= 0 && tok.index > activeWordIndex;

            if (isActive) {
              ctx.fillStyle = isScared ? '#CBD5E1' : '#FDE047';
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

            ctx.fillStyle = isUpcoming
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

    // Give MediaRecorder audio/video tracks 150ms to initialize cleanly before first line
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
        setSpeechDucking(true);
        await new Promise<void>((resolve) => {
          const ctrl = speakWithWordSync({
            text: line.text,
            speaker: line.speaker,
            mood: line.mood,
            ttsMode: effectiveTtsMode,
            geminiVoiceName:
              line.speaker === 'raka' ? rakaGeminiVoice : nadiaGeminiVoice,
            voiceURI: line.speaker === 'raka' ? rakaVoiceURI : nadiaVoiceURI,
            rateMultiplier,
            muted: false,
            onWordChange: (idx) => {
              activeWordIndex = idx;
            },
            onFinish: () => resolve(),
            onError: () => {
              // Auto-fallback inside speakWithWordSync handles audio; resolve proceeds via onFinish
            },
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
        activeTimeout = window.setTimeout(resolve, Math.max(450, line.postDelayMs));
      });
    }

    // Allow final SFX tail to finish before stopping MediaRecorder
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
    const filename = `raka-nadia-${aspectRatio.replace(':', 'x')}.${ext}`;

    return { blob, filename, mimeType: actualType, voiceWarning };
  })();

  return { promise, cancel };
}
