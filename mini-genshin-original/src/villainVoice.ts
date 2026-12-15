import { sound } from './audio';
import type { VoiceClip } from './audio';
import type { UltimateId } from './ultimates';
import type { VillainId } from './villains';
import clips from './villainLines.json';

/** What the villains say as they begin their ultimates, in turn. Recorded in `public/voice/villains.mp3`. */
export const VILLAIN_LINES: Record<VillainId, string[]> = {
  overlord: ['The abyss will have its harvest.', 'Kneel, or be reaped!'],
  ember: ['Burn! Let the heavens fall!', 'Dragonheart, devour them all!'],
  rime: ['Let the world be still.', 'Winter spares no one.'],
  void: ['The eye is open. It hungers.', 'Come closer. Into the dark.'],
};

export class VillainVoice {
  private recording: AudioBuffer | null = null;
  private clip: VoiceClip | null = null;
  private left = 0;
  private readonly turn = new Map<VillainId, number>();

  /** The game does not wait for the recording; until it is there, lines are only shown. */
  constructor(recording: Promise<AudioBuffer | null>, private readonly subtitle: HTMLElement = document.getElementById('villain-line')!) {
    void recording.then((r) => { this.recording = r; });
  }

  speak(caster: UltimateId, color: number): void {
    if (!(caster in VILLAIN_LINES)) return;
    const id = caster as VillainId;
    this.stop();
    const index = (this.turn.get(id) ?? 0) % VILLAIN_LINES[id].length;
    this.turn.set(id, index + 1);
    const [from, length] = clips[id][index];
    if (this.recording) this.clip = sound.playVoice(this.recording, { from, length, duck: 0.65 });
    this.left = length;
    this.subtitle.style.setProperty('--ult', `#${color.toString(16).padStart(6, '0')}`);
    this.subtitle.textContent = VILLAIN_LINES[id][index];
  }

  /** `casting` is false once the villain has finished or has been defeated. */
  update(dt: number, casting: boolean): void {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0 || !casting) this.stop();
  }

  stop(): void {
    this.clip?.stop();
    this.clip = null;
    this.left = 0;
    this.subtitle.textContent = '';
  }
}
