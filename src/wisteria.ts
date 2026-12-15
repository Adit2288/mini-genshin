import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { spike, V3 } from './armor';
import { getPetalTexture, getToonGradientMap } from './toon';
import {
  getBridgeDeckHeight, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, ISLAND_RADIUS, SUMMIT, WATER_LEVEL,
} from './terrain';
import type { Obstacle, SkyKey } from './world';

/** Trees: position, size and which of the three shapes to use. */
export const WISTERIA_TREES = [
  { x: -9.5, z: 22, s: 1.2 }, { x: 10, z: 21, s: 1.15 }, { x: -11.5, z: 8.5, s: 1.1 }, { x: 12.5, z: 10.5, s: 1.2 },
  { x: -22, z: 15, s: 1.35 }, { x: 24, z: 17, s: 1.3 }, { x: -10.5, z: -12.2, s: 1.0 }, { x: 10.5, z: -11.6, s: 1.05 },
  { x: -14.5, z: -18.5, s: 1.2 }, { x: 14.5, z: -18.5, s: 1.2 }, { x: -12.5, z: -34.5, s: 1.3 }, { x: 12.5, z: -34.5, s: 1.3 },
  { x: -28, z: -26, s: 1.4 }, { x: 28, z: -25, s: 1.4 }, { x: -33, z: 14, s: 1.3 }, { x: 34, z: 11, s: 1.35 },
];

const PAGODA = { x: 0, z: -43, half: 5.2 };
const PAVILIONS = [{ x: -17, z: 25, yaw: 0.5 }, { x: 18, z: 26.5, yaw: -0.4 }, { x: 26, z: -14, yaw: 0.2 }];
const GATE_Z = 18.6;
const TUNNEL = { from: 16.4, to: 8.4, half: 3.5, height: 5.3, bays: 5 };

const c = (hex: number) => new THREE.Color(hex);

export const wisteriaPalette: Record<'day' | 'afternoon' | 'night', Partial<SkyKey>> = {
  day: {
    top: c(0x4f86c6), mid: c(0xa9d3ea), hor: c(0xf8e3ec), fog: c(0xf0e2ec), sunCol: c(0xfff1e0), sunInt: 2.0,
    hemiSky: c(0xf3e6f5), hemiGnd: c(0x6d7a5a), hemiInt: 1.15, cloud: c(0xffffff), waterShallow: c(0x8fcfc4), waterDeep: c(0x3f8b94),
  },
  afternoon: {
    top: c(0x6b6fb8), mid: c(0xf5b39a), hor: c(0xffc9b0), fog: c(0xf3c3b8), sunCol: c(0xffb98a), sunInt: 1.85,
    hemiSky: c(0xf6cfd0), hemiGnd: c(0x5f5048), hemiInt: 0.95, cloud: c(0xffd9cc), lantern: 1.3,
  },
  night: {
    top: c(0x070a20), mid: c(0x1a2047), hor: c(0x3a3560), fog: c(0x1f2040), sunCol: c(0xa9b8ff), sunInt: 0.8,
    hemiSky: c(0x6a6aa0), hemiGnd: c(0x2c2848), hemiInt: 1.35, cloud: c(0x4c4c7c), lantern: 3.2,
  },
};

/** True where planting would block a path, a building or the courtyard. */
export function isSanctuaryPaved(x: number, z: number): boolean {
  if (Math.abs(x) < 5 && z > -38 && z < 30) return true;
  if (Math.hypot(x, z - SUMMIT.courtZ) < SUMMIT.courtRadius + 1.2) return true;
  if (Math.hypot(x - PAGODA.x, z - PAGODA.z) < PAGODA.half * 1.7) return true;
  return PAVILIONS.some((p) => Math.hypot(x - p.x, z - p.z) < 4.4);
}

