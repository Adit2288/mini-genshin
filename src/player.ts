import { Footing } from './footing';
import * as THREE from 'three';
import { VRM } from '@pixiv/three-vrm';
import { LoadedGameAssets } from './assets';
import { buildCharacterClips, LOOPING_MOTIONS, MotionKey } from './characterMotions';
import { Heavenfall, HERO_ULTIMATE } from './ultimates';
import { CHARGED, HeroId, HEROES, STONESKIN } from './heroes';
import { dressHeavy, HeavyId, heavyWeapon } from './heavyHeroes';
import { buildHeavyClips, HeavyMotion } from './heavyMotions';
import { Mountainbreaker, Skyforge, StoneGuard, Stormheart, TempestCall, ThrownWeapon, ThunderLanding, Upheaval } from './heavy';
import { Bow, dressElf, ElfCostume } from './elf';
import { ArrowFlight, ArrowRain, ArrowTraits, Grove, Worldtree } from './archery';
import { BowMotion, buildBowClips, GRIP } from './bowMotions';
import { buildIntroClips } from './intro';
import { ATTACKS, approach, canCancel, DASH_DURATION, INPUT_BUFFER } from './combat';
import type { AttackKind } from './combat';
export type { AttackKind } from './combat';
import { createToonMaterial } from './toon';
import { isSanctuaryPaved } from './wisteria';
import { getActiveMap, isEnkanomiyaPaved, getGroundHeight, getBridgeDeckHeight, inTown, lavaExit, lavaShore, riverDepth, WATER_LEVEL, ISLAND_RADIUS, Obstacle } from './world';
import { ShurikenHitCallback, VfxSystem } from './vfx';
import { sound } from './audio';

/** Share of full health lost per touch, and seconds in the air afterwards. */
const LAVA = { share: 0.1, flight: 0.7 };

export interface ActiveHitEvent {
  kind: AttackKind;
  origin: THREE.Vector3;
  forward: THREE.Vector3;
  range: number;
  arcCos: number;
  damage: number;
  element: 'physical' | 'electro' | 'nature';
  /** Set on the lightning before the final blow: hits without throwing the target. */
  pinning?: boolean;
  /** One of many small hits: little recoil, no pause and less ultimate charge. */
  light?: boolean;
  /** Seconds that the targets are held in place. */
  root?: number;
}

type ClipKey = MotionKey | BowMotion | HeavyMotion | 'crouch' | 'poise' | 'greet' | 'vow';

/** What an entrance controls while it plays. */
export interface StageDirections {
  /** Height above the ground. */
  lift: number;
  hidden: boolean;
  /** The bowstring follows her hand. */
  draw: boolean;
  /** 0 to 1. */
  mouth: number;
  smile: number;
  /** Eyelids: 0 open, 1 closed. */
  shut: number;
}

export class PlayerController {
  readonly group = new THREE.Group();
  readonly position = this.group.position;

  readonly heroId: HeroId;
  readonly hero;
  /** Called by arrows to find out what they hit. */
  onArrow: ShurikenHitCallback = () => false;
  /** Only the arena uses the shorter interruption windows and reduced healing. */
  dueling = false;
  hp: number;
  maxHp: number;
  stamina = 100;
  maxStamina = 100;
  gliding = false;

  cdStorm = 0;
  cdSkillE = 0;
  readonly maxCdSkillE: number;
  cdBurstQ = 0;
  readonly maxCdBurstQ: number;
  cdDash = 0;
  readonly maxCdDash = 1.0;
  cdShuriken = 0;
  readonly maxCdShuriken: number;
  /** 0 to 100. Landing attacks fills it. */
  ultimateCharge = 0;

  facingYaw = Math.PI;
  iFrameTimer = 0;
  /** The part of `iFrameTimer` that only comes from having just been hit. */
  private hurtGrace = 0;

  waterState: 'dry' | 'wade' | 'swim' = 'dry';
  private contactClock = 0;
  private waterEntryLift = 0;
  private locomotionSpeed = 0;
  private velY = 0;
  private grounded = true;
  /** Thrown out of the lava, along an arc to safe ground. */
  private hurled: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private animTime = 0;

  // VRM + real retargeted AnimationMixer
  private vrm: VRM | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<ClipKey, THREE.AnimationAction>> = {};
  private currentClipKey: ClipKey | null = null;
  private horizontalVelocity = new THREE.Vector3();
  private knockVelocity = new THREE.Vector3();
  private hurtTimer = 0;
  private deathTimer = 0;
  private landingTimer = 0;
  private bufferedCommand: (() => void) | null = null;
  private bufferTimer = 0;
  private weaponSocket = new THREE.Group();
  private turnLean = 0;
  private leanedChest?: THREE.Object3D;
  private chestBase = new THREE.Quaternion();
  private footRestHeight = 0.07;
  private footing = new Footing();

  get isDefeated(): boolean { return this.deathTimer > 0; }
  get speed(): number { return this.horizontalVelocity.length(); }
  get combatState(): string {
    return this.isDefeated ? 'defeated' : this.hurtTimer > 0 ? 'hurt' : this.dashTimer > 0 ? 'dodge' : this.actionKind;
  }

  private buffer(command: () => void): void {
    this.bufferedCommand = command;
    this.bufferTimer = INPUT_BUFFER;
  }

  private cancelAttack(): void {
    this.bow?.release();
    this.actionKind = 'none';
    this.actionTimer = 0;
    this.queuedCombo = false;
    this.comboTarget = null;
    this.pendingShurikenCallback = null;
  }

  private fallbackRig = new THREE.Group();
  private gliderMesh = new THREE.Group();
  private katanaTemplate: THREE.Object3D | null;
  private shurikenTemplate: THREE.Object3D | null;
  private attachedKatana: THREE.Object3D | null = null;

  // Fallback rig pivots (only if no VRM)
  private fbBody = new THREE.Group();
  private fbLeftArm = new THREE.Group();
  private fbRightArm = new THREE.Group();
  private fbLeftLeg = new THREE.Group();
  private fbRightLeg = new THREE.Group();

  // Combat state machine
  private actionKind: AttackKind | 'none' = 'none';
  private actionTimer = 0;
  private actionDuration = 0;
  private hitTriggered = false;
  private queuedCombo = false;
  private ultimateTick = 0;
  private ultimateCenter = new THREE.Vector3();
  private comboTarget: THREE.Vector3 | null = null;
  private comboStep = 0;
  private comboResetTimer = 0;
  private dashTimer = 0;
  private dashDir = new THREE.Vector3();
  private pendingShurikenCallback: ShurikenHitCallback | null = null;

  // Archer only
  private bow: Bow | null = null;
  private bowSocket = new THREE.Group();
  private nockPoint = new THREE.Object3D();
  private gripPose: [THREE.Object3D, THREE.Quaternion][] = [];
  private costume: ElfCostume | null = null;
  /** Follows the target while the string is drawn. */
  private aim: THREE.Vector3 | null = null;
  private delayedHits: ActiveHitEvent[] = [];

  /** Set during the entrance, which then moves the hero instead of the player. */
  stage: StageDirections | null = null;
  private regrowth = 0;

  // Hammer and axe only
  private readonly heavy: boolean;
  /** The hammer while it is out of his hand. */
  private thrown: ThrownWeapon | null = null;
  /** Seconds left of Stormheart and of Stoneskin. */
  charged = 0;
  stoneskin = 0;
  private spinTick = 0;

  constructor(scene: THREE.Scene, assets: LoadedGameAssets) {
    this.heroId = assets.hero ?? 'vita';
    this.hero = HEROES[this.heroId];
    this.hp = this.maxHp = this.hero.hp;
    this.maxCdSkillE = this.hero.cooldowns.skillE;
    this.maxCdBurstQ = this.hero.cooldowns.burstQ;
    this.maxCdShuriken = this.hero.cooldowns.shuriken;
    if (this.hero.ranged) this.bow = new Bow();
    this.heavy = this.hero.arms === 'hammer' || this.hero.arms === 'axe';
    this.katanaTemplate = assets.katanaTemplate;
    this.shurikenTemplate = assets.shurikenTemplate;

    this.buildFallbackRig();
    this.buildWindGlider();
    this.group.add(this.fallbackRig);
    this.group.add(this.gliderMesh);

    if (assets.heroVrm) {
      if (this.hero.ranged) this.costume = dressElf(assets.heroVrm, assets.elfTextures ?? null);
      else if (this.heavy) this.costume = dressHeavy(assets.heroVrm, this.heroId as HeavyId);
      this.setHeroVrm(assets.heroVrm);
    }

    // Spawn on peaceful Cherry Blossom Hill Overlook facing down toward the bridge & ruins
    this.position.set(0, getGroundHeight(0, 22), 22);
    this.facingYaw = Math.PI;
    this.group.rotation.y = this.facingYaw;
    scene.add(this.group);
  }

