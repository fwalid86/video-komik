import { useEffect, useState } from 'react';
import type {
  BackgroundScene,
  CameraShotType,
  ComicProject,
  DialogueLine,
  IstriExpression,
  JakaExpression,
  NadiaExpression,
  PocongExpression,
  RakaExpression,
  StageAspectRatio,
  SuamiExpression,
} from '../types/dialogue';
import { createTransparentCutout } from '../utils/cutoutProcessor';
import { isLeftCharacterSpeaker, isRightCharacterSpeaker } from '../utils/ttsEngine';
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
    'living-room': {
      src: '/src/assets/images/suami_istri_living_room_bg_1796941829602.jpg',
      alt: 'Latar ruang tamu rumah modern Indonesia bergaya komik 2D semi-realistis dengan sofa dan TV',
      label: 'Ruang Tamu',
    },
    dining: {
      src: '/src/assets/images/suami_istri_dining_bg_1796941829754.jpg',
      alt: 'Latar ruang makan dan dapur rumah Indonesia bergaya komik 2D semi-realistis yang hangat',
      label: 'Meja Makan',
    },
    'family-room': {
      src: '/src/assets/images/ruang_keluarga_cermin_bg_1796943473176.jpg',
      alt: 'Latar ruang keluarga Indonesia bergaya komik 2D dengan sofa dan cermin berdiri',
      label: 'Ruang Keluarga',
    },
    'bedroom-night': {
      src: '/src/assets/images/kamar_tidur_malam_bg_1796945797875.jpg',
      alt: 'Latar kamar tidur rumah Indonesia pukul 02.13 malam dengan pencahayaan kebiruan redup',
      label: 'Kamar Malam 02:13',
    },
    'under-bed-dark': {
      src: '/src/assets/images/bawah_ranjang_horor_bg_1796945798856.jpg',
      alt: 'Sudut kamera rendah menyorot bayangan gelap di bawah tempat tidur tengah malam',
      label: 'Bawah Tempat Tidur',
    },
    'pos-ronda': {
      src: '/src/assets/images/pos_ronda_malam_bg_1796947813953.jpg',
      alt: 'Latar Pos Ronda kayu kampung Indonesia tengah malam dengan kentongan bambu dan termos kopi',
      label: 'Pos Ronda Malam',
    },
    'gang-pisang': {
      src: '/src/assets/images/gang_pohon_pisang_bg_1796947814211.jpg',
      alt: 'Latar gang kampung berkabut malam hari di samping pohon pisang dan gerobak gorengan menyala',
      label: 'Gang Pohon Pisang',
    },
  } satisfies Record<BackgroundScene, { src: string; alt: string; label: string }>,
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
    'object-phone': {
      src: '/src/assets/images/shot_hp_dering_istri_1796945798498.jpg',
      alt: 'Shot jarak dekat layar ponsel berdering di kamar gelap menampilkan panggilan masuk ISTRI',
      label: 'Layar HP · Panggilan Masuk ISTRI',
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
    exasperated: '/src/assets/images/nadia_exasperated_comic_1796936842734.jpg',
    smirk: '/src/assets/images/nadia_smug_comic_1796936844020.jpg',
  } satisfies Record<NadiaExpression, string>,
  suamiSprites: {
    santai: '/src/assets/images/char_suami_santai_1796941828906.jpg',
    panik: '/src/assets/images/char_suami_panik_1796941829657.jpg',
    kabur: '/src/assets/images/char_suami_panik_1796941829657.jpg',
    canggung: '/src/assets/images/char_suami_canggung_1796944204936.jpg',
    'sok-bijak': '/src/assets/images/char_suami_sok_bijak_1796944205980.jpg',
    pasrah: '/src/assets/images/char_suami_pasrah_1796944206187.jpg',
    ketakutan: '/src/assets/images/char_suami_horor_ketakutan_1796945798602.jpg',
    berbisik: '/src/assets/images/char_suami_horor_ketakutan_1796945798602.jpg',
  } satisfies Record<SuamiExpression, string>,
  istriSprites: {
    melotot: '/src/assets/images/char_istri_melotot_1796941829660.jpg',
    smirk: '/src/assets/images/char_istri_smirk_1796941829624.jpg',
    awww: '/src/assets/images/char_istri_awww_1796944207441.jpg',
    curiga: '/src/assets/images/char_istri_curiga_1796944206410.jpg',
    kesal: '/src/assets/images/char_istri_kesal_1796944205892.jpg',
    pucat: '/src/assets/images/char_istri_pucat_takut_1796945799898.jpg',
    'teror-senyum': '/src/assets/images/char_perempuan_misterius_hitam_1796945801040.jpg',
  } satisfies Record<IstriExpression, string>,
  jakaSprites: {
    panik: '/src/assets/images/char_jaka_ronda_panik_1796947812754.jpg',
    ketakutan: '/src/assets/images/char_jaka_ronda_panik_1796947812754.jpg',
    'sok-berani': '/src/assets/images/char_jaka_ronda_sok_berani_1796947814264.jpg',
    santai: '/src/assets/images/char_jaka_ronda_sok_berani_1796947814264.jpg',
  } satisfies Record<JakaExpression, string>,
  pocongSprites: {
    galau: '/src/assets/images/char_pocong_galau_kocak_1796947814583.jpg',
    cengengesan: '/src/assets/images/char_pocong_cengengesan_kocak_1796947815744.jpg',
  } satisfies Record<PocongExpression, string>,
} as const;

