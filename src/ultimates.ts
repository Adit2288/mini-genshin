import * as THREE from 'three';
import type { PlayerController } from './player';
import type { VfxSystem } from './vfx';
import type { VillainId } from './villains';
import { getGroundHeight, ISLAND_RADIUS, Obstacle, riverDepth, WATER_LEVEL } from './world';
import { sound } from './audio';

export type UltimateId = VillainId | 'warden' | 'slime' | 'infernalWarden' | 'magmaSlime';

export interface UltimateDef {
  name: string;
  /** How to survive it, shown under the name. */
  hint: string;
  color: number;
  /** Seconds of warning before the first hit. The casting pose is held until then. */
  release: number;
  damage: number;
  /** How long the caster is open to attack afterwards. */
  exhausted: number;
}

export const ULTIMATES: Record<UltimateId, UltimateDef> = {
  overlord: { name: 'ABYSSAL HARVEST', hint: 'Jump over every wave', color: 0xc65cff, release: 1.5, damage: 430, exhausted: 2.2 },
  ember: { name: 'FALL OF THE DRAGONHEART', hint: 'Get out of the great circle', color: 0xff5a26, release: 3.4, damage: 1100, exhausted: 2.4 },
  rime: { name: 'ABSOLUTE ZERO', hint: 'Reach a golden shelter', color: 0x6fd3ff, release: 3.4, damage: 1100, exhausted: 2.4 },
  void: { name: 'THE EYE DEVOURS', hint: 'Run from the eye', color: 0xb04dff, release: 3.4, damage: 1100, exhausted: 2.4 },
  warden: { name: 'EARTHSPLITTER', hint: '', color: 0xf0a050, release: 1.15, damage: 440, exhausted: 1.6 },
  slime: { name: 'TIDAL BLOOM', hint: '', color: 0x38bdf8, release: 1.25, damage: 220, exhausted: 1.2 },
  infernalWarden: { name: 'HELLSPLITTER', hint: '', color: 0xff5a1e, release: 1.15, damage: 440, exhausted: 1.6 },
  magmaSlime: { name: 'MAGMA BURST', hint: '', color: 0xff7a22, release: 1.25, damage: 220, exhausted: 1.2 },
};

/** Hero ultimate. Duration, contact and reach are in `ATTACKS.ultimate`. */
export const HERO_ULTIMATE = {
  name: 'HEAVENFALL TEMPEST',
  color: 0x7dd3fc,
  /** Lightning strikes before the sword lands, as fractions of the whole action. */
  ticks: [0.26, 0.36, 0.46, 0.56, 0.66],
  tickDamage: 200,
};

/** Everything an ultimate may touch. */
export interface Stage {
  scene: THREE.Scene;
  player: PlayerController;
  vfx: VfxSystem;
  obstacles: Obstacle[];
  shake(strength: number): void;
  orbHit(pos: THREE.Vector3, damage: number): boolean;
}

export interface Caster {
  position: THREE.Vector3;
  group: THREE.Object3D;
  visualRoot: THREE.Object3D;
}

export const surfaceY = (x: number, z: number) => Math.max(getGroundHeight(x, z), WATER_LEVEL + 0.05);
export const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);

// ---------------------------------------------------------------------------
// Building blocks. All motion is done with uniforms and transforms, because
// re-uploading vertex buffers every frame is very slow on integrated GPUs.
// ---------------------------------------------------------------------------

const FIELD_VERTEX = `
  uniform vec3 uWaves;
  varying vec2 vP;
  varying float vCrest;
  void main() {
    vP = position.xz;
    float r = length(vP);
    vec3 d = abs(vec3(r) - uWaves);
    vCrest = 1.0 - smoothstep(0.0, 0.95, min(d.x, min(d.y, d.z)));
    vec3 p = position;
    p.y += vCrest * 0.85;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const FIELD_FRAGMENT = `
  uniform float uTime, uRadius, uProgress, uFill, uSwirl, uOpacity;
  uniform vec3 uColor;
  uniform vec3 uSafe[3];
  varying vec2 vP;
  varying float vCrest;
  void main() {
    float r = length(vP);
    float rim = smoothstep(uRadius - 0.3, uRadius - 0.16, r);
    float front = uProgress * uRadius;
    float lead = (1.0 - smoothstep(0.0, 0.22, abs(r - front))) * step(0.01, uProgress);
    float a = uFill * (0.22 + 0.34 * step(r, front)) + (rim + lead) * uFill * 1.2;
    float arms = 0.5 + 0.5 * sin(atan(vP.y, vP.x) * 5.0 + log(r + 0.4) * 6.0 + uTime * 7.0);
    a += uSwirl * arms * arms * 0.6 * (1.0 - smoothstep(uRadius * 0.55, uRadius, r));
    vec3 col = uColor * (1.0 + rim + lead);
    for (int i = 0; i < 3; i++) {
      if (uSafe[i].z <= 0.0) continue;
      float d = distance(vP, uSafe[i].xy);
      float inside = 1.0 - smoothstep(uSafe[i].z - 0.05, uSafe[i].z, d);
      float edge = 1.0 - smoothstep(0.0, 0.2, abs(d - uSafe[i].z));
      a = mix(a, 0.3, inside);
      col = mix(col, vec3(1.9, 1.25, 0.4), max(inside, edge));
      a = max(a, edge * 0.95);
    }
    col = mix(col, uColor * 1.6 + 0.35, vCrest * vCrest);
    a = max(a, vCrest * 0.92);
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95) * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A disc that follows the terrain: warning circle, travelling waves and safe spots. */
export class GroundField {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly u;

