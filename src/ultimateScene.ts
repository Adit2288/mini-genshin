import * as THREE from 'three';
import { petals } from './archery';
import { RisingStones } from './heavy';
import type { HeroId } from './heroes';
import type { PlayerController } from './player';
import { sound } from './audio';
import type { VoiceClip } from './audio';
import { clamp01, Effect, GroundField, lightning, surfaceY } from './ultimates';

/** The short scene that opens a hero's ultimate. The fight stands still until it is over. */

/** `angle` 0 looks the hero in the face; heights are above the ground. */
interface CameraKey { t: number; angle: number; dist: number; height: number; look: number }

interface SceneScript {
  length: number;
  /** When the power breaks loose and the name appears. */
  strike: number;
  /** When the eyes open. */
  wakes: number;
  line: string;
  /** Where in the hero's recording the line is, in seconds. */
  voice: { at: number; from: number; length: number };
  camera: CameraKey[];
}

export const ULTIMATE_SCENES: Record<HeroId, SceneScript> = {
  vita: {
    length: 2.15, strike: 1.2, wakes: 0.5, line: 'The storm has found you.',
    voice: { at: 0.1, from: 0.05, length: 1.85 },
    camera: [
      { t: 0, angle: 0.5, dist: 1.25, height: 1.3, look: 1.36 },
      { t: 0.8, angle: 0.28, dist: 1.1, height: 1.32, look: 1.38 },
      { t: 1.2, angle: -0.1, dist: 2.9, height: 0.6, look: 1.5 },
      { t: 2.15, angle: -0.4, dist: 3.5, height: 0.45, look: 1.6 },
    ],
  },
  elowen: {
    length: 2.3, strike: 1.3, wakes: 0.55, line: '…and my arrows never forget.',
    voice: { at: 0.1, from: 4.68, length: 2.25 },
    camera: [
      { t: 0, angle: -0.45, dist: 1.35, height: 1.4, look: 1.38 },
      { t: 0.9, angle: -0.2, dist: 1.15, height: 1.4, look: 1.38 },
      { t: 1.35, angle: 0.35, dist: 2.8, height: 0.7, look: 1.4 },
      { t: 2.3, angle: 0.75, dist: 3.4, height: 0.5, look: 1.6 },
    ],
  },
  halvar: {
    length: 2.3, strike: 1.2, wakes: 0.5, line: 'The storm answers to me.',
    voice: { at: 0.1, from: 2.9, length: 2.1 },
    camera: [
      { t: 0, angle: 0.45, dist: 1.6, height: 1.55, look: 1.62 },
      { t: 0.8, angle: 0.25, dist: 1.4, height: 1.58, look: 1.64 },
      { t: 1.2, angle: -0.15, dist: 3.4, height: 0.6, look: 1.75 },
      { t: 2.3, angle: -0.45, dist: 4.1, height: 0.45, look: 1.85 },
    ],
  },
  durgan: {
    length: 2.3, strike: 1.2, wakes: 0.5, line: 'Mind your knees. I aim low.',
    voice: { at: 0.1, from: 3.4, length: 2.75 },
    camera: [
      { t: 0, angle: -0.45, dist: 1.55, height: 1.1, look: 1.16 },
      { t: 0.8, angle: -0.25, dist: 1.4, height: 1.12, look: 1.18 },
      { t: 1.2, angle: 0.15, dist: 3, height: 0.45, look: 1.2 },
      { t: 2.3, angle: 0.45, dist: 3.6, height: 0.35, look: 1.35 },
    ],
  },
};

/** Lightning runs around Vita and then down into the raised blade. */
class StormCall extends Effect {
  private readonly field: GroundField;
  private bolts: { mesh: THREE.Mesh; born: number; life: number }[] = [];
  private next = 0.1;

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly front: number, private readonly strike: number, private readonly blade: () => THREE.Vector3) {
    super(scene);
    this.field = new GroundField(at, 2.6, 0x3f9be8);
    this.root.add(this.field.mesh);
  }

  private bolt(from: THREE.Vector3, to: THREE.Vector3, life: number): void {
    const mesh = lightning(from, to, 0x9be7ff);
    this.root.add(mesh);
    this.bolts.push({ mesh, born: this.t, life });
  }

  protected tick(): boolean {
    const { u } = this.field;
    u.uTime.value = this.t;
    u.uSwirl.value = clamp01(this.t / 0.6) * 0.8;
    u.uFill.value = u.uSwirl.value * 0.6;
    this.bolts = this.bolts.filter(({ mesh, born, life }) => {
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - (this.t - born) / life;
      if (this.t - born < life) return true;
      this.discard(mesh);
      return false;
    });
    if (this.t > this.next) {
      const struck = this.t >= this.strike;
      this.next += struck ? 0.09 : 0.14;
      if (struck) {
        const tip = this.blade();
        this.bolt(tip.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 11, (Math.random() - 0.5) * 3)), tip, 0.18);
      } else {
        // Behind her, clear of the camera.
        const a = this.front + Math.PI + (Math.random() - 0.5) * 2.6, r = 4.5 + Math.random() * 4;
        const foot = new THREE.Vector3(this.at.x + Math.sin(a) * r, 0, this.at.z + Math.cos(a) * r);
        foot.y = surfaceY(foot.x, foot.z);
        this.bolt(foot.clone().add(new THREE.Vector3(Math.sin(a) * 2, 12, Math.cos(a) * 2)), foot, 0.2);
      }
    }
    return false;
  }
}

/** Petals and leaves rise around Elowen, faster and faster. */
class GroveCall extends Effect {
  private readonly field: GroundField;
  private readonly pink = petals(80, 1.7, 3.2, 0xffc4dd);
  private readonly green = petals(80, 2.1, 3.4, 0x9fe88a);