type ObjectShotKey = keyof typeof STAGE_ASSETS.objectShots;

export function isObjectShot(shot: CameraShotType): shot is ObjectShotKey {
  return (
    shot === 'object-book' ||
    shot === 'object-printer' ||
    shot === 'object-pdf' ||
    shot === 'object-lamp' ||
    shot === 'object-phone'
  );
}

export function resolveLineSprites(
  castMode: ComicProject['castMode'],
  line: DialogueLine
): { leftSrc: string; rightSrc: string } {
  if (castMode === 'pasutri') {
    const suamiExpr: SuamiExpression =
      line.suamiExpression ??
      (line.mood === 'ketakutan' || line.mood === 'scared'
        ? 'ketakutan'
        : line.mood === 'berbisik'
        ? 'berbisik'
        : line.mood === 'kabur'
        ? 'kabur'
        : line.mood === 'panik' || line.mood === 'panic'
        ? 'panik'
        : line.mood === 'canggung' || line.mood === 'sheepish'
        ? 'canggung'
        : line.mood === 'sok-bijak' || line.mood === 'punchline'
        ? 'sok-bijak'
        : line.mood === 'pasrah'
        ? 'pasrah'
        : 'santai');
    const istriExpr: IstriExpression =
      line.istriExpression ??
      (line.mood === 'teror-senyum'
        ? 'teror-senyum'
        : line.mood === 'pucat' || line.mood === 'telepon'
        ? 'pucat'
        : line.mood === 'glare' || line.mood === 'melotot'
        ? 'melotot'
        : line.mood === 'curiga'
        ? 'curiga'
        : line.mood === 'kesal' || line.mood === 'exasperated'
        ? 'kesal'
        : line.mood === 'awww'
        ? 'awww'
        : 'smirk');
    return {
      leftSrc: STAGE_ASSETS.suamiSprites[suamiExpr],
      rightSrc: STAGE_ASSETS.istriSprites[istriExpr],
    };
  }

  if (castMode === 'horor-kocak') {
    const jakaExpr: JakaExpression =
      line.jakaExpression ??
      (line.mood === 'panik' || line.mood === 'panic'
        ? 'panik'
        : line.mood === 'ketakutan' || line.mood === 'scared'
        ? 'ketakutan'
        : line.mood === 'santai'
        ? 'santai'
        : 'sok-berani');
    const pocongExpr: PocongExpression =
      line.pocongExpression ??
      (line.mood === 'cengengesan' ||
      line.mood === 'kesal-kocak' ||
      line.mood === 'punchline'
        ? 'cengengesan'
        : 'galau');
    return {
      leftSrc: STAGE_ASSETS.jakaSprites[jakaExpr],
      rightSrc: STAGE_ASSETS.pocongSprites[pocongExpr],
    };
  }

  return {
    leftSrc: STAGE_ASSETS.rakaSprites[line.rakaExpression],
    rightSrc: STAGE_ASSETS.nadiaSprites[line.nadiaExpression],
  };
}