  constructor(center: THREE.Vector3, radius: number, color: number) {
    this.u = {
      uTime: { value: 0 },
      uRadius: { value: radius },
      uProgress: { value: 0 },
      uFill: { value: 1 },
      uSwirl: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color).multiplyScalar(1.5) },
      uWaves: { value: new THREE.Vector3(-9, -9, -9) },
      uSafe: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    };
    const geo = new THREE.RingGeometry(0.01, radius, 56, Math.max(6, Math.round(radius * 3))).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const base = surfaceY(center.x, center.z);
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, surfaceY(center.x + pos.getX(i), center.z + pos.getZ(i)) - base + 0.12);
    }
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: FIELD_VERTEX, fragmentShader: FIELD_FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.position.set(center.x, base, center.z);
    this.mesh.frustumCulled = false;
  }

  /** After the hit: replace the warning with one wave racing to the edge of the area. */
  blast(after: number, duration = 0.45): void {
    const k = clamp01(after / duration);
    this.u.uFill.value = 0;
    this.u.uSwirl.value = 0;
    this.u.uSafe.value.forEach((s) => s.set(0, 0, 0));
    this.u.uWaves.value.x = this.u.uRadius.value * (1 - (1 - k) * (1 - k));
    this.u.uOpacity.value = 1 - k * k;
  }
}

/** Open cylinder that fades towards the top: light pillars and meteor tails. */
export function beam(radiusTop: number, radiusBottom: number, height: number, color: number, strength = 1): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24, 1, true).translate(0, height / 2, 0);
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(1.5) }, uOpacity: { value: strength } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(uColor, pow(1.0 - vUv.y, 1.6) * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
}

/** Burning rock with glowing cracks. */
function meteorRock(radius: number): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(radius, 3);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n = Math.sin(v.x * 7 + v.y * 4) * Math.sin(v.y * 8 - v.z * 5) * Math.sin(v.z * 6 + v.x * 3);
    pos.setXYZ(i, v.x * radius * (1 + n * 0.28), v.y * radius * (1 + n * 0.28), v.z * radius * (1 + n * 0.28));
    const heat = Math.pow(clamp01(0.2 - n * 1.7), 1.5);
    colors.set([0.09 + heat * 2.2, 0.04 + heat * 0.55, 0.035 + heat * 0.06], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
}

/** Jagged spikes standing on the terrain. Raise `position.y` from below to make them erupt. */
export function spikeField(points: { x: number; z: number; size: number }[], origin: THREE.Vector3, color: number, glow: number, width = 0.34): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(width, 1, 5).translate(0, 0.4, 0),
    new THREE.MeshStandardMaterial({ color, emissive: glow, emissiveIntensity: 0.5, roughness: 0.4, flatShading: true }),
    points.length
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  points.forEach(({ x, z, size }, i) => {
    q.setFromEuler(new THREE.Euler(Math.sin(i * 12.9) * 0.4, i * 2.4, Math.cos(i * 7.7) * 0.4));
    m.compose(new THREE.Vector3(x - origin.x, getGroundHeight(x, z) - origin.y, z - origin.z), q, new THREE.Vector3(size, size * 2.1, size));
    mesh.setMatrixAt(i, m);
  });
  mesh.position.copy(origin);
  mesh.frustumCulled = false;
  return mesh;
}

/** Thick lightning bolt. */
export function lightning(from: THREE.Vector3, to: THREE.Vector3, color: number): THREE.Mesh {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 7; i++) {
    const p = new THREE.Vector3().lerpVectors(from, to, i / 7);
    if (i > 0 && i < 7) p.add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0, (Math.random() - 0.5) * 1.6));
    points.push(p);
  }
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < 7; i++) path.add(new THREE.LineCurve3(points[i], points[i + 1]));
  return new THREE.Mesh(
    new THREE.TubeGeometry(path, 28, 0.075, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, depthWrite: false })
  );
}

