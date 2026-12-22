import cues from './audioCues.json';
import type { MapId } from './terrain';

type Point = { x: number; z: number };
type Cue = keyof typeof cues;
type Channel = 'effects' | 'ambience' | 'voice';
type Mix = Record<Channel, number>;
export type Surface = 'grass' | 'stone' | 'wood' | 'wade';

export interface VoicePart { from?: number; length?: number; duck?: number }

export interface VoiceClip {
  readonly playing: boolean;
  readonly time: number;
  level(): number;
  stop(): void;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const defaults: Mix = { effects: .82, ambience: .6, voice: .83 };
const channels = Object.keys(defaults) as Channel[];

export function spatialMix(dx: number, dz: number, yaw: number) {
  const distance = Math.hypot(dx, dz);
  const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  return {
    pan: .84 * side / Math.max(2, distance),
    level: clamp((38 - distance) / 12, 0, 1) / (1 + (distance / 10) ** 2),
  };
}

/** A single decoded buffer, short-lived sample voices and two stereo ambience beds. */
class SoundEngine {
  private ctx?: AudioContext;
  private buses?: Record<Channel, GainNode>;
  private master?: GainNode;
  private bank?: AudioBuffer;
  private map: MapId = 'island';
  private listener = { x: 0, z: 0, yaw: 0 };
  private mix = { ...defaults };
  private last = new Map<Cue, { at: number; index: number }>();
  private active = 0;
  private stream?: GainNode;
  private wind?: GainNode;
  private paused = false;
  muted = false;

  constructor() {
    try {
      const stored = JSON.parse(localStorage.getItem('cronic.mix') || '{}');
      for (const key of channels) if (Number.isFinite(stored[key])) this.mix[key] = clamp(stored[key], 0, 1);
      this.muted = stored.muted === true;
    } catch { /* Private browsing or a headless test. */ }
  }

  private save() {
    try { localStorage.setItem('cronic.mix', JSON.stringify({ ...this.mix, muted: this.muted })); } catch {}
  }

  bindMixer() {
    for (const key of channels) {
      const slider = document.querySelector<HTMLInputElement>('#mix-' + key)!;
      const value = slider.nextElementSibling!;
      slider.value = String(Math.round(this.mix[key] * 100));
      value.textContent = slider.value + '%';
      slider.addEventListener('input', () => {
        value.textContent = slider.value + '%';
        this.mix[key] = Number(slider.value) / 100;
        if (this.buses && this.ctx) this.buses[key].gain.setTargetAtTime(this.mix[key], this.ctx.currentTime, .025);
        this.save();
      });
    }
  }

