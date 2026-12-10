import type {
  BacksoundMood,
  CameraShotType,
  CharacterMood,
  IstriExpression,
  NadiaExpression,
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
    backsound === 'suspense' ||
    /\b(hantu|seram|horor|gelap|mistis|merinding|berkedip|jangan menoleh|lenyap|hilang|bayangan|suara aneh|setan|kubur|lorong)\b/i.test(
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
        suamiExpression: 'panik',
        istriExpression: 'curiga',
        cameraShot: inferCameraShot('closeup-raka'),
        suggestedCue: 'HIIIII...',
      };
    }
    return {
      speakerMood: 'idle',
      rakaExpression: 'sheepish',
      nadiaExpression: 'deadpan',
      suamiExpression: 'kabur',
      istriExpression: 'melotot',
      cameraShot: inferCameraShot('wide'),
      suggestedCue: 'KRIK... KRIK...',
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
      explicitMood === 'pasrah'
    ) {
      suamiExpr = explicitMood;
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
      suamiExpr === 'panik' || suamiExpr === 'pasrah'
        ? 'melotot'
        : suamiExpr === 'canggung'
        ? 'curiga'
        : isSmugSarcasticContext
        ? 'kesal'
        : 'smirk';

    const speakerMood: CharacterMood =
      explicitMood !== 'auto'
        ? explicitMood
        : isSmugSarcasticContext
        ? 'punchline'
        : suamiExpr;

    return {
      speakerMood,
      rakaExpression:
        suamiExpr === 'panik' || suamiExpr === 'pasrah'
          ? 'panic'
          : suamiExpr === 'canggung'
          ? 'sheepish'
          : 'speak',
      nadiaExpression:
        istriListener === 'melotot' || istriListener === 'kesal'
          ? 'exasperated'
          : istriListener === 'curiga'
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
        speakerMood === 'punchline'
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
      explicitMood === 'kesal'
    ) {
      istriExpr = explicitMood;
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
      istriExpr === 'melotot' || istriExpr === 'kesal'
        ? 'panik'
        : istriExpr === 'curiga'
        ? 'canggung'
        : 'santai';

    const speakerMood: CharacterMood =
      explicitMood !== 'auto'
        ? explicitMood
        : istriExpr === 'melotot'
        ? 'glare'
        : isSmugSarcasticContext
        ? 'punchline'
        : istriExpr;

    return {
      speakerMood,
      rakaExpression:
        suamiListener === 'panik'
          ? 'panic'
          : suamiListener === 'canggung'
          ? 'sheepish'
          : 'speak',
      nadiaExpression:
        istriExpr === 'melotot' || istriExpr === 'kesal'
          ? 'exasperated'
          : istriExpr === 'curiga'
          ? 'deadpan'
          : 'smirk',
      suamiExpression: suamiListener,
      istriExpression: istriExpr,
      cameraShot: inferCameraShot(
        speakerMood === 'punchline' ? 'punchline-zoom' : 'closeup-istri'
      ),
      suggestedCue:
        istriExpr === 'melotot'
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
