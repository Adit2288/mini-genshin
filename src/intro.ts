import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { flyingArrow, petals } from './archery';
import { Pose, poseClip } from './characterMotions';
import { RisingStones, ThunderLanding, Upheaval } from './heavy';
import type { HeroId } from './heroes';
import type { PlayerController } from './player';
import { sound } from './audio';
import type { VoiceClip } from './audio';
import { beam, clamp01, Effect, GroundField, lightning, surfaceY } from './ultimates';
import type { VfxSystem } from './vfx';

/** The heroes' entrances: what they do, what they say and where the camera is. */

/** Camera around the hero. `angle` 0 looks her in the face; heights are above the ground. */
interface CameraKey { t: number; angle: number; dist: number; height: number; look: number }
interface Line { from: number; to: number; text: string }

export interface IntroScript {
  title: string;
  color: number;
  /** Falls out of the sky, walks in, or climbs out of the ground. */
  enters: 'lands' | 'walks' | 'rises';
  smile: number;
  /** Seconds until the camera starts back to its place behind the hero. */
  length: number;
  /** When the recording starts, and when the name appears. */
  speaks: number;
  named: number;
  lines: Line[];
  camera: CameraKey[];
}

export const INTROS: Record<HeroId, IntroScript> = {
  vita: {
    title: 'The Storm Blade', color: 0x7dd3fc, enters: 'lands', smile: 0.45, length: 6.1, speaks: 1.2, named: 3.3,
    lines: [
      { from: 1.25, to: 3.1, text: 'The storm has found you.' },
      { from: 3.25, to: 4.2, text: 'I am Vita.' },
      { from: 4.3, to: 5.95, text: 'Try to keep up.' },
    ],
    camera: [
      { t: 0, angle: 0.5, dist: 5.4, height: 0.7, look: 2.4 },
      { t: 0.8, angle: 0.42, dist: 4.6, height: 0.6, look: 0.8 },
      { t: 1.9, angle: 0.3, dist: 2.7, height: 0.85, look: 0.9 },
      { t: 3.1, angle: -0.15, dist: 3.1, height: 1.05, look: 1.1 },
      { t: 4.5, angle: -0.35, dist: 1.75, height: 1.4, look: 1.36 },
      { t: 6.1, angle: -0.45, dist: 1.65, height: 1.42, look: 1.38 },
    ],
  },
  elowen: {
    title: 'Warden of the Worldtree', color: 0x9dffb4, enters: 'walks', smile: 0.3, length: 8.3, speaks: 1.3, named: 4.35,
    lines: [
      { from: 1.4, to: 4.05, text: 'The forest remembers every wound.' },
      { from: 4.3, to: 5.75, text: 'I am Elowen…' },
      { from: 5.95, to: 8.25, text: '…and my arrows never forget.' },
    ],
    camera: [
      { t: 0, angle: -0.55, dist: 5.2, height: 1.1, look: 1.1 },
      { t: 1.4, angle: -0.35, dist: 3.8, height: 1.2, look: 1.1 },
      { t: 2.8, angle: 0.15, dist: 1.8, height: 1.45, look: 1.36 },
      { t: 4.6, angle: 0.3, dist: 1.7, height: 1.45, look: 1.36 },
      { t: 6.1, angle: 0.75, dist: 3.4, height: 0.8, look: 1.5 },
      { t: 7.1, angle: 0.9, dist: 4.2, height: 0.7, look: 2.2 },
      { t: 8.3, angle: 1.0, dist: 4.4, height: 0.9, look: 1.9 },
    ],
  },
  halvar: {
    title: 'Hammer of the Skyforge', color: 0x8fd4ff, enters: 'lands', smile: 0, length: 7.4, speaks: 1.4, named: 3.2,
    lines: [
      { from: 1.4, to: 3.0, text: 'Do you hear the thunder?' },
      { from: 3.1, to: 4.3, text: 'I am Halvar.' },
      { from: 4.4, to: 6.4, text: 'The storm answers to me.' },
    ],
    camera: [
      { t: 0, angle: -0.5, dist: 6, height: 0.7, look: 2.6 },
      { t: 0.8, angle: -0.42, dist: 5, height: 0.6, look: 0.9 },
      { t: 2, angle: -0.3, dist: 3.2, height: 0.95, look: 1.1 },
      { t: 3.4, angle: 0.15, dist: 2.3, height: 1.6, look: 1.6 },
      { t: 4.8, angle: 0.3, dist: 2.1, height: 1.62, look: 1.62 },
      { t: 5.8, angle: 0.5, dist: 4.2, height: 0.7, look: 1.8 },
      { t: 7.4, angle: 0.65, dist: 4.6, height: 0.6, look: 1.9 },
    ],
  },
  durgan: {
    title: 'Axe of the Deep Halls', color: 0xffb35c, enters: 'rises', smile: 0, length: 7.9, speaks: 1.6, named: 3.4,
    lines: [
      { from: 1.6, to: 3.2, text: 'Who woke the mountain?' },
      { from: 3.3, to: 5.0, text: 'Durgan is my name.' },
      { from: 5.1, to: 7.7, text: 'Mind your knees. I aim low.' },
    ],
    camera: [
      { t: 0, angle: 0.6, dist: 4.8, height: 0.5, look: 0.5 },
      { t: 1.3, angle: 0.45, dist: 4, height: 0.55, look: 0.8 },
      { t: 2.6, angle: 0.2, dist: 2.3, height: 1.05, look: 1.1 },
      { t: 4.6, angle: -0.15, dist: 1.9, height: 1.2, look: 1.16 },
      { t: 5.6, angle: -0.4, dist: 3.2, height: 0.9, look: 1.05 },
      { t: 7.9, angle: -0.5, dist: 3, height: 1, look: 1.1 },
    ],
  },
};
const RISE = { from: 0.45, to: 1.25, depth: 1.9 };

