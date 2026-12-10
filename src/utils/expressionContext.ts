import type {
  BacksoundMood,
  CameraShotType,
  CharacterMood,
  NadiaExpression,
  RakaExpression,
  SoundEffectType,
  SpeakerId,
} from '../types/dialogue';

export interface ContextualExpressions {
  speakerMood: CharacterMood;
  rakaExpression: RakaExpression;
  nadiaExpression: NadiaExpression;
  cameraShot: CameraShotType;
  suggestedCue?: string;
}

/**
 * Infers appropriate character expressions AND camera shot framing
 * (wide, face close-up, or contextual object insert shot) from dialogue meaning.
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

  const isScaryContext =
    sfx === 'creepy' ||
    sfx === 'mencekam' ||
    backsound === 'suspense' ||
    /\b(hantu|seram|horor|gelap|mistis|merinding|berkedip|jangan menoleh|lenyap|hilang|bayangan|suara aneh|setan|kubur|lorong)\b/i.test(
      lower
    );

  const isSheepishContext =
    /\b(eh\.\.\.|maaf|hehe|malu|lupa|salah|pantas|ketahuan|hehehe|aduh|bingung|anu|sebenernya|sebenarnya)\b/i.test(
      lower
    );

  const isPanicContext =
    sfx === 'gasp' ||
    /!{2,}|\?!/.test(text) ||
    /\b(kiamat|panik|tolong|gawat|khianat|celaka|mati|deadline|hancur|rusak|kehabisan|cepetan|buruan)\b/i.test(
      lower
    );

  const isSmugSarcasticContext =
    sfx === 'laugh' ||
    sfx === 'applause' ||
    /\b(bukannya|ngapain|soalnya|lagipula|kenapa|nyari|comic sans|gorengan|otakmu|sudahlah|jelas|pasti|tentu saja)\b/i.test(
      lower
    );

  const isExasperatedContext =
    sfx === 'boo' ||
    /\b(ampun|capek|lelah|heran|bisa-bisanya|astaga|haduh|pertama|kedua|ngaco|ngarang)\b/i.test(
      lower
    );

  // Infer contextual camera shot (object insert shot vs face close-up vs wide)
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
        cameraShot: inferCameraShot('closeup-raka'),
        suggestedCue: 'HIIIII...',
      };
    }
    return {
      speakerMood: 'idle',
      rakaExpression: 'sheepish',
      nadiaExpression: 'deadpan',
      cameraShot: inferCameraShot('wide'),
      suggestedCue: 'KRIK... KRIK...',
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
