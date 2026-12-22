import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { armourMaterial, paint, spike, V3 } from './armor';
import { buildArrow, leaf } from './elf';
import { beam, clamp01, Effect, GroundField, surfaceY } from './ultimates';
import { getGroundHeight } from './terrain';
import { getPetalTexture } from './toon';
import { sound } from './audio';
import type { ShurikenHitCallback, VfxSystem } from './vfx';

/** Arrows, vines, healing grove and the Worldtree: everything Elowen's powers put into the world. */

/** What an arrow does beyond plain damage. */
export interface ArrowTraits {
  /** Passes through enemies, hitting each once. */
  pierce?: boolean;
  /** Seconds the target is held in place. */
  root?: number;
  /** Staggers and pushes back like a heavy strike. */
  heavy?: boolean;
}

export interface ProjectileHit extends ArrowTraits {
  element: 'nature' | 'electro' | 'physical';
  /** Travel direction, for knockback. */
  direction: THREE.Vector3;
  /** Enemies already struck by this projectile. */
  struck: Set<number>;
}

const GREEN = 0x8dffab;
const SPEED = 36;
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

// Built once. Effects dispose what they own, so shared pieces are marked to be left alone.
let shared: { arrow: THREE.Group; trail: THREE.CylinderGeometry; trailMaterial: THREE.MeshBasicMaterial; petal: THREE.PlaneGeometry } | null = null;
function kit() {
  if (shared) return shared;
  const arrow = buildArrow(armourMaterial(new THREE.Color(0x3a5a3a), { roughness: 0.6 }), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  arrow.traverse((o) => { o.userData.shared = true; o.castShadow = false; });
  const trail = new THREE.CylinderGeometry(0.03, 0.002, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5);
  shared = {
    arrow, trail, petal: new THREE.PlaneGeometry(0.16, 0.16),
    trailMaterial: new THREE.MeshBasicMaterial({ color: new THREE.Color(GREEN).multiplyScalar(1.2), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  };
  return shared;
}

export function flyingArrow(trailLength: number): THREE.Group {
  const { arrow, trail, trailMaterial } = kit();
  const group = new THREE.Group();
  const body = arrow.clone();
  body.traverse((o) => { o.userData = { shared: true }; });
  const streak = new THREE.Mesh(trail, trailMaterial);
  streak.userData.shared = true;
  streak.scale.set(1, 1, trailLength);
  group.add(body, streak);
  return group;
}

/** One arrow in flight. It bends a little towards its target. */
export class ArrowFlight extends Effect {
  private readonly direction: THREE.Vector3;
  private readonly position: THREE.Vector3;
  private readonly arrow = flyingArrow(1.5);
  private readonly hit: ProjectileHit;
  private gone = false;

  constructor(scene: THREE.Scene, from: THREE.Vector3, direction: THREE.Vector3, private readonly target: THREE.Vector3 | null,
    private readonly damage: number, private readonly traits: ArrowTraits, private readonly onHit: ShurikenHitCallback, private readonly vfx: VfxSystem) {
    super(scene);
    this.position = from.clone();
    this.direction = direction.clone().normalize();
    this.hit = { ...traits, element: 'nature', direction: this.direction, struck: new Set() };
    if (traits.heavy) this.arrow.scale.setScalar(1.5);
    this.root.add(this.arrow);
    this.place();
  }

  protected tick(dt: number): boolean {
    // Short steps, so that a fast arrow cannot skip over a small slime.
    for (let left = Math.min(dt, 0.1); left > 1e-6 && !this.gone; left -= 0.016) this.fly(Math.min(left, 0.016));
    this.place();
    return this.gone || this.t > 0.95;
  }

  private fly(dt: number): void {
    if (this.target && !this.hit.struck.size) {
      const want = this.target.clone().setY(this.target.y + 0.85).sub(this.position);
      if (want.lengthSq() > 0.8 && want.dot(this.direction) > 0) this.direction.lerp(want.normalize(), Math.min(1, dt * 7)).normalize();
    }
    this.position.addScaledVector(this.direction, SPEED * dt);
    // Skim over rises in the ground.
    this.position.y = Math.max(this.position.y, getGroundHeight(this.position.x, this.position.z) + 0.45);
    if (!this.onHit(this.position, this.damage, this.hit)) return;
    this.vfx.spawnParticles(this.position, this.traits.root ? 0x65d46e : GREEN, 6, 4);
    if (!this.traits.pierce) this.gone = true;
  }

  private place(): void {
    this.arrow.position.copy(this.position);
    this.arrow.quaternion.setFromUnitVectors(FORWARD, this.direction);
  }
}

/** Arrows falling on a marked circle. `onWave` is called as each volley lands. */
export class ArrowRain extends Effect {
  static readonly WAVES = 6;
  static readonly FIRST = 0.55;
  static readonly GAP = 0.24;
  private readonly field: GroundField;
  private readonly arrows: { mesh: THREE.Group; lands: number; ground: number }[] = [];
  private wave = 0;

  constructor(scene: THREE.Scene, center: THREE.Vector3, radius: number, private readonly onWave: (index: number) => void, private readonly vfx: VfxSystem) {
    super(scene);
    this.field = new GroundField(center, radius, 0x5fd67a);
    this.root.add(this.field.mesh);
    for (let i = 0; i < ArrowRain.WAVES * 5; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i % 11 + 0.5) / 11) * radius * 0.92;
      const mesh = flyingArrow(2.6);
      mesh.scale.setScalar(1.35);
      mesh.position.set(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r);
      mesh.quaternion.setFromUnitVectors(FORWARD, new THREE.Vector3(0.12, -1, 0.06).normalize());
      this.arrows.push({ mesh, ground: surfaceY(mesh.position.x, mesh.position.z), lands: ArrowRain.FIRST + Math.floor(i / 5) * ArrowRain.GAP + (i % 5) * 0.035 });
      this.root.add(mesh);
    }
  }

  protected tick(): boolean {
    const { u } = this.field;
    const end = ArrowRain.FIRST + ArrowRain.WAVES * ArrowRain.GAP;
    u.uTime.value = this.t;
    u.uFill.value = 0.55 * clamp01(this.t * 5) * (1 - clamp01((this.t - end) * 3));
    u.uSwirl.value = u.uFill.value * 0.5;
    for (const { mesh, ground, lands } of this.arrows) {
      const left = lands - this.t;
      mesh.visible = left < 0.36 && left > -0.5;
      // They stay standing in the ground for a moment.
      mesh.position.y = ground + 0.5 + Math.max(0, left) * 34;
      mesh.children[1].visible = left > -0.05;
    }
    while (this.wave < ArrowRain.WAVES && this.t >= ArrowRain.FIRST + this.wave * ArrowRain.GAP) {
      const { mesh, ground } = this.arrows[this.wave * 5];
      this.vfx.spawnParticles(new THREE.Vector3(mesh.position.x, ground + 0.2, mesh.position.z), GREEN, 5, 4);
      sound.playArrowHit(mesh.position);
      this.onWave(this.wave++);
    }
    return this.t > end + 0.45;
  }
}

/** Curling vine with leaves, growing from the origin. */
function vine(height: number, reach: number, turns: number, start: number, radius: number): THREE.BufferGeometry {
  const points: V3[] = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const a = start + t * Math.PI * 2 * turns;
    const r = reach * (1 - 0.45 * t);
    points.push([Math.cos(a) * r, t * height - 0.12, Math.sin(a) * r]);
  }
  const parts = [paint(spike(points, radius, { tip: radius * 0.15, sides: 5, seg: 30 }), 0x3f6b35, 0x8ccf6a)];
  for (let i = 2; i < 9; i++) {
    const [x, y, z] = points[i];
    parts.push(paint(leaf([x, y, z], [x, (i % 2 ? 0.5 : -0.2) * reach, z], radius * 3.6, [0, 1, 0]), 0x4f8f45, 0xb9ee94));
  }
  return mergeGeometries(parts);
}

