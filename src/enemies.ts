import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { VRM } from '@pixiv/three-vrm';
import { LoadedGameAssets } from './assets';
import { RetargetedVrmClips } from './retarget';
import { buildCharacterClips, buildKnightReactions, LOOPING_MOTIONS, MotionKey } from './characterMotions';
import { Obstacle } from './world';
type EnemyMotion = MotionKey | keyof RetargetedVrmClips;
import { createToonMaterial } from './toon';
import { getGroundHeight, ISLAND_RADIUS } from './world';
import { ActiveHitEvent, PlayerController } from './player';
import { createFresnelSlimeMaterial, VfxSystem } from './vfx';
import { sound } from './audio';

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
  aura: 'hydro' | 'none';
  hitFlash: number;
  hopPhase: number;

  // Distinct combat state machine per enemy type
  state: 'idle' | 'chase' | 'windup' | 'lunge' | 'recover' | 'stagger';
  staggerTimer?: number;
  poise?: number;
  knockVelocity?: THREE.Vector3;
  deathTimer?: number;
  attackHit?: boolean;
  stateTimer: number;
  attackCooldown: number;
  lungeDir: THREE.Vector3;
  phase2Triggered?: boolean;
  bossAttackKind?: 'scythe' | 'leapSlam';

  telegraphRing?: THREE.Mesh;
  slimeMat?: THREE.ShaderMaterial;
  vrm?: VRM;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<EnemyMotion, THREE.AnimationAction>>;
  currentClip?: EnemyMotion;

  hpBarEl: HTMLDivElement;
  hpFillEl: HTMLDivElement;
  auraBadgeEl: HTMLDivElement;
  dead: boolean;
}

export class EnemyManager {
  enemies: Enemy[] = [];
  defeatedCount = 0;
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

  constructor(
    scene: THREE.Scene,
    uiLayer: HTMLElement,
    assets: LoadedGameAssets,
    onWaveCleared?: (clearedWave: number) => void,
    onBossSlamShake?: () => void
  ) {
    this.scene = scene;
    this.uiLayer = uiLayer;
    this.assets = assets;
    this.onWaveCleared = onWaveCleared;
    this.onBossSlamShake = onBossSlamShake;
    this.spawnWave(1);
  }

  private spawnWave(wave: number): void {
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
        ? 'Defeat Hammer Brute'
        : 'Clear Slime Camp';
    return { label, distance: dist };
  }

