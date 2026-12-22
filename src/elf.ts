import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { armourMaterial, Finish, Forge, gem, spike, V3 } from './armor';
import { getToonGradientMap } from './toon';

/**
 * Elowen, the elf archer. She shares the CC0 Vita body, with her own skin, hair, ears, gown and bow.
 * Shapes are authored in metres in the avatar's T-pose, facing +Z, with her left on +X.
 */

const GOLD: Finish = { color: 0xe0b45c };
const LEAF: Finish = { color: 0x7d9a63, to: 0xc9d8a4 };
const PETAL: Finish = { color: 0xfff3f4, to: 0xffffff };

export interface ElfTextures { body: THREE.Texture; face: THREE.Texture; iris: THREE.Texture; boots: THREE.Texture }

export async function loadElfTextures(): Promise<ElfTextures | null> {
  const loader = new THREE.TextureLoader();
  const load = async (name: string) => {
    const texture = await loader.loadAsync(`./assets/elf/${name}.webp`);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  };
  try {
    const [body, face, iris, boots] = await Promise.all(['body', 'face', 'iris', 'boots'].map(load));
    return { body, face, iris, boots };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Cloth and hair: skinned to the avatar's bones, with wind added on the GPU.
// ---------------------------------------------------------------------------

type Weights = [VRMHumanBoneName, number][];
const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
const smooth = (v: number, a: number, b: number) => THREE.MathUtils.smoothstep(v, a, b);
const rad = THREE.MathUtils.degToRad;

interface SheetSpec {
  nu: number;
  nv: number;
  /** u runs across, v from the root (0) to the free end (1). */
  at(u: number, v: number): V3;
  color(u: number, v: number, out: THREE.Color): void;
  /** How freely this part moves in the wind, 0 to 1. */
  sway(u: number, v: number): number;
}

function sheet(s: SheetSpec): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let j = 0; j <= s.nv; j++) {
    for (let i = 0; i <= s.nu; i++) {
      const u = i / s.nu;
      const v = j / s.nv;
      pos.push(...s.at(u, v));
      s.color(u, v, c);
      col.push(c.r, c.g, c.b);
      sway.push(s.sway(u, v));
      if (i === s.nu || j === s.nv) continue;
      const q = j * (s.nu + 1) + i;
      index.push(q, q + s.nu + 1, q + 1, q + 1, q + s.nu + 1, q + s.nu + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

interface Breeze { uTime: { value: number }; uDrag: { value: THREE.Vector3 } }

function breezeMaterial(breeze: Breeze, key: string, glow: number): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ vertexColors: true, side: THREE.DoubleSide, gradientMap: getToonGradientMap() });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, breeze);
    // Applied after skinning, so the wind has the same direction whatever the pose.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sway;\nuniform float uTime;\nuniform vec3 uDrag;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        float bend = sway * sway;
        transformed += uDrag * bend;
        transformed.y += min(0.35, length(uDrag) * 0.4) * bend;
        transformed.x += sin(uTime * 1.6 + position.y * 5.0 + position.z * 4.0) * 0.012 * sway;
        transformed.z += sin(uTime * 2.1 + position.y * 6.0 + position.x * 8.0) * 0.02 * sway;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)};`);
  };
  material.customProgramCacheKey = () => `elf-${key}`;
  return material;
}

/** Joins sheets into one mesh that follows the avatar's own bones. */
function weave(vrm: VRM, parts: { geo: THREE.BufferGeometry; weights(p: THREE.Vector3): Weights }[], material: THREE.Material): THREE.SkinnedMesh {
  const names: VRMHumanBoneName[] = [];
  const bones: THREE.Bone[] = [];
  const p = new THREE.Vector3();
  const boneIndex = (name: VRMHumanBoneName): number => {
    const at = names.indexOf(name);
    if (at >= 0) return at;
    const node = vrm.humanoid.getRawBoneNode(name) ?? vrm.humanoid.getRawBoneNode('hips')!;
    names.push(name);
    bones.push(node as THREE.Bone);
    return names.length - 1;
  };
  for (const { geo, weights } of parts) {
    const pos = geo.attributes.position;
    const ids = new Uint16Array(pos.count * 4);
    const ws = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const list = weights(p.fromBufferAttribute(pos, i)).filter(([, w]) => w > 0.001).slice(0, 4);
      const total = list.reduce((sum, [, w]) => sum + w, 0);
      list.forEach(([name, w], k) => { ids[i * 4 + k] = boneIndex(name); ws[i * 4 + k] = w / total; });
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(ws, 4));
  }
  const merged = mergeGeometries(parts.map((part) => part.geo));
  parts.forEach((part) => part.geo.dispose());
  // The avatar's own axes face -Z.
  merged.rotateY(Math.PI);
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  vrm.scene.add(mesh);
  vrm.scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  return mesh;
}

// ---------------------------------------------------------------------------
// Hair
// ---------------------------------------------------------------------------

const SKULL = { y: 1.566, z: -0.004, rx: 0.096, ry: 0.116, rz: 0.116 };

/** Point on the skull. `around` is 0 at the face and 180 at the back; `up` is the elevation. Degrees. */
function scalp(around: number, up: number, lift = 0): V3 {
  const a = rad(around);
  const e = rad(up);
  return [
    Math.sin(a) * Math.cos(e) * (SKULL.rx + lift), SKULL.y + Math.sin(e) * (SKULL.ry + lift),
    SKULL.z + Math.cos(a) * Math.cos(e) * (SKULL.rz + lift),
  ];
}

const HAIR = { root: new THREE.Color(0xc99445), mid: new THREE.Color(0xf0c877), tip: new THREE.Color(0xf9e3a8), shine: new THREE.Color(0xfff6d2) };

/** One flat, slightly rounded lock of hair along `path`. */
function lock(path: V3[], width: number, shade = 1, seg = 26): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const p = new THREE.Vector3();
  const out = new THREE.Vector3();
  const along = new THREE.Vector3();
  const across = new THREE.Vector3();
  const total = curve.getLength();
  return sheet({
    nu: 4, nv: seg,
    at(u, v) {
      curve.getPointAt(v, p);
      curve.getTangentAt(v, along);
      // Away from the skull, and lower down away from the spine.
      out.set(p.x, Math.max(0, p.y - SKULL.y), p.z - (p.y > 1.45 ? SKULL.z : 0.02)).normalize();
      across.crossVectors(along, out).normalize();
      out.crossVectors(across, along);
      const side = u * 2 - 1;
      const w = width * (0.35 + 0.65 * smooth(v, 0, 0.16)) * Math.pow(Math.max(0, 1 - Math.pow(v, 3.2)), 0.75);
      p.addScaledVector(across, side * w / 2).addScaledVector(out, (1 - side * side) * w * 0.2);
      return [p.x, p.y, p.z];
    },
    color(u, v, c) {
      const side = Math.abs(u * 2 - 1);
      c.lerpColors(HAIR.root, HAIR.mid, smooth(v * total, 0, 0.1));
      c.lerp(HAIR.tip, smooth(v, 0.35, 1));
      // A soft band of light around the crown.
      if (v * total < 0.3) c.lerp(HAIR.shine, 0.75 * Math.exp(-(((curve.getPointAt(v).y - 1.64) / 0.012) ** 2)) * (1 - side * 0.6));
      c.multiplyScalar(shade * (1 - 0.2 * side * side));
    },
    sway: (_, v) => smooth(v * total, 0.22, Math.max(0.6, total)),
  });
}

/** Close-fitting cap with a clean hairline, so no scalp shows between the locks. */
function hairCap(): THREE.BufferGeometry {
  return sheet({
    nu: 48, nv: 10,
    at(u, v) {
      const around = u * 360 - 180;
      const a = Math.abs(around);
      const line = a < 100 ? THREE.MathUtils.lerp(43, -18, smooth(a, 30, 88)) : THREE.MathUtils.lerp(-18, -55, smooth(a, 100, 150));
      return scalp(around, THREE.MathUtils.lerp(90, line, v), 0.007);
    },
    color: (_, v, c) => { c.lerpColors(HAIR.mid, HAIR.root, 0.35 + 0.35 * v); },
    sway: () => 0,
  });
}

function hairLocks(): THREE.BufferGeometry[] {
  const locks: THREE.BufferGeometry[] = [hairCap()];
  const noise = (i: number) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
  const lerp = THREE.MathUtils.lerp;
  for (const s of [-1, 1]) {
    const add = (path: V3[], width: number, shade?: number) => locks.push(lock(path.map(([x, y, z]): V3 => [x * s, y, z]), width, shade));
    const part = (up: number, lift = 0.008): V3 => {
      const [, y, z] = scalp(0, up, lift);
      return [0.001, y, z];
    };
    // Two layers fall from the parting, pass behind the ears and run down the back.
    for (let layer = 0; layer < 2; layer++) {
      const n = layer ? 12 : 10;
      for (let i = 0; i < n; i++) {
        const k = i / (n - 1);
        const j = noise(i * 3 + layer * 41 + (s > 0 ? 7 : 0));
        const around = lerp(layer ? 84 : 92, 178, k);
        const lift = layer ? 0.016 : 0.008;
        const side = lerp(0.128, 0.012, k) + (j - 0.5) * 0.012;
        const back = lerp(-0.075, -0.118, smooth(k, 0, 0.6)) - layer * 0.012;
        const end = 0.8 + 0.14 * j + (1 - k) * 0.1;
        add([
          part(lerp(52, 128, Math.pow(k, 0.8)), lift), scalp(around * 0.75, lerp(52, 66, k), lift + 0.004), scalp(around, 30, lift + 0.006), scalp(around, 0, lift + 0.006),
          [lerp(0.108, 0.012, k), 1.46, lerp(-0.045, -0.122, smooth(k, 0, 0.5)) - layer * 0.008],
          [side, 1.33, back], [side * 1.06, 1.16, back - 0.004], [side * 1.12, 1.0, back - 0.022], [side * 1.05, end, back - 0.03],
        ], 0.056 - layer * 0.008, layer ? 1 : 0.88);
      }
    }
    // Short layer over the temples, tucked behind the ears.
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      add([
        part(lerp(45, 66, k), 0.011), scalp(lerp(30, 60, k), lerp(44, 56, k), 0.013), scalp(lerp(58, 88, k), lerp(30, 36, k), 0.014),
        scalp(lerp(80, 104, k), 8, 0.013), scalp(lerp(98, 116, k), -22, 0.01), [0.07, 1.44, -0.06],
      ], 0.046, 0.94 + 0.05 * (i % 2));
    }
    // Long locks frame the face and rest on the chest.
    for (let i = 0; i < 5; i++) {
      const k = i / 4;
      const out = 0.004 * i;
      add([
        part(lerp(43, 60, k), 0.012), scalp(lerp(34, 52, k), lerp(39, 46, k), 0.014), scalp(lerp(60, 76, k), 18, 0.014),
        [0.097 + out * 0.6, 1.53, lerp(0.05, 0.026, k)], [0.092 + out, 1.44, 0.056 - k * 0.018],
        [0.084 + out * 1.6, 1.35, 0.088 - k * 0.012], [0.08 + out * 1.8, 1.25, 0.142 - k * 0.012], [0.084 + out * 1.4, 1.13, 0.138 - k * 0.01],
        [0.09 + out, 1.02 + 0.05 * noise(i + 5), 0.126],
      ], 0.032 - k * 0.004, 1.03);
    }
    // Wisps across the forehead.
    add([part(44, 0.012), scalp(17, 36, 0.013), scalp(33, 18, 0.012), scalp(46, 2, 0.011), scalp(54, -14, 0.008)], 0.017, 1.04);
    add([part(44, 0.014), scalp(10, 38, 0.014), scalp(22, 22, 0.014), scalp(31, 8, 0.014)], 0.011, 1.05);
    add([part(50, 0.014), scalp(30, 42, 0.016), scalp(50, 24, 0.016), scalp(61, 2, 0.016), [0.093, 1.47, 0.058], [0.084, 1.41, 0.068]], 0.016, 1.06);
  }
  return locks;
}

function hairWeights(p: THREE.Vector3): Weights {
  // Hair leaves the head at the neck and then rests on the body, so it never cuts through the back.
  const body = smooth(1.5 - p.y, 0, 0.16);
  const low = smooth(1.2 - p.y, 0, 0.22);
  return [['head', 1 - body], ['upperChest', body * (1 - low)], ['spine', body * low * 0.6], ['hips', body * low * 0.4]];
}

// ---------------------------------------------------------------------------
// Gown
// ---------------------------------------------------------------------------

const CLOTH = {
  ivory: new THREE.Color(0xfbf3e0), fold: new THREE.Color(0xcdb98c), sage: new THREE.Color(0x88a873), deep: new THREE.Color(0x4f7750),
  gold: new THREE.Color(0xdcae58), sheer: new THREE.Color(0xb3cc98),
};
const WAIST = 1.035;

/** Panel of the skirt between two angles (0 = front, degrees). */
function skirt(from: number, to: number, hem: number, flare: number, lift: number, a: THREE.Color, b: THREE.Color, folds: number): THREE.BufferGeometry {
  const lerp = THREE.MathUtils.lerp;
  const body = (y: number): [number, number, number] => {
    const k = clamp01((WAIST - y) / (WAIST - hem));
    const hip = smooth(WAIST - y, 0, 0.1);
    return [lerp(0.108, 0.148, hip) + flare * k ** 1.35, lerp(0.088, 0.104, hip) + flare * 0.95 * k ** 1.35, 0.012 * (1 - hip)];
  };
  const edge = (u: number) => Math.min(u, 1 - u) * (to - from);
  return sheet({
    nu: Math.round((to - from) / 5), nv: 22,
    at(u, v) {
      const angle = rad(lerp(from, to, u));
      // The sides of each panel curve up towards the slit.
      const short = 0.16 * (1 - smooth(edge(u), 0, 34));
      const y = WAIST - v * (WAIST - hem) * (1 - short);
      const [rx, rz, cz] = body(y);
      const wave = lift + Math.sin(angle * folds) * 0.016 * v + 0.006 * v;
      return [Math.sin(angle) * (rx + wave), y, cz + Math.cos(angle) * (rz + wave)];
    },
    color(u, v, c) {
      const angle = rad(lerp(from, to, u));
      c.lerpColors(a, b, v ** 1.7);
      c.lerp(CLOTH.fold, 0.4 * smooth(-Math.sin(angle * folds), 0.1, 1) * (0.3 + v * 0.7) * (b === CLOTH.sage ? 0.6 : 1));
      if (v > 0.965 || edge(u) < 2.4) c.copy(CLOTH.gold);
    },
    sway: (_, v) => 0.75 * smooth(v, 0.12, 1),
  });
}

function skirtWeights(p: THREE.Vector3): Weights {
  const drop = WAIST - p.y;
  const leg = 0.82 * smooth(drop, 0.06, 0.36);
  const left = smooth(p.x, -0.09, 0.09);
  // Below the knee the cloth only partly follows the shin, so that it trails while running.
  const shin = 0.45 * smooth(0.6 - p.y, 0, 0.25) * (p.z < 0 ? 1 : 0.6);
  return [
    ['hips', 1 - leg], ['leftUpperLeg', leg * left * (1 - shin)], ['rightUpperLeg', leg * (1 - left) * (1 - shin)],
    [left > 0.5 ? 'leftLowerLeg' : 'rightLowerLeg', leg * shin * Math.max(left, 1 - left)],
  ];
}

/** Off-shoulder sleeve: snug on the upper arm, wide and open at the wrist. */
function sleeve(s: 1 | -1): THREE.BufferGeometry {
  return sheet({
    nu: 22, nv: 14,
    at(u, v) {
      const a = u * Math.PI * 2;
      const wide = 0.047 + 0.012 * Math.sin(v * Math.PI) + 0.085 * v ** 2.4;
      const low = Math.max(0, -Math.cos(a));
      const reach = THREE.MathUtils.lerp(0.165, 0.5, v) + 0.07 * low * v ** 3;
      const wave = 1 + 0.05 * Math.sin(a * 7) * v;
      return [s * reach, 1.339 + Math.cos(a) * wide * wave - 0.05 * low * v ** 2, 0.001 + Math.sin(a) * wide * 0.92 * wave];
    },
    color(u, v, c) {
      c.lerpColors(CLOTH.ivory, CLOTH.sheer, smooth(v, 0.1, 0.95));
      c.lerp(CLOTH.fold, 0.35 * smooth(Math.sin(u * Math.PI * 14), 0.2, 1) * v);
      if (v < 0.04 || v > 0.94) c.copy(CLOTH.gold);
    },
    sway: (_, v) => 0.34 * smooth(v, 0.4, 1),
  });
}

function sleeveWeights(p: THREE.Vector3): Weights {
  const side = p.x > 0 ? 'left' : 'right';
  const lower = smooth(Math.abs(p.x), 0.285, 0.37);
  return [[`${side}UpperArm`, 1 - lower], [`${side}LowerArm`, lower]];
}

/** Chiffon cape hanging from the shoulder blades. */
function cape(): THREE.BufferGeometry {
  return sheet({
    nu: 18, nv: 16,
    at(u, v) {
      const side = u * 2 - 1;
      const half = THREE.MathUtils.lerp(0.125, 0.25, v ** 0.8);
      return [side * half, 1.262 - v * (0.7 - 0.16 * side * side), -0.066 - 0.028 * Math.cos(side * 1.4) - v * 0.17 + Math.sin(side * 13) * 0.014 * v];
    },
    color(u, v, c) {
      c.lerpColors(CLOTH.sage, CLOTH.deep, v * 0.9);
      c.lerp(CLOTH.sheer, 0.4 * smooth(Math.sin(u * 26), 0.2, 1));
      if (v > 0.955 || u < 0.03 || u > 0.97) c.copy(CLOTH.gold);
    },
    sway: (_, v) => smooth(v, 0.05, 1),
  });
}

function capeWeights(p: THREE.Vector3): Weights {
  const low = smooth(1.2 - p.y, 0, 0.3);
  return [['upperChest', 1 - low], ['spine', low * 0.4], ['hips', low * 0.6]];
}

// ---------------------------------------------------------------------------
// Ears, crown, jewellery, quiver
// ---------------------------------------------------------------------------

/** Long pointed ear. It uses the face's own material; the corner of that texture runs from skin to pink. */
function ear(s: 1 | -1): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const nu = 16;
  const nv = 8;
  const base = new THREE.Vector3(0.088, 1.512, -0.008);
  const length = new THREE.Vector3(0.232, 1.574, -0.07).sub(base);
  const along = length.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  const face = new THREE.Vector3().crossVectors(along, up).normalize();
  if (face.z < 0) face.negate();
  const p = new THREE.Vector3();
  for (const front of [true, false]) {
    const start = pos.length / 3;
    for (let i = 0; i <= nu; i++) {
      const t = i / nu;
      const half = 0.029 * Math.pow(1 - t, 0.72) * (0.78 + 1.44 * t * (1 - t));
      for (let j = 0; j <= nv; j++) {
        const w = (j / nv) * 2 - 1;
        const rim = 1 - w * w;
        p.copy(base).addScaledVector(length, t).addScaledVector(up, w * half + 0.012 * Math.sin(t * Math.PI) - 0.004);
        p.addScaledVector(face, front ? -0.011 * rim * rim * (1 - t) + 0.002 : -0.015 * rim * (1 - t * 0.8) - 0.001);
        pos.push(p.x * s, p.y, p.z);
        const pink = front ? 0.15 + 0.75 * rim * rim * (1 - t * 0.5) : 0.05 + 0.4 * t;
        uv.push((3 + pink * 56) / 1024, 30 / 1024);
        if (i === nu || j === nv) continue;
        const q = start + i * (nv + 1) + j;
        const quad = [q, q + nv + 1, q + 1, q + 1, q + nv + 1, q + nv + 2];
        // Front and back face away from each other, and the right ear is mirrored.
        index.push(...(front === (s > 0) ? quad : quad.reverse()));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** A pointed leaf growing from `at` towards `dir`. */
export function leaf(at: V3, dir: V3, size: number, facing: V3 = [0, 0, 1], wide = 0.36): THREE.BufferGeometry {
  const along = new THREE.Vector3(...dir).normalize();
  const side = new THREE.Vector3().crossVectors(along, new THREE.Vector3(...facing)).normalize();
  const up = new THREE.Vector3().crossVectors(side, along);
  const rows: [number, number][] = [[0, 0.12], [0.22, 0.8], [0.45, 1], [0.75, 0.58], [1, 0.02]];
  const pos: number[] = [];
  const t: number[] = [];
  const index: number[] = [];
  rows.forEach(([v, w], j) => {
    for (const k of [-1, 0, 1]) {
      const p = new THREE.Vector3(...at).addScaledVector(along, v * size).addScaledVector(side, k * w * size * wide)
        .addScaledVector(up, (k ? 0.1 : 0) * w * size + 0.36 * size * v * (1 - v));
      pos.push(p.x, p.y, p.z);
      t.push(k ? 1 : 0.3);
      if (j === rows.length - 1 || k === 1) continue;
      const q = j * 3 + k + 1;
      index.push(q, q + 3, q + 1, q + 1, q + 3, q + 4);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

type Put = (geo: THREE.BufferGeometry, finish: Finish) => void;

function flower(put: Put, at: V3, facing: V3, size: number): void {
  const n = new THREE.Vector3(...facing).normalize();
  const a = new THREE.Vector3(0.3, 1, 0.2).cross(n).normalize();
  const b = new THREE.Vector3().crossVectors(n, a);
  for (let i = 0; i < 5; i++) {
    const k = (i / 5) * Math.PI * 2;
    const dir = a.clone().multiplyScalar(Math.cos(k)).addScaledVector(b, Math.sin(k)).addScaledVector(n, 0.35);
    put(leaf(at, dir.toArray() as V3, size, n.toArray() as V3, 0.42), PETAL);
  }
  put(gem(size * 0.2, [1, 1, 1], new THREE.Vector3(...at).addScaledVector(n, size * 0.16).toArray() as V3), { color: 0xf2c14e });
}

/** Circlet, laurel and flowers, relative to the head bone. */
function forgeCrown(f: Forge, head: THREE.Vector3): void {
  const put: Put = (geo, finish) => { f.add('head', geo.translate(-head.x, -head.y, -head.z), finish); };
  const ring = (around: number, up = 0, lift = 0.024): V3 => scalp(around, 30 - 10 * Math.cos(rad(around)) + up, lift);
  const line = (points: V3[], r: number, tip = r) => put(spike(points, r, { tip, sides: 5, seg: points.length * 5 }), GOLD);
  for (const s of [-1, 1]) {
    line([0, 12, 25, 40, 55, 70, 85, 100].map((a) => ring(a * s)), 0.0026);
    // Filigree: a heart at the brow, then scrolls that shrink towards the temples.
    line([ring(0, -9), ring(s * 6, -3), ring(s * 11, 3), ring(s * 9, 8), ring(s * 4, 8), ring(s * 1.5, 3)], 0.0024, 0.0016);
    for (const [a, k] of [[21, 1], [36, 0.8], [50, 0.62]]) {
      line([ring(s * (a - 8 * k), 0), ring(s * (a - 5 * k), 6 * k), ring(s * (a + 1), 9 * k), ring(s * (a + 5 * k), 5 * k), ring(s * (a + 1), 2.5 * k), ring(s * (a - 1), 5 * k)], 0.0021 * (0.6 + k * 0.4), 0.0012);
      line([ring(s * (a - 3 * k), 0), ring(s * (a + 3 * k), -5 * k), ring(s * (a + 7 * k), -3 * k)], 0.0018, 0.0008);
    }
    // The laurel rises beside the head like a pair of wings.
    const stem: V3[] = [[s * 0.1, 1.584, 0.014], [s * 0.13, 1.618, 0.004], [s * 0.15, 1.664, -0.004], [s * 0.148, 1.71, -0.006], [s * 0.126, 1.75, -0.002]];
    const path = new THREE.CatmullRomCurve3(stem.map((p) => new THREE.Vector3(...p)));
    put(spike(stem, 0.0042, { tip: 0.0015, sides: 5, seg: 16 }), { color: 0xb9954d });
    for (let i = 0; i < 13; i++) {
      const t = 0.04 + (i / 12) * 0.96;
      const p = path.getPointAt(t);
      const d = path.getTangentAt(t);
      const side = i % 2 ? 1 : -1;
      const dir: V3 = i === 12 ? [d.x, d.y, 0] : [d.x + s * side * 0.85, d.y * 0.9 + 0.1, (i % 3 - 1) * 0.35];
      put(leaf([p.x, p.y, p.z], dir, 0.052 - t * 0.016, [s * 0.15, 0.1, 1]), i % 4 === 1 ? { color: 0x93ab72, to: 0xe2e7bb } : LEAF);
    }
    for (const [t, dz, size] of [[0.08, 0.018, 0.021], [0.34, 0.016, 0.019], [0.6, 0.014, 0.016], [0.82, 0.012, 0.013]]) {
      const p = path.getPointAt(t);
      flower(put, [p.x + s * 0.003, p.y, p.z + dz], [s * 0.35, 0.15, 1], size);
    }
    // More leaves lie back over the hair.
    for (let i = 0; i < 7; i++) {
      const a = 84 + i * 14;
      const n = scalp(a * s, 0);
      put(leaf(ring(a * s, 0, 0.022), [s * Math.cos(rad(a)) * 0.9, i % 2 ? 0.35 : -0.28, -Math.sin(rad(a))], 0.036, [n[0] * 10, 0.3, n[2] * 10]), LEAF);
    }
    // Earrings
    put(spike([[s * 0.104, 1.488, 0.006], [s * 0.107, 1.466, 0.008]], 0.0011, { tip: 0.0011, sides: 4 }), GOLD);
    put(gem(0.0062, [0.75, 1.7, 0.75], [s * 0.107, 1.457, 0.008]), { color: 0x7fe0a0 });
  }
  put(gem(0.0065, [0.9, 1.6, 0.55], ring(0, 1.5, 0.027)), { color: 0x86efac });
  put(gem(0.0048, [0.7, 1.9, 0.6], ring(0, -13.5, 0.023)), GOLD);
}

function forgeJewellery(f: Forge, rest: (bone: VRMHumanBoneName) => THREE.Vector3): void {
  const at = (bone: VRMHumanBoneName): Put => (geo, finish) => {
    const o = rest(bone);
    f.add(bone, geo.translate(-o.x, -o.y, -o.z), finish);
  };
  // Girdle of leaves
  const hips = at('hips');
  const belt = (deg: number, y: number, lift = 0): V3 => [Math.sin(rad(deg)) * (0.112 + lift), y, 0.012 + Math.cos(rad(deg)) * (0.096 + lift)];
  const dip = (deg: number) => 1.032 - 0.03 * Math.exp(-((deg / 26) ** 2));
  for (const r of [0.0, 0.016]) {
    const loop = Array.from({ length: 24 }, (_, i): V3 => { const d = i * 15 - 180; return belt(d, dip(d) + r, 0.004); });
    hips(spike(loop, 0.0032, { tip: 0.0032, sides: 5, seg: 72, closed: true }), GOLD);
  }
  for (let i = 0; i < 20; i++) {
    const d = i * 18 - 171;
    const s = Math.sign(d);
    const a = rad(d);
    hips(leaf(belt(d, dip(d) + 0.008, 0.006), [s * Math.cos(a), i % 2 ? 0.55 : -0.55, -s * Math.sin(a)], 0.032, [Math.sin(a), 0, Math.cos(a)]), i % 2 ? GOLD : LEAF);
  }
  flower(hips, belt(0, dip(0) + 0.008, 0.014), [0, 0.05, 1], 0.024);
  for (const s of [-1, 1]) {
    hips(spike([belt(s * 8, 1.0, 0.012), belt(s * 14, 0.93, 0.05), belt(s * 10, 0.84, 0.062)], 0.0017, { tip: 0.0012, sides: 4 }), GOLD);
    hips(leaf(belt(s * 10, 0.845, 0.062), [0, -1, 0.05], 0.03, [0, 0, 1]), LEAF);
  }
  // Necklace
  const chest = at('upperChest');
  chest(spike([[-0.062, 1.386, 0.0], [-0.045, 1.368, 0.05], [-0.02, 1.345, 0.078], [0, 1.333, 0.088], [0.02, 1.345, 0.078], [0.045, 1.368, 0.05], [0.062, 1.386, 0.0]], 0.0014, { tip: 0.0014, sides: 4, seg: 28 }), GOLD);
  chest(gem(0.0075, [0.8, 1.6, 0.6], [0, 1.319, 0.095]), { color: 0x86efac });
  // Brooches hold the cape
  for (const s of [-1, 1]) flower(chest, [s * 0.112, 1.272, -0.058], [s * 0.8, 0.3, -0.5], 0.02);

  // Quiver, slung low on the right
  const spine = at('spine');
  const tilt = (geo: THREE.BufferGeometry) => geo.rotateZ(0.5).rotateX(0.14).translate(-0.1, 1.06, -0.175);
  const leather = { color: 0x8a6a45 };
  spine(tilt(new THREE.CylinderGeometry(0.036, 0.026, 0.36, 12, 1, true)), leather);
  spine(tilt(new THREE.SphereGeometry(0.0262, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -0.18, 0)), GOLD);
  for (const y of [0.178, 0.1, -0.13]) spine(tilt(new THREE.TorusGeometry(0.033 + y * 0.028, 0.0042, 5, 16).rotateX(Math.PI / 2).translate(0, y, 0)), GOLD);
  for (let i = 0; i < 4; i++) spine(tilt(leaf([0.0, -0.1 + i * 0.05, -0.034], [i % 2 ? 0.7 : -0.7, 1, 0], 0.045, [0, 0, -1])), LEAF);
  for (let i = 0; i < 6; i++) {
    const x = Math.cos(i * 2.4) * 0.017;
    const z = Math.sin(i * 2.4) * 0.017;
    const top = 0.25 + (i % 3) * 0.016;
    spine(tilt(spike([[x, 0.1, z], [x * 1.4, top, z * 1.4]], 0.0028, { tip: 0.0028, sides: 4, seg: 2 })), { color: 0xe9dfc4 });
    for (const t of [0, 1, 2]) {
      const k = i * 2.4 + t * 2.09;
      spine(tilt(leaf([x * 1.4, top - 0.03, z * 1.4], [Math.cos(k) * 0.4, 1, Math.sin(k) * 0.4], 0.04, [Math.cos(k + 1.57), 0, Math.sin(k + 1.57)], 0.2)), { color: 0xb8d89a, to: 0xf4ffe6 });
    }
  }
}

// ---------------------------------------------------------------------------
// Bow
// ---------------------------------------------------------------------------

/** Arrow pointing along +Z with its nock at the origin. */
export function buildArrow(solid: THREE.Material, glow: THREE.Material): THREE.Group {
  return Forge.weapon((add) => {
    add(spike([[0, 0, 0], [0, 0, 0.66]], 0.0045, { tip: 0.004, sides: 5, seg: 2 }), { color: 0xf6efd8 });
    add(gem(0.016, [0.75, 0.75, 3.2], [0, 0, 0.7]), { color: 0x9dffb4, glow: 1.5 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      add(leaf([0, 0, 0.15], [Math.cos(a) * 0.2, Math.sin(a) * 0.2, -1], 0.13, [-Math.sin(a), Math.cos(a), 0], 0.22), { color: 0x9fdc8c, to: 0xf2ffe0 });
    }
  }, solid, glow);
}

const NOCK_REST = -0.17;

/** Recurve bow. The grip is at the origin, the limbs run along Y and it shoots along +Z. */
export class Bow {
  readonly object = new THREE.Group();
  private readonly strings: THREE.Mesh[] = [];
  private readonly arrow: THREE.Group;
  private readonly nock = new THREE.Vector3(0, 0, NOCK_REST);
  private readonly goal = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  private readonly stringMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8ffd9).multiplyScalar(1.3) });
  private readonly solid = armourMaterial(new THREE.Color(0x3a4a2a), { roughness: 0.5, metalness: 0.15 });
  private readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private hum = 0;
  private time = 0;
  drawn = false;

  constructor() {
    this.object.name = 'ElvenBow';
    this.object.add(Forge.weapon((add) => {
      const wood: Finish = { color: 0xf3ead2, to: 0xe2bd6b };
      add(spike([[0, -0.085, -0.004], [0, 0, 0.004], [0, 0.085, -0.004]], 0.0135, { tip: 0.0135, sides: 8, seg: 8 }), { color: 0x7a5a38 });
      for (const s of [-1, 1]) {
        add(spike([[0, s * 0.075, 0], [0, s * 0.2, 0.045], [0, s * 0.36, 0.028], [0, s * 0.52, -0.065], [0, s * 0.635, -0.165], [0, s * 0.7, -0.16], [0, s * 0.735, -0.115]], 0.0175, { tip: 0.0045, sides: 7, seg: 34, flat: 0.8 }), wood);
        // A gold vine winds along the limb, and leaves open from it.
        add(spike([[0.012, s * 0.09, 0.012], [-0.016, s * 0.18, 0.05], [0.016, s * 0.28, 0.054], [-0.012, s * 0.38, 0.03], [0.01, s * 0.48, -0.028]], 0.0038, { tip: 0.0015, sides: 4, seg: 30 }), GOLD);
        add(new THREE.TorusGeometry(0.0165, 0.0042, 5, 12).rotateX(Math.PI / 2).translate(0, s * 0.084, 0), GOLD);
        for (const [y, z, side, size] of [[0.15, 0.045, 1, 0.07], [0.23, 0.058, -1, 0.08], [0.33, 0.045, 1, 0.07], [0.43, 0.01, -1, 0.06], [0.53, -0.06, 1, 0.05]]) {
          add(leaf([side * 0.01, s * y, z], [side * 0.55, s, 0.42], size, [side, 0, 1]), side > 0 ? LEAF : GOLD);
        }
        add(leaf([0, s * 0.7, -0.15], [0, s * 0.7, 0.7], 0.075, [1, 0, 0]), GOLD);
        flower(add, [0, s * 0.115, 0.03], [0, s * 0.2, 1], 0.026);
        add(gem(0.011, [0.8, 1.7, 0.8], [0, s * 0.6, -0.125]), { color: 0x8dffab, glow: 1.5 });
      }
      add(gem(0.015, [0.8, 1.8, 0.8], [0, 0, 0.022]), { color: 0x8dffab, glow: 1.5 });
    }, this.solid, this.glow));
    const geometry = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 4).translate(0, 0.5, 0);
    for (let i = 0; i < 2; i++) {
      const string = new THREE.Mesh(geometry, this.stringMaterial);
      this.strings.push(string);
      this.object.add(string);
    }
    this.arrow = buildArrow(this.solid, this.glow);
    this.arrow.visible = false;
    this.object.add(this.arrow);
    this.layString();
  }

  /** Pull the string to a point in the world. */
  draw(hand: THREE.Vector3): void {
    this.drawn = true;
    this.goal.copy(hand);
    this.object.worldToLocal(this.goal);
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, -0.06, 0.06);
    this.goal.y = THREE.MathUtils.clamp(this.goal.y, -0.12, 0.12);
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, -0.62, NOCK_REST);
  }

  release(): void {
    if (this.drawn) this.hum = 1;
    this.drawn = false;
  }

  update(dt: number): void {
    this.time += dt;
    this.hum *= Math.exp(-9 * dt);
    if (this.drawn) this.nock.copy(this.goal);
    else this.nock.set(0, 0, NOCK_REST + Math.sin(this.time * 95) * 0.035 * this.hum);
    this.arrow.visible = this.drawn;
    if (this.drawn) {
      this.arrow.position.copy(this.nock);
      // It rests on the grip.
      this.arrow.rotation.set(Math.atan2(this.nock.y - 0.02, -this.nock.z), Math.atan2(-this.nock.x, -this.nock.z), 0);
    }
    this.layString();
  }

  private layString(): void {
    this.strings.forEach((string, i) => {
      this.tip.set(0, (i ? 1 : -1) * 0.662, -0.168).sub(this.nock);
      string.position.copy(this.nock);
      string.scale.y = this.tip.length();
      string.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.tip.normalize());
    });
  }
}

// ---------------------------------------------------------------------------

export interface ElfCostume {
  update(dt: number): void;
  dispose(): void;
  /** Moves a face that is not the avatar's own. Both from 0 to 1. */
  express?(mouth: number, shut: number): void;
}

/** Turns the Vita avatar into Elowen. Without textures (tests) only the shapes are added. */
export function dressElf(vrm: VRM, textures: ElfTextures | null): ElfCostume {
  const undo: (() => void)[] = [];
  const hide = (node: THREE.Object3D) => {
    if (!node.visible) return;
    node.visible = false;
    undo.push(() => { node.visible = true; });
  };
  let faceMaterial: THREE.Material | null = null;
  const skins: [RegExp, keyof ElfTextures][] = [[/Body_00_SKIN/, 'body'], [/Face_00_SKIN/, 'face'], [/EyeIris/, 'iris'], [/Shoes/, 'boots']];
  const tints: [RegExp, number, number][] = [[/Eyeline/, 0x8a5a3c, 0x6e452e], [/Eyelash/, 0x7a4c30, 0x5d3824], [/FaceBrow/, 0xc99a52, 0xa87c3e]];
  const seen = new Set<THREE.Material>();
  vrm.scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const name = list[0].name;
    if (/HAIR|Tops/.test(name)) hide(mesh);
    if (/Face_00_SKIN/.test(name)) {
      faceMaterial = list[0];
      // The round ears are a separate, smaller piece with the same material.
      if (mesh.geometry.getIndex()!.count < 900) hide(mesh);
    }
    for (const material of list as (THREE.Material & Record<string, any>)[]) {
      if (seen.has(material)) continue;
      seen.add(material);
      const skin = skins.find(([match]) => match.test(name));
      if (skin && textures) {
        for (const slot of ['map', 'shadeMultiplyTexture', 'emissiveMap']) {
          const old = material[slot];
          if (!old) continue;
          material[slot] = textures[skin[1]];
          undo.push(() => { material[slot] = old; });
        }
      }
      const tint = tints.find(([match]) => match.test(name));
      const setColor = (slot: string, value: number) => {
        const color = material[slot] as THREE.Color | undefined;
        if (!color?.isColor) return;
        const old = color.clone();
        color.setHex(value);
        undo.push(() => color.copy(old));
      };
      if (tint) {
        setColor('color', tint[1]);
        setColor('shadeColorFactor', tint[2]);
      }
      // The suit's circuitry glowed.
      if (skin) {
        setColor('emissive', 0);
        setColor('shadeColorFactor', skin[1] === 'boots' ? 0xd8c8a4 : 0xf3cdbb);
      }
    }
  });

  // Shapes are placed while the avatar stands in its T-pose.
  vrm.humanoid.resetNormalizedPose();
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const toScene = vrm.scene.matrixWorld.clone().invert();
  const rest = (bone: VRMHumanBoneName): THREE.Vector3 => {
    const p = vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(toScene);
    return new THREE.Vector3(-p.x, p.y, -p.z);
  };

  const breeze: Breeze = { uTime: { value: 0 }, uDrag: { value: new THREE.Vector3() } };
  const hairMaterial = breezeMaterial(breeze, 'hair', 0.2);
  const clothMaterial = breezeMaterial(breeze, 'cloth', 0.14);
  const solid = armourMaterial(new THREE.Color(0x33301c), { roughness: 0.55, metalness: 0.12 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const added: THREE.Object3D[] = [];

  added.push(weave(vrm, hairLocks().map((geo) => ({ geo, weights: hairWeights })), hairMaterial));
  added.push(weave(vrm, [
    { geo: skirt(34, 326, 0.12, 0.17, 0.004, CLOTH.ivory, CLOTH.sheer, 11), weights: skirtWeights },
    { geo: skirt(-27, 27, 0.4, 0.09, 0.012, CLOTH.ivory, CLOTH.sage, 9), weights: skirtWeights },
    { geo: sleeve(1), weights: sleeveWeights },
    { geo: sleeve(-1), weights: sleeveWeights },
    { geo: cape(), weights: capeWeights },
  ], clothMaterial));

  const forge = new Forge();
  forgeCrown(forge, rest('head'));
  forgeJewellery(forge, rest);
  added.push(...forge.attach(vrm, solid, glow));

  const head = vrm.humanoid.getNormalizedBoneNode('head')!;
  const origin = rest('head');
  for (const s of [1, -1] as const) {
    const mesh = new THREE.Mesh(ear(s).translate(-origin.x, -origin.y, -origin.z).rotateY(Math.PI), faceMaterial ?? clothMaterial);
    mesh.castShadow = true;
    head.add(mesh);
    added.push(mesh);
  }

  let time = 0;
  let blink = 2.4;
  const now = new THREE.Vector3();
  const before = new THREE.Vector3(Infinity);
  const pull = new THREE.Vector3();
  const drag = new THREE.Vector3();
  const turn = new THREE.Quaternion();

  return {
    update(dt) {
      time += dt;
      breeze.uTime.value = time;
      vrm.scene.getWorldPosition(now);
      const moved = before.x === Infinity ? 0 : now.distanceTo(before);
      // Ignore teleports and respawns, otherwise the hair would snap straight out.
      pull.set(0, 0, 0);
      if (dt > 0 && moved > 0 && moved < 1) pull.subVectors(before, now).divideScalar(dt).multiplyScalar(0.05).clampLength(0, 0.42);
      before.copy(now);
      drag.lerp(pull, Math.min(1, dt * 6));
      breeze.uDrag.value.copy(drag).applyQuaternion(vrm.scene.getWorldQuaternion(turn).invert());
      breeze.uDrag.value.y *= 0.6;

      blink -= dt;
      const shut = blink < 0.16 ? clamp01(1 - Math.abs(blink - 0.08) / 0.08) : 0;
      if (blink <= 0) blink = 3.8 + Math.sin(time * 7.3) * 1.6;
      // A calm, slightly lowered gaze.
      vrm.expressionManager?.setValue('blink', 0.13 + 0.87 * shut);
    },
    dispose() {
      for (const object of added) {
        object.removeFromParent();
        (object as THREE.Mesh).geometry.dispose();
        if ((object as THREE.SkinnedMesh).isSkinnedMesh) (object as THREE.SkinnedMesh).skeleton.dispose();
      }
      [hairMaterial, clothMaterial, solid, glow].forEach((m) => m.dispose());
      vrm.expressionManager?.setValue('blink', 0);
      undo.reverse().forEach((restore) => restore());
    },
  };
}