const LANDING = 0.8;
const WALK = { from: 0.75, to: 1.85, distance: 1.7 };
const LEAVE_TIME = 1;

/** Poses that the fights do not need. Same axes as in `characterMotions.ts`. */
export function buildIntroClips(vrm: VRM): Record<'crouch' | 'poise' | 'greet' | 'vow', THREE.AnimationClip> {
  const crouch: Pose = {
    hips: [0.3, 0.25, 0], spine: [0.3, 0, 0], chest: [0.15, 0, 0], neck: [-0.15, -0.1, 0], head: [-0.1, -0.1, 0],
    leftUpperLeg: [-1.95, 0, 0.12], leftLowerLeg: [1.95, 0, 0], leftFoot: [-0.3, 0, 0],
    rightUpperLeg: [-0.55, 0, -0.3], rightLowerLeg: [2.05, 0, 0], rightFoot: [0.25, 0, 0], rightToes: [-0.7, 0, 0],
    leftUpperArm: [-0.75, 0, -1.15], leftLowerArm: [0, -0.35, 0],
    rightUpperArm: [0.55, 0.35, 0.65], rightLowerArm: [0, 0.15, 0],
  };
  const gaze: Pose = { ...crouch, neck: [-0.42, -0.1, 0], head: [-0.38, -0.12, 0] };
  const stand: Pose = {
    hips: [0, 0.16, 0], spine: [-0.03, 0, 0.03], chest: [-0.06, 0.06, 0], neck: [0.02, -0.1, 0], head: [0.03, -0.12, 0.05],
    leftUpperLeg: [-0.06, 0, 0.09], leftLowerLeg: [0.12, 0, 0], leftFoot: [-0.06, 0.25, -0.09],
    rightUpperLeg: [0.02, 0, -0.07], rightLowerLeg: [0.03, 0, 0], rightFoot: [-0.05, -0.15, 0.07],
    leftUpperArm: [0.1, 0, -1.2], leftLowerArm: [0, -0.3, 0],
    rightUpperArm: [0.05, 0.1, 0.95], rightLowerArm: [0, 0.2, 0],
  };
  const breathe = (pose: Pose, by: number): Pose => ({ ...pose, chest: [-0.06 - by, 0.06, 0] });
  const hand: Pose = {
    hips: [0, 0.12, 0], spine: [0, 0, 0.02], chest: [0, 0.04, 0], neck: [0.06, -0.05, 0], head: [0.06, -0.06, 0.06],
    leftUpperLeg: [-0.04, 0, 0.05], leftLowerLeg: [0.1, 0, 0], leftFoot: [-0.06, 0.2, -0.05],
    rightUpperLeg: [0.02, 0, -0.05], rightLowerLeg: [0.04, 0, 0], rightFoot: [-0.06, 0, 0.05],
    // Right hand over the heart, bow lowered at her side.
    rightUpperArm: [-0.45, 0.3, 1.15], rightLowerArm: [0, 2.05, 0.35], rightHand: [0, 0.2, 0],
    leftUpperArm: [0.05, 0, -1.12], leftLowerArm: [0, -0.2, 0],
  };
  // Head bowed with the blade low, then the blade raised to the sky.
  const bow: Pose = { ...stand, neck: [0.2, 0, 0], head: [0.22, 0, 0], chest: [0.06, 0, 0], rightUpperArm: [-0.3, 0.1, 1.05], rightLowerArm: [0, 0.5, 0] };
  const wind: Pose = { ...bow, neck: [0.05, 0, 0], head: [0.02, 0, 0], rightUpperArm: [-0.6, 0.2, 0.7], rightLowerArm: [0, 1.2, 0] };
  const raise: Pose = {
    ...stand, chest: [-0.12, 0.05, 0], neck: [-0.02, 0, 0], head: [0.04, -0.05, 0],
    rightUpperArm: [0, 0, -1.25], rightLowerArm: [0, 0.1, 0], rightHand: [0, 0, 0],
    leftUpperArm: [0.2, 0, -0.95], leftLowerArm: [0, -0.35, 0],
    leftUpperLeg: [-0.12, 0, 0.16], rightUpperLeg: [0.08, 0, -0.16], leftFoot: [-0.02, 0.2, -0.16], rightFoot: [-0.06, -0.2, 0.16],
  };
  return {
    vow: poseClip(vrm, 'vow', [{ time: 0, pose: bow }, { time: 0.6, pose: bow }, { time: 0.85, pose: wind }, { time: 1.15, pose: raise }, { time: 2.6, pose: { ...raise, chest: [-0.16, 0.05, 0] } }]),
    crouch: poseClip(vrm, 'crouch', [
      { time: 0, pose: crouch, drop: -0.5 }, { time: 0.45, pose: crouch, drop: -0.5 },
      { time: 0.95, pose: gaze, drop: -0.48 }, { time: 1.35, pose: gaze, drop: -0.48 }, { time: 2.1, pose: stand },
    ]),
    poise: poseClip(vrm, 'poise', [{ time: 0, pose: stand }, { time: 1.4, pose: breathe(stand, 0.035) }, { time: 2.8, pose: stand }, { time: 4.2, pose: breathe(stand, 0.035) }]),
    greet: poseClip(vrm, 'greet', [{ time: 0, pose: hand }, { time: 1.5, pose: { ...hand, neck: [0.12, -0.05, 0], chest: [-0.03, 0.04, 0] } }, { time: 3, pose: hand }, { time: 4.5, pose: { ...hand, neck: [0.1, -0.05, 0], chest: [-0.03, 0.04, 0] } }]),
  };
}