export function randomSource(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Collects coloured shapes and merges them, so a whole building costs one draw call. */
export class Batch {
  private list: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, color: number, place?: THREE.Matrix4, toColor?: (x: number, y: number, z: number, out: THREE.Color) => void): void {
    const geo = source.index ? source.toNonIndexed() : source.clone();
    const n = geo.attributes.position.count;
    const base = c(color);
    const out = new THREE.Color();
    const colors = new Float32Array(n * 3);
    const p = geo.attributes.position;
    for (let i = 0; i < n; i++) {
      out.copy(base);
      toColor?.(p.getX(i), p.getY(i), p.getZ(i), out);
      out.toArray(colors, i * 3);
    }
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    for (const name of Object.keys(geo.attributes)) if (!/^(position|normal|uv)$/.test(name)) geo.deleteAttribute(name);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (place) geo.applyMatrix4(place);
    this.list.push(geo);
    source.dispose();
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, place?: THREE.Matrix4): void {
    const m = new THREE.Matrix4().makeTranslation(x, y, z);
    this.add(new THREE.BoxGeometry(w, h, d), color, place ? m.premultiply(place) : m);
  }

  post(r: number, h: number, x: number, y: number, z: number, color: number, place?: THREE.Matrix4): void {
    const m = new THREE.Matrix4().makeTranslation(x, y + h / 2, z);
    this.add(new THREE.CylinderGeometry(r, r * 1.06, h, 10), color, place ? m.premultiply(place) : m);
  }

  geometry(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.list);
    this.list.forEach((g) => g.dispose());
    return merged;
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

export function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** One hanging flower cluster: wide at the stem, thinning to a few buds. White, so tint comes from the instance. */
function racemeTexture(): THREE.CanvasTexture {
  const rand = randomSource(77);
  return canvasTexture(128, 384, (ctx) => {
    ctx.strokeStyle = '#9fb07a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 350);
    ctx.stroke();
    for (let i = 0; i < 250; i++) {
      const t = Math.pow(i / 250, 0.85);
      const spread = 50 * Math.pow(1 - t, 0.62) + 5;
      const x = 64 + (rand() * 2 - 1) * spread;
      const y = 12 + t * 356;
      const r = 10.5 * (1 - t * 0.6) * (0.75 + rand() * 0.5);
      const shade = 198 + rand() * 57;
      ctx.fillStyle = `rgb(${shade}, ${shade - 14 * rand()}, ${shade})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.72, rand() * 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.2, y - r * 0.25, r * 0.4, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

interface Raceme { pos: THREE.Vector3; length: number; width: number; tint: number }

/** Every flower cluster on the map in a single instanced draw, swaying on the GPU. */
function plantRacemes(scene: THREE.Scene, list: Raceme[], time: { value: number }, rand: () => number): void {
  const quads = [0, 1].map((i) => new THREE.PlaneGeometry(1, 1, 1, 2).translate(0, -0.5, 0).rotateY((i * Math.PI) / 2));
  const geo = mergeGeometries(quads);
  // Light every petal as if it faced the sky: soft, with no hard edges where the quads cross.
  const normal = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(normal.count * 3);
  const tip = c(0xb78be8);
  for (let i = 0; i < normal.count; i++) {
    normal.setXYZ(i, 0, 1, 0);
    c(0xffffff).lerp(tip, (1 - uv.getY(i)) * 0.8).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const map = racemeTexture();
  const material = new THREE.MeshLambertMaterial({
    map, vertexColors: true, alphaTest: 0.3, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.2,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float hang = -position.y;
        float gust = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.22;
        transformed.x += (sin(uTime * 1.25 + gust) * 0.22 + sin(uTime * 2.7 + gust * 3.0) * 0.07) * hang * hang;
        transformed.z += cos(uTime * 1.05 + gust) * 0.16 * hang * hang;`)
      // Both sides of a flower cluster are lit from above.
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\ntransformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= diffuseColor.rgb;');
  };
  const mesh = new THREE.InstancedMesh(geo, material, list.length);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  list.forEach((r, i) => {
    dummy.position.copy(r.pos);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(r.width, r.length, r.width);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tint.setHex(r.tint).multiplyScalar(0.86 + rand() * 0.2));
  });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

const PINKS = [0xff8fc4, 0xffa3cf, 0xf79ad6, 0xffb4d6, 0xe9a0ee];

interface TreeShape { wood: THREE.BufferGeometry; crown: THREE.BufferGeometry; flowers: Raceme[] }

/** Old twisted wisteria: braided trunks, spreading limbs and a domed crown dripping with flowers. */
function growTree(seed: number): TreeShape {
  const rand = randomSource(seed);
  const wood = new Batch();
  const crown = new Batch();
  const flowers: Raceme[] = [];
  const domes: { x: number; y: number; z: number; w: number }[] = [];
  const bark = 0x7a6252;
  for (let k = 0; k < 4; k++) {
    const a0 = (k / 4) * Math.PI * 2;
    const path: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const a = a0 + t * 3.6;
      const r = 0.62 * (1 - t) ** 2 + 0.2;
      path.push([Math.cos(a) * r + Math.sin(t * 5) * 0.35, t * 3.7 - 0.25, Math.sin(a) * r + Math.sin(t * 3.2) * 0.25]);
    }
    wood.add(spike(path, 0.3, { tip: 0.17, sides: 7, seg: 18 }), k % 2 ? bark : 0x6a5446);
  }
  const limbs = 8;
  for (let k = 0; k < limbs; k++) {
    const a = (k / limbs) * Math.PI * 2 + rand() * 0.4;
    const reach = 3.2 + rand() * 1.1;
    const dir = (r: number, y: number, bend = 0): V3 => [Math.cos(a + bend) * r, y, Math.sin(a + bend) * r];
    wood.add(spike([[0.1, 3.0, 0.1], dir(0.9, 3.9, 0.3), dir(reach * 0.6, 4.35, -0.1), dir(reach, 4.1, 0.15)], 0.19, { tip: 0.05, sides: 6, seg: 12 }), bark);
    for (const [r, w] of [[reach * 0.52, 1.75], [reach * 0.98, 1.35]]) {
      const [x, y, z] = dir(r, r > 2.6 ? 4.45 : 4.95);
      const puff = new THREE.IcosahedronGeometry(1, 2);
      const pos = puff.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const n = 1 + 0.12 * Math.sin(pos.getX(i) * 5 + k) * Math.cos(pos.getZ(i) * 6 + k);
        pos.setXYZ(i, pos.getX(i) * n, pos.getY(i) * n, pos.getZ(i) * n);
      }
      // Smooth, sphere-like shading instead of facets
      puff.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.array), 3));
      puff.normalizeNormals();
      domes.push({ x, y, z, w });
      crown.add(puff, PINKS[k % PINKS.length], new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(w, w * 0.5, w)),
        (_x, py, _z, out) => { out.lerp(c(0xa978cf), THREE.MathUtils.smoothstep(-py, -0.35, 0.9) * 0.65).multiplyScalar(0.92); });
    }
  }
  const tint = () => PINKS[Math.floor(rand() * PINKS.length)];
  // Long clusters under the canopy, longest at the rim
  for (let i = 0; i < 150; i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.9 + Math.sqrt(rand()) * 3.9;
    const length = 0.9 + rand() * 0.9 + (r > 2.6 ? rand() * 0.6 : 0);
    flowers.push({ pos: new THREE.Vector3(Math.cos(a) * r, 4.45 - r * 0.07, Math.sin(a) * r), length, width: 0.42 + rand() * 0.16, tint: tint() });
  }
  // Short ones carpeting the outside of every dome, so no bare surface shows
  for (const d of domes) {
    for (let i = 0; i < 24; i++) {
      const a = rand() * Math.PI * 2;
      const up = 0.05 + rand() * 0.95;
      const side = Math.sqrt(1 - up * up) * d.w * 1.04;
      flowers.push({
        pos: new THREE.Vector3(d.x + Math.cos(a) * side, d.y + up * d.w * 0.5 + 0.22, d.z + Math.sin(a) * side),
        length: 0.5 + rand() * 0.35, width: 0.62 + rand() * 0.2, tint: tint(),
      });
    }
  }
  return { wood: wood.geometry(), crown: crown.geometry(), flowers };
}

