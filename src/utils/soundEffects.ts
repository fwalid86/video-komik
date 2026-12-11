import type { BacksoundMood, SoundEffectType } from '../types/dialogue';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let backsoundGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let voiceGain: GainNode | null = null;
let mediaDest: MediaStreamAudioDestinationNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

let currentBacksoundMood: BacksoundMood = 'none';
let backsoundTimer: number | null = null;
let backsoundStep = 0;
let isMasterMuted = false;
let isBacksoundEnabled = true;
let isSpeechDucking = false;

function ensureAudioGraph(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;

    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = isMasterMuted ? 0 : 0.9;

    backsoundGain = audioCtx.createGain();
    backsoundGain.gain.value = 0.24;

    sfxGain = audioCtx.createGain();
    sfxGain.gain.value = 0.85;

    voiceGain = audioCtx.createGain();
    voiceGain.gain.value = 1.05;

    backsoundGain.connect(masterGain);
    sfxGain.connect(masterGain);
    voiceGain.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    try {
      mediaDest = audioCtx.createMediaStreamDestination();
      masterGain.connect(mediaDest);
    } catch {
      mediaDest = null;
    }

    // Pre-generate 2.5s white noise buffer for crowd/applause/creepy foley
    const length = Math.floor(audioCtx.sampleRate * 2.5);
    noiseBuffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
  }

  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

export function getExportAudioStream(): MediaStream | null {
  ensureAudioGraph();
  return mediaDest ? mediaDest.stream : null;
}

/**
 * Ensures the Web Audio export graph is resumed, unmuted, and continuously
 * clocked by a tiny inaudible keepalive oscillator so MediaRecorder never drops
 * the Opus/AAC audio track during silent pauses.
 */
export async function prepareExportAudioGraph(): Promise<{
  stream: MediaStream | null;
  stopKeepalive: () => void;
}> {
  const ctx = ensureAudioGraph();
  if (!ctx || !masterGain || !mediaDest) {
    return { stream: null, stopKeepalive: () => {} };
  }

  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }

  const prevMasterGain = masterGain.gain.value;
  masterGain.gain.setValueAtTime(0.95, ctx.currentTime);

  // Sub-audible 20Hz carrier at -96dB keeps MediaStreamAudioDestination clocked continuously
  let keepaliveOsc: OscillatorNode | null = null;
  let keepaliveGain: GainNode | null = null;
  try {
    keepaliveOsc = ctx.createOscillator();
    keepaliveGain = ctx.createGain();
    keepaliveOsc.frequency.value = 20;
    keepaliveGain.gain.value = 0.00002;
    keepaliveOsc.connect(keepaliveGain);
    keepaliveGain.connect(masterGain);
    keepaliveOsc.start();
  } catch {
    keepaliveOsc = null;
    keepaliveGain = null;
  }

  const stopKeepalive = () => {
    try {
      keepaliveOsc?.stop();
      keepaliveOsc?.disconnect();
      keepaliveGain?.disconnect();
    } catch {
      // ignore
    }
    if (audioCtx && masterGain) {
      masterGain.gain.setTargetAtTime(prevMasterGain, audioCtx.currentTime, 0.04);
    }
  };

  return { stream: mediaDest.stream, stopKeepalive };
}

export function setMasterAudioMuted(muted: boolean): void {
  isMasterMuted = muted;
  if (!audioCtx || !masterGain) return;
  masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, audioCtx.currentTime, 0.04);
}

export function setBacksoundEnabled(enabled: boolean): void {
  isBacksoundEnabled = enabled;
  updateBacksoundLevel();
}

export function setSpeechDucking(speaking: boolean): void {
  isSpeechDucking = speaking;
  updateBacksoundLevel();
}

function updateBacksoundLevel(): void {
  if (!audioCtx || !backsoundGain) return;
  const target = !isBacksoundEnabled || currentBacksoundMood === 'none'
    ? 0
    : isSpeechDucking
    ? 0.09
    : 0.24;
  backsoundGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.14);
}