interface CharacterStageProps {
  project: ComicProject;
  background: BackgroundScene;
  aspectRatio: StageAspectRatio;
  currentLine: DialogueLine;
  showBubble: boolean;
  activeWordIndex: number;
  isPrePause?: boolean;
}

export function CharacterStage({
  project,
  background,
  aspectRatio,
  currentLine,
  showBubble,
  activeWordIndex,
  isPrePause = false,
}: CharacterStageProps) {
  const [cutouts, setCutouts] = useState<Record<string, string>>({});
  const [bgError, setBgError] = useState<Record<string, boolean>>({});
  const [leftError, setLeftError] = useState(false);
  const [rightError, setRightError] = useState(false);

  useEffect(() => {
    let active = true;
    const uniqueSrcs = Array.from(
      new Set([
        ...Object.values(STAGE_ASSETS.rakaSprites),
        ...Object.values(STAGE_ASSETS.nadiaSprites),
        ...Object.values(STAGE_ASSETS.suamiSprites),
        ...Object.values(STAGE_ASSETS.istriSprites),
        ...Object.values(STAGE_ASSETS.jakaSprites),
        ...Object.values(STAGE_ASSETS.pocongSprites),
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
  const isPasutri = project.castMode === 'pasutri';
  const isHororKocak = project.castMode === 'horor-kocak';

  const isLeftSpeaking =
    showBubble &&
    !isPrePause &&
    isLeftCharacterSpeaker(currentLine.speaker) &&
    currentLine.text.trim().length > 0;
  const isRightSpeaking =
    showBubble &&
    !isPrePause &&
    isRightCharacterSpeaker(currentLine.speaker) &&
    currentLine.text.trim().length > 0;
  const isLeftPending =
    isPrePause && isLeftCharacterSpeaker(currentLine.speaker);
  const isRightPending =
    isPrePause && isRightCharacterSpeaker(currentLine.speaker);
  const isSilentBeat =
    !showBubble ||
    currentLine.speaker === 'none' ||
    currentLine.text.trim().length === 0;

  const { leftSrc: leftSrcRaw, rightSrc: rightSrcRaw } = resolveLineSprites(
    project.castMode,
    currentLine
  );
  const leftSrc = cutouts[leftSrcRaw] ?? leftSrcRaw;
  const rightSrc = cutouts[rightSrcRaw] ?? rightSrcRaw;

  const rakaExpr = currentLine.rakaExpression;
  const nadiaExpr = currentLine.nadiaExpression;
  const jakaExpr: JakaExpression =
    currentLine.jakaExpression ??
    (currentLine.mood === 'panik' || currentLine.mood === 'panic'
      ? 'panik'
      : currentLine.mood === 'ketakutan' || currentLine.mood === 'scared'
      ? 'ketakutan'
      : currentLine.mood === 'santai'
      ? 'santai'
      : 'sok-berani');
  const pocongExpr: PocongExpression =
    currentLine.pocongExpression ??
    (currentLine.mood === 'cengengesan' ||
    currentLine.mood === 'kesal-kocak' ||
    currentLine.mood === 'punchline'
      ? 'cengengesan'
      : 'galau');
  const suamiExpr: SuamiExpression =
    currentLine.suamiExpression ??
    (currentLine.mood === 'ketakutan' || currentLine.mood === 'scared'
      ? 'ketakutan'
      : currentLine.mood === 'berbisik'
      ? 'berbisik'
      : currentLine.mood === 'kabur'
      ? 'kabur'
      : currentLine.mood === 'panik' || currentLine.mood === 'panic'
      ? 'panik'
      : currentLine.mood === 'canggung' || currentLine.mood === 'sheepish'
      ? 'canggung'
      : currentLine.mood === 'sok-bijak' || currentLine.mood === 'punchline'
      ? 'sok-bijak'
      : currentLine.mood === 'pasrah'
      ? 'pasrah'
      : 'santai');
  const istriExpr: IstriExpression =
    currentLine.istriExpression ??
    (currentLine.mood === 'teror-senyum'
      ? 'teror-senyum'
      : currentLine.mood === 'pucat' || currentLine.mood === 'telepon'
      ? 'pucat'
      : currentLine.mood === 'glare' || currentLine.mood === 'melotot'
      ? 'melotot'
      : currentLine.mood === 'curiga'
      ? 'curiga'
      : currentLine.mood === 'kesal' || currentLine.mood === 'exasperated'
      ? 'kesal'
      : currentLine.mood === 'awww'
      ? 'awww'
      : 'smirk');

  const isHorrorNight =
    currentLine.backsound === 'horror-night' ||
    background === 'bedroom-night' ||
    background === 'under-bed-dark' ||
    background === 'pos-ronda' ||
    background === 'gang-pisang' ||
    (!isHororKocak &&
      (suamiExpr === 'ketakutan' ||
        suamiExpr === 'berbisik' ||
        istriExpr === 'pucat' ||
        istriExpr === 'teror-senyum'));
  const isBlackout = Boolean(currentLine.blackoutScreen);
  const isSlowUnderBedPan =
    currentLine.stageAction === 'lihat-bawah-ranjang';

  const isKaburEnding =
    isPasutri &&
    (currentLine.stageAction === 'kabur-bantal' ||
      currentLine.stageAction === 'lempar-bantal' ||
      suamiExpr === 'kabur');
  const isPillowThrown =
    isPasutri && currentLine.stageAction === 'lempar-bantal';
  const isMelototShock =
    isPasutri &&
    (currentLine.stageAction === 'melotot-shock' ||
      (isRightSpeaking && istriExpr === 'melotot'));

  const leftAnimClass = (() => {
    if (isHororKocak) {
      if (jakaExpr === 'panik') return 'anim-raka-panic';
      if (jakaExpr === 'ketakutan') return 'anim-suami-ketakutan';
      if (isLeftSpeaking && jakaExpr === 'sok-berani') return 'anim-jaka-swagger';
      if (isLeftSpeaking) return 'anim-suami-santai';
      return 'anim-char-idle-raka';
    }
    if (isPasutri) {
      if (isKaburEnding) return 'anim-suami-kabur';
      if (suamiExpr === 'ketakutan') return 'anim-suami-ketakutan';
      if (suamiExpr === 'berbisik') return 'anim-suami-berbisik';
      if (suamiExpr === 'panik') return 'anim-raka-panic';
      if (suamiExpr === 'canggung') return 'anim-raka-sheepish';
      if (suamiExpr === 'sok-bijak') return 'anim-suami-sok-bijak';
      if (suamiExpr === 'pasrah') return 'anim-suami-pasrah';
      if (isLeftSpeaking) return 'anim-suami-santai';
      return 'anim-char-idle-raka';
    }
    if (rakaExpr === 'scared') return 'anim-raka-scared';
    if (isLeftSpeaking) {
      if (rakaExpr === 'panic' || rakaExpr === 'dramatic') {
        return 'anim-raka-panic';
      }
      if (rakaExpr === 'sheepish') return 'anim-raka-sheepish';
      return 'anim-raka-speak';
    }
    if (rakaExpr === 'sheepish') return 'anim-raka-sheepish';
    return 'anim-char-idle-raka';
  })();

  const rightAnimClass = (() => {
    if (isHororKocak) {
      if (
        currentLine.introSfx === 'pocong-loncat' ||
        (isRightSpeaking && pocongExpr === 'cengengesan')
      ) {
        return 'anim-pocong-hop';
      }
      if (isRightSpeaking) return 'anim-nadia-smirk';
      return 'anim-char-idle-nadia';
    }
    if (isPasutri) {
      if (istriExpr === 'teror-senyum') return 'anim-perempuan-teror';
      if (istriExpr === 'pucat') return 'anim-istri-pucat';
      if (isRightSpeaking && istriExpr === 'melotot') return 'anim-istri-melotot';
      if (isRightSpeaking && istriExpr === 'awww') return 'anim-istri-awww';
      if (istriExpr === 'curiga') return 'anim-istri-curiga';
      if (istriExpr === 'kesal') return 'anim-istri-kesal';
      if (istriExpr === 'melotot') return 'anim-nadia-exasperated';
      if (isRightSpeaking) return 'anim-nadia-smirk';
      return 'anim-char-idle-nadia';
    }
    if (nadiaExpr === 'exasperated') return 'anim-nadia-exasperated';
    if (isRightSpeaking) {
      if (nadiaExpr === 'smirk') return 'anim-nadia-smirk';
      return 'anim-nadia-deadpan';
    }
    if (nadiaExpr === 'smirk') return 'anim-nadia-smirk';
    return 'anim-char-idle-nadia';
  })();

  // Camera Rig transform for Wide, Face Close-Up, Punchline Zoom & Fourth-Wall Camera shots
  const cameraRigStyle = (() => {
    if (objectInsertMode) return undefined;

    const isZoomLeft =
      cameraShot === 'closeup-raka' ||
      cameraShot === 'closeup-suami' ||
      cameraShot === 'closeup-jaka' ||
      ((cameraShot === 'punchline-zoom' || cameraShot === 'camera-fourth-wall') &&
        isLeftCharacterSpeaker(currentLine.speaker));

    const isZoomRight =
      cameraShot === 'closeup-nadia' ||
      cameraShot === 'closeup-istri' ||
      cameraShot === 'closeup-pocong' ||
      (cameraShot === 'punchline-zoom' &&
        isRightCharacterSpeaker(currentLine.speaker));

    const isPunchZoom =
      cameraShot === 'punchline-zoom' || cameraShot === 'camera-fourth-wall';
    const zoomScale = isPunchZoom
      ? isVertical
        ? 1.88
        : 1.92
      : isVertical
      ? 1.72
      : 1.75;

    if (isZoomLeft) {
      return isVertical
        ? {
            transformOrigin: '24% 66%',
            transform: `translate3d(14%, -10%, 0) scale(${zoomScale})`,
          }
        : {
            transformOrigin: '23% 50%',
            transform: `translate3d(9%, 4%, 0) scale(${zoomScale})`,
          };
    }

    if (isZoomRight) {
      return isVertical
        ? {
            transformOrigin: '76% 66%',
            transform: `translate3d(-14%, -10%, 0) scale(${zoomScale})`,
          }
        : {
            transformOrigin: '77% 50%',
            transform: `translate3d(-9%, 4%, 0) scale(${zoomScale})`,
          };
    }

    return {
      transformOrigin: '50% 50%',
      transform: 'translate3d(0, 0, 0) scale(1)',
    };
  })();

  const activeBg =
    STAGE_ASSETS.backgrounds[background] ??
    STAGE_ASSETS.backgrounds[project.scenes[0]?.id ?? 'living-room'];
  const activeObjectShot = objectInsertMode
    ? STAGE_ASSETS.objectShots[cameraShot]
    : null;

  const activeSpeakerName =
    currentLine.speakerDisplayOverride ||
    (isLeftCharacterSpeaker(currentLine.speaker)
      ? project.leftCharacter.name
      : isRightCharacterSpeaker(currentLine.speaker)
      ? project.rightCharacter.name
      : '');

  return (
    <div
      className={`relative overflow-hidden rounded-xl border-[3px] border-[#18181B] shadow-[6px_6px_0px_#18181B] transition-[max-width] duration-200 ${
        isBlackout
          ? 'bg-[#040406]'
          : isHorrorNight
          ? 'bg-[#0B1324]'
          : 'bg-[#E8E2D5]'
      } ${
        isVertical
          ? 'mx-auto w-full max-w-[400px] sm:max-w-[420px] aspect-[9/16]'
          : 'w-full aspect-[16/9]'
      }`}
    >
      {isBlackout ? (
        /* ============================================================
           CUT TO BLACK (2-SECOND BLACK SCREEN BEFORE WHISPERED ENDING)
           ============================================================ */
        <div
          className="absolute inset-0 z-10 bg-[#040406] select-none"
          aria-label="Layar gelap sebelum suara bisikan terakhir"
        >
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_40%,rgba(0,0,0,0.9)_100%)]"
            aria-hidden="true"
          />
          {isPrePause && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="font-mono text-[11px] uppercase tracking-[0.3em] text-white/30">
                CUT TO BLACK
              </span>
            </div>
          )}
        </div>
      ) : objectInsertMode && activeObjectShot ? (
        /* ============================================================
           CONTEXTUAL OBJECT INSERT SHOT (BOOK / PRINTER / PDF / LAMP / PHONE)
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
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/20"
              aria-hidden="true"
            />
          </div>

          <div className="pointer-events-none absolute inset-0 z-20 select-none">
            {(isLeftSpeaking || isRightSpeaking) && (
              <div
                className={`absolute bottom-3 ${
                  isLeftSpeaking ? 'left-3' : 'right-3'
                } h-24 w-24 sm:h-28 sm:w-28 overflow-hidden rounded-xl border-[3px] border-[#18181B] ${
                  isHorrorNight ? 'bg-[#0F172A]' : 'bg-[#FAF8F3]'
                } shadow-[3px_4px_0px_#18181B]`}
              >
                <img
                  src={isLeftSpeaking ? leftSrc : rightSrc}
                  alt={activeSpeakerName}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover object-top ${
                    isLeftSpeaking ? leftAnimClass : rightAnimClass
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
           WIDE, FACE CLOSE-UP & PUNCHLINE ZOOM CAMERA RIG
           ============================================================ */
        <div
          style={cameraRigStyle}
          className="absolute inset-0 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
        >
          {/* LAYER 1 (z-10): Static Backdrop */}
          <div className="absolute inset-0 z-10 select-none overflow-hidden">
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
                  isSlowUnderBedPan ? 'anim-horror-pan' : ''
                } ${
                  isHorrorNight
                    ? 'brightness-[0.86] contrast-[1.12] saturate-[0.88]'
                    : currentLine.backsound === 'suspense'
                    ? 'brightness-[0.82] contrast-[1.06]'
                    : isMelototShock
                    ? 'contrast-[1.08] saturate-[1.08]'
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
            {isHorrorNight && (
              <div
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(30,58,138,0.12)_0%,rgba(2,6,23,0.52)_100%)]"
                aria-hidden="true"
              />
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/40 via-black/15 to-transparent"
              aria-hidden="true"
            />
          </div>

          {/* LAYER 2 (z-20): In-Place Animated Cut-Out Characters */}
          <div className="pointer-events-none absolute inset-0 z-20 select-none">
            {/* LEFT CHARACTER: RAKA or SUAMI */}
            <div
              className={`absolute bottom-[-1%] flex items-end justify-center transition-[transform,filter] duration-200 ease-out ${
                isVertical
                  ? 'left-[-4%] h-[49%] w-[56%]'
                  : 'left-[2%] sm:left-[5%] md:left-[7%] h-[63%] sm:h-[69%] md:h-[73%] w-[42%] sm:w-[36%] md:w-[32%]'
              } ${
                isLeftSpeaking
                  ? 'z-20 scale-[1.045] -translate-y-1 brightness-105'
                  : isRightSpeaking
                  ? 'z-10 scale-[0.975] brightness-[0.91]'
                  : 'z-10 scale-100 brightness-100'
              }`}
            >
              <div
                key={isKaburEnding ? `kabur-${currentLine.id}` : 'left-steady'}
                className={`relative h-full w-full flex items-end justify-center ${leftAnimClass}`}
              >
                {isLeftSpeaking &&
                  (rakaExpr === 'panic' ||
                    rakaExpr === 'dramatic' ||
                    suamiExpr === 'panik' ||
                    (isHororKocak && jakaExpr === 'panik')) && (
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

                {!isPasutri &&
                  (rakaExpr === 'scared' ||
                    (isHororKocak && jakaExpr === 'ketakutan')) && (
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

                {!leftError ? (
                  <img
                    src={leftSrc}
                    alt={`${project.leftCharacter.name} (${
                      isHororKocak
                        ? jakaExpr
                        : isPasutri
                        ? suamiExpr
                        : rakaExpr
                    })`}
                    referrerPolicy="no-referrer"
                    onError={() => setLeftError(true)}
                    className="max-h-full max-w-full object-contain object-bottom drop-shadow-[0_8px_16px_rgba(24,24,27,0.35)]"
                  />
                ) : (
                  <div className="flex h-48 w-36 items-center justify-center rounded-t-2xl border-2 border-[#18181B] bg-[#2D3E5E] text-white font-display font-bold">
                    {project.leftCharacter.name}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT CHARACTER: NADIA or ISTRI */}
            <div
              className={`absolute bottom-[-1%] flex items-end justify-center transition-[transform,filter] duration-200 ease-out ${
                isVertical
                  ? 'right-[-4%] h-[49%] w-[56%]'
                  : 'right-[2%] sm:right-[5%] md:right-[7%] h-[63%] sm:h-[69%] md:h-[73%] w-[42%] sm:w-[36%] md:w-[32%]'
              } ${
                isRightSpeaking
                  ? 'z-20 scale-[1.045] -translate-y-1 brightness-105'
                  : isLeftSpeaking
                  ? 'z-10 scale-[0.975] brightness-[0.91]'
                  : 'z-10 scale-100 brightness-100'
              }`}
            >
              <div
                className={`relative h-full w-full flex items-end justify-center ${rightAnimClass}`}
              >
                {!isPasutri && nadiaExpr === 'exasperated' && (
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

                {/* Comic glare lightning marks when Istri melotot */}
                {isMelototShock && (
                  <svg
                    className="anim-comic-accent pointer-events-none absolute -top-2 left-[10%] h-11 w-11 text-[#F59E0B]"
                    viewBox="0 0 44 44"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 30L6 14M22 24L22 6M32 28L40 15"
                      stroke="#D9482B"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M18 16L22 8L26 16"
                      stroke="#FACC15"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}

                {/* Sweet comic hearts when Istri says "Awww..." */}
                {isPasutri && isRightSpeaking && istriExpr === 'awww' && (
                  <svg
                    className="anim-comic-accent pointer-events-none absolute top-[4%] left-[14%] h-9 w-9 text-[#E11D48]"
                    viewBox="0 0 36 36"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M18 30s-10-6.4-10-13.6C8 12.2 11.2 9.5 14.5 9.5c2 0 3.1 1 3.5 2 .4-1 1.5-2 3.5-2 3.3 0 6.5 2.7 6.5 6.9C28 23.6 18 30 18 30z" />
                  </svg>
                )}

                {!rightError ? (
                  <img
                    src={rightSrc}
                    alt={`${project.rightCharacter.name} (${
                      isHororKocak
                        ? pocongExpr
                        : isPasutri
                        ? istriExpr
                        : nadiaExpr
                    })`}
                    referrerPolicy="no-referrer"
                    onError={() => setRightError(true)}
                    className="max-h-full max-w-full object-contain object-bottom drop-shadow-[0_8px_16px_rgba(24,24,27,0.35)]"
                  />
                ) : (
                  <div className="flex h-48 w-36 items-center justify-center rounded-t-2xl border-2 border-[#18181B] bg-[#5C7A67] text-white font-display font-bold">
                    {project.rightCharacter.name}
                  </div>
                )}
              </div>
            </div>

            {/* Comic Phone Prop when Suami is playing HP or Istri grabs HP */}
            {isPasutri &&
              (currentLine.stageAction === 'main-hp' ||
                currentLine.stageAction === 'ambil-hp') && (
                <div
                  className={`pointer-events-none absolute z-25 ${
                    currentLine.stageAction === 'ambil-hp'
                      ? isVertical
                        ? 'right-[28%] bottom-[21%]'
                        : 'right-[25%] bottom-[28%]'
                      : isVertical
                      ? 'left-[29%] bottom-[21%]'
                      : 'left-[26%] bottom-[28%]'
                  }`}
                  aria-hidden="true"
                >
                  <div className="flex h-9 w-5.5 rotate-[-12deg] items-center justify-center rounded-md border-2 border-[#18181B] bg-[#18181B] shadow-[2px_2px_0px_rgba(24,24,27,0.45)]">
                    <div className="h-6.5 w-4 rounded-[2px] bg-[#DBEAFE]" />
                  </div>
                </div>
              )}

            {/* Flying Throw Pillow when Istri throws pillow at Suami */}
            {isPillowThrown && (
              <svg
                key={`pillow-${currentLine.id}`}
                className={`anim-pillow-throw pointer-events-none absolute z-30 ${
                  isVertical
                    ? 'right-[22%] bottom-[28%] h-16 w-16'
                    : 'right-[26%] bottom-[38%] h-20 w-20'
                }`}
                viewBox="0 0 64 64"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M14 16 C24 12, 40 12, 50 16 C54 24, 54 40, 50 48 C40 52, 24 52, 14 48 C10 40, 10 24, 14 16 Z"
                  fill="#FDE68A"
                  stroke="#18181B"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M22 22 L42 42 M42 22 L22 42"
                  stroke="#D97706"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
        </div>
      )}

      {/* Fourth-Wall Camera Recording Indicator when Suami addresses audience */}
      {currentLine.stageAction === 'hadap-kamera' && (
        <div
          className="pointer-events-none absolute inset-4 z-25 border-2 border-dashed border-[#FFFDF7]/50 rounded-lg"
          aria-hidden="true"
        />
      )}

      {/* Comedic 1-2s Pre-Punchline Anticipation Beat ("..." pause before answer) — hidden on blackout */}
      {isPrePause && !isBlackout && (isLeftPending || isRightPending) && (
        <div
          className={`pointer-events-none absolute z-30 ${
            isVertical
              ? isLeftPending
                ? 'left-[10%] top-[18%]'
                : 'right-[10%] top-[18%]'
              : isLeftPending
              ? 'left-[14%] top-[14%]'
              : 'right-[14%] top-[14%]'
          }`}
        >
          <div className="rounded-2xl border-[3px] border-[#18181B] bg-[#FFFDF7] px-4 py-2 shadow-[3px_4px_0px_#18181B]">
            <span className="font-display text-base sm:text-lg font-extrabold tracking-widest text-[#18181B]">
              ...
            </span>
          </div>
        </div>
      )}

      {/* Timecode chip in corner for 60-second pacing clarity */}
      {currentLine.timecode && (
        <div className="pointer-events-none absolute bottom-2.5 left-3 z-25 rounded bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white/90 tabular-nums">
          {currentLine.timecode}
        </div>
      )}

      {/* Silent / Awkward / Ending Comic Onomatopoeia outside zoom rig so it stays centered */}
      {!objectInsertMode && !isBlackout && isSilentBeat && currentLine.sfxCue && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-25 flex justify-center px-4 text-center ${
            currentLine.endingCardText
              ? isVertical
                ? 'top-[13%]'
                : 'top-[10%]'
              : isVertical
              ? 'top-[22%]'
              : 'top-[14%]'
          }`}
        >
          <span className="font-display text-lg sm:text-2xl font-extrabold tracking-widest text-[#FFFDF7] [text-shadow:_-2px_-2px_0_#18181B,_2px_-2px_0_#18181B,_-2px_2px_0_#18181B,_2px_2px_0_#18181B]">
            {currentLine.sfxCue}
          </span>
        </div>
      )}

      {/* Ending Punchline / Horror Twist Text Card Overlay */}
      {currentLine.endingCardText && (!isBlackout || !isPrePause) && (
        <div
          className={`pointer-events-none absolute inset-x-4 z-35 flex justify-center ${
            isBlackout
              ? isVertical
                ? 'bottom-[15%]'
                : 'bottom-[13%]'
              : isVertical
              ? 'top-[23%]'
              : 'top-[22%]'
          }`}
        >
          <div
            className={`max-w-[92%] rounded-2xl border-[3px] px-5 py-4 text-center ${
              isBlackout
                ? 'border-[#DC2626]/70 bg-[#0B0D12] text-[#F8FAFC] shadow-[0_12px_36px_rgba(220,38,38,0.22)]'
                : 'border-[#18181B] bg-[#FFFDF4] text-[#18181B] shadow-[5px_6px_0px_#18181B]'
            }`}
          >
            <p className="font-display text-base sm:text-xl font-extrabold leading-snug tracking-tight">
              {currentLine.endingCardText}
            </p>
          </div>
        </div>
      )}

      {/* ============================================================
          LAYER 3 (z-30): CONDITIONAL WORD-SYNC SPEECH BUBBLE
          ============================================================ */}
      <SpeechBubble
        lineId={currentLine.id}
        speaker={currentLine.speaker}
        speakerDisplayName={activeSpeakerName}
        mood={currentLine.mood}
        cameraShot={cameraShot}
        text={currentLine.text}
        visible={showBubble && !isPrePause}
        aspectRatio={aspectRatio}
        activeWordIndex={activeWordIndex}
        hideTail={isBlackout}
      />
    </div>
  );
}