/** Lightning gathers, strikes where Vita lands, and crackles out along the ground. */
class StormLanding extends Effect {
  private readonly field: GroundField;
  private readonly pillar = beam(0.35, 1.1, 14, 0x8be9ff, 0);
  private bolts: { mesh: THREE.Mesh; born: number }[] = [];
  private next = 0.12;
  private struck = false;

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly vfx: VfxSystem) {
    super(scene);
    this.field = new GroundField(at, 3.6, 0x3f9be8);
    this.pillar.position.copy(at);
    this.root.add(this.field.mesh, this.pillar);
  }

  private bolt(reach: number): void {
    const a = Math.random() * Math.PI * 2;
    const foot = new THREE.Vector3(this.at.x + Math.cos(a) * reach, 0, this.at.z + Math.sin(a) * reach);
    foot.y = surfaceY(foot.x, foot.z);
    const mesh = lightning(foot.clone().add(new THREE.Vector3(Math.cos(a) * 1.5, 12, Math.sin(a) * 1.5)), foot, 0x9be7ff);
    this.root.add(mesh);
    this.bolts.push({ mesh, born: this.t });
    this.vfx.spawnParticles(foot, 0x9be7ff, 4, 5);
  }

  protected tick(): boolean {
    this.field.u.uTime.value = this.t;
    this.bolts = this.bolts.filter(({ mesh, born }) => {
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - (this.t - born) / 0.2;
      if (this.t - born < 0.2) return true;
      this.discard(mesh);
      return false;
    });
    const after = this.t - LANDING;
    if (after < 0) {
      this.field.u.uFill.value = this.field.u.uSwirl.value = clamp01(this.t / 0.5) * 0.7;
      if (this.t > this.next) { this.next += 0.17; this.bolt(1.8 + Math.random() * 2.4); sound.playElectroCharged(); }
      return false;
    }
    if (!this.struck) {
      this.struck = true;
      for (let i = 0; i < 3; i++) this.bolt(0.3 + i * 0.5);
      this.vfx.spawnParticles(this.at.clone().setY(this.at.y + 0.3), 0x9be7ff, 30, 9);
      this.vfx.spawnShockwaveRing(this.at, 0x7dd3fc, 5, 0.5);
    }
    this.pillar.material.uniforms.uOpacity.value = 0.3 * (1 - clamp01(after / 0.3));
    if (after < 0.45) this.field.blast(after, 0.45);
    else this.field.mesh.visible = false;
    return after > 0.9;
  }
}

