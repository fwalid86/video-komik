import { Download, Play, Scissors, Volume2 } from 'lucide-react';
import type { ComicProject, DialogueLine } from '../types/dialogue';
import { isObjectShot, resolveLineSprites, STAGE_ASSETS } from './CharacterStage';
import {
  getLineSegmentRange,
  hasCachedSpeechClip,
  isLeftCharacterSpeaker,
  isRightCharacterSpeaker,
} from '../utils/ttsEngine';

interface ComicStripGridProps {
  project: ComicProject;
  lines: DialogueLine[];
  currentIndex: number;
  isCustomPreview: boolean;
  rakaVoiceName: string;
  nadiaVoiceName: string;
  ttsMode: 'gemini' | 'browser';
  isExporting: boolean;
  downloadingLineId: string | null;
  onSelectPanel: (index: number) => void;
  onDownloadLineWav: (line: DialogueLine) => void;
  onOpenPanelSlice: (line: DialogueLine, panelIndex: number) => void;
  onOpenManualSplitter: () => void;
}

function getPanelPreviewImage(
  project: ComicProject,
  line: DialogueLine
): {
  src: string;
  alt: string;
  isObject: boolean;
} {
  if (isObjectShot(line.cameraShot)) {
    const obj = STAGE_ASSETS.objectShots[line.cameraShot];
    return { src: obj.src, alt: obj.alt, isObject: true };
  }

  const bg =
    STAGE_ASSETS.backgrounds[line.suggestedScene] ??
    STAGE_ASSETS.backgrounds[project.scenes[0]?.id ?? 'living-room'];
  return { src: bg.src, alt: bg.alt, isObject: false };
}

