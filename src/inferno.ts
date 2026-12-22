import * as THREE from 'three';
import { spike, V3 } from './armor';
import { LAVA_GLSL } from './lava';
import { getToonGradientMap } from './toon';
import { Batch, canvasTexture, randomSource } from './wisteria';
import {
  getBridgeDeckHeight, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, INFERNO, isInfernoPaved, ISLAND_RADIUS,
  lavaShore, WATER_LEVEL,
} from './terrain';
import type { Obstacle, SkyKey } from './world';

const c = (hex: number) => new THREE.Color(hex);

/** Night is the Ember Night, day the Blood Eclipse. `waterShallow` is the molten colour, `waterDeep` the crust. */
const eclipse: Partial<SkyKey> = {
  top: c(0x0d0207), mid: c(0x5c0a14), hor: c(0xb52a1a), fog: c(0x4d0f14), sunCol: c(0xff7a68), sunInt: 1.75,
  hemiSky: c(0xc46a6a), hemiGnd: c(0x6a1c1c), hemiInt: 1.5, cloud: c(0x3a0c12),
  waterShallow: new THREE.Color(1.5, 0.16, 0.025), waterDeep: c(0x1f0a0c), stars: 0, lantern: 15,
};
export const infernoPalette: Record<'day' | 'afternoon' | 'night', Partial<SkyKey>> = {
  day: eclipse,
  afternoon: eclipse,
  night: {
    top: c(0x07050a), mid: c(0x2b0d12), hor: c(0x9a3413), fog: c(0x35120f), sunCol: c(0xffb98c), sunInt: 1.6,
    hemiSky: c(0xa88480), hemiGnd: c(0x6e3018), hemiInt: 1.6, cloud: c(0x241316),
    waterShallow: new THREE.Color(1.45, 0.27, 0.025), waterDeep: c(0x1c1010), stars: 0, lantern: 17,
  },
};

/** Fire geysers, on level ground in the field and around the throne floor. */
export const GEYSER_VENTS: readonly { x: number; z: number }[] = [
  { x: -7.2, z: -11.5 }, { x: 7.6, z: -13 }, { x: 0.6, z: -18.5 }, { x: -8, z: -20.5 }, { x: 7, z: -22 },
  { x: -7.6, z: -44.5 }, { x: 7.6, z: -44.5 }, { x: -7.2, z: -56 }, { x: 7.2, z: -56 },
];

const BASALT = 0x3a3338;
const SLAB = 0x5a5054;
const BONE = 0xcdbb98;
const OLD_BONE = 0x9c8a6c;
const IRON = 0x40393d;

export interface InfernoHandles {
  update(elapsed: number): void;
  setSky(horizon: THREE.Color, cloud: THREE.Color): void;
}

interface Site {
  scene: THREE.Scene;
  obstacles: Obstacle[];
  lanternLights: THREE.PointLight[];
  lava: { uTime: { value: number }; uFlow: { value: THREE.Texture }; uShallowColor: { value: THREE.Color }; uDeepColor: { value: THREE.Color } };
}

