import { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import { BUILTIN_PROJECTS } from '../data/projects';
import type {
  ComicProject,
  DialogueLine,
  SoundEffectType,
  SpeakerId,
  StageAspectRatio,
} from '../types/dialogue';
import { resolveContextualExpressions } from '../utils/expressionContext';

interface CreateProjectModalProps {
  isOpen: boolean;
  nextProjectNumber: number;
  onClose: () => void;
  onCreateProject: (project: ComicProject) => void;
}

const DEFAULT_PASUTRI_STARTER = `Istri: Mas, jemuran di belakang udah diangkat belum?
Suami: Udah dong... eh, maksudnya udah aku pantau dari jendela.
Istri: Terus kenapa sekarang hujan deras?!
Suami: Ya berarti jemurannya lagi bilas putaran kedua, Yang!`;

const DEFAULT_CAMPUS_STARTER = `Raka: Nadia! Aku baru sadar tugas presentasi kelompok kita jam delapan pagi ini!
Nadia: Sekarang jam delapan lewat lima, Raka.
Raka: Berarti kita masih punya kesempatan... buat pura-pura jadi mahasiswa baru?
Nadia: Mending kamu siapin alasan yang masuk akal buat dosennya.`;

const DEFAULT_HOROR_KOCAK_STARTER = `Bang Jaka: Woy! Siapa tuh loncat-loncat di balik pohon pisang jam dua pagi?!
Mas Pocong: Maaf Bang... saya cuma mau numpang ngecas HP di Pos Ronda, kuburan lagi mati lampu.
Bang Jaka: Hah?! Emang pocong pegang HP?! Terus yang mencet layar siapa?!
Mas Pocong: Pakai dagu, Bang. Agak pegel sih, makanya saya mampir.`;

function parseStarterLines(params: {
  rawScript: string;
  castMode: 'pasutri' | 'campus' | 'horor-kocak';
  projectId: string;
}): DialogueLine[] {
  const { rawScript, castMode, projectId } = params;
  const isPasutri = castMode === 'pasutri';
  const isHororKocak = castMode === 'horor-kocak';
  const leftId: SpeakerId = isHororKocak
    ? 'jaka'
    : isPasutri
    ? 'suami'
    : 'raka';
  const rightId: SpeakerId = isHororKocak
    ? 'pocong'
    : isPasutri
    ? 'istri'
    : 'nadia';
  const sceneId = isHororKocak
    ? 'pos-ronda'
    : isPasutri
    ? 'living-room'
    : 'courtyard';
  const actLabel = isHororKocak
    ? 'Scene 1 · Episode Baru Horor Kocak'
    : isPasutri
    ? 'Scene 1 · Episode Baru Pasutri'
    : 'Babak 1 · Episode Baru Kampus';
  const backsound = isHororKocak
    ? 'horror-night'
    : isPasutri
    ? 'comedy-home'
    : 'campus';

  const rawRows = rawScript
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean);

  const fallbackStarter = isHororKocak
    ? DEFAULT_HOROR_KOCAK_STARTER
    : isPasutri
    ? DEFAULT_PASUTRI_STARTER
    : DEFAULT_CAMPUS_STARTER;

  const rows = rawRows.length > 0 ? rawRows : fallbackStarter.split('\n');

  return rows.map((row, idx) => {
    const colonIdx = row.indexOf(':');
    let speaker: SpeakerId = idx % 2 === 0 ? rightId : leftId;
    let text = row;

    if (colonIdx > 0 && colonIdx < 20) {
      const prefix = row.slice(0, colonIdx).trim().toLowerCase();
      const rest = row.slice(colonIdx + 1).trim();
      if (
        prefix.includes('jaka') ||
        prefix.includes('suami') ||
        prefix.includes('raka')
      ) {
        speaker = leftId;
        text = rest;
      } else if (
        prefix.includes('pocong') ||
        prefix.includes('istri') ||
        prefix.includes('nadia')
      ) {
        speaker = rightId;
        text = rest;
      } else if (prefix.includes('hening')) {
        speaker = leftId;
        text = rest;
      }
    }

    const isLast = idx === rows.length - 1;
    const sfx: SoundEffectType = isLast
      ? 'laugh'
      : isHororKocak && speaker === leftId && /!|\?/.test(text)
      ? 'kentongan'
      : speaker === rightId && /!|\?/.test(text) && isPasutri
      ? 'melotot'
      : 'none';

    const resolved = resolveContextualExpressions({
      speaker,
      text,
      explicitMood: 'auto',
      explicitShot: isLast ? 'punchline-zoom' : 'auto',
      sfx,
      backsound,
    });

    return {
      id: `${projectId}-line-${idx + 1}`,
      act: actLabel,
      suggestedScene: sceneId,
      backsound,
      cameraShot: resolved.cameraShot,
      speaker,
      mood: resolved.speakerMood,
      rakaExpression: resolved.rakaExpression,
      nadiaExpression: resolved.nadiaExpression,
      suamiExpression: resolved.suamiExpression,
      istriExpression: resolved.istriExpression,
      jakaExpression: resolved.jakaExpression,
      pocongExpression: resolved.pocongExpression,
      text,
      sfxCue: resolved.suggestedCue,
      introSfx:
        sfx === 'melotot' || sfx === 'kentongan' ? sfx : undefined,
      reactionSfx: isLast ? 'laugh' : undefined,
      postDelayMs: isLast ? 1400 : 850,
    };
  });
}