function playBacksoundBeat(mood: BacksoundMood, step: number): void {
  const ctx = ensureAudioGraph();
  if (!ctx || !backsoundGain || !isBacksoundEnabled) return;
  const now = ctx.currentTime;

  if (mood === 'campus') {
    // Upbeat light comedic pizzicato marimba pattern (C major / F / G)
    const bassNotes = [130.81, 130.81, 174.61, 196.0];
    const leadNotes = [523.25, 659.25, 587.33, 783.99, 659.25, 523.25, 587.33, 659.25];
    if (step % 2 === 0) {
      const bOsc = ctx.createOscillator();
      const bGain = ctx.createGain();
      bOsc.type = 'triangle';
      bOsc.frequency.setValueAtTime(bassNotes[(step / 2) % bassNotes.length], now);
      bGain.gain.setValueAtTime(0.001, now);
      bGain.gain.linearRampToValueAtTime(0.28, now + 0.02);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      bOsc.connect(bGain);
      bGain.connect(backsoundGain);
      bOsc.start(now);
      bOsc.stop(now + 0.36);
    }

    const lOsc = ctx.createOscillator();
    const lGain = ctx.createGain();
    lOsc.type = 'sine';
    lOsc.frequency.setValueAtTime(leadNotes[step % leadNotes.length], now);
    lGain.gain.setValueAtTime(0.001, now);
    lGain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    lGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    lOsc.connect(lGain);
    lGain.connect(backsoundGain);
    lOsc.start(now);
    lOsc.stop(now + 0.24);
    return;
  }

  if (mood === 'library') {
    // Warm quiet study chord & soft clock tick
    const chords = [
      [261.63, 329.63, 392.0],
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
    ];
    if (step % 4 === 0) {
      const chord = chords[(step / 4) % chords.length];
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.09, now + 0.15);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
        osc.connect(g);
        g.connect(backsoundGain!);
        osc.start(now);
        osc.stop(now + 1.5);
      });
    }
    // Subtle wooden clock tick
    const tick = ctx.createOscillator();
    const tGain = ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(step % 2 === 0 ? 920 : 760, now);
    tGain.gain.setValueAtTime(0.04, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    tick.connect(tGain);
    tGain.connect(backsoundGain);
    tick.start(now);
    tick.stop(now + 0.04);
    return;
  }

  if (mood === 'comedy-home') {
    // Light bouncy comedic sitcom ukulele + pizzicato groove
    const bassNotes = [196.0, 196.0, 246.94, 293.66];
    const plucks = [392.0, 493.88, 587.33, 493.88, 659.25, 587.33, 493.88, 440.0];
    if (step % 2 === 0) {
      const bOsc = ctx.createOscillator();
      const bGain = ctx.createGain();
      bOsc.type = 'triangle';
      bOsc.frequency.setValueAtTime(bassNotes[(step / 2) % bassNotes.length], now);
      bGain.gain.setValueAtTime(0.001, now);
      bGain.gain.linearRampToValueAtTime(0.22, now + 0.015);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      bOsc.connect(bGain);
      bGain.connect(backsoundGain);
      bOsc.start(now);
      bOsc.stop(now + 0.26);
    }

    const pOsc = ctx.createOscillator();
    const pGain = ctx.createGain();
    pOsc.type = 'sine';
    pOsc.frequency.setValueAtTime(plucks[step % plucks.length], now);
    pGain.gain.setValueAtTime(0.001, now);
    pGain.gain.linearRampToValueAtTime(0.14, now + 0.012);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    pOsc.connect(pGain);
    pGain.connect(backsoundGain);
    pOsc.start(now);
    pOsc.stop(now + 0.18);
    return;
  }

  if (mood === 'suspense') {
    // Creepy tense sub-pulse + eerie minor second / tritone shimmer
    if (step % 4 === 0) {
      const sub = ctx.createOscillator();
      const sGain = ctx.createGain();
      sub.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(160, now);
      sub.frequency.setValueAtTime(65.41, now);
      sGain.gain.setValueAtTime(0.001, now);
      sGain.gain.linearRampToValueAtTime(0.32, now + 0.25);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
      sub.connect(filter);
      filter.connect(sGain);
      sGain.connect(backsoundGain);
      sub.start(now);
      sub.stop(now + 1.7);
    }

    if (step % 2 === 1) {
      const eerie = ctx.createOscillator();
      const eGain = ctx.createGain();
      eerie.type = 'sine';
      const eerieNotes = [466.16, 493.88, 659.25, 440.0];
      eerie.frequency.setValueAtTime(eerieNotes[step % eerieNotes.length], now);
      eGain.gain.setValueAtTime(0.001, now);
      eGain.gain.linearRampToValueAtTime(0.07, now + 0.12);
      eGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
      eerie.connect(eGain);
      eGain.connect(backsoundGain);
      eerie.start(now);
      eerie.stop(now + 0.78);
    }
    return;
  }

  if (mood === 'horror-night') {
    // Deep eerie midnight drone + wall clock tick-tock ("02:13 AM") + subtle tense shimmer
    if (step % 4 === 0) {
      const drone = ctx.createOscillator();
      const dFilter = ctx.createBiquadFilter();
      const dGain = ctx.createGain();
      drone.type = 'sawtooth';
      drone.frequency.setValueAtTime(55.0, now);
      dFilter.type = 'lowpass';
      dFilter.frequency.setValueAtTime(145, now);
      dGain.gain.setValueAtTime(0.001, now);
      dGain.gain.linearRampToValueAtTime(0.34, now + 0.35);
      dGain.gain.exponentialRampToValueAtTime(0.001, now + 2.05);
      drone.connect(dFilter);
      dFilter.connect(dGain);
      dGain.connect(backsoundGain);
      drone.start(now);
      drone.stop(now + 2.1);
    }

    // Crisp eerie wall clock tick-tock every step
    const tick = ctx.createOscillator();
    const tGain = ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(step % 2 === 0 ? 1120 : 880, now);
    tGain.gain.setValueAtTime(0.085, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    tick.connect(tGain);
    tGain.connect(backsoundGain);
    tick.start(now);
    tick.stop(now + 0.04);

    if (step % 4 === 2) {
      // High ghostly minor-second tension tone
      [523.25, 554.37].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.045, now + 0.2);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
        osc.connect(g);
        g.connect(backsoundGain!);
        osc.start(now);
        osc.stop(now + 1.2);
      });
    }
  }
}

