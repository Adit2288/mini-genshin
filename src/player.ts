import * as THREE from 'three';
import { createToonMaterial } from './toon';
import { getGroundHeight, ISLAND_RADIUS, Obstacle } from './world';
import { VfxSystem } from './vfx';

export type AttackKind = 'combo1' | 'combo2' | 'combo3' | 'skillE' | 'burstQ';

export interface ActiveHitEvent {
  kind: AttackKind;
  origin: THREE.Vector3;
  forward: THREE.Vector3;
  range: number;
  arcCos: number;
  damage: number;
  element: 'physical' | 'electro';
}

export class PlayerController {
  readonly group = new THREE.Group();
  readonly position = this.group.position;

  hp = 2350;
  maxHp = 2350;
  stamina = 100;
  maxStamina = 100;

  cdSkillE = 0;
  readonly maxCdSkillE = 4.0;
  cdBurstQ = 0;
  readonly maxCdBurstQ = 9.0;
  cdDash = 0;
  readonly maxCdDash = 1.0;

  facingYaw = 0;
  iFrameTimer = 0;

  private velY = 0;
  private grounded = true;
  private animTime = 0;

  // Rig parts for procedural animation
  private bodyPivot = new THREE.Group();
  private headGroup = new THREE.Group();
  private capeMesh!: THREE.Mesh;
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();

  // Combat state machine
  private actionKind: AttackKind | 'none' = 'none';
  private actionTimer = 0;
  private actionDuration = 0;
  private hitTriggered = false;
  private queuedCombo = false;
  private comboStep = 0;
  private comboResetTimer = 0;

