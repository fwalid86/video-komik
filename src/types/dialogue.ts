export type BackgroundScene =
  | 'courtyard'
  | 'library'
  | 'living-room'
  | 'dining'
  | 'family-room';

export type StageAspectRatio = '16:9' | '9:16';

export type SpeakerId = 'raka' | 'nadia' | 'suami' | 'istri' | 'none';

export type RakaExpression = 'panic' | 'dramatic' | 'scared' | 'sheepish' | 'speak';
export type NadiaExpression = 'deadpan' | 'smirk' | 'exasperated';

export type SuamiExpression =
  | 'santai'
  | 'panik'
  | 'kabur'
  | 'canggung'
  | 'sok-bijak'
  | 'pasrah';
export type IstriExpression =
  | 'melotot'
  | 'smirk'
  | 'awww'
  | 'curiga'
  | 'kesal';

export type CharacterMood =
  | RakaExpression
  | NadiaExpression
  | SuamiExpression
  | IstriExpression
  | 'glare'
  | 'punchline'
  | 'idle';

export type CameraShotType =
  | 'wide'
  | 'closeup-raka'
  | 'closeup-nadia'
  | 'closeup-suami'
  | 'closeup-istri'
  | 'punchline-zoom'
  | 'camera-fourth-wall'
  | 'object-book'
  | 'object-printer'
  | 'object-pdf'
  | 'object-lamp';

export type BacksoundMood =
  | 'campus'
  | 'library'
  | 'suspense'
  | 'comedy-home'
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
  | 'gasp';

export interface DialogueLine {
  id: string;
  act: string;
  timecode?: string;
  suggestedScene: BackgroundScene;
  backsound: BacksoundMood;
  cameraShot: CameraShotType;
  speaker: SpeakerId;
  mood: CharacterMood;
  /** Contextual expression shown by left character (Raka or Suami) */
  rakaExpression: RakaExpression;
  /** Contextual expression shown by right character (Nadia or Istri) */
  nadiaExpression: NadiaExpression;
  /** Optional explicit expression for Suami in pasutri projects */
  suamiExpression?: SuamiExpression;
  /** Optional explicit expression for Istri in pasutri projects */
  istriExpression?: IstriExpression;
  /** Visual stage action cue */
  stageAction?:
    | 'main-hp'
    | 'saling-tatap'
    | 'kabur-bantal'
    | 'melotot-shock'
    | 'letakkan-hp'
    | 'ambil-hp'
    | 'hadap-kamera'
    | 'lempar-bantal';
  text: string;
  sfxCue?: string;
  /** Optional dramatic pause (ms) BEFORE dialogue starts for comedic punchline timing */
  preDelayMs?: number;
  /** Sound effect played at the start of the line */
  introSfx?: SoundEffectType;
  /** Contextual audience/comedy reaction played right after speech ends */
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
  castMode: 'campus' | 'pasutri';
  leftCharacter: ProjectCharacterSpec;
  rightCharacter: ProjectCharacterSpec;
  scenes: ProjectSceneSpec[];
  lines: DialogueLine[];
  socialCaption?: string;
  directionNotes?: string[];
  isCustom?: boolean;
}