export function startBacksound(mood: BacksoundMood): void {
  if (mood === currentBacksoundMood && backsoundTimer !== null) {
    updateBacksoundLevel();
    return;
  }
  currentBacksoundMood = mood;
  if (backsoundTimer !== null) {
    window.clearInterval(backsoundTimer);
    backsoundTimer = null;
  }
  updateBacksoundLevel();

  if (mood === 'none') return;

  ensureAudioGraph();
  backsoundStep = 0;
  playBacksoundBeat(mood, backsoundStep++);
  const intervalMs =
    mood === 'campus'
      ? 360
      : mood === 'comedy-home'
      ? 290
      : mood === 'library'
      ? 480
      : mood === 'horror-night'
      ? 520
      : 450;
  backsoundTimer = window.setInterval(() => {
    playBacksoundBeat(currentBacksoundMood, backsoundStep++);
  }, intervalMs);
}

export function stopBacksound(): void {
  currentBacksoundMood = 'none';
  if (backsoundTimer !== null) {
    window.clearInterval(backsoundTimer);
    backsoundTimer = null;
  }
  updateBacksoundLevel();
}

/**
 * Plays contextual sitcom, comedic, or creepy/suspense sound effects.
 * All audio flows through masterGain + MediaStreamAudioDestination for export.
 */
