import * as THREE from 'three';
import type { ProjectileHit } from './archery';
import { heavyWeapon } from './heavyHeroes';
import { sound } from './audio';
import { getGroundHeight } from './terrain';
import { beam, clamp01, Effect, GroundField, lightning, spikeField, surfaceY } from './ultimates';
import type { ShurikenHitCallback, VfxSystem } from './vfx';

/** Everything the powers of Halvar and Durgan put into the world. */

const SKY = 0x9be7ff;
const FORGE = 0xffa040;

/** Bolts that fade within a moment. */
class Bolts {
  private live: { mesh: THREE.Mesh; born: number }[] = [];
  constructor(private readonly root: THREE.Object3D, private readonly drop: (o: THREE.Object3D) => void, private readonly life = 0.18) {}

  add(from: THREE.Vector3, to: THREE.Vector3, now: number, color = SKY): void {
    const mesh = lightning(from, to, color);
    this.root.add(mesh);
    this.live.push({ mesh, born: now });
  }

  update(now: number): void {
    this.live = this.live.filter(({ mesh, born }) => {
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - (now - born) / this.life;
      if (now - born < this.life) return true;
      this.drop(mesh);
      return false;
    });
  }
}

const above = (p: THREE.Vector3, height = 13) => p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, height, (Math.random() - 0.5) * 4));

/** A spinning weapon that passes through enemies. With `home` it comes back, and hits again on the way. */
export class ThrownWeapon extends Effect {
  static readonly OUT = 0.45;
  static readonly SPEED = 24;
  done = false;
  private readonly weapon: THREE.Group;
  private readonly position: THREE.Vector3;
  private readonly hit: ProjectileHit;
  private returning = false;

  constructor(scene: THREE.Scene, from: THREE.Vector3, private readonly direction: THREE.Vector3, private readonly damage: number,
    private readonly onHit: ShurikenHitCallback, private readonly vfx: VfxSystem, private readonly hand: (() => THREE.Vector3) | null) {
    super(scene);
    this.weapon = heavyWeapon(hand ? 'hammer' : 'hatchet');
    this.weapon.scale.setScalar(hand ? 1.15 : 1.3);
    this.position = from.clone();
    this.hit = { element: hand ? 'electro' : 'physical', pierce: true, heavy: true, direction: this.direction.normalize(), struck: new Set() };
    this.weapon.rotation.order = 'YXZ';
    this.weapon.rotation.y = Math.atan2(direction.x, direction.z);
    this.weapon.position.copy(from);
    this.root.add(this.weapon);
  }

  /** Back in the hand at once. */
  recall(): void { this.done = true; }

  protected tick(dt: number): boolean {
    if (!this.hand && this.t > 0.6) this.done = true;
    if (this.done) return true;
    if (this.hand && !this.returning && this.t >= ThrownWeapon.OUT) {
      this.returning = true;
      this.hit.struck.clear();
    }
    // Short steps, so that nobody is skipped.
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.016) {
      const step = Math.min(left, 0.016) * ThrownWeapon.SPEED * (this.returning ? 1.25 : 1);
      if (this.returning) {
        const way = this.hand!().sub(this.position);
        if (way.length() <= step + 0.3) {
          sound.playHit(true);
          this.done = true;
          return true;
        }
        this.direction.copy(way.normalize());
      }
      this.position.addScaledVector(this.direction, step);
      this.position.y = Math.max(this.position.y, getGroundHeight(this.position.x, this.position.z) + 0.6);
      if (this.onHit(this.position, this.damage, this.hit)) this.vfx.spawnParticles(this.position, this.hand ? SKY : FORGE, 8, 5);
    }
    this.weapon.position.copy(this.position);
    this.weapon.rotation.x += dt * 24;
    // Never circles for ever, should the hero outrun it.
    return this.t > 2.5 && (this.done = true);
  }
}

/** Bolts strike all over a circle. `onWave` is called with each clap. */
export class TempestCall extends Effect {
  static readonly WAVES = 5;
  static readonly GAP = 0.24;
  private readonly field: GroundField;
  private readonly bolts = new Bolts(this.root, (o) => this.discard(o));
  private wave = 0;

