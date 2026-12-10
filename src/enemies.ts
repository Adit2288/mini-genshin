import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { LoadedGameAssets } from './assets';
import { createToonMaterial } from './toon';
import { getGroundHeight, ISLAND_RADIUS } from './world';
import { ActiveHitEvent, PlayerController } from './player';
import { createFresnelSlimeMaterial, VfxSystem } from './vfx';
import { sound } from './audio';

export type EnemyType = 'slime' | 'regular' | 'ultimate';

export interface Enemy {
  id: number;
  type: EnemyType;
  name: string;
  group: THREE.Group;
  position: THREE.Vector3;
  hp: number;
  maxHp: number;
  radius: number;
  aura: 'hydro' | 'none';
  hitFlash: number;
  hopPhase: number;
  windupTimer: number;
  attackCooldown: number;
  telegraphRing?: THREE.Mesh;
  slimeMat?: THREE.ShaderMaterial;
  vrm?: VRM;
  hpBarEl: HTMLDivElement;
  hpFillEl: HTMLDivElement;
  auraBadgeEl: HTMLDivElement;
  dead: boolean;
}

export class EnemyManager {
  enemies: Enemy[] = [];
  defeatedCount = 0;

  private scene: THREE.Scene;
  private uiLayer: HTMLElement;
  private assets: LoadedGameAssets;
  private nextId = 1;
  private projVec = new THREE.Vector3();
  private waveCooldown = 0;
  private waveClearedTriggered = false;
  waveNumber = 1;
  private animTime = 0;
  private onWaveCleared?: (clearedWave: number) => void;

  constructor(
    scene: THREE.Scene,
    uiLayer: HTMLElement,
    assets: LoadedGameAssets,
    onWaveCleared?: (clearedWave: number) => void
  ) {
    this.scene = scene;
    this.uiLayer = uiLayer;
    this.assets = assets;
    this.onWaveCleared = onWaveCleared;
    this.spawnWave(1);
  }

  private spawnWave(wave: number): void {
    this.spawnSlime(-3.2, -3.2);
    this.spawnSlime(2.8, -3.8);
    if (wave >= 2) this.spawnSlime(0, -6.5);
    this.spawnRegularMonster(-5.5, -7.2);
    this.spawnRegularMonster(5.8, -7.8);
    if (wave >= 3) this.spawnRegularMonster(0.5, -13.5);
    this.spawnUltimateBoss(0.4, -10.5, wave);
  }

  findNextLockTarget(fromPos: THREE.Vector3, currentId: number | null): Enemy | null {
    const alive = this.enemies.filter((e) => !e.dead);
    if (alive.length === 0) return null;
    alive.sort(
      (a, b) => a.position.distanceToSquared(fromPos) - b.position.distanceToSquared(fromPos)
    );
    if (currentId === null) return alive[0];
    const idx = alive.findIndex((e) => e.id === currentId);
    if (idx === -1) return alive[0];
    if (alive.length === 1) return null; // toggle off if only 1 enemy
    return alive[(idx + 1) % alive.length];
  }