export function CreateProjectModal({
  isOpen,
  nextProjectNumber,
  onClose,
  onCreateProject,
}: CreateProjectModalProps) {
  const [title, setTitle] = useState<string>(
    `Horor Kocak RT 04 · Ep. ${Math.max(2, nextProjectNumber - 3)}`
  );
  const [castMode, setCastMode] = useState<'pasutri' | 'campus' | 'horor-kocak'>('horor-kocak');
  const [genre, setGenre] = useState<string>('Horor Kocak');
  const [durationLabel, setDurationLabel] = useState<string>('45 detik');
  const [aspectRatio, setAspectRatio] = useState<StageAspectRatio>('9:16');
  const [starterScript, setStarterScript] = useState<string>(
    DEFAULT_HOROR_KOCAK_STARTER
  );

  if (!isOpen) return null;

  const handleSwitchTemplate = (mode: 'pasutri' | 'campus' | 'horor-kocak') => {
    setCastMode(mode);
    if (mode === 'horor-kocak') {
      setGenre('Horor Kocak');
      setAspectRatio('9:16');
      setStarterScript(DEFAULT_HOROR_KOCAK_STARTER);
      setTitle(`Horor Kocak RT 04 · Ep. ${Math.max(2, nextProjectNumber - 3)}`);
    } else if (mode === 'pasutri') {
      setGenre('Komedi Rumah Tangga');
      setAspectRatio('9:16');
      setStarterScript(DEFAULT_PASUTRI_STARTER);
      setTitle(`Suami Selalu Salah! Ep. ${Math.max(2, nextProjectNumber - 1)}`);
    } else {
      setGenre('Komedi Kampus');
      setAspectRatio('16:9');
      setStarterScript(DEFAULT_CAMPUS_STARTER);
      setTitle(`Raka & Nadia Ep. ${Math.max(2, nextProjectNumber)}`);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim() || `Projek Komedi #${nextProjectNumber}`;
    const baseTemplate =
      castMode === 'horor-kocak'
        ? BUILTIN_PROJECTS[4]
        : castMode === 'pasutri'
        ? BUILTIN_PROJECTS[1]
        : BUILTIN_PROJECTS[0];
    const id = `custom-${castMode}-${Date.now()}`;

    const lines = parseStarterLines({
      rawScript: starterScript,
      castMode,
      projectId: id,
    });

    const newProject: ComicProject = {
      id,
      projectNumber: nextProjectNumber,
      title: cleanTitle,
      subtitle:
        castMode === 'horor-kocak'
          ? 'Episode serial horor kocak ronda malam Bang Jaka & Mas Pocong.'
          : castMode === 'pasutri'
          ? 'Episode serial komedi rumah tangga pasutri dengan dialog spontan.'
          : 'Episode serial komedi kampus Raka & Nadia.',
      genre: genre.trim() || baseTemplate.genre,
      durationLabel: durationLabel.trim() || '45 detik',
      defaultAspectRatio: aspectRatio,
      castMode,
      leftCharacter: baseTemplate.leftCharacter,
      rightCharacter: baseTemplate.rightCharacter,
      scenes: baseTemplate.scenes,
      lines,
      isCustom: true,
    };

    onCreateProject(newProject);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buat Projek Komedi Baru"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#FAF8F3] shadow-[6px_6px_0px_#18181B]">
        <div className="flex items-center justify-between gap-4 border-b border-[#18181B]/15 bg-[#F4F1EA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="h-5 w-5 text-[#D9482B]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#18181B]">
                Buat Projek Episode Baru (Projek {nextProjectNumber})
              </h2>
              <p className="text-xs text-[#52525B]">
                Pilih serial horor kocak, pasutri, atau komedi kampus dengan karakter &amp; latar siap pakai.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal projek baru"
            className="rounded-lg border border-[#18181B]/20 bg-white p-1.5 text-[#18181B] hover:border-[#18181B] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div>
            <span className="block text-xs font-semibold text-[#52525B] mb-1.5">
              Template Karakter &amp; Latar
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => handleSwitchTemplate('horor-kocak')}
                className={`rounded-lg border-2 p-3 text-left transition-colors cursor-pointer ${
                  castMode === 'horor-kocak'
                    ? 'border-[#18181B] bg-white shadow-[2px_2px_0px_#18181B]'
                    : 'border-[#18181B]/20 bg-[#ECE7DC]/60 hover:border-[#18181B]/50'
                }`}
              >
                <div className="text-xs font-extrabold text-[#18181B]">
                  Horor Kocak (Jaka &amp; Pocong)
                </div>
                <div className="mt-0.5 text-[11px] text-[#52525B]">
                  Pos Ronda &amp; Gang Pisang
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTemplate('pasutri')}
                className={`rounded-lg border-2 p-3 text-left transition-colors cursor-pointer ${
                  castMode === 'pasutri'
                    ? 'border-[#18181B] bg-white shadow-[2px_2px_0px_#18181B]'
                    : 'border-[#18181B]/20 bg-[#ECE7DC]/60 hover:border-[#18181B]/50'
                }`}
              >
                <div className="text-xs font-extrabold text-[#18181B]">
                  Serial Pasutri (Suami &amp; Istri)
                </div>
                <div className="mt-0.5 text-[11px] text-[#52525B]">
                  Ruang Tamu &amp; Meja Makan
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTemplate('campus')}
                className={`rounded-lg border-2 p-3 text-left transition-colors cursor-pointer ${
                  castMode === 'campus'
                    ? 'border-[#18181B] bg-white shadow-[2px_2px_0px_#18181B]'
                    : 'border-[#18181B]/20 bg-[#ECE7DC]/60 hover:border-[#18181B]/50'
                }`}
              >
                <div className="text-xs font-extrabold text-[#18181B]">
                  Serial Kampus (Raka &amp; Nadia)
                </div>
                <div className="mt-0.5 text-[11px] text-[#52525B]">
                  Kampus &amp; Perpustakaan
                </div>
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="new-project-title"
              className="block text-xs font-semibold text-[#52525B] mb-1"
            >
              Judul Projek / Episode
            </label>
            <input
              id="new-project-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="new-project-genre"
                className="block text-xs font-semibold text-[#52525B] mb-1"
              >
                Genre
              </label>
              <input
                id="new-project-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
              />
            </div>

            <div>
              <label
                htmlFor="new-project-duration"
                className="block text-xs font-semibold text-[#52525B] mb-1"
              >
                Estimasi Durasi
              </label>
              <input
                id="new-project-duration"
                type="text"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
              />
            </div>

            <div>
              <label
                htmlFor="new-project-ratio"
                className="block text-xs font-semibold text-[#52525B] mb-1"
              >
                Rasio Panggung
              </label>
              <select
                id="new-project-ratio"
                value={aspectRatio}
                onChange={(e) =>
                  setAspectRatio(e.target.value as StageAspectRatio)
                }
                className="w-full rounded-lg border border-[#18181B]/25 bg-white px-2.5 py-2 text-xs text-[#18181B]"
              >
                <option value="9:16">9:16 (Reels / Shorts)</option>
                <option value="16:9">16:9 (Layar Lebar)</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="new-project-script"
              className="block text-xs font-semibold text-[#52525B] mb-1"
            >
              Naskah Dialog Awal (format: Pembicara: Teks dialog per baris)
            </label>
            <textarea
              id="new-project-script"
              rows={5}
              value={starterScript}
              onChange={(e) => setStarterScript(e.target.value)}
              className="w-full rounded-lg border border-[#18181B]/25 bg-white px-3 py-2 text-xs leading-relaxed text-[#18181B] focus:border-[#18181B] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#18181B]/12 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#18181B]/25 bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:border-[#18181B] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#18181B] bg-[#D9482B] px-4 py-2 text-xs font-bold text-white shadow-[2px_2px_0px_#18181B] hover:bg-[#C23B20] cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Simpan &amp; Buka Projek</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