/** Curved Chinese roof with upturned corners. `inner` > 0 leaves a hole for the storey above. */
function roof(sides: number, radius: number, height: number, inner = 0): { tiles: THREE.BufferGeometry; ridges: THREE.BufferGeometry[]; corners: V3[] } {
  const rows = 8;
  const cols = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const at = (side: number, u: number, t: number): V3 => {
    const a0 = ((side - 0.5) / sides) * Math.PI * 2;
    const a1 = ((side + 0.5) / sides) * Math.PI * 2;
    const corner = Math.abs(u) ** 4;
    const r = radius * t * (1 + 0.07 * corner * t);
    const k = (u + 1) / 2;
    return [
      THREE.MathUtils.lerp(Math.sin(a0), Math.sin(a1), k) * r,
      height * (1 - t) ** 1.55 + corner * t ** 3 * radius * 0.13,
      THREE.MathUtils.lerp(Math.cos(a0), Math.cos(a1), k) * r,
    ];
  };
  for (let s = 0; s < sides; s++) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++) {
      const t = THREE.MathUtils.lerp(inner, 1, j / rows);
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * 2 - 1;
        pos.push(...at(s, u, t));
        uv.push((u * t * radius * Math.sin(Math.PI / sides)) / 0.5, (t * radius) / 0.8);
        if (i === cols || j === rows) continue;
        const q = start + j * (cols + 1) + i;
        index.push(q, q + cols + 1, q + 1, q + 1, q + cols + 1, q + cols + 2);
      }
    }
  }
  const tiles = new THREE.BufferGeometry();
  tiles.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tiles.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  tiles.setIndex(index);
  tiles.computeVertexNormals();

  const thick = Math.max(0.06, radius * 0.022);
  const ridges: THREE.BufferGeometry[] = [];
  const corners: V3[] = [];
  for (let s = 0; s < sides; s++) {
    const hip: V3[] = [];
    for (let j = 0; j <= 6; j++) {
      const [x, y, z] = at(s, 1, THREE.MathUtils.lerp(Math.max(inner, 0.02), 1, j / 6));
      hip.push([x, y + thick * 0.5, z]);
    }
    const end = hip[6];
    corners.push(end);
    hip.push([end[0] * 1.06, end[1] + radius * 0.07, end[2] * 1.06]);
    ridges.push(spike(hip, thick, { tip: thick * 0.7, sides: 5, seg: 16 }));
    const eave: V3[] = [];
    for (let i = 0; i <= 8; i++) eave.push(at(s, (i / 8) * 2 - 1, 1));
    ridges.push(spike(eave, thick * 0.8, { tip: thick * 0.8, sides: 5, seg: 14 }));
  }
  return { tiles, ridges, corners };
}

const RED = 0xa93a30;
const DARK_RED = 0x7c2a26;
const GOLD = 0xc9a050;
const STONE = 0xc4c1ba;
const SLATE = 0x5d7f86;
const CREAM = 0xf0e6d6;

interface Site {
  scene: THREE.Scene;
  obstacles: Obstacle[];
  lanternLights: THREE.PointLight[];
}

export interface PeakHandles {
  update(elapsed: number): void;
  setSky(horizon: THREE.Color, cloud: THREE.Color, sun: number): void;
}