  getEnemyById(id: number | null): Enemy | null {
    if (id === null) return null;
    return this.enemies.find((e) => !e.dead && e.id === id) ?? null;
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
    group.position.set(x, getGroundHeight(x, z), z);

    const slimeMat = createFresnelSlimeMaterial();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.76, 20, 16), slimeMat);
    body.position.y = 0.64;
    body.scale.set(1.08, 0.86, 1.08);
    group.add(body);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 12, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.5, 2.0) })
    );
    core.position.y = 0.62;
    group.add(core);

    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.7, 2.0) });
    const eyeL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.1, 4, 6), eyeMat);
    eyeL.position.set(-0.22, 0.72, 0.66);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.22;
    group.add(eyeL, eyeR);

    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'slime',
      name: 'Hydro Slime',
      group,
      position: group.position,
      hp: 650,
      maxHp: 650,
      radius: 0.85,
      aura: 'hydro',
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      windupTimer: 0,
      attackCooldown: 1.6,
      slimeMat,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  spawnRegularMonster(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, getGroundHeight(x, z), z);

    if (this.assets.regularMonsterTemplate) {
      const model = this.assets.regularMonsterTemplate.clone();
      group.add(model);
    } else {
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.65, 1.9, 8),
        createToonMaterial(0x6d28d9)
      );
      mesh.position.y = 0.95;
      mesh.castShadow = true;
      group.add(mesh);
    }

    const teleRing = this.createTelegraphRing(1.8, 2.1, 0xf97316);
    group.add(teleRing);
    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'regular',
      name: 'Abyssal Stalker',
      group,
      position: group.position,
      hp: 1150,
      maxHp: 1150,
      radius: 0.95,
      aura: 'none',
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      windupTimer: 0,
      attackCooldown: 1.8,
      telegraphRing: teleRing,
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
    group.position.set(x, getGroundHeight(x, z), z);

    let vrmRef: VRM | undefined;
    if (this.assets.ultimateMonsterVrm) {
      // Boss uses loaded ultimate_monster.vrm across waves
      vrmRef = this.assets.ultimateMonsterVrm;
      vrmRef.scene.scale.setScalar(1.25);
      group.add(vrmRef.scene);
    } else if (this.assets.regularMonsterTemplate) {
      const scaled = this.assets.regularMonsterTemplate.clone();
      scaled.scale.setScalar(1.45);
      group.add(scaled);
    } else {
      const fallback = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.15, 1),
        createToonMaterial(0xbe123c, { emissive: 0x881337, emissiveIntensity: 0.4 })
      );
      fallback.position.y = 1.2;
      group.add(fallback);
    }

    // Glowing boss aura ring
    const auraRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.38, 32),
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

    const teleRing = this.createTelegraphRing(2.4, 2.8, 0xf43f5e);
    group.add(teleRing);
    this.scene.add(group);

    const hpScaled = 2400 + (wave - 1) * 450;
    const enemy: Enemy = {
      id: this.nextId++,
      type: 'ultimate',
      name: 'REMNANT OVERLORD',
      group,
      position: group.position,
      hp: hpScaled,
      maxHp: hpScaled,
      radius: 1.15,
      aura: 'none',
      hitFlash: 0,
      hopPhase: 0,
      windupTimer: 0,
      attackCooldown: 1.8,
      telegraphRing: teleRing,
      vrm: vrmRef,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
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

      if (dist > 0.01) {
        const kb = hit.kind === 'combo3' || hit.kind === 'burstQ' ? 1.05 : 0.42;
        toTarget.normalize();
        enemy.position.x += toTarget.x * kb;
        enemy.position.z += toTarget.z * kb;
      }
    }
    return hitsLanded;
  }

  private tryTriggerReaction(
    enemy: Enemy,
    element: 'physical' | 'electro',
    vfx: VfxSystem
  ): void {
    if (element !== 'electro' || enemy.aura !== 'hydro' || enemy.dead) return;
    sound.playElectroCharged();
    vfx.spawnDamagePopup(
      enemy.position.clone().add(new THREE.Vector3(0, 0.7, 0)),
      'ELECTRO-CHARGED!',
      'reaction'
    );
    const bonus = Math.round(240 + Math.random() * 65);
    this.damageEnemy(enemy, bonus, 'electro', vfx);
    vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xd946ef, 14, 6.5);

    for (const other of this.enemies) {
      if (other.id !== enemy.id && !other.dead && other.position.distanceTo(enemy.position) < 8.5) {
        vfx.spawnLightning(
          enemy.position.clone().add(new THREE.Vector3(0, 0.85, 0)),
          other.position.clone().add(new THREE.Vector3(0, 0.85, 0))
        );
        this.damageEnemy(other, 205, 'electro', vfx);
        break;
      }
    }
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
      8,
      5
    );

    if (enemy.hp <= 0) {
      enemy.dead = true;
      this.defeatedCount++;
      vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0x38bdf8, 22, 7.5);
      if (enemy.vrm) {
        // Keep ultimate_monster VRM instance reusable if waves respawn
        enemy.group.remove(enemy.vrm.scene);
      }
      this.scene.remove(enemy.group);
      enemy.hpBarEl.remove();
      enemy.auraBadgeEl.remove();
    }
  }

  private lerpBossBone(vrm: VRM, name: VRMHumanBoneName, rx: number, ry: number, rz: number, k: number): void {
    const b = vrm.humanoid.getNormalizedBoneNode(name);
    if (!b) return;
    b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, rx, k);
    b.rotation.y = THREE.MathUtils.lerp(b.rotation.y, ry, k);
    b.rotation.z = THREE.MathUtils.lerp(b.rotation.z, rz, k);
  }

  update(dt: number, player: PlayerController, camera: THREE.Camera, vfx: VfxSystem): void {
    this.animTime += dt;
    this.enemies = this.enemies.filter((e) => !e.dead);

    if (this.enemies.length === 0) {
      if (!this.waveClearedTriggered) {
        this.waveClearedTriggered = true;
        sound.playWaveClear();
        this.onWaveCleared?.(this.waveNumber);
      }
      this.waveCooldown += dt;
      if (this.waveCooldown >= 2.4) {
        this.waveCooldown = 0;
        this.waveClearedTriggered = false;
        this.waveNumber++;
        this.spawnWave(this.waveNumber);
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const toPlayer = new THREE.Vector3();

    for (const e of this.enemies) {
      toPlayer.subVectors(player.position, e.position);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      if (dist > 0.01) {
        toPlayer.divideScalar(dist);
        e.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
      }

      if (e.hitFlash > 0) {
        e.hitFlash -= dt;
      }
      if (e.slimeMat) {
        e.slimeMat.uniforms.uTime.value = this.animTime;
        e.slimeMat.uniforms.uFlash.value = Math.max(0, e.hitFlash * 5);
      }

      e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      if (e.type === 'slime') {
        e.hopPhase += dt * 4.2;
        const hop = Math.max(0, Math.sin(e.hopPhase));
        e.group.scale.set(1 + (1 - hop) * 0.14, 0.88 + hop * 0.24, 1 + (1 - hop) * 0.14);

        if (dist < 18 && dist > 1.6) {
          e.position.x += toPlayer.x * (1.8 + hop * 1.4) * dt;
          e.position.z += toPlayer.z * (1.8 + hop * 1.4) * dt;
        } else if (dist <= 1.75 && e.attackCooldown <= 0) {
          e.attackCooldown = 2.0;
          player.takeDamage(90, vfx);
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z) + hop * 0.42;
      } else if (e.type === 'regular') {
        e.hopPhase += dt * 5.0;
        const moveBob = Math.sin(e.hopPhase) * 0.1;
        if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.78;
          }
          if (e.windupTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            vfx.spawnShockwaveRing(e.position, 0xf97316, 2.4, 0.28);
            if (dist < 2.55) player.takeDamage(165, vfx);
            e.attackCooldown = 2.1;
          }
        } else if (dist < 20 && dist > 2.1) {
          e.position.x += toPlayer.x * 2.9 * dt;
          e.position.z += toPlayer.z * 2.9 * dt;
        } else if (dist <= 2.25 && e.attackCooldown <= 0) {
          e.windupTimer = 0.7;
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z) + Math.max(0, moveBob);
      } else {
        // Ultimate Boss (ultimate_monster.vrm)
        const isMoving = dist < 24 && dist > 2.5 && e.windupTimer <= 0;
        if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.85;
          }
          if (e.windupTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            vfx.spawnShockwaveRing(e.position, 0xf43f5e, 3.4, 0.35);
            vfx.spawnParticles(e.position.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xfb7185, 16, 6);
            if (dist < 3.25) player.takeDamage(240, vfx);
            e.attackCooldown = 2.4;
          }
        } else if (isMoving) {
          e.position.x += toPlayer.x * 2.5 * dt;
          e.position.z += toPlayer.z * 2.5 * dt;
        } else if (dist <= 2.65 && e.attackCooldown <= 0) {
          e.windupTimer = 0.82;
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z);

        if (e.vrm) {
          const s = Math.min(1, dt * 12);
          if (e.windupTimer > 0) {
            this.lerpBossBone(e.vrm, 'spine', -0.15, 0, 0, s);
            this.lerpBossBone(e.vrm, 'leftUpperArm', -1.8, 0, 0.4, s);
            this.lerpBossBone(e.vrm, 'rightUpperArm', -1.8, 0, -0.4, s);
          } else if (isMoving) {
            const sw = Math.sin(this.animTime * 6.5);
            this.lerpBossBone(e.vrm, 'spine', 0.14, sw * 0.08, 0, s);
            this.lerpBossBone(e.vrm, 'leftUpperLeg', -sw * 0.55, 0, 0, s);
            this.lerpBossBone(e.vrm, 'rightUpperLeg', sw * 0.55, 0, 0, s);
            this.lerpBossBone(e.vrm, 'leftLowerLeg', Math.max(0.05, sw * 0.6), 0, 0, s);
            this.lerpBossBone(e.vrm, 'rightLowerLeg', Math.max(0.05, -sw * 0.6), 0, 0, s);
            this.lerpBossBone(e.vrm, 'leftUpperArm', sw * 0.4, 0, 1.1, s);
            this.lerpBossBone(e.vrm, 'rightUpperArm', -sw * 0.4, 0, -1.1, s);
          } else {
            this.lerpBossBone(e.vrm, 'spine', 0.04, 0, 0, s);
            this.lerpBossBone(e.vrm, 'leftUpperArm', 0.1, 0, 1.2, s);
            this.lerpBossBone(e.vrm, 'rightUpperArm', 0.1, 0, -1.2, s);
            this.lerpBossBone(e.vrm, 'leftUpperLeg', 0, 0, 0, s);
            this.lerpBossBone(e.vrm, 'rightUpperLeg', 0, 0, 0, s);
          }
          e.vrm.update(dt);
        }
      }

      const r = Math.hypot(e.position.x, e.position.z);
      if (r > ISLAND_RADIUS - 1.8) {
        const k = (ISLAND_RADIUS - 1.8) / r;
        e.position.x *= k;
        e.position.z *= k;
      }

      const headWorld = e.position.clone();
      headWorld.y += e.type === 'ultimate' ? 2.5 : e.type === 'regular' ? 2.3 : 1.45;
      this.projVec.copy(headWorld).project(camera);
      if (this.projVec.z > 1 || dist > 30) {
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