/** Builds a shape on first use and keeps it. Freeing it on the GPU between uses is fine. */
function once<T>(build: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= build());
}
const briarShape = once(() => mergeGeometries([0, 1, 2].map((i) => vine(1.05 + i * 0.15, 0.62, 1.15, (i / 3) * Math.PI * 2, 0.05))));
const rootShapes = once(() => Array.from({ length: 11 }, (_, i) => vine(2.1 + (i % 3) * 0.5, 0.75, 0.9, i * 2.39996, 0.11)));

const vineMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, emissive: 0x2c7a3a, emissiveIntensity: 0.35 });

/** Vines that hold an enemy. They follow it, in case something else moves it. */
export class Briar extends Effect {
  private readonly vines: THREE.Mesh;

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly duration: number, size: number) {
    super(scene);
    this.vines = new THREE.Mesh(briarShape(), vineMaterial());
    this.vines.scale.setScalar(0.01);
    this.vines.userData.size = size;
    this.root.add(this.vines);
  }

  protected tick(): boolean {
    const grow = 1 - Math.pow(1 - clamp01(this.t / 0.22), 3);
    const fade = clamp01((this.t - this.duration) / 0.3);
    const size = this.vines.userData.size as number;
    this.vines.position.copy(this.at);
    this.vines.position.y = surfaceY(this.at.x, this.at.z) - fade * 0.8;
    this.vines.scale.set(size * (0.6 + 0.4 * grow), Math.max(0.01, size * grow * (1 - fade)), size * (0.6 + 0.4 * grow));
    this.vines.rotation.y = this.t * 0.35;
    return fade >= 1;
  }
}

