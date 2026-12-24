import * as THREE from 'three';
import { VRM } from '@pixiv/three-vrm';
import { LoadedGameAssets } from './assets';
import { RetargetedVrmClips } from './retarget';
import { buildCharacterClips, buildKnightReactions, LOOPING_MOTIONS, MotionKey } from './characterMotions';
import { EnemyNavigation, bodyRadius, dryFooting } from './navigation';
import type { Obstacle } from './world';
type EnemyMotion = MotionKey | keyof RetargetedVrmClips;
import { createToonMaterial } from './toon';
import { getActiveMap, getBridgeDeckHeight, getGroundHeight, INFERNO, lavaExit, lavaShore, riverDepth, WATER_LEVEL, ISLAND_RADIUS } from './world';
import { ActiveHitEvent, PlayerController } from './player';
import { VfxSystem } from './vfx';
import { buildSlime, buildWarden, Slime } from './minions';
import { sound } from './audio';
import { Briar } from './archery';
import type { ProjectileHit } from './archery';
import { castUltimate, Effect, Stage, UltimateId, ULTIMATES } from './ultimates';
import { Costume, dressVillain, VILLAINS, VillainDef, villainForWave, VillainId } from './villains';

const eliteMoves = {
  charge:   { windup: 0.85, active: 0.52, speed: 13, recovery: 1.0, radius: 1.55, damage: 423 },
  hammer:   { windup: 0.76, active: 0.26, speed: 2, recovery: 1.15, radius: 3.1, damage: 405 },
  scythe:   { windup: 0.47, active: 0.22, speed: 4, recovery: 0.72, radius: 3.1, damage: 315 },
  slam:     { windup: 0.9, active: 0.42, speed: 4, recovery: 1.1, radius: 4.1, damage: 477 },
  crescent: { windup: 0.78, active: 0.2, speed: 0, recovery: 0.68, radius: 1, damage: 279 },
  rush:     { windup: 0.68, active: 0.5, speed: 14, recovery: 0.4, radius: 1.6, damage: 261 },
  // Villain signatures
  eruption: { windup: 0.7, active: 0.25, speed: 0, recovery: 1.0, radius: 2.1, damage: 342 },
  volley:   { windup: 0.85, active: 0.2, speed: 0, recovery: 0.85, radius: 1, damage: 225 },
  blink:    { windup: 0.6, active: 0.05, speed: 0, recovery: 0.4, radius: 2.4, damage: 0 },
} as const;
/** Angles of the projectiles in a volley, in radians. */
const VOLLEY = [-0.5, -0.25, 0, 0.25, 0.5];
const ERUPTION_FUSE = 1.0;
/** Seconds between a villain's ultimates. */
const ULTIMATE_COOLDOWN = 16;
/** Share of damage that gets through while casting. The hero's own ultimate ignores it. */
const ULTIMATE_GUARD = 0.35;
type EliteMove = keyof typeof eliteMoves;

export type EnemyType = 'slime' | 'hammer' | 'boss';

export interface Enemy {
  id: number;
  type: EnemyType;
  name: string;
  homePos: THREE.Vector3;
  group: THREE.Group;
  visualRoot: THREE.Object3D;
  position: THREE.Vector3;
  hp: number;
  maxHp: number;
  radius: number;
  aura: 'hydro' | 'pyro' | 'none';
  hitFlash: number;
  hopPhase: number;
  /** Facing follows the combat lane. Travel and the visible rig have inertia. */
  gait?: { speed: number; yaw: number; lean: number; bank: number; x: number; z: number };
  followThrough?: number;

  // Distinct combat state machine per enemy type
  state: 'idle' | 'chase' | 'windup' | 'lunge' | 'recover' | 'stagger' | 'ultimate';
  staggerTimer?: number;
  poise?: number;
  knockVelocity?: THREE.Vector3;
  /** Seconds left held in place by vines. */
  rootTimer?: number;
  /** Seconds until nature can make this slime bloom again. */
  bloomTimer?: number;
  deathTimer?: number;
  attackHit?: boolean;
  stateTimer: number;
  attackCooldown: number;
  lungeDir: THREE.Vector3;
  phase2Triggered?: boolean;
  move?: EliteMove;
  attackCount?: number;
  lane?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** One warning lane per volley projectile. */
  fan?: THREE.Group;
  villain?: VillainDef;
  ultimateId: UltimateId;
  /** The ultimate being cast right now. */
  ultimate?: Effect;
  /** Seconds until the next ultimate. Bosses count down only once awakened; the others cast once. */
  ultimateTimer: number;
  costume?: Costume;

  telegraphRing?: THREE.Mesh;
  slime?: Slime;
  vrm?: VRM;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<EnemyMotion, THREE.AnimationAction>>;
  currentClip?: EnemyMotion;

  hpBarEl: HTMLDivElement;
  hpFillEl: HTMLDivElement;
  auraBadgeEl: HTMLDivElement;
  dead: boolean;
}

/** Marked ground that erupts when its fuse runs out. */
interface Hazard {
  owner: Enemy;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  rim: THREE.Mesh;
  fuse: number;
}

export class EnemyManager {
  enemies: Enemy[] = [];
  defeatedCount = 0;
  onDefeated?: (type: EnemyType) => void;
  waveNumber = 1;

  private scene: THREE.Scene;
  private uiLayer: HTMLElement;
  private assets: LoadedGameAssets;
  private nextId = 1;
  private projVec = new THREE.Vector3();
  private waveCooldown = 0;
  private waveClearedTriggered = false;
  private animTime = 0;
  private onWaveCleared?: (clearedWave: number) => void;
  private onBossSlamShake?: () => void;
  private hazards: Hazard[] = [];
  private firstVillain?: VillainId;
  private navigation: EnemyNavigation;
  /** Announces a villain's ultimate. */
  onUltimate?: (id: UltimateId) => void;
  onShake?: (strength: number) => void;

  constructor(
    scene: THREE.Scene,
    uiLayer: HTMLElement,
    assets: LoadedGameAssets,
    onWaveCleared?: (clearedWave: number) => void,
    onBossSlamShake?: () => void,
    firstVillain?: VillainId,
    private obstacles: Obstacle[] = []
  ) {
    this.scene = scene;
    this.uiLayer = uiLayer;
    this.assets = assets;
    this.onWaveCleared = onWaveCleared;
    this.onBossSlamShake = onBossSlamShake;
    this.navigation = new EnemyNavigation(obstacles);
    this.firstVillain = firstVillain;
    this.spawnWave(1);
  }

  private spawnWave(wave: number): void {
    if (getActiveMap() === 'windhaven') {
      // Camp 1: Bridge crossing patrol
      this.spawnSlime(-2.4, 4.5);
      this.spawnSlime(2.4, 5.2);
      this.spawnHammerBrute(1.65, 1.5);

      // Camp 2: Market and cathedral court
      this.spawnHammerBrute(1.5, -48);
      if (wave >= 2) this.spawnSlime(5.5, -51);
      if (wave >= 3) this.spawnHammerBrute(6.5, -77);
      this.spawnUltimateBoss(0, -78, wave);
      return;
    }
    if (getActiveMap() === 'inferno') {
      // Field of Chains
      this.spawnSlime(-4.5, -11);
      this.spawnSlime(4.8, -12);
      this.spawnHammerBrute(-1.5, -17);
      this.spawnHammerBrute(4.5, -23);
      if (wave >= 2) this.spawnSlime(-5.5, -22);
      // Throne of Embers
      if (wave >= 3) this.spawnHammerBrute(-6, INFERNO.throneZ + 5);
      this.spawnUltimateBoss(0, INFERNO.throneZ, wave);
      return;
    }
    if (getActiveMap() === 'enkanomiya') {
      // Camp 1: The Narrows / Bridge of Helios south approach (dry ground, flanking sightline)
      this.spawnSlime(-3.8, 7.8);
      this.spawnSlime(3.8, 8.4);
      this.spawnHammerBrute(-2.4, 8.8);

      // Camp 2: The Serpent's Heart ritual dais (z = -24)
      this.spawnHammerBrute(-5.8, -19.5);
      if (wave >= 2) this.spawnSlime(5.8, -19.5);
      if (wave >= 3) this.spawnHammerBrute(6.2, -27.5);
      this.spawnUltimateBoss(0, -24.0, wave);
      return;
    }
    // Camp 1: Bridge Crossing Patrol (z = 2..6)
    this.spawnSlime(-3.5, 4.5);
    this.spawnSlime(3.5, 5.2);
    this.spawnHammerBrute(0.5, 1.5);

    // Camp 2: Ancient Ruins Courtyard (z = -18..-22)
    this.spawnHammerBrute(-5.5, -16.5);
    if (wave >= 2) this.spawnSlime(5.5, -16.5);
    if (wave >= 3) this.spawnHammerBrute(6.5, -22.5);
    this.spawnUltimateBoss(0, -21.0, wave);
  }