/** Petals and leaves wind up out of the ground, and Elowen steps out of them. */
class PetalGate extends Effect {
  private readonly pink = petals(90, 0.95, 2.6, 0xffc4dd);
  private readonly green = petals(90, 1.1, 2.7, 0x9fe88a);
  private readonly light = beam(0.5, 0.8, 4, 0x9dffb4, 0);

  constructor(scene: THREE.Scene, at: THREE.Vector3) {
    super(scene);
    this.root.position.copy(at);
    this.root.add(this.pink.points, this.green.points, this.light);
  }

  protected tick(): boolean {
    const gather = clamp01(this.t / 0.6);
    const fade = 1 - clamp01((this.t - 1.3) / 0.9);
    // The spiral closes in, then opens as she appears.
    const open = clamp01((this.t - 0.7) / 1.2);
    this.root.scale.set(1.5 - 0.8 * gather + 1.6 * open, 1, 1.5 - 0.8 * gather + 1.6 * open);
    this.pink.time.value = this.green.time.value = this.t * 2.2;
    this.pink.points.material.opacity = this.green.points.material.opacity = gather * fade;
    this.light.material.uniforms.uOpacity.value = 0.5 * Math.sin(Math.PI * clamp01(this.t / 1.4));
    return fade <= 0;
  }
}

/** An arrow climbs into the sky and opens into falling petals. */
class SkyBloom extends Effect {
  private readonly arrow = flyingArrow(3);
  private readonly pink = petals(80, 3.4, -6.2, 0xffc4dd);
  private readonly green = petals(60, 3, -6, 0xbff5a4);
  private readonly from: THREE.Vector3;
  private burst = false;

