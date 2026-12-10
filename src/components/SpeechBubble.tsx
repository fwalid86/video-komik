import { AnimatePresence, motion } from 'motion/react';
import { useMemo } from 'react';
import type {
  CameraShotType,
  CharacterMood,
  SpeakerId,
  StageAspectRatio,
} from '../types/dialogue';
import { isLeftCharacterSpeaker, tokenizeWords } from '../utils/ttsEngine';

interface SpeechBubbleProps {
  lineId: string;
  speaker: SpeakerId;
  speakerDisplayName?: string;
  mood: CharacterMood;
  cameraShot: CameraShotType;
  text: string;
  sfxCue?: string;
  visible: boolean;
  aspectRatio: StageAspectRatio;
  activeWordIndex: number;
}

export function SpeechBubble({
  lineId,
  speaker,
  speakerDisplayName,
  mood,
  cameraShot,
  text,
  sfxCue,
  visible,
  aspectRatio,
  activeWordIndex,
}: SpeechBubbleProps) {
  const shouldRender =
    visible &&
    speaker !== 'none' &&
    text.trim().length > 0;

  const isLeft = isLeftCharacterSpeaker(speaker);
  const isEnergetic =
    mood === 'panic' ||
    mood === 'panik' ||
    mood === 'dramatic' ||
    mood === 'glare' ||
    mood === 'melotot' ||
    mood === 'kesal' ||
    mood === 'punchline';
  const isScared = mood === 'scared' || mood === 'pasrah' || mood === 'canggung';
  const isSweet = mood === 'awww';
  const isSuspicious = mood === 'curiga';
  const isVertical = aspectRatio === '9:16';
  const isCloseup =
    cameraShot === 'closeup-raka' ||
    cameraShot === 'closeup-nadia' ||
    cameraShot === 'closeup-suami' ||
    cameraShot === 'closeup-istri' ||
    cameraShot === 'punchline-zoom' ||
    cameraShot === 'camera-fourth-wall';

  const words = useMemo(() => tokenizeWords(text), [text]);

  const resolvedName =
    speakerDisplayName ||
    (speaker === 'raka'
      ? 'Raka'
      : speaker === 'nadia'
      ? 'Nadia'
      : speaker === 'suami'
      ? 'Suami'
      : speaker === 'istri'
      ? 'Istri'
      : '');

  // In 16:9 close-up shots, keep bubble to the side opposite the zoomed face so face stays clear
  const positionClass = isVertical
    ? `top-[5%] inset-x-[6%] ${
        isLeft ? 'origin-bottom-left' : 'origin-bottom-right'
      }`
    : isCloseup
    ? `top-[7%] max-w-[44%] ${
        isLeft
          ? 'right-[5%] origin-bottom-left'
          : 'left-[5%] origin-bottom-right'
      }`
    : `top-[5%] sm:top-[7%] max-w-[82%] sm:max-w-[46%] md:max-w-[43%] ${
        isLeft
          ? 'left-[4%] sm:left-[6%] origin-bottom-left'
          : 'right-[4%] sm:right-[6%] origin-bottom-right'
      }`;

  const bubbleBg = isScared
    ? '#F3F6FA'
    : isSweet
    ? '#FFF7FA'
    : isSuspicious
    ? '#FEFCE8'
    : isEnergetic
    ? '#FFFDF4'
    : '#FFFDF9';

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30"
      aria-live="polite"
      aria-atomic="true"
    >
      <AnimatePresence mode="wait">
        {shouldRender && (
          <motion.div
            key={`${lineId}-${speaker}-${text}`}
            initial={{ opacity: 0, scale: 0.86, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute ${positionClass}`}
          >
            <div
              style={{ backgroundColor: bubbleBg }}
              className={`relative border-[3px] border-[#18181B] px-4 py-3 sm:px-5 sm:py-4 shadow-[4px_5px_0px_#18181B] ${
                isEnergetic
                  ? 'rounded-2xl'
                  : isScared
                  ? 'rounded-xl border-dashed'
                  : 'rounded-[22px]'
              }`}
            >
              {/* Dramatic comic corner burst marks when yelling / glaring / punchline */}
              {isEnergetic && (
                <svg
                  className="pointer-events-none absolute -top-3.5 -right-3.5 h-7 w-7 text-[#D9482B]"
                  viewBox="0 0 32 32"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M6 18L14 6M15 22L27 12M18 27L29 24"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              )}

              {/* Unboxed speaker header with typographic separator */}
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold tracking-wide">
                <span
                  className={
                    isScared
                      ? 'text-[#334155]'
                      : isLeft
                      ? speaker === 'suami'
                        ? 'text-[#1D4ED8]'
                        : 'text-[#D9482B]'
                      : speaker === 'istri'
                      ? 'text-[#D9482B]'
                      : 'text-[#2D6A4F]'
                  }
                >
                  {resolvedName}
                </span>
                {sfxCue && (
                  <>
                    <span className="text-[#71717A]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#52525B]">{sfxCue}</span>
                  </>
                )}
              </div>

              {/* Word-by-word synchronized dialogue copy */}
              <p
                className={`${
                  isVertical
                    ? 'text-[15px] leading-relaxed'
                    : 'text-[13px] sm:text-[15px] md:text-[16px] leading-snug'
                } ${isEnergetic ? 'font-bold' : 'font-semibold'}`}
              >
                {words.map((token, idx) => {
                  const isActive = activeWordIndex >= 0 && idx === activeWordIndex;
                  const isSpoken = activeWordIndex >= 0 && idx < activeWordIndex;
                  const isUpcoming = activeWordIndex >= 0 && idx > activeWordIndex;

                  return (
                    <span key={`${token.index}-${token.startChar}`}>
                      <span
                        className={`inline-block rounded-[4px] transition-colors duration-100 ${
                          isActive
                            ? isScared
                              ? 'bg-[#CBD5E1] text-[#0F172A] px-1 -mx-0.5 shadow-[0_1px_0_#18181B]'
                              : 'bg-[#FDE047] text-[#18181B] px-1 -mx-0.5 shadow-[0_1px_0_#18181B]'
                            : isSpoken
                            ? 'text-[#18181B]'
                            : isUpcoming
                            ? 'text-[#18181B]/55'
                            : 'text-[#18181B]'
                        }`}
                      >
                        {token.word}
                      </span>
                      {idx < words.length - 1 ? ' ' : ''}
                    </span>
                  );
                })}
              </p>

              {/* Side tail for 16:9 closeups (pointing sideways toward zoomed face), bottom tail otherwise */}
              {!isVertical && isCloseup ? (
                <svg
                  className={`absolute top-8 h-6 w-5 ${
                    isLeft ? '-left-[19px]' : '-right-[19px] -scale-x-100'
                  }`}
                  viewBox="0 0 20 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M20 2 L2 12 L20 22 Z" fill={bubbleBg} />
                  <path
                    d="M20 2 L2 12 L20 22"
                    stroke="#18181B"
                    strokeWidth="3"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg
                  className={`absolute -bottom-[19px] h-5 w-7 ${
                    isLeft
                      ? isVertical
                        ? 'left-10'
                        : 'left-7 sm:left-10'
                      : isVertical
                      ? 'right-10 -scale-x-100'
                      : 'right-7 sm:right-10 -scale-x-100'
                  }`}
                  viewBox="0 0 28 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M2 0 L10 17 L24 0 Z" fill={bubbleBg} />
                  <path
                    d="M2 0 L10 17 L24 0"
                    stroke="#18181B"
                    strokeWidth="3"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
