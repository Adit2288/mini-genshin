import * as THREE from 'three';
import { getGlowTexture, getSlashTexture } from './toon';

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

export type PopupKind = 'normal' | 'electro' | 'reaction' | 'player-hit';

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
  private popups: DamagePopup[] = [];
  private projVec = new THREE.Vector3();

  constructor(scene: THREE.Scene, uiLayer: HTMLElement) {
    this.scene = scene;
    this.uiLayer = uiLayer;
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
    const geo = new THREE.RingGeometry(radius * 0.45, radius, 28, 1, -Math.PI * 0.55, Math.PI * 1.15);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicMaterial({
      map: getSlashTexture(),
      color,
      transparent: true,
      opacity: 0.95,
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
      spinSpeed: reverse ? -4.5 : 4.5,
    });
  }

  spawnParticles(origin: THREE.Vector3, color = 0x67e8f9, count = 12, speed = 5.5): void {
    const tex = getGlowTexture();
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(origin);
      const scale = 0.28 + Math.random() * 0.35;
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
        maxAge: 0.32 + Math.random() * 0.28,
        startScale: scale,
      });
    }
  }

  spawnShockwaveRing(origin: THREE.Vector3, color = 0x22d3ee, maxRadius = 5.5, duration = 0.38): void {
    const geo = new THREE.RingGeometry(0.65, 1.0, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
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
      color,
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
    pos.x += (Math.random() - 0.5) * 0.7;
    pos.y += 1.2 + Math.random() * 0.35;
    pos.z += (Math.random() - 0.5) * 0.7;

    this.popups.push({
      el,
      worldPos: pos,
      age: 0,
      maxAge: kind === 'reaction' ? 1.05 : 0.8,
      riseSpeed: kind === 'reaction' ? 1.15 : 1.45,
    });
  }

  update(dt: number, camera: THREE.Camera): void {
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
        const grow = 0.85 + t * 0.35;
        s.mesh.scale.set(grow, 1, grow);
        s.mat.opacity = (1 - t) * 0.95;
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
        r.mat.opacity = (1 - t) * 0.9;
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
        p.el.style.top = `${sy}px`;
        const popScale = t < 0.16 ? 0.7 + (t / 0.16) * 0.55 : 1.25 - (t - 0.16) * 0.35;
        p.el.style.transform = `translate(-50%, -50%) scale(${popScale.toFixed(2)})`;
        p.el.style.opacity = t > 0.6 ? `${((1 - t) / 0.4).toFixed(2)}` : '1';
      }
    }
  }
}
