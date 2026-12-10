export type BackgroundScene = 'courtyard' | 'library';

export type StageAspectRatio = '16:9' | '9:16';

export type SpeakerId = 'raka' | 'nadia' | 'none';

export type RakaExpression = 'panic' | 'dramatic' | 'scared' | 'sheepish' | 'speak';
export type NadiaExpression = 'deadpan' | 'smirk' | 'exasperated';

export type CharacterMood =
  | RakaExpression
  | NadiaExpression
  | 'idle';

export type CameraShotType =
  | 'wide'
  | 'closeup-raka'
  | 'closeup-nadia'
  | 'object-book'
  | 'object-printer'
  | 'object-pdf'
  | 'object-lamp';

export type BacksoundMood = 'campus' | 'library' | 'suspense' | 'none';

export type SoundEffectType =
  | 'none'
  | 'laugh'
  | 'applause'
  | 'boo'
  | 'kocak'
  | 'mencekam'
  | 'creepy'
  | 'cricket'
  | 'gasp';

export interface DialogueLine {
  id: string;
  act: string;
  suggestedScene: BackgroundScene;
  backsound: BacksoundMood;
  cameraShot: CameraShotType;
  speaker: SpeakerId;
  mood: CharacterMood;
  /** Contextual expression shown by Raka during this beat (whether speaking or reacting) */
  rakaExpression: RakaExpression;
  /** Contextual expression shown by Nadia during this beat (whether speaking or reacting) */
  nadiaExpression: NadiaExpression;
  text: string;
  sfxCue?: string;
  /** Sound effect played at the start of the line (e.g. dramatic/creepy cue) */
  introSfx?: SoundEffectType;
  /** Contextual audience/comedy reaction played right after speech ends */
  reactionSfx?: SoundEffectType;
  /** Extra pause (ms) after narration finishes so SFX/reaction lands cleanly */
  postDelayMs: number;
}