/** A timed set of scene objects that cleans up after itself. */
export abstract class Effect {
  protected readonly root = new THREE.Group();
  protected t = 0;

  constructor(private readonly home: THREE.Scene) {
    home.add(this.root);
  }

  /** Returns true when finished. */
  update(dt: number): boolean {
    this.t += dt;
    return this.tick(dt);
  }

  protected abstract tick(dt: number): boolean;

  protected discard(object: THREE.Object3D): void {
    object.removeFromParent();
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      // Cloned models share their geometry with the original.
      if (!(mesh.isMesh || (child as THREE.Points).isPoints) || mesh.userData.shared) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      (mesh as THREE.InstancedMesh).isInstancedMesh && (mesh as THREE.InstancedMesh).dispose();
    });
  }

  dispose(): void {
    this.discard(this.root);
    this.home.remove(this.root);
  }
}

abstract class EnemyUltimate extends Effect {
  constructor(protected readonly caster: Caster, protected readonly stage: Stage, protected readonly def: UltimateDef) {
    super(stage.scene);
  }

  protected distanceTo(center: THREE.Vector3): number {
    const p = this.stage.player.position;
    return Math.hypot(p.x - center.x, p.z - center.z);
  }

  /** Height of the player's feet above the ground they are over. */
  protected airHeight(): number {
    const p = this.stage.player.position;
    return p.y - surfaceY(p.x, p.z);
  }

  /** A slime's tap just before must not shield the player from the main hit. */
  protected hurt(damage: number, from: THREE.Vector3, piercing = true): void {
    if (!this.stage.player.isDefeated) this.stage.player.takeDamage(damage, this.stage.vfx, from, piercing);
  }

  protected hover(height: number): void {
    const root = this.caster.visualRoot;
    root.position.y = THREE.MathUtils.lerp(root.position.y, height, 0.08);
  }
}

/** Remnant Overlord: three waves roll outward along the ground. Jump or dash through each. */
class AbyssalHarvest extends EnemyUltimate {
  static readonly SPEED = 9;
  static readonly GAP = 1.1;
  static readonly REACH = 17;
  private readonly center = this.caster.position.clone();
  private readonly field = new GroundField(this.center, AbyssalHarvest.REACH, this.def.color);
  private readonly passed = [false, false, false];

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    this.root.add(this.field.mesh);
  }

  protected tick(dt: number): boolean {
    const { SPEED, GAP, REACH } = AbyssalHarvest;
    const { u } = this.field;
    u.uTime.value = this.t;
    const charge = clamp01(this.t / this.def.release);
    u.uFill.value = 0.25 * (1 - clamp01((this.t - this.def.release) * 2));
    u.uSwirl.value = charge * 0.9 * (1 - clamp01((this.t - this.def.release - GAP * 2) * 2));
    this.hover(this.t < this.def.release + GAP * 2 ? 0.8 : 0);
    const distance = this.distanceTo(this.center);
    for (let i = 0; i < 3; i++) {
      const radius = (this.t - this.def.release - i * GAP) * SPEED;
      if (radius <= 0) continue;
      const before = radius - SPEED * dt;
      if (before <= 0) {
        sound.playUltimateImpact(0.7, this.center);
        this.stage.shake(0.3);
      }
      u.uWaves.value.setComponent(i, radius < REACH ? radius : -9);
      if (this.passed[i] || radius >= REACH || distance > radius + 0.35) continue;
      // The front is on the player for a moment, then it has gone by.
      if (distance < before - 0.35) { this.passed[i] = true; continue; }
      if (this.airHeight() < 0.5 && this.stage.player.waterState !== 'swim') {
        this.hurt(this.def.damage, this.center);
        this.passed[i] = true;
      }
    }
    return this.t > this.def.release + GAP * 2 + REACH / SPEED;
  }
}

interface FallingRock {
  center: THREE.Vector3;
  field: GroundField;
  body: THREE.Group;
  radius: number;
  damage: number;
  from: number;
  lands: number;
  landed?: boolean;
}