  constructor(scene: THREE.Scene, private readonly center: THREE.Vector3, private readonly radius: number, private readonly onWave: (index: number) => void, private readonly vfx: VfxSystem) {
    super(scene);
    this.field = new GroundField(center, radius, 0x3f9be8);
    this.root.add(this.field.mesh);
  }

  protected tick(): boolean {
    const { u } = this.field;
    const end = TempestCall.WAVES * TempestCall.GAP;
    u.uTime.value = this.t;
    u.uSwirl.value = 0.8 * (1 - clamp01((this.t - end) * 3));
    u.uFill.value = u.uSwirl.value * 0.6;
    while (this.wave < TempestCall.WAVES && this.t >= this.wave * TempestCall.GAP) {
      for (let i = 0; i < 4; i++) {
        const a = (this.wave * 4 + i) * 2.39996;
        const r = this.radius * (0.3 + 0.62 * ((i * 0.37 + this.wave * 0.23) % 1));
        const foot = new THREE.Vector3(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
        foot.y = surfaceY(foot.x, foot.z);
        this.bolts.add(above(foot), foot, this.t);
        this.vfx.spawnParticles(foot, SKY, 3, 5);
      }
      if (this.wave % 2 === 0) sound.playThunder(0.45, this.center);
      else sound.playElectroCharged(this.center);
      this.onWave(this.wave++);
    }
    this.bolts.update(this.t);
    return this.t > end + 0.4;
  }
}

/** One bolt from the sky and a wave along the ground, where a hammer lands. */
export class ThunderLanding extends Effect {
  private readonly field: GroundField;
  private readonly bolts = new Bolts(this.root, (o) => this.discard(o), 0.24);

  constructor(scene: THREE.Scene, center: THREE.Vector3, radius: number) {
    super(scene);
    this.field = new GroundField(center, radius, 0x3f9be8);
    this.root.add(this.field.mesh);
    for (let i = 0; i < 3; i++) this.bolts.add(above(center), center.clone().add(new THREE.Vector3((i - 1) * 0.5, 0, 0)), 0);
  }

  protected tick(): boolean {
    this.bolts.update(this.t);
    this.field.blast(this.t, 0.45);
    return this.t > 0.45;
  }
}

/** Sparks jump around the hero while his blows are charged. */
export class Stormheart extends Effect {
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private next = 0;

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly left: () => number, private readonly tip: () => THREE.Vector3, private readonly vfx: VfxSystem) {
    super(scene);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 0.94, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY).multiplyScalar(1.3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.root.add(this.ring);
  }

  protected tick(): boolean {
    this.ring.position.copy(this.at).setY(this.at.y + 0.1);
    this.ring.material.opacity = 0.7 * clamp01(this.t * 4) * clamp01(this.left() * 2);
    if (this.t > this.next) {
      this.next += 0.22;
      const a = this.t * 9;
      this.vfx.spawnLightning(this.tip(), this.at.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, 0.6 + 0.5 * Math.sin(a * 2), Math.sin(a) * 0.5)), SKY);
    }
    return this.left() <= 0;
  }
}

const rockMaterial = () => new THREE.MeshStandardMaterial({ color: 0x8c7c6a, emissive: 0x7a3c10, emissiveIntensity: 0.25, roughness: 0.9, flatShading: true });

/** Slabs of rock circle the hero for as long as his skin is stone. */
export class StoneGuard extends Effect {
  private readonly slabs = new THREE.Group();

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly left: () => number) {
    super(scene);
    const material = rockMaterial();
    for (let i = 0; i < 7; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.025, 0), material);
      rock.scale.set(0.9, 1.5, 0.45);
      const a = (i / 7) * Math.PI * 2;
      rock.position.set(Math.sin(a) * 0.95, 0.75 + (i % 2) * 0.4, Math.cos(a) * 0.95);
      rock.rotation.y = a;
      this.slabs.add(rock);
    }
    this.root.add(this.slabs);
  }

  protected tick(): boolean {
    const size = Math.max(0.001, Math.min(clamp01(this.t * 4), clamp01(this.left() * 3)));
    this.slabs.position.copy(this.at).setY(this.at.y - 0.6 * (1 - size));
    this.slabs.scale.setScalar(size);
    this.slabs.rotation.y = this.t * 1.7;
    return this.left() <= 0;
  }
}