  resolveCollisions(player: PlayerController, obstacles: Obstacle[]): void {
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
      for (const o of obstacles) separate(e.position, new THREE.Vector3(o.x, 0, o.z), e.radius * 0.7 + o.radius, 1);
      e.position.y = getGroundHeight(e.position.x, e.position.z);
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

    const slimeMat = createFresnelSlimeMaterial();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.76, 20, 16), slimeMat);
    body.position.y = 0.64;
    body.scale.set(1.08, 0.86, 1.08);
    visualRoot.add(body);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 12, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.5, 2.0) })
    );
    core.position.y = 0.62;
    visualRoot.add(core);

    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.7, 2.0) });
    const eyeL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.1, 4, 6), eyeMat);
    eyeL.position.set(-0.22, 0.72, 0.66);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.22;
    visualRoot.add(eyeL, eyeR);

    const teleRing = this.createTelegraphRing(0.85, 1.15, 0x38bdf8);
    group.add(teleRing);

    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'slime',
      name: 'Hydro Slime',
      homePos: new THREE.Vector3(x, gy, z),
      group,
      visualRoot,
      position: group.position,
      hp: 650,
      maxHp: 650,
      radius: 0.85,
      aura: 'hydro',
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 1.4,
      lungeDir: new THREE.Vector3(0, 0, 1),
      telegraphRing: teleRing,
      slimeMat,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  spawnHammerBrute(x: number, z: number): void {
    const group = new THREE.Group();
    const gy = getGroundHeight(x, z);
    group.position.set(x, gy, z);

    const visualRoot = new THREE.Group();
    group.add(visualRoot);

    let mixer: THREE.AnimationMixer | undefined;
    let actions: Partial<Record<EnemyMotion, THREE.AnimationAction>> | undefined;

    if (this.assets.animSource && this.assets.animSource.clips.length > 0) {
      const knight = SkeletonUtils.clone(this.assets.animSource.root);
      knight.scale.setScalar(0.64);
      knight.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const darkMats = mats.map((m) => {
            const c = m.clone() as THREE.MeshStandardMaterial;
            if (c.color) c.color.multiplyScalar(0.32);
            c.emissive = new THREE.Color(0x431407);
            c.emissiveIntensity = 0.25;
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? darkMats : darkMats[0];
        }
      });

      const handR =
        knight.getObjectByName('PalmR') ??
        knight.getObjectByName('Palm.R') ??
        knight.getObjectByName('MiddleHandR');
      if (handR && this.assets.hammerTemplate) {
        const hammer = this.assets.hammerTemplate.clone();
        hammer.scale.setScalar(0.011);
        hammer.rotation.set(Math.PI * 0.5, 0, 0);
        hammer.position.set(0, 0.002, 0);
        handR.add(hammer);
      }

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
      name: 'Hammer Brute',
      homePos: new THREE.Vector3(x, gy, z),
      group,
      visualRoot,
      position: group.position,
      hp: 1350,
      maxHp: 1350,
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
      vrmRef.scene.scale.setScalar(1.25);
      if (vrmRef.humanoid.normalizedHumanBonesRoot.parent !== vrmRef.scene) {
        vrmRef.scene.add(vrmRef.humanoid.normalizedHumanBonesRoot);
      }
      visualRoot.add(vrmRef.scene);

      // Attach Scythe to Boss Right Hand!
      const rightHand = vrmRef.humanoid.getNormalizedBoneNode('rightHand');
      if (rightHand && this.assets.scytheTemplate) {
        const scythe = this.assets.scytheTemplate.clone();
        scythe.rotation.set(0, 0, -Math.PI / 2);
        scythe.position.set(-0.05, 0, 0.02);
        rightHand.add(scythe);
      }

      if (this.assets.animSource && this.assets.animSource.clips.length > 0) {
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
        color: new THREE.Color(1.6, 0.35, 1.4),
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

    const teleRing = this.createTelegraphRing(2.8, 3.3, 0xf43f5e);
    group.add(teleRing);
    this.scene.add(group);

    const hpScaled = 2800 + (wave - 1) * 550;
    const enemy: Enemy = {
      id: this.nextId++,
      type: 'boss',
      name: 'REMNANT OVERLORD',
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
      bossAttackKind: 'scythe',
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
    next.timeScale = speed;
    if (e.currentClip === key && !restart) {
      return;
    }
    const prev = e.currentClip ? e.actions[e.currentClip] : undefined;
    next.reset().play();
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

  checkProjectileHit(pos: THREE.Vector3, damage: number, vfx: VfxSystem): boolean {
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.position.x - pos.x;
      const dz = enemy.position.z - pos.z;
      if (pos.y < enemy.position.y - 0.2 || pos.y > enemy.position.y + (enemy.type === 'slime' ? 1.7 : 2.8)) continue;
      if (Math.hypot(dx, dz) <= enemy.radius + 0.55) {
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
      if (Math.abs(toTarget.y) > (hit.kind === 'burstQ' ? 3 : 1.5)) continue;
      toTarget.y = 0;
      const dist = toTarget.length();
      if (dist > hit.range + enemy.radius) continue;

      if (dist > 0.01 && hit.arcCos > -0.99) {
        const dir = toTarget.clone().divideScalar(dist);
        if (dir.dot(hit.forward) < hit.arcCos) continue;
      }

      hitsLanded++;
      const dmg = Math.round(hit.damage * (0.94 + Math.random() * 0.14));
      this.damageEnemy(enemy, dmg, hit.element === 'electro' ? 'electro' : 'normal', vfx);
      this.tryTriggerReaction(enemy, hit.element, vfx);
      if (enemy.dead) continue;

      if (dist > 0.01) {
        const heavy = hit.kind === 'combo3' || hit.kind === 'burstQ';
        const kb = (heavy ? 6 : 2.5) * (enemy.type === 'boss' ? 0.25 : 1);
        enemy.knockVelocity = toTarget.normalize().multiplyScalar(kb);
        enemy.poise = (enemy.poise ?? 0) + (heavy ? 2 : 1);
        if (enemy.type !== 'boss' || enemy.poise >= 4) {
          enemy.poise = 0;
          enemy.staggerTimer = heavy ? 0.55 : 0.24;
          enemy.state = 'stagger';
          enemy.attackCooldown = Math.max(enemy.attackCooldown, 0.55);
          if (enemy.telegraphRing) (enemy.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
          this.playEnemyClip(enemy, heavy ? 'stagger' : 'hurt', 0.04, 1, true);
        }
      }
    }
    return hitsLanded;
  }

  private tryTriggerReaction(enemy: Enemy, element: 'physical' | 'electro', vfx: VfxSystem): void {
    if (element !== 'electro' || enemy.aura !== 'hydro' || enemy.dead) return;
    sound.playElectroCharged();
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
    if (delta.length() > range) return false;
    if (arc <= -1 || delta.lengthSq() < 0.001) return true;
    const forward = new THREE.Vector3(Math.sin(enemy.group.rotation.y), 0, Math.cos(enemy.group.rotation.y));
    return delta.normalize().dot(forward) >= arc;
  }

  private damageEnemy(
    enemy: Enemy,
    amount: number,
    popupKind: 'normal' | 'electro',
    vfx: VfxSystem
  ): void {
    if (enemy.dead) return;
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hitFlash = 0.16;
    sound.playHit(popupKind === 'electro');
    vfx.spawnDamagePopup(enemy.position, `${amount}`, popupKind);
    vfx.spawnParticles(
      enemy.position.clone().add(new THREE.Vector3(0, 0.95, 0)),
      popupKind === 'electro' ? 0xc084fc : 0x67e8f9,
      6,
      4.5
    );

    if (enemy.hp <= 0) {
      enemy.dead = true;
      this.defeatedCount++;
      vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0x38bdf8, 18, 7);
      enemy.deathTimer = 0.85;
      enemy.staggerTimer = 0;
      enemy.hpBarEl.style.display = 'none';
      enemy.auraBadgeEl.style.display = 'none';
      if (enemy.telegraphRing) (enemy.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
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

  update(dt: number, player: PlayerController, camera: THREE.Camera, vfx: VfxSystem): void {
    this.animTime += dt;
    for (const e of this.enemies) {
      if (!e.dead) continue;
      e.deathTimer = Math.max(0, (e.deathTimer ?? 0) - dt);
      e.mixer?.update(dt);
      e.vrm?.update(dt);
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

    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.knockVelocity) {
        e.position.addScaledVector(e.knockVelocity, dt);
        e.knockVelocity.multiplyScalar(Math.exp(-12 * dt));
      }
      toPlayer.subVectors(player.position, e.position);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      if (dist > 0.01) {
        toPlayer.divideScalar(dist);
        if (e.state !== 'lunge') {
          e.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
        }
      }

      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.slimeMat) {
        e.slimeMat.uniforms.uTime.value = this.animTime;
        e.slimeMat.uniforms.uFlash.value = Math.max(0, e.hitFlash * 5);
      }
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      if (e.state === 'stagger' || player.isDefeated) {
        e.staggerTimer = Math.max(0, (e.staggerTimer ?? 0) - dt);
        if (!player.isDefeated && e.staggerTimer === 0) e.state = 'chase';
        e.mixer?.update(dt);
        e.vrm?.update(dt);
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
        e.hopPhase += dt * 4.2;
        const hop = Math.max(0, Math.sin(e.hopPhase));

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
            vfx.spawnParticles(e.position, 0x38bdf8, 6, 3.5);
          }
        } else if (e.state === 'lunge') {
          e.stateTimer -= dt;
          e.visualRoot.scale.set(0.82, 1.28, 0.82);
          e.position.addScaledVector(e.lungeDir, 12.5 * dt);
          if (this.canHitPlayer(e, player, 1.35)) {
            player.takeDamage(115, vfx, e.position);
            e.state = 'recover';
            e.stateTimer = 0.6;
            e.attackCooldown = 2.0;
          } else if (e.stateTimer <= 0) {
            e.state = 'recover';
            e.stateTimer = 0.5;
            e.attackCooldown = 2.0;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          e.visualRoot.scale.setScalar(1);
          if (e.stateTimer <= 0) e.state = 'chase';
        } else {
          e.visualRoot.scale.set(1 + (1 - hop) * 0.14, 0.88 + hop * 0.24, 1 + (1 - hop) * 0.14);
          if (dist < 17 && dist > 2.6) {
            e.position.addScaledVector(toPlayer, (2.2 + hop * 1.3) * dt);
            // Spit Hydro Orb from mid-range!
            if (dist > 5.0 && dist < 13.0 && e.attackCooldown <= 0) {
              e.attackCooldown = 3.1;
              vfx.spawnEnemyOrb(e.position, toPlayer, 0x38bdf8, 85, checkOrbHitPlayer);
            }
          } else if (dist <= 3.0 && e.attackCooldown <= 0) {
            e.state = 'windup';
            e.stateTimer = 0.48;
          }
        }
        e.position.y =
          getGroundHeight(e.position.x, e.position.z) +
          (e.state === 'windup' ? 0 : e.state === 'lunge' ? 0.35 : hop * 0.38);
      }

      // 2. HAMMER BRUTE AI: Animated Dark Knight swinging Hammer_Double.glb!
      else if (e.type === 'hammer') {
        e.visualRoot.rotation.x = 0;
        if (e.state === 'windup') {
          e.stateTimer -= dt;
          this.playEnemyClip(e, 'jumpSlash', 0.08, (e.actions?.jumpSlash?.getClip().duration ?? 1) / 2.1);
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.82;
          }
          if (e.stateTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            e.state = 'lunge';
            e.stateTimer = 0.62;
            e.lungeDir.copy(toPlayer);

          }
        } else if (e.state === 'lunge') {
          e.stateTimer -= dt;
          e.position.addScaledVector(e.lungeDir, 4.5 * dt);
          if (e.stateTimer <= 0) {
            vfx.spawnShockwaveRing(e.position, 0xf97316, 3.4, 0.36);
            vfx.spawnParticles(e.position.clone().add(new THREE.Vector3(0, 0.3, 0)), 0xfbbf24, 14, 6.5);
            if (this.canHitPlayer(e, player, 3.3)) {
              player.takeDamage(215, vfx, e.position);
            }
            this.onBossSlamShake?.();
            e.state = 'recover';
            e.stateTimer = 0.83;
            e.attackCooldown = 2.3;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) { e.state = 'chase'; this.playEnemyClip(e, 'idle', 0.12); }
        } else {
          if (dist < 22 && dist > 2.4) {
            e.position.addScaledVector(toPlayer, 3.2 * dt);
            this.playEnemyClip(e, 'run', 0.14, 0.85);
          } else {
            this.playEnemyClip(e, 'idle', 0.16, 1.0);
            if (dist <= 2.9 && e.attackCooldown <= 0) {
              e.state = 'windup';
              e.stateTimer = 0.65;
            }
          }
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z);
        if (e.mixer) e.mixer.update(dt);
      }

      // 3. MAIN VILLAIN BOSS (Darkness Shibu / Remnant Overlord): Real Animations + Scythe + Phase 2!
      else {
        if (!e.phase2Triggered && e.hp < e.maxHp * 0.55) {
          e.phase2Triggered = true;
          vfx.spawnShockwaveRing(e.position, 0xd946ef, 6.5, 0.5);
          vfx.spawnDamagePopup(e.position, 'ABYSSAL AWAKENING!', 'reaction');
          // Summon 2 Hydro Slimes + fire 3 Void Orbs!
          this.spawnSlime(e.position.x - 3.2, e.position.z + 2.0);
          this.spawnSlime(e.position.x + 3.2, e.position.z + 2.0);
          for (const ang of [-0.35, 0, 0.35]) {
            const dir = toPlayer.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
            vfx.spawnEnemyOrb(e.position, dir, 0xd946ef, 130, checkOrbHitPlayer);
          }
        }

        if (e.state === 'windup') {
          e.stateTimer -= dt;
          const key = e.bossAttackKind === 'leapSlam' ? 'combo3' : 'combo1';
          this.playEnemyClip(e, key, 0.08, (e.actions?.[key]?.getClip().duration ?? 1) / (key === 'combo3' ? 2.71 : 1.88));
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.85;
          }
          if (e.stateTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            e.state = 'lunge';
            e.stateTimer = e.bossAttackKind === 'leapSlam' ? 0.56 : 0.26;
            e.lungeDir.copy(toPlayer);

          }
        } else if (e.state === 'lunge') {
          e.stateTimer -= dt;
          e.position.addScaledVector(e.lungeDir, 7.5 * dt);
          if (e.stateTimer <= 0) {
            if (e.bossAttackKind === 'leapSlam') {
              vfx.spawnShockwaveRing(e.position, 0xf43f5e, 4.4, 0.42);
              vfx.spawnParticles(e.position, 0xe879f9, 18, 7);
              if (this.canHitPlayer(e, player, 4.2)) player.takeDamage(265, vfx, e.position);
              this.onBossSlamShake?.();
            } else {
              vfx.spawnSlashArc(e.position, e.group.rotation.y, 0.1, 0xf43f5e, 3.3, 0.26);
              if (this.canHitPlayer(e, player, 3.4, 0.05)) player.takeDamage(190, vfx, e.position);
            }
            e.state = 'recover';
            e.stateTimer = e.bossAttackKind === 'leapSlam' ? 1.3 : 1.07;
            e.attackCooldown = 2.0;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) { e.state = 'chase'; this.playEnemyClip(e, 'idle', 0.12); }
        } else {
          if (dist < 28 && dist > 2.6) {
            e.position.addScaledVector(toPlayer, 3.6 * dt);
            this.playEnemyClip(e, 'run', 0.15, 0.9);
            if (e.phase2Triggered && dist > 6.5 && e.attackCooldown <= 0) {
              e.attackCooldown = 3.2;
              vfx.spawnEnemyOrb(e.position, toPlayer, 0xd946ef, 125, checkOrbHitPlayer);
            }
          } else if (dist <= 3.0 && e.attackCooldown <= 0) {
            e.state = 'windup';
            e.bossAttackKind = Math.random() < 0.45 ? 'leapSlam' : 'scythe';
            e.stateTimer = e.bossAttackKind === 'leapSlam' ? 0.85 : 0.55;
            this.playEnemyClip(e, 'idle', 0.12, 1.0);
          } else {
            this.playEnemyClip(e, 'idle', 0.18, 1.0);
          }
        }

        e.position.y = getGroundHeight(e.position.x, e.position.z);
        if (e.mixer && e.vrm) {
          e.mixer.update(dt);
          e.vrm.update(dt);
        }
      }

      const r = Math.hypot(e.position.x, e.position.z);
      if (r > ISLAND_RADIUS - 3.0) {
        const k = (ISLAND_RADIUS - 3.0) / r;
        e.position.x *= k;
        e.position.z *= k;
      }

      const headWorld = e.position.clone();
      headWorld.y += e.type === 'boss' ? 2.55 : e.type === 'hammer' ? 2.35 : 1.45;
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

        if (e.aura === 'hydro') {
          e.auraBadgeEl.style.display = 'block';
          e.auraBadgeEl.style.left = `${sx}px`;
          e.auraBadgeEl.style.top = `${sy - 6}px`;
          e.auraBadgeEl.textContent = '💧';
        } else {
          e.auraBadgeEl.style.display = 'none';
        }
      }
    }
  }
}
