import { useEffect, useState } from 'react';
import type {
  BackgroundScene,
  CameraShotType,
  DialogueLine,
  NadiaExpression,
  RakaExpression,
  StageAspectRatio,
} from '../types/dialogue';
import { createTransparentCutout } from '../utils/cutoutProcessor';
import { SpeechBubble } from './SpeechBubble';

export const STAGE_ASSETS = {
  backgrounds: {
    courtyard: {
      src: '/src/assets/images/campus_courtyard_bg_1796935189033.jpg',
      alt: 'Latar halaman kampus universitas bergaya komik cerah dengan pepohonan dan bangunan akademik',
      label: 'Halaman Kampus',
    },
    library: {
      src: '/src/assets/images/campus_library_bg_1796935190357.jpg',
      alt: 'Latar interior perpustakaan kampus bergaya komik dengan rak buku kayu dan jendela besar',
      label: 'Perpustakaan Kampus',
    },
  },
  objectShots: {
    'object-book': {
      src: '/src/assets/images/shot_object_anatomy_book_1796937387085.jpg',
      alt: 'Shot jarak dekat tangan Nadia menunjuk buku tebal Kedokteran Anatomi dan Fisiologi di perpustakaan',
      label: 'Buku Anatomi & Fisiologi',
    },
    'object-printer': {
      src: '/src/assets/images/shot_object_printer_jam_1796937388386.jpg',
      alt: 'Shot jarak dekat printer koperasi kampus berkedip merah tinta habis mencetak kertas daftar pustaka',
      label: 'Printer Koperasi Kampus',
    },
    'object-pdf': {
      src: '/src/assets/images/shot_object_pdf_screen_1796937388685.jpg',
      alt: 'Shot jarak dekat layar laptop menampilkan file PDF Skripsi Final Fix Revisi 12 dengan format berantakan',
      label: 'Layar File PDF Skripsi',
    },
    'object-lamp': {
      src: '/src/assets/images/shot_object_library_lamp_1796937389232.jpg',
      alt: 'Shot sudut bawah lampu gantung perpustakaan yang berkedip remang di atas rak buku B-4',
      label: 'Lampu Lorong Rak B-4',
    },
  },
  rakaSprites: {
    panic: '/src/assets/images/character_raka_comic_1796935190709.jpg',
    dramatic: '/src/assets/images/character_raka_comic_1796935190709.jpg',
    sheepish: '/src/assets/images/raka_sheepish_comic_1796936843503.jpg',
    speak: '/src/assets/images/raka_sheepish_comic_1796936843503.jpg',
    scared: '/src/assets/images/raka_scared_comic_1796936842357.jpg',
  } satisfies Record<RakaExpression, string>,
  nadiaSprites: {
    deadpan: '/src/assets/images/character_nadia_comic_1796935191696.jpg',
    exasperated: '/src/assets/images/character_nadia_comic_1796935191696.jpg',
    smirk: '/src/assets/images/nadia_smug_comic_1796936844020.jpg',
  } satisfies Record<NadiaExpression, string>,
} as const;

type ObjectShotKey = keyof typeof STAGE_ASSETS.objectShots;

function isObjectShot(shot: CameraShotType): shot is ObjectShotKey {
  return (
    shot === 'object-book' ||
    shot === 'object-printer' ||
    shot === 'object-pdf' ||
    shot === 'object-lamp'
  );
}

interface CharacterStageProps {
  background: BackgroundScene;
  aspectRatio: StageAspectRatio;
  currentLine: DialogueLine;
  showBubble: boolean;
  activeWordIndex: number;
}

