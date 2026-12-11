export type BackgroundScene =
  | 'courtyard'
  | 'library'
  | 'living-room'
  | 'dining'
  | 'family-room'
  | 'bedroom-night'
  | 'under-bed-dark'
  | 'pos-ronda'
  | 'gang-pisang';

export type StageAspectRatio = '16:9' | '9:16';

export type SpeakerId =
  | 'raka'
  | 'nadia'
  | 'suami'
  | 'istri'
  | 'jaka'
  | 'pocong'
  | 'none';

export type RakaExpression = 'panic' | 'dramatic' | 'scared' | 'sheepish' | 'speak';
export type NadiaExpression = 'deadpan' | 'smirk' | 'exasperated';

export type SuamiExpression =
  | 'santai'
  | 'panik'
  | 'kabur'
  | 'canggung'
  | 'sok-bijak'
  | 'pasrah'
  | 'ketakutan'
  | 'berbisik';
export type IstriExpression =
  | 'melotot'
  | 'smirk'
  | 'awww'
  | 'curiga'
  | 'kesal'
  | 'pucat'
  | 'teror-senyum';

export type JakaExpression = 'panik' | 'ketakutan' | 'sok-berani' | 'santai';
export type PocongExpression = 'galau' | 'cengengesan';

export type CharacterMood =
  | RakaExpression
  | NadiaExpression
  | SuamiExpression
  | IstriExpression
  | JakaExpression
  | PocongExpression
  | 'glare'
  | 'punchline'
  | 'telepon'
  | 'kesal-kocak'
  | 'idle';

export type CameraShotType =
  | 'wide'
  | 'closeup-raka'
  | 'closeup-nadia'
  | 'closeup-suami'
  | 'closeup-istri'
  | 'closeup-jaka'
  | 'closeup-pocong'
  | 'punchline-zoom'
  | 'camera-fourth-wall'
  | 'object-book'
  | 'object-printer'
  | 'object-pdf'
  | 'object-lamp'
  | 'object-phone';

export type BacksoundMood =
  | 'campus'
  | 'library'
  | 'suspense'
  | 'comedy-home'
  | 'horror-night'
  | 'none';

export type SoundEffectType =
  | 'none'
  | 'laugh'
  | 'applause'
  | 'boo'
  | 'kocak'
  | 'melotot'
  | 'mencekam'
  | 'creepy'
  | 'cricket'
  | 'gasp'
  | 'piring-pecah'
  | 'cekikikan'
  | 'detak-jam'
  | 'telepon-dering'
  | 'bisikan'
  | 'kentongan'
  | 'pocong-loncat';

export interface DialogueLine {
  id: string;
  act: string;
  timecode?: string;
  suggestedScene: BackgroundScene;
  backsound: BacksoundMood;
  cameraShot: CameraShotType;
  speaker: SpeakerId;
  /** Optional display name override (e.g. "Suara Istri di Telepon", "PEREMPUAN MISTERIUS", "BISIKAN") */
  speakerDisplayOverride?: string;
  mood: CharacterMood;
  /** Contextual expression shown by left character (Raka or Suami) */
  rakaExpression: RakaExpression;
  /** Contextual expression shown by right character (Nadia or Istri) */
  nadiaExpression: NadiaExpression;
  /** Optional explicit expression for Suami in pasutri projects */
  suamiExpression?: SuamiExpression;
  /** Optional explicit expression for Istri in pasutri projects */
  istriExpression?: IstriExpression;
  /** Optional explicit expression for Bang Jaka in horor-kocak projects */
  jakaExpression?: JakaExpression;
  /** Optional explicit expression for Mas Pocong in horor-kocak projects */
  pocongExpression?: PocongExpression;
  /** Visual stage action cue */
  stageAction?:
    | 'main-hp'
    | 'saling-tatap'
    | 'kabur-bantal'
    | 'melotot-shock'
    | 'letakkan-hp'
    | 'ambil-hp'
    | 'hadap-kamera'
    | 'lempar-bantal'
    | 'tarik-tangan'
    | 'lihat-bawah-ranjang'
    | 'hp-berdering'
    | 'angkat-telepon'
    | 'senyum-hitam'
    | 'cut-to-black';
  /** When true, cuts the stage to pitch black (e.g. 2s blackout before whispered ending) */
  blackoutScreen?: boolean;
  /** When true, indicates subtle midnight clock ticking in the room */
  ambientClockTick?: boolean;
  text: string;
  sfxCue?: string;
  /** Optional dramatic pause (ms) BEFORE dialogue starts for comedic/horror timing */
  preDelayMs?: number;
  /** Sound effect played at the start of the line */
  introSfx?: SoundEffectType;
  /** Contextual audience/comedy/horror reaction played right after speech ends */
  reactionSfx?: SoundEffectType;
  /** Extra pause (ms) after narration finishes so SFX/reaction lands cleanly */
  postDelayMs: number;
  /** Optional ending title card displayed over the final frame */
  endingCardText?: string;
}

export interface ProjectCharacterSpec {
  id: Exclude<SpeakerId, 'none'>;
  name: string;
  tagline: string;
  defaultGeminiVoice: string;
  accentColor: string;
}

export interface ProjectSceneSpec {
  id: BackgroundScene;
  label: string;
  shortLabel: string;
  src: string;
  alt: string;
}

export interface ComicProject {
  id: string;
  projectNumber: number;
  title: string;
  subtitle: string;
  genre: string;
  durationLabel: string;
  defaultAspectRatio: StageAspectRatio;
  castMode: 'campus' | 'pasutri' | 'horor-kocak';
  leftCharacter: ProjectCharacterSpec;
  rightCharacter: ProjectCharacterSpec;
  scenes: ProjectSceneSpec[];
  lines: DialogueLine[];
  socialCaption?: string;
  directionNotes?: string[];
  isCustom?: boolean;
}