  findNextLockTarget(fromPos: THREE.Vector3, currentId: number | null): Enemy | null {
    const alive = this.enemies.filter((e) => !e.dead);
    if (alive.length === 0) return null;
    alive.sort((a, b) => a.position.distanceToSquared(fromPos) - b.position.distanceToSquared(fromPos));
    if (currentId === null) return alive[0];
    const idx = alive.findIndex((e) => e.id === currentId);
    if (idx === -1) return alive[0];
    if (alive.length === 1) return null;
    return alive[(idx + 1) % alive.length];
  }

  getEnemyById(id: number | null): Enemy | null {
    if (id === null) return null;
    return this.enemies.find((e) => !e.dead && e.id === id) ?? null;
  }

  getNearestObjective(fromPos: THREE.Vector3): { label: string; distance: number } | null {
    const alive = this.enemies.filter((e) => !e.dead);
    if (alive.length === 0) return null;
    alive.sort((a, b) => a.position.distanceToSquared(fromPos) - b.position.distanceToSquared(fromPos));
    const nearest = alive[0];
    const dist = Math.round(nearest.position.distanceTo(fromPos));
    const label =
      nearest.type === 'boss'
        ? `Defeat ${nearest.name}`
        : nearest.type === 'hammer'
        ? `Defeat the ${nearest.name}`
        : 'Clear Slime Camp';
    return { label, distance: dist };
  }

  get villainCasting(): boolean {
    return this.enemies.some((e) => e.type === 'boss' && !!e.ultimate);
  }