/** Petals that circle upwards, moved by the shader. */
export function petals(count: number, radius: number, height: number, color: number): { points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>; time: { value: number } } {
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seed.set([i * 2.39996, Math.sqrt((i + 0.5) / count) * radius, (i * 0.618) % 1, 0.25 + ((i * 7) % 10) * 0.03], i * 4);
  const time = { value: 0 };
  const points = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)).setAttribute('seed', new THREE.BufferAttribute(seed, 4)),
    new THREE.PointsMaterial({ map: getPetalTexture(), color, size: 0.24, transparent: true, depthWrite: false })
  );
  points.material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uHeight = { value: height };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 seed;\nuniform float uTime, uHeight;')
      .replace('#include <begin_vertex>', `
        float life = fract(seed.z + uTime * seed.w);
        float swirl = seed.x + uTime * 0.9 + life * 1.5;
        vec3 transformed = vec3(cos(swirl) * seed.y, life * uHeight, sin(swirl) * seed.y);`);
  };
  points.material.customProgramCacheKey = () => 'grove-petals';
  points.frustumCulled = false;
  return { points, time };
}

/** Healing circle that stays with the hero. */
export class Grove extends Effect {
  private readonly swirl = petals(40, 1.5, 2.3, 0xffffff);
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor(scene: THREE.Scene, private readonly at: THREE.Vector3, private readonly duration: number) {
    super(scene);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.36, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9dffb4).multiplyScalar(1.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.root.add(this.swirl.points, this.ring);
  }

  protected tick(): boolean {
    const fade = clamp01(this.t * 4) * (1 - clamp01((this.t - this.duration) * 2));
    this.root.position.copy(this.at);
    this.swirl.time.value = this.t;
    this.swirl.points.material.opacity = fade;
    this.ring.position.y = 0.12;
    this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.t * 4));
    this.ring.material.opacity = 0.75 * fade;
    return this.t > this.duration + 0.5;
  }
}