/** Stone spikes burst out in rings around a point. */
export class Upheaval extends Effect {
  private readonly field: GroundField;
  private readonly rings: { mesh: THREE.InstancedMesh; at: number; base: number }[] = [];

  constructor(scene: THREE.Scene, center: THREE.Vector3, radius: number, vfx: VfxSystem, private readonly hold = 0.6) {
    super(scene);
    this.field = new GroundField(center, radius, 0xd07a2c);
    this.root.add(this.field.mesh);
    const rows = Math.max(2, Math.round(radius / 1.7));
    for (let row = 1; row <= rows; row++) {
      const r = (row / rows) * (radius - 0.5);
      const count = Math.round(5 + r * 2.6);
      const points = Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + row * 0.7;
        return { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r, size: (0.5 + 0.35 * Math.abs(Math.sin(i * 7.3 + row))) * Math.min(1, 0.2 + radius / 8) };
      });
      const mesh = spikeField(points, center, 0x86796a, 0x4a2408, 0.36);
      mesh.visible = false;
      this.rings.push({ mesh, at: (row - 1) * 0.06, base: center.y });
      this.root.add(mesh);
    }
    vfx.spawnParticles(center.clone().setY(center.y + 0.4), FORGE, 24, 9);
  }

  protected tick(): boolean {
    if (this.t < 0.5) this.field.blast(this.t, 0.5);
    else this.field.mesh.visible = false;
    for (const { mesh, at, base } of this.rings) {
      const age = this.t - at;
      mesh.visible = age > 0;
      mesh.position.y = base - 2.6 * (1 - (age < 0.09 ? clamp01(age / 0.09) : 1 - clamp01((age - this.hold) / 0.4)));
    }
    return this.t > this.hold + 0.45 + this.rings.length * 0.06;
  }
}

/** Halvar's ultimate: a storm gathers, and a hammer the size of a house drops out of it. */
export class Skyforge extends Effect {
  private readonly field: GroundField;
  private readonly hammer = heavyWeapon('hammer');
  private readonly pillar = beam(0.8, 2.6, 15, 0x6fc4ff, 0);
  private readonly bolts = new Bolts(this.root, (o) => this.discard(o));
  private readonly center: THREE.Vector3;
  private next = 0.3;
  private landed = false;

  constructor(scene: THREE.Scene, center: THREE.Vector3, private readonly radius: number, private readonly impact: number, facing: number, private readonly vfx: VfxSystem) {
    super(scene);
    this.center = new THREE.Vector3(center.x, surfaceY(center.x, center.z), center.z);
    this.field = new GroundField(this.center, radius, 0x3f9be8);
    this.hammer.rotation.set(0, facing, Math.PI, 'YXZ');
    this.hammer.visible = false;
    this.pillar.position.copy(this.center);
    this.root.add(this.field.mesh, this.hammer, this.pillar);
  }

