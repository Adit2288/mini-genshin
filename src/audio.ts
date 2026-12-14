/** A recording being played. */
export interface VoiceClip {
  readonly playing: boolean;
  /** Seconds since it started. */
  readonly time: number;
  /** How far the mouth is open right now, 0 to 1. */
  level(): number;
  stop(): void;
}

/**
 * Lightweight Web Audio API synthesizer for Cronic 2.0 combat & wave SFX.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureContext();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.voiceGain) this.voiceGain.gain.value = this.muted ? 0 : 1;
    return this.muted;
  }

  private noiseBuffer?: AudioBuffer;
  private voiceGain: GainNode | null = null;

  /** A recording, or null when there is none. */
  async loadVoice(url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      // The development server answers missing files with the start page.
      if (!response.ok || response.headers.get('content-type')?.includes('html')) return null;
      const data = await response.arrayBuffer();
      return await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
    } catch {
      return null;
    }
  }

  /** Null when the browser does not allow sound yet, or the game is muted. */
  playVoice(recording: AudioBuffer): VoiceClip | null {
    const ctx = this.ensureContext();
    // A suspended context would blurt the line out later.
    if (!ctx || ctx.state !== 'running') return null;
    const source = ctx.createBufferSource();
    source.buffer = recording;
    const gain = this.voiceGain = ctx.createGain();
    const meter = ctx.createAnalyser();
    meter.fftSize = 512;
    const wave = new Float32Array(meter.fftSize);
    source.connect(meter).connect(gain).connect(ctx.destination);
    let playing = true;
    source.onended = () => { playing = false; };
    source.start();
    const started = ctx.currentTime;
    return {
      get time() { return ctx.currentTime - started; },
      get playing() { return playing; },
      level: () => {
        meter.getFloatTimeDomainData(wave);
        let sum = 0;
        for (const v of wave) sum += v * v;
        return Math.min(1, Math.sqrt(sum / wave.length) * 2.8);
      },
      stop: () => {
        if (!playing) return;
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        source.stop(ctx.currentTime + 0.3);
      },
    };
  }

  private noise(duration: number, startHz: number, endHz: number, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const samples = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const now = ctx.currentTime;
    filter.frequency.setValueAtTime(startHz, now);
    filter.frequency.exponentialRampToValueAtTime(endHz, now + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(now, Math.random() * 0.5);
    source.stop(now + duration);
  }

  playStep(surface: 'stone' | 'grass' | 'water'): void {
    const pitch = 0.9 + Math.random() * 0.2;
    if (surface === 'water') this.noise(0.23, 740 * pitch, 3200, 0.28);
    else if (surface === 'stone') this.noise(0.085, 1500 * pitch, 340, 0.19);
    else this.noise(0.12, 790 * pitch, 260, 0.16);
  }

  playSlash(pitch = 1): void {
    this.noise(0.17, 950 * pitch, 3300 * pitch, 0.3);
  }

  playShuriken(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** The string snaps and the arrow hisses away. */
  playBow(strength = 1): void {
    this.sweep('triangle', 250 + 60 * strength, 95, 0.13, 0.13 * strength);
    this.noise(0.16, 2600, 700, 0.17 * strength);
  }

  /** Creak of the limbs as the string is drawn. */
  playDraw(): void {
    this.noise(0.12, 420, 900, 0.07);
  }

  playArrowHit(): void {
    this.noise(0.07, 1500, 380, 0.17);
  }

  /** Soft rising chime for nature magic. */
  playBloom(): void {
    [523, 659, 784, 1047].forEach((note, i) => this.sweep('sine', note, note * 1.01, 0.35 + i * 0.12, 0.05, 0.03 + i * 0.05));
  }

  playHit(electro = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    this.noise(0.095, electro ? 4300 : 2200, 460, 0.34);
    osc.type = electro ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(electro ? 360 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(electro ? 110 : 65, now + 0.09);

    gain.gain.setValueAtTime(electro ? 0.11 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playElectroCharged(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    for (const [offset, freq] of [
      [0, 680],
      [0.04, 920],
      [0.08, 1240],
    ]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + offset + 0.08);
      gain.gain.setValueAtTime(0.075, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.095);
    }
  }

  playBurst(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.38);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.41);
  }

  private sweep(type: OscillatorType, from: number, to: number, duration: number, volume: number, attack = 0.01): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Rising rumble while an ultimate gathers. `strength` is 0 to 1. */
  playUltimateCharge(strength = 1): void {
    const length = 0.7 + strength * 1.1;
    this.sweep('sawtooth', 48, 190, length, 0.07 * strength + 0.02, length * 0.8);
    this.sweep('sine', 180, 760, length, 0.05, length * 0.7);
    this.noise(length, 160, 1400, 0.1 * strength + 0.03);
  }

  /** Deep boom when an ultimate lands. */
  playUltimateImpact(strength = 1): void {
    this.sweep('sine', 130, 30, 0.35 + strength * 0.7, 0.12 + 0.26 * strength);
    this.noise(0.25 + strength * 0.55, 1700, 110, 0.14 + 0.28 * strength);
  }

  playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.08);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playWaveClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}

export const sound = new SoundEngine();