  constructor(scene: THREE.Scene, from: THREE.Vector3, private readonly direction: THREE.Vector3, private readonly vfx: VfxSystem) {
    super(scene);
    this.from = from.clone();
    this.arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    this.arrow.position.copy(from);
    for (const { points } of [this.pink, this.green]) {
      points.position.copy(from).addScaledVector(direction, 5);
      points.visible = false;
      this.root.add(points);
    }
    this.root.add(this.arrow);
  }

  protected tick(): boolean {
    const after = this.t - 0.3;
    if (after < 0) {
      this.arrow.position.copy(this.from).addScaledVector(this.direction, this.t * 17);
      return false;
    }
    if (!this.burst) {
      this.burst = true;
      this.arrow.visible = false;
      for (const color of [0x9dffb4, 0xffc4dd]) this.vfx.spawnParticles(this.pink.points.position, color, 16, 8);
      sound.playBloom();
    }
    const spread = 0.25 + 0.75 * (1 - Math.pow(1 - clamp01(after / 0.9), 3));
    for (const { points, time } of [this.pink, this.green]) {
      points.visible = true;
      points.scale.set(spread, spread, spread);
      time.value = after * 0.8;
      points.material.opacity = clamp01(after * 6) * (1 - clamp01((after - 2) / 1.2));
    }
    return after > 3.2;
  }
}

const ease = (k: number) => k * k * (3 - 2 * k);

export class HeroIntro {
  private t = 0;
  private cue = 0;
  private readonly script: IntroScript;
  private readonly home: THREE.Vector3;
  private readonly forward: THREE.Vector3;
  private readonly path: THREE.Interpolant;
  private readonly card = document.getElementById('intro-card')!;
  private readonly subtitle = document.getElementById('intro-line')!;
  private voice: VoiceClip | null = null;
  private leaving: { since: number; length: number; from: [number, number, number, number] } | null = null;
  private view: [number, number, number, number] = [0, 5, 1, 1];
  /** The hero stands to the right while her name is on the left. */
  private aside = 0;
  /** How far the world is dimmed. */
  get dark(): boolean { return this.script.enters === 'lands' && this.t < LANDING + 0.35 && !this.leaving; }

  constructor(private readonly player: PlayerController, private readonly vfx: VfxSystem,
    private readonly recording: AudioBuffer | null, private readonly shake: (strength: number) => void) {
    const s = this.script = INTROS[player.heroId];
    this.home = player.position.clone();
    this.forward = new THREE.Vector3(Math.sin(player.facingYaw), 0, Math.cos(player.facingYaw));
    this.path = new THREE.CubicInterpolant(new Float32Array(s.camera.map((k) => k.t)), new Float32Array(s.camera.flatMap((k) => [k.angle, k.dist, k.height, k.look])), 4);
    document.getElementById('intro-name')!.textContent = player.hero.name;
    document.getElementById('intro-title')!.textContent = s.title;
    this.card.style.setProperty('--ult', `#${s.color.toString(16).padStart(6, '0')}`);
    this.card.classList.remove('hidden', 'named', 'leaving');
    document.getElementById('hud')!.classList.add('intro');
    player.beginIntro();
  }

