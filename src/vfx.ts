import * as THREE from 'three';
import { getGlowTexture, getSlashTexture } from './toon';
import type { ProjectileHit } from './archery';

interface SlashArc {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  spinSpeed: number;
}

interface Particle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface LightningBolt {
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  age: number;
  maxAge: number;
}

export interface ShurikenHitCallback {
  /** `hit` describes arrows; plain shurikens leave it out. */
  (pos: THREE.Vector3, damage: number, hit?: ProjectileHit): boolean;
}

interface ShurikenProjectile {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  damage: number;
  trailTimer: number;
  onCheckHit: ShurikenHitCallback;
}

interface EnemyOrb {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  damage: number;
  onCheckHitPlayer: (pos: THREE.Vector3, damage: number) => boolean;
}

export type PopupKind = 'normal' | 'electro' | 'nature' | 'fire' | 'reaction' | 'player-hit';

/** A self-contained animation; `update` returns true when it has finished. */
export interface TimedEffect {
  update(dt: number): boolean;
  dispose(): void;
}

interface DamagePopup {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  maxAge: number;
  riseSpeed: number;
}

export class VfxSystem {
  private scene: THREE.Scene;
  private uiLayer: HTMLElement;
  private slashes: SlashArc[] = [];
  private particles: Particle[] = [];
  private rings: ShockRing[] = [];
  private bolts: LightningBolt[] = [];
  private shurikens: ShurikenProjectile[] = [];
  private enemyOrbs: EnemyOrb[] = [];
  private popups: DamagePopup[] = [];
  private effects: TimedEffect[] = [];
  private projVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, uiLayer: HTMLElement, private ripple?: (p: THREE.Vector3, strength: number) => void) {
    this.scene = scene;
    this.uiLayer = uiLayer;
  }

  /** Release effects still in flight when a duel ends. Leave cached weapon models intact. */
  clearRound(): void {
    for (const item of this.effects) item.dispose();
    for (const item of [...this.slashes, ...this.rings]) {
      this.scene.remove(item.mesh);
      item.mesh.geometry.dispose();
      item.mat.dispose();
    }
    for (const item of this.particles) { this.scene.remove(item.sprite); item.mat.dispose(); }
    for (const item of this.bolts) { this.scene.remove(item.line); item.line.geometry.dispose(); item.mat.dispose(); }
    for (const item of this.shurikens) this.scene.remove(item.mesh);
    for (const item of this.popups) item.el.remove();
    this.effects = []; this.slashes = []; this.rings = []; this.particles = [];
    this.bolts = []; this.shurikens = []; this.popups = [];
  }

  spawnSlashArc(
    origin: THREE.Vector3,
    yaw: number,
    tiltZ: number,
    color = 0x38bdf8,
    radius = 2.6,
    duration = 0.24,
    reverse = false
  ): void {
    const geo = new THREE.RingGeometry(radius * 0.42, radius, 30, 1, -Math.PI * 0.55, Math.PI * 1.15);
    geo.rotateX(-Math.PI / 2);

    // Slight HDR tint so UnrealBloomPass makes slashes glow cleanly
    const brightColor = new THREE.Color(color).multiplyScalar(1.55);
    const mat = new THREE.MeshBasicMaterial({
      map: getSlashTexture(),
      color: brightColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    mesh.position.y += 1.05;
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.z = tiltZ;

    this.scene.add(mesh);
    this.slashes.push({
      mesh,
      mat,
      age: 0,
      maxAge: duration,
      spinSpeed: reverse ? -4.8 : 4.8,
    });
  }

  spawnShuriken(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    shurikenTemplate: THREE.Object3D | null,
    damage: number,
    onCheckHit: ShurikenHitCallback
  ): void {
    let mesh: THREE.Object3D;
    if (shurikenTemplate) {
      mesh = shurikenTemplate.clone();
    } else {
      mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
      );
      mesh.scale.set(1, 0.2, 1);
    }

    // Add a subtle glowing core ring so thrown shurikens pop in flight
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 16),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.5, 1.4, 2.0),
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    halo.rotation.x = -Math.PI / 2;
    mesh.add(halo);

    mesh.position.copy(origin);
    mesh.position.y += 1.08;
    this.scene.add(mesh);

    this.shurikens.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(19),
      age: 0,
      maxAge: 1.15,
      damage,
      trailTimer: 0,
      onCheckHit,
    });
  }

  spawnParticles(origin: THREE.Vector3, color = 0x67e8f9, count = 12, speed = 5.5): void {
    const tex = getGlowTexture();
    const hdrColor = new THREE.Color(color).multiplyScalar(1.4);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: hdrColor,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(origin);
      const scale = 0.12 + Math.random() * 0.16;
      sprite.scale.setScalar(scale);

      const theta = Math.random() * Math.PI * 2;
      const up = 0.25 + Math.random() * 0.95;
      const spd = speed * (0.5 + Math.random() * 0.8);
      const vel = new THREE.Vector3(Math.cos(theta) * spd, up * spd, Math.sin(theta) * spd);

      this.scene.add(sprite);
      this.particles.push({
        sprite,
        mat,
        vel,
        age: 0,
        maxAge: 0.3 + Math.random() * 0.28,
        startScale: scale,
      });
    }
  }

  spawnShockwaveRing(origin: THREE.Vector3, color = 0x22d3ee, maxRadius = 5.5, duration = 0.38): void {
    const geo = new THREE.RingGeometry(0.65, 1.0, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    mesh.position.y += 0.14;
    this.scene.add(mesh);
    this.rings.push({ mesh, mat, age: 0, maxAge: duration, maxRadius });
  }

  /** Drops thrown up by the river: water, unless the map says otherwise. */
  splashColor = 0xa8e2ef;

  spawnWaterRipple(point: THREE.Vector3, splash: boolean, strength = .7): void {
    this.ripple?.(point, splash ? 1.62 : strength);
    if (splash || strength > .8) this.spawnParticles(point, this.splashColor, splash ? 10 : 3, splash ? 2.6 : 1.25);
  }

  spawnLightning(from: THREE.Vector3, to: THREE.Vector3, color = 0xc084fc): void {
    const segments = 6;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      if (i > 0 && i < segments) {
        p.x += (Math.random() - 0.5) * 0.7;
        p.y += (Math.random() - 0.5) * 0.6 + 0.25;
        p.z += (Math.random() - 0.5) * 0.7;
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.6),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.bolts.push({ line, mat, age: 0, maxAge: 0.26 });
  }

  spawnDamagePopup(worldPos: THREE.Vector3, text: string, kind: PopupKind = 'normal'): void {
    const el = document.createElement('div');
    el.className = `dmg-popup ${kind}`;
    el.textContent = text;
    this.uiLayer.appendChild(el);

    const pos = worldPos.clone();
    pos.x += (Math.random() - 0.5) * 1.4;
    pos.y += (kind === 'reaction' ? 1.85 : 1.25) + Math.random() * 0.45;
    pos.z += (Math.random() - 0.5) * 1.2;

    this.popups.push({
      el,
      worldPos: pos,
      age: 0,
      maxAge: kind === 'reaction' ? 1.05 : 0.8,
      riseSpeed: kind === 'reaction' ? 1.15 : 1.45,
    });
  }

  spawnEnemyOrb(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    color: number,
    damage: number,
    onCheckHitPlayer: (pos: THREE.Vector3, damage: number) => boolean,
    crescent = false
  ): void {
    const mesh = new THREE.Mesh(
      crescent ? new THREE.TorusGeometry(0.64, 0.086, 5, 18, Math.PI * 1.25) : new THREE.SphereGeometry(0.24, 10, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.55) })
    );
    mesh.position.copy(origin);
    mesh.position.y += 0.9;
    if (crescent) mesh.rotation.set(Math.PI / 2.8, 0, Math.atan2(dir.x, dir.z));
    this.scene.add(mesh);
    this.enemyOrbs.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(11.5),
      age: 0,
      maxAge: 2.2,
      damage,
      onCheckHitPlayer,
    });
  }

  addEffect(create: (scene: THREE.Scene) => TimedEffect): void {
    this.effects.push(create(this.scene));
  }

  update(dt: number, camera: THREE.Camera): void {
    this.effects = this.effects.filter((effect) => {
      if (!effect.update(dt)) return true;
      effect.dispose();
      return false;
    });
    // Enemy Orbs
    for (let i = this.enemyOrbs.length - 1; i >= 0; i--) {
      const orb = this.enemyOrbs[i];
      orb.age += dt;
      orb.mesh.position.addScaledVector(orb.vel, dt);
      const hit = orb.onCheckHitPlayer(orb.mesh.position, orb.damage);
      if (hit || orb.age >= orb.maxAge) {
        if (hit) this.spawnParticles(orb.mesh.position, 0x38bdf8, 8, 4);
        this.scene.remove(orb.mesh);
        orb.mesh.geometry.dispose();
        (orb.mesh.material as THREE.Material).dispose();
        this.enemyOrbs.splice(i, 1);
      }
    }
    // Shurikens
    for (let i = this.shurikens.length - 1; i >= 0; i--) {
      const sh = this.shurikens[i];
      sh.age += dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      sh.mesh.rotation.y += 26 * dt;
      sh.trailTimer += dt;
      if (sh.trailTimer >= 0.04) {
        sh.trailTimer = 0;
        this.spawnParticles(sh.mesh.position, 0x38bdf8, 1, 1.4);
      }

      const hit = sh.onCheckHit(sh.mesh.position, sh.damage);
      if (hit || sh.age >= sh.maxAge) {
        this.scene.remove(sh.mesh);
        this.shurikens.splice(i, 1);
      }
    }

    // Slash arcs
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.slashes.splice(i, 1);
      } else {
        s.mesh.rotateY(s.spinSpeed * dt);
        const grow = 0.85 + t * 0.38;
        s.mesh.scale.set(grow, 1, grow);
        s.mat.opacity = (1 - t) * 0.96;
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) {
        this.scene.remove(p.sprite);
        p.mat.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 9.5 * dt;
        p.sprite.position.addScaledVector(p.vel, dt);
        p.sprite.scale.setScalar(p.startScale * (1 - t * 0.7));
        p.mat.opacity = 1 - t;
      }
    }

    // Shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mat.dispose();
        this.rings.splice(i, 1);
      } else {
        const sc = 0.5 + t * r.maxRadius;
        r.mesh.scale.set(sc, 1, sc);
        r.mat.opacity = (1 - t) * 0.92;
      }
    }

    // Lightning bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      const t = b.age / b.maxAge;
      if (t >= 1) {
        this.scene.remove(b.line);
        b.line.geometry.dispose();
        b.mat.dispose();
        this.bolts.splice(i, 1);
      } else {
        b.mat.opacity = 1 - t;
      }
    }

    // 3D -> 2D Damage popups
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) {
        p.el.remove();
        this.popups.splice(i, 1);
        continue;
      }

      p.worldPos.y += p.riseSpeed * dt;
      this.projVec.copy(p.worldPos).project(camera);
      if (this.projVec.z > 1) {
        p.el.style.display = 'none';
      } else {
        const sx = (this.projVec.x * 0.5 + 0.5) * w;
        const sy = (-this.projVec.y * 0.5 + 0.5) * h;
        p.el.style.display = 'block';
        p.el.style.left = `${sx}px`;
        const top = this.uiLayer.id === 'd-effects' ? Math.max(115, sy) : sy;
        p.el.style.top = `${top}px`;
        const popScale = t < 0.16 ? 0.7 + (t / 0.16) * 0.55 : 1.25 - (t - 0.16) * 0.35;
        p.el.style.transform = `translate(-50%, -50%) scale(${popScale.toFixed(2)})`;
        p.el.style.opacity = t > 0.6 ? `${((1 - t) / 0.4).toFixed(2)}` : '1';
      }
    }
  }
}