export function CharacterStage({
  background,
  aspectRatio,
  currentLine,
  showBubble,
  activeWordIndex,
}: CharacterStageProps) {
  const [cutouts, setCutouts] = useState<Record<string, string>>({});
  const [bgError, setBgError] = useState<Record<BackgroundScene, boolean>>({
    courtyard: false,
    library: false,
  });
  const [rakaError, setRakaError] = useState(false);
  const [nadiaError, setNadiaError] = useState(false);

  useEffect(() => {
    let active = true;
    const uniqueSrcs = Array.from(
      new Set([
        ...Object.values(STAGE_ASSETS.rakaSprites),
        ...Object.values(STAGE_ASSETS.nadiaSprites),
      ])
    );

    uniqueSrcs.forEach((src) => {
      createTransparentCutout(src)
        .then((dataUrl) => {
          if (active) {
            setCutouts((prev) => ({ ...prev, [src]: dataUrl }));
          }
        })
        .catch(() => {});
    });

    return () => {
      active = false;
    };
  }, []);

  const isVertical = aspectRatio === '9:16';
  const cameraShot = currentLine.cameraShot ?? 'wide';
  const objectInsertMode = isObjectShot(cameraShot);

  const isRakaSpeaking =
    showBubble &&
    currentLine.speaker === 'raka' &&
    currentLine.text.trim().length > 0;
  const isNadiaSpeaking =
    showBubble &&
    currentLine.speaker === 'nadia' &&
    currentLine.text.trim().length > 0;
  const isSilentBeat =
    !showBubble ||
    currentLine.speaker === 'none' ||
    currentLine.text.trim().length === 0;

  const rakaExpr = currentLine.rakaExpression;
  const nadiaExpr = currentLine.nadiaExpression;

  const rakaSrcRaw = STAGE_ASSETS.rakaSprites[rakaExpr];
  const nadiaSrcRaw = STAGE_ASSETS.nadiaSprites[nadiaExpr];
  const rakaSrc = cutouts[rakaSrcRaw] ?? rakaSrcRaw;
  const nadiaSrc = cutouts[nadiaSrcRaw] ?? nadiaSrcRaw;

  const rakaAnimClass = (() => {
    if (rakaExpr === 'scared') return 'anim-raka-scared';
    if (isRakaSpeaking) {
      if (rakaExpr === 'panic' || rakaExpr === 'dramatic') {
        return 'anim-raka-panic';
      }
      if (rakaExpr === 'sheepish') return 'anim-raka-sheepish';
      return 'anim-raka-speak';
    }
    if (rakaExpr === 'sheepish') return 'anim-raka-sheepish';
    return 'anim-char-idle-raka';
  })();

  const nadiaAnimClass = (() => {
    if (nadiaExpr === 'exasperated') return 'anim-nadia-exasperated';
    if (isNadiaSpeaking) {
      if (nadiaExpr === 'smirk') return 'anim-nadia-smirk';
      return 'anim-nadia-deadpan';
    }
    if (nadiaExpr === 'smirk') return 'anim-nadia-smirk';
    return 'anim-char-idle-nadia';
  })();

  // Camera Rig transform for Wide vs Face Close-Up shots (compositor-only, zero edge gap)
  const cameraRigStyle = (() => {
    if (objectInsertMode) return undefined;
    if (cameraShot === 'closeup-raka') {
      return isVertical
        ? {
            transformOrigin: '24% 66%',
            transform: 'translate3d(14%, -10%, 0) scale(1.72)',
          }
        : {
            transformOrigin: '23% 50%',
            transform: 'translate3d(9%, 4%, 0) scale(1.75)',
          };
    }
    if (cameraShot === 'closeup-nadia') {
      return isVertical
        ? {
            transformOrigin: '76% 66%',
            transform: 'translate3d(-14%, -10%, 0) scale(1.72)',
          }
        : {
            transformOrigin: '77% 50%',
            transform: 'translate3d(-9%, 4%, 0) scale(1.75)',
          };
    }
    return {
      transformOrigin: '50% 50%',
      transform: 'translate3d(0, 0, 0) scale(1)',
    };
  })();

  const activeBg = STAGE_ASSETS.backgrounds[background];
  const activeObjectShot = objectInsertMode
    ? STAGE_ASSETS.objectShots[cameraShot]
    : null;

  return (
    <div
      className={`relative overflow-hidden rounded-xl border-[3px] border-[#18181B] bg-[#E8E2D5] shadow-[6px_6px_0px_#18181B] transition-[max-width] duration-200 ${
        isVertical
          ? 'mx-auto w-full max-w-[400px] sm:max-w-[420px] aspect-[9/16]'
          : 'w-full aspect-[16/9]'
      }`}
    >
      {objectInsertMode && activeObjectShot ? (
        /* ============================================================
           CONTEXTUAL OBJECT INSERT SHOT (BOOK / PRINTER / PDF / LAMP)
           ============================================================ */
        <>
          <div className="absolute inset-0 z-10 overflow-hidden select-none">
            <img
              key={cameraShot}
              src={activeObjectShot.src}
              alt={activeObjectShot.alt}
              referrerPolicy="no-referrer"
              className="anim-object-push h-full w-full object-cover object-center pointer-events-none"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/15"
              aria-hidden="true"
            />
          </div>

          {/* Small speaker inset bust in bottom corner so viewer sees who is speaking off-camera */}
          <div className="pointer-events-none absolute inset-0 z-20 select-none">
            {(isRakaSpeaking || isNadiaSpeaking) && (
              <div
                className={`absolute bottom-3 ${
                  isRakaSpeaking ? 'left-3' : 'right-3'
                } h-24 w-24 sm:h-28 sm:w-28 overflow-hidden rounded-xl border-[3px] border-[#18181B] bg-[#FAF8F3] shadow-[3px_4px_0px_#18181B]`}
              >
                <img
                  src={isRakaSpeaking ? rakaSrc : nadiaSrc}
                  alt={isRakaSpeaking ? 'Raka' : 'Nadia'}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover object-top ${
                    isRakaSpeaking ? rakaAnimClass : nadiaAnimClass
                  }`}
                />
              </div>
            )}

            {isSilentBeat && currentLine.sfxCue && (
              <div
                className={`pointer-events-none absolute inset-x-0 flex justify-center ${
                  isVertical ? 'top-[22%]' : 'top-[14%]'
                }`}
              >
                <span className="font-display text-lg sm:text-2xl font-extrabold tracking-widest text-[#FFFDF7] [text-shadow:_-2px_-2px_0_#18181B,_2px_-2px_0_#18181B,_-2px_2px_0_#18181B,_2px_2px_0_#18181B]">
                  {currentLine.sfxCue}
                </span>
              </div>
            )}
          </div>
        </>
      ) : (
        /* ============================================================
           WIDE & FACE CLOSE-UP CAMERA RIG (LAYER 1 + LAYER 2)
           ============================================================ */
        <div
          style={cameraRigStyle}
          className="absolute inset-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        >
          {/* LAYER 1 (z-10): Static Backdrop */}
          <div className="absolute inset-0 z-10 select-none">
            {!bgError[background] ? (
              <img
                key={background}
                src={activeBg.src}
                alt={activeBg.alt}
                referrerPolicy="no-referrer"
                onError={() =>
                  setBgError((prev) => ({ ...prev, [background]: true }))
                }
                className={`h-full w-full object-cover object-center pointer-events-none transition-[filter] duration-300 ${
                  currentLine.backsound === 'suspense'
                    ? 'brightness-[0.82] contrast-[1.06]'
                    : 'brightness-100'
                }`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#EDE6D6] to-[#D6CCBA]">
                <span className="font-display text-lg font-bold text-[#52525B]">
                  {activeBg.label}
                </span>
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/30 via-black/10 to-transparent"
              aria-hidden="true"
            />
          </div>

          {/* LAYER 2 (z-20): In-Place Animated Cut-Out Characters */}
          <div className="pointer-events-none absolute inset-0 z-20 select-none">
            {/* LEFT CHARACTER: RAKA */}
            <div
              className={`absolute bottom-[-1%] flex items-end justify-center transition-[transform,filter] duration-200 ease-out ${
                isVertical
                  ? 'left-[-4%] h-[49%] w-[56%]'
                  : 'left-[2%] sm:left-[5%] md:left-[7%] h-[63%] sm:h-[69%] md:h-[73%] w-[42%] sm:w-[36%] md:w-[32%]'
              } ${
                isRakaSpeaking
                  ? 'z-20 scale-[1.045] -translate-y-1 brightness-105'
                  : isNadiaSpeaking
                  ? 'z-10 scale-[0.975] brightness-[0.91]'
                  : 'z-10 scale-100 brightness-100'
              }`}
            >
              <div
                className={`relative h-full w-full flex items-end justify-center ${rakaAnimClass}`}
              >
                {isRakaSpeaking &&
                  (rakaExpr === 'panic' || rakaExpr === 'dramatic') && (
                    <svg
                      className="anim-comic-accent pointer-events-none absolute -top-3 right-[12%] h-10 w-10 text-[#D9482B]"
                      viewBox="0 0 40 40"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M8 24L13 10M20 22L26 7M30 27L38 17"
                        stroke="currentColor"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}

                {rakaExpr === 'scared' && (
                  <svg
                    className="anim-comic-accent pointer-events-none absolute top-[8%] left-[14%] h-9 w-9 text-[#38BDF8]"
                    viewBox="0 0 36 36"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M18 4 C14 12, 11 17, 11 22 A7 7 0 0 0 25 22 C25 17, 22 12, 18 4 Z"
                      fill="#BAE6FD"
                      stroke="#18181B"
                      strokeWidth="2.5"
                    />
                  </svg>
                )}

                {!rakaError ? (
                  <img
                    src={rakaSrc}
                    alt={`Raka dengan ekspresi ${rakaExpr}`}
                    referrerPolicy="no-referrer"
                    onError={() => setRakaError(true)}
                    className="max-h-full max-w-full object-contain object-bottom drop-shadow-[0_8px_16px_rgba(24,24,27,0.35)]"
                  />
                ) : (
                  <div className="flex h-48 w-36 items-center justify-center rounded-t-2xl border-2 border-[#18181B] bg-[#2D3E5E] text-white font-display font-bold">
                    Raka
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT CHARACTER: NADIA */}
            <div
              className={`absolute bottom-[-1%] flex items-end justify-center transition-[transform,filter] duration-200 ease-out ${
                isVertical
                  ? 'right-[-4%] h-[49%] w-[56%]'
                  : 'right-[2%] sm:right-[5%] md:right-[7%] h-[63%] sm:h-[69%] md:h-[73%] w-[42%] sm:w-[36%] md:w-[32%]'
              } ${
                isNadiaSpeaking
                  ? 'z-20 scale-[1.045] -translate-y-1 brightness-105'
                  : isRakaSpeaking
                  ? 'z-10 scale-[0.975] brightness-[0.91]'
                  : 'z-10 scale-100 brightness-100'
              }`}
            >
              <div
                className={`relative h-full w-full flex items-end justify-center ${nadiaAnimClass}`}
              >
                {nadiaExpr === 'exasperated' && (
                  <svg
                    className="anim-comic-accent pointer-events-none absolute top-[12%] left-[12%] h-8 w-8 text-[#64748B]"
                    viewBox="0 0 32 32"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M22 10 C18 8, 12 10, 10 15 M24 18 C19 17, 15 19, 13 23"
                      stroke="#18181B"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                )}

                {!nadiaError ? (
                  <img
                    src={nadiaSrc}
                    alt={`Nadia dengan ekspresi ${nadiaExpr}`}
                    referrerPolicy="no-referrer"
                    onError={() => setNadiaError(true)}
                    className="max-h-full max-w-full object-contain object-bottom drop-shadow-[0_8px_16px_rgba(24,24,27,0.35)]"
                  />
                ) : (
                  <div className="flex h-48 w-36 items-center justify-center rounded-t-2xl border-2 border-[#18181B] bg-[#5C7A67] text-white font-display font-bold">
                    Nadia
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Silent / Awkward / Creepy Pause Comic Onomatopoeia outside zoom rig so it stays centered */}
      {!objectInsertMode && isSilentBeat && currentLine.sfxCue && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-25 flex justify-center ${
            isVertical ? 'top-[22%]' : 'top-[14%]'
          }`}
        >
          <span className="font-display text-lg sm:text-2xl font-extrabold tracking-widest text-[#FFFDF7] [text-shadow:_-2px_-2px_0_#18181B,_2px_-2px_0_#18181B,_-2px_2px_0_#18181B,_2px_2px_0_#18181B]">
            {currentLine.sfxCue}
          </span>
        </div>
      )}

      {/* ============================================================
          LAYER 3 (z-30): CONDITIONAL WORD-SYNC SPEECH BUBBLE
          ============================================================ */}
      <SpeechBubble
        lineId={currentLine.id}
        speaker={currentLine.speaker}
        mood={currentLine.mood}
        cameraShot={cameraShot}
        text={currentLine.text}
        sfxCue={currentLine.sfxCue}
        visible={showBubble}
        aspectRatio={aspectRatio}
        activeWordIndex={activeWordIndex}
      />
    </div>
  );
}