  /** What happens when, in order. */
  private readonly cues: Record<HeroId, [number, () => void][]> = {
    vita: [
      [0, () => {
        this.player.act('fall', 0);
        this.stage.hidden = true;
        this.vfx.addEffect((scene) => new StormLanding(scene, this.home, this.vfx));
      }],
      [0.4, () => { this.stage.hidden = false; }],
      [LANDING, () => {
        this.player.act('crouch', 0.04);
        this.shake(0.75);
        sound.playUltimateImpact(0.7);
      }],
      [3.0, () => {
        this.player.act('combo1', 0.12);
      }],
      [3.2, () => {
        sound.playSlash();
        this.vfx.spawnSlashArc(this.home, this.player.facingYaw, 0.3, 0x7dd3fc, 2, 0.3);
        this.vfx.spawnParticles(this.home.clone().setY(this.home.y + 1.1), 0x9be7ff, 14, 6);
      }],
      [3.65, () => { this.player.act('poise', 0.35); }],
    ],
    elowen: [
      [0, () => {
        this.stage.hidden = true;
        this.player.act('walk', 0);
        sound.playBloom();
        this.vfx.addEffect((scene) => new PetalGate(scene, this.home.clone().addScaledVector(this.forward, -WALK.distance)));
      }],
      [WALK.from, () => { this.stage.hidden = false; }],
      [WALK.to - 0.1, () => { this.player.act('greet', 0.4); }],
      [6, () => { this.player.act('rainshot', 0.2, 0.8); sound.playDraw(); this.stage.draw = true; }],
      [6 + 0.48 / 0.8, () => {
        this.stage.draw = false;
        sound.playBow(1.3);
        const up = this.forward.clone().multiplyScalar(0.35).setY(1).normalize();
        this.vfx.addEffect((scene) => new SkyBloom(scene, this.player.muzzle(), up, this.vfx));
      }],
      [7.4, () => { this.player.act('idle', 0.4); }],
    ],
    halvar: [
      [0, () => {
        this.player.act('fall', 0);
        this.stage.hidden = true;
        this.vfx.addEffect((scene) => new StormLanding(scene, this.home, this.vfx));
      }],
      [0.4, () => { this.stage.hidden = false; }],
      [LANDING, () => {
        this.player.act('crouch', 0.04);
        this.shake(0.9);
        sound.playUltimateImpact(0.9);
        sound.playThunder(0.7);
      }],
      [2.7, () => { this.player.act('poise', 0.45); }],
      [4.7, () => { this.player.act('vow', 0.35); }],
      [5.85, () => {
        // The hammer reaches its highest point, and the sky answers.
        this.shake(0.5);
        sound.playThunder(0.9);
        this.vfx.addEffect((scene) => new ThunderLanding(scene, this.home, 4));
        this.vfx.spawnLightning(this.player.bladeTip().add(new THREE.Vector3(0.6, 9, 0.4)), this.player.bladeTip(), 0x9be7ff);
      }],
    ],
    durgan: [
      [0, () => {
        this.stage.hidden = true;
        this.player.act('poise', 0);
        sound.playElement('meteor', 0.5);
        this.vfx.addEffect((scene) => new RisingStones(scene, this.home, this.player.facingYaw, 0.9, 1.9));
      }],
      [RISE.from, () => {
        this.stage.hidden = false;
        this.shake(0.6);
        sound.playUltimateImpact(0.7);
        this.vfx.addEffect((scene) => new Upheaval(scene, this.home, 3.2, this.vfx, 0.7));
      }],
      [5.05, () => { this.player.act('smash', 0.2, 0.8); }],
      [5.05 + 0.52 / 0.8, () => {
        this.shake(0.5);
        sound.playUltimateImpact(0.6);
        this.vfx.spawnShockwaveRing(this.home, 0xffb35c, 4, 0.45);
        this.vfx.spawnParticles(this.home.clone().addScaledVector(this.forward, 1.2), 0xffb35c, 20, 7);
      }],
      [6.35, () => { this.player.act('poise', 0.4); }],
    ],
  };
  private get stage() { return this.player.stage!; }

  /** Goes straight to the game. Nothing of the entrance is left behind. */
  skip(): void { this.leave(0.45); }

  private leave(length: number): void {
    if (this.leaving) return;
    this.leaving = { since: this.t, length, from: [...this.view] };
    this.player.position.copy(this.home);
    this.player.endIntro();
    this.voice?.stop();
    this.subtitle.textContent = '';
    this.card.classList.add('leaving');
    document.getElementById('hud')!.classList.remove('intro');
  }