export function playContextualSfx(type: SoundEffectType): void {
  if (type === 'none') return;
  const ctx = ensureAudioGraph();
  if (!ctx || !sfxGain || !noiseBuffer) return;
  const now = ctx.currentTime;

  switch (type) {
    case 'laugh': {
      // Multi-burst sitcom audience laugh track ("ha-ha-ha-ha!")
      const bursts = [0, 0.16, 0.31, 0.47, 0.64, 0.82];
      const formantFreqs = [620, 980, 1450];
      bursts.forEach((offset, idx) => {
        formantFreqs.forEach((f, fIdx) => {
          const src = ctx.createBufferSource();
          src.buffer = noiseBuffer!;
          const filter = ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.frequency.setValueAtTime(f - idx * 25 + fIdx * 40, now + offset);
          filter.Q.value = 3.2;

          const gain = ctx.createGain();
          const peak = Math.max(0.06, 0.24 - idx * 0.028) * (fIdx === 1 ? 1.1 : 0.75);
          gain.gain.setValueAtTime(0.001, now + offset);
          gain.gain.linearRampToValueAtTime(peak, now + offset + 0.045);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22);

          src.connect(filter);
          filter.connect(gain);
          gain.connect(sfxGain!);
          src.start(now + offset, (idx * 0.23) % 1.4, 0.24);
        });
      });
      break;
    }

    case 'applause': {
      // Dense overlapping crowd handclaps with natural swell
      const totalClaps = 70;
      for (let i = 0; i < totalClaps; i++) {
        const t = (i / totalClaps) * 1.45 + Math.random() * 0.08;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer!;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1100 + Math.random() * 1700, now + t);
        filter.Q.value = 1.6;

        const env = Math.sin((i / totalClaps) * Math.PI);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now + t);
        gain.gain.linearRampToValueAtTime(0.06 + env * 0.14, now + t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.055);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(sfxGain!);
        src.start(now + t, Math.random() * 1.8, 0.065);
      }
      break;
    }

    case 'boo': {
      // Crowd "Huuuu!" descending vowel groan
      const voices = [196, 207, 182, 224];
      voices.forEach((startFreq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(startFreq, now);
        osc.frequency.exponentialRampToValueAtTime(startFreq * 0.72, now + 1.05);

        const vowelFilter = ctx.createBiquadFilter();
        vowelFilter.type = 'bandpass';
        vowelFilter.frequency.setValueAtTime(420 + idx * 35, now);
        vowelFilter.Q.value = 4.5;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.12);
        gain.gain.setValueAtTime(0.1, now + 0.72);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);

        osc.connect(vowelFilter);
        vowelFilter.connect(gain);
        gain.connect(sfxGain!);
        osc.start(now);
        osc.stop(now + 1.15);
      });
      break;
    }

    case 'kocak': {
      // Cartoon spring boing + playful rimshot pop
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.22);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.48);

      lfo.frequency.value = 26;
      lfoGain.gain.value = 48;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

      osc.connect(gain);
      gain.connect(sfxGain);
      osc.start(now);
      lfo.start(now);
      osc.stop(now + 0.55);
      lfo.stop(now + 0.55);
      break;
    }

    case 'mencekam': {
      // Deep dramatic sub impact + ominous minor brass stinger
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(115, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.65);
      subGain.gain.setValueAtTime(0.45, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
      sub.connect(subGain);
      subGain.connect(sfxGain);
      sub.start(now);
      sub.stop(now + 0.9);

      // Ominous dissonant chord
      [146.83, 155.56, 220.0].forEach((freq) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(950, now);
        filter.frequency.exponentialRampToValueAtTime(260, now + 0.9);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.14, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
        osc.connect(filter);
        filter.connect(g);
        g.connect(sfxGain!);
        osc.start(now);
        osc.stop(now + 1.0);
      });
      break;
    }

    case 'creepy': {
      // Eerie tritone whisper wind + glassy horror shimmer
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.setValueAtTime(320, now);
      windFilter.frequency.exponentialRampToValueAtTime(1250, now + 0.9);
      windFilter.frequency.exponentialRampToValueAtTime(280, now + 1.6);
      windFilter.Q.value = 6.0;
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.001, now);
      wGain.gain.linearRampToValueAtTime(0.22, now + 0.45);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
      src.connect(windFilter);
      windFilter.connect(wGain);
      wGain.connect(sfxGain);
      src.start(now, 0, 1.7);

      // High eerie glassy tritone
      [587.33, 830.61].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.linearRampToValueAtTime(freq * 0.97, now + 1.5);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.09, now + 0.35);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
        osc.connect(g);
        g.connect(sfxGain!);
        osc.start(now);
        osc.stop(now + 1.6);
      });
      break;
    }

    case 'cricket': {
      // Three-chirp awkward silence cricket ("krik... krik... krik...")
      [0, 0.48, 0.96].forEach((offset) => {
        for (let pulse = 0; pulse < 3; pulse++) {
          const t = now + offset + pulse * 0.045;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(4250, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.11, t + 0.008);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
          osc.connect(g);
          g.connect(sfxGain!);
          osc.start(t);
          osc.stop(t + 0.036);
        }
      });
      break;
    }

    case 'melotot': {
      // Comic eye-popping glare sting ("DING-BOING!" + sharp slapstick accent)
      const pop = ctx.createOscillator();
      const popGain = ctx.createGain();
      pop.type = 'triangle';
      pop.frequency.setValueAtTime(320, now);
      pop.frequency.exponentialRampToValueAtTime(1180, now + 0.12);
      pop.frequency.exponentialRampToValueAtTime(740, now + 0.26);
      popGain.gain.setValueAtTime(0.001, now);
      popGain.gain.linearRampToValueAtTime(0.34, now + 0.015);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      pop.connect(popGain);
      popGain.connect(sfxGain);
      pop.start(now);
      pop.stop(now + 0.36);

      // High comic chime / shock ping
      const ping = ctx.createOscillator();
      const pingGain = ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1567.98, now + 0.06);
      pingGain.gain.setValueAtTime(0.001, now + 0.06);
      pingGain.gain.linearRampToValueAtTime(0.22, now + 0.075);
      pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      ping.connect(pingGain);
      pingGain.connect(sfxGain);
      ping.start(now + 0.06);
      ping.stop(now + 0.45);
      break;
    }

    case 'gasp': {
      // Dramatic audience gasp + quick shock chord
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.25);
      filter.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      src.connect(filter);
      filter.connect(g);
      g.connect(sfxGain);
      src.start(now, 0.2, 0.38);

      const stab = ctx.createOscillator();
      const sGain = ctx.createGain();
      stab.type = 'triangle';
      stab.frequency.setValueAtTime(311.13, now);
      sGain.gain.setValueAtTime(0.16, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      stab.connect(sGain);
      sGain.connect(sfxGain);
      stab.start(now);
      stab.stop(now + 0.3);
      break;
    }

    case 'piring-pecah': {
      // Ceramic plate crash from dark kitchen: loud transient impact + high porcelain shatters
      const impact = ctx.createOscillator();
      const impGain = ctx.createGain();
      impact.type = 'triangle';
      impact.frequency.setValueAtTime(190, now);
      impact.frequency.exponentialRampToValueAtTime(48, now + 0.24);
      impGain.gain.setValueAtTime(0.42, now);
      impGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      impact.connect(impGain);
      impGain.connect(sfxGain);
      impact.start(now);
      impact.stop(now + 0.3);

      const crashNoise = ctx.createBufferSource();
      crashNoise.buffer = noiseBuffer;
      const hiPass = ctx.createBiquadFilter();
      hiPass.type = 'highpass';
      hiPass.frequency.setValueAtTime(1600, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.38, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      crashNoise.connect(hiPass);
      hiPass.connect(nGain);
      nGain.connect(sfxGain);
      crashNoise.start(now, 0, 0.7);

      // Porcelain shard pings
      [2150, 2980, 3640, 2520, 4120].forEach((freq, idx) => {
        const t = now + idx * 0.075;
        const shard = ctx.createOscillator();
        const sg = ctx.createGain();
        shard.type = 'sine';
        shard.frequency.setValueAtTime(freq, t);
        shard.frequency.exponentialRampToValueAtTime(freq * 0.88, t + 0.16);
        sg.gain.setValueAtTime(0.14, t);
        sg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        shard.connect(sg);
        sg.connect(sfxGain!);
        shard.start(t);
        shard.stop(t + 0.2);
      });
      break;
    }

    case 'cekikikan': {
      // Creepy distant female giggle ("hi-hi-hi-hi...") echoing in the dark
      const giggleOffsets = [0, 0.2, 0.39, 0.6, 0.84];
      const basePitches = [680, 740, 660, 720, 610];
      giggleOffsets.forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(basePitches[idx], now + offset);
        osc.frequency.exponentialRampToValueAtTime(
          basePitches[idx] * 0.86,
          now + offset + 0.15
        );

        mod.frequency.value = 18;
        modGain.gain.value = 28;
        mod.connect(modGain);
        modGain.connect(osc.frequency);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1150, now + offset);
        filter.Q.value = 3.6;

        const peak = Math.max(0.06, 0.17 - idx * 0.02);
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(peak, now + offset + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.17);

        osc.connect(filter);
        filter.connect(g);
        g.connect(sfxGain!);
        osc.start(now + offset);
        mod.start(now + offset);
        osc.stop(now + offset + 0.19);
        mod.stop(now + offset + 0.19);
      });
      break;
    }

    case 'detak-jam': {
      // Clear 4-beat midnight wall clock tick-tock in quiet room
      [0, 0.48, 0.96, 1.44].forEach((offset, idx) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(idx % 2 === 0 ? 1240 : 940, t);
        g.gain.setValueAtTime(0.24, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
        osc.connect(g);
        g.connect(sfxGain!);
        osc.start(t);
        osc.stop(t + 0.05);
      });
      break;
    }

    case 'telepon-dering': {
      // Classic chilling smartphone incoming call double-trill ringtone
      [0, 0.65].forEach((burst) => {
        const notes = [880, 1174.66, 1046.5, 1318.51];
        notes.forEach((freq, idx) => {
          const t = now + burst + idx * 0.095;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.24, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
          osc.connect(g);
          g.connect(sfxGain!);
          osc.start(t);
          osc.stop(t + 0.12);
        });
      });
      break;
    }

    case 'bisikan': {
      // Eerie breathy whisper rush + deep dread sub fade
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1400, now);
      f.frequency.exponentialRampToValueAtTime(620, now + 1.4);
      f.Q.value = 4.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      src.connect(f);
      f.connect(g);
      g.connect(sfxGain);
      src.start(now, 0.1, 1.5);

      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(72, now);
      sub.frequency.exponentialRampToValueAtTime(38, now + 1.2);
      sg.gain.setValueAtTime(0.26, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 1.3);
      sub.connect(sg);
      sg.connect(sfxGain);
      sub.start(now);
      sub.stop(now + 1.35);
      break;
    }

    case 'kentongan': {
      // Hollow wooden bamboo kentongan hits ("TEK! TEK! TEK-TEK!")
      const hits = [0, 0.22, 0.44, 0.6];
      hits.forEach((offset, idx) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        overtone.type = 'sine';
        const base = idx % 2 === 0 ? 460 : 520;
        osc.frequency.setValueAtTime(base, t);
        osc.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.14);
        overtone.frequency.setValueAtTime(base * 2.15, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.32, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(g);
        overtone.connect(g);
        g.connect(sfxGain!);
        osc.start(t);
        overtone.start(t);
        osc.stop(t + 0.18);
        overtone.stop(t + 0.18);
      });
      break;
    }

    case 'pocong-loncat': {
      // Comedic bouncy muffled shroud hop ("BOING-duk! BOING-duk!")
      [0, 0.36, 0.72].forEach((offset) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(145, t);
        osc.frequency.exponentialRampToValueAtTime(310, t + 0.12);
        osc.frequency.exponentialRampToValueAtTime(110, t + 0.26);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.28, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g);
        g.connect(sfxGain!);
        osc.start(t);
        osc.stop(t + 0.3);
      });
      break;
    }
  }
}