  resolveCollisions(player: PlayerController, obstacles: Obstacle[]): void {
    if (this.obstacles !== obstacles) {
      this.obstacles = obstacles;
      this.navigation = new EnemyNavigation(obstacles);
    }
    const alive = this.enemies.filter(e => !e.dead);
    const separate = (a: THREE.Vector3, b: THREE.Vector3, radius: number, share: number) => {
      let dx = a.x - b.x, dz = a.z - b.z;
      let dist = Math.hypot(dx, dz);
      if (dist >= radius) return;
      if (dist < 0.001) { dx = 1; dz = 0; dist = 1; }
      const overlap = radius - Math.hypot(a.x - b.x, a.z - b.z);
      a.x += dx / dist * overlap * share;
      a.z += dz / dist * overlap * share;
      b.x -= dx / dist * overlap * (1 - share);
      b.z -= dz / dist * overlap * (1 - share);
    };
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i];
      if (Math.abs(e.position.y - player.position.y) < 1.8) separate(e.position, player.position, e.radius + 0.4, 0.65);
      for (let j = i + 1; j < alive.length; j++) separate(e.position, alive[j].position, (e.radius + alive[j].radius) * 0.85, 0.5);
      // A correction against one wall can overlap its neighbour in a corner.
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const o of obstacles) {
          const limit = bodyRadius(e) + o.radius;
          const dx = e.position.x - o.x, dz = e.position.z - o.z;
          if (dx*dx + dz*dz >= limit*limit) continue;
          const distance = Math.hypot(dx,dz);
          e.position.x = o.x + (distance ? dx/distance : 1) * (limit + .001);
          e.position.z = o.z + (distance ? dz/distance : 0) * (limit + .001);
          moved = true;
        }
        if (!moved) break;
      }
      // A neighbour can push a pursuing enemy off a bridge after its AI step.
      if (e.gait && !dryFooting(e.position.x, e.position.z) && dryFooting(e.gait.x, e.gait.z)) {
        e.position.x = e.gait.x;
        e.position.z = e.gait.z;
      }
      // Only slimes can stand the lava.
      if (e.type !== 'slime' && lavaShore(e.position.x, e.position.z) < 0 && getBridgeDeckHeight(e.position.x, e.position.z) === null) {
        const exit = lavaExit(e.position.x, e.position.z, 0.1);
        e.position.set(exit.x, e.position.y, exit.z);
      }
      if (e.type === 'slime' && riverDepth(e.position.x, e.position.z) > 0.2) {
        e.position.y = WATER_LEVEL - 0.18 + 0.09 * Math.sin(e.hopPhase);
      } else if (e.type !== 'slime') e.position.y = getGroundHeight(e.position.x, e.position.z);
    }
  }

  private createEnemyUi(enemy: Enemy): void {
    const bar = document.createElement('div');
    bar.className = 'enemy-hp-wrap';
    const fill = document.createElement('div');
    fill.className = 'enemy-hp-fill';
    fill.style.width = '100%';
    bar.appendChild(fill);

    const badge = document.createElement('div');
    badge.className = 'enemy-aura-badge';

    this.uiLayer.appendChild(bar);
    this.uiLayer.appendChild(badge);
    enemy.hpBarEl = bar;
    enemy.hpFillEl = fill;
    enemy.auraBadgeEl = badge;
  }

  spawnSlime(x: number, z: number): void {
    const group = new THREE.Group();
    const gy = getGroundHeight(x, z);
    group.position.set(x, gy, z);

    const visualRoot = new THREE.Group();
    group.add(visualRoot);

    const fiery = getActiveMap() === 'inferno';
    const slime = buildSlime(fiery ? 'magma' : 'hydro');
    visualRoot.add(slime.object);

    const teleRing = this.createTelegraphRing(1.1, 1.35, fiery ? 0xff7a22 : 0x38bdf8);
    group.add(teleRing);

    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'slime',
      name: fiery ? 'Magma Slime' : 'Hydro Slime',
      ultimateId: fiery ? 'magmaSlime' : 'slime',
      ultimateTimer: 0,
      homePos: new THREE.Vector3(x, gy, z),
      group,
      visualRoot,
      position: group.position,
      hp: 900,
      maxHp: 900,
      radius: 0.85,
      aura: fiery ? 'pyro' : 'hydro',
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 1.4,
      lungeDir: new THREE.Vector3(0, 0, 1),
      telegraphRing: teleRing,
      slime,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  spawnHammerBrute(x: number, z: number): void {
    const fiery = getActiveMap() === 'inferno';
    const group = new THREE.Group();
    const gy = getGroundHeight(x, z);
    group.position.set(x, gy, z);

    const visualRoot = new THREE.Group();
    group.add(visualRoot);

    let mixer: THREE.AnimationMixer | undefined;
    let actions: Partial<Record<EnemyMotion, THREE.AnimationAction>> | undefined;

    if (this.assets.animSource && this.assets.animSource.clips.length > 0) {
      const knight = buildWarden(this.assets.animSource.root, fiery ? 'infernal' : 'gate');
      visualRoot.add(knight);

      mixer = new THREE.AnimationMixer(knight);
      actions = {};
      const findClip = (suffix: string) =>
        this.assets.animSource!.clips.find((c) => c.name.endsWith(suffix)) ??
        this.assets.animSource!.clips[0];
      const map: Partial<Record<EnemyMotion, string>> = {
        idle: 'Idle_swordRight',
        walk: 'Walking',
        run: 'Run_swordRight',
        jump: 'Jump',
        roll: 'Roll_sword',
        slash: 'Run_swordAttack',
        jumpSlash: 'swordAttackJump',
      };
      (Object.keys(map) as (EnemyMotion)[]).forEach((key) => {
        const act = mixer!.clipAction(findClip(map[key]!));
        if (!LOOPING_MOTIONS.has(key as MotionKey)) {
          act.setLoop(THREE.LoopOnce, 1);
          act.clampWhenFinished = true;
        }
        actions![key] = act;
      });
      const reactions = buildKnightReactions(knight, findClip('Idle_swordRight'));
      for (const [key, clip] of Object.entries(reactions)) {
        const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        actions[key as EnemyMotion] = action;
      }
      actions.idle?.play();
    } else if (this.assets.regularMonsterTemplate) {
      visualRoot.add(this.assets.regularMonsterTemplate.clone());
    } else {
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.7, 2.0, 8),
        createToonMaterial(0x6d28d9)
      );
      mesh.position.y = 1.0;
      visualRoot.add(mesh);
    }

    const teleRing = this.createTelegraphRing(2.4, 2.85, 0xf97316);
    group.add(teleRing);
    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'hammer',
      name: fiery ? 'Infernal Warden' : z < -30 ? 'City Warden' : 'Gate Warden',
      ultimateId: fiery ? 'infernalWarden' : 'warden',
      ultimateTimer: 0,
      homePos: new THREE.Vector3(x, gy, z),
      group,
      visualRoot,
      position: group.position,
      hp: 2500,
      maxHp: 2500,
      radius: 1.05,
      aura: 'none',
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 1.8,
      lungeDir: new THREE.Vector3(0, 0, 1),
      telegraphRing: teleRing,
      mixer,
      actions,
      currentClip: 'idle',
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  spawnUltimateBoss(x: number, z: number, wave: number): void {
    const villainId = villainForWave(wave, this.firstVillain);
    const villain = VILLAINS[villainId];
    let costume: Costume | undefined;
    const group = new THREE.Group();
    const gy = getGroundHeight(x, z);
    group.position.set(x, gy, z);

    const visualRoot = new THREE.Group();
    group.add(visualRoot);

    let vrmRef: VRM | undefined;
    let mixer: THREE.AnimationMixer | undefined;
    let actions: Partial<Record<EnemyMotion, THREE.AnimationAction>> | undefined;

    if (this.assets.ultimateMonsterVrm) {
      vrmRef = this.assets.ultimateMonsterVrm;
      if (vrmRef.humanoid.normalizedHumanBonesRoot.parent !== vrmRef.scene) {
        vrmRef.scene.add(vrmRef.humanoid.normalizedHumanBonesRoot);
      }
      visualRoot.add(vrmRef.scene);
      costume = dressVillain(vrmRef, villainId);

      // Attach Scythe to Boss Right Hand!
      const rightHand = vrmRef.humanoid.getNormalizedBoneNode('rightHand');
      rightHand?.getObjectByName('OverlordScythe')?.removeFromParent();
      if (rightHand && villainId === 'overlord' && this.assets.scytheTemplate) {
        const scythe = this.assets.scytheTemplate.clone();
        scythe.name = 'OverlordScythe';
        scythe.rotation.set(0.14, -0.16, -Math.PI / 2 + 0.12);
        scythe.position.set(-0.05, 0, 0.02);
        rightHand.add(scythe);
      }

      {
        mixer = new THREE.AnimationMixer(vrmRef.humanoid.normalizedHumanBonesRoot);
        actions = {};
        const clips = buildCharacterClips(vrmRef);
        (Object.keys(clips) as MotionKey[]).forEach((key) => {
          const act = mixer!.clipAction(clips[key]);
          if (!LOOPING_MOTIONS.has(key as MotionKey)) {
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
          }
          actions![key] = act;
        });
        actions.idle?.play();
      }
    } else if (this.assets.regularMonsterTemplate) {
      const scaled = this.assets.regularMonsterTemplate.clone();
      scaled.scale.setScalar(1.45);
      visualRoot.add(scaled);
    }

    const auraRing = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.45, 32),
      new THREE.MeshBasicMaterial({
        color: villain.fx === null ? new THREE.Color(1.6, 0.35, 1.4) : new THREE.Color(villain.fx).multiplyScalar(1.5),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.position.y = 0.06;
    group.add(auraRing);

    const teleRing = this.createTelegraphRing(2.8, 3.3, villain.fx ?? 0xf43f5e);
    group.add(teleRing);
    this.scene.add(group);

    const hpScaled = villain.hp * 2 + (wave - 1) * 550;
    const enemy: Enemy = {
      id: this.nextId++,
      type: 'boss',
      name: villain.name,
      villain,
      ultimateId: villainId,
      ultimateTimer: 1.2,
      costume,
      homePos: new THREE.Vector3(x, gy, z),
      group,
      visualRoot,
      position: group.position,
      hp: hpScaled,
      maxHp: hpScaled,
      radius: 1.2,
      aura: 'none',
      hitFlash: 0,
      hopPhase: 0,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 1.6,
      lungeDir: new THREE.Vector3(0, 0, 1),
      phase2Triggered: false,
      attackCount: 0,
      telegraphRing: teleRing,
      vrm: vrmRef,
      mixer,
      actions,
      currentClip: 'idle',
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  private playEnemyClip(e: Enemy, key: EnemyMotion, fade = 0.14, speed = 1, restart = false): void {
    if (!e.mixer || !e.actions) return;
    const next = e.actions[key];
    if (!next) return;
    next.setEffectiveTimeScale(speed);
    if (e.currentClip === key && !restart) {
      return;
    }
    const prev = e.currentClip ? e.actions[e.currentClip] : undefined;
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) next.crossFadeFrom(prev, fade, false);
    e.currentClip = key;
  }

  private createTelegraphRing(inner: number, outer: number, color: number): THREE.Mesh {
    const geo = new THREE.RingGeometry(inner, outer, 28);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.4),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.y = 0.08;
    return ring;
  }

  /** The enemy an archer most likely means: near the middle of the view, then nearest. */
  findAimTarget(from: THREE.Vector3, yaw: number, range = 27, halfAngle = 0.42): Enemy | null {
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.position.x - from.x;
      const dz = enemy.position.z - from.z;
      const dist = Math.hypot(dx, dz);
      const turn = Math.atan2(dx, dz) - yaw;
      const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      // Anything very close counts even at the edge of the view.
      if (dist > range || off > (dist < 4 ? 1.3 : halfAngle)) continue;
      const score = dist + off * 22;
      if (score < bestScore) { best = enemy; bestScore = score; }
    }
    return best;
  }

  /** Hold an enemy in place. Bosses tear free sooner. */
  rootEnemy(enemy: Enemy, seconds: number, vfx: VfxSystem): void {
    if (enemy.dead || enemy.state === 'ultimate') return;
    const time = enemy.type === 'boss' ? seconds * 0.5 : seconds;
    if ((enemy.rootTimer ?? 0) < 0.1) vfx.addEffect((scene) => new Briar(scene, enemy.position, time, enemy.type === 'slime' ? 1 : 1.45));
    enemy.rootTimer = Math.max(enemy.rootTimer ?? 0, time);
  }

  checkProjectileHit(pos: THREE.Vector3, damage: number, vfx: VfxSystem, arrow?: ProjectileHit): boolean {
    for (const enemy of this.enemies) {
      if (enemy.dead || arrow?.struck.has(enemy.id)) continue;
      const dx = enemy.position.x - pos.x;
      const dz = enemy.position.z - pos.z;
      if (pos.y < enemy.position.y - 0.2 || pos.y > enemy.position.y + (enemy.type === 'slime' ? 1.7 : 2.8)) continue;
      if (Math.hypot(dx, dz) <= enemy.radius + 0.55) {
        if (arrow) {
          if (arrow.element === 'nature') sound.playArrowHit(pos);
          arrow.struck.add(enemy.id);
          const dmg = Math.round(damage * (0.94 + Math.random() * 0.14));
          this.damageEnemy(enemy, enemy.state === 'ultimate' ? Math.round(dmg * ULTIMATE_GUARD) : dmg, arrow.element === 'physical' ? 'normal' : arrow.element, vfx);
          if (arrow.root) this.rootEnemy(enemy, arrow.root, vfx);
          // Light arrows only wear down poise, or nothing could ever reach an archer.
          this.flinch(enemy, arrow.direction, arrow.heavy ?? false, arrow.heavy ? 4 : 1, !arrow.heavy);
          this.tryTriggerReaction(enemy, arrow.element, vfx);
          return true;
        }
        this.damageEnemy(enemy, damage, 'electro', vfx);
        this.tryTriggerReaction(enemy, 'electro', vfx);
        return true;
      }
    }
    return false;
  }

  applyPlayerHit(hit: ActiveHitEvent, vfx: VfxSystem): number {
    let hitsLanded = 0;
    const toTarget = new THREE.Vector3();

    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      toTarget.subVectors(enemy.position, hit.origin);
      if (Math.abs(toTarget.y) > (hit.kind === 'ultimate' ? 5 : hit.kind === 'burstQ' ? 3 : 1.5)) continue;
      toTarget.y = 0;
      const dist = toTarget.length();
      if (dist > hit.range + enemy.radius) continue;

      if (dist > 0.01 && hit.arcCos > -0.99) {
        const dir = toTarget.clone().divideScalar(dist);
        if (dir.dot(hit.forward) < hit.arcCos) continue;
      }

      hitsLanded++;
      const dmg = Math.round(hit.damage * (0.94 + Math.random() * 0.14));
      const shielded = enemy.state === 'ultimate' && hit.kind !== 'ultimate';
      this.damageEnemy(enemy, shielded ? Math.round(dmg * ULTIMATE_GUARD) : dmg, hit.element === 'physical' ? 'normal' : hit.element, vfx);
      this.tryTriggerReaction(enemy, hit.element, vfx);
      if (hit.root) this.rootEnemy(enemy, hit.root, vfx);
      const heavy = hit.kind === 'combo3' || hit.kind === 'burstQ' || hit.kind === 'ultimate';
      if (dist > 0.01) this.flinch(enemy, toTarget, heavy && !hit.light, hit.pinning || hit.light ? 0 : heavy ? 6 : 2.5, hit.light);
    }
    return hitsLanded;
  }

  /** Recoil from a hit. `light` hits need to add up before they interrupt anyone. */
  private flinch(enemy: Enemy, direction: THREE.Vector3, heavy: boolean, push: number, light = false): void {
    // Nothing interrupts an ultimate.
    if (enemy.dead || enemy.state === 'ultimate') return;
    enemy.knockVelocity = direction.clone().setY(0).normalize().multiplyScalar(push * (enemy.type === 'boss' ? 0.25 : 1));
    enemy.poise = (enemy.poise ?? 0) + (heavy ? 2 : light ? 0.5 : 1);
    if (enemy.poise < (enemy.type === 'boss' ? 4 : light ? 1 : 0)) return;
    enemy.poise = 0;
    enemy.staggerTimer = heavy ? 0.55 : 0.24;
    enemy.state = 'stagger';
    enemy.attackCooldown = Math.max(enemy.attackCooldown, 0.55);
    this.hideTelegraphs(enemy);
    this.playEnemyClip(enemy, heavy ? 'stagger' : 'hurt', 0.04, 1, true);
  }

  /** Lightning or leaves on a burning slime: it blows up over everyone near it. */
  private ignite(enemy: Enemy, element: 'electro' | 'nature', vfx: VfxSystem): void {
    if ((enemy.bloomTimer ?? 0) > 0) return;
    const electro = element === 'electro';
    enemy.bloomTimer = electro ? 0.6 : 2;
    const at = enemy.position.clone().add(new THREE.Vector3(0, 0.7, 0));
    sound.playUltimateImpact(0.3, at);
    vfx.spawnDamagePopup(at, electro ? 'OVERLOADED!' : 'WILDFIRE!', 'reaction');
    vfx.spawnShockwaveRing(enemy.position, electro ? 0xff6ad0 : 0xff8a2a, 4.5, 0.4);
    vfx.spawnParticles(at, 0xff7a22, 12, 6);
    for (const other of this.enemies) {
      if (other.dead || other.position.distanceTo(enemy.position) >= 4.5) continue;
      this.damageEnemy(other, other === enemy ? 190 : 205, 'fire', vfx);
      if (other !== enemy) this.flinch(other, other.position.clone().sub(enemy.position), false, 3, true);
    }
  }

  /** Caught in a fire geyser. */
  scorch(enemy: Enemy, from: THREE.Vector3, damage: number, vfx: VfxSystem): void {
    this.damageEnemy(enemy, enemy.state === 'ultimate' ? Math.round(damage * ULTIMATE_GUARD) : damage, 'fire', vfx);
    const away = enemy.position.clone().sub(from).setY(0);
    this.flinch(enemy, away.lengthSq() > 0.01 ? away : new THREE.Vector3(0, 0, 1), true, 4);
  }

  private tryTriggerReaction(enemy: Enemy, element: 'physical' | 'electro' | 'nature', vfx: VfxSystem): void {
    if (element === 'physical' || enemy.aura === 'none' || enemy.dead) return;
    if (enemy.aura === 'pyro') {
      this.ignite(enemy, element, vfx);
      return;
    }
    if (element === 'nature') {
      if ((enemy.bloomTimer ?? 0) > 0) return;
      enemy.bloomTimer = 2;
      // Water feeds the forest: the slime blooms and bursts over its neighbours.
      const at = enemy.position.clone().add(new THREE.Vector3(0, 0.7, 0));
      sound.playBloom(at);
      vfx.spawnDamagePopup(at, 'BLOOM!', 'reaction');
      vfx.spawnShockwaveRing(enemy.position, 0x7ee787, 4, 0.4);
      vfx.spawnParticles(at, 0xffb7d5, 12, 5);
      for (const other of this.enemies) {
        if (!other.dead && other.position.distanceTo(enemy.position) < 4) this.damageEnemy(other, other === enemy ? 160 : 190, 'nature', vfx);
      }
      return;
    }
    sound.playElectroCharged(enemy.position);
    vfx.spawnDamagePopup(
      enemy.position.clone().add(new THREE.Vector3(0, 0.7, 0)),
      'ELECTRO-CHARGED!',
      'reaction'
    );
    const bonus = Math.round(240 + Math.random() * 65);
    this.damageEnemy(enemy, bonus, 'electro', vfx);
    vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xd946ef, 12, 6);

    for (const other of this.enemies) {
      if (other.id !== enemy.id && !other.dead && other.position.distanceTo(enemy.position) < 9.0) {
        vfx.spawnLightning(
          enemy.position.clone().add(new THREE.Vector3(0, 0.85, 0)),
          other.position.clone().add(new THREE.Vector3(0, 0.85, 0))
        );
        this.damageEnemy(other, 205, 'electro', vfx);
        break;
      }
    }
  }

  private canHitPlayer(enemy: Enemy, player: PlayerController, range: number, arc = -1): boolean {
    if (player.isDefeated || Math.abs(player.position.y - enemy.position.y) > 1.8) return false;
    const delta = player.position.clone().sub(enemy.position);
    delta.y = 0;
    if (delta.length() > range || !this.navigation.clear(enemy.position, player.position, .1, false)) return false;
    if (arc <= -1 || delta.lengthSq() < 0.001) return true;
    const forward = new THREE.Vector3(Math.sin(enemy.group.rotation.y), 0, Math.cos(enemy.group.rotation.y));
    return delta.normalize().dot(forward) >= arc;
  }

  private damageEnemy(
    enemy: Enemy,
    amount: number,
    popupKind: 'normal' | 'electro' | 'nature' | 'fire',
    vfx: VfxSystem
  ): void {
    if (enemy.dead) return;
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hitFlash = 0.16;
    sound.playHit(popupKind === 'electro', enemy.position, enemy.type);
    vfx.spawnDamagePopup(enemy.position, `${amount}`, popupKind);
    vfx.spawnParticles(
      enemy.position.clone().add(new THREE.Vector3(0, 0.95, 0)),
      popupKind === 'electro' ? 0xc084fc : popupKind === 'nature' ? 0x8dffab : popupKind === 'fire' ? 0xff7a22 : 0x67e8f9,
      6,
      4.5
    );

    if (enemy.hp <= 0) {
      enemy.dead = true;
      this.defeatedCount++;
      this.onDefeated?.(enemy.type);
      vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), getActiveMap() === 'inferno' ? 0xff7a22 : 0x38bdf8, 18, 7);
      enemy.deathTimer = 0.85;
      enemy.staggerTimer = 0;
      enemy.hpBarEl.style.display = 'none';
      enemy.auraBadgeEl.style.display = 'none';
      this.hideTelegraphs(enemy);
      this.clearHazards(enemy);
      enemy.ultimate?.dispose();
      enemy.ultimate = undefined;
      enemy.visualRoot.position.y = 0;
      if (enemy.actions?.death) this.playEnemyClip(enemy, 'death', 0.06);
      else if (enemy.type === 'hammer' && enemy.mixer && this.assets.animSource) {
        const death = this.assets.animSource.clips.find(c => c.name.endsWith('|Death'));
        if (death) {
          for (const action of Object.values(enemy.actions ?? {})) action?.fadeOut(0.06);
          const action = enemy.mixer.clipAction(death);
          action.reset().setLoop(THREE.LoopOnce, 1).setDuration(0.85).play();
          action.clampWhenFinished = true;
        }
      }
    }
  }

  /** Bosses cast repeatedly once awakened; lesser enemies once, when badly hurt. */
  private wantsUltimate(e: Enemy, dist: number): boolean {
    if (e.ultimate || e.ultimateTimer > 0 || e.state === 'windup' || e.state === 'lunge' || e.state === 'recover') return false;
    if (e.type === 'boss') return !!e.phase2Triggered && dist < 15;
    return e.hp <= e.maxHp * 0.5 && dist < 11;
  }

  private beginUltimate(e: Enemy, stage: Stage): void {
    const def = ULTIMATES[e.ultimateId];
    e.state = 'ultimate';
    e.followThrough = 0;
    e.move = undefined;
    e.staggerTimer = 0;
    e.knockVelocity?.set(0, 0, 0);
    this.hideTelegraphs(e);
    e.ultimate = castUltimate(e.ultimateId, e, stage);
    e.ultimateTimer = Infinity;
    // Reach the raised half of the pose exactly when the ultimate is released.
    const clip = e.type === 'boss' ? 'cast' : 'jumpSlash';
    this.playEnemyClip(e, clip, 0.2, ((e.actions?.[clip]?.getClip().duration ?? 1) * 0.5) / def.release, true);
    if (e.type === 'boss') this.onUltimate?.(e.ultimateId);
    else stage.vfx.spawnDamagePopup(e.position, def.name, 'reaction');
    stage.vfx.spawnShockwaveRing(e.position, def.color, 3, 0.5);
  }

  private endUltimate(e: Enemy): void {
    e.ultimate?.dispose();
    e.ultimate = undefined;
    if (e.type === 'boss') e.ultimateTimer = ULTIMATE_COOLDOWN;
    e.visualRoot.position.y = 0;
    e.visualRoot.scale.setScalar(1);
    e.state = 'recover';
    e.stateTimer = ULTIMATES[e.ultimateId].exhausted;
    e.attackCooldown = 0.5;
    this.playEnemyClip(e, e.type === 'boss' ? 'guard' : 'idle', 0.25);
  }

  private hideTelegraphs(e: Enemy): void {
    if (e.lane) e.lane.visible = false;
    if (e.fan) e.fan.visible = false;
    if (e.telegraphRing) (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  /** Mark the player's position, plus two spots that punish running in a straight line. */
  private spawnEruption(e: Enemy, player: PlayerController): void {
    const spread = Math.random() * Math.PI * 2;
    const spots = e.phase2Triggered ? 5 : 3;
    for (let i = 0; i < spots; i++) {
      const a = spread + (i / (spots - 1)) * Math.PI * 2;
      const r = i === 0 ? 0 : 3.4;
      const x = player.position.x + Math.cos(a) * r;
      const z = player.position.z + Math.sin(a) * r;
      const color = new THREE.Color(e.villain?.fx ?? 0xf43f5e);
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.01, eliteMoves.eruption.radius, 32, 5).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false })
      );
      mesh.position.set(x, getGroundHeight(x, z), z);
      this.drapeOnGround(mesh, 0.1);
      const rim = this.createTelegraphRing(eliteMoves.eruption.radius - 0.12, eliteMoves.eruption.radius, color.getHex());
      (rim.material as THREE.MeshBasicMaterial).opacity = 0.9;
      rim.position.copy(mesh.position);
      this.drapeOnGround(rim, 0.14);
      this.scene.add(mesh, rim);
      // Outer spots go off slightly later than the one under the player.
      this.hazards.push({ owner: e, mesh, rim, fuse: ERUPTION_FUSE + (i ? 0.25 : 0) });
    }
  }

  /** Lift every vertex of a flat marker onto the terrain, so slopes never cut through it. */
  private drapeOnGround(mesh: THREE.Mesh, lift: number): void {
    const pos = mesh.geometry.attributes.position;
    const { x, y, z } = mesh.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, getGroundHeight(x + pos.getX(i), z + pos.getZ(i)) - y + lift);
  }

  private removeHazard(h: Hazard): void {
    for (const mesh of [h.mesh, h.rim]) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }

  private clearHazards(owner: Enemy): void {
    this.hazards = this.hazards.filter((h) => {
      if (h.owner === owner) this.removeHazard(h);
      return h.owner !== owner;
    });
  }

  private updateHazards(dt: number, player: PlayerController, vfx: VfxSystem): void {
    this.hazards = this.hazards.filter((h) => {
      h.fuse -= dt;
      // The disc burns brighter until the fuse runs out.
      h.mesh.material.opacity = THREE.MathUtils.lerp(0.12, 0.7, THREE.MathUtils.clamp(1 - h.fuse / ERUPTION_FUSE, 0, 1));
      if (h.fuse > 0) return true;
      const { radius, damage } = eliteMoves.eruption;
      const at = h.mesh.position;
      const color = h.owner.villain?.fx ?? 0xf43f5e;
      sound.playUltimateImpact(.65, at);
      vfx.spawnShockwaveRing(at, color, radius, 0.4);
      vfx.spawnParticles(at.clone().add(new THREE.Vector3(0, 0.4, 0)), color, 14, 8);
      this.onBossSlamShake?.();
      const gap = Math.hypot(player.position.x - at.x, player.position.z - at.z);
      if (!player.isDefeated && gap <= radius && player.position.y - at.y < 1.6) player.takeDamage(damage, vfx, at);
      this.removeHazard(h);
      return false;
    });
  }

  /** Step through the void and reappear behind the player. */
  private blinkBehind(e: Enemy, player: PlayerController, vfx: VfxSystem): void {
    const color = e.villain?.fx ?? 0xb04dff;
    const chest = new THREE.Vector3(0, 1.2, 0);
    vfx.spawnParticles(e.position.clone().add(chest), color, 18, 6);
    vfx.spawnShockwaveRing(e.position, color, 2.2, 0.35);
    const side = new THREE.Vector3(Math.sin(player.facingYaw), 0, Math.cos(player.facingYaw)).multiplyScalar(-2.3);
    let x = player.position.x + side.x;
    let z = player.position.z + side.z;
    const safe = () => Math.hypot(x,z) <= ISLAND_RADIUS - 3 &&
      this.navigation.clear({x,z}, {x,z}, bodyRadius(e), true);
    if (!safe()) {
      x = player.position.x - side.x;
      z = player.position.z - side.z;
    }
    if (safe()) e.position.set(x, getGroundHeight(x, z), z);
    vfx.spawnParticles(e.position.clone().add(chest), color, 18, 6);
  }

  private beginEliteMove(e: Enemy, move: EliteMove, dir: THREE.Vector3): void {
    const spec = eliteMoves[move];
    e.move = move;
    e.followThrough = 0;
    sound.playRattle(e.position, e.type === 'hammer');
    e.state = 'windup';
    e.stateTimer = spec.windup;
    e.attackHit = false;
    e.lungeDir.copy(dir);
    e.group.rotation.y = Math.atan2(dir.x, dir.z);
    const lane = move === 'rush' || move === 'charge' || move === 'crescent';
    if (lane) {
      if (!e.lane) {
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);
        e.lane = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          color: e.type === 'boss' ? e.villain?.fx ?? 0xc096f2 : 0xe9a659, transparent: true, opacity: 0.46, depthWrite: false,
        }));
        e.group.add(e.lane);
      }
      const len = move === 'crescent' ? 10 : spec.speed * spec.active + spec.radius;
      e.lane.scale.set(move === 'crescent' ? 1.6 : 2.4, 1, len);
      e.lane.position.set(0, 0.11, len / 2);
      e.lane.visible = true;
    } else if (move === 'volley') {
      if (!e.fan) {
        e.fan = new THREE.Group();
        const material = new THREE.MeshBasicMaterial({ color: e.villain?.fx ?? 0xc096f2, transparent: true, opacity: 0.4, depthWrite: false });
        for (const angle of VOLLEY) {
          const strip = new THREE.PlaneGeometry(1.1, 10).rotateX(-Math.PI / 2).translate(0, 0.11, 5.6).rotateY(angle);
          e.fan.add(new THREE.Mesh(strip, material));
        }
        e.group.add(e.fan);
      }
      e.fan.visible = true;
    } else if (e.telegraphRing) {
      e.telegraphRing.scale.setScalar(spec.radius / (e.type === 'hammer' ? 2.85 : 3.3));
      (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.63;
    }
    const clip = e.type === 'hammer' ? (move === 'charge' ? 'idle' : 'jumpSlash')
      : move === 'slam' ? 'combo3' : move === 'rush' || move === 'blink' ? 'guard' : move === 'eruption' ? 'combo3' : 'combo2';
    const impact = move === 'hammer' || move === 'slam' || move === 'scythe';
    const contact = move === 'hammer' ? .5 : move === 'slam' ? .52 : .46;
    const duration = e.actions?.[clip]?.getClip().duration ?? 1;
    // Hold the raised pose through the warning. The clip reaches contact on
    // the same frame as the hit check, then plays out into recovery.
    const rate = impact ? contact * duration / (spec.windup + spec.active) : duration / (spec.windup + spec.active + .4);
    this.playEnemyClip(e, clip, .12, rate, true);
  }

  private updateElite(e: Enemy, player: PlayerController, dist: number, dir: THREE.Vector3, dt: number,
    vfx: VfxSystem, checkProjectile: (pos: THREE.Vector3, dmg: number) => boolean): void {
    const boss = e.type === 'boss';
    const move = e.move;
    if (move && (e.state === 'windup' || e.state === 'lunge')) {
      const spec = eliteMoves[move];
      const remaining = e.stateTimer;
      e.stateTimer -= dt;
      if (e.state === 'windup') {
        if (e.stateTimer > 0) return;
        this.hideTelegraphs(e);
        e.state = 'lunge';
        e.stateTimer = spec.active;
        if (move === 'charge' || move === 'rush') {
          sound.playDash(e.position);
          this.playEnemyClip(e, 'run', .07, 1.76, true);
        }
        if (move === 'blink') sound.playDash(e.position);
        if (move === 'crescent') {
          vfx.spawnEnemyOrb(e.position, e.lungeDir, e.villain?.fx ?? 0xd39aff, spec.damage, checkProjectile, true);
          sound.playSlash(0.78, e.position);
        } else if (move === 'volley') {
          const up = new THREE.Vector3(0, 1, 0);
          for (const angle of VOLLEY) {
            vfx.spawnEnemyOrb(e.position, e.lungeDir.clone().applyAxisAngle(up, angle), e.villain?.fx ?? 0xd39aff, spec.damage, checkProjectile, true);
          }
          sound.playSlash(0.9, e.position);
        } else if (move === 'eruption') {
          vfx.spawnShockwaveRing(e.position, e.villain?.fx ?? 0xbe80dd, 2.6, 0.4);
          this.spawnEruption(e, player);
          this.onBossSlamShake?.();
        } else if (move === 'blink') {
          this.blinkBehind(e, player, vfx);
        }
        return;
      }
      // Integrate only the part of the lunge inside this frame.
      const t0 = 1 - remaining / spec.active;
      const t1 = Math.min(1, 1 - e.stateTimer / spec.active);
      const ease = (t: number) => t*t*(3-2*t);
      e.position.addScaledVector(e.lungeDir, spec.speed * spec.active * (ease(t1) - ease(t0)));
      if (remaining > .12 && e.stateTimer <= .12 && (move === 'scythe' || move === 'hammer' || move === 'slam')) {
        sound.playSlash(move === 'scythe' ? .9 : .66, e.position);
      }
      if (move === 'rush' || move === 'charge') {
        if (!e.attackHit && this.canHitPlayer(e, player, spec.radius, 0)) {
          e.attackHit = true;
          player.takeDamage(spec.damage, vfx, e.position);
        }
      }
      if (e.stateTimer > 0) return;
      if (move === 'hammer' || move === 'slam') {
        sound.playUltimateImpact(boss ? .87 : .73, e.position);
        vfx.spawnShockwaveRing(e.position, boss ? e.villain?.fx ?? 0xbe80dd : 0xd3a064, spec.radius, 0.42);
        if (this.canHitPlayer(e, player, spec.radius)) player.takeDamage(spec.damage, vfx, e.position);
        this.onBossSlamShake?.();
      } else if (move === 'scythe') {
        vfx.spawnSlashArc(e.position, e.group.rotation.y, 0.2, e.villain?.fx ?? 0xcf99ed, spec.radius, 0.22);
        if (this.canHitPlayer(e, player, spec.radius, -0.12)) player.takeDamage(spec.damage, vfx, e.position);
      } else if (move === 'blink') {
        // The follow-up sweep has its own wind-up, so there is time to dodge it.
        const facing = player.position.clone().sub(e.position).setY(0);
        this.beginEliteMove(e, 'scythe', facing.lengthSq() > 0.001 ? facing.normalize() : dir);
        return;
      } else if (move === 'rush' && e.phase2Triggered) {
        this.beginEliteMove(e, 'scythe', dir);
        return;
      }
      e.state = 'recover';
      e.stateTimer = spec.recovery * (boss ? .8 : .86);
      if (move === 'hammer' || move === 'slam' || move === 'scythe') {
        e.followThrough = move === 'hammer' ? .51 : .28;
        const action = e.currentClip && e.actions?.[e.currentClip];
        if (action) {
          const contact = move === 'hammer' ? .5 : move === 'slam' ? .52 : .46;
          const duration = action.getClip().duration;
          const rate = duration * (1-contact) / (e.followThrough+.14);
          action.time = Math.max(0, duration * contact - dt * rate);
          action.setEffectiveTimeScale(rate);
        }
      } else this.playEnemyClip(e, boss ? 'guard' : 'idle', .2);
      return;
    }
    if (e.state === 'recover') {
      e.stateTimer -= dt;
      if (e.followThrough) {
        e.followThrough = Math.max(0, e.followThrough-dt);
        if (!e.followThrough) this.playEnemyClip(e, boss ? 'guard' : 'idle', .22);
      }
      if (e.stateTimer <= 0) { e.state = 'chase'; e.attackCooldown = boss ? .14 : .22; }
      return;
    }
    const attackNumber = e.attackCount ?? 0;
    const inReach = dist <= 3 && this.navigation.clear(e.position, player.position, .12, false);
    const atRange = dist >= 4 && dist < (boss ? 15 : 8) && e.attackCooldown <= 0 &&
      this.navigation.clear(e.position, player.position, bodyRadius(e), true);
    if (e.attackCooldown <= 0 && (inReach || atRange)) {
      const signature = boss ? e.villain?.signature : null;
      // Every third attack (every second one once awakened) is the villain's signature.
      // Alternate the normal signature with a second pattern as each elite ramps up.
      const special = signature && attackNumber % (e.phase2Triggered ? 2 : 3) === 1;
      const secondary: EliteMove = signature === 'volley' ? 'eruption'
        : signature === 'blink' ? 'volley' : signature === 'eruption' ? 'rush'
        : boss ? 'volley' : 'eruption';
      const useSecondary = attackNumber % 4 === 2;
      const next: EliteMove = useSecondary ? secondary : special ? signature : inReach ? (boss ? (attackNumber % 3 === 2 ? 'slam' : 'scythe') : 'hammer')
        : boss ? (e.phase2Triggered && attackNumber % 2 === 0 ? 'rush' : 'crescent') : 'charge';
      e.attackCount = attackNumber + 1;
      this.beginEliteMove(e, next, dir);
      return;
    }

    const gait = e.gait!;
    const map = getActiveMap();
    const range = map === 'windhaven' ? (boss ? 27 : 21) : map === 'enkanomiya' ? 37 : map === 'inferno' ? 32 : 31;
    const pursuing = dist < range && !inReach && (e.rootTimer ?? 0) <= 0;
    const target = pursuing ? this.navigation.steer(e, player.position, this.animTime) : player.position;
    const detour = target !== player.position;
    if (detour) dir.set(target.x - e.position.x, 0, target.z - e.position.z).normalize();
    const desired = Math.atan2(dir.x,dir.z);
    const delta = desired-e.group.rotation.y;
    const turn = Math.atan2(Math.sin(delta),Math.cos(delta));
    const limit = (boss ? 5.85 : 4.65)*dt;
    e.group.rotation.y += THREE.MathUtils.clamp(turn,-limit,limit);
    const maxSpeed = boss ? (e.villain?.speed ?? 3.6) * 1.18 : 3.45;
    const pace = pursuing && target !== e.position ? maxSpeed * Math.max(0, Math.cos(turn)) *
      (detour ? 1 : THREE.MathUtils.smoothstep(dist, 2.1, 4.2)) : 0;
    const change = (pace < gait.speed ? 13 : boss ? 9.4 : 6.8) * dt;
    gait.speed += THREE.MathUtils.clamp(pace - gait.speed,-change,change);
    if ((e.rootTimer ?? 0) > 0) gait.speed = 0;
    const travelled = Math.hypot(e.position.x-gait.x, e.position.z-gait.z);
    if (gait.speed > .01) {
      e.state = 'chase';
      // Follow the clear segment even while the body finishes turning.
      if (detour) e.position.addScaledVector(dir, Math.min(gait.speed * dt,
        Math.hypot(target.x - e.position.x, target.z - e.position.z)));
      else {
        e.position.x += Math.sin(e.group.rotation.y) * gait.speed * dt;
        e.position.z += Math.cos(e.group.rotation.y) * gait.speed * dt;
      }
    }

    // Actual displacement after collisions drives the gait. Do not run in place
    // when blocked, held by roots, or parked at the water's edge.
    const speed = dt > 0 ? Math.min(gait.speed,travelled/dt) : 0;
    if (speed > .21 && riverDepth(e.position.x,e.position.z) <= .8) {
      const run = boss && speed > (e.currentClip === 'run' ? 2.45 : 2.89);
      const reference = run ? 4.65 : boss ? 1.95 : 2.03;
      this.playEnemyClip(e,run ? 'run' : 'walk',.18,THREE.MathUtils.clamp(speed/reference,.42,1.55));
    } else this.playEnemyClip(e,boss ? 'guard' : 'idle',.2);
  }

  private animateElite(e: Enemy, dt: number, vfx: VfxSystem) {
    const gait = e.gait!;
    const boss = e.type === 'boss';
    const inStride = e.currentClip === 'run' || e.currentClip === 'walk';
    const charging = e.state === 'lunge' && (e.move === 'charge' || e.move === 'rush');
    if (e.state !== 'chase' && e.state !== 'idle') gait.speed = 0;
    const delta = e.group.rotation.y - gait.yaw;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    // The warning always points down the committed lane, even while the body turns.
    gait.yaw += turn * (1 - Math.exp(-(e.state === 'windup' ? 14 : 10)*dt));
    const anticipation = e.state === 'windup' && e.move ? 1-e.stateTimer/eliteMoves[e.move].windup : 0;
    const lean = charging ? .235 : e.followThrough ? .115 :
      e.state === 'windup' ? (e.move === 'charge' || e.move === 'rush' ? .175 : -.07)*anticipation :
      gait.speed * .022;
    gait.lean = THREE.MathUtils.damp(gait.lean,lean,10,dt);
    gait.bank = THREE.MathUtils.damp(gait.bank,THREE.MathUtils.clamp(-turn*.19,-.095,.095),8,dt);
    e.visualRoot.rotation.set(gait.lean,gait.yaw-e.group.rotation.y,gait.bank,'YXZ');

    const act = inStride && e.currentClip && e.actions?.[e.currentClip];
    const before = act ? act.time / act.getClip().duration : 0;
    e.mixer?.update(dt);
    if (act && dt > 0 && (charging || gait.speed > .21)) {
      const after = act.time / act.getClip().duration;
      const phase = e.currentClip === 'walk' ? .01 : boss ? .065 : .235;
      const crossed = (p: number) => before > after ? p > before || p <= after : p > before && p <= after;
      if (crossed(phase) || crossed(phase+.5)) {
        const wet = riverDepth(e.position.x,e.position.z) > .08;
        sound.playStride(e.position,!boss,wet);
        if (wet) vfx.spawnWaterRipple(e.position.clone().setY(WATER_LEVEL),false,.91);
      }
    }
    e.vrm?.update(dt);
    e.costume?.update(dt);
  }

  update(dt: number, player: PlayerController, camera: THREE.Camera, vfx: VfxSystem): void {
    this.animTime += dt;
    for (const e of this.enemies) {
      if (!e.dead) continue;
      e.deathTimer = Math.max(0, (e.deathTimer ?? 0) - dt);
      e.mixer?.update(dt);
      e.vrm?.update(dt);
      e.costume?.update(dt);
      if (e.type === 'slime') e.visualRoot.scale.setScalar(Math.max(0.02, (e.deathTimer ?? 0) / 0.85));
      if (e.deathTimer === 0) {
        this.scene.remove(e.group);
        e.hpBarEl.remove();
        e.auraBadgeEl.remove();
      }
    }
    this.enemies = this.enemies.filter(e => !e.dead || (e.deathTimer ?? 0) > 0);

    if (!this.enemies.some(e => !e.dead)) {
      if (!this.waveClearedTriggered) {
        this.waveClearedTriggered = true;
        sound.playWaveClear();
        this.onWaveCleared?.(this.waveNumber);
      }
      this.waveCooldown += dt;
      if (this.waveCooldown >= 2.6) {
        this.waveCooldown = 0;
        this.waveClearedTriggered = false;
        this.waveNumber++;
        this.spawnWave(this.waveNumber);
      }
    }

    this.updateHazards(dt, player, vfx);

    const w = window.innerWidth;
    const h = window.innerHeight;
    const toPlayer = new THREE.Vector3();

    const checkOrbHitPlayer = (pos: THREE.Vector3, dmg: number): boolean => {
      if (pos.distanceTo(player.position.clone().add(new THREE.Vector3(0, 0.9, 0))) < 1.05) {
        player.takeDamage(dmg, vfx, pos);
        return true;
      }
      return false;
    };

    const stage: Stage = {
      scene: this.scene, player, vfx, obstacles: this.obstacles, orbHit: checkOrbHitPlayer,
      shake: (strength) => this.onShake?.(strength),
    };

    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.knockVelocity) {
        const dx = e.knockVelocity.x * dt, dz = e.knockVelocity.z * dt;
        if (e.type === 'slime' || dryFooting(e.position.x + dx, e.position.z + dz)) {
          e.position.addScaledVector(e.knockVelocity, dt);
        }
        e.knockVelocity.multiplyScalar(Math.exp(-12 * dt));
      }
      const rooted = (e.rootTimer ?? 0) > 0;
      e.bloomTimer = Math.max(0, (e.bloomTimer ?? 0) - dt);
      if (rooted) e.rootTimer = e.rootTimer! - dt;
      const fromX = e.position.x;
      const fromZ = e.position.z;
      if (e.type !== 'slime') {
        e.gait ??= { speed: 0, yaw: e.group.rotation.y, lean: 0, bank: 0, x: fromX, z: fromZ };
        if (e.state === 'stagger' || e.state === 'ultimate') {
          e.gait.speed = 0;
          e.followThrough = 0;
          e.visualRoot.rotation.set(0,0,0);
        }
      }
      toPlayer.subVectors(player.position, e.position);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      if (dist > 0.01) {
        toPlayer.divideScalar(dist);
        if ((e.type === 'slime' && e.state !== 'lunge' && e.state !== 'windup') || (e.state === 'ultimate' && e.type === 'boss')) {
          e.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
        }
      }

      if (e.hitFlash > 0) e.hitFlash -= dt;
      e.slime?.update(this.animTime, THREE.MathUtils.clamp(e.hitFlash * 5, 0, 1), e.state === 'windup' || e.state === 'lunge' || e.state === 'ultimate');
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      if (e.type !== 'boss' || e.phase2Triggered) e.ultimateTimer = Math.max(0, e.ultimateTimer - dt);

      if (e.ultimate && player.isDefeated) this.endUltimate(e);
      else if (!player.isDefeated && this.wantsUltimate(e, dist)) this.beginUltimate(e, stage);

      if (e.ultimate) {
        if (e.ultimate.update(dt)) this.endUltimate(e);
        const clip = e.currentClip && e.actions?.[e.currentClip];
        if (clip && clip.time > clip.getClip().duration * 0.5) clip.timeScale = 1;
        e.position.y = getGroundHeight(e.position.x, e.position.z);
        e.mixer?.update(dt);
        e.vrm?.update(dt);
        e.costume?.update(dt);
      } else if (e.state === 'stagger' || player.isDefeated) {
        e.staggerTimer = Math.max(0, (e.staggerTimer ?? 0) - dt);
        if (!player.isDefeated && e.staggerTimer === 0) e.state = 'chase';
        e.mixer?.update(dt);
        e.vrm?.update(dt);
        e.costume?.update(dt);
        if (e.type === 'slime') {
          const squash = Math.sin((e.staggerTimer ?? 0) * 14) * 0.12;
          e.visualRoot.scale.set(1 + squash, 1 - squash, 1 + squash);
        } else if (!e.vrm) {
          e.visualRoot.rotation.x = Math.sin((e.staggerTimer ?? 0) * 12) * 0.2;
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z);
      }
      // 1. HYDRO SLIME AI: Stalk -> Spit Hydro Orb at range OR Telegraph + Hydro Lunge Tackle!
      else if (e.type === 'slime') {
        const airborne = e.hopPhase % (Math.PI * 2) < Math.PI;
        e.hopPhase += dt * 6.4;
        const hop = Math.max(0, Math.sin(e.hopPhase));
        if (airborne && hop === 0 && dist < 14 && e.state !== 'lunge' && e.state !== 'windup') {
          sound.playWater('slosh',0,e.position);
          if (riverDepth(e.position.x,e.position.z) > .2)
            vfx.spawnWaterRipple(e.position.clone().setY(WATER_LEVEL),false,.74);
        }

        if (e.state === 'windup') {
          e.stateTimer -= dt;
          e.visualRoot.scale.set(1.25, 0.68, 1.25); // squash back to charge!
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.72;
          }
          if (e.stateTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            e.state = 'lunge';
            e.stateTimer = 0.28;
            e.lungeDir.copy(toPlayer);
            sound.playWater('slosh',0,e.position);
            vfx.spawnParticles(e.position, ULTIMATES[e.ultimateId].color, 6, 3.5);
          }
        } else if (e.state === 'lunge') {
          e.stateTimer -= dt;
          e.visualRoot.scale.set(0.82, 1.28, 0.82);
          e.position.addScaledVector(e.lungeDir, 12.5 * dt);
          if (this.canHitPlayer(e, player, 1.35)) {
            player.takeDamage(185, vfx, e.position);
            e.state = 'recover';
            e.stateTimer = 0.6;
            e.attackCooldown = 1.55;
          } else if (e.stateTimer <= 0) {
            e.state = 'recover';
            e.stateTimer = 0.5;
            e.attackCooldown = 1.55;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          e.visualRoot.scale.setScalar(1);
          if (e.stateTimer <= 0) e.state = 'chase';
        } else {
          e.visualRoot.scale.set(1 + (1 - hop) * 0.14, 0.88 + hop * 0.24, 1 + (1 - hop) * 0.14);
          const close = dist <= 2.8 && this.navigation.clear(e.position, player.position, .12, false);
          if (dist < 21 && !close) {
            const target = this.navigation.steer(e, player.position, this.animTime);
            toPlayer.set(target.x - e.position.x, 0, target.z - e.position.z).normalize();
            e.position.addScaledVector(toPlayer, (1.75 + hop * 5.3) * dt);
            if (target === player.position && dist > 5 && dist < 13 && e.attackCooldown <= 0) {
              sound.playWater('stroke',0,e.position);
              e.attackCooldown = 2.55;
              for (const angle of [-0.22, 0, 0.22]) {
                const direction = toPlayer.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
                vfx.spawnEnemyOrb(e.position, direction, ULTIMATES[e.ultimateId].color, 140, checkOrbHitPlayer);
              }
            }
          } else if (close && e.attackCooldown <= 0) {
            e.state = 'windup';
            e.stateTimer = 0.48;
          }
        }
        e.position.y =
          getGroundHeight(e.position.x, e.position.z) +
          (e.state === 'windup' ? 0 : e.state === 'lunge' ? 0.35 : hop * 0.38);
      }

      else {
        if (e.type === 'boss' && !e.phase2Triggered && e.hp <= e.maxHp * 0.5) {
          e.phase2Triggered = true;
          sound.playUltimateImpact(.7, e.position);
          vfx.spawnShockwaveRing(e.position, e.villain?.fx ?? 0xb36df3, 5, 0.55);
          vfx.spawnDamagePopup(e.position, e.villain?.awakening ?? 'ABYSSAL AWAKENING', 'reaction');
          this.spawnSlime(e.position.x - 3, e.position.z + 2);
          this.spawnSlime(e.position.x + 3, e.position.z + 2);
        }
        this.updateElite(e, player, dist, toPlayer, dt, vfx, checkOrbHitPlayer);
        e.gait!.x = fromX;
        e.gait!.z = fromZ;
        if (!dryFooting(e.position.x, e.position.z)) {
          e.position.x = fromX;
          e.position.z = fromZ;
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z);
        this.animateElite(e,dt,vfx);
      }

      // Vines stop walking and lunging, but not a villain that vanishes and reappears.
      if (rooted && Math.hypot(e.position.x - fromX, e.position.z - fromZ) < 1) {
        e.position.x = fromX;
        e.position.z = fromZ;
      }

      const r = Math.hypot(e.position.x, e.position.z);
      if (r > ISLAND_RADIUS - 3.0) {
        const k = (ISLAND_RADIUS - 3.0) / r;
        e.position.x *= k;
        e.position.z *= k;
      }

      const headWorld = e.position.clone();
      headWorld.y += e.type === 'boss' ? (e.villain?.signature ? 3.15 : 2.55) : e.type === 'hammer' ? 3.2 : 1.75;
      this.projVec.copy(headWorld).project(camera);
      if (this.projVec.z > 1 || dist > 38) {
        e.hpBarEl.style.display = 'none';
        e.auraBadgeEl.style.display = 'none';
      } else {
        const sx = (this.projVec.x * 0.5 + 0.5) * w;
        const sy = (-this.projVec.y * 0.5 + 0.5) * h;
        e.hpBarEl.style.display = 'block';
        e.hpBarEl.style.left = `${sx}px`;
        e.hpBarEl.style.top = `${sy}px`;
        e.hpFillEl.style.width = `${Math.max(0, (e.hp / e.maxHp) * 100)}%`;

        if (e.aura !== 'none') {
          e.auraBadgeEl.style.display = 'block';
          e.auraBadgeEl.style.left = `${sx}px`;
          e.auraBadgeEl.style.top = `${sy - 6}px`;
          e.auraBadgeEl.textContent = e.aura === 'pyro' ? '🔥' : '💧';
        } else {
          e.auraBadgeEl.style.display = 'none';
        }
      }
    }
  }
}
