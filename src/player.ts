import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { LoadedGameAssets } from './assets';
import { createToonMaterial } from './toon';
import { getGroundHeight, ISLAND_RADIUS, Obstacle } from './world';
import { ShurikenHitCallback, VfxSystem } from './vfx';
import { sound } from './audio';

export type AttackKind = 'combo1' | 'combo2' | 'combo3' | 'shuriken' | 'skillE' | 'burstQ';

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
  cdShuriken = 0;
  readonly maxCdShuriken = 0.65;

  facingYaw = Math.PI;
  iFrameTimer = 0;

  private velY = 0;
  private grounded = true;
  private animTime = 0;

  // VRM hero + weapon templates
  private vrm: VRM | null = null;
  private fallbackRig = new THREE.Group();
  private katanaTemplate: THREE.Object3D | null;
  private shurikenTemplate: THREE.Object3D | null;
  private attachedKatana: THREE.Object3D | null = null;

  // Fallback rig pivots (used only if no VRM is loaded)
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
  private comboStep = 0;
  private comboResetTimer = 0;
  private dashTimer = 0;
  private dashDir = new THREE.Vector3();

  private pendingShurikenCallback: ShurikenHitCallback | null = null;

  constructor(scene: THREE.Scene, assets: LoadedGameAssets) {
    this.katanaTemplate = assets.katanaTemplate;
    this.shurikenTemplate = assets.shurikenTemplate;

    this.buildFallbackRig();
    this.group.add(this.fallbackRig);

    if (assets.heroVrm) {
      this.setHeroVrm(assets.heroVrm);
    }

    this.position.set(0, getGroundHeight(0, 7.5), 7.5);
    this.facingYaw = Math.PI;
    this.group.rotation.y = this.facingYaw;
    scene.add(this.group);
  }

  setHeroVrm(vrm: VRM): void {
    if (this.vrm) {
      this.group.remove(this.vrm.scene);
    }
    this.vrm = vrm;
    this.fallbackRig.visible = false;
    vrm.scene.position.set(0, 0, 0);
    this.group.add(vrm.scene);

    // Attach Katana to rightHand bone
    if (this.attachedKatana && this.attachedKatana.parent) {
      this.attachedKatana.parent.remove(this.attachedKatana);
    }
    const rightHand = vrm.humanoid.getNormalizedBoneNode('rightHand');
    if (rightHand) {
      this.attachedKatana = this.createKatanaMesh();
      this.attachedKatana.rotation.set(0, 0, Math.PI / 2);
      this.attachedKatana.position.set(-0.04, 0, 0.02);
      rightHand.add(this.attachedKatana);
    }
  }

  private createKatanaMesh(): THREE.Object3D {
    if (this.katanaTemplate) {
      const k = this.katanaTemplate.clone();
      return k;
    }
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.03, 1.1, 8),
      createToonMaterial(0x67e8f9, { emissive: 0x06b6d4, emissiveIntensity: 0.7 })
    );
    mesh.position.y = 0.5;
    return mesh;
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

  private bone(name: VRMHumanBoneName): THREE.Object3D | null {
    return this.vrm?.humanoid.getNormalizedBoneNode(name) ?? null;
  }

  private lerpBone(name: VRMHumanBoneName, rx: number, ry: number, rz: number, speed: number): void {
    const b = this.bone(name);
    if (!b) return;
    b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, rx, speed);
    b.rotation.y = THREE.MathUtils.lerp(b.rotation.y, ry, speed);
    b.rotation.z = THREE.MathUtils.lerp(b.rotation.z, rz, speed);
  }

  faceToward(targetPos: THREE.Vector3): void {
    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    if (dx * dx + dz * dz > 0.001) {
      this.facingYaw = Math.atan2(dx, dz);
    }
  }

  heal(amount: number, vfx: VfxSystem): void {
    this.hp = Math.min(this.maxHp, this.hp + amount);
    vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x4ade80, 14, 4.5);
  }

  triggerBasicAttack(targetPos?: THREE.Vector3 | null): void {
    if (targetPos) this.faceToward(targetPos);
    if (this.actionKind === 'none') {
      this.startComboAttack();
    } else if (
      (this.actionKind === 'combo1' || this.actionKind === 'combo2') &&
      this.actionTimer > this.actionDuration * 0.34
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
    sound.playSlash(kind === 'combo3' ? 0.85 : 1 + this.comboStep * 0.12);
  }

  triggerShurikenThrow(onHit: ShurikenHitCallback, targetPos?: THREE.Vector3 | null): boolean {
    if (this.cdShuriken > 0) return false;
    if (targetPos) this.faceToward(targetPos);
    this.cdShuriken = this.maxCdShuriken;
    this.pendingShurikenCallback = onHit;
    this.actionKind = 'shuriken';
    this.actionTimer = 0;
    this.actionDuration = 0.28;
    this.hitTriggered = false;
    this.queuedCombo = false;
    sound.playShuriken();
    return true;
  }

  triggerSkillE(onHit: ShurikenHitCallback, targetPos?: THREE.Vector3 | null): boolean {
    if (this.cdSkillE > 0) return false;
    if (targetPos) this.faceToward(targetPos);
    this.cdSkillE = this.maxCdSkillE;
    this.pendingShurikenCallback = onHit;
    this.actionKind = 'skillE';
    this.actionTimer = 0;
    this.actionDuration = 0.44;
    this.hitTriggered = false;
    this.queuedCombo = false;
    sound.playSlash(0.75);
    sound.playShuriken();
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
    this.iFrameTimer = 0.75;
    sound.playBurst();
    return true;
  }

  triggerDash(moveDir: THREE.Vector3, vfx: VfxSystem): boolean {
    if (this.cdDash > 0 || this.stamina < 20) return false;
    this.cdDash = this.maxCdDash;
    this.stamina = Math.max(0, this.stamina - 22);
    this.dashTimer = 0.22;
    this.iFrameTimer = 0.32;
    if (moveDir.lengthSq() > 0.01) {
      this.dashDir.copy(moveDir).normalize();
      this.facingYaw = Math.atan2(this.dashDir.x, this.dashDir.z);
    } else {
      this.dashDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    }
    sound.playDash();
    vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0x67e8f9, 12, 4.5);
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
    vfx.spawnDamagePopup(
      this.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
      `-${amount}`,
      'player-hit'
    );
    if (this.hp === 0) {
      this.hp = this.maxHp;
      vfx.spawnShockwaveRing(this.position, 0x4ade80, 3.4, 0.4);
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
    this.cdShuriken = Math.max(0, this.cdShuriken - dt);
    this.iFrameTimer = Math.max(0, this.iFrameTimer - dt);
    this.stamina = Math.min(this.maxStamina, this.stamina + 16 * dt);

    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0 && this.actionKind === 'none') {
        this.comboStep = 0;
      }
    }

    let emittedHit: ActiveHitEvent | null = null;
    const isMoving = moveInput.lengthSq() > 0.001;

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.position.addScaledVector(this.dashDir, 15.8 * dt);
    } else if (this.actionKind === 'none' && isMoving) {
      const targetYaw = Math.atan2(moveInput.x, moveInput.z);
      let diff = targetYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingYaw += diff * Math.min(1, dt * 14);
      this.position.addScaledVector(moveInput, 7.8 * dt);
    } else if (this.actionKind !== 'none' && this.actionTimer < 0.14) {
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      const lungeSpeed = this.actionKind === 'combo3' || this.actionKind === 'skillE' ? 5.2 : 2.0;
      this.position.addScaledVector(fwd, lungeSpeed * dt);
    }

    // Clamp to island & push out of obstacles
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

    const groundY = getGroundHeight(this.position.x, this.position.z);
    this.velY -= 21 * dt;
    this.position.y += this.velY * dt;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velY = 0;
      this.grounded = true;
    }

    this.group.rotation.y = this.facingYaw;

    // Combat execution
    if (this.actionKind !== 'none') {
      this.actionTimer += dt;
      const progress = Math.min(1, this.actionTimer / this.actionDuration);
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));

      if (!this.hitTriggered && progress >= 0.3) {
        this.hitTriggered = true;
        if (this.actionKind === 'combo1') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.14, 0x38bdf8, 2.7, 0.22, false);
          emittedHit = {
            kind: 'combo1',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.3,
            arcCos: -0.1,
            damage: 195,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo2') {
          vfx.spawnSlashArc(this.position, this.facingYaw, -0.24, 0x67e8f9, 2.9, 0.22, true);
          emittedHit = {
            kind: 'combo2',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.4,
            arcCos: -0.1,
            damage: 235,
            element: 'physical',
          };
        } else if (this.actionKind === 'combo3') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.05, 0x22d3ee, 3.5, 0.28, false);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.5), 0x67e8f9, 12, 5);
          emittedHit = {
            kind: 'combo3',
            origin: this.position.clone(),
            forward: fwd,
            range: 3.9,
            arcCos: -0.35,
            damage: 360,
            element: 'physical',
          };
        } else if (this.actionKind === 'shuriken' && this.pendingShurikenCallback) {
          vfx.spawnShuriken(
            this.position.clone().addScaledVector(fwd, 0.6),
            fwd,
            this.shurikenTemplate,
            165,
            this.pendingShurikenCallback
          );
        } else if (this.actionKind === 'skillE') {
          vfx.spawnSlashArc(this.position, this.facingYaw, 0.08, 0xc084fc, 4.3, 0.34, false);
          vfx.spawnShockwaveRing(this.position.clone().addScaledVector(fwd, 1.4), 0xa855f7, 4.5, 0.35);
          vfx.spawnParticles(this.position.clone().addScaledVector(fwd, 1.6), 0xd8b4fe, 18, 7);
          // Also fan out 3 spinning Electro Shurikens!
          if (this.pendingShurikenCallback) {
            for (const ang of [-0.26, 0, 0.26]) {
              const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
              vfx.spawnShuriken(
                this.position.clone().addScaledVector(dir, 0.6),
                dir,
                this.shurikenTemplate,
                210,
                this.pendingShurikenCallback
              );
            }
          }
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
          vfx.spawnShockwaveRing(this.position, 0x38bdf8, 8.0, 0.54);
          vfx.spawnShockwaveRing(this.position, 0xc084fc, 6.0, 0.44);
          vfx.spawnParticles(this.position.clone().add(new THREE.Vector3(0, 1, 0)), 0x67e8f9, 30, 9);
          emittedHit = {
            kind: 'burstQ',
            origin: this.position.clone(),
            forward: fwd,
            range: 7.8,
            arcCos: -1.0,
            damage: 780,
            element: 'electro',
          };
        }
      }

      this.animatePose(dt, isMoving, progress);

      if (this.actionTimer >= this.actionDuration) {
        if (this.queuedCombo) {
          this.startComboAttack();
        } else {
          this.actionKind = 'none';
        }
      }
    } else {
      this.animatePose(dt, isMoving, 0);
    }

    if (this.vrm) {
      this.vrm.update(dt);
    }

    return emittedHit;
  }

  private animatePose(dt: number, isMoving: boolean, attackProgress: number): void {
    const s = Math.min(1, dt * 16);
    const t = this.animTime;

    if (this.vrm) {
      // Real VRoid humanoid skeleton animation + SpringBones!
      if (this.actionKind !== 'none') {
        const ease = Math.sin(attackProgress * Math.PI);
        if (this.actionKind === 'combo1') {
          this.lerpBone('spine', 0.16, -0.55 + attackProgress * 1.15, 0, s * 1.6);
          this.lerpBone('rightUpperArm', -0.85, -0.7 + attackProgress * 1.9, -0.65, s * 1.8);
          this.lerpBone('rightLowerArm', -0.35, 0, 0, s * 1.6);
          this.lerpBone('leftUpperArm', 0.25, 0.35, 1.05, s);
        } else if (this.actionKind === 'combo2') {
          this.lerpBone('spine', 0.18, 0.65 - attackProgress * 1.25, 0, s * 1.6);
          this.lerpBone('rightUpperArm', -0.85, 1.1 - attackProgress * 2.1, -0.75, s * 1.8);
          this.lerpBone('rightLowerArm', -0.35, 0, 0, s * 1.6);
          this.lerpBone('leftUpperArm', 0.25, 0.35, 1.05, s);
        } else if (this.actionKind === 'combo3' || this.actionKind === 'skillE') {
          this.lerpBone('spine', 0.24, attackProgress * Math.PI * 1.4, 0, s * 1.5);
          this.lerpBone('rightUpperArm', -1.0, 0.3, -0.45, s * 1.6);
          this.lerpBone('leftUpperArm', -0.3, 0, 0.75, s * 1.4);
        } else if (this.actionKind === 'shuriken') {
          this.lerpBone('spine', 0.14, -0.35 + attackProgress * 0.7, 0, s * 1.8);
          this.lerpBone('leftUpperArm', -1.15 + attackProgress * 0.9, 0.2, 0.55, s * 1.8);
          this.lerpBone('rightUpperArm', 0.2, 0, -1.15, s);
        } else if (this.actionKind === 'burstQ') {
          this.lerpBone('spine', 0.22 * ease, 0, 0, s * 1.4);
          this.lerpBone('rightUpperArm', -2.0 + attackProgress * 2.1, 0, -0.45, s * 1.5);
          this.lerpBone('leftUpperArm', -1.3 + attackProgress * 1.4, 0, 0.55, s * 1.5);
        }
        this.lerpBone('leftUpperLeg', -0.25, 0, 0, s);
        this.lerpBone('rightUpperLeg', 0.25, 0, 0, s);
        this.lerpBone('leftLowerLeg', 0.35, 0, 0, s);
        this.lerpBone('rightLowerLeg', 0.35, 0, 0, s);
        return;
      }

      if (!this.grounded) {
        this.lerpBone('spine', 0.12, 0, 0, s);
        this.lerpBone('leftUpperArm', -0.45, 0, 0.75, s);
        this.lerpBone('rightUpperArm', -0.45, 0, -0.75, s);
        this.lerpBone('leftUpperLeg', -0.65, 0, 0, s);
        this.lerpBone('leftLowerLeg', 0.95, 0, 0, s);
        this.lerpBone('rightUpperLeg', 0.2, 0, 0, s);
        this.lerpBone('rightLowerLeg', 0.45, 0, 0, s);
        return;
      }

      if (isMoving || this.dashTimer > 0) {
        const spd = this.dashTimer > 0 ? 17 : 10.5;
        const swing = Math.sin(t * spd);
        this.lerpBone('spine', 0.18, swing * 0.08, 0, s);
        this.lerpBone('head', -0.1, 0, 0, s);
        this.lerpBone('leftUpperLeg', -swing * 0.72, 0, 0, s * 1.5);
        this.lerpBone('rightUpperLeg', swing * 0.72, 0, 0, s * 1.5);
        this.lerpBone('leftLowerLeg', Math.max(0.08, swing * 0.78), 0, 0, s * 1.5);
        this.lerpBone('rightLowerLeg', Math.max(0.08, -swing * 0.78), 0, 0, s * 1.5);
        this.lerpBone('leftUpperArm', swing * 0.55, 0, 1.18, s * 1.3);
        this.lerpBone('leftLowerArm', -0.3, 0, 0, s);
        this.lerpBone('rightUpperArm', -swing * 0.35 + 0.15, 0, -1.18, s * 1.3);
        this.lerpBone('rightLowerArm', -0.3, 0, 0, s);
      } else {
        const breath = Math.sin(t * 2.2);
        this.lerpBone('spine', 0.03 + breath * 0.02, 0, 0, s);
        this.lerpBone('head', breath * 0.02, 0, 0, s);
        this.lerpBone('leftUpperArm', 0.06, 0, 1.24, s);
        this.lerpBone('leftLowerArm', -0.15, 0, 0, s);
        this.lerpBone('rightUpperArm', 0.08 + breath * 0.03, 0, -1.24, s);
        this.lerpBone('rightLowerArm', -0.2, 0, 0, s);
        this.lerpBone('leftUpperLeg', 0, 0, 0, s);
        this.lerpBone('rightUpperLeg', 0, 0, 0, s);
        this.lerpBone('leftLowerLeg', 0.04, 0, 0, s);
        this.lerpBone('rightLowerLeg', 0.04, 0, 0, s);
      }
      return;
    }

    // Fallback primitive animation if VRM is absent
    if (this.actionKind !== 'none') {
      this.fbBody.rotation.set(0.18, -0.5 + attackProgress * 1.2, 0);
      this.fbRightArm.rotation.set(-1.3, -0.8 + attackProgress * 1.8, 0.7);
    } else if (isMoving) {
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