/** Vharok: small meteors chase the player, then one the size of a house comes down. */
class DragonheartFall extends EnemyUltimate {
  static readonly RADIUS = 6.5;
  private rocks: FallingRock[] = [];
  private nextSmall = 0.35;

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    this.drop(stage.player.position, DragonheartFall.RADIUS, def.damage, def.release);
  }

  private drop(at: THREE.Vector3, radius: number, damage: number, fuse: number): void {
    const center = new THREE.Vector3(at.x, surfaceY(at.x, at.z), at.z);
    const field = new GroundField(center, radius, this.def.color);
    const size = radius * 0.42;
    const body = new THREE.Group();
    const tail = beam(size * 0.2, size * 1.05, size * 5, 0xff6a1f, 0.6);
    tail.position.y = size * 0.35;
    body.add(meteorRock(size), tail);
    body.visible = false;
    this.root.add(field.mesh, body);
    this.rocks.push({ center, field, body, radius, damage, from: this.t, lands: this.t + fuse });
  }

  protected tick(dt: number): boolean {
    this.hover(this.t < this.def.release ? 0.9 : 0);
    if (this.t > this.nextSmall && this.t < this.def.release - 0.9) {
      this.nextSmall += 0.55;
      this.drop(this.stage.player.position, 1.7, 290, 1.1);
    }
    this.rocks = this.rocks.filter((rock) => {
      const { u } = rock.field;
      const left = rock.lands - this.t;
      u.uTime.value = this.t;
      u.uProgress.value = clamp01((this.t - rock.from) / (rock.lands - rock.from));
      // Falls along a slant for the last moments of the fuse.
      const fall = Math.max(0, left) / 1.1;
      rock.body.visible = fall < 1;
      rock.body.position.copy(rock.center).add(new THREE.Vector3(fall * 11, fall * 30 + rock.radius * 0.1, fall * -6));
      rock.body.rotation.set(-0.2, 0, -0.35);
      rock.body.children[0].rotation.x += dt * 3;
      if (left > 0) return true;
      if (rock.landed) {
        rock.field.blast(-left);
        if (left > -0.45) return true;
        this.discard(rock.field.mesh);
        return false;
      }
      rock.landed = true;
      const big = rock.radius > 3;
      const { vfx } = this.stage;
      vfx.spawnParticles(rock.center.clone().setY(rock.center.y + 0.5), big ? 0xff8a3c : this.def.color, big ? 46 : 10, big ? 15 : 7);
      this.stage.shake(big ? 0.9 : 0.16);
      sound.playUltimateImpact(big ? 1 : 0.35, rock.center);
      sound.playElement(big ? 'meteor' : 'ignite', big ? 0.75 : 0.35, rock.center);
      if (this.distanceTo(rock.center) <= rock.radius && this.airHeight() < (big ? 6 : 1.6)) this.hurt(rock.damage, rock.center, big);
      this.discard(rock.body);
      return true;
    });
    return this.t > this.def.release && this.rocks.length === 0;
  }
}