  unlock(map?: MapId) {
    if (map) this.map = map;
    if (!this.ctx && typeof window !== 'undefined' && window.AudioContext) {
      let ctx: AudioContext;
      try { ctx = this.ctx = new AudioContext(); }
      catch { return; } // Video-only play is still possible on restricted devices.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 8;
      limiter.attack.value = .003;
      limiter.release.value = .18;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted || document.hidden ? 0 : .93;
      this.master.connect(limiter).connect(ctx.destination);
      this.buses = { voice: ctx.createGain(), ambience: ctx.createGain(), effects: ctx.createGain() };
      for (const key of channels) {
        this.buses[key].gain.value = this.mix[key];
        this.buses[key].connect(this.master);
      }
      // Reflections in the cavern. Outdoor effects stay dry and close.
      if (this.map === 'enkanomiya') {
        const delay = ctx.createDelay();
        delay.delayTime.value = .132;
        const filter = ctx.createBiquadFilter();
        filter.frequency.value = 2700;
        const wet = ctx.createGain();
        wet.gain.value = .19;
        this.buses.effects.connect(delay).connect(filter).connect(wet).connect(this.master);
        wet.connect(delay);
      }
      this.loadBank(ctx).catch(() => console.warn('Cronic audio bank unavailable. Check public/audio/foley.mp3.'));
      document.addEventListener('visibilitychange', () => this.fadeMaster());
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private async loadBank(ctx: AudioContext) {
    const response = await fetch('./audio/foley.mp3');
    if (!response.ok) throw new Error('Audio bank missing');
    this.bank = await ctx.decodeAudioData(await response.arrayBuffer());
    const bed = (key: 'wind' | 'cave' | 'river' | 'abyss' | 'lava') => {
      const bus = ctx.createGain();
      bus.gain.value = 0;
      bus.connect(this.buses!.ambience);
      const [start, length] = cues[key][0];
      for (const side of [-1, 1]) {
        const loop = ctx.createBufferSource();
        loop.buffer = this.bank!;
        loop.loop = true;
        loop.loopStart = start;
        loop.loopEnd = start + length;
        const pan = ctx.createStereoPanner();
        pan.pan.value = side * .85;
        loop.connect(pan).connect(bus);
        loop.start(0, start + (side < 0 ? 0 : .39 * length));
      }
      return bus;
    };
    this.wind = bed(this.map === 'enkanomiya' ? 'cave' : this.map === 'inferno' ? 'abyss' : 'wind');
    this.stream = bed(this.map === 'inferno' ? 'lava' : 'river');
  }

  /** Update the mix at a low rate, independently from the frame rate. */
  private nextMix = 0;
  listen(at: Point, yaw: number, shore: number, gliding: boolean) {
    this.listener.x = at.x;
    this.listener.z = at.z;
    this.listener.yaw = yaw;
    if (!this.ctx || !this.wind || !this.stream || this.ctx.currentTime < this.nextMix) return;
    const now = this.ctx.currentTime;
    this.nextMix = now + .08;
    const windVolume = gliding ? .32 : this.map === 'enkanomiya' ? .15 : this.map === 'inferno' ? .19 : .115;
    const riverVolume = (this.map === 'inferno' ? .42 : .23) * Math.exp(-Math.max(0, shore) / 4.8);
    this.wind.gain.setTargetAtTime(windVolume, now, .27);
    this.stream.gain.setTargetAtTime(riverVolume, now, .22);
  }

  private fadeMaster() {
    if (!this.ctx || !this.master) return;
    const level = this.muted || document.hidden ? 0 : this.paused ? .18 : .93;
    this.master.gain.setTargetAtTime(level, this.ctx.currentTime, .025);
  }

  setPaused(value: boolean) {
    this.paused = value;
    this.fadeMaster();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.fadeMaster();
    this.save();
    return this.muted;
  }

  private play(key: Cue, gain: number, pitch = 1, at?: Point, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.bank || !this.buses || ctx.state !== 'running' || this.muted || this.paused) return;
    const now = ctx.currentTime;
    const last = this.last.get(key);
    // Limit clustered AoE hits, even when several enemies overlap.
    if (this.active >= 20 || (last && now - last.at < .045)) return;
    if (at) {
      const mix = spatialMix(at.x - this.listener.x, at.z - this.listener.z, this.listener.yaw);
      gain *= mix.level;
      pan = mix.pan;
    }
    if (gain < .006) return;
    const list = cues[key];
    let index = Math.floor(Math.random() * list.length);
    if (index === last?.index) index = (index + 1) % list.length;
    this.last.set(key, { at: now, index });
    const [start, length] = list[index];
    const sample = ctx.createBufferSource();
    sample.buffer = this.bank;
    sample.playbackRate.value = pitch * (.95 + Math.random() * .10);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    const volume = ctx.createGain();
    volume.gain.value = 1.4 * gain * (.92 + Math.random() * .08);
    sample.connect(volume).connect(panner).connect(this.buses.effects);
    this.active++;
    sample.onended = () => { this.active--; };
    sample.start(now, start, length);
  }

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
  playVoice(recording: AudioBuffer, part: VoicePart = {}): VoiceClip | null {
    const ctx = this.ctx;
    // A suspended context would blurt the line out later.
    if (this.muted || !this.buses || !ctx || ctx.state !== 'running') return null;
    const source = ctx.createBufferSource();
    source.buffer = recording;
    const gain = ctx.createGain();
    const meter = ctx.createAnalyser();
    meter.fftSize = 512;
    const wave = new Float32Array(meter.fftSize);
    source.connect(meter).connect(gain).connect(this.buses.voice);
    const fx = this.buses.effects.gain;
    if (this.mix.voice > 0) fx.setTargetAtTime(this.mix.effects * (part.duck ?? .48), ctx.currentTime, .035);
    let playing = true;
    source.onended = () => {
      playing = false;
      fx.setTargetAtTime(this.mix.effects, ctx.currentTime, .16);
    };
    source.start(0, part.from ?? 0, part.length);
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

  playStep(surface: Surface, speed: number, side: number) {
    this.play(surface, .17 + Math.min(1, speed / 5.2) * .14, 1, undefined, side * .095);
  }
  playWater(kind: 'stroke' | 'slosh' | 'plunge', side = 0, at?: Point) {
    this.play(kind, kind === 'plunge' ? .65 : kind === 'slosh' ? .17 : .35, 1, at, side * .22);
  }
  playLand(speed: number) { this.play('land', clamp(speed / 20, .18, .62)); }
  playCloth() { this.play('cloth', .21); }
  playSlash(pitch = 1, at?: Point) { this.play('steel', .54, pitch, at); }
  /** Something heavy turning through the air. */
  playHurl() { this.play('cast', .5, .72); }
  playShuriken() { this.play('cast', .43); }
  playBow(strength = 1) { this.play('loose', .53 * strength, 1.13 - .16 * strength); }
  playDraw() { this.play('draw', .21); }
  playArrowHit(at?: Point) { this.play('arrow', .39, 1, at); }
  playBloom(at?: Point) { this.play('bloom', .4, 1, at); }
  playHit(electro = false, at?: Point, material?: 'boss' | 'hammer' | 'slime') {
    const key = material === 'slime' ? 'wade' : material ? 'armour' : 'hit';
    this.play(key, .62, material === 'hammer' ? .83 : 1, at);
    if (electro) this.play('crackle', .28, 1, at);
  }
  playElectroCharged(at?: Point) { this.play('crackle', .37, 1, at); }
  playBurst() { this.play('burst', .65); }
  playUltimateOpening(arms: 'sword' | 'bow' | 'hammer' | 'axe') { this.play(arms === 'bow' ? 'grove' : arms === 'axe' ? 'meteor' : 'surge', .6); }
  playThunder(strength = 1, at?: Point) { this.play('thunder', .72 * strength, 1, at); }
  playWorldtree() { this.play('worldtree', .62); }
  playSizzle() { this.play('sizzle', .5); }
  playGeyser(at: Point) { this.play('geyser', .6, 1, at); }
  playGeyserWarning(at: Point) { this.play('hiss', .4, 1, at); }
  /** What a caster's power sounds like, on top of the common charge and impact. */
  playElement(key: 'ignite' | 'meteor' | 'freeze' | 'shatter' | 'maw' | 'implode', gain: number, at?: Point) { this.play(key, gain, 1, at); }
  playUltimateCharge(strength = 1, at?: Point) { this.play('charge', .29 + strength * .2, 1.16 - .25 * strength, at); }
  playUltimateImpact(strength = 1, at?: Point) { this.play('slam', .28 + .58 * strength, 1.12 - .21 * strength, at); }
  playDash(at?: Point) { this.play('cloth', .49, 1, at); }
  playWaveClear() { this.play('clear', .31); }
  playStride(at: Point, heavy: boolean, wet: boolean) {
    this.play(wet ? 'wade' : heavy ? 'giant' : 'stone', heavy ? .5 : .34, heavy ? .89 : .8, at);
  }
  playRattle(at: Point, heavy: boolean) { this.play('rattle', .25, heavy ? .72 : .96, at); }
}

export const sound = new SoundEngine();