  private bolt(): void {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.radius * 0.85;
    const foot = new THREE.Vector3(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
    foot.y = surfaceY(foot.x, foot.z);
    this.bolts.add(above(foot), foot, this.t, Math.random() < 0.3 ? 0xffe3a0 : SKY);
    this.vfx.spawnParticles(foot, SKY, 3, 5);
  }

  protected tick(): boolean {
    const { u } = this.field;
    const left = this.impact - this.t;
    const SIZE = 7.5;
    u.uTime.value = this.t;
    this.bolts.update(this.t);
    if (left > 0) {
      const gather = clamp01(this.t / 0.6);
      u.uSwirl.value = gather;
      u.uFill.value = gather * 0.7;
      u.uProgress.value = clamp01(this.t / this.impact);
      if (this.t > this.next) { this.next += 0.12; this.bolt(); }
      // Forged in the clouds, then dropped.
      const grown = clamp01((this.t - this.impact + 1.1) / 0.5);
      this.hammer.visible = grown > 0;
      this.hammer.scale.setScalar(Math.max(0.001, SIZE * grown * (2 - grown)));
      this.hammer.position.copy(this.center).setY(this.center.y + 0.64 * SIZE + 6.5 * Math.sqrt(clamp01(left / 0.2)));
      return false;
    }
    const after = -left;
    if (!this.landed) {
      this.landed = true;
      for (let i = 0; i < 6; i++) this.bolt();
      this.vfx.spawnParticles(this.center.clone().setY(this.center.y + 0.6), SKY, 48, 15);
    }
    const gone = clamp01((after - 0.8) / 0.35);
    this.hammer.scale.setScalar(Math.max(0.001, SIZE * (1 - gone * gone)));
    this.hammer.position.y = this.center.y + (0.6 * SIZE) * (1 - gone * gone) + 6 * gone;
    this.pillar.material.uniforms.uOpacity.value = 0.55 * (1 - clamp01(after / 0.7));
    this.field.blast(after, 0.55);
    return gone >= 1;
  }
}

/** Durgan's ultimate: the ground trembles, then an axe as long as a ship cleaves it. */
export class Mountainbreaker extends Effect {
  private static readonly SIZE = 7;
  private readonly field: GroundField;
  private readonly pivot = new THREE.Group();
  private readonly spikes: { mesh: THREE.InstancedMesh; at: number }[] = [];
  private readonly rift: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly center: THREE.Vector3;
  private next = 0.25;
  private landed = false;

  constructor(scene: THREE.Scene, center: THREE.Vector3, private readonly radius: number, private readonly impact: number, facing: number, private readonly vfx: VfxSystem, caster: THREE.Vector3) {
    super(scene);
    const S = Mountainbreaker.SIZE;
    this.center = new THREE.Vector3(center.x, surfaceY(center.x, center.z), center.z);
    this.field = new GroundField(this.center, radius, 0xd07a2c);
    const forward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
    const side = new THREE.Vector3(forward.z, 0, -forward.x);
    const axe = heavyWeapon('axe');
    // Laid along +Z from the end of its haft, one edge down. The pivot then swings it over.
    axe.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    axe.scale.setScalar(S);
    axe.position.z = 0.34 * S;
    this.pivot.add(axe);
    this.pivot.rotation.order = 'YXZ';
    this.pivot.rotation.y = facing;
    this.pivot.position.copy(this.center).addScaledVector(forward, -0.9 * S).setY(this.center.y + 0.2 * S);
    this.pivot.visible = false;

    // The rift runs through the centre, and stone rises along both of its banks.
    const line: number[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const along = (i / n * 2 - 1) * radius;
      const wide = 0.55 * (1 - (along / radius) ** 2) + 0.03;
      const bend = Math.sin(i * 2.1) * 0.22;
      for (const s of [-1, 1]) {
        const p = this.center.clone().addScaledVector(forward, along).addScaledVector(side, bend + s * wide);
        line.push(p.x, surfaceY(p.x, p.z) + 0.16, p.z);
      }
    }
    const index: number[] = [];
    for (let i = 0; i < n; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.rift = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)).setIndex(index),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2c).multiplyScalar(1.7), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.rift.visible = false;
    this.rift.frustumCulled = false;
    for (let row = 0; row < 4; row++) {
      const points: { x: number; z: number; size: number }[] = [];
      for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
        const along = (i / 4 - 1) * radius * 0.92;
        const off = 1 + row * 1.7 + Math.sin(i * 5 + row) * 0.35;
        if (Math.hypot(along, off) > radius) continue;
        const p = this.center.clone().addScaledVector(forward, along).addScaledVector(side, s * off);
        // None through the hero.
        if (Math.hypot(p.x - caster.x, p.z - caster.z) < 2.2) continue;
        points.push({ x: p.x, z: p.z, size: 1.15 - row * 0.17 + 0.25 * Math.sin(i * 3.3) });
      }
      const mesh = spikeField(points, this.center, 0x86796a, 0x5a2a08, 0.42);
      mesh.visible = false;
      this.spikes.push({ mesh, at: row * 0.07 });
    }
    this.root.add(this.field.mesh, this.pivot, this.rift, ...this.spikes.map((s) => s.mesh));
  }

  protected tick(): boolean {
    const { u } = this.field;
    const left = this.impact - this.t;
    u.uTime.value = this.t;
    if (left > 0) {
      const gather = clamp01(this.t / 0.6);
      u.uSwirl.value = gather * 0.5;
      u.uFill.value = gather * 0.8;
      u.uProgress.value = clamp01(this.t / this.impact);
      if (this.t > this.next) {
        this.next += 0.1;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.radius;
        const p = new THREE.Vector3(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
        this.vfx.spawnParticles(p.setY(surfaceY(p.x, p.z) + 0.1), 0xe0a060, 4, 6);
      }
      const grown = clamp01((this.t - this.impact + 1.1) / 0.5);
      this.pivot.visible = grown > 0;
      this.pivot.scale.setScalar(Math.max(0.001, grown * (2 - grown)));
      const fall = 1 - clamp01(left / 0.24);
      this.pivot.rotation.x = -1.45 * (1 - fall * fall);
      return false;
    }
    const after = -left;
    if (!this.landed) {
      this.landed = true;
      this.pivot.rotation.x = 0;
      this.vfx.spawnParticles(this.center.clone().setY(this.center.y + 0.6), FORGE, 48, 15);
    }
    const gone = clamp01((after - 0.7) / 0.35);
    this.pivot.scale.setScalar(Math.max(0.001, 1 - gone * gone));
    this.pivot.visible = gone < 1;
    this.rift.visible = true;
    this.rift.material.opacity = 1 - clamp01((after - 1) / 0.5);
    for (const { mesh, at } of this.spikes) {
      const age = after - at;
      mesh.visible = age > 0;
      mesh.position.y = this.center.y - 3.4 * (1 - (age < 0.1 ? clamp01(age / 0.1) : 1 - clamp01((age - 1) / 0.45)));
    }
    if (after < 0.6) this.field.blast(after, 0.6);
    else this.field.mesh.visible = false;
    return after > 1.7;
  }
}

