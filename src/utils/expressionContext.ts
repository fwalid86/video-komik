import type {
  BacksoundMood,
  CameraShotType,
  CharacterMood,
  IstriExpression,
  JakaExpression,
  NadiaExpression,
  PocongExpression,
  RakaExpression,
  SoundEffectType,
  SpeakerId,
  SuamiExpression,
} from '../types/dialogue';

export interface ContextualExpressions {
  speakerMood: CharacterMood;
  rakaExpression: RakaExpression;
  nadiaExpression: NadiaExpression;
  suamiExpression: SuamiExpression;
  istriExpression: IstriExpression;
  jakaExpression?: JakaExpression;
  pocongExpression?: PocongExpression;
  cameraShot: CameraShotType;
  suggestedCue?: string;
}

/**
 * Infers appropriate character expressions AND camera shot framing
 * (wide, face close-up, punchline zoom, or contextual object insert shot) from dialogue meaning.
 */
export function resolveContextualExpressions(params: {
  speaker: SpeakerId;
  text: string;
  explicitMood?: CharacterMood | 'auto';
  explicitShot?: CameraShotType | 'auto';
  sfx?: SoundEffectType;
  backsound?: BacksoundMood;
}): ContextualExpressions {
  const {
    speaker,
    text,
    explicitMood = 'auto',
    explicitShot = 'auto',
    sfx = 'none',
    backsound = 'campus',
  } = params;
  const lower = text.toLowerCase();

  const isAwkwardHusbandContext =
    /\b(sedikit|khilaf|maaf|pengalaman|piring nasi|hehe|bingung|anu|takut|salah|jujur atau)\b/i.test(
      lower
    );

  const isResignedHusbandContext =
    /\b(teman-teman|pernikahan|tidur di luar|dua pilihan|sofa|pilihan ganda|alasan)\b/i.test(
      lower
    );

  const isKnowItAllHusbandContext =
    /\b(berbeda|logika|google|mutusin|cantik dan gemuk|secara teknis|jelas|sebenarnya)\b/i.test(
      lower
    );

  const isSuspiciousWifeContext =
    /\b(gemuk|bohong|mantan|kenapa|contohnya|tanya|lihat|tatap|curiga|balikan|maksudnya)\b/i.test(
      lower
    );

  const isAnnoyedWifeContext =
    /\b(mulai sekarang|jangan pernah|kebutuhan banyak|bosan|terserah|ampun|capek|ya udah)\b/i.test(
      lower
    );

  const isScaryContext =
    sfx === 'creepy' ||
    sfx === 'mencekam' ||
    sfx === 'piring-pecah' ||
    sfx === 'cekikikan' ||
    sfx === 'bisikan' ||
    sfx === 'detak-jam' ||
    backsound === 'suspense' ||
    backsound === 'horror-night' ||
    /\b(hantu|seram|horor|gelap|mistis|merinding|berkedip|jangan menoleh|lenyap|hilang|bayangan|suara aneh|setan|kubur|lorong|suara siapa|bawah tempat tidur|jangan bergerak|jangan keluar|tidur di sini|jangan bangunkan|piring|cekikikan|bisik|kamar mandi|berdiri di sampingku)\b/i.test(
      lower
    );

  const isWhisperHorrorContext =
    sfx === 'bisikan' ||
    /\b(dengar suara itu|jangan bergerak|jangan bangunkan|pelan-pelan|sayang\.\.\.|bisik)\b/i.test(
      lower
    );

  const isSinisterTwistContext =
    /\b(ngajak aku tidur di sini|senyum|mata hitam|perempuan misterius)\b/i.test(
      lower
    );

  const isPhoneCallContext =
    sfx === 'telepon-dering' ||
    /\b(hp-ku berbunyi|hp berdering|penelepon|angkat telepon|di telepon|kamar mandi)\b/i.test(
      lower
    );

  const isSheepishContext =
    /\b(eh\.\.\.|maaf|hehe|malu|lupa|salah|pantas|ketahuan|hehehe|aduh|bingung|anu|sebenernya|sebenarnya|takut|khilaf)\b/i.test(
      lower
    );

  const isPanicContext =
    sfx === 'gasp' ||
    sfx === 'melotot' ||
    /!{2,}|\?!/.test(text) ||
    /\b(kiamat|panik|tolong|gawat|khianat|celaka|mati|deadline|hancur|rusak|kehabisan|cepetan|buruan|masss|maunya apa|makan angin|seberapa|jujur!)\b/i.test(
      lower
    );

  const isSmugSarcasticContext =
    sfx === 'laugh' ||
    sfx === 'applause' ||
    /\b(bukannya|ngapain|soalnya|lagipula|nyari|comic sans|gorengan|otakmu|sudahlah|pasti|tentu saja|skincare|rumah tangga|google|mutusin|pilihan ganda|berbeda|dua piring)\b/i.test(
      lower
    );

  const isExasperatedContext =
    sfx === 'boo' ||
    /\b(ampun|capek|lelah|heran|bisa-bisanya|astaga|haduh|pertama|kedua|ngaco|ngarang|terserah)\b/i.test(
      lower
    );

  const inferCameraShot = (
    fallbackShot: CameraShotType
  ): CameraShotType => {
    if (explicitShot !== 'auto') return explicitShot;

    if (isPhoneCallContext) {
      return 'object-phone';
    }
    if (/\b(buku|anatomi|fisiologi|kedokteran|halaman|kupeluk|baca|referensi)\b/i.test(lower)) {
      return 'object-book';
    }
    if (/\b(printer|tinta|koperasi|nge-print|print|cetak|daftar pustaka)\b/i.test(lower)) {
      return 'object-printer';
    }
    if (/\b(pdf|skripsi|file|margin|comic sans|times new roman|revisi|laptop)\b/i.test(lower)) {
      return 'object-pdf';
    }
    if (/\b(lampu|lorong|rak b|berkedip|gelap|bayangan|saklar)\b/i.test(lower)) {
      return 'object-lamp';
    }

    return fallbackShot;
  };

  if (speaker === 'none') {
    if (isScaryContext) {
      return {
        speakerMood: 'idle',
        rakaExpression: 'scared',
        nadiaExpression: 'deadpan',
        suamiExpression: 'ketakutan',
        istriExpression: 'pucat',
        jakaExpression: 'panik',
        pocongExpression: 'galau',
        cameraShot: inferCameraShot('wide'),
        suggestedCue:
          sfx === 'pocong-loncat'
            ? 'BOING! BOING!'
            : sfx === 'kentongan'
            ? 'TENG! TENG!'
            : sfx === 'piring-pecah'
            ? 'PRANG!!'
            : sfx === 'cekikikan'
            ? 'HIHIHI...'
            : sfx === 'telepon-dering'
            ? 'KRING!! ISTRI'
            : 'HIIIII...',
      };
    }
    return {
      speakerMood: 'idle',
      rakaExpression: 'sheepish',
      nadiaExpression: 'deadpan',
      suamiExpression: 'kabur',
      istriExpression: 'melotot',
      jakaExpression: 'sok-berani',
      pocongExpression: 'cengengesan',
      cameraShot: inferCameraShot('wide'),
      suggestedCue: 'KRIK... KRIK...',
    };
  }

  if (speaker === 'jaka') {
    let jakaExpr: JakaExpression;
    if (
      explicitMood === 'panik' ||
      explicitMood === 'ketakutan' ||
      explicitMood === 'sok-berani' ||
      explicitMood === 'santai'
    ) {
      jakaExpr = explicitMood;
    } else if (isPanicContext || sfx === 'kentongan') {
      jakaExpr = 'panik';
    } else if (isScaryContext) {
      jakaExpr = 'ketakutan';
    } else if (
      /\b(halah|alasan|seprai|maling|kenapa|emang|rimbun|nongkrong)\b/i.test(
        lower
      )
    ) {
      jakaExpr = 'sok-berani';
    } else {
      jakaExpr = 'santai';
    }

    const pocongListener: PocongExpression =
      jakaExpr === 'panik' || jakaExpr === 'ketakutan' ? 'galau' : 'cengengesan';

    return {
      speakerMood: jakaExpr,
      rakaExpression:
        jakaExpr === 'panik' || jakaExpr === 'ketakutan' ? 'panic' : 'speak',
      nadiaExpression: 'deadpan',
      suamiExpression: jakaExpr === 'panik' ? 'panik' : 'sok-bijak',
      istriExpression: 'smirk',
      jakaExpression: jakaExpr,
      pocongExpression: pocongListener,
      cameraShot: inferCameraShot(
        jakaExpr === 'panik' && text.includes('?!')
          ? 'camera-fourth-wall'
          : 'closeup-jaka'
      ),
      suggestedCue:
        jakaExpr === 'panik'
          ? 'PANIK KENTONGAN!'
          : jakaExpr === 'ketakutan'
          ? 'MERINDING!'
          : jakaExpr === 'sok-berani'
          ? 'SOK BERANI!'
          : 'HERAN SANTAI',
    };
  }

  if (speaker === 'pocong') {
    let pocongExpr: PocongExpression;
    if (explicitMood === 'galau' || explicitMood === 'cengengesan') {
      pocongExpr = explicitMood;
    } else if (
      explicitMood === 'kesal-kocak' ||
      /\b(ori|pingsan|gorengan|tahu bulat|meninggal|hehe|lah)\b/i.test(lower) ||
      sfx === 'kocak' ||
      sfx === 'laugh'
    ) {
      pocongExpr = 'cengengesan';
    } else {
      pocongExpr = 'galau';
    }

    const jakaListener: JakaExpression =
      pocongExpr === 'cengengesan' && /\b(tahu bulat|pingsan)\b/i.test(lower)
        ? 'panik'
        : 'sok-berani';

    return {
      speakerMood: explicitMood !== 'auto' ? explicitMood : pocongExpr,
      rakaExpression: jakaListener === 'panik' ? 'panic' : 'sheepish',
      nadiaExpression: pocongExpr === 'cengengesan' ? 'smirk' : 'deadpan',
      suamiExpression: jakaListener === 'panik' ? 'panik' : 'canggung',
      istriExpression: 'smirk',
      jakaExpression: jakaListener,
      pocongExpression: pocongExpr,
      cameraShot: inferCameraShot(
        /\b(hajatan|tahu bulat)\b/i.test(lower)
          ? 'punchline-zoom'
          : 'closeup-pocong'
      ),
      suggestedCue:
        pocongExpr === 'cengengesan' ? 'CENGENGESAN!' : 'POCONG GALAU',
    };
  }

  if (speaker === 'suami') {
    let suamiExpr: SuamiExpression;
    if (
      explicitMood === 'santai' ||
      explicitMood === 'panik' ||
      explicitMood === 'kabur' ||
      explicitMood === 'canggung' ||
      explicitMood === 'sok-bijak' ||
      explicitMood === 'pasrah' ||
      explicitMood === 'ketakutan' ||
      explicitMood === 'berbisik'
    ) {
      suamiExpr = explicitMood;
    } else if (isScaryContext && isWhisperHorrorContext) {
      suamiExpr = 'berbisik';
    } else if (isScaryContext) {
      suamiExpr = 'ketakutan';
    } else if (isResignedHusbandContext) {
      suamiExpr = 'pasrah';
    } else if (isKnowItAllHusbandContext) {
      suamiExpr = 'sok-bijak';
    } else if (isAwkwardHusbandContext || isSheepishContext) {
      suamiExpr = 'canggung';
    } else if (isPanicContext) {
      suamiExpr = 'panik';
    } else {
      suamiExpr = 'santai';
    }

    const istriListener: IstriExpression =
      suamiExpr === 'ketakutan' || suamiExpr === 'berbisik'
        ? isSinisterTwistContext
          ? 'teror-senyum'
          : 'pucat'
        : suamiExpr === 'panik' || suamiExpr === 'pasrah'
        ? 'melotot'
        : suamiExpr === 'canggung'
        ? 'curiga'
        : isSmugSarcasticContext
        ? 'kesal'
        : 'smirk';

    const speakerMood: CharacterMood =
      explicitMood !== 'auto'
        ? explicitMood
        : isSmugSarcasticContext && !isScaryContext
        ? 'punchline'
        : suamiExpr;

    return {
      speakerMood,
      rakaExpression:
        suamiExpr === 'ketakutan' || suamiExpr === 'berbisik'
          ? 'scared'
          : suamiExpr === 'panik' || suamiExpr === 'pasrah'
          ? 'panic'
          : suamiExpr === 'canggung'
          ? 'sheepish'
          : 'speak',
      nadiaExpression:
        istriListener === 'melotot' || istriListener === 'kesal'
          ? 'exasperated'
          : istriListener === 'curiga' || istriListener === 'pucat'
          ? 'deadpan'
          : 'smirk',
      suamiExpression: suamiExpr,
      istriExpression: istriListener,
      cameraShot: inferCameraShot(
        suamiExpr === 'pasrah'
          ? 'camera-fourth-wall'
          : speakerMood === 'punchline' || suamiExpr === 'sok-bijak'
          ? 'punchline-zoom'
          : 'closeup-suami'
      ),
      suggestedCue:
        suamiExpr === 'ketakutan'
          ? 'MERINDING · GEMETAR!'
          : suamiExpr === 'berbisik'
          ? 'BERBISIK TEGANG...'
          : speakerMood === 'punchline'
          ? 'PUNCHLINE!'
          : suamiExpr === 'pasrah'
          ? 'PASRAH KE KAMERA'
          : suamiExpr === 'sok-bijak'
          ? 'SOK BIJAK!'
          : suamiExpr === 'canggung'
          ? 'CANGGUNG...'
          : suamiExpr === 'panik'
          ? 'PANIK!'
          : 'SANTAI',
    };
  }

  if (speaker === 'istri') {
    let istriExpr: IstriExpression;
    if (
      explicitMood === 'melotot' ||
      explicitMood === 'smirk' ||
      explicitMood === 'awww' ||
      explicitMood === 'curiga' ||
      explicitMood === 'kesal' ||
      explicitMood === 'pucat' ||
      explicitMood === 'teror-senyum'
    ) {
      istriExpr = explicitMood;
    } else if (isSinisterTwistContext) {
      istriExpr = 'teror-senyum';
    } else if (isScaryContext) {
      istriExpr = 'pucat';
    } else if (explicitMood === 'glare' || isPanicContext) {
      istriExpr = 'melotot';
    } else if (/\b(awww|hehehe|sayang|cinta|cantik)\b/i.test(lower)) {
      istriExpr = 'awww';
    } else if (isAnnoyedWifeContext) {
      istriExpr = 'kesal';
    } else if (isSuspiciousWifeContext) {
      istriExpr = 'curiga';
    } else {
      istriExpr = 'smirk';
    }

    const suamiListener: SuamiExpression =
      istriExpr === 'teror-senyum' || istriExpr === 'pucat'
        ? 'ketakutan'
        : istriExpr === 'melotot' || istriExpr === 'kesal'
        ? 'panik'
        : istriExpr === 'curiga'
        ? 'canggung'
        : 'santai';

    const speakerMood: CharacterMood =
      explicitMood !== 'auto'
        ? explicitMood
        : istriExpr === 'melotot'
        ? 'glare'
        : isSmugSarcasticContext && !isScaryContext
        ? 'punchline'
        : istriExpr;

    return {
      speakerMood,
      rakaExpression:
        suamiListener === 'ketakutan'
          ? 'scared'
          : suamiListener === 'panik'
          ? 'panic'
          : suamiListener === 'canggung'
          ? 'sheepish'
          : 'speak',
      nadiaExpression:
        istriExpr === 'melotot' || istriExpr === 'kesal'
          ? 'exasperated'
          : istriExpr === 'curiga' || istriExpr === 'pucat'
          ? 'deadpan'
          : 'smirk',
      suamiExpression: suamiListener,
      istriExpression: istriExpr,
      cameraShot: inferCameraShot(
        speakerMood === 'punchline' || istriExpr === 'teror-senyum'
          ? 'punchline-zoom'
          : 'closeup-istri'
      ),
      suggestedCue:
        istriExpr === 'teror-senyum'
          ? 'PLOT TWIST · MATA HITAM!'
          : istriExpr === 'pucat'
          ? 'WAJAH PUCAT · KETAKUTAN'
          : istriExpr === 'melotot'
          ? 'MELOTOT!'
          : istriExpr === 'kesal'
          ? 'KESAL!'
          : istriExpr === 'curiga'
          ? 'CURIGA...'
          : istriExpr === 'awww'
          ? 'AWWW...'
          : 'CEPLAS-CEPLOS',
    };
  }

  if (speaker === 'raka') {
    let rakaExpr: RakaExpression;
    if (explicitMood !== 'auto' && isRakaExpression(explicitMood)) {
      rakaExpr = explicitMood;
    } else if (isScaryContext) {
      rakaExpr = 'scared';
    } else if (isSheepishContext) {
      rakaExpr = 'sheepish';
    } else if (isPanicContext) {
      rakaExpr = 'panic';
    } else if (text.includes('!')) {
      rakaExpr = 'dramatic';
    } else {
      rakaExpr = 'sheepish';
    }

    const nadiaListener: NadiaExpression =
      rakaExpr === 'scared'
        ? 'deadpan'
        : rakaExpr === 'panic' || rakaExpr === 'dramatic'
        ? isExasperatedContext
          ? 'exasperated'
          : 'deadpan'
        : 'smirk';

    const suggestedCue =
      rakaExpr === 'scared'
        ? 'MERINDING!'
        : rakaExpr === 'panic'
        ? 'PANIK!'
        : rakaExpr === 'dramatic'
        ? 'DRAMATIS!'
        : 'CANGGUNG...';

    return {
      speakerMood: rakaExpr,
      rakaExpression: rakaExpr,
      nadiaExpression: nadiaListener,
      suamiExpression: rakaExpr === 'panic' ? 'panik' : 'santai',
      istriExpression: 'smirk',
      cameraShot: inferCameraShot('closeup-raka'),
      suggestedCue,
    };
  }

  // Speaker === 'nadia'
  let nadiaExpr: NadiaExpression;
  if (explicitMood !== 'auto' && isNadiaExpression(explicitMood)) {
    nadiaExpr = explicitMood;
  } else if (isSmugSarcasticContext) {
    nadiaExpr = 'smirk';
  } else if (isExasperatedContext) {
    nadiaExpr = 'exasperated';
  } else {
    nadiaExpr = 'deadpan';
  }

  const rakaListener: RakaExpression = isScaryContext ? 'scared' : 'sheepish';

  const suggestedCue =
    nadiaExpr === 'smirk'
      ? 'JLEB'
      : nadiaExpr === 'exasperated'
      ? 'HELA NAPAS...'
      : 'DATAR';

  return {
    speakerMood: nadiaExpr,
    rakaExpression: rakaListener,
    nadiaExpression: nadiaExpr,
    suamiExpression: 'panik',
    istriExpression: nadiaExpr === 'exasperated' ? 'melotot' : 'smirk',
    cameraShot: inferCameraShot('closeup-nadia'),
    suggestedCue,
  };
}

function isRakaExpression(m: CharacterMood): m is RakaExpression {
  return (
    m === 'panic' ||
    m === 'dramatic' ||
    m === 'scared' ||
    m === 'sheepish' ||
    m === 'speak'
  );
}

function isNadiaExpression(m: CharacterMood): m is NadiaExpression {
  return m === 'deadpan' || m === 'smirk' || m === 'exasperated';
}