  private dashTimer = 0;
  private dashDir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.buildCharacterMesh();
    this.position.set(0, getGroundHeight(0, 5.5), 5.5);
    this.facingYaw = Math.PI; // Face toward center / enemies (-Z)
    this.group.rotation.y = this.facingYaw;
    scene.add(this.group);
  }

  private buildCharacterMesh(): void {
    const skinMat = createToonMaterial(0xfde2c8);
    const hairMat = createToonMaterial(0x4f392d);
    const tealMat = createToonMaterial(0x0d9488);
    const darkTealMat = createToonMaterial(0x115e59);
    const whiteMat = createToonMaterial(0xf8fafc);
    const goldMat = createToonMaterial(0xfbbf24);
    const bootMat = createToonMaterial(0x334155);
    const swordMat = createToonMaterial(0x67e8f9, {
      emissive: 0x06b6d4,
      emissiveIntensity: 0.75,
    });

    this.group.add(this.bodyPivot);

    // Torso (white & teal tunic)
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.72, 10), whiteMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.25, 0.44, 10), tealMat);
    vest.position.y = 1.12;
    vest.castShadow = true;
    this.bodyPivot.add(vest);

    // Skirt / Coat tails
    const coat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.42, 0.46, 10, 1, true, Math.PI * 0.15, Math.PI * 1.7),
      tealMat
    );
    coat.position.y = 0.68;
    coat.material.side = THREE.DoubleSide;
    coat.castShadow = true;
    this.bodyPivot.add(coat);

    // Belt + Gold emblem
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.08, 10), darkTealMat);
    belt.position.y = 0.85;
    this.bodyPivot.add(belt);
    const buckle = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), goldMat);
    buckle.position.set(0, 0.85, 0.27);
    this.bodyPivot.add(buckle);

    // Flowing scarf/cape
    const capeGeo = new THREE.BoxGeometry(0.56, 0.92, 0.05);
    capeGeo.translate(0, -0.46, 0);
    this.capeMesh = new THREE.Mesh(capeGeo, tealMat);
    this.capeMesh.position.set(0, 1.38, -0.22);
    this.capeMesh.rotation.x = 0.18;
    this.capeMesh.castShadow = true;
    this.bodyPivot.add(this.capeMesh);

    // Head + Stylized Hair
    this.headGroup.position.set(0, 1.58, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), skinMat);
    head.castShadow = true;
    this.headGroup.add(head);

    const hairCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.265, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      hairMat
    );
    hairCrown.rotation.x = -0.25;
    hairCrown.position.y = 0.03;
    this.headGroup.add(hairCrown);

    const bangs = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 5), hairMat);
    bangs.position.set(0, 0.08, 0.2);
    bangs.rotation.x = Math.PI * 0.72;
    this.headGroup.add(bangs);

    // Eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), eyeMat);
    eyeL.position.set(-0.085, -0.01, 0.22);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.085;
    this.headGroup.add(eyeL, eyeR);
    this.bodyPivot.add(this.headGroup);

    // Left Arm + Pauldron
    this.leftArmPivot.position.set(-0.32, 1.32, 0);
    const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), whiteMat);
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.42, 4, 8), whiteMat);
    armL.position.y = -0.26;
    armL.castShadow = true;
    this.leftArmPivot.add(pauldronL, armL);
    this.bodyPivot.add(this.leftArmPivot);

    // Right Arm + Glowing Crystal Sword
    this.rightArmPivot.position.set(0.32, 1.32, 0);
    const pauldronR = pauldronL.clone();
    const armR = armL.clone();
    this.rightArmPivot.add(pauldronR, armR);

    const swordGroup = new THREE.Group();
    swordGroup.position.set(0, -0.52, 0.06);
    swordGroup.rotation.x = Math.PI * 0.42;

    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 6), goldMat);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.07), goldMat);
    guard.position.y = 0.12;
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.065, 1.15, 4), swordMat);
    blade.position.y = 0.72;
    blade.scale.set(0.45, 1, 1.1);
    blade.castShadow = true;

    swordGroup.add(hilt, guard, blade);
    this.rightArmPivot.add(swordGroup);
    this.bodyPivot.add(this.rightArmPivot);

    // Legs & Boots
    this.leftLegPivot.position.set(-0.13, 0.68, 0);
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), skinMat);
    legL.position.y = -0.24;
    const bootL = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.34, 8), bootMat);
    bootL.position.y = -0.48;
    bootL.castShadow = true;
    this.leftLegPivot.add(legL, bootL);

    this.rightLegPivot.position.set(0.13, 0.68, 0);
    const legR = legL.clone();
    const bootR = bootL.clone();
    this.rightLegPivot.add(legR, bootR);

    this.bodyPivot.add(this.leftLegPivot, this.rightLegPivot);
  }

  triggerBasicAttack(): void {
    if (this.actionKind === 'none') {
      this.startComboAttack();
    } else if (
      (this.actionKind === 'combo1' || this.actionKind === 'combo2') &&
      this.actionTimer > this.actionDuration * 0.35
    ) {
      this.queuedCombo = true;
    }
  }

  private startComboAttack(): void {
    this.comboStep = (this.comboStep % 3) + 1;
    const kind: AttackKind =
      this.comboStep === 1 ? 'combo1' : this.comboStep === 2 ? 'combo2' : 'combo3';
    this.actionKind = kind;
    this.actionTimer = 0;
    this.actionDuration = kind === 'combo3' ? 0.42 : 0.3;
    this.hitTriggered = false;
    this.queuedCombo = false;
    this.comboResetTimer = 1.1;
  }

  triggerSkillE(): boolean {
    if (this.cdSkillE > 0) return false;
    this.cdSkillE = this.maxCdSkillE;
    this.actionKind = 'skillE';
    this.actionTimer = 0;
    this.actionDuration = 0.44;
    this.hitTriggered = false;
    this.queuedCombo = false;
    return true;
  }

  triggerBurstQ(): boolean {
    if (this.cdBurstQ > 0) return false;
    this.cdBurstQ = this.maxCdBurstQ;
    this.actionKind = 'burstQ';
    this.actionTimer = 0;
    this.actionDuration = 0.65;
    this.hitTriggered = false;
    this.queuedCombo = false;
    this.velY = 5.4;
    this.grounded = false;
    this.iFrameTimer = 0.7;
    return true;
  }

  triggerDash(moveDir: THREE.Vector3, vfx: VfxSystem): boolean {
    if (this.cdDash > 0 || this.stamina < 20) return false;
    this.cdDash = this.maxCdDash;
    this.stamina = Math.max(0, this.stamina - 22);
    this.dashTimer = 0.22;
    this.iFrameTimer = 0.3;
    if (moveDir.lengthSq() > 0.01) {
      this.dashDir.copy(moveDir).normalize();
      this.facingYaw = Math.atan2(this.dashDir.x, this.dashDir.z);
    } else {
      this.dashDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    }
    vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x67e8f9, 10, 4.5);
    return true;
  }

  jump(): void {
    if (this.grounded) {
      this.velY = 8.4;
      this.grounded = false;
    }
  }

  takeDamage(amount: number, vfx: VfxSystem): void {
    if (this.iFrameTimer > 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.iFrameTimer = 0.45;
    vfx.spawnDamagePopup(this.position.clone().add(new THREE.Vector3(0, 1.3, 0)), `-${amount}`, 'player-hit');
    if (this.hp === 0) {
      // Auto-revive in sandbox so the student can keep testing smoothly
      this.hp = this.maxHp;
      vfx.spawnShockwaveRing(this.position, 0x4ade80, 3.2, 0.4);
    }
  }

  update(
    dt: number,
    moveInput: THREE.Vector3,
    obstacles: Obstacle[],
    vfx: VfxSystem
  ): ActiveHitEvent | null {
    this.animTime += dt;
    this.cdSkillE = Math.max(0, this.cdSkillE - dt);
    this.cdBurstQ = Math.max(0, this.cdBurstQ - dt);
    this.cdDash = Math.max(0, this.cdDash - dt);
    this.iFrameTimer = Math.max(0, this.iFrameTimer - dt);
    this.stamina = Math.min(this.maxStamina, this.stamina + 16 * dt);

    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0 && this.actionKind === 'none') {
        this.comboStep = 0;
      }
    }

    let emittedHit: ActiveHitEvent | null = null;

    // Movement
    const isMoving = moveInput.lengthSq() > 0.001;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.position.addScaledVector(this.dashDir, 15.5 * dt);
    } else if (this.actionKind === 'none' && isMoving) {
      const targetYaw = Math.atan2(moveInput.x, moveInput.z);
      let diff = targetYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingYaw += diff * Math.min(1, dt * 14);
      this.position.addScaledVector(moveInput, 7.6 * dt);
    } else if (this.actionKind !== 'none' && this.actionTimer < 0.14) {
      // Subtle forward combat step
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      const lungeSpeed = this.actionKind === 'combo3' || this.actionKind === 'skillE' ? 5.2 : 2.2;
      this.position.addScaledVector(fwd, lungeSpeed * dt);
    }

    // Clamp to island & push out of pillars/trees
    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    const maxR = ISLAND_RADIUS - 1.2;
    if (distFromCenter > maxR) {
      const ratio = maxR / distFromCenter;
      this.position.x *= ratio;
      this.position.z *= ratio;
    }
    for (const obs of obstacles) {
      const dx = this.position.x - obs.x;
      const dz = this.position.z - obs.z;
      const dist = Math.hypot(dx, dz);
      const minD = obs.radius + 0.45;
      if (dist < minD && dist > 0.0001) {
        const push = (minD - dist) / dist;
        this.position.x += dx * push;
        this.position.z += dz * push;
      }
    }

    // Gravity & terrain height
    const groundY = getGroundHeight(this.position.x, this.position.z);
    this.velY -= 21 * dt;
    this.position.y += this.velY * dt;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velY = 0;
      this.grounded = true;
    }

    this.group.rotation.y = this.facingYaw;

    // Combat timing & VFX
    if (this.actionKind !== 'none') {
      this.actionTimer += dt;
      const progress = Math.min(1, this.actionTimer / this.actionDuration);
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));

      if (!this.hitTriggered && progress >= 0.32) {
        this.hitTriggered = true;
        if (this.actionKind === 'combo1') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.14, 0x38bdf8, 2.7, 0.22, false);
          emittedHit = {
            kind: 'combo1',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.3,
            arcCos: -0.1,
            damage: 185,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo2') {
          vfx.spawnSlashArc(this.position, this.facingYaw, -0.25, 0x67e8f9, 2.9, 0.22, true);
          emittedHit = {
            kind: 'combo2',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.4,
            arcCos: -0.1,
            damage: 225,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo3') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.05, 0x22d3ee, 3.4, 0.28, false);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.5), 0x67e8f9, 10, 5);
          emittedHit = {
            kind: 'combo3',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.8,
            arcCos: -0.35,
            damage: 340,
            element: 'physical',
          };
        } else if (this.actionKind === 'skillE') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.08, 0xc084fc, 4.2, 0.34, false);
          vfx.spawnShockwaveRing(this.position.clone().addScaledVector(fwd, 1.4), 0xa855f7, 4.5, 0.35);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.6), 0xd8b4fe, 18, 7);
          emittedHit = {
            kind: 'skillE',
            origin: this.position.clone(),
            forward: fwd,
            range: 4.8,
            arcCos: -0.5,
            damage: 428,
            element: 'electro',
          };
        } else if (this.actionKind === 'burstQ') {
          vfx.spawnShockwaveRing(this.position, 0x38bdf8, 7.8, 0.52);
          vfx.spawnShockwaveRing(this.position, 0xc084fc, 5.8, 0.42);
          vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 1, 0)), 0x67e8f9, 28, 9);
          emittedHit = {
            kind: 'burstQ',
            origin: this.position.clone(),
            forward: fwd,
            range: 7.5,
            arcCos: -1.0, // full 360 AoE
            damage: 760,
            element: 'electro',
          };
        }
      }

      this.animateCombatPose(progress);

      if (this.actionTimer >= this.actionDuration) {
        if (this.queuedCombo) {
          this.startComboAttack();
        } else {
          this.actionKind = 'none';
        }
      }
    } else {
      this.animateLocomotion(isMoving);
    }

    return emittedHit;
  }

  private animateLocomotion(isMoving: boolean): void {
    const t = this.animTime;
    if (!this.grounded) {
      this.bodyPivot.rotation.set(0.1, 0, 0);
      this.leftArmPivot.rotation.set(-0.6, 0, -0.35);
      this.rightArmPivot.rotation.set(-0.8, 0, 0.35);
      this.leftLegPivot.rotation.x = 0.55;
      this.rightLegPivot.rotation.x = -0.35;
      this.capeMesh.rotation.x = 0.85;
      return;
    }

    if (isMoving || this.dashTimer > 0) {
      const speed = this.dashTimer > 0 ? 18 : 11;
      const swing = Math.sin(t * speed);
      this.bodyPivot.position.y = Math.abs(Math.cos(t * speed)) * 0.06;
      this.bodyPivot.rotation.set(0.16, 0, 0);
      this.leftLegPivot.rotation.x = swing * 0.78;
      this.rightLegPivot.rotation.x = -swing * 0.78;
      this.leftArmPivot.rotation.set(-swing * 0.65, 0, -0.15);
      this.rightArmPivot.rotation.set(swing * 0.45 - 0.35, 0, 0.25);
      this.capeMesh.rotation.x = 0.58 + Math.sin(t * 14) * 0.14;
    } else {
      // Calm breathing idle
      const breath = Math.sin(t * 2.4);
      this.bodyPivot.position.y = breath * 0.02;
      this.bodyPivot.rotation.set(0, 0, 0);
      this.leftLegPivot.rotation.x = 0;
      this.rightLegPivot.rotation.x = 0;
      this.leftArmPivot.rotation.set(0.05 + breath * 0.04, 0, -0.12);
      this.rightArmPivot.rotation.set(-0.35 + breath * 0.04, 0, 0.18);
      this.capeMesh.rotation.x = 0.18 + Math.sin(t * 3.1) * 0.05;
    }
  }

  private animateCombatPose(p: number): void {
    const ease = Math.sin(p * Math.PI);
    this.capeMesh.rotation.x = 0.5 + ease * 0.45;
    if (this.actionKind === 'combo1') {
      this.bodyPivot.rotation.set(0.18, -0.5 + p * 1.1, 0);
      this.rightArmPivot.rotation.set(-1.3, -1.0 + p * 2.1, 0.9);
      this.leftArmPivot.rotation.set(0.4, 0, -0.4);
    } else if (this.actionKind === 'combo2') {
      this.bodyPivot.rotation.set(0.18, 0.6 - p * 1.2, 0);
      this.rightArmPivot.rotation.set(-1.3, 1.1 - p * 2.2, 0.7);
      this.leftArmPivot.rotation.set(0.4, 0, -0.5);
    } else if (this.actionKind === 'combo3' || this.actionKind === 'skillE') {
      this.bodyPivot.rotation.set(0.24, p * Math.PI * 2, 0);
      this.rightArmPivot.rotation.set(-1.45, 0, 1.1);
      this.leftArmPivot.rotation.set(-0.5, 0, -0.6);
    } else if (this.actionKind === 'burstQ') {
      this.bodyPivot.rotation.set(0.22 * ease, 0, 0);
      this.rightArmPivot.rotation.set(-2.4 + p * 2.5, 0, 0.25);
      this.leftArmPivot.rotation.set(-1.2 + p * 1.3, 0, -0.4);
    }
  }
}