/** Trunk, boughs and crown of light. Unit size: about 5.5 m tall. */
const worldtree = once((): { wood: THREE.BufferGeometry; leaves: THREE.InstancedMesh } => {
  const parts: THREE.BufferGeometry[] = [];
  const tips: THREE.Vector3[] = [];
  const bough = (points: V3[], r: number, tip: number) => parts.push(paint(spike(points, r, { tip, sides: 7, seg: 18 }), 0x8a6a3a, 0xf3e7a6));
  for (let i = 0; i < 3; i++) {
    // Three strands twist into the trunk.
    const strand = Array.from({ length: 8 }, (_, k): V3 => {
      const a = (i / 3) * Math.PI * 2 + k * 0.85;
      const r = 0.3 - k * 0.028;
      return [Math.cos(a) * r, k * 0.42 - 0.1, Math.sin(a) * r];
    });
    bough(strand, 0.2, 0.1);
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    bough([[Math.cos(a) * 0.3, 0.5, Math.sin(a) * 0.3], [Math.cos(a) * 1.0, 0.12, Math.sin(a) * 1.0], [Math.cos(a + 0.3) * 2.2, -0.12, Math.sin(a + 0.3) * 2.2]], 0.2, 0.03);
  }
  for (let i = 0; i < 11; i++) {
    const a = i * 2.39996;
    const high = i / 10;
    const spread = 2.6 - high * 1.7;
    const top = 3.1 + high * 1.9;
    const from = 1.8 + high * 0.9;
    bough([[0, from, 0], [Math.cos(a) * spread * 0.45, from + (top - from) * 0.35, Math.sin(a) * spread * 0.45], [Math.cos(a + 0.25) * spread, top, Math.sin(a + 0.25) * spread]], 0.11, 0.015);
    tips.push(new THREE.Vector3(Math.cos(a + 0.2) * spread * 0.8, top - 0.1, Math.sin(a + 0.2) * spread * 0.8));
  }
  const count = 900;
  const leaves = new THREE.InstancedMesh(leaf([0, 0, 0], [0, 1, 0], 0.3, [0, 0, 1], 0.36),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  const shades = [0xbff5a4, 0x86e08a, 0xfff3c4, 0xffd9e6];
  for (let i = 0; i < count; i++) {
    const tip = tips[i % tips.length];
    const a = i * 2.39996;
    const y = 1 - 2 * ((i * 0.618) % 1);
    const r = 0.3 + 0.65 * ((i * 0.377) % 1);
    const out = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y * 0.7, Math.sin(a) * Math.sqrt(1 - y * y));
    q.setFromUnitVectors(UP, out.clone().normalize());
    const size = 0.75 + ((i * 13) % 7) * 0.09;
    m.compose(tip.clone().addScaledVector(out, r), q, new THREE.Vector3(size, size, size));
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i, c.setHex(shades[i % 7 === 0 ? 3 : i % 5 === 0 ? 2 : i % 2]).multiplyScalar(0.72 + 0.4 * clamp01(0.5 + y * 0.5)));
  }
  leaves.frustumCulled = false;
  return { wood: mergeGeometries(parts), leaves };
});

/**
 * Elowen's ultimate. Roots hold everything near the target while her arrow climbs into
 * the sky; it falls back as a spear of light, and the Worldtree rises where it lands.
 */
export class Worldtree extends Effect {
  private readonly field: GroundField;
  private readonly roots: THREE.Mesh[] = [];
  private readonly spear = flyingArrow(2.2);
  private readonly pillar = beam(0.5, 1.6, 15, 0x9dffb4, 0);
  private readonly tree = new THREE.Group();
  private readonly wood: THREE.MeshStandardMaterial;
  private readonly leaves: THREE.InstancedMesh;
  private readonly swirl = petals(110, 7, 5.5, 0xffffff);
  private readonly center: THREE.Vector3;
  private landed = false;