  constructor(scene: THREE.Scene, at: THREE.Vector3, private readonly strike: number) {
    super(scene);
    this.field = new GroundField(at, 2.6, 0x4fce74);
    for (const { points } of [this.pink, this.green]) {
      points.position.copy(at);
      // Small, because some drift right past the camera.
      points.material.size = 0.11;
      this.root.add(points);
    }
    this.root.add(this.field.mesh);
  }

  protected tick(): boolean {
    const { u } = this.field;
    const gather = clamp01(this.t / 0.5);
    const after = Math.max(0, this.t - this.strike);
    u.uTime.value = this.t;
    u.uSwirl.value = gather * 0.6;
    u.uFill.value = gather * 0.5;
    this.pink.time.value = this.green.time.value = this.t * 0.9 + after * 1.6;
    this.pink.points.material.opacity = this.green.points.material.opacity = gather;
    return false;
  }
}

/** How much of the way from the hero in this direction is free, from 0 to 1. */
export type Clearance = (from: THREE.Vector3, dx: number, dz: number) => number;

export class UltimateScene {
  private t = 0;
  private struck = false;
  private skipped = false;
  private readonly script: SceneScript;
  private readonly at: THREE.Vector3;
  private readonly front: number;
  private readonly side: number;
  private readonly path: THREE.Interpolant;
  private readonly effect: Effect;
  private voice: VoiceClip | null = null;
  private spoken = false;
  private readonly card = document.getElementById('cut-in')!;
  private readonly subtitle = document.getElementById('cut-in-line')!;

  constructor(scene: THREE.Scene, private readonly player: PlayerController, private readonly recording: AudioBuffer | null,
    private readonly clear: Clearance, private readonly shake: (strength: number) => void) {
    const s = this.script = ULTIMATE_SCENES[player.heroId];
    this.at = player.position.clone();
    this.front = player.facingYaw;
    this.path = new THREE.CubicInterpolant(new Float32Array(s.camera.map((k) => k.t)), new Float32Array(s.camera.flatMap((k) => [k.angle, k.dist, k.height, k.look])), 4);
    // Film from the side with more room.
    const room = (side: number) => Math.min(...s.camera.map((k) => this.free(k.angle * side, k.dist)));
    this.side = room(1) >= room(-1) ? 1 : -1;

    const { arms } = player.hero;
    this.effect = arms === 'bow' ? new GroveCall(scene, this.at, s.strike)
      : arms === 'axe' ? new RisingStones(scene, this.at, this.front, s.strike, s.length + 1)
        : new StormCall(scene, this.at, this.front, s.strike, () => player.bladeTip());
    document.getElementById('cut-in-name')!.textContent = player.hero.ultimate.name;
    this.card.style.setProperty('--ult', `#${player.hero.ultimate.color.toString(16).padStart(6, '0')}`);
    this.card.classList.remove('hidden', 'named', 'over');
    document.getElementById('hud')!.classList.add('intro');
    player.beginIntro();
    player.stage!.shut = 1;
    sound.playUltimateOpening(player.hero.arms);
  }

  private free(angle: number, dist: number): number {
    const yaw = this.front + angle;
    return this.clear(this.at, Math.sin(yaw) * dist, Math.cos(yaw) * dist);
  }

  skip(): void { this.skipped = true; }

  /** Call before the player's own update. True when finished. */
  perform(dt: number): boolean {
    const { script, player } = this;
    const { arms } = player.hero;
    if (this.t === 0) player.act(arms === 'bow' ? 'greet' : 'vow', 0.08);
    this.t += dt;
    const { t } = this;
    if (this.skipped || t >= script.length) return true;
    const stage = player.stage!;
    const { at, from, length } = script.voice;
    if (!this.spoken && t >= at) {
      this.spoken = true;
      if (this.recording) this.voice = sound.playVoice(this.recording, { from, length, duck: 0.8 });
      this.subtitle.textContent = script.line;
    }
    stage.mouth = this.voice?.playing ? this.voice.level() : !this.recording && t > at ? Math.abs(Math.sin(t * 11)) * 0.5 : 0;
    stage.shut = 1 - clamp01((t - script.wakes) / 0.14);
    if (!this.struck && t >= script.strike) {
      this.struck = true;
      this.card.classList.add('named');
      this.shake(arms === 'bow' ? 0.2 : 0.6);
      if (arms === 'axe') sound.playUltimateImpact(0.8);
      else if (arms !== 'bow') sound.playThunder(0.8);
      else {
        player.act('skyshot', 0.22, 1.1);
        stage.draw = true;
        sound.playDraw();
      }
    }
    this.effect.update(dt);
    return false;
  }

  film(camera: THREE.PerspectiveCamera): void {
    const [turn, dist, height, look] = this.path.evaluate(Math.min(this.t, this.script.length)) as unknown as number[];
    const angle = turn * this.side;
    const reach = dist * Math.max(0.3, this.free(angle, dist));
    const x = this.at.x + Math.sin(this.front + angle) * reach;
    const z = this.at.z + Math.cos(this.front + angle) * reach;
    camera.position.set(x, Math.max(this.at.y + height, surfaceY(x, z) + 0.3), z);
    camera.lookAt(this.at.x, this.at.y + look, this.at.z);
    // A slight tilt, as in a comic panel.
    camera.rotateZ(0.07 * this.side * clamp01((this.t - this.script.strike) * 4));
  }

  /** Puts everything back. The line may still be heard while the ultimate begins. */
  end(): void {
    this.effect.dispose();
    this.player.endIntro(false);
    if (this.skipped) this.voice?.stop();
    this.subtitle.textContent = '';
    this.card.classList.add('over');
    document.getElementById('hud')!.classList.remove('intro');
  }
}