  /** Call before the player's own update. */
  perform(dt: number): void {
    this.t += dt;
    // Her words set the pace, so that a slow frame cannot put them out of step.
    if (this.voice?.playing) this.t = Math.max(this.t, this.script.speaks + this.voice.time);
    const { t, script } = this;
    if (this.leaving) return;
    const cues = this.cues[this.player.heroId];
    while (this.cue < cues.length && t >= cues[this.cue][0]) cues[this.cue++][1]();

    if (script.enters === 'lands') this.stage.lift = 10 * (1 - clamp01(t / LANDING) ** 2);
    else if (script.enters === 'rises') this.stage.lift = -RISE.depth * (1 - clamp01((t - RISE.from) / (RISE.to - RISE.from))) ** 2;
    else {
      const left = 1 - clamp01((t - WALK.from) / (WALK.to - WALK.from));
      this.player.position.copy(this.home).addScaledVector(this.forward, -WALK.distance * left);
      this.player.position.y = surfaceY(this.player.position.x, this.player.position.z);
    }

    if (!this.voice && this.recording && t >= script.speaks) this.voice = sound.playVoice(this.recording);
    const line = script.lines.find((l) => t >= l.from && t < l.to);
    if (this.subtitle.textContent !== (line?.text ?? '')) this.subtitle.textContent = line?.text ?? '';
    // Follow the recording; without one, move the lips to the rhythm of the words.
    const syllable = Math.abs(Math.sin((t - (line?.from ?? 0)) * 11)) * (0.65 + 0.35 * Math.sin(t * 5.3));
    this.stage.mouth = this.voice?.playing ? this.voice.level() : line ? syllable * 0.7 : 0;
    this.stage.smile = clamp01((t - script.named) * 2) * script.smile;
    this.card.classList.toggle('named', t >= script.named);
    if (t >= script.length) this.leave(LEAVE_TIME);
  }

  /** Moves the camera, which the game has already put in its own place, looking at `look`. True when finished. */
  film(camera: THREE.PerspectiveCamera, look: THREE.Vector3): boolean {
    const { home } = this;
    const front = Math.atan2(this.forward.x, this.forward.z);
    if (this.leaving) {
      const k = clamp01((this.t - this.leaving.since) / this.leaving.length);
      if (k >= 1) {
        this.card.classList.add('hidden');
        return true;
      }
      this.aside *= 1 - k;
      const eye = camera.position;
      // The player may already be walking.
      const at = this.player.position;
      const to = [Math.atan2(eye.x - at.x, eye.z - at.z) - front, Math.hypot(eye.x - at.x, eye.z - at.z), eye.y - at.y, look.y - at.y];
      const { from } = this.leaving;
      const turn = to[0] - from[0];
      to[0] = from[0] + Math.atan2(Math.sin(turn), Math.cos(turn));
      this.view = from.map((v, i) => THREE.MathUtils.lerp(v, to[i], ease(k))) as typeof this.view;
      this.place(camera, at, front);
    } else {
      this.view = [...this.path.evaluate(Math.min(this.t, this.script.length))] as typeof this.view;
      this.aside = ease(clamp01((this.t - this.script.named + 0.5) / 0.9));
      this.place(camera, home, front);
    }
    return false;
  }

  private place(camera: THREE.PerspectiveCamera, at: THREE.Vector3, front: number): void {
    const [angle, dist, height, look] = this.view;
    const x = at.x + Math.sin(front + angle) * dist;
    const z = at.z + Math.cos(front + angle) * dist;
    camera.position.set(x, Math.max(at.y + height, surfaceY(x, z) + 0.35), z);
    camera.lookAt(at.x, at.y + look, at.z);
    camera.rotateY(0.2 * this.aside);
  }
}
