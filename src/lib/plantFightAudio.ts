export const fightPreferenceKey = 'haomeili-plant-fight-preferences-v1';

export interface FightPreferences {
  audioMuted: boolean;
  musicMuted: boolean;
  effectsVolume: number;
  musicVolume: number;
  masterVolume: number;
  reducedMotion: boolean;
}

export function readFightPreferences(value: string | null, reducedMotion: boolean): FightPreferences {
  let saved: Partial<FightPreferences> | null = null;
  try { saved = JSON.parse(value || 'null'); } catch { /* Use defaults. */ }
  const volume = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback;
  return {
    audioMuted: saved?.audioMuted === true,
    musicMuted: typeof saved?.musicMuted === 'boolean' ? saved.musicMuted : saved?.audioMuted === true,
    effectsVolume: volume(saved?.effectsVolume, 100),
    musicVolume: volume(saved?.musicVolume, 36),
    masterVolume: volume(saved?.masterVolume, 100),
    reducedMotion: typeof saved?.reducedMotion === 'boolean' ? saved.reducedMotion : reducedMotion,
  };
}

type Feedback = 'hit' | 'guard' | 'whiff' | 'launch' | 'swing' | 'fight' | 'ready' | 'ko';

export function createFightAudio(musicUrl: string, preferences: FightPreferences) {
  let audioContext: AudioContext | undefined;
  let noiseBuffer: AudioBuffer | undefined;
  let effects: GainNode;
  let music: GainNode;
  let fade: GainNode;
  let master: GainNode;
  let track: Promise<AudioBuffer | undefined> | undefined;
  let source: AudioBufferSourceNode | undefined;
  let startedAt = 0;
  let offset = 0;
  let playing = false;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  const fadeSeconds = .13;

  function ramp(param: AudioParam, value: number, seconds = .016) {
    const now = audioContext!.currentTime;
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
    else {
      const previous = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(previous, now);
    }
    param.linearRampToValueAtTime(value, now + seconds);
  }

  function volumeChanged() {
    if (!audioContext) return;
    ramp(effects.gain, preferences.audioMuted ? 0 : 2 * preferences.effectsVolume / 100);
    ramp(music.gain, preferences.musicMuted ? 0 : preferences.musicVolume / 100);
    ramp(master.gain, preferences.masterVolume / 100 * .89);
  }

  function unlock() {
    try {
      if (!audioContext) {
        if (!window.AudioContext) return;
        const context = new AudioContext();
        effects = context.createGain();
        music = context.createGain();
        fade = context.createGain();
        master = context.createGain();
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -7;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = .001;
        limiter.release.value = .08;
        const ceiling = context.createWaveShaper();
        // Keep transient overshoots below full scale before the master gain.
        ceiling.curve = Float32Array.from({ length: 257 }, (_, step) => {
          const sample = step / 128 - 1;
          const magnitude = Math.abs(sample);
          return magnitude <= .85 ? sample : Math.sign(sample) * (.85 + .15 * Math.tanh((magnitude - .85) / .15));
        });
        effects.connect(limiter);
        music.connect(fade).connect(limiter);
        limiter.connect(ceiling).connect(master).connect(context.destination);
        effects.gain.value = 0;
        music.gain.value = 0;
        fade.gain.value = 0;
        master.gain.value = 0;
        audioContext = context;
        volumeChanged();
      }
      if (audioContext.state !== 'running') void audioContext.resume().catch(() => {});
    } catch { /* The game can run without an available audio device. */ }
  }

  function stopSource() {
    clearTimeout(pauseTimer);
    pauseTimer = undefined;
    if (!source) return;
    offset = (offset + Math.max(0, audioContext!.currentTime - startedAt)) % source.buffer!.duration;
    source.stop();
    source.disconnect();
    source = undefined;
  }

  function pauseMusic(immediate = false) {
    playing = false;
    clearTimeout(pauseTimer);
    if (!audioContext) return;
    if (immediate) {
      ramp(fade.gain, 0, 0);
      stopSource();
    } else {
      ramp(fade.gain, 0, fadeSeconds);
      pauseTimer = setTimeout(stopSource, fadeSeconds * 1000);
    }
  }

  function stopMusic() {
    pauseMusic(true);
    offset = 0;
  }

  async function resumeMusic() {
    playing = true;
    unlock();
    const context = audioContext;
    if (!context) return;
    clearTimeout(pauseTimer);
    if (!source) {
      track ??= fetch(musicUrl)
        .then(response => {
          if (!response.ok) throw new Error('Music unavailable');
          return response.arrayBuffer();
        })
        .then(bytes => context.decodeAudioData(bytes))
        .catch(() => { track = undefined; return undefined; });
      const buffer = await track;
      if (!playing || !buffer) return;
      if (!source) {
        const loop = context.createBufferSource();
        loop.buffer = buffer;
        loop.loop = true;
        loop.connect(music);
        startedAt = context.currentTime;
        loop.start(startedAt, offset);
        source = loop;
      }
    }
    ramp(fade.gain, 1, fadeSeconds);
  }

  function playFeedback(kind: Feedback, weight = 1, pan = 0) {
    if (preferences.audioMuted || preferences.effectsVolume === 0 || !audioContext) return;
    const ctx = audioContext;
    if (ctx.state !== 'running') return;
    const start = ctx.currentTime;
    const output = pan ? ctx.createStereoPanner() : effects;
    if (output !== effects) {
      (output as StereoPannerNode).pan.value = pan;
      output.connect(effects);
      setTimeout(() => output.disconnect(), 420);
    }
    const noise = (from: number, to: number, duration: number, peak: number) => {
      if (!noiseBuffer) {
        noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .12), ctx.sampleRate);
        const samples = noiseBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      const sample = ctx.createBufferSource();
      sample.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(from, start);
      filter.frequency.exponentialRampToValueAtTime(to, start + duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + .004);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      sample.connect(filter).connect(gain).connect(output);
      sample.onended = () => { sample.disconnect(); filter.disconnect(); gain.disconnect(); };
      sample.start(start, 0, duration);
    };
    const tone = (wave: OscillatorType, from: number, to: number, duration: number, volume: number, delay = 0) => {
      const at = start + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + duration);
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume, at + .003);
      gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
      osc.connect(gain).connect(output);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      osc.start(at);
      osc.stop(at + duration);
    };
    switch (kind) {
      case 'hit':
        tone('triangle', 195 - 22 * weight, 76 - 10 * weight, .065 + .032 * weight, .14 + .012 * (weight - 1));
        noise(2400, 390, .037 + .012 * weight, .16);
        break;
      case 'swing':
        noise(950, 3200, .035 + .012 * weight, .065);
        break;
      case 'guard':
        tone('square', 1100, 760, .04, .055);
        tone('sine', 1570, 940, .09, .045);
        break;
      case 'whiff':
        tone('triangle', 380, 125, .06, .035);
        break;
      case 'launch':
        tone('triangle', 390, 225, .1, .075);
        break;
      case 'fight':
        tone('square', 330, 327, .11, .052);
        tone('triangle', 660, 625, .19, .10, .082);
        break;
      case 'ready':
        tone('sine', 780, 790, .09, .075);
        tone('triangle', 1047, 1035, .14, .085, .058);
        break;
      case 'ko':
        tone('triangle', 190, 55, .32, .18);
        noise(1700, 210, .105, .15);
        break;
    }
  }

  return { unlock, playFeedback, pauseMusic, resumeMusic, stopMusic, volumeChanged };
}