export function buildInferno({ scene, obstacles, lanternLights, lava }: Site): InfernoHandles {
  const rand = randomSource(666);
  const time = lava.uTime;
  const solid = new Batch();
  const hot = new Batch();
  const links: THREE.Matrix4[] = [];
  const flames: { x: number; y: number; z: number; s: number }[] = [];
  const ground = getTerrainOnlyHeight;
  const up = new THREE.Vector3(0, 1, 0);
  const place = (x: number, y: number, z: number, yaw = 0, s = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s));
  const ember = (strength: number) => (_x: number, _y: number, _z: number, out: THREE.Color) => { out.multiplyScalar(strength); };
  /** Bone, darker and redder towards the ground. */
  const charred = (low: number, high: number) => (_x: number, y: number, _z: number, out: THREE.Color) => {
    out.lerp(c(0x3a1f18), 0.75 * (1 - THREE.MathUtils.smoothstep(y, low, high)));
  };

  /** Iron links hanging between two points. */
  const chain = (a: V3, b: V3, sag: number, size = 0.3) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...a), new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2), new THREE.Vector3(...b));
    const n = Math.max(3, Math.round(curve.getLength() / (size * 1.45)));
    const forward = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const turn = new THREE.Quaternion().setFromUnitVectors(forward, curve.getTangentAt(t));
      turn.multiply(new THREE.Quaternion().setFromAxisAngle(forward, (i % 2) * Math.PI / 2 + 0.4));
      links.push(new THREE.Matrix4().compose(curve.getPointAt(t), turn, new THREE.Vector3(size * 1.35, size, size)));
    }
  };

  /** Horned demon skull, about 2.3 units tall, facing +Z. */
  const skull = (at: THREE.Matrix4, look: { horns?: number; open?: number; jaw?: boolean; color?: number } = {}) => {
    const { horns = 1, open = 0.25, jaw = true, color = BONE } = look;
    const head = new THREE.SphereGeometry(1, 36, 26);
    const p = head.attributes.position;
    const bump = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
    const hollow = (x: number, y: number, z: number) => z <= 0 ? 0 :
      Math.min(1, bump(Math.abs(x), y, 0.4, -0.05, 0.21, 0.19) * 1.25 + bump(x, y, 0, -0.45, 0.11, 0.16));
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const low = Math.max(0, -y);
      const k = 1 - 0.36 * low ** 1.4 + 0.14 * bump(Math.abs(x), y, 0.62, -0.36, 0.2, 0.15);
      const front = z > 0 ? 0.2 * bump(Math.abs(x), y, 0.36, 0.24, 0.32, 0.1) - 0.5 * hollow(x, y, z) + 0.16 * low : 0;
      p.setXYZ(i, x * 0.96 * k, 1.35 + y * 0.98, z * 1.06 * (z > 0 ? 0.94 : 1) + front);
    }
    head.computeVertexNormals();
    solid.add(head, color, at, (x, y, z, out) => {
      const d = hollow(x / 0.9, (y - 1.35) / 0.98, z);
      out.lerp(c(0x1a0d0c), Math.min(1, d * 1.2)).multiplyScalar(0.82 + 0.18 * THREE.MathUtils.smoothstep(y, 0.5, 1.9));
    });
    for (const side of [-1, 1]) {
      hot.add(new THREE.SphereGeometry(0.13, 10, 8), 0xff3c0a, at.clone().multiply(place(side * 0.37, 1.3, 0.66)), ember(2));
      // Brow ridge
      solid.add(spike([[side * 0.08, 1.5, 0.98], [side * 0.42, 1.62, 0.92], [side * 0.8, 1.48, 0.52]], 0.13, { tip: 0.06, sides: 6, seg: 8 }), color, at);
      if (horns > 0) {
        const h = horns;
        solid.add(spike([[side * 0.7, 1.85, 0.1], [side * (0.7 + 0.75 * h), 2.05 + 0.1 * h, 0], [side * (0.75 + 1.25 * h), 2.1 + 0.85 * h, 0.15], [side * (0.7 + 1.0 * h), 2.2 + 1.75 * h, 0.5 * h]],
          0.3, { ridges: 9, sides: 9, seg: 26 }), 0x4b3a33, at, (_x, y, _z, out) => { out.lerp(c(0xb08a62), THREE.MathUtils.smoothstep(y, 2.4, 2.2 + 1.7 * h)); });
      }
    }
    for (let i = 0; i < 8; i++) {
      const a = (i - 3.5) * 0.2;
      const x = Math.sin(a) * 0.62, z = Math.cos(a) * 0.78 + 0.16;
      const long = i === 1 || i === 6 ? 0.42 : 0.24;
      solid.add(spike([[x, 0.56, z], [x * 1.02, 0.56 - long, z + 0.03]], 0.085, { sides: 5, seg: 3 }), 0xe2d3ae, at);
      if (jaw) solid.add(spike([[x * 0.9, 0.16 - open, z - 0.06], [x * 0.9, 0.36 - open, z - 0.04]], 0.075, { sides: 5, seg: 3 }), 0xe2d3ae, at);
    }
    if (jaw) solid.add(spike([[-0.78, 1.0, -0.05], [-0.72, 0.3 - open, 0.2], [-0.42, 0.06 - open, 0.82], [0, 0.0 - open, 1.0], [0.42, 0.06 - open, 0.82], [0.72, 0.3 - open, 0.2], [0.78, 1.0, -0.05]],
      0.17, { tip: 0.17, sides: 7, seg: 30 }), color, at);
  };

  /** Fire bowl on three claws. */
  const brazier = (x: number, z: number, s = 1, y = ground(x, z), solidBase = true) => {
    const at = place(x, y, z, rand() * 6, s);
    solid.add(new THREE.CylinderGeometry(0.62, 0.3, 0.42, 10), IRON, at.clone().multiply(place(0, 1.25, 0)));
    solid.add(new THREE.TorusGeometry(0.62, 0.07, 5, 14).rotateX(Math.PI / 2), 0x5c4c46, at.clone().multiply(place(0, 1.46, 0)));
    hot.add(new THREE.CircleGeometry(0.56, 12).rotateX(-Math.PI / 2), 0xff7a22, at.clone().multiply(place(0, 1.43, 0)), ember(1.5));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const r = (d: number, h: number): V3 => [Math.sin(a) * d, h, Math.cos(a) * d];
      solid.add(spike([r(0.52, 0), r(0.2, 0.55), r(0.36, 1.05), r(0.74, 1.4), r(0.66, 1.85)], 0.09, { sides: 5, seg: 12 }), IRON, at);
    }
    flames.push({ x, y: y + 1.42 * s, z, s });
    if (solidBase) obstacles.push({ x, z, radius: 0.45 * s });
  };

  const light = (x: number, y: number, z: number, reach: number, color = 0xff6a2a) => {
    const lamp = new THREE.PointLight(color, 0, reach);
    lamp.position.set(x, y, z);
    scene.add(lamp);
    lanternLights.push(lamp);
  };

  /** Square column of cut basalt, wider at the foot. */
  const pillar = (x: number, z: number, w: number, h: number, yaw = 0, broken = false, y = ground(x, z) - 0.3) => {
    const geo = new THREE.CylinderGeometry(w * 0.6, w * 0.74, h, 4, 5).rotateY(Math.PI / 4).translate(0, h / 2, 0);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (broken && p.getY(i) > h * 0.95) p.setY(i, p.getY(i) - h * 0.2 * Math.abs(Math.sin(p.getX(i) * 9 + p.getZ(i) * 5 + x)));
    }
    geo.computeVertexNormals();
    const at = place(x, y, z, yaw);
    solid.add(geo, BASALT, at, (_x, py, _z, out) => { out.lerp(c(0x6a4038), 0.35 * (1 - THREE.MathUtils.smoothstep(py, 0, h * 0.5))); });
    solid.box(w * 1.3, 0.5, w * 1.3, 0, 0.35, 0, SLAB, at);
    if (!broken) solid.box(w * 1.1, 0.4, w * 1.1, 0, h, 0, SLAB, at);
    for (const f of [0, 1, 2, 3]) {
      // Glowing rune cut into every face
      const face = at.clone().multiply(place(0, h * 0.5, 0, (f * Math.PI) / 2));
      const d = w * 0.475;
      for (const [x0, y0, x1, y1] of [[0, -0.7, 0, 0.7], [0, 0.7, 0.22, 0.4], [0, 0.1, -0.24, 0.4], [0, -0.2, 0.22, -0.5]]) {
        hot.add(spike([[x0 * w, y0 * w, d], [x1 * w, y1 * w, d]], 0.035 * w, { tip: 0.02 * w, sides: 4, seg: 2 }), 0xff4a12, face, ember(1.7));
      }
    }
    obstacles.push({ x, z, radius: w * 0.72, blocksCamera: true });
  };

  // --- Gate of the Damned ------------------------------------------------------
  {
    const z = INFERNO.gateZ;
    const y = ground(0, z);
    for (const side of [-1, 1]) {
      pillar(side * 5.6, z, 2.2, 7.4);
      pillar(side * 8.6, z + 0.4, 1.6, 4.4, 0.1);
      // Tusks that close over the road
      solid.add(spike([[side * 5.6, y + 7.2, z], [side * 6.8, y + 9.6, z], [side * 5.2, y + 12.2, z + 0.2], [side * 2.4, y + 13.4, z + 0.6]], 0.8,
        { ridges: 11, sides: 10, seg: 34 }), 0x4b3a33, undefined, (_x, py, _z, out) => { out.lerp(c(0xb98d62), THREE.MathUtils.smoothstep(py, y + 9.5, y + 13.2)); });
      brazier(side * 4.6, z + 2.6, 1.15);
      chain([side * 5.0, y + 7.0, z + 1.0], [side * 8.4, y + 4.0, z + 1.2], 0.7, 0.34);
      chain([side * 3.4, y + 7.0, z + 0.9], [side * 3.1, y + 3.6, z + 0.9], 0, 0.28);
    }
    solid.box(10.6, 1.1, 1.7, 0, y + 7.5, z, BASALT);
    solid.box(11.4, 0.35, 2.1, 0, y + 8.15, z, SLAB);
    for (let i = -4; i <= 4; i++) solid.add(spike([[i * 0.82, y + 7.0, z], [i * 0.82, y + 6.0 - (i % 2 ? 0.55 : 0), z + 0.1]], 0.24, { sides: 5, seg: 4 }), IRON);
    skull(place(0, y + 7.6, z + 0.9, 0, 1.6), { horns: 0.8 });
    light(0, y + 4.2, z + 2.6, 20);
  }

  // --- Bridge of Bones ---------------------------------------------------------
  {
    const half = getRiverHalfWidth(0) + 1.9, mid = getRiverCenterZ(0);
    const deck = (z: number) => getBridgeDeckHeight(0, THREE.MathUtils.clamp(z, mid - half + 0.01, mid + half - 0.01))!;
    const spine: V3[] = [];
    for (let i = 0; i <= 12; i++) { const z = mid + (i / 6 - 1) * half; spine.push([0, deck(z) - 0.55, z]); }
    for (const side of [-1.9, 0, 1.9]) solid.add(spike(spine.map(([, py, pz]) => [side, py, pz] as V3), 0.34, { tip: 0.34, sides: 7, seg: 40, ridges: 22 }), OLD_BONE);
    const n = 31;
    for (let i = 0; i < n; i++) {
      // Thigh bones laid side by side, knuckles outward
      const z = mid + ((i + 0.5) / n * 2 - 1) * half;
      const y = deck(z) - 0.2;
      const r = 0.2 + rand() * 0.035;
      const at = place(0, y, z, (rand() - 0.5) * 0.05);
      const tone = [BONE, 0xbba883, 0xd8c8a6][i % 3];
      solid.add(new THREE.CylinderGeometry(r, r, 5.9, 8).rotateZ(Math.PI / 2), tone, at);
      for (const side of [-1, 1]) for (const dz of [-0.11, 0.11]) solid.add(new THREE.SphereGeometry(r * 1.05, 7, 5), tone, at.clone().multiply(place(side * 3.0, 0.03, dz)));
    }
    for (let i = 0; i < 7; i++) {
      // Ribs rise on both sides, as if the road ran through a carcass.
      const z = mid + (i / 6 * 2 - 1) * half * 0.88;
      const y = deck(z);
      const tall = 2.5 + 1.3 * Math.sin((i / 6) * Math.PI);
      for (const side of [-1, 1]) {
        solid.add(spike([[side * 2.6, y - 0.8, z], [side * 3.7, y + 0.3, z], [side * 4.0, y + tall * 0.6, z - 0.05], [side * 3.0, y + tall, z - 0.2], [side * 1.9, y + tall + 0.45, z - 0.3]], 0.25,
          { sides: 8, seg: 22 }), BONE, undefined, charred(y - 0.8, y + 1.2));
        if (i < 6) {
          const z2 = mid + ((i + 1) / 6 * 2 - 1) * half * 0.88;
          chain([side * 3.72, y + 0.95, z], [side * 3.72, deck(z2) + 0.95, z2], 0.22, 0.2);
        }
      }
    }
    for (const side of [-1, 1]) for (const end of [-1, 1]) {
      const z = mid + end * (half + 0.5);
      pillar(side * 4.5, z, 1.0, 2.2);
      brazier(side * 4.5, z, 0.9, ground(side * 4.5, z) + 2.1, false);
    }
    light(0, 0, mid + 4, 17, 0xff5518);
    light(0, 0, mid - 4, 17, 0xff5518);
  }

  // --- Field of Chains ---------------------------------------------------------
  {
    const tops: V3[] = [];
    const R = INFERNO.fieldRadius + 1.2;
    for (const [a, h, broken] of [[0.75, 6.4, false], [1.25, 4.2, true], [1.8, 7, false], [-0.75, 5.0, true], [-1.25, 7, false], [-1.8, 4.6, true]] as const) {
      const x = Math.sin(a) * R, z = INFERNO.fieldZ + Math.cos(a) * R * 0.8;
      if (lavaShore(x, z) < 1.4) continue;
      pillar(x, z, 1.5, h, a, broken);
      tops.push([x, ground(x, z) + h - 0.9, z]);
    }
    tops.forEach((top, i) => {
      const x = top[0] * 0.63, z = INFERNO.fieldZ + (top[2] - INFERNO.fieldZ) * 0.6 + 1.5;
      // Great chains run into the ground, holding something down.
      chain(top, [x, ground(x, z) - 0.1, z], 0.5, 0.44);
      solid.add(new THREE.TorusGeometry(0.5, 0.12, 6, 14), IRON, place(x, ground(x, z) + 0.16, z, i));
    });
    // Cages on gallows
    for (const [x, z, yaw] of [[-12.2, -9.6, 0.5], [12.4, -10.2, -0.6], [-12.8, -23.5, 2.2], [12.9, -22.8, -2.3]]) {
      const y = ground(x, z);
      const at = place(x, y - 0.2, z, yaw);
      solid.add(spike([[0, 0, 0], [0, 3.6, 0], [0.1, 5.2, 0.5], [0, 5.6, 2.0]], 0.2, { tip: 0.12, sides: 6, seg: 16 }), 0x3b2c28, at);
      solid.add(spike([[0, 3.4, 0], [0, 4.6, 1.2]], 0.1, { tip: 0.08, sides: 5, seg: 2 }), 0x3b2c28, at);
      const top = new THREE.Vector3(0, 5.5, 1.95).applyMatrix4(at);
      chain(top.toArray(), [top.x, top.y - 1.0, top.z], 0, 0.2);
      const cage = place(top.x, top.y - 3.0, top.z, yaw);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2, s = Math.sin(a), k = Math.cos(a);
        solid.add(spike([[s * 0.62, 0, k * 0.62], [s * 0.74, 0.9, k * 0.74], [s * 0.5, 1.7, k * 0.5], [0, 2.02, 0]], 0.045, { tip: 0.045, sides: 4, seg: 9 }), IRON, cage);
      }
      for (const [r, h] of [[0.64, 0.02], [0.74, 0.9]]) solid.add(new THREE.TorusGeometry(r, 0.06, 5, 18).rotateX(Math.PI / 2), IRON, cage.clone().multiply(place(0, h, 0)));
      solid.add(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 12), IRON, cage);
      skull(cage.clone().multiply(place(0.1, 0.02, 0.1, rand() * 2 - 1, 0.24)), { horns: 0, jaw: false });
      obstacles.push({ x, z, radius: 0.4 });
    }
    // A giant fell here long ago.
    const bones = (x: number, z: number, yaw: number, s: number, ribs: number) => {
      const at = place(x, ground(x, z) - 0.3, z, yaw, s);
      solid.add(spike([[0, 0.4, 1.4], [0, 0.95, 0], [0, 0.9, -ribs * 0.5], [0, 0.3, -ribs]], 0.22, { tip: 0.1, ridges: ribs * 2, sides: 7, seg: 30 }), OLD_BONE, at);
      for (let i = 0; i < ribs; i++) for (const side of [-1, 1]) {
        const k = 1 - 0.09 * i;
        solid.add(spike([[side * 0.1, 0.95, -i], [side * 1.2 * k, 1.9 * k, -i - 0.1], [side * 1.75 * k, 1.0 * k, -i + 0.05], [side * 1.35 * k, -0.4, -i + 0.2]], 0.14, { tip: 0.07, sides: 6, seg: 14 }), BONE, at, charred(-0.2, 1.2));
      }
      for (let i = 0; i < 3; i++) obstacles.push({ x: x - Math.sin(yaw) * i * 2 * s, z: z - Math.cos(yaw) * i * 2 * s, radius: 1.2 * s });
    };
    bones(-19, -15, 1.1, 1.7, 6);
    skull(place(-15.8, ground(-15.8, -13.2) - 0.7, -13.2, 1.2, 1.5), { horns: 0.9, jaw: false });
    obstacles.push({ x: -15.8, z: -13.2, radius: 1.7 });
    bones(20.5, 18, -2.2, 1.5, 6);
    bones(-20, 20, 2.4, 1.3, 5);
    light(0, 5.5, INFERNO.fieldZ, 24, 0xff7a3a);
  }

  // --- Stairs of Ash -----------------------------------------------------------
  {
    const { stairStart, stairEnd, low, high } = INFERNO;
    const steps = 18, depth = (stairStart - stairEnd) / steps, rise = (high - low) / steps;
    for (let i = 0; i < steps; i++) solid.box(7.6, 0.6, depth + 0.02, 0, low + (i + 1) * rise - 0.3, stairStart - (i + 0.5) * depth, i % 2 ? 0x4d4549 : 0x5c5256);
    for (const side of [-1, 1]) {
      const x = side * 4.3;
      solid.add(spike([[x, low + 0.2, stairStart + 0.2], [x, high + 0.2, stairEnd]], 0.62, { tip: 0.62, sides: 4, seg: 2 }), BASALT);
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4;
        solid.add(spike([[x, THREE.MathUtils.lerp(low, high, t) + 0.5, stairStart - 8 * t], [x + side * 0.35, THREE.MathUtils.lerp(low, high, t) + 1.9, stairStart - 8 * t + 0.2]], 0.26, { sides: 6, seg: 5 }), IRON);
      }
      pillar(side * 4.5, stairStart + 0.9, 1.1, 2.4);
      pillar(side * 4.5, stairEnd - 0.9, 1.1, 2.4);
      brazier(side * 4.5, stairStart + 0.9, 1, low + 2.3, false);
      brazier(side * 4.5, stairEnd - 0.9, 1, high + 2.3, false);
      light(side * 9.4, 2.6, -28.5, 17, 0xff5518);
    }
  }

  // --- Lava falls, poured out by two great skulls --------------------------------
  const fallMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: time, uCrust: lava.uFlow, uShallowColor: lava.uShallowColor, uDeepColor: lava.uDeepColor },
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float uTime; varying vec2 vUv; varying vec3 vP;
      ${LAVA_GLSL}
      void main() {
        float ragged = texture2D(uCrust, vec2(vUv.x * .6, vUv.y * .5 + uTime * .22)).g;
        float edge = min(vUv.x, 1. - vUv.x);
        if (edge < .12 * ragged) discard;
        vec3 col = molten(vec2(vUv.x * 5., vP.y * .55), vec2(.0, -.2) * uTime, .42 + .3 * (1. - vUv.y), uTime) * .9;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  for (const pool of INFERNO.pools) {
    const path = new THREE.CatmullRomCurve3([[INFERNO.high + 0.1, -33.1], [INFERNO.high, -32.2], [INFERNO.high - 0.9, -31.1], [2, -30.3], [WATER_LEVEL - 0.2, -29.9]].map(([y, z]) => new THREE.Vector3(0, y, z)));
    const geo = new THREE.PlaneGeometry(1, 1, 8, 22);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const down = 1 - uv.getY(i), u = uv.getX(i) * 2 - 1;
      const at = path.getPoint(down);
      p.setXYZ(i, pool.x + u * (0.85 + 0.75 * down), at.y, at.z + 0.35 * (1 - u * u));
    }
    const fall = new THREE.Mesh(geo, fallMat);
    fall.frustumCulled = false;
    scene.add(fall);
    skull(place(pool.x, INFERNO.high - 0.45, -33.4, 0, 1.9), { horns: 0.9, open: 0.35, jaw: false });
    obstacles.push({ x: pool.x, z: -34, radius: 2.1, blocksCamera: true });
    for (let i = 0; i < 12; i++) {
      // Broken rim, left open towards the field
      const a = (i / 12) * Math.PI * 2;
      const x = pool.x + Math.sin(a) * (pool.r + 0.9), z = pool.z + Math.cos(a) * (pool.r + 0.9);
      if (z > pool.z + 1.5) continue;
      solid.add(new THREE.DodecahedronGeometry(0.5 + rand() * 0.4, 0), BASALT, place(x, ground(x, z), z, rand() * 6));
    }
  }

  // --- Throne of Embers ----------------------------------------------------------
  {
    const R = INFERNO.throneRadius, y = INFERNO.high, cz = INFERNO.throneZ;
    const draw = (glow: boolean) => canvasTexture(1024, 1024, (ctx) => {
      const r = randomSource(99);
      ctx.translate(512, 512);
      ctx.fillStyle = glow ? '#000' : '#4b4347';
      ctx.fillRect(-512, -512, 1024, 1024);
      if (!glow) for (let ring = 0; ring < 9; ring++) {
        const r0 = 96 + ring * 46, n = 10 + ring * 5;
        for (let i = 0; i < n; i++) {
          const v = 74 + r() * 34;
          ctx.fillStyle = `rgb(${v + 6}, ${v - 4}, ${v})`;
          ctx.beginPath();
          ctx.arc(0, 0, r0 + 43, (i / n) * 6.2832 + ring * 0.23, ((i + 0.95) / n) * 6.2832 + ring * 0.23);
          ctx.arc(0, 0, r0, ((i + 0.95) / n) * 6.2832 + ring * 0.23, (i / n) * 6.2832 + ring * 0.23, true);
          ctx.fill();
        }
      }
      // Seal: rings, a seven-pointed star and runes
      ctx.strokeStyle = glow ? '#d42a10' : '#241416';
      const line = (w: number, path: () => void) => { ctx.lineWidth = w; ctx.beginPath(); path(); ctx.stroke(); };
      for (const [q, w] of [[480, 10], [420, 5], [250, 6], [90, 8]]) line(w, () => ctx.arc(0, 0, q, 0, 6.2832));
      line(7, () => {
        for (let i = 0; i <= 7; i++) {
          const a = ((i * 3) / 7) * 6.2832 - Math.PI / 2;
          ctx.lineTo(Math.cos(a) * 420, Math.sin(a) * 420);
        }
      });
      for (let i = 0; i < 28; i++) {
        ctx.save();
        ctx.rotate((i / 28) * 6.2832);
        line(6, () => { for (let k = 0; k < 4; k++) ctx.lineTo(-14 + r() * 28, 434 + k * 11); });
        ctx.restore();
      }
      // Cracks
      for (let i = 0; i < 15; i++) {
        let a = r() * 6.28, d = 120 + r() * 220;
        line(2 + r() * 3, () => { for (let k = 0; k < 8; k++) { ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d); a += (r() - 0.5) * 0.3; d += 16 + r() * 18; } });
      }
    });
    const glowMap = draw(true);
    const floorTex = draw(false);
    floorTex.anisotropy = glowMap.anisotropy = 4;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 64).rotateX(-Math.PI / 2),
      new THREE.MeshToonMaterial({ map: floorTex, gradientMap: getToonGradientMap(), emissive: 0xffffff, emissiveMap: glowMap, emissiveIntensity: 0.28 }));
    floor.position.set(0, y + 0.05, cz);
    floor.receiveShadow = true;
    scene.add(floor);
    // Claws close around the floor, open at the stairs and before the throne.
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.4) continue;
      const x = Math.sin(a), z = Math.cos(a);
      const tall = 4.6 + (i % 2) * 2.4;
      const at = (r: number, h: number): V3 => [x * r, y + h, cz + z * r];
      solid.add(spike([at(R + 0.9, -0.8), at(R + 2.1, tall * 0.35), at(R + 1.7, tall * 0.75), at(R + 0.1, tall)], 0.62, { ridges: 8, sides: 8, seg: 22 }), BASALT, undefined,
        (_x, py, _z, out) => { out.lerp(c(0x8a5a48), 0.8 * THREE.MathUtils.smoothstep(py, y + tall * 0.4, y + tall)); });
      obstacles.push({ x: x * (R + 1.3), z: cz + z * (R + 1.3), radius: 0.9 });
      if (i % 2 === 0) brazier(x * (R - 0.5), cz + z * (R - 0.5), 1.1);
    }
    // The throne
    const tz = cz - R - 1.6;
    for (let i = 0; i < 4; i++) solid.box(9.4 - i * 1.4, 0.42, 4.8 - i * 0.8, 0, y + 0.2 + i * 0.4, tz - 0.2 - i * 0.3, i % 2 ? SLAB : BASALT);
    const seat = place(0, y + 1.8, tz - 0.6);
    solid.box(2.6, 1.1, 1.9, 0, 0.45, 0, 0x2c2528, seat);
    solid.box(2.6, 4.2, 0.6, 0, 2.6, -0.9, 0x2c2528, seat);
    for (const side of [-1, 1]) {
      solid.box(0.55, 0.4, 2.0, side * 1.35, 1.6, 0, SLAB, seat);
      skull(seat.clone().multiply(place(side * 1.35, 1.65, 0.85, 0, 0.3)), { horns: 0.5, jaw: false });
      for (let i = 0; i < 4; i++) solid.add(spike([[side * (0.3 + i * 0.36), 4.4 - i * 0.5, -0.9], [side * (0.5 + i * 0.75), 7.4 - i * 1.1, -1.1]], 0.2, { sides: 5, seg: 4 }), IRON, seat);
      brazier(side * 5.6, tz + 0.6, 1.5);
      chain([side * 7.4, y + 6.6, tz - 2], [side * 3, y + 4.6, tz - 2], 0.9, 0.46);
    }
    hot.add(new THREE.OctahedronGeometry(0.32, 0).scale(1, 1.5, 0.5), 0xff3a10, seat.clone().multiply(place(0, 3.9, -0.55)), ember(2.4));
    // The skull behind it, as big as a house
    skull(place(0, y + 1.2, tz - 4.4, 0, 4.1), { horns: 1.05, open: 0.1, color: 0xa8967a });
    obstacles.push({ x: 0, z: tz - 1.2, radius: 2.9, blocksCamera: true });
    for (const side of [-1, 1]) obstacles.push({ x: side * 3.4, z: tz - 1.4, radius: 1.7, blocksCamera: true });
    light(0, y + 4.5, tz + 4, 30);
  }

  // --- Scorched rocks and dead trees --------------------------------------------------
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradientMap(), side: THREE.DoubleSide });
  const inWay = (x: number, z: number, gap: number) =>
    isInfernoPaved(x, z) || lavaShore(x, z) < gap || Math.hypot(x, z - 22) < 9 || (Math.abs(x) < 13 && z < -61) || (Math.abs(x) < 14 && z < -24 && z > -38);
  const scatter = (geo: THREE.BufferGeometry, count: number, size: () => number, gap: number, solidRadius: number) => {
    const spots: THREE.Matrix4[] = [];
    for (let tries = 0; tries < count * 6 && spots.length < count; tries++) {
      const a = rand() * Math.PI * 2, r = 7 + Math.sqrt(rand()) * (ISLAND_RADIUS - 9.5);
      const x = Math.cos(a) * r, z = Math.sin(a) * r, s = size();
      if (inWay(x, z, gap + s * solidRadius)) continue;
      const at = place(x, ground(x, z) - 0.2 * s, z, rand() * 6.28, s);
      spots.push(at.multiply(new THREE.Matrix4().makeRotationX((rand() - 0.5) * 0.3)));
      if (solidRadius > 0) obstacles.push({ x, z, radius: s * solidRadius });
    }
    const mesh = new THREE.InstancedMesh(geo, toon, spots.length);
    spots.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  const crag = (seed: number) => {
    // A cluster of six-sided basalt columns
    const batch = new Batch(), r = randomSource(seed);
    for (let i = 0; i < 7; i++) {
      const d = i ? 0.34 + r() * 0.22 : 0, a = i * 1.05 + r() * 0.3, h = i ? 0.5 + r() * 1.3 : 2.1;
      batch.add(new THREE.CylinderGeometry(0.2 + r() * 0.05, 0.29, h, 6).translate(Math.cos(a) * d, h / 2, Math.sin(a) * d), [0x3f383c, 0x4a4146, 0x352e32][i % 3], undefined,
        (_x, y, _z, out) => { out.lerp(c(0x7a3a26), 0.4 * (1 - THREE.MathUtils.smoothstep(y, 0, 0.7))); });
    }
    return batch.geometry();
  };
  scatter(crag(5), 62, () => 1.1 + rand() * 1.9, 0.8, 0.55);
  scatter(crag(17), 46, () => 1.5 + rand() * 2.6, 0.8, 0.55);
  {
    const tree = new Batch(), r = randomSource(31);
    tree.add(spike([[0, -0.2, 0], [0.15, 1.2, 0.05], [-0.1, 2.4, 0.1], [0.2, 3.6, -0.1]], 0.3, { tip: 0.08, sides: 7, seg: 14 }), 0x2a2122);
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4, h = 1.3 + i * 0.28, l = 1.5 - i * 0.1;
      const q = (d: number, dy: number, b = 0): V3 => [Math.cos(a + b) * d, h + dy, Math.sin(a + b) * d];
      tree.add(spike([q(0.02, 0), q(l * 0.5, 0.35, 0.2), q(l, 0.5 + r() * 0.5, -0.2), q(l * 1.2, 1.2, 0.1)], 0.11, { sides: 5, seg: 9 }), 0x2a2122, undefined,
        (_x, y, _z, out) => { out.lerp(c(0x8a3a1c), 0.6 * THREE.MathUtils.smoothstep(y, h + 0.6, h + 1.3)); });
    }
    scatter(tree.geometry(), 24, () => 1 + rand() * 0.8, 1.5, 0.3);
  }
  {
    const rubble = new Batch();
    for (let i = 0; i < 4; i++) {
      rubble.add(new THREE.DodecahedronGeometry(0.42 - i * 0.07, 0).scale(1.2, 0.7, 1).rotateY(i * 1.3).translate(Math.cos(i * 2.1) * 0.6 * Math.min(1, i), 0.15, Math.sin(i * 2.1) * 0.6), i % 2 ? 0x453c41 : 0x352e32);
    }
    scatter(rubble.geometry(), 130, () => 0.35 + rand() * 0.7, 0.2, 0);
  }

  // --- Flames --------------------------------------------------------------------------
  {
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: time, uCrust: lava.uFlow },
      vertexShader: `
        varying vec2 vUv; varying float vSeed;
        void main() {
          vUv = uv;
          vec4 foot = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
          vSeed = fract(foot.x * .37 + foot.z * .73);
          // Turn to the camera, but stay upright.
          vec2 side = normalize(vec2(cameraPosition.z - foot.z, foot.x - cameraPosition.x));
          float s = instanceMatrix[0][0];
          foot.xz += side * position.x * s * 1.5;
          foot.y += position.y * s * 2.3;
          gl_Position = projectionMatrix * viewMatrix * foot;
        }`,
      fragmentShader: `
        uniform float uTime; uniform sampler2D uCrust; varying vec2 vUv; varying float vSeed;
        void main() {
          float t = uTime * .9 + vSeed * 9.;
          float n = texture2D(uCrust, vec2(vUv.x * .34 + vSeed, vUv.y * .3 - t * .55)).g;
          float f = texture2D(uCrust, vec2(vUv.x * .2 - vSeed, vUv.y * .16 - t * .34)).a;
          float x = abs(vUv.x - .5 + (n - .5) * .5 * vUv.y) * 2.;
          float body = 1. - x / max(.02, .82 * pow(1. - vUv.y, .65) * smoothstep(-.12, .16, vUv.y));
          float k = clamp(body * 1.3 + (n + f - 1.) * .9 * vUv.y, 0., 1.);
          vec3 col = mix(vec3(.8, .07, .01), vec3(1.15, .34, .05), smoothstep(.15, .7, k));
          col = mix(col, vec3(1.5, .85, .28), smoothstep(.6, 1., k) * (1. - vUv.y));
          gl_FragColor = vec4(col, smoothstep(.02, .4, k) * (1. - smoothstep(.7, 1., vUv.y)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const fire = new THREE.InstancedMesh(quad, mat, flames.length);
    flames.forEach((f, i) => fire.setMatrixAt(i, new THREE.Matrix4().makeScale(f.s, f.s, f.s).setPosition(f.x, f.y, f.z)));
    fire.frustumCulled = false;
    fire.renderOrder = 2;
    scene.add(fire);
  }

  // --- Beyond the rim: a sea of fire, a volcano and black spires -------------------------------
  const far = { uTime: time, uCrust: lava.uFlow, uShallowColor: lava.uShallowColor, uDeepColor: lava.uDeepColor, uHaze: { value: new THREE.Color() } };
  const sea = new THREE.Mesh(new THREE.CircleGeometry(312, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: far,
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float uTime; uniform vec3 uHaze; varying vec3 vP;
      ${LAVA_GLSL}
      void main() {
        vec3 col = molten(vP.xz * .17, vec2(.004, .006) * uTime, .22, uTime);
        gl_FragColor = vec4(mix(col * .8, uHaze, smoothstep(80., 290., length(vP.xz))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sea.position.y = -18;
  scene.add(sea);

  const cone = new THREE.CylinderGeometry(0.13, 1, 1, 72, 26, true).translate(0, 0.5, 0);
  {
    const p = cone.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
      // Concave flanks with ravines
      const r = THREE.MathUtils.lerp(1, 0.13, Math.pow(y, 0.62)) * (1 + (0.09 * Math.sin(a * 9 + y * 3) + 0.06 * Math.sin(a * 17 - y * 8)) * (1 - y * 0.5));
      p.setXYZ(i, Math.cos(a) * r, y - (y > 0.97 ? 0.03 * (1 + Math.sin(a * 5)) : 0), Math.sin(a) * r);
    }
    cone.computeVertexNormals();
  }
  const volcano = new THREE.Mesh(cone, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: far,
    vertexShader: 'varying vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float uTime; uniform vec3 uHaze; varying vec3 vP, vN;
      ${LAVA_GLSL}
      void main() {
        float a = atan(vP.z, vP.x);
        float rock = texture2D(uCrust, vec2(a * 1.1, vP.y * 1.4)).g;
        vec3 col = vec3(.022, .014, .017) * (.6 + rock) * (.7 + .5 * max(0., vN.x + vN.y));
        // Rivers of fire run down the ravines.
        float bend = a + .12 * sin(vP.y * 14.) + .2 * (rock - .5);
        float stream = 1. - smoothstep(.0, .05 + .05 * (1. - vP.y), abs(sin(bend * 2.5 + .785)) * (.35 + vP.y * .3));
        stream = max(stream, (1. - smoothstep(.0, .035, abs(sin(bend * 4. + 1.1)))) * smoothstep(.45, .7, vP.y));
        float pulse = .7 + .3 * texture2D(uCrust, vec2(a * .5, vP.y * 1.5 + uTime * .03)).g;
        col = mix(col, uShallowColor * pulse, stream * smoothstep(.04, .3, vP.y));
        col += uShallowColor * smoothstep(.8, 1., vP.y) * .55;
        gl_FragColor = vec4(mix(col, uHaze, .12 + .55 * (1. - smoothstep(.0, .42, vP.y))), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  volcano.scale.set(118, 104, 100);
  volcano.position.set(0, -20, -196);
  volcano.rotation.y = 0.35;
  scene.add(volcano);

  const puffTex = canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const glowTex = canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 10; i++) { const v = Math.round(255 * (1 - i / 10) ** 2.6); g.addColorStop(i / 10, `rgb(${v},${v},${v})`); }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const smokeMat = new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0.8, depthWrite: false, fog: false });
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.0, 0.2, 0.04), transparent: true, opacity: 0.75, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  const plume: { sprite: THREE.Sprite; x: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const sprite = new THREE.Sprite(smokeMat);
    const x = i * i * 1.9 - 2;
    sprite.position.set(x, 90 + i * 12, -200);
    sprite.scale.set(34 + i * 13, 28 + i * 7, 1);
    scene.add(sprite);
    plume.push({ sprite, x });
  }
  const crater = new THREE.Sprite(glowMat);
  crater.position.set(0, 84, -188);
  crater.scale.set(120, 86, 1);
  scene.add(crater);

  {
    const rock = new THREE.MeshToonMaterial({ name: 'Basalt', vertexColors: true, gradientMap: getToonGradientMap() });
    const shapes = [71, 72, 73].map((seed) => {
      const r = randomSource(seed), batch = new Batch();
      for (let i = 0; i < 5; i++) {
        const geo = new THREE.ConeGeometry(0.42 - i * 0.04, 1 - i * 0.13, 7, 6).translate(0, 0.5 - i * 0.065, 0);
        const p = geo.attributes.position;
        for (let k = 0; k < p.count; k++) {
          const n = 1 + 0.25 * Math.sin(p.getY(k) * 19 + i * 2 + Math.atan2(p.getZ(k), p.getX(k)) * 3);
          p.setXYZ(k, p.getX(k) * n + p.getY(k) ** 2 * 0.12, p.getY(k), p.getZ(k) * n);
        }
        geo.computeVertexNormals();
        batch.add(geo, 0x2a2226, i ? place(Math.cos(i * 1.6) * (0.3 + r() * 0.2), 0, Math.sin(i * 1.6) * (0.3 + r() * 0.2)) : undefined,
          (_x, y, _z, out) => { out.lerp(c(0xa83a1a), 0.6 * (1 - THREE.MathUtils.smoothstep(y, 0.0, 0.45))); });
      }
      return { geo: batch.geometry(), at: [] as THREE.Matrix4[] };
    });
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + (rand() - 0.5) * 0.1;
      const ring = i % 3, dist = [98, 132, 182][ring] + rand() * 22;
      // Leave the volcano in view.
      if (ring < 2 && Math.abs(Math.atan2(Math.cos(a), -Math.sin(a))) < 0.4) continue;
      const w = 12 + rand() * 11 + ring * 5, h = 24 + rand() * 32 + ring * 12;
      shapes[i % 3].at.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * dist, -20, Math.sin(a) * dist), new THREE.Quaternion().setFromAxisAngle(up, i * 1.7), new THREE.Vector3(w, h, w)));
    }
    for (const { geo, at } of shapes) {
      const mesh = new THREE.InstancedMesh(geo, rock, at.length);
      at.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }
  // The river pours over the rim on both sides.
  for (const side of [-1, 1]) {
    const x = side * (ISLAND_RADIUS - 0.6), z = getRiverCenterZ(x);
    const geo = new THREE.PlaneGeometry(getRiverHalfWidth(x) * 2 + 1, 18, 6, 8);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 1.6 * Math.sqrt(1 - geo.attributes.uv.getY(i)));
    const fall = new THREE.Mesh(geo, fallMat);
    fall.position.set(x, WATER_LEVEL - 8.9, z);
    fall.rotation.y = side * Math.PI / 2;
    scene.add(fall);
  }

  // --- Merge what does not move --------------------------------------------------------------------
  scene.add(solid.mesh(toon));
  const embers = new THREE.Mesh(hot.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  scene.add(embers);
  const iron = new THREE.InstancedMesh(new THREE.TorusGeometry(0.5, 0.13, 4, 8), new THREE.MeshToonMaterial({ color: 0x655a5c, gradientMap: getToonGradientMap() }), links.length);
  links.forEach((m, i) => iron.setMatrixAt(i, m));
  iron.castShadow = true;
  iron.frustumCulled = false;
  scene.add(iron);

  // --- Ash falls, embers rise --------------------------------------------------------------------------
  {
    const COUNT = 520;
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) seeds.set([rand() * 60, rand(), rand() * 60, rand()], i * 4);
    const geo = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3))
      .setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    const points = new THREE.Points(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: time },
      vertexShader: `
        uniform float uTime;
        attribute vec4 seed;
        varying vec4 vColor;
        void main() {
          bool hot = seed.w > .55;
          float t = fract(seed.y + uTime * (hot ? .05 + seed.w * .06 : .035 + seed.w * .04));
          // A box of air that travels with the camera
          vec3 p = vec3(seed.x + sin(uTime * (.6 + seed.w) + seed.y * 20.) * 1.1 + t * 4., hot ? t * 13. - 2. : 14. - t * 15., seed.z + cos(uTime * .7 + seed.w * 20.) * 1.1);
          p.xz = mod(p.xz - cameraPosition.xz, 60.) - 30. + cameraPosition.xz;
          p.y += cameraPosition.y - 3.5;
          vec4 view = viewMatrix * vec4(p, 1.);
          float fade = sin(t * 3.14159) * smoothstep(.8, 3., -view.z) * (1. - smoothstep(20., 30., -view.z));
          float flick = .6 + .4 * sin(uTime * 9. + seed.x * 7.);
          vColor = hot ? vec4(vec3(2.2, .75, .16) * flick, fade) : vec4(.3, .27, .27, fade * .75);
          gl_PointSize = clamp((hot ? 34. : 46.) * (.6 + seed.w) / max(.5, -view.z), 1., 9.);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - .5);
          if (d > .5) discard;
          gl_FragColor = vec4(vColor.rgb, vColor.a * (1. - smoothstep(.2, .5, d)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 3;
    scene.add(points);
  }

  return {
    update(elapsed) {
      plume.forEach((p, i) => { p.sprite.position.x = p.x + Math.sin(elapsed * 0.08 + i) * (2 + i); });
      glowMat.opacity = 0.65 + 0.1 * Math.sin(elapsed * 1.3) + 0.05 * Math.sin(elapsed * 4.1);
    },
    setSky(horizon, cloud) {
      far.uHaze.value.copy(horizon);
      smokeMat.color.copy(cloud);
    },
  };
}