export function ComicStripGrid({
  project,
  lines,
  currentIndex,
  isCustomPreview,
  rakaVoiceName,
  nadiaVoiceName,
  ttsMode,
  isExporting,
  downloadingLineId,
  onSelectPanel,
  onDownloadLineWav,
  onOpenPanelSlice,
  onOpenManualSplitter,
}: ComicStripGridProps) {
  return (
    <section
      id="panel-komik"
      aria-label="Panel Komik Bersuara"
      className="rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-[#18181B]">
            Panel Komik Bersuara
          </h2>
          <p className="mt-0.5 text-sm text-[#52525B]">
            Putar adegan, pilih potongan suara per kartu panel, atau atur batas split secara manual di gelombang suara.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs font-medium text-[#52525B] tabular-nums">
            {lines.length} panel cerita
          </span>
          {ttsMode === 'gemini' && (
            <button
              type="button"
              disabled={isExporting}
              onClick={onOpenManualSplitter}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#18181B] bg-white px-3 py-1.5 text-xs font-bold text-[#18181B] hover:bg-[#ECE7DC] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Scissors className="h-3.5 w-3.5 text-[#D9482B]" aria-hidden="true" />
              <span>Split Manual &amp; Penanda</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {lines.map((line, idx) => {
          const isActive = !isCustomPreview && idx === currentIndex;
          const isSpoken = line.speaker !== 'none' && line.text.trim().length > 0;
          const isLeft = isLeftCharacterSpeaker(line.speaker);
          const isRight = isRightCharacterSpeaker(line.speaker);
          const voiceName = isLeft ? rakaVoiceName : nadiaVoiceName;
          const isCached =
            isSpoken &&
            hasCachedSpeechClip({
              text: line.text,
              speaker: line.speaker,
              mood: line.mood,
              voiceName,
            });
          const sliceRange = isSpoken
            ? getLineSegmentRange({
                lineId: line.id,
                speaker: line.speaker,
                voiceName,
                lines,
              })
            : null;

          const preview = getPanelPreviewImage(project, line);
          const { leftSrc, rightSrc } = resolveLineSprites(
            project.castMode,
            line
          );
          const speakerName = isLeft
            ? project.leftCharacter.name
            : isRight
            ? project.rightCharacter.name
            : 'Jeda / Aksi';
          const sceneLabel =
            project.scenes.find((s) => s.id === line.suggestedScene)
              ?.shortLabel ??
            STAGE_ASSETS.backgrounds[line.suggestedScene]?.label ??
            line.suggestedScene;

          return (
            <article
              key={line.id}
              className={`group flex flex-col overflow-hidden rounded-xl border-2 transition-colors ${
                isActive
                  ? 'border-[#D9482B] bg-white shadow-[3px_3px_0px_#D9482B]'
                  : 'border-[#18181B]/25 bg-white hover:border-[#18181B]'
              }`}
            >
              {/* Visual Comic Panel Frame */}
              <button
                type="button"
                disabled={isExporting}
                onClick={() => onSelectPanel(idx)}
                className="relative aspect-[16/10] w-full overflow-hidden border-b border-[#18181B]/15 bg-[#E8E2D5] text-left cursor-pointer disabled:opacity-60"
              >
                <img
                  src={preview.src}
                  alt={preview.alt}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] ${
                    line.backsound === 'suspense' ? 'brightness-[0.82]' : ''
                  }`}
                />

                {!preview.isObject && (
                  <div className="pointer-events-none absolute inset-0 flex items-end justify-between px-3">
                    <img
                      src={leftSrc}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className={`h-[78%] w-auto object-contain object-bottom drop-shadow-md transition-opacity ${
                        isRight ? 'opacity-80' : 'opacity-100'
                      }`}
                    />
                    <img
                      src={rightSrc}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className={`h-[78%] w-auto object-contain object-bottom drop-shadow-md transition-opacity ${
                        isLeft ? 'opacity-80' : 'opacity-100'
                      }`}
                    />
                  </div>
                )}

                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/15"
                  aria-hidden="true"
                />

                {/* Clean corner panel number & play affordance */}
                <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between text-xs font-bold text-white drop-shadow">
                  <span className="tabular-nums">
                    Panel {String(idx + 1).padStart(2, '0')}
                    {line.timecode ? ` · ${line.timecode}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white">
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>Putar</span>
                  </span>
                </div>

                {line.sfxCue && (
                  <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[11px] font-bold tracking-wide text-white drop-shadow">
                    <span>{line.sfxCue}</span>
                    <span>{sceneLabel}</span>
                  </div>
                )}
              </button>

              {/* Panel Dialogue & Permanent Cache Metadata */}
              <div className="flex flex-1 flex-col justify-between p-3.5">
                <div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span
                      style={{
                        color: isLeft
                          ? project.leftCharacter.accentColor
                          : isRight
                          ? project.rightCharacter.accentColor
                          : '#71717A',
                      }}
                      className="font-bold"
                    >
                      {speakerName}
                    </span>
                    {project.castMode === 'pasutri' && (
                      <>
                        <span className="text-[#A1A1AA]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#52525B]">
                          {line.suamiExpression ?? 'santai'} /{' '}
                          {line.istriExpression ?? 'smirk'}
                        </span>
                      </>
                    )}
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
                    {isSpoken && (
                      <>
                        <span className="text-[#A1A1AA]" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={
                            isCached
                              ? 'font-medium text-[#2D6A4F]'
                              : 'text-[#71717A]'
                          }
                        >
                          {ttsMode === 'browser'
                            ? 'Suara Browser'
                            : isCached
                            ? 'Tersimpan di cache'
                            : 'Siap diunduh'}
                        </span>
                        {ttsMode === 'gemini' && sliceRange && (
                          <>
                            <span className="text-[#A1A1AA]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[#52525B] tabular-nums">
                              {sliceRange.startSec.toFixed(1)}–{sliceRange.endSec.toFixed(1)}s
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </div>

                  <p className="mt-1.5 text-sm leading-snug text-[#18181B]">
                    {isSpoken
                      ? line.text
                      : line.endingCardText
                      ? line.endingCardText
                      : line.stageAction === 'kabur-bantal'
                      ? '(Ending: Keduanya saling tatap. Suami langsung mengambil bantal dan kabur.)'
                      : line.stageAction === 'lempar-bantal'
                      ? '(Ending: Istri melempar bantal, suami langsung kabur.)'
                      : '(Jeda hening komik — efek suara panggung)'}
                  </p>
                </div>

                {isSpoken && ttsMode === 'gemini' && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#18181B]/10 pt-2.5">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onSelectPanel(idx)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#18181B] hover:text-[#D9482B] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Dengar</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => onOpenPanelSlice(line, idx)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#18181B]/25 bg-white px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Scissors className="h-3 w-3 text-[#D9482B]" aria-hidden="true" />
                        <span>Pilih Potongan</span>
                      </button>

                      <button
                        type="button"
                        disabled={isExporting || downloadingLineId === line.id}
                        onClick={() => onDownloadLineWav(line)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#18181B]/20 bg-[#FAF8F3] px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:border-[#18181B] hover:bg-[#ECE7DC] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {downloadingLineId === line.id
                            ? 'Unduh...'
                            : isCached
                            ? 'WAV'
                            : 'Unduh'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