  /** `loose` and `impact` are seconds from the start; `from` is where the arrow leaves the bow. */
  constructor(scene: THREE.Scene, center: THREE.Vector3, radius: number, private readonly loose: number, private readonly impact: number,
    private readonly from: () => THREE.Vector3, private readonly vfx: VfxSystem) {
    super(scene);
    this.center = new THREE.Vector3(center.x, surfaceY(center.x, center.z), center.z);
    this.field = new GroundField(this.center, radius, 0x4fce74);
    const material = vineMaterial();
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.4) / 11) * radius * 0.86;
      const root = new THREE.Mesh(rootShapes()[i], material);
      root.position.set(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
      root.position.y = surfaceY(root.position.x, root.position.z);
      this.roots.push(root);
    }
    const { wood, leaves } = worldtree();
    this.leaves = leaves;
    this.wood = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.6, emissive: 0x8a7a30, emissiveIntensity: 0.4 });
    this.tree.add(new THREE.Mesh(wood, this.wood), leaves);
    this.tree.position.copy(this.center);
    this.tree.visible = false;
    this.pillar.position.copy(this.center);
    this.swirl.points.position.copy(this.center);
    this.swirl.points.material.opacity = 0;
    this.spear.visible = false;
    this.root.add(this.field.mesh, ...this.roots, this.spear, this.pillar, this.tree, this.swirl.points);
  }

  protected tick(): boolean {
    const { u } = this.field;
    u.uTime.value = this.t;
    this.swirl.time.value = this.t;
    const left = this.impact - this.t;
    const after = -left;
    const gather = clamp01(this.t / 0.6);
    this.roots.forEach((root, i) => {
      const grow = 1 - Math.pow(1 - clamp01((this.t - 0.3 - i * 0.1) / 0.5), 3);
      const wither = 1 - clamp01((after - 0.1) / 0.5);
      root.scale.set(wither, Math.max(0.001, grow * wither), wither);
      root.visible = grow > 0 && wither > 0.01;
      root.rotation.y = this.t * 0.5 * (i % 2 ? 1 : -1);
    });
    if (left > 0) {
      u.uSwirl.value = gather * 0.7;
      u.uFill.value = gather * 0.65;
      u.uProgress.value = clamp01(this.t / this.impact);
      this.swirl.points.material.opacity = gather * 0.8;
      const climb = this.t - this.loose;
      this.spear.visible = climb > 0;
      if (climb > 0 && climb < 0.4) {
        const start = this.from();
        const top = this.center.clone().setY(this.center.y + 24);
        this.spear.scale.setScalar(2);
        this.spear.position.lerpVectors(start, top, climb / 0.4);
        this.spear.quaternion.setFromUnitVectors(FORWARD, top.sub(start).normalize());
      } else if (climb > 0) {
        // It returns many times larger.
        const fall = clamp01(left / 0.3);
        this.spear.visible = left < 0.3;
        this.spear.scale.setScalar(8);
        this.spear.quaternion.setFromUnitVectors(FORWARD, UP.clone().negate());
        this.spear.position.copy(this.center).setY(this.center.y + 5 + fall * 24);
      }
      return false;
    }
    if (!this.landed) {
      this.landed = true;
      this.vfx.spawnParticles(this.center.clone().setY(this.center.y + 0.6), 0xb8ffc4, 46, 14);
    }
    const hold = 1.7;
    const fade = clamp01((after - hold) / 0.6);
    const sprout = clamp01(after / 0.5);
    // Overshoots slightly, then settles.
    const size = 1 + 2.2 * Math.pow(sprout - 1, 3) + 1.2 * Math.pow(sprout - 1, 2);
    this.spear.visible = after < 0.12;
    this.tree.visible = true;
    this.tree.scale.set(size * (1 - fade), Math.max(0.001, size * (1 - fade * fade)), size * (1 - fade));
    this.leaves.rotation.y = Math.sin(this.t * 0.8) * 0.05;
    this.wood.emissiveIntensity = 0.4 + 2 * Math.exp(-after * 4);
    this.pillar.material.uniforms.uOpacity.value = 0.4 * (1 - clamp01(after / 0.45)) ** 2;
    this.swirl.points.material.opacity = 1 - fade;
    this.field.blast(after, 0.6);
    return fade >= 1;
  }
}

/** One of everything, so shaders are compiled before the first shot. */
export function archeryWarmUp(scene: THREE.Scene, at: THREE.Vector3): THREE.Object3D[] {
  rootShapes();
  const items = [flyingArrow(1), worldtree().leaves.clone(), new THREE.Mesh(briarShape(), vineMaterial()), petals(2, 0.1, 0.1, 0xffffff).points];
  items.forEach((o) => { o.position.copy(at); o.scale.setScalar(0.001); scene.add(o); });
  return items;
}