/** Stones that rise out of the ground and hang in the air, until `release` flings them up. None get in front of the hero, where the camera is. */
export class RisingStones extends Effect {
  private readonly field: GroundField;
  private readonly stones: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly front: number, private readonly release: number, private readonly length: number) {
    super(scene);
    this.field = new GroundField(at, 2.8, 0xd07a2c);
    this.root.add(this.field.mesh);
    const material = rockMaterial();
    for (let i = 0; i < 16; i++) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09 + (i % 4) * 0.045, 0), material);
      this.stones.push(stone);
      this.root.add(stone);
    }
  }

  protected tick(dt: number): boolean {
    const { u } = this.field;
    const fade = 1 - clamp01((this.t - this.length + 0.3) / 0.3);
    const after = Math.max(0, this.t - this.release);
    u.uTime.value = this.t;
    u.uSwirl.value = u.uFill.value = 0.6 * clamp01(this.t / 0.5) * fade;
    this.stones.forEach((stone, i) => {
      const a = this.front + Math.PI + (((i * 0.618) % 1) * 2 - 1) * 1.75 + Math.sin(this.t * 0.8 + i) * 0.12;
      const r = 1.5 + (i % 5) * 0.32 + after * 0.6;
      const rise = clamp01((this.t - (i % 6) * 0.06) / 0.9);
      stone.position.set(this.at.x + Math.cos(a) * r, this.at.y - 0.3 + rise * (0.7 + (i % 7) * 0.32) + after * 1.4, this.at.z + Math.sin(a) * r);
      stone.rotation.x += dt * (0.6 + (i % 3) * 0.5);
      stone.rotation.y += dt * 0.8;
      stone.scale.setScalar(Math.max(0.001, fade));
    });
    return this.t > this.length;
  }
}

/** One of each material that nothing else compiles before the first fight. */
export function heavyWarmUp(scene: THREE.Scene, at: THREE.Vector3): THREE.Object3D[] {
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), rockMaterial());
  rock.position.copy(at);
  rock.scale.setScalar(0.001);
  scene.add(rock);
  return [rock];
}