export function getSfxDurationMs(type?: SoundEffectType): number {
  switch (type) {
    case 'laugh':
      return 1050;
    case 'applause':
      return 1550;
    case 'boo':
      return 1150;
    case 'creepy':
      return 1650;
    case 'cricket':
      return 1350;
    case 'mencekam':
      return 950;
    case 'kocak':
      return 550;
    case 'melotot':
      return 480;
    case 'gasp':
      return 400;
    case 'piring-pecah':
      return 750;
    case 'cekikikan':
      return 1050;
    case 'detak-jam':
      return 1550;
    case 'telepon-dering':
      return 1200;
    case 'bisikan':
      return 1450;
    case 'kentongan':
      return 850;
    case 'pocong-loncat':
      return 1050;
    default:
      return 0;
  }
}

export interface VoicePlaybackHandle {
  cancel: () => void;
}

/**
 * Decodes and plays a WAV ArrayBuffer through the shared Web Audio graph,
 * ensuring character speech flows into both speakers and video export streams.
 */
export function playVoiceWavBuffer(params: {
  arrayBuffer: ArrayBuffer;
  playbackRate?: number;
  muted?: boolean;
  onStart: (actualDurationMs: number) => void;
  onEnd: () => void;
  onDecodeError: (err: unknown) => void;
}): VoicePlaybackHandle {
  const {
    arrayBuffer,
    playbackRate = 1,
    muted = false,
    onStart,
    onEnd,
    onDecodeError,
  } = params;

  let cancelled = false;
  let source: AudioBufferSourceNode | null = null;
  let muteTimer: number | null = null;

  const cancel = () => {
    cancelled = true;
    if (muteTimer !== null) {
      window.clearTimeout(muteTimer);
      muteTimer = null;
    }
    if (source) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignore
      }
      source = null;
    }
  };

  const ctx = ensureAudioGraph();
  if (!ctx || !voiceGain) {
    onDecodeError(new Error('AudioContext tidak tersedia di browser.'));
    return { cancel };
  }

  const startPlayback = async () => {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      if (cancelled) return;

      const rate = Math.max(0.75, Math.min(1.35, playbackRate));
      const actualDurationMs = (audioBuffer.duration / rate) * 1000;

      if (muted) {
        onStart(actualDurationMs);
        muteTimer = window.setTimeout(() => {
          if (!cancelled) onEnd();
        }, actualDurationMs);
        return;
      }

      const node = ctx.createBufferSource();
      node.buffer = audioBuffer;
      node.playbackRate.value = rate;
      node.connect(voiceGain!);
      source = node;

      node.onended = () => {
        if (!cancelled) {
          onEnd();
        }
      };

      onStart(actualDurationMs);
      node.start(0);
    } catch (err) {
      if (!cancelled) {
        onDecodeError(err);
      }
    }
  };

  void startPlayback();

  return { cancel };
}