export function buildWisteriaPeak({ scene, obstacles, lanternLights }: Site): PeakHandles {
  const rand = randomSource(4021);
  const time = { value: 0 };
  const solid = new Batch();
  const tiles = new Batch();
  const lanterns: V3[] = [];
  const flowers: Raceme[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const ground = getTerrainOnlyHeight;
  const place = (x: number, y: number, z: number, yaw = 0, s = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s));

  const addRoof = (sides: number, radius: number, height: number, at: THREE.Matrix4, inner = 0, hang = true) => {
    const r = roof(sides, radius, height, inner);
    tiles.add(r.tiles, SLATE, at);
    for (const ridge of r.ridges) solid.add(ridge, GOLD, at);
    if (hang) for (const p of r.corners) lanterns.push(new THREE.Vector3(p[0] * 0.95, p[1] - 0.55, p[2] * 0.95).applyMatrix4(at).toArray());
  };

  // --- Entrance gate -------------------------------------------------------
  {
    const at = place(0, ground(0, GATE_Z), GATE_Z);
    for (const x of [-6.4, -3.5, 3.5, 6.4]) {
      const tall = Math.abs(x) < 4 ? 6.4 : 5;
      solid.post(0.27, tall, x, 0, 0, RED, at);
      solid.box(0.95, 0.7, 0.95, x, 0.3, 0, STONE, at);
      obstacles.push({ x, z: GATE_Z, radius: 0.55 });
    }
    solid.box(7.6, 0.42, 0.42, 0, 5.2, 0, DARK_RED, at);
    solid.box(7.6, 0.36, 0.5, 0, 6.2, 0, RED, at);
    solid.box(3, 0.72, 0.24, 0, 5.72, 0, 0x2f4a52, at);
    for (const x of [-0.95, 0, 0.95]) solid.box(0.46, 0.46, 0.3, x, 5.72, 0, GOLD, at);
    for (const x of [-4.95, 4.95]) {
      solid.box(3.2, 0.34, 0.4, x, 4.5, 0, DARK_RED, at);
      const wing = at.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, 4.85, 0), new THREE.Quaternion(), new THREE.Vector3(1.25, 0.8, 0.62)));
      addRoof(4, 2.2, 1.2, wing, 0, false);
    }
    addRoof(4, 3.6, 1.7, at.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, 6.4, 0), new THREE.Quaternion(), new THREE.Vector3(1.75, 1, 0.6))), 0, false);
    for (const x of [-2.2, 2.2]) lanterns.push([x, ground(0, GATE_Z) + 4.25, GATE_Z]);
  }

  // --- Wisteria tunnel -------------------------------------------------------
  {
    const { from, to, half, height, bays } = TUNNEL;
    for (let i = 0; i <= bays; i++) {
      const z = THREE.MathUtils.lerp(from, to, i / bays);
      const y = ground(0, z);
      for (const x of [-half, half]) {
        solid.post(0.14, height, x, y - 0.1, z, 0x6e5444);
        obstacles.push({ x, z, radius: 0.3 });
        // A vine climbs every post
        const vine: V3[] = [];
        for (let k = 0; k <= 8; k++) vine.push([x + Math.cos(k * 1.5 + i) * 0.19, y + (k / 8) * height, z + Math.sin(k * 1.5 + i) * 0.19]);
        solid.add(spike(vine, 0.075, { tip: 0.04, sides: 5, seg: 22 }), 0x7a6252);
      }
      solid.box(half * 2 + 1.1, 0.2, 0.2, 0, y + height, z, 0x6e5444);
      if (i % 2) lanterns.push([-2.3, y + height - 0.75, z], [2.3, y + height - 0.75, z]);
    }
    const mid = (from + to) / 2;
    for (let x = -half; x <= half + 0.01; x += half / 2) solid.box(0.14, 0.14, from - to + 1.4, x, ground(0, mid) + height + 0.17, mid, 0x846857);
    for (let i = 0; i < 620; i++) {
      const x = (rand() * 2 - 1) * (half + 0.45);
      const z = THREE.MathUtils.lerp(from + 0.6, to - 0.6, rand());
      const side = Math.abs(x) / half;
      // Short over the path so the camera keeps a clear view, long down the sides
      flowers.push({
        pos: new THREE.Vector3(x, ground(0, z) + height + 0.15, z), length: 0.7 + rand() * 0.5 + side ** 4 * (0.8 + rand() * 0.9),
        width: 0.42 + rand() * 0.14, tint: PINKS[Math.floor(rand() * PINKS.length)],
      });
    }
  }

  // --- Red bridge over the river --------------------------------------------
  {
    const midZ = getRiverCenterZ(0);
    const span = getRiverHalfWidth(0) + 1.8;
    const n = 30;
    for (let i = 0; i < n; i++) {
      const z = midZ + (((i + 0.5) / n) * 2 - 1) * span * 0.998;
      const y = getBridgeDeckHeight(0, z) ?? 0.45;
      solid.box(4.7, 0.16, (span * 2) / n - 0.035, 0, y - 0.08, z, i % 2 ? 0x9a6a4c : 0x8c5d42);
    }
    for (const x of [-2.25, 2.25]) {
      const rail = (lift: number, r: number, color: number) => {
        const path: V3[] = [];
        for (let i = 0; i <= 10; i++) {
          const z = midZ + ((i / 10) * 2 - 1) * span * 0.995;
          path.push([x, (getBridgeDeckHeight(0, z) ?? 0.45) + lift, z]);
        }
        solid.add(spike(path, r, { tip: r, sides: 6, seg: 30 }), color);
      };
      rail(0.95, 0.085, RED);
      rail(0.5, 0.05, RED);
      rail(-0.16, 0.15, DARK_RED);
      for (let i = 0; i <= 8; i++) {
        const z = midZ + ((i / 8) * 2 - 1) * span * 0.96;
        const y = getBridgeDeckHeight(0, z) ?? 0.45;
        solid.post(0.09, 1.16, x, y - 0.06, z, RED);
        solid.add(new THREE.SphereGeometry(0.12, 8, 6), GOLD, place(x, y + 1.18, z));
      }
    }
  }

  // --- Flagstone path along the axis ------------------------------------------
  for (const [from, to] of [[29, 5.2], [SUMMIT.stairEnd, SUMMIT.stairEnd - 0.8], [SUMMIT.courtZ - SUMMIT.courtRadius, PAGODA.z + PAGODA.half + 1.9]]) {
    for (let z = from; z > to; z -= 0.82) {
      const offset = rand() * 0.5 - 0.25;
      for (const [x, w] of [[-1.16 + offset, 1.25], [offset * 0.9 + 0.12, 1.2], [1.28 + offset, 1.0]]) {
        const tone = [0xb4aea2, 0xa49e94, 0xc0b9ac][Math.floor(rand() * 3)];
        const tilt = new THREE.Matrix4().makeRotationX(Math.atan(ground(x, z - 0.4) - ground(x, z + 0.4)) / 0.8);
        solid.add(new THREE.BoxGeometry(w, 0.12, 0.74), tone, place(x, (ground(x, z - 0.4) + ground(x, z + 0.4)) / 2 + 0.005, z, rand() * 0.06 - 0.03).multiply(tilt));
      }
    }
  }

  // --- Stairs to the summit ---------------------------------------------------
  {
    const steps = 18;
    const depth = (SUMMIT.stairStart - SUMMIT.stairEnd) / steps;
    const rise = (SUMMIT.height - SUMMIT.foot) / steps;
    for (let i = 0; i < steps; i++) {
      solid.box(6.2, 0.6, depth + 0.02, 0, SUMMIT.foot + (i + 1) * rise - 0.3, SUMMIT.stairStart - (i + 0.5) * depth, i % 2 ? 0xbdb9b0 : 0xcbc7be);
    }
    for (const x of [-3.5, 3.5]) {
      solid.add(spike([[x, SUMMIT.foot + 0.25, SUMMIT.stairStart], [x, SUMMIT.height + 0.25, SUMMIT.stairEnd]], 0.34, { tip: 0.34, sides: 4, seg: 2 }), STONE);
      for (const [z, y] of [[SUMMIT.stairStart + 0.3, SUMMIT.foot], [SUMMIT.stairEnd - 0.4, SUMMIT.height]]) {
        solid.box(0.85, 1.5, 0.85, x, y + 0.6, z, STONE);
        solid.box(1.05, 0.16, 1.05, x, y + 1.4, z, 0xa8a59e);
        addRoof(4, 0.72, 0.4, place(x, y + 2.05, z), 0, false);
        lanterns.push([x, y + 1.78, z]);
        obstacles.push({ x, z, radius: 0.6 });
      }
    }
  }

  // --- Summit courtyard ---------------------------------------------------------
  {
    const R = SUMMIT.courtRadius;
    const tex = canvasTexture(1024, 1024, (ctx) => {
      ctx.translate(512, 512);
      ctx.fillStyle = '#b9b4aa';
      ctx.fillRect(-512, -512, 1024, 1024);
      for (let ring = 0; ring < 9; ring++) {
        const r0 = 130 + ring * 42;
        const n = 14 + ring * 5;
        for (let i = 0; i < n; i++) {
          const v = 168 + rand() * 34;
          ctx.fillStyle = `rgb(${v}, ${v - 4}, ${v - 11})`;
          ctx.beginPath();
          ctx.arc(0, 0, r0 + 39, (i / n) * 6.2832 + ring * 0.2, ((i + 0.94) / n) * 6.2832 + ring * 0.2);
          ctx.arc(0, 0, r0, ((i + 0.94) / n) * 6.2832 + ring * 0.2, (i / n) * 6.2832 + ring * 0.2, true);
          ctx.fill();
        }
      }
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#8d4f57';
      for (const r of [124, 340, 500]) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Wisteria blossom inlay
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate((i / 5) * Math.PI * 2);
        ctx.fillStyle = '#d08fb0';
        ctx.beginPath();
        ctx.ellipse(0, -66, 34, 48, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e7b6cd';
        ctx.beginPath();
        ctx.ellipse(0, -74, 17, 28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#d9b25f';
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
    });
    tex.anisotropy = 4;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 64).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: tex, gradientMap: getToonGradientMap() }));
    floor.position.set(0, SUMMIT.height + 0.05, SUMMIT.courtZ);
    floor.receiveShadow = true;
    scene.add(floor);
    // Low balustrade, open at the stairs, the pagoda and both moon gates
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      if (Math.min(Math.abs(Math.sin(a)), Math.abs(Math.cos(a))) < 0.36) continue;
      const x = Math.sin(a) * (R + 0.5);
      const z = SUMMIT.courtZ + Math.cos(a) * (R + 0.5);
      const at = place(x, SUMMIT.height, z, a);
      solid.box(0.3, 1.0, 0.3, 0, 0.45, 0, STONE, at);
      solid.box(1.5, 0.16, 0.2, 0, 0.82, 0, 0xd5d1c8, at);
      solid.box(1.5, 0.12, 0.16, 0, 0.35, 0, STONE, at);
      obstacles.push({ x, z, radius: 0.5 });
    }
    for (const a of [0.42, -0.42, Math.PI - 0.42, Math.PI + 0.42]) {
      const x = Math.sin(a) * (R + 0.6);
      const z = SUMMIT.courtZ + Math.cos(a) * (R + 0.6);
      solid.post(0.12, 2.5, x, SUMMIT.height, z, DARK_RED);
      solid.box(0.12, 0.12, 0.9, x, SUMMIT.height + 2.4, z, DARK_RED);
      lanterns.push([x, SUMMIT.height + 1.95, z + 0.3]);
      obstacles.push({ x, z, radius: 0.3 });
    }
  }

  // --- Moon gates on either side of the courtyard ----------------------------------
  for (const side of [-1, 1]) {
    const x = side * 13.2;
    const z = SUMMIT.courtZ - 0.5;
    const at = place(x, Math.min(ground(x, z - 3), ground(x, z + 3), ground(x, z)) - 0.2, z, Math.PI / 2);
    const wall = new THREE.Shape([[-4.2, 0], [4.2, 0], [4.2, 3.9], [-4.2, 3.9]].map(([px, py]) => new THREE.Vector2(px, py)));
    wall.holes.push(new THREE.Path().absarc(0, 1.75, 1.6, 0, Math.PI * 2, true));
    solid.add(new THREE.ExtrudeGeometry(wall, { depth: 0.4, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, -0.2), CREAM, at);
    solid.add(new THREE.TorusGeometry(1.63, 0.13, 6, 32).translate(0, 1.75, 0), 0x7d7a78, at);
    tiles.add(new THREE.CylinderGeometry(0.5, 0.5, 8.8, 3, 1).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.62, 1.1).translate(0, 4.05, 0), SLATE, at);
    for (const dz of [-3.6, -2.6, 2.6, 3.6]) obstacles.push({ x, z: z + dz, radius: 0.7 });
  }

  // --- Pagoda ------------------------------------------------------------------------
  {
    const y = ground(PAGODA.x, PAGODA.z);
    const at = (h: number, yaw = 0) => place(PAGODA.x, y + h, PAGODA.z, yaw);
    solid.box(PAGODA.half * 2 + 1.6, 1.4, PAGODA.half * 2 + 1.6, 0, 0.1, 0, STONE, at(0));
    solid.box(PAGODA.half * 2 + 2.2, 0.16, PAGODA.half * 2 + 2.2, 0, 0.86, 0, 0xd5d1c8, at(0));
    for (let i = 0; i < 3; i++) solid.box(3.6, 0.27, 0.4, 0, 0.14 + i * 0.27, PAGODA.half + 1.9 - i * 0.4, 0xcbc7be, at(0));
    let h = 0.9;
    for (let level = 0; level < 4; level++) {
      const half = PAGODA.half * (0.82 - level * 0.14);
      const tall = level ? 2.0 : 3.0;
      solid.box(half * 1.72, tall, half * 1.72, 0, tall / 2, 0, CREAM, at(h));
      for (let side = 0; side < 4; side++) {
        const face = at(h, (side / 4) * Math.PI * 2);
        for (let k = 0; k < 4; k++) solid.post(0.15, tall, THREE.MathUtils.lerp(-half, half, k / 3), 0, half, RED, face);
        solid.box(half * 2, 0.26, 0.22, 0, tall - 0.15, half, DARK_RED, face);
        // Lattice doors and windows
        solid.box(half * 0.56, tall * 0.74, 0.08, 0, tall * 0.4, half * 0.87, DARK_RED, face);
        for (const k of [-0.16, 0, 0.16]) solid.box(0.05, tall * 0.66, 0.12, half * k, tall * 0.4, half * 0.87, GOLD, face);
        if (level) solid.box(half * 2.1, 0.08, 0.1, 0, 0.55, half + 0.12, RED, face);
      }
      h += tall;
      const top = level === 3;
      addRoof(4, half * 2.05, top ? 2.6 : 1.5, at(h, 0), top ? 0 : 0.38, level < 2);
      h += top ? 2.5 : 0.72;
    }
    solid.add(spike([[0, 0, 0], [0, 0.6, 0], [0, 1.9, 0]], 0.22, { tip: 0.03, ridges: 4, seg: 22 }), GOLD, at(h));
    obstacles.push({ x: PAGODA.x, z: PAGODA.z, radius: PAGODA.half + 1.2 });
  }

  // --- Garden pavilions -----------------------------------------------------------------
  for (const p of PAVILIONS) {
    const at = place(p.x, ground(p.x, p.z) - 0.1, p.z, p.yaw);
    solid.add(new THREE.CylinderGeometry(3, 3.2, 1.1, 6).rotateY(Math.PI / 6), STONE, at);
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) / 6) * Math.PI * 2;
      solid.post(0.14, 3.1, Math.sin(a) * 2.45, 0.5, Math.cos(a) * 2.45, RED, at);
      const side = at.clone().multiply(place(0, 0, 0, (i / 6) * Math.PI * 2));
      solid.box(2.5, 0.22, 0.16, 0, 3.5, 2.12, DARK_RED, side);
      if (i) solid.box(2.4, 0.12, 0.3, 0, 1.0, 2.12, RED, side);
    }
    addRoof(6, 3.9, 2.1, at.clone().multiply(place(0, 3.6, 0)));
    solid.add(new THREE.SphereGeometry(0.24, 10, 8), GOLD, at.clone().multiply(place(0, 5.85, 0)));
    solid.post(0.5, 0.7, 0, 0.5, 0, STONE, at);
    obstacles.push({ x: p.x, z: p.z, radius: 3.0 });
  }

  // --- Trees -------------------------------------------------------------------------------
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradientMap(), side: THREE.DoubleSide });
  const shapes = [growTree(11), growTree(23), growTree(37)];
  const timber = toon.clone();
  timber.name = 'Bark';
  const blush = new THREE.MeshToonMaterial({ name: 'Crown', vertexColors: true, gradientMap: getToonGradientMap(), emissive: 0x40182e });
  shapes.forEach((shape, k) => {
    const spots = WISTERIA_TREES.map((t, i) => ({ ...t, yaw: i * 2.4 })).filter((_, i) => i % shapes.length === k);
    const wood = new THREE.InstancedMesh(shape.wood, timber, spots.length);
    const crown = new THREE.InstancedMesh(shape.crown, blush, spots.length);
    spots.forEach((t, i) => {
      const at = place(t.x, ground(t.x, t.z) - 0.1, t.z, t.yaw, t.s);
      wood.setMatrixAt(i, at);
      crown.setMatrixAt(i, at);
      for (const f of shape.flowers) flowers.push({ ...f, pos: f.pos.clone().applyMatrix4(at), length: f.length * t.s, width: f.width * t.s });
      obstacles.push({ x: t.x, z: t.z, radius: 0.75 * t.s });
    });
    for (const mesh of [wood, crown]) {
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
  });
  plantRacemes(scene, flowers, time, rand);

  // --- Stone peaks --------------------------------------------------------------------------
  const peakGeometry = (seed: number): THREE.BufferGeometry => {
    const r = randomSource(seed);
    const phase = r() * 9;
    const geo = new THREE.CylinderGeometry(0.62, 1, 1, 14, 18).translate(0, 0.5, 0);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      // Vertical fluting with horizontal ledges, like weathered sandstone
      const k = 1 + 0.17 * Math.sin(a * 3 + phase) + 0.1 * Math.sin(a * 7 + phase * 2 + y * 3) + 0.06 * Math.sin(y * 46 + phase);
      p.setXYZ(i, x * k + Math.sin(y * 4 + phase) * 0.09, y + (y > 0.99 ? Math.hypot(x, z) * -0.12 + 0.05 : 0), z * k);
    }
    geo.computeVertexNormals();
    const batch = new Batch();
    batch.add(geo, 0x9a8f88, undefined, (_x, y, _z, out) => {
      out.multiplyScalar(0.86 + 0.16 * Math.sin(y * 46 + phase));
      out.lerp(c(0x6f8f63), THREE.MathUtils.smoothstep(y, 0.9, 1.0) * 0.9);
    });
    for (let i = 0; i < 9; i++) {
      const a = r() * 6.28;
      const high = i < 6;
      const d = high ? r() * 0.5 : 0.78;
      const size = 0.17 + r() * 0.12;
      batch.add(new THREE.IcosahedronGeometry(size, 1).scale(1.2, 0.2, 1.2).translate(Math.cos(a) * d, high ? 1.02 : 0.45 + r() * 0.4, Math.sin(a) * d), i % 4 === 3 ? 0xe9a3c8 : 0x5f8558);
    }
    return batch.geometry();
  };
  const far: { geo: THREE.BufferGeometry; at: THREE.Matrix4[] }[] = [101, 202, 303].map((seed) => ({ geo: peakGeometry(seed), at: [] }));
  const addPeak = (x: number, z: number, radius: number, height: number, base: number, k: number) => {
    far[k % far.length].at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, base, z), new THREE.Quaternion().setFromAxisAngle(up, k * 1.7), new THREE.Vector3(radius, height, radius)));
  };
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const ring = i % 3;
    const dist = [82, 118, 168][ring] + rand() * 22;
    addPeak(Math.cos(a) * dist, Math.sin(a) * dist, 6 + rand() * 6 + ring * 2.5, 34 + rand() * 30 + ring * 14, -24, i);
  }
  // Crags that frame the summit, and the one the river springs from
  const springZ = getRiverCenterZ(-54);
  addPeak(-60, springZ, 9.5, 34, -8, 0);
  addPeak(-17, -60, 7.5, 34, -10, 1);
  addPeak(19, -62, 9, 42, -10, 2);
  addPeak(-34, -52, 7, 25, -8, 4);
  addPeak(38, -50, 7.5, 28, -8, 5);
  obstacles.push({ x: -60, z: springZ, radius: 9 });
  const rock = new THREE.MeshToonMaterial({ name: 'Basalt', vertexColors: true, gradientMap: getToonGradientMap() });
  for (const { geo, at } of far) {
    const mesh = new THREE.InstancedMesh(geo, rock, at.length);
    at.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  // --- Waterfalls ------------------------------------------------------------------------------
  const fallSky = { value: new THREE.Color(1, 1, 1) };
  const fallMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: time, uLight: fallSky },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float uTime; uniform vec3 uLight; varying vec2 vUv;
      float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float strand(float x, float cells, float speed) {
        float i = floor(x * cells), f = fract(x * cells);
        float a = h(i), b = h(i + 1.0);
        float flow = sin((vUv.y * (5.0 + a * 4.0) + uTime * speed + a * 20.0) * 3.0) * 0.5 + 0.5;
        return mix(a, b, smoothstep(0.0, 1.0, f)) * 0.65 + flow * 0.35;
      }
      void main() {
        float s = strand(vUv.x, 9.0, 1.6) * 0.55 + strand(vUv.x + 0.37, 23.0, 2.4) * 0.45;
        float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        vec3 col = mix(vec3(0.5, 0.74, 0.82), vec3(1.0), smoothstep(0.35, 0.75, s)) * uLight;
        gl_FragColor = vec4(col, edge * (0.62 + 0.35 * s) * smoothstep(0.0, 0.05, vUv.y));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const addFall = (x: number, z: number, top: number, bottom: number, width: number, yaw: number) => {
    const geo = new THREE.PlaneGeometry(width, top - bottom, 1, 12);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, (0.5 - geo.attributes.uv.getY(i)) ** 2 * 1.6 * (geo.attributes.uv.getY(i) < 0.5 ? 1 : -1));
    const fall = new THREE.Mesh(geo, fallMat);
    fall.position.set(x, (top + bottom) / 2, z);
    fall.rotation.y = yaw;
    scene.add(fall);
  };
  addFall(-50.6, springZ, 20, WATER_LEVEL - 0.1, 6.2, Math.PI / 2);
  addFall(ISLAND_RADIUS - 0.4, getRiverCenterZ(55), WATER_LEVEL, -26, 6.6, Math.PI / 2);
  addFall(22.5, -53.6, 24, -14, 3.2, -0.3);

  // --- Sea of clouds and drifting mist --------------------------------------------------------------
  const seaUniforms = { uTime: time, uHorizon: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() } };
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(310, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime; uniform vec3 uHorizon; uniform vec3 uCloud; varying vec3 vPos;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 p = vPos.xz * 0.028 + uTime * 0.012;
          float f = n(p) * 0.5 + n(p * 2.1 + 4.0) * 0.28 + n(p * 4.3 - uTime * 0.01) * 0.14 + n(p * 9.0) * 0.08;
          vec3 col = mix(uHorizon * vec3(0.74, 0.76, 0.86), uCloud, smoothstep(0.3, 0.68, f));
          gl_FragColor = vec4(mix(col, uHorizon, smoothstep(70.0, 250.0, length(vPos.xz))), 1.0);
        }`,
    })
  );
  sea.position.y = -15;
  scene.add(sea);

  const puff = canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.38)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const mistMat = new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.5, depthWrite: false, fog: false });
  const mist: { sprite: THREE.Sprite; x: number }[] = [];
  const addMist = (x: number, y: number, z: number, w: number, hgt: number) => {
    const sprite = new THREE.Sprite(mistMat);
    sprite.position.set(x, y, z);
    sprite.scale.set(w, hgt, 1);
    scene.add(sprite);
    mist.push({ sprite, x });
  };
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const d = 72 + rand() * 50;
    addMist(Math.cos(a) * d, -9 + rand() * 12, Math.sin(a) * d, 60 + rand() * 40, 12 + rand() * 9);
  }
  addMist(-49, 0.6, springZ, 12, 5);

  // --- Lanterns -----------------------------------------------------------------------------------------
  const glow = new THREE.MeshBasicMaterial({ color: 0xff6a3a });
  const lanternMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 10, 8).scale(1, 0.86, 1), glow, lanterns.length);
  lanterns.forEach(([x, y, z], i) => {
    lanternMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z));
    for (const dy of [-0.22, 0.22]) solid.add(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 8), GOLD, place(x, y + dy, z));
    solid.box(0.025, 0.36, 0.025, x, y + 0.42, z, 0x4a2a22);
    solid.box(0.05, 0.28, 0.05, x, y - 0.38, z, GOLD);
  });
  lanternMesh.frustumCulled = false;
  scene.add(lanternMesh);
  for (const [x, y, z] of [[0, 3.8, 13], [0, 3.2, -1.5], [-3.5, 6.6, -15], [3.5, 6.6, -15], [-6, 7, -31], [6, 7, -31]]) {
    const light = new THREE.PointLight(0xff9a5c, 0, 16);
    light.position.set(x, y, z);
    scene.add(light);
    lanternLights.push(light);
  }

  // --- Merge the architecture ------------------------------------------------------------------------------
  scene.add(solid.mesh(toon));
  const tileTex = canvasTexture(64, 64, (ctx) => {
    for (let x = 0; x < 64; x++) {
      const v = Math.round(130 + 125 * Math.sin((x / 64) * Math.PI));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1, 64);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 0, 64, 7);
  });
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  scene.add(tiles.mesh(new THREE.MeshToonMaterial({ map: tileTex, vertexColors: true, gradientMap: getToonGradientMap(), side: THREE.DoubleSide })));

  // --- Petals: falling through the air, and lying on the ground ------------------------------------------------
  const COUNT = 420;
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) seeds.set([(rand() * 2 - 1) * 38, rand(), (rand() * 2 - 1) * 42 - 6, rand()], i * 4);
  const airGeo = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3))
    .setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const airMat = new THREE.PointsMaterial({ map: getPetalTexture(), size: 0.17, transparent: true, depthWrite: false, alphaTest: 0.05 });
  airMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 seed;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `
        float t = fract(seed.y + uTime * (0.035 + seed.w * 0.03));
        vec3 transformed = vec3(
          seed.x + t * 5.0 + sin(uTime * (0.7 + seed.w) + seed.y * 20.0) * 0.9, 12.5 - t * 13.0,
          seed.z + cos(uTime * 0.8 + seed.w * 20.0) * 0.9);`);
  };
  const air = new THREE.Points(airGeo, airMat);
  air.frustumCulled = false;
  scene.add(air);

  const fallen = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.085, 5).scale(1, 1.5, 1).rotateX(-Math.PI / 2),
    new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: getToonGradientMap(), side: THREE.DoubleSide }), 900
  );
  for (let i = 0; i < 900; i++) {
    const tree = WISTERIA_TREES[i % WISTERIA_TREES.length];
    const onPath = i % 4 === 0;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 5.6 * tree.s;
    let x = onPath ? (rand() * 2 - 1) * 4 : tree.x + Math.cos(a) * r;
    let z = onPath ? THREE.MathUtils.lerp(TUNNEL.from + 2, TUNNEL.to - 2, rand()) : tree.z + Math.sin(a) * r;
    if (Math.abs(z - getRiverCenterZ(x)) < getRiverHalfWidth(x) + 0.6) { x = tree.x; z = tree.z; }
    fallen.setMatrixAt(i, place(x, ground(x, z) + 0.035, z, rand() * 6.28, 0.7 + rand() * 0.8));
    fallen.setColorAt(i, c(PINKS[i % PINKS.length]));
  }
  fallen.receiveShadow = true;
  fallen.frustumCulled = false;
  scene.add(fallen);

  return {
    update(elapsed) {
      time.value = elapsed;
      mist.forEach((m, i) => { m.sprite.position.x = m.x + Math.sin(elapsed * 0.05 + i) * (i === mist.length - 1 ? 0.4 : 6); });
    },
    setSky(horizon, cloud, sun) {
      seaUniforms.uHorizon.value.copy(horizon);
      seaUniforms.uCloud.value.copy(cloud);
      mistMat.color.copy(cloud);
      fallSky.value.copy(cloud).multiplyScalar(THREE.MathUtils.clamp(sun * 0.5, 0.55, 1));
      glow.color.setRGB(1, 0.2, 0.1).multiplyScalar(0.95 + (lanternLights[0]?.intensity ?? 0) * 0.32);
    },
  };
}
