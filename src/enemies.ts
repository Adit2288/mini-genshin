import * as THREE from 'three';
import { createToonMaterial } from './toon';
import { getGroundHeight, ISLAND_RADIUS } from './world';
import { ActiveHitEvent, PlayerController } from './player';
import { VfxSystem } from './vfx';

export type EnemyType = 'slime' | 'guard';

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
  auraTimer: number;
  hitFlash: number;
  aiTimer: number;
  hopPhase: number;
  windupTimer: number;
  attackCooldown: number;
  telegraphRing?: THREE.Mesh;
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
  private nextId = 1;
  private projVec = new THREE.Vector3();
  private waveCooldown = 0;

  constructor(scene: THREE.Scene, uiLayer: HTMLElement) {
    this.scene = scene;
    this.uiLayer = uiLayer;
    this.spawnInitialEncounter();
  }

  private spawnInitialEncounter(): void {
    // Positioned right ahead of the player spawn so the scene looks alive on load
    this.spawnSlime(-2.1, -1.6);
    this.spawnSlime(1.8, -2.4);
    this.spawnSlime(-4.2, -4.6);
    this.spawnGuard(3.2, -5.8);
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

    const outerMat = new THREE.MeshPhongMaterial({
      color: 0x38bdf8,
      emissive: 0x4f46e5,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.84,
      shininess: 90,
    });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 14), outerMat);
    body.position.y = 0.65;
    body.scale.set(1.08, 0.85, 1.08);
    body.castShadow = true;
    group.add(body);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xa5f3fc })
    );
    core.position.y = 0.62;
    group.add(core);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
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
      auraTimer: 999,
      hitFlash: 0,
      aiTimer: Math.random() * 2,
      hopPhase: Math.random() * Math.PI * 2,
      windupTimer: 0,
      attackCooldown: 1.5,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
  }

  spawnGuard(x: number, z: number): void {
    const group = new THREE.Group();
    const gy = getGroundHeight(x, z);
    group.position.set(x, gy, z);

    const skinMat = createToonMaterial(0x52525b);
    const furMat = createToonMaterial(0x78350f);
    const maskMat = createToonMaterial(0xf8fafc);
    const hornMat = createToonMaterial(0xe2e8f0);
    const clubMat = createToonMaterial(0x854d0e);

    // Legs
    const legGeo = new THREE.CapsuleGeometry(0.14, 0.55, 4, 8);
    const legL = new THREE.Mesh(legGeo, skinMat);
    legL.position.set(-0.24, 0.45, 0);
    legL.castShadow = true;
    const legR = legL.clone();
    legR.position.x = 0.24;
    group.add(legL, legR);

    // Muscular Torso + Fur Collar
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 1.0, 10), skinMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    group.add(torso);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.14, 7, 12), furMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.65;
    group.add(collar);

    // Masked Head + Horns
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), skinMat);
    head.position.y = 1.98;
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.16), maskMat);
    mask.position.set(0, 1.96, 0.22);
    const visorL = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    visorL.position.set(-0.1, 1.98, 0.3);
    const visorR = visorL.clone();
    visorR.position.x = 0.1;

    const hornGeo = new THREE.ConeGeometry(0.08, 0.42, 6);
    const hornL = new THREE.Mesh(hornGeo, hornMat);
    hornL.position.set(-0.25, 2.22, 0.08);
    hornL.rotation.z = 0.55;
    const hornR = new THREE.Mesh(hornGeo, hornMat);
    hornR.position.set(0.25, 2.22, 0.08);
    hornR.rotation.z = -0.55;
    group.add(head, mask, visorL, visorR, hornL, hornR);

    // Arms + Spiked Wooden Club
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.56, 4, 8), skinMat);
    armL.position.set(-0.54, 1.28, 0.1);
    armL.rotation.z = 0.25;
    const armR = armL.clone();
    armR.position.set(0.54, 1.32, 0.22);
    armR.rotation.set(-0.7, 0, -0.2);

    const club = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.06, 1.35, 8), clubMat);
    club.position.set(0.62, 1.55, 0.72);
    club.rotation.x = Math.PI * 0.35;
    club.castShadow = true;
    group.add(armL, armR, club);

    // Attack Telegraph Ring on ground
    const teleGeo = new THREE.RingGeometry(1.9, 2.2, 28);
    teleGeo.rotateX(-Math.PI / 2);
    const teleMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const teleRing = new THREE.Mesh(teleGeo, teleMat);
    teleRing.position.y = 0.08;
    group.add(teleRing);

    this.scene.add(group);

    const enemy: Enemy = {
      id: this.nextId++,
      type: 'guard',
      name: 'REMNANT GUARD',
      group,
      position: group.position,
      hp: 1650,
      maxHp: 1650,
      radius: 1.0,
      aura: 'none',
      auraTimer: 0,
      hitFlash: 0,
      aiTimer: 0,
      hopPhase: 0,
      windupTimer: 0,
      attackCooldown: 1.6,
      telegraphRing: teleRing,
      hpBarEl: null!,
      hpFillEl: null!,
      auraBadgeEl: null!,
      dead: false,
    };
    this.createEnemyUi(enemy);
    this.enemies.push(enemy);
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

      // Elemental Reaction: Hydro + Electro -> ELECTRO-CHARGED!
      if (hit.element === 'electro' && enemy.aura === 'hydro') {
        vfx.spawnDamagePopup(
          enemy.position.clone().add(new THREE.Vector3(0, 0.7, 0)),
          'ELECTRO-CHARGED!',
          'reaction'
        );
        const bonus = Math.round(240 + Math.random() * 60);
        this.damageEnemy(enemy, bonus, 'electro', vfx);
        vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xd946ef, 14, 6.5);

        // Chain lightning to another nearby enemy
        for (const other of this.enemies) {
          if (other.id !== enemy.id && !other.dead && other.position.distanceTo(enemy.position) < 7.5) {
            vfx.spawnLightning(
              enemy.position.clone().add(new THREE.Vector3(0, 0.8, 0)),
              other.position.clone().add(new THREE.Vector3(0, 0.8, 0))
            );
            this.damageEnemy(other, 195, 'electro', vfx);
            break;
          }
        }
      }

      // Knockback
      if (dist > 0.01) {
        const kb = hit.kind === 'combo3' || hit.kind === 'burstQ' ? 1.05 : 0.4;
        toTarget.normalize();
        enemy.position.x += toTarget.x * kb;
        enemy.position.z += toTarget.z * kb;
      }
    }
    return hitsLanded;
  }

  private damageEnemy(
    enemy: Enemy,
    amount: number,
    popupKind: 'normal' | 'electro',
    vfx: VfxSystem
  ): void {
    if (enemy.dead) return;
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hitFlash = 0.14;
    vfx.spawnDamagePopup(enemy.position, `${amount}`, popupKind);
    vfx.spawnParticles(
      enemy.position.clone().add(new THREE.Vector3(0, 0.9, 0)),
      popupKind === 'electro' ? 0xc084fc : 0x67e8f9,
      8,
      5
    );

    if (enemy.hp <= 0) {
      enemy.dead = true;
      this.defeatedCount++;
      vfx.spawnParticles(enemy.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x38bdf8, 20, 7);
      this.scene.remove(enemy.group);
      enemy.hpBarEl.remove();
      enemy.auraBadgeEl.remove();
    }
  }

  update(dt: number, player: PlayerController, camera: THREE.Camera, vfx: VfxSystem): void {
    // Cleanup dead & check wave respawn
    this.enemies = this.enemies.filter((e) => !e.dead);
    if (this.enemies.length === 0) {
      this.waveCooldown += dt;
      if (this.waveCooldown >= 2.2) {
        this.waveCooldown = 0;
        const angle = Math.random() * Math.PI * 2;
        this.spawnSlime(Math.cos(angle) * 7, Math.sin(angle) * 7);
        this.spawnSlime(Math.cos(angle + 1.2) * 8, Math.sin(angle + 1.2) * 8);
        this.spawnGuard(Math.cos(angle + 2.5) * 9, Math.sin(angle + 2.5) * 9);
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

      // Hit flash feedback
      if (e.hitFlash > 0) {
        e.hitFlash -= dt;
        const s = 1 + e.hitFlash * 0.9;
        e.group.scale.set(s, 1 / s, s);
      } else {
        e.group.scale.setScalar(1);
      }

      e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      if (e.type === 'slime') {
        e.hopPhase += dt * 4.2;
        const hop = Math.max(0, Math.sin(e.hopPhase));
        e.group.scale.set(1 + (1 - hop) * 0.14, 0.88 + hop * 0.24, 1 + (1 - hop) * 0.14);

        if (dist < 16 && dist > 1.6) {
          e.position.x += toPlayer.x * (1.8 + hop * 1.4) * dt;
          e.position.z += toPlayer.z * (1.8 + hop * 1.4) * dt;
        } else if (dist <= 1.7 && e.attackCooldown <= 0) {
          e.attackCooldown = 2.0;
          player.takeDamage(95, vfx);
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z) + hop * 0.42;
      } else {
        // Remnant Guard AI with clear red telegraph before club slam
        if (e.windupTimer > 0) {
          e.windupTimer -= dt;
          if (e.telegraphRing) {
            (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.78;
          }
          if (e.windupTimer <= 0) {
            if (e.telegraphRing) {
              (e.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0;
            }
            vfx.spawnShockwaveRing(e.position, 0xf97316, 2.5, 0.28);
            if (dist < 2.65) {
              player.takeDamage(210, vfx);
            }
            e.attackCooldown = 2.1;
          }
        } else if (dist < 17 && dist > 2.2) {
          e.position.x += toPlayer.x * 2.8 * dt;
          e.position.z += toPlayer.z * 2.8 * dt;
        } else if (dist <= 2.35 && e.attackCooldown <= 0) {
          e.windupTimer = 0.72;
        }
        e.position.y = getGroundHeight(e.position.x, e.position.z);
      }

      // Keep inside island
      const r = Math.hypot(e.position.x, e.position.z);
      if (r > ISLAND_RADIUS - 1.6) {
        const k = (ISLAND_RADIUS - 1.6) / r;
        e.position.x *= k;
        e.position.z *= k;
      }

      // Project floating enemy HP bar
      const headWorld = e.position.clone();
      headWorld.y += e.type === 'guard' ? 2.55 : 1.45;
      this.projVec.copy(headWorld).project(camera);
      if (this.projVec.z > 1 || dist > 26) {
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