/** Skaldrith: everything freezes except three pools of golden light. */
class AbsoluteZero extends EnemyUltimate {
  static readonly REACH = 17;
  static readonly SHELTER = 1.9;
  readonly shelters: THREE.Vector3[] = [];
  private readonly center = this.stage.player.position.clone();
  private readonly field: GroundField;
  private readonly lights: ReturnType<typeof beam>[] = [];
  private spikes?: THREE.InstancedMesh;

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    this.field = new GroundField(this.center, AbsoluteZero.REACH, def.color);
    this.field.u.uFill.value = 0.85;
    this.field.u.uColor.value.setHex(0x3f9fe0);
    this.root.add(this.field.mesh);
    this.placeShelters();
    this.shelters.forEach((s, i) => {
      this.field.u.uSafe.value[i].set(s.x - this.center.x, s.z - this.center.z, AbsoluteZero.SHELTER);
      const light = beam(AbsoluteZero.SHELTER, AbsoluteZero.SHELTER, 5, 0xffb03a, 0.4);
      light.position.copy(s);
      // Invisible from inside, so it never tints the whole view.
      light.material.side = THREE.FrontSide;
      this.lights.push(light);
      this.root.add(light);
    });
  }

  /** Dry, reachable spots spread around the player, all close enough to run to in time. */
  private placeShelters(): void {
    const start = Math.random() * Math.PI * 2;
    const open = (x: number, z: number, strict: boolean) =>
      Math.hypot(x, z) < ISLAND_RADIUS - 5 && riverDepth(x, z) < (strict ? 0.05 : 0.6) &&
      (!strict || this.stage.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + 1.6 && this.clearPath(o, x, z))) &&
      this.shelters.every((s) => Math.hypot(s.x - x, s.z - z) > 5);
    for (const strict of [true, false]) {
      for (const distance of [5.5, 6.5, 4.5, 3.5]) {
        for (let k = 0; k < 18 && this.shelters.length < 3; k++) {
          const a = start + (k / 18) * Math.PI * 2;
          const x = this.center.x + Math.cos(a) * distance;
          const z = this.center.z + Math.sin(a) * distance;
          if (open(x, z, strict)) this.shelters.push(new THREE.Vector3(x, surfaceY(x, z), z));
        }
      }
      if (this.shelters.length) return;
    }
    // Nowhere suitable: shelter the player where they stand instead of forcing a hit.
    this.shelters.push(new THREE.Vector3(this.center.x, surfaceY(this.center.x, this.center.z), this.center.z));
  }

  /** Whether a straight run from the player to the spot misses the obstacle. */
  private clearPath(o: Obstacle, x: number, z: number): boolean {
    const dx = x - this.center.x;
    const dz = z - this.center.z;
    const along = clamp01(((o.x - this.center.x) * dx + (o.z - this.center.z) * dz) / (dx * dx + dz * dz));
    return Math.hypot(this.center.x + dx * along - o.x, this.center.z + dz * along - o.z) > o.radius + 0.5;
  }

  private freeze(): void {
    const { player, vfx } = this.stage;
    const points: { x: number; z: number; size: number }[] = [];
    for (let i = 0; i < 150; i++) {
      const r = Math.sqrt((i + 0.5) / 150) * (AbsoluteZero.REACH - 1);
      const x = this.center.x + Math.cos(i * 2.39996) * r;
      const z = this.center.z + Math.sin(i * 2.39996) * r;
      if (this.shelters.some((s) => Math.hypot(s.x - x, s.z - z) < AbsoluteZero.SHELTER + 0.3)) continue;
      points.push({ x, z, size: 0.7 + ((i * 37) % 10) * 0.07 });
    }
    this.spikes = spikeField(points, this.center, 0xb4e0f4, 0x2a78b0, 0.46);
    this.root.add(this.spikes);
    vfx.spawnParticles(this.center.clone().setY(this.center.y + 1), 0xcdf0ff, 40, 13);
    this.stage.shake(0.7);
    sound.playUltimateImpact(1, this.center);
    sound.playElement('shatter', 0.7, this.center);
    const safe = this.shelters.some((s) => this.distanceTo(s) <= AbsoluteZero.SHELTER + 0.1);
    if (!safe && this.distanceTo(this.center) <= AbsoluteZero.REACH) {
      vfx.spawnDamagePopup(player.position, 'FROZEN', 'reaction');
      this.hurt(this.def.damage, this.caster.position);
    }
  }

  protected tick(): boolean {
    const { u } = this.field;
    const after = this.t - this.def.release;
    u.uTime.value = this.t;
    u.uProgress.value = clamp01(this.t / this.def.release);
    this.hover(after < 0 ? 0.9 : 0);
    if (after < 0) return false;
    if (!this.spikes) this.freeze();
    this.field.blast(after, 0.6);
    for (const light of this.lights) light.material.uniforms.uOpacity.value = 0.4 * (1 - clamp01(after * 2));
    // Spikes shoot up, stand for a moment, then sink away.
    const rise = after < 0.12 ? after / 0.12 : 1 - clamp01((after - 1.0) / 0.5);
    this.spikes!.position.y = this.center.y - 2.6 * (1 - rise);
    return after > 1.5;
  }
}