  /** Restore the combat state between online rounds without loading either rig again. */
  resetDuel(): void {
    this.dueling = true;
    this.cancelAttack();
    this.recallWeapon();
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.ultimateCharge = this.regrowth = this.charged = this.stoneskin = 0;
    this.cdDash = this.cdStorm = this.cdShuriken = this.cdBurstQ = this.cdSkillE = 0;
    this.iFrameTimer = this.hurtGrace = this.dashTimer = this.hurtTimer = this.deathTimer = 0;
    this.landingTimer = this.comboStep = this.comboResetTimer = this.turnLean = this.locomotionSpeed = 0;
    this.bufferedCommand = this.aim = null;
    this.delayedHits = [];
    this.horizontalVelocity.set(0, 0, 0);
    this.knockVelocity.set(0, 0, 0);
    this.gliderMesh.visible = this.gliding = false;
    this.velY = 0;
    this.grounded = true;
    this.mixer?.stopAllAction();
    this.currentClipKey = null;
    if (this.vrm) this.vrm.scene.position.y = 0;
    this.playClip('idle', 0);
  }

  setHeroVrm(vrm: VRM): void {
    if (this.vrm) {
      this.mixer?.stopAllAction();
      this.weaponSocket.removeFromParent();
      this.bowSocket.removeFromParent();
      // A custom avatar brings its own clothes.
      this.costume?.dispose();
      this.costume = null;
      this.group.remove(this.vrm.scene);
    }
    this.vrm = vrm;
    this.fallbackRig.visible = false;
    vrm.scene.position.set(0, 0, 0);
    this.group.add(vrm.scene);

    // Attach normalizedHumanBonesRoot so attached weapons & AnimationMixer run in scene graph
    if (vrm.humanoid.normalizedHumanBonesRoot.parent !== vrm.scene) {
      vrm.scene.add(vrm.humanoid.normalizedHumanBonesRoot);
    }
    this.group.updateMatrixWorld(true);
    const foot = vrm.humanoid.getNormalizedBoneNode('leftFoot');
    if (foot) this.footRestHeight = foot.getWorldPosition(new THREE.Vector3()).y - this.position.y;

    // Attach Katana cleanly to rightHand bone
    if (this.attachedKatana && this.attachedKatana.parent) {
      this.attachedKatana.parent.remove(this.attachedKatana);
    }
    const rightHand = vrm.humanoid.getNormalizedBoneNode('rightHand');
    if (this.bow) this.equipBow(vrm, this.bow);
    else if (rightHand) {
      this.attachedKatana = this.createKatanaMesh();
      // A separate socket makes grip correction independent of animation tracks.
      this.weaponSocket = new THREE.Group();
      this.weaponSocket.name = 'KatanaGrip';
      this.weaponSocket.rotation.set(0, 0, -Math.PI / 2);
      this.weaponSocket.position.set(-0.035, -0.015, 0.015);
      this.weaponSocket.add(this.attachedKatana);
      rightHand.add(this.weaponSocket);
    }

    // Bind licensed sword clips and supplemental authored poses to this VRM rig.
    this.mixer = new THREE.AnimationMixer(vrm.humanoid.normalizedHumanBonesRoot);
    this.actions = {};
    this.currentClipKey = null;

    {
      const clips: Partial<Record<ClipKey, THREE.AnimationClip>> = { ...buildCharacterClips(vrm), ...(this.bow ? buildBowClips(vrm) : {}), ...(this.heavy ? buildHeavyClips(vrm) : {}), ...buildIntroClips(vrm) };
      (Object.keys(clips) as ClipKey[]).forEach((key) => {
        const action = this.mixer!.clipAction(clips[key]!);
        if (!LOOPING_MOTIONS.has(key as MotionKey)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        this.actions[key] = action;
      });
      this.playClip('idle', 0);
    }
  }

  /** The bow sits in the left fist; the string follows a point at the right fingertips. */
  private equipBow(vrm: VRM, bow: Bow): void {
    const left = vrm.humanoid.getNormalizedBoneNode('leftHand');
    const right = vrm.humanoid.getNormalizedBoneNode('rightHand');
    // Hand axes of VRM0 avatars face the other way.
    const legacy = vrm.meta?.metaVersion === '0';
    const flip = legacy ? -1 : 1;
    this.bowSocket = new THREE.Group();
    this.bowSocket.rotation.y = legacy ? Math.PI : 0;
    bow.object.position.set(0.075, -0.028, 0);
    // With the arm stretched out and the thumb up, the limbs stand upright and the arrow points along the arm.
    bow.object.setRotationFromMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    bow.object.scale.setScalar(0.92);
    this.bowSocket.add(bow.object);
    left?.add(this.bowSocket);
    this.nockPoint.position.set(-0.085 * flip, -0.02, 0);
    right?.add(this.nockPoint);
    this.gripPose = [];
    for (const [bone, turn] of Object.entries(GRIP)) {
      const node = vrm.humanoid.getNormalizedBoneNode(bone as keyof typeof GRIP);
      if (!node || !Array.isArray(turn)) continue;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn));
      this.gripPose.push([node, legacy ? new THREE.Quaternion(-q.x, q.y, -q.z, q.w) : q]);
    }
  }

  /** Keep the fist closed round the bow, turn to the target, and pull the string. */
  private updateBow(dt: number): void {
    if (!this.bow || this.waterState === 'swim') return;
    for (const [node, turn] of this.gripPose) node.quaternion.copy(turn);
    const draw = this.stage ? (this.stage.draw ? [0, 1] : undefined) : this.actionKind === 'none' ? undefined : this.hero.attacks[this.actionKind].draw;
    const progress = this.actionTimer / Math.max(0.01, this.actionDuration);
    if (draw && progress >= draw[0] && progress < draw[1]) {
      if (!this.bow.drawn) sound.playDraw();
      this.group.updateMatrixWorld(true);
      this.bow.draw(this.nockPoint.getWorldPosition(new THREE.Vector3()));
    } else this.bow.release();
    this.bow.update(dt);
  }

  /** Where arrows leave the bow. */
  muzzle(): THREE.Vector3 {
    if (this.dueling) return this.position.clone().setY(this.position.y + 1.25);
    this.group.updateMatrixWorld(true);
    return this.bow && this.vrm ? this.bow.object.getWorldPosition(new THREE.Vector3()) : this.position.clone().setY(this.position.y + 1.35);
  }

  /** `spread` turns the shot sideways, in radians. */
  private loose(vfx: VfxSystem, damage: number, traits: ArrowTraits = {}, spread = 0): void {
    const from = this.muzzle();
    const target = this.aim;
    const direction = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    if (target) {
      const to = target.clone().setY(target.y + 0.85).sub(from);
      const flat = Math.hypot(to.x, to.z);
      // Only the height comes from the target, so that the arrow always leaves along the bow.
      if (flat > 0.6) direction.y = THREE.MathUtils.clamp(to.y / flat, -0.9, 0.9);
    }
    direction.applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
    vfx.addEffect((scene) => new ArrowFlight(scene, from, direction, spread ? null : target, damage, traits, this.onArrow, vfx));
  }

  private shoot(vfx: VfxSystem): void {
    const { damage, range } = this.hero.attacks[this.actionKind as AttackKind];
    sound.playBow(this.actionKind === 'combo3' ? 1.3 : 1);
    vfx.spawnParticles(this.muzzle(), 0x9dffb4, 4, 2.5);
    if (this.actionKind === 'combo3') this.loose(vfx, damage, { pierce: true, heavy: true });
    else if (this.actionKind === 'shuriken') this.loose(vfx, damage, { root: 2.6 });
    else if (this.actionKind === 'skillE') for (const angle of [-0.32, -0.16, 0, 0.16, 0.32]) this.loose(vfx, damage, {}, angle);
    else if (this.actionKind === 'burstQ') {
      const center = this.areaAhead(this.aim, 22, 8);
      vfx.addEffect((scene) => new ArrowRain(scene, center, range, (wave) => {
        this.delayedHits.push({ kind: 'burstQ', origin: center.clone(), forward: new THREE.Vector3(0, 0, 1), range, arcCos: -1, damage, element: 'nature', light: wave > 0 });
      }, vfx));
    } else this.loose(vfx, damage);
  }

  /** Centre for an area attack: on the target if it is in reach, otherwise straight ahead. */
  private areaAhead(target: THREE.Vector3 | null | undefined, reach: number, fallback: number): THREE.Vector3 {
    const center = new THREE.Vector3();
    if (target && Math.hypot(target.x - this.position.x, target.z - this.position.z) < reach) center.copy(target);
    else center.set(this.position.x + Math.sin(this.facingYaw) * fallback, 0, this.position.z + Math.cos(this.facingYaw) * fallback);
    center.y = getGroundHeight(center.x, center.z);
    return center;
  }

  private playClip(key: ClipKey, fadeSec = 0.14, timeScale = 1, restart = false): void {
    if (!this.mixer) return;
    const next = this.actions[key];
    if (!next) return;
    if (this.currentClipKey === key && !restart) {
      next.setEffectiveTimeScale(timeScale);
      return;
    }
    const prev = this.currentClipKey ? this.actions[this.currentClipKey] : undefined;
    next.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
    // Do not warp clip time: contact markers must stay aligned to the game timer.
    if (prev && prev !== next) next.crossFadeFrom(prev, fadeSec, false);
    this.currentClipKey = key;
  }

  private startAction(kind: AttackKind): void {
    const spec = this.hero.attacks[kind];
    // He never fights empty-handed: the next move calls the hammer back.
    this.recallWeapon();
    this.spinTick = 0;
    this.actionKind = kind;
    this.actionTimer = 0;
    this.actionDuration = spec.duration;
    this.hitTriggered = false;
    this.queuedCombo = false;
    this.comboTarget = null;
    this.gliding = false;
    const clip = this.actions[spec.clip];
    this.playClip(spec.clip, 0.07, clip ? clip.getClip().duration / spec.duration : 1, true);
  }

  private canStartAction(): boolean {
    return this.waterState !== 'swim' && !this.isDefeated && this.hurtTimer <= 0 && this.dashTimer <= 0 && this.grounded && canCancel(this.actionKind, this.actionTimer, this.hero.attacks);
  }

  private projectileOrigin(): THREE.Vector3 {
    if (this.dueling) return this.position.clone();
    const hand = this.vrm?.humanoid.getNormalizedBoneNode('leftHand');
    if (hand) {
      this.group.updateMatrixWorld(true);
      // VfxSystem adds its standard 1.08m launch height.
      const origin = hand.getWorldPosition(new THREE.Vector3());
      origin.y -= 1.08;
      return origin;
    }
    return this.position.clone();
  }

  private recallWeapon(): void {
    this.thrown?.recall();
    this.thrown = null;
  }

  /** The blow of a hammer or axe attack, at the moment of contact. */
  private heavyBlow(vfx: VfxSystem, fwd: THREE.Vector3): ActiveHitEvent | null {
    const kind = this.actionKind as AttackKind;
    const spec = this.hero.attacks[kind];
    const { arms, trail } = this.hero;
    const hammer = arms === 'hammer';
    const electric = hammer && (this.charged > 0 || kind === 'skillE');
    const hit: ActiveHitEvent = {
      kind, origin: this.position.clone(), forward: fwd, range: spec.range, arcCos: spec.arc,
      damage: Math.round(spec.damage * (this.charged > 0 ? CHARGED.bonus : 1)), element: electric ? 'electro' : 'physical',
    };
    if (kind === 'combo1' || kind === 'combo2') {
      vfx.spawnSlashArc(this.position, this.facingYaw, kind === 'combo1' ? 0.14 : -0.24, trail, spec.range + 0.2, 0.24, kind === 'combo2');
      return hit;
    }
    // Where the head of the weapon meets the ground.
    const at = this.position.clone().addScaledVector(fwd, 1.3);
    at.y = getGroundHeight(at.x, at.z);
    if (kind === 'combo3') {
      vfx.spawnShockwaveRing(at, trail, 3, 0.35);
      vfx.spawnParticles(at.clone().setY(at.y + 0.3), trail, 14, 6);
      sound.playUltimateImpact(0.4);
      if (!hammer) vfx.addEffect((scene) => new Upheaval(scene, at, 1.8, vfx, 0.3));
      else if (this.charged > 0) vfx.addEffect((scene) => new ThunderLanding(scene, at, 2.5));
      return hit;
    }
    if (kind === 'shuriken') {
      const from = this.position.clone().addScaledVector(fwd, 0.7);
      from.y += hammer ? 1.25 : 0.95;
      const land = this.pendingShurikenCallback ?? this.onArrow;
      sound.playHurl();
      vfx.addEffect((scene) => {
        const flight = new ThrownWeapon(scene, from, fwd.clone(), hit.damage, land, vfx, hammer ? () => this.position.clone().setY(this.position.y + 1.25) : null);
        if (hammer) this.thrown = flight;
        return flight;
      });
      return null;
    }
    if (kind === 'skillE') {
      if (hammer) {
        sound.playThunder(0.7);
        sound.playUltimateImpact(0.6);
        vfx.addEffect((scene) => new ThunderLanding(scene, at, spec.range));
        vfx.spawnParticles(at.clone().setY(at.y + 0.3), trail, 20, 8);
      } else {
        sound.playSlash(0.7);
        vfx.spawnSlashArc(this.position, this.facingYaw, 0.05, trail, spec.range + 0.2, 0.3);
      }
      return hit;
    }
    if (kind === 'burstQ') {
      if (hammer) {
        const center = this.position.clone();
        sound.playBurst();
        vfx.addEffect((scene) => new TempestCall(scene, center, spec.range, (wave) => {
          this.delayedHits.push({ ...hit, origin: center.clone(), element: 'electro', light: wave > 0 });
        }, vfx));
        return null;
      }
      sound.playUltimateImpact(0.8);
      sound.playElement('meteor', 0.6);
      vfx.addEffect((scene) => new Upheaval(scene, this.position.clone(), spec.range, vfx));
      return hit;
    }
    // The ultimate is not made stronger by Stormheart.
    sound.playUltimateImpact(1);
    if (hammer) sound.playThunder(1);
    else sound.playElement('meteor', 0.8);
    return { ...hit, origin: this.ultimateCenter.clone(), damage: spec.damage, element: hammer ? 'electro' : 'physical' };
  }

  private brace(vfx: VfxSystem): void {
    const { trail } = this.hero;
    this.iFrameTimer = Math.max(this.iFrameTimer, 0.6);
    vfx.spawnShockwaveRing(this.position, trail, 4, 0.45);
    vfx.spawnParticles(this.position.clone().setY(this.position.y + 1), trail, 18, 6);
    if (this.hero.arms === 'hammer') {
      this.charged = CHARGED.seconds;
      this.heal(CHARGED.heal, vfx);
      sound.playThunder(0.6);
      vfx.addEffect((scene) => new Stormheart(scene, this.position, () => this.charged, () => this.bladeTip(), vfx));
    } else {
      this.stoneskin = STONESKIN.seconds;
      this.heal(STONESKIN.heal, vfx);
      sound.playElement('meteor', 0.5);
      vfx.addEffect((scene) => new StoneGuard(scene, this.position, () => this.stoneskin));
    }
  }

  private createKatanaMesh(): THREE.Object3D {
    if (this.heavy) return heavyWeapon(this.hero.arms as 'hammer' | 'axe');
    if (this.katanaTemplate) return this.katanaTemplate.clone();
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.03, 1.1, 8),
      createToonMaterial(0x67e8f9, { emissive: 0x06b6d4, emissiveIntensity: 0.7 })
    );
    mesh.position.y = 0.5;
    return mesh;
  }

  private buildWindGlider(): void {
    // Curved streams follow the back and taper out behind each arm.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.18, 1.34, -0.16),
          new THREE.Vector3(side * 0.7, 1.52 - i * 0.09, -0.42),
          new THREE.Vector3(side * (1.32 - i * 0.15), 1.66 - i * 0.16, -0.85),
          new THREE.Vector3(side * (1.72 - i * 0.23), 1.9 - i * 0.28, -1.52),
        ]);
        const geometry = new THREE.TubeGeometry(path, 16, 0.025, 5);
        const vertices = geometry.attributes.position;
        const point = new THREE.Vector3();
        for (let n = 0; n < vertices.count; n++) {
          const t = Math.floor(n / 6) / 16;
          point.fromBufferAttribute(vertices, n).lerp(path.getPointAt(t), t * t);
          vertices.setXYZ(n, point.x, point.y, point.z);
        }
        this.gliderMesh.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
          color: i % 2 ? 0x53e5ff : 0xd4fff9, transparent: true, opacity: 0.8,
          blending: THREE.AdditiveBlending, depthWrite: false,
        })));
      }
    }
    this.gliderMesh.visible = false;
  }

  private buildFallbackRig(): void {
    const skinMat = createToonMaterial(0xfde2c8);
    const tealMat = createToonMaterial(0x0d9488);
    const whiteMat = createToonMaterial(0xf8fafc);
    this.fallbackRig.add(this.fbBody);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.45, 4, 10), tealMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), skinMat);
    head.position.y = 1.62;
    head.castShadow = true;
    this.fbBody.add(torso, head);

    this.fbLeftArm.position.set(-0.3, 1.3, 0);
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 4, 8), whiteMat);
    armL.position.y = -0.25;
    this.fbLeftArm.add(armL);

    this.fbRightArm.position.set(0.3, 1.3, 0);
    const armR = armL.clone();
    this.fbRightArm.add(armR);
    const k = this.createKatanaMesh();
    k.position.set(0, -0.45, 0.05);
    k.rotation.x = Math.PI * 0.42;
    this.fbRightArm.add(k);

    this.fbLeftLeg.position.set(-0.12, 0.68, 0);
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.45, 4, 8), whiteMat);
    legL.position.y = -0.28;
    this.fbLeftLeg.add(legL);

    this.fbRightLeg.position.set(0.12, 0.68, 0);
    const legR = legL.clone();
    this.fbRightLeg.add(legR);

    this.fbBody.add(this.fbLeftArm, this.fbRightArm, this.fbLeftLeg, this.fbRightLeg);
  }

  faceToward(targetPos: THREE.Vector3): void {
    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    if (dx * dx + dz * dz > 0.001) {
      this.facingYaw = Math.atan2(dx, dz);
    }
  }

  heal(amount: number, vfx: VfxSystem): void {
    if (this.isDefeated) return;
    this.hp = Math.min(this.maxHp, this.hp + (this.dueling ? Math.round(amount * .42) : amount));
    vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x4ade80, 14, 4.5);
  }

  get combatActive(): boolean {
    return this.actionKind !== 'none' || this.dashTimer > 0 || this.cdStorm > 0;
  }

  /** Arrows follow a moving target; a sword swing is aimed once. */
  private keep(target?: THREE.Vector3 | null): THREE.Vector3 | null {
    return (this.bow ? target : target?.clone()) ?? null;
  }

  triggerBasicAttack(targetPos?: THREE.Vector3 | null): void {
    if (this.isDefeated) return;
    if (this.actionKind === 'combo1' || this.actionKind === 'combo2') {
      if (this.actionTimer >= this.actionDuration * 0.28) {
        this.queuedCombo = true;
        this.comboTarget = this.keep(targetPos);
      }
      return;
    }
    if (!this.canStartAction()) {
      const target = this.keep(targetPos);
      this.buffer(() => this.triggerBasicAttack(target));
      return;
    }
    if (targetPos) this.faceToward(targetPos);
    this.aim = targetPos ?? null;
    this.startComboAttack();
  }

  private startComboAttack(): void {
    this.comboStep = (this.comboStep % 3) + 1;
    this.comboResetTimer = 0.9;
    this.startAction(`combo${this.comboStep}` as AttackKind);
  }

  triggerShurikenThrow(onHit: ShurikenHitCallback, targetPos?: THREE.Vector3 | null): boolean {
    if (this.cdShuriken > 0 || this.isDefeated) return false;
    if (!this.canStartAction()) {
      const target = this.keep(targetPos);
      this.buffer(() => this.triggerShurikenThrow(onHit, target));
      return false;
    }
    if (targetPos) this.faceToward(targetPos);
    this.aim = targetPos ?? null;
    this.cdShuriken = this.maxCdShuriken;
    this.pendingShurikenCallback = onHit;
    this.startAction('shuriken');
    return true;
  }

  triggerSkillE(onHit: ShurikenHitCallback, targetPos?: THREE.Vector3 | null): boolean {
    if (this.cdSkillE > 0 || this.isDefeated) return false;
    if (!this.canStartAction()) {
      const target = this.keep(targetPos);
      this.buffer(() => this.triggerSkillE(onHit, target));
      return false;
    }
    if (targetPos) this.faceToward(targetPos);
    this.aim = targetPos ?? null;
    this.cdSkillE = this.maxCdSkillE;
    this.pendingShurikenCallback = onHit;
    this.startAction('skillE');
    if (this.bow || this.heavy) this.iFrameTimer = Math.max(this.iFrameTimer, 0.45);
    return true;
  }

  triggerStorm(vfx: VfxSystem, onHit: ShurikenHitCallback): boolean {
    if (this.cdStorm > 0 || !this.canStartAction() || this.actionKind !== 'none') return false;
    this.cdStorm = this.hero.cooldowns.storm;
    if (this.bow) {
      this.blessGrove(vfx);
      return true;
    }
    if (this.heavy) {
      this.brace(vfx);
      return true;
    }
    this.iFrameTimer = Math.max(this.iFrameTimer, 1.2);
    this.heal(750, vfx);
    sound.playBurst();
    vfx.spawnShockwaveRing(this.position, 0x63facc, 5, 0.45);
    for (let i = 0; i < 12; i++) {
      const angle = this.facingYaw + i * Math.PI / 6;
      const dir = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
      vfx.spawnShuriken(this.position.clone(), dir, this.shurikenTemplate, 450, onHit);
    }
    return true;
  }

  private blessGrove(vfx: VfxSystem): void {
    this.iFrameTimer = Math.max(this.iFrameTimer, 0.8);
    this.regrowth = 5;
    sound.playBloom();
    vfx.spawnShockwaveRing(this.position, 0x7ee787, 6, 0.5);
    vfx.addEffect((scene) => new Grove(scene, this.position, 5));
    this.delayedHits.push({
      kind: 'shuriken', origin: this.position.clone(), forward: new THREE.Vector3(0, 0, 1), range: 5.5, arcCos: -1,
      damage: 180, element: 'nature', light: true, root: 2,
    });
  }

  triggerBurstQ(targetPos?: THREE.Vector3 | null): boolean {
    if (this.cdBurstQ > 0 || this.isDefeated) return false;
    if (!this.canStartAction()) {
      this.buffer(() => this.triggerBurstQ(targetPos));
      return false;
    }
    if (this.bow) {
      this.aim = targetPos ?? null;
      if (targetPos) this.faceToward(targetPos);
    }
    this.cdBurstQ = this.maxCdBurstQ;
    this.startAction('burstQ');
    this.iFrameTimer = 0.7;
    return true;
  }

  get isCastingUltimate(): boolean { return this.actionKind === 'ultimate'; }

  gainUltimate(amount: number): void {
    this.ultimateCharge = Math.min(100, this.ultimateCharge + amount);
  }

  /** The point of the sword, or above the hero's head without one. */
  bladeTip(): THREE.Vector3 {
    const blade = this.attachedKatana;
    if (!blade) return this.position.clone().setY(this.position.y + 2);
    this.group.updateMatrixWorld(true);
    // The corner furthest from the hand, measured in the blade's own space.
    const toLocal = blade.matrixWorld.clone().invert();
    const box = new THREE.Box3(), part = new THREE.Box3();
    blade.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld)));
    });
    const tip = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const axis = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
    tip[axis] = Math.abs(box.max[axis]) > Math.abs(box.min[axis]) ? box.max[axis] : box.min[axis];
    return tip.applyMatrix4(blade.matrixWorld);
  }

  /** Plays the scene before an ultimate. It must call `cast` when it is over. */
  openUltimate: ((cast: () => void) => void) | null = null;

  /** Strikes the target, or the ground ahead when there is none in reach. */
  triggerUltimate(vfx: VfxSystem, targetPos?: THREE.Vector3 | null): boolean {
    if (this.ultimateCharge < 100 || this.isDefeated) return false;
    if (!this.canStartAction()) {
      const target = this.keep(targetPos);
      this.buffer(() => this.triggerUltimate(vfx, target));
      return false;
    }
    const target = this.keep(targetPos);
    if (this.openUltimate) this.openUltimate(() => this.castUltimate(vfx, target));
    else this.castUltimate(vfx, target);
    return true;
  }

  private castUltimate(vfx: VfxSystem, targetPos?: THREE.Vector3 | null): void {
    const spec = this.hero.attacks.ultimate;
    const inReach = targetPos && Math.hypot(targetPos.x - this.position.x, targetPos.z - this.position.z) < (this.bow ? 20 : 12);
    if (inReach) this.faceToward(targetPos);
    this.ultimateCenter.copy(inReach ? targetPos : this.position);
    if (!inReach) {
      this.ultimateCenter.x += Math.sin(this.facingYaw) * 4;
      this.ultimateCenter.z += Math.cos(this.facingYaw) * 4;
    }
    this.ultimateCenter.y = getGroundHeight(this.ultimateCenter.x, this.ultimateCenter.z);
    this.ultimateCharge = 0;
    this.ultimateTick = 0;
    this.startAction('ultimate');
    this.iFrameTimer = spec.duration + 0.3;
    const center = this.ultimateCenter.clone();
    if (this.bow) {
      this.aim = null;
      vfx.addEffect((scene) => new Worldtree(scene, center, spec.range, spec.duration * spec.draw![1], spec.duration * spec.contact, () => this.muzzle(), vfx));
    } else if (this.heavy) {
      const Fall = this.hero.arms === 'hammer' ? Skyforge : Mountainbreaker;
      vfx.addEffect((scene) => new Fall(scene, center, spec.range, spec.duration * spec.contact, this.facingYaw, vfx, this.position.clone()));
    } else vfx.addEffect((scene) => new Heavenfall(scene, center, spec.range, spec.duration * spec.contact, this.facingYaw, this.katanaTemplate, vfx));
    sound.playUltimateCharge(1);
  }

  triggerDash(moveDir: THREE.Vector3, vfx: VfxSystem): boolean {
    if (this.waterState === 'swim' || this.cdDash > 0 || this.stamina < 22 || this.isDefeated || this.hurtTimer > 0) return false;
    if (!canCancel(this.actionKind, this.actionTimer, this.hero.attacks)) {
      const direction = moveDir.clone();
      this.buffer(() => this.triggerDash(direction, vfx));
      return false;
    }
    this.cancelAttack();
    this.bufferedCommand = null;
    this.horizontalVelocity.set(0, 0, 0);
    this.gliding = false;
    this.cdDash = this.maxCdDash;
    this.stamina = Math.max(0, this.stamina - 22);
    this.dashTimer = DASH_DURATION;
    this.iFrameTimer = 0.22;
    this.hurtGrace = 0;
    if (moveDir.lengthSq() > 0.01) {
      this.dashDir.copy(moveDir).normalize();
      this.facingYaw = Math.atan2(this.dashDir.x, this.dashDir.z);
    } else {
      this.dashDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    }
    sound.playDash();
    this.playClip('dash', 0.04, (this.actions.dash?.getClip().duration ?? DASH_DURATION) / DASH_DURATION, true);
    vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 0.9, 0)), this.hero.trail, 10, 4.5);
    return true;
  }

  jump(): void {
    if (this.waterState === 'swim') return;
    if (this.isDefeated || this.hurtTimer > 0 || this.dashTimer > 0 || this.actionKind !== 'none') return;
    if (this.grounded) {
      sound.playCloth();
      this.velY = 8.6;
      this.grounded = false;
      this.gliding = false;
      this.playClip('jump', 0.08, 1.0);
    } else if (this.stamina > 12) {
      // Toggle Wind Glider while airborne!
      this.gliding = !this.gliding;
      if (this.gliding) sound.playCloth();
      if (this.gliding) this.velY = Math.max(this.velY, -1.2);
    }
  }

  /** `piercing` ignores the grace after another hit, but never a dodge or a skill. */
  takeDamage(amount: number, vfx: VfxSystem, from?: THREE.Vector3, piercing = false): boolean {
    if (this.isDefeated) return false;
    if (this.iFrameTimer > 0 && !(piercing && this.iFrameTimer <= this.hurtGrace)) return false;
    if (this.stoneskin > 0) amount = Math.round(amount * STONESKIN.taken);
    this.cancelAttack();
    this.bufferedCommand = null;
    this.dashTimer = 0;
    this.gliding = false;
    this.gliderMesh.visible = false;
    this.hp = Math.max(0, this.hp - amount);
    this.iFrameTimer = this.dueling ? .31 : .55;
    this.hurtGrace = this.iFrameTimer;
    this.horizontalVelocity.multiplyScalar(0.2);
    this.knockVelocity.set(from ? this.position.x - from.x : -Math.sin(this.facingYaw), 0,
      from ? this.position.z - from.z : -Math.cos(this.facingYaw)).normalize().multiplyScalar(4);
    this.hurtTimer = this.dueling ? .19 : amount >= 200 ? 0.6 : 0.34;
    const reaction = amount >= 200 && !this.dueling ? 'stagger' : 'hurt';
    if (this.waterState === 'swim') {
      this.playClip('tread', .19);
      sound.playWater('slosh');
      vfx.spawnWaterRipple(this.position.clone().setY(WATER_LEVEL), false, .97);
    } else this.playClip(reaction, .04, (this.actions[reaction]?.getClip().duration ?? this.hurtTimer) / this.hurtTimer, true);
    sound.playHit(false);
    vfx.spawnDamagePopup(this.position.clone().add(new THREE.Vector3(0, this.dueling ? .45 : 1.5, 0)), `-${amount}`, 'player-hit');
    if (this.hp === 0) {
      this.regrowth = this.charged = this.stoneskin = 0;
      this.recallWeapon();
      this.delayedHits = [];
      this.deathTimer = 2.5;
      this.hurtTimer = 0;
      this.playClip('death', 0.08, (this.actions.death?.getClip().duration ?? 1.1) / 1.1, true);
      vfx.spawnDamagePopup(this.position, 'DEFEATED', 'player-hit');
    }
    return true;
  }

  /** Lava burns, whatever the hero was doing, and throws the hero back onto dry ground. */
  private burnInLava(vfx: VfxSystem): void {
    const at = this.position.clone().setY(WATER_LEVEL);
    const exit = lavaExit(at.x, at.z, 1.7);
    this.iFrameTimer = 0;
    this.takeDamage(Math.round(this.maxHp * LAVA.share), vfx, at);
    this.knockVelocity.set(0, 0, 0);
    this.horizontalVelocity.set(0, 0, 0);
    this.velY = 0;
    this.hurled = { from: this.position.clone(), to: new THREE.Vector3(exit.x, getGroundHeight(exit.x, exit.z), exit.z), t: 0 };
    this.hurtTimer = Math.max(this.hurtTimer, LAVA.flight);
    this.iFrameTimer = LAVA.flight + 0.9;
    this.hurtGrace = 0;
    vfx.spawnWaterRipple(at, true);
    sound.playSizzle();
  }

  private flyFromLava(dt: number): void {
    const h = this.hurled!;
    h.t = Math.min(1, h.t + dt / LAVA.flight);
    this.position.lerpVectors(h.from, h.to, h.t);
    this.position.y += Math.sin(h.t * Math.PI) * 2.4;
    this.grounded = h.t === 1;
    if (h.t === 1) this.hurled = null;
  }

  beginIntro(): void {
    this.stage = { lift: 0, hidden: false, draw: false, mouth: 0, smile: 0, shut: 0 };
  }

  endIntro(idle = true): void {
    if (!this.stage) return;
    Object.assign(this.stage, { lift: 0, hidden: false, draw: false, mouth: 0, smile: 0, shut: 0 });
    this.updateStage(this.stage, 0);
    this.stage = null;
    if (idle) this.playClip('idle', 0.3);
  }

  /** Plays a motion on stage. */
  act(key: ClipKey, fade: number, speed = 1): void {
    this.playClip(key, fade, speed, true);
  }

  private updateStage(stage: StageDirections, dt: number): void {
    if (!this.vrm || !this.mixer) return;
    this.vrm.scene.visible = !stage.hidden;
    this.mixer.update(dt);
    this.updateBow(dt);
    this.vrm.scene.position.y = stage.lift;
    if (stage.lift === 0) this.groundFeet();
    this.costume?.express?.(stage.mouth, stage.shut);
    this.costume?.update(dt);
    const face = this.vrm.expressionManager;
    // Opening the mouth a little rounds it; wider sounds spread it.
    face?.setValue('aa', stage.mouth * 0.75);
    face?.setValue('oh', stage.mouth * (1 - stage.mouth) * 0.8);
    face?.setValue('relaxed', stage.smile * (1 - 0.6 * stage.mouth));
    // The costume's own blinking otherwise stays in charge.
    if (stage.shut > 0 || !this.costume) face?.setValue('blink', stage.shut);
    this.vrm.update(dt);
  }

  update(
    dt: number,
    moveInput: THREE.Vector3,
    obstacles: Obstacle[],
    vfx: VfxSystem
  ): ActiveHitEvent | null {
    dt = Math.min(0.05, Math.max(0, dt));
    this.footing.restore();
    // Restore the sampled pose first. Three skips writing identical keyframes,
    // so an additive lean would otherwise accumulate during a long turn.
    if (this.leanedChest) {
      this.leanedChest.quaternion.copy(this.chestBase);
      this.leanedChest = undefined;
    }
    this.animTime += dt;
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.landingTimer = Math.max(0, this.landingTimer - dt);
    const flying = this.hurled !== null;
    if (flying) this.flyFromLava(dt);
    if (this.deathTimer > 0) {
      this.deathTimer = Math.max(0, this.deathTimer - dt);
      this.mixer?.update(dt);
      this.updateBow(dt);
      this.costume?.update(dt);
      this.vrm?.update(dt);
      if (this.deathTimer === 0) {
        this.hp = this.maxHp;
        this.position.set(0, getGroundHeight(0, 22), 22);
        this.waterState = 'dry';
        this.waterEntryLift = 0;
        this.hurled = null;
        this.weaponSocket.visible = this.bowSocket.visible = true;
        this.velY = 0;
        this.knockVelocity.set(0, 0, 0);
        this.horizontalVelocity.set(0, 0, 0);
        this.grounded = true;
        this.iFrameTimer = 2;
        this.playClip('idle', 0.15);
      }
      return null;
    }
    if (this.stage) {
      this.updateStage(this.stage, dt);
      return null;
    }
    if (this.bufferedCommand) {
      this.bufferTimer -= dt;
      if (this.bufferTimer <= 0) this.bufferedCommand = null;
      else if (this.canStartAction()) {
        const command = this.bufferedCommand;
        this.bufferedCommand = null;
        command();
      }
    }
    this.cdStorm = Math.max(0, this.cdStorm - dt);
    this.cdSkillE = Math.max(0, this.cdSkillE - dt);
    this.cdBurstQ = Math.max(0, this.cdBurstQ - dt);
    this.cdDash = Math.max(0, this.cdDash - dt);
    this.cdShuriken = Math.max(0, this.cdShuriken - dt);
    this.iFrameTimer = Math.max(0, this.iFrameTimer - dt);
    this.hurtGrace = Math.max(0, this.hurtGrace - dt);

    this.charged = Math.max(0, this.charged - dt);
    this.stoneskin = Math.max(0, this.stoneskin - dt);
    if (this.thrown?.done) this.thrown = null;
    if (this.regrowth > 0) {
      const step = Math.min(dt, this.regrowth);
      this.regrowth -= step;
      this.hp = Math.min(this.maxHp, this.hp + (this.dueling ? 84 : 200) * step);
    }

    if (this.gliding) {
      this.stamina = Math.max(0, this.stamina - 8 * dt);
      if (this.stamina <= 0) this.gliding = false;
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + 16 * dt);
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0 && this.actionKind === 'none') {
        this.comboStep = 0;
      }
    }

    const startX = this.position.x, startZ = this.position.z;
    let emittedHit: ActiveHitEvent | null = null;
    const wantsMove = moveInput.lengthSq() > 0.001;
    if (this.dashTimer > 0) {
      const step = Math.min(dt, this.dashTimer);
      const phase = 1 - this.dashTimer / DASH_DURATION;
      this.position.addScaledVector(this.dashDir, (12.8 - 5.5 * phase) * step);
      this.dashTimer = Math.max(0, this.dashTimer - dt);
    } else {
      const canMove = this.actionKind === 'none' && this.hurtTimer <= 0;
      const input = moveInput.clone().clampLength(0, 1);
      const afloat = this.waterState === 'swim';
      const stroke = (this.actions.swim?.time ?? this.animTime) / 1.34;
      const pace = 2.35 + .19 * Math.sin(stroke * Math.PI * 4 - .75);
      const targetSpeed = this.hero.speed * (afloat ? pace : this.waterState === 'wade' ? 2.9 : this.gliding ? 7.2 : 5.2);
      const acceleration = afloat ? (wantsMove ? 7.2 : 5.8) : wantsMove && canMove ? 32 : 42;
      this.horizontalVelocity.x = approach(this.horizontalVelocity.x, canMove ? input.x * targetSpeed : 0, acceleration * dt);
      this.horizontalVelocity.z = approach(this.horizontalVelocity.z, canMove ? input.z * targetSpeed : 0, acceleration * dt);
      this.position.addScaledVector(this.horizontalVelocity, dt);
      if (wantsMove && canMove) {
        const targetYaw = Math.atan2(moveInput.x, moveInput.z);
        const diff = Math.atan2(Math.sin(targetYaw - this.facingYaw), Math.cos(targetYaw - this.facingYaw));
        this.facingYaw += diff * (1 - Math.exp(-(afloat ? 7.5 : 16) * dt));
        this.turnLean = THREE.MathUtils.damp(this.turnLean, THREE.MathUtils.clamp(-diff * 0.12, -0.13, 0.13), 12, dt);
      } else this.turnLean = THREE.MathUtils.damp(this.turnLean, 0, 12, dt);
      if (this.actionKind !== 'none') {
        const spec = this.hero.attacks[this.actionKind];
        if (this.aim && this.bow && !this.hitTriggered) {
          // Keep tracking until the arrow is away.
          const turn = Math.atan2(this.aim.x - this.position.x, this.aim.z - this.position.z) - this.facingYaw;
          this.facingYaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-18 * dt));
        }
        const oldPhase = THREE.MathUtils.clamp((this.actionTimer / spec.duration - 0.22) / 0.38, 0, 1);
        const newPhase = THREE.MathUtils.clamp(((this.actionTimer + dt) / spec.duration - 0.22) / 0.38, 0, 1);
        const ease = (t: number) => t * t * (3 - 2 * t);
        const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(forward, spec.advance * (ease(newPhase) - ease(oldPhase)));
      }
    }
    if (flying) this.knockVelocity.set(0, 0, 0);
    this.position.addScaledVector(this.knockVelocity, dt);
    this.knockVelocity.multiplyScalar(Math.exp(-13 * dt));


    // Clamp to island & obstacles
    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    const maxR = ISLAND_RADIUS - 2.0;
    if (distFromCenter > maxR) {
      const ratio = maxR / distFromCenter;
      this.position.x *= ratio;
      this.position.z *= ratio;
    }
    if (!flying) for (const obs of obstacles) {
      const dx = this.position.x - obs.x;
      const dz = this.position.z - obs.z;
      const minD = obs.radius + 0.45;
      if (Math.abs(dx) >= minD || Math.abs(dz) >= minD) continue;
      const dist = Math.hypot(dx, dz);
      if (dist < minD && dist > 0.0001) {
        const push = (minD - dist) / dist;
        this.position.x += dx * push;
        this.position.z += dz * push;
      }
    }

    // A swimmer approaching the side of a bridge cannot climb through the deck.
    if (this.waterState !== 'dry' && getBridgeDeckHeight(this.position.x, this.position.z) !== null &&
        getBridgeDeckHeight(startX, startZ) === null && this.position.y < WATER_LEVEL + .2) {
      this.position.x = startX;
      this.horizontalVelocity.x = 0;
    }
    const { x, z } = this.position;
    const displacement = Math.hypot(x - startX, z - startZ);
    const actual = Math.min(this.speed, displacement / Math.max(.0001, dt));
    this.locomotionSpeed = THREE.MathUtils.damp(this.locomotionSpeed, actual, 24, dt);
    const isMoving = this.speed > .18 && this.locomotionSpeed > .12;
    const depth = riverDepth(x, z);
    const previous = this.waterState;
    const inLava = !flying && lavaShore(x, z) < 0 && depth > 0.1 && this.position.y < WATER_LEVEL + 0.1;
    if (inLava) this.burnInLava(vfx);
    const touching = !flying && !inLava && this.velY <= 0 && depth > (previous === 'dry' ? .07 : .04) && this.position.y < WATER_LEVEL + 0.12;
    const impactSpeed = -this.velY;
    this.waterEntryLift = Math.max(0, this.waterEntryLift - dt * 4.2);
    this.waterState = !touching ? 'dry' : depth > (previous === 'swim' ? 0.87 : 1.02) ? 'swim' : 'wade';
    const swimming = this.waterState === 'swim';
    if (swimming && previous !== 'swim') {
      this.waterEntryLift = THREE.MathUtils.clamp(this.position.y - WATER_LEVEL + this.hero.floats, 0, .95);
      this.cancelAttack();
      this.dashTimer = 0;
      this.bufferedCommand = null;
      this.landingTimer = 0;
    }
    this.weaponSocket.visible = !swimming && !this.thrown;
    this.bowSocket.visible = !swimming;
    const groundY = swimming ? WATER_LEVEL - this.hero.floats + 0.035 * Math.sin(this.animTime * 4.5) : getGroundHeight(x, z);
    if (swimming) {
      this.gliding = false;
      this.gliderMesh.visible = false;
      this.velY = 0;
      this.position.y = groundY;
    }
    const wasGrounded = this.grounded;
    if (!flying && !inLava) this.grounded = false;
    if (flying || inLava) this.velY = 0;
    else if (this.gliding) {
      this.velY = Math.max(-2.2, this.velY - 4.5 * dt);
    } else {
      this.velY -= 21 * dt;
    }
    this.position.y += this.velY * dt;
    // Follow small downhill steps without restarting the landing animation.
    const followSlope = !flying && !inLava && wasGrounded && this.velY <= 0 && this.position.y - groundY <= 0.25;
    if (!flying && !inLava && (this.position.y <= groundY || followSlope)) {
      this.position.y = groundY;
      this.velY = 0;
      this.grounded = true;
      this.gliding = false;
      if (!touching && !wasGrounded && this.hurtTimer <= 0 && this.actionKind === 'none') {
        if (impactSpeed > 2) sound.playLand(impactSpeed);
        this.landingTimer = 0.18;
        this.playClip('land', 0.05, (this.actions.land?.getClip().duration ?? 0.24) / 0.24, true);
      }
    }

    if (touching && previous === 'dry') {
      const plunge = swimming || impactSpeed > 3;
      vfx.spawnWaterRipple(new THREE.Vector3(x, WATER_LEVEL, z), plunge);
      sound.playWater(plunge ? 'plunge' : 'slosh');
    } else if (!touching && previous !== 'dry') {
      sound.playWater('slosh');
    }

    this.gliderMesh.visible = this.gliding;
    if (this.gliding) this.gliderMesh.rotation.x = 0.08 * Math.sin(this.animTime * 4);
    this.group.rotation.y = this.facingYaw;

    // Combat execution
    if (this.actionKind !== 'none') {
      this.actionTimer += dt;
      const progress = Math.min(1, this.actionTimer / this.actionDuration);
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));

      const spec = this.hero.attacks[this.actionKind];
      // The leading air rush peaks at the damage marker, not after it.
      const sweepAt = spec.duration * spec.contact - .1;
      if (!this.bow && (this.actionKind.startsWith('combo') || this.actionKind === 'skillE') &&
          this.actionTimer - dt < sweepAt && this.actionTimer >= sweepAt) {
        sound.playSlash(this.actionKind === 'combo3' ? .85 : 1.1);
      }
      if (this.actionKind === 'ultimate') {
        const tick = HERO_ULTIMATE.ticks[this.ultimateTick];
        if (tick !== undefined && progress >= tick) {
          this.ultimateTick++;
          if (this.bow) sound.playArrowHit();
          else if (this.hero.arms === 'axe') sound.playUltimateImpact(0.3);
          else sound.playElectroCharged();
          emittedHit = {
            kind: 'ultimate', origin: this.ultimateCenter.clone(), forward: fwd, range: spec.range, arcCos: -1,
            damage: HERO_ULTIMATE.tickDamage, element: this.bow ? 'nature' : this.hero.arms === 'axe' ? 'physical' : 'electro', pinning: true,
          };
        }
        // Swing down so that the hero's own blade lands together with the falling one.
        const swing = ATTACKS.combo3;
        if (this.currentClipKey === 'cast' && this.actionTimer >= spec.duration * spec.contact - swing.duration * swing.contact) {
          this.playClip('combo3', 0.12, (this.actions.combo3?.getClip().duration ?? swing.duration) / swing.duration, true);
        }
      }
      if (this.bow && this.actionKind === 'ultimate' && progress >= spec.draw![1] && this.bow.drawn) {
        sound.playBow(1.4);
        this.bow.release();
      }
      if (!this.hitTriggered && progress >= spec.contact && this.bow && this.actionKind !== 'ultimate') {
        this.hitTriggered = true;
        this.shoot(vfx);
      }
      if (spec.ticks && this.spinTick < spec.ticks.length && progress >= spec.ticks[this.spinTick]) {
        this.spinTick++;
        sound.playSlash(0.8);
        vfx.spawnSlashArc(this.position, this.facingYaw + this.spinTick * 2, 0, this.hero.trail, spec.range + 0.2, 0.26);
        emittedHit = {
          kind: this.actionKind, origin: this.position.clone(), forward: fwd, range: spec.range, arcCos: -1,
          damage: Math.round(spec.damage * 0.6), element: 'physical', light: true,
        };
      }
      if (this.heavy && !this.hitTriggered && progress >= spec.contact) {
        this.hitTriggered = true;
        emittedHit = this.heavyBlow(vfx, fwd);
      }
      if (!this.hitTriggered && progress >= spec.contact) {
        this.hitTriggered = true;
        if (this.bow) {
          sound.playBloom();
          this.heal(700, vfx);
        }
        if (this.actionKind === 'shuriken') sound.playShuriken();
        else if (this.actionKind === 'burstQ') sound.playBurst();
        else if (this.actionKind === 'ultimate') {
          sound.playUltimateImpact(1);
          if (this.bow) sound.playWorldtree();
          else sound.playThunder(1);
        }
        if (this.actionKind === 'combo1') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.14, 0x38bdf8, 1.8, 0.22, false);
          emittedHit = {
            kind: 'combo1',
            origin: this.position.clone(),
            forward: fwd,
            range: ATTACKS.combo1.range,
            arcCos: spec.arc,
            damage: spec.damage,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo2') {
          vfx.spawnSlashArc(this.position, this.facingYaw, -0.24, 0x67e8f9, 1.9, 0.22, true);
          emittedHit = {
            kind: 'combo2',
            origin: this.position.clone(),
            forward: fwd,
            range: ATTACKS.combo2.range,
            arcCos: spec.arc,
            damage: spec.damage,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo3') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.05, 0x22d3ee, 2.2, 0.28, false);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.5), 0x67e8f9, 10, 5);
          emittedHit = {
            kind: 'combo3',
            origin: this.position.clone(),
            forward: fwd,
            range: ATTACKS.combo3.range,
            arcCos: spec.arc,
            damage: spec.damage,
            element: 'physical',
          };
        } else if (this.actionKind === 'shuriken' && this.pendingShurikenCallback) {
          vfx.spawnShuriken(
            this.projectileOrigin().addScaledVector(fwd, 0.12),
            fwd,
            this.shurikenTemplate,
            spec.damage,
            this.pendingShurikenCallback
          );
        } else if (this.actionKind === 'skillE') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.08, 0xc084fc, 4.3, 0.34, false);
          vfx.spawnShockwaveRing(this.position.clone().addScaledVector(fwd, 1.4), 0xa855f7, 4.5, 0.35);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.6), 0xd8b4fe, 14, 6.5);
          if (this.pendingShurikenCallback) {
            for (const ang of [-0.26, 0, 0.26]) {
              const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
              vfx.spawnShuriken(
                this.projectileOrigin().addScaledVector(dir, 0.12),
                dir,
                this.shurikenTemplate,
                320,
                this.pendingShurikenCallback
              );
            }
          }
          emittedHit = {
            kind: 'skillE',
            origin: this.position.clone(),
            forward: fwd,
            range: ATTACKS.skillE.range,
            arcCos: -0.5,
            damage: spec.damage,
            element: 'electro',
          };
        } else if (this.actionKind === 'ultimate') {
          emittedHit = {
            kind: 'ultimate', origin: this.ultimateCenter.clone(), forward: fwd, range: spec.range, arcCos: -1,
            damage: spec.damage, element: this.bow ? 'nature' : 'electro',
          };
        } else if (this.actionKind === 'burstQ') {
          vfx.spawnShockwaveRing(this.position, 0x38bdf8, 8.0, 0.54);
          vfx.spawnShockwaveRing(this.position, 0xc084fc, 6.0, 0.44);
          vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 1, 0)), 0x67e8f9, 22, 8);
          emittedHit = {
            kind: 'burstQ',
            origin: this.position.clone(),
            forward: fwd,
            range: ATTACKS.burstQ.range,
            arcCos: -1.0,
            damage: spec.damage,
            element: 'electro',
          };
        }
      }

      if (this.actionTimer >= this.actionDuration) {
        if (this.queuedCombo) {
          if (this.comboTarget) this.faceToward(this.comboTarget);
          this.aim = this.comboTarget;
          this.startComboAttack();
        } else {
          this.cancelAttack();
        }
      }
    }

    // Drive real retargeted AnimationMixer
    if (this.mixer && this.vrm) {
      if (this.actionKind === 'none' && this.dashTimer <= 0 && this.hurtTimer <= 0 && this.landingTimer <= 0) {
        if (swimming) {
          if (isMoving) this.playClip('swim', .26, .66 + .34 * this.locomotionSpeed / 2.35);
          else this.playClip('tread', .32);
        }
        else if (this.gliding) this.playClip('glide', 0.16);
        else if (!this.grounded) this.playClip(this.velY > 0 ? 'jump' : 'fall', 0.12);
        else if (isMoving) {
          const speed = this.locomotionSpeed;
          const key = this.waterState === 'wade' || speed < 2.4 ? 'walk' : 'run';
          this.playClip(key, previous === 'swim' ? .23 : .14, speed / (key === 'walk' ? 1.8 : 4.3));
        } else this.playClip('idle', 0.18);
      }
      const action = this.currentClipKey && this.actions[this.currentClipKey];
      const before = action ? action.time / action.getClip().duration : 0;
      this.mixer.update(dt);
      const chest = this.vrm.humanoid.getNormalizedBoneNode('chest');
      if (chest && this.actionKind === 'none' && this.grounded && this.hurtTimer <= 0) {
        this.leanedChest = chest;
        this.chestBase.copy(chest.quaternion);
        chest.rotateZ(this.turnLean);
      }
      this.updateBow(dt);
      if (action) this.onContact(before, action.time / action.getClip().duration, actual, vfx);
      // Float while the storm gathers, and come down with the blade.
      const spec = this.hero.attacks.ultimate;
      const leaping = (this.bow !== null || this.hero.arms === 'hammer') && this.actionKind === 'skillE' && this.actionTimer < this.actionDuration * (this.bow ? 0.55 : 0.36);
      // The dwarf keeps his boots on the ground.
      const floating = leaping || (this.hero.arms !== 'axe' && this.actionKind === 'ultimate' && this.actionTimer < spec.duration * spec.contact - 0.16);
      const body = this.vrm.scene;
      body.position.y = THREE.MathUtils.damp(body.position.y, floating ? 1.1 : 0, leaping ? 6 : floating ? 4 : this.bow && this.actionKind === 'skillE' ? 9 : 22, dt);
      if (this.waterEntryLift > 0) body.position.y = this.waterEntryLift;
      else if (body.position.y < 0.002) body.position.y = 0;
      if (!swimming && body.position.y === 0) this.groundFeet();
      this.costume?.update(dt);
      this.vrm.update(dt);
    } else {
      this.animateFallback(isMoving);
      if (swimming) this.fbBody.rotation.x = isMoving ? 1.18 : .16;
      const before = this.contactClock;
      this.contactClock = (before + dt * (swimming ? .78 : actual / 3.8)) % 1;
      this.onContact(before, this.contactClock, actual, vfx);
    }

    // Rain and blessings strike on their own clock, one per frame.
    return emittedHit ?? this.delayedHits.shift() ?? null;
  }

  /** Clip phases measured on the bundled rig. Catch crossings even at a low FPS. */
  private onContact(before: number, after: number, speed: number, vfx: VfxSystem) {
    if (!this.grounded || this.hurtTimer > 0 || this.actionKind !== 'none' || this.dashTimer > 0) return;
    const key = this.currentClipKey;
    const swim = this.waterState === 'swim';
    const tread = key === 'tread' || (!this.vrm && swim && speed < .18);
    if (!tread && speed < .18) return;
    if (this.vrm && key !== 'walk' && key !== 'run' && key !== 'swim' && key !== 'tread') return;
    const crossed = (f: number) => before > after ? f > before || f <= after : f > before && f <= after;
    const phase = tread ? .24 : swim ? .92 : key === 'walk' ? .02 : .065;
    const side = crossed(phase) ? 1 : crossed((phase + .5) % 1) ? -1 : 0;
    if (!side) return;
    const { x, z } = this.position;
    if (this.waterState !== 'dry') {
      const at = this.position.clone();
      const bone = swim ? (side === 1 ? 'leftHand' : 'rightHand') : (side === 1 ? 'leftFoot' : 'rightFoot');
      this.vrm?.humanoid.getNormalizedBoneNode(bone)?.getWorldPosition(at);
      at.y = WATER_LEVEL;
      vfx.spawnWaterRipple(at, false, tread ? .34 : swim ? .98 : .63);
      if (swim) sound.playWater(tread ? 'slosh' : 'stroke', -side);
      else sound.playStep('wade', speed, -side);
      return;
    }
    const map = getActiveMap();
    const deck = getBridgeDeckHeight(x,z) !== null;
    const paved = deck || map === 'inferno' || inTown(x,z) || (map === 'enkanomiya' && isEnkanomiyaPaved(x,z))
      || (map === 'wisteria' && isSanctuaryPaved(x,z));
    sound.playStep(deck && map === 'wisteria' ? 'wood' : paved ? 'stone' : 'grass', speed, -side);
  }

  /** Root-height correction keeps in-place clips grounded on different VRM proportions. */
  private groundFeet(): void {
    if (!this.vrm || !this.grounded || this.isDefeated || this.gliding || this.dashTimer > 0) return;
    const hips = this.vrm.humanoid.getNormalizedBoneNode('hips');
    const left = this.vrm.humanoid.getNormalizedBoneNode('leftFoot');
    const right = this.vrm.humanoid.getNormalizedBoneNode('rightFoot');
    if (!hips || !left || !right) return;
    this.group.updateMatrixWorld(true);
    const lowest = Math.min(left.getWorldPosition(new THREE.Vector3()).y, right.getWorldPosition(new THREE.Vector3()).y);
    hips.position.y += THREE.MathUtils.clamp(this.position.y + this.footRestHeight - lowest, -0.6, 0.15);
    if (this.stage || this.dueling || this.waterState !== 'dry' || this.actionKind !== 'none' || this.hurtTimer>0) return;
    this.footing.plant(this.vrm,'left',this.position.y,this.footRestHeight,this.facingYaw);
    this.footing.plant(this.vrm,'right',this.position.y,this.footRestHeight,this.facingYaw);
  }

  private animateFallback(isMoving: boolean): void {
    const t = this.animTime;
    if (isMoving) {
      const swing = Math.sin(t * 11);
      this.fbBody.rotation.set(0.15, 0, 0);
      this.fbLeftLeg.rotation.x = swing * 0.7;
      this.fbRightLeg.rotation.x = -swing * 0.7;
      this.fbLeftArm.rotation.x = -swing * 0.6;
      this.fbRightArm.rotation.x = swing * 0.5;
    } else {
      this.fbBody.rotation.set(0, 0, 0);
      this.fbLeftLeg.rotation.x = 0;
      this.fbRightLeg.rotation.x = 0;
      this.fbLeftArm.rotation.x = 0;
      this.fbRightArm.rotation.x = -0.25;
    }
  }
}