/** Nyxaroth: an eye opens, drags the player in, then collapses. */
class DevouringEye extends EnemyUltimate {
  static readonly RADIUS = 6;
  static readonly PULL = 2.6;
  readonly center: THREE.Vector3;
  private readonly field: GroundField;
  private readonly eye = new THREE.Group();
  private collapsed = false;

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    const toCaster = caster.position.clone().sub(stage.player.position).setY(0);
    if (toCaster.lengthSq() < 0.01) toCaster.set(0, 0, 1);
    this.center = stage.player.position.clone().add(toCaster.setLength(2.4));
    this.center.y = surfaceY(this.center.x, this.center.z);
    this.field = new GroundField(this.center, DevouringEye.RADIUS, def.color);

    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(def.color).multiplyScalar(2.4) } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: `
        uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 3.0);
          // A slit pupil, always facing the camera.
          float y = vN.y / 0.78;
          float slit = 1.0 - smoothstep(0.0, 0.07, abs(vN.x) - 0.15 * (1.0 - y * y));
          slit *= step(abs(y), 1.0);
          gl_FragColor = vec4(vec3(0.008, 0.0, 0.02) + uColor * (f + slit * 0.9), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    const disc = new THREE.Mesh(new THREE.RingGeometry(1.25, 2.9, 64, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uTime: this.field.u.uTime, uColor: { value: new THREE.Color(def.color).multiplyScalar(1.8) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime; uniform vec3 uColor; varying vec3 vP;
        void main() {
          float r = length(vP.xz);
          float s = 0.55 + 0.45 * sin(atan(vP.z, vP.x) * 3.0 + r * 5.0 + uTime * 9.0);
          float a = smoothstep(1.25, 1.45, r) * (1.0 - smoothstep(1.8, 2.9, r)) * s;
          gl_FragColor = vec4(mix(uColor, vec3(2.2, 1.6, 2.4), a * a * 0.6), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    disc.rotation.set(0.35, 0, 0.18);
    this.eye.add(core, disc);
    this.eye.position.copy(this.center);
    this.eye.position.y += 3;
    this.root.add(this.field.mesh, this.eye);
  }

  protected tick(dt: number): boolean {
    const { u } = this.field;
    const { player, vfx } = this.stage;
    const after = this.t - this.def.release;
    u.uTime.value = this.t;
    this.hover(after < 0 ? 0.9 : 0);
    if (after < 0) {
      u.uProgress.value = clamp01(this.t / this.def.release);
      u.uSwirl.value = clamp01(this.t * 1.5);
      const open = clamp01(this.t / 0.7);
      // Grows steadily, then shrinks to a point just before it blows.
      this.eye.scale.setScalar(Math.max(0.02, (open * (2 - open) + this.t * 0.16) * Math.min(1, -after / 0.22)));
      const distance = this.distanceTo(this.center);
      if (distance > 0.3 && distance < 12 && !player.isDefeated) {
        const pull = DevouringEye.PULL * (player.waterState === 'swim' ? 0.4 : 1) * open * Math.min(1, (12 - distance) / 5);
        player.position.x += ((this.center.x - player.position.x) / distance) * pull * dt;
        player.position.z += ((this.center.z - player.position.z) / distance) * pull * dt;
      }
      return false;
    }
    if (!this.collapsed) {
      this.collapsed = true;
      this.eye.visible = false;
      vfx.spawnParticles(this.center.clone().setY(this.center.y + 2.4), 0xc77dff, 44, 14);
      this.stage.shake(0.85);
      sound.playUltimateImpact(1, this.center);
      sound.playElement('implode', 0.8, this.center);
      if (this.distanceTo(this.center) <= DevouringEye.RADIUS) this.hurt(this.def.damage, this.center);
    }
    this.field.blast(after);
    return after > 0.45;
  }
}

/** Gate Warden: a line of stone teeth tears forward through the ground. */
class Earthsplitter extends EnemyUltimate {
  static readonly LENGTH = 13;
  static readonly WIDTH = 1.4;
  static readonly SPEED = 17;
  private readonly origin = this.caster.position.clone();
  private readonly dir: THREE.Vector3;
  private readonly lane: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly rows: THREE.InstancedMesh[] = [];
  private struck = false;

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    this.dir = stage.player.position.clone().sub(this.origin).setY(0);
    if (this.dir.lengthSq() < 0.01) this.dir.set(0, 0, 1);
    this.dir.normalize();
    caster.group.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    const geo = new THREE.PlaneGeometry(Earthsplitter.WIDTH * 2, Earthsplitter.LENGTH, 4, 26)
      .rotateX(-Math.PI / 2).translate(0, 0, Earthsplitter.LENGTH / 2).rotateY(caster.group.rotation.y);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, surfaceY(this.origin.x + pos.getX(i), this.origin.z + pos.getZ(i)) - this.origin.y + 0.12);
    }
    this.lane = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
    this.lane.position.copy(this.origin);
    this.root.add(this.lane);
    const side = new THREE.Vector3(this.dir.z, 0, -this.dir.x);
    for (let d = 1.4; d < Earthsplitter.LENGTH; d += 1.3) {
      const points = [-0.9, 0, 0.9].map((s, i) => {
        const p = this.origin.clone().addScaledVector(this.dir, d + (i % 2) * 0.4).addScaledVector(side, s);
        return { x: p.x, z: p.z, size: 0.8 + i % 2 * 0.35 };
      });
      const row = spikeField(points, this.origin, 0x8d8577, 0x3a1c08);
      row.userData.distance = d;
      row.visible = false;
      this.rows.push(row);
      this.root.add(row);
    }
  }

  protected tick(dt: number): boolean {
    const after = this.t - this.def.release;
    if (after < 0) {
      this.lane.material.opacity = 0.2 + 0.4 * (this.t / this.def.release);
      return false;
    }
    if (after - dt < 0) {
      sound.playUltimateImpact(0.5, this.origin);
      this.stage.shake(0.3);
    }
    const front = after * Earthsplitter.SPEED;
    for (const row of this.rows) {
      const age = after - row.userData.distance / Earthsplitter.SPEED;
      row.visible = age > 0;
      row.position.y = this.origin.y - 2.6 * (1 - (age < 0.1 ? age / 0.1 : 1 - clamp01((age - 0.5) / 0.4)));
    }
    this.lane.material.opacity = 0.6 * (1 - clamp01(front / Earthsplitter.LENGTH));
    const rel = this.stage.player.position.clone().sub(this.origin).setY(0);
    const along = rel.dot(this.dir);
    const across = Math.abs(rel.x * this.dir.z - rel.z * this.dir.x);
    if (!this.struck && along > 0 && along < Math.min(front, Earthsplitter.LENGTH) && along > front - 3 &&
      across < Earthsplitter.WIDTH && this.airHeight() < 1.1) {
      this.struck = true;
      this.hurt(this.def.damage, this.origin);
    }
    return after > Earthsplitter.LENGTH / Earthsplitter.SPEED + 0.95;
  }
}

/** Hydro Slime: swells up and bursts into a ring of water. */
class TidalBloom extends EnemyUltimate {
  static readonly RADIUS = 3.3;
  private readonly field = new GroundField(this.caster.position, TidalBloom.RADIUS, this.def.color);

  constructor(caster: Caster, stage: Stage, def: UltimateDef) {
    super(caster, stage, def);
    this.root.add(this.field.mesh);
  }

  protected tick(): boolean {
    const grown = clamp01(this.t / this.def.release);
    const wobble = Math.sin(this.t * 34) * 0.05 * grown;
    this.field.u.uProgress.value = grown;
    this.caster.visualRoot.scale.set(1 + grown * 0.9 + wobble, 1 + grown * 0.7 - wobble, 1 + grown * 0.9 + wobble);
    if (grown < 1) return false;
    const center = this.field.mesh.position;
    const { vfx } = this.stage;
    vfx.spawnShockwaveRing(center, this.def.color, TidalBloom.RADIUS, 0.4);
    vfx.spawnParticles(center.clone().setY(center.y + 0.8), this.def.color, 18, 8);
    if (this.distanceTo(center) <= TidalBloom.RADIUS && this.airHeight() < 1.2) this.hurt(this.def.damage, center);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      vfx.spawnEnemyOrb(center, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), this.def.color, 115, this.stage.orbHit);
    }
    sound.playUltimateImpact(0.35, center);
    return true;
  }
}

const CASTS: Record<UltimateId, new (caster: Caster, stage: Stage, def: UltimateDef) => EnemyUltimate> = {
  overlord: AbyssalHarvest,
  ember: DragonheartFall,
  rime: AbsoluteZero,
  void: DevouringEye,
  warden: Earthsplitter,
  slime: TidalBloom,
  infernalWarden: Earthsplitter,
  magmaSlime: TidalBloom,
};

/** Sound of the gathering power. */
const ELEMENTS: Partial<Record<UltimateId, 'ignite' | 'freeze' | 'maw'>> = {
  ember: 'ignite', rime: 'freeze', void: 'maw', infernalWarden: 'ignite', magmaSlime: 'ignite',
};

export function castUltimate(id: UltimateId, caster: Caster, stage: Stage): Effect {
  sound.playUltimateCharge(Math.min(1, ULTIMATES[id].release / 3), caster.position);
  const element = ELEMENTS[id];
  if (element) sound.playElement(element, 0.55, caster.position);
  return new CASTS[id](caster, stage, ULTIMATES[id]);
}

/** Glowing copies of the katana's materials. Kept, because building their shaders anew stalls each cast. */
const swordGlow = new Map<THREE.Material, THREE.Material>();

/** Hero: a storm gathers over the target, then a colossal katana falls out of the sky. */
export class Heavenfall extends Effect {
  private readonly field: GroundField;
  private readonly sword = new THREE.Group();
  private readonly swordMats: THREE.Material[] = [];
  private readonly pillar = beam(0.5, 1.5, 12, 0x8b6cf0, 0);
  private bolts: { mesh: THREE.Mesh; born: number }[] = [];
  private nextBolt = 0.35;
  private landed = false;

  constructor(scene: THREE.Scene, private readonly center: THREE.Vector3, private readonly radius: number,
    private readonly impact: number, facing: number, katana: THREE.Object3D | null, private readonly vfx: VfxSystem) {
    super(scene);
    this.center = new THREE.Vector3(center.x, surfaceY(center.x, center.z), center.z);
    this.field = new GroundField(this.center, radius, 0x7c6cff);
    const blade = katana ? katana.clone() : new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.1, 0.02).translate(0, 0.55, 0));
    blade.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      // The real katana, lit from within. Cloned, because the hero's own sword uses the originals.
      const glow = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((original) => {
        const kept = swordGlow.get(original);
        if (kept) {
          this.swordMats.push(kept);
          return kept;
        }
        const m = original.clone() as THREE.MeshStandardMaterial;
        swordGlow.set(original, m);
        m.transparent = true;
        if (m.emissive) {
          m.emissive.setHex(0x3fb4ff);
          m.emissiveMap = null;
          m.emissiveIntensity = 1.5;
        }
        this.swordMats.push(m);
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? glow : glow[0];
      mesh.castShadow = false;
      mesh.userData.shared = true;
    });
    // Point down, and measure the tip so that it ends just under the ground.
    blade.rotation.x += Math.PI;
    const holder = new THREE.Group();
    holder.add(blade);
    const bounds = new THREE.Box3().setFromObject(holder);
    const size = 5.4 / Math.max(0.1, bounds.max.y - bounds.min.y);
    // Broadened, with the flat of the blade towards the hero, so it reads from the camera.
    holder.scale.set(size * 2.4, size, size * 3.6);
    this.sword.rotation.y = facing + Math.PI / 2;
    holder.position.y = -bounds.min.y * holder.scale.y - 0.45;
    this.sword.add(holder);
    this.sword.visible = false;
    this.sword.position.copy(this.center);
    this.pillar.position.copy(this.center);
    this.root.add(this.field.mesh, this.sword, this.pillar);
  }

  protected tick(): boolean {
    const { u } = this.field;
    const left = this.impact - this.t;
    u.uTime.value = this.t;
    this.bolts = this.bolts.filter(({ mesh, born }) => {
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - (this.t - born) / 0.16;
      if (this.t - born < 0.16) return true;
      this.discard(mesh);
      return false;
    });
    if (left > 0) {
      const gather = clamp01(this.t / 0.6);
      u.uSwirl.value = gather;
      u.uFill.value = gather * 0.7;
      u.uProgress.value = clamp01(this.t / this.impact);
      if (this.t > this.nextBolt) {
        this.nextBolt += 0.11;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * this.radius * 0.85;
        const foot = new THREE.Vector3(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
        foot.y = surfaceY(foot.x, foot.z);
        const sky = foot.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 13, (Math.random() - 0.5) * 4));
        const mesh = lightning(sky, foot, Math.random() < 0.5 ? 0xb79bff : 0x8be9ff);
        this.root.add(mesh);
        this.bolts.push({ mesh, born: this.t });
        this.vfx.spawnParticles(foot, 0xa5b4fc, 3, 5);
      }
      // The sword hangs in the sky, then drops in the last quarter second.
      const appear = clamp01((this.t - this.impact + 0.95) / 0.35);
      this.sword.visible = appear > 0;
      this.fadeSword(appear);
      this.sword.position.y = this.center.y + 7 * Math.sqrt(clamp01(left / 0.22));
      return false;
    }
    const after = -left;
    if (!this.landed) {
      this.landed = true;
      this.sword.position.y = this.center.y;
      this.vfx.spawnParticles(this.center.clone().setY(this.center.y + 0.6), 0x9be7ff, 48, 15);
    }
    this.pillar.material.uniforms.uOpacity.value = 0.5 * (1 - clamp01(after / 0.7));
    this.field.blast(after, 0.55);
    this.fadeSword(1 - clamp01((after - 0.55) / 0.5));
    return after > 1.05;
  }

  /** Visible at once, to have its shaders built. */
  show(): void { this.sword.visible = true; }

  private fadeSword(opacity: number): void {
    for (const m of this.swordMats) m.opacity = opacity;
  }
}

/**
 * Draw one of every effect material for the first few frames, so their shaders are
 * compiled while the game starts instead of freezing the first ultimate.
 */
export function warmUltimates(scene: THREE.Scene, at: THREE.Vector3, katana: THREE.Object3D | null = null): () => void {
  const group = new THREE.Group();
  const spot = new THREE.Vector3(at.x, 0, at.z);
  const eyeStage = { scene: group as unknown as THREE.Scene, player: { position: spot }, obstacles: [] } as unknown as Stage;
  const caster = { position: spot, group: new THREE.Group(), visualRoot: new THREE.Group() };
  new DevouringEye(caster, eyeStage, ULTIMATES.void);
  if (katana) new Heavenfall(group as unknown as THREE.Scene, spot, 1, 1, 0, katana, null as unknown as VfxSystem).show();
  group.add(lightning(spot, spot.clone().setY(1), 0xffffff), meteorRock(0.1), beam(0.1, 0.1, 0.1, 0xffffff), spikeField([{ x: spot.x, z: spot.z, size: 0.1 }], spot, 0xffffff, 0xffffff));
  group.traverse((o) => { o.frustumCulled = false; });
  group.scale.setScalar(0.001);
  group.position.copy(at);
  scene.add(group);
  // The materials stay alive (undisposed) so the compiled programs stay cached.
  return () => { scene.remove(group); keepAlive = group; };
}
export let keepAlive: THREE.Object3D | null = null;
