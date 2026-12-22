import * as THREE from 'three';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { armourMaterial, Cloth, Finish, Forge, gem, loft, sculptHead, slab, spike, V3 } from './armor';
import type { ElfCostume } from './elf';
import { FRAME, forgeBody, Look, takeOverBody } from './villains';

/**
 * Halvar and Durgan. Both use the skeleton of the CC0 Vita avatar with bodies of their own.
 * Shapes follow the rules in `armor.ts`: metres, relative to a bone, facing +Z.
 */
export type HeavyId = 'halvar' | 'durgan';
type Add = (geo: THREE.BufferGeometry, finish: Finish) => void;

const HUMAN = {
  halvar: { skin: 0xd8a27c, shade: 0xa56a4c, iris: 0x4fb4f0, hair: [0xb27a2e, 0xf0c766] as [number, number] },
  durgan: { skin: 0xcf9270, shade: 0x96583f, iris: 0x8a5a2a, hair: [0x7a2c12, 0xd0602a] as [number, number] },
};

const LOOKS: Record<HeavyId, Look> = {
  halvar: {
    skin: HUMAN.halvar.skin, shade: 0xc08a66, under: 0x27304a, hair: HUMAN.halvar.hair,
    plate: { color: 0x6f7f96 }, dark: { color: 0x3a4560 }, trim: { color: 0xd9b25e }, glow: { color: 0x7fd4ff, glow: 1.7 }, embers: 0x7fc4ff,
  },
  durgan: {
    skin: HUMAN.durgan.skin, shade: 0xb87a58, under: 0x3c2c22, hair: HUMAN.durgan.hair,
    plate: { color: 0x7c7468 }, dark: { color: 0x4a3c30 }, trim: { color: 0xc98a3c }, glow: { color: 0xffa040, glow: 1.7 }, embers: 0xffb060,
  },
};

/** Short legs, broad shoulders. The hips come down by what the legs lose. */
const DWARF: typeof FRAME = {
  hips: [1, 0.755, 1], spine: [1, 1.15, 1], chest: [1, 1.05, 1], neck: [1, 0.9, 1], head: [1, 0.85, 1],
  leftUpperArm: [2.25, 1, 1], rightUpperArm: [2.25, 1, 1], leftLowerArm: [1.05, 1, 1], rightLowerArm: [1.05, 1, 1],
  leftHand: [1.02, 1, 1], rightHand: [1.02, 1, 1], leftUpperLeg: [1.55, 1, 1], rightUpperLeg: [1.55, 1, 1],
  leftLowerLeg: [1, 0.7, 1], rightLowerLeg: [1, 0.7, 1], leftFoot: [1, 0.7, 1], rightFoot: [1, 0.7, 1],
};

const mirrored = (path: V3[], s: number): V3[] => path.map(([x, y, z]) => [x * s, y, z]);

/** Head with eyes, brows, ears and a nose. Hair and beard are added by each hero. */
function forgeFace(f: Forge, id: HeavyId): void {
  const k = HUMAN[id];
  f.add('head', sculptHead(k.skin, k.shade), { color: k.skin });
  for (const s of [-1, 1]) {
    f.add('head', new THREE.SphereGeometry(1, 14, 10).scale(0.0145, 0.0082, 0.008).translate(s * 0.028, 0.0945, 0.0935), { color: 0xf4f1ea });
    f.add('head', new THREE.SphereGeometry(1, 12, 8).scale(0.0066, 0.0072, 0.004).translate(s * 0.0272, 0.0945, 0.0995), { color: k.iris });
    f.add('head', new THREE.SphereGeometry(1, 10, 6).scale(0.0032, 0.0038, 0.003).translate(s * 0.027, 0.0945, 0.1025), { color: 0x14100e });
    f.add('head', spike(mirrored([[0.008, 0.108, 0.112], [0.028, 0.115, 0.11], [0.056, 0.108, 0.086]], s), 0.0075, { tip: 0.002, sides: 5, seg: 10, flat: 0.7 }), { color: k.hair[0] });
    f.add('head', new THREE.SphereGeometry(1, 10, 8).scale(0.01, 0.026, 0.017).translate(s * 0.079, 0.082, 0.012), { color: k.skin });
  }
}

function lock(f: Forge, path: V3[], radius: number, [from, to]: [number, number], bone: VRMHumanBoneName = 'head'): void {
  f.add(bone, spike(path, radius, { sides: 6, seg: 18, flat: 0.6, bud: true }), { color: from, to });
}

/** Hair swept back from the brow, `length` metres down the neck. Under a helm only the lower half shows. */
function mane(f: Forge, hair: [number, number], length: number, helm = false): void {
  // Behind the locks, so that no neck shows between them.
  f.add('head', new THREE.SphereGeometry(1, 20, 14, Math.PI * 0.94, Math.PI * 1.12, 0.9, 1.6).scale(0.088, 0.15, 0.1).translate(0, 0.07, 0), { color: hair[0] });
  f.add('head', new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, 1.4).scale(0.083, 0.113, 0.106).rotateX(-0.14).translate(0, 0.106, 0.004), { color: hair[0] });
  for (let i = 0; i < 24; i++) {
    const a = ((i / 23) * 220 - 110) * (Math.PI / 180);
    const n = Math.abs(Math.sin(i * 4.7));
    const x = -Math.sin(a), z = -Math.cos(a);
    const across = 1 - i / 11.5;
    const drop = length * (0.75 + 0.35 * n);
    const crown: V3[] = [
      [across * 0.05, 0.184 - Math.abs(across) * 0.012, 0.09 - Math.abs(across) * 0.02],
      [across * 0.066, 0.224 - Math.abs(across) * 0.03, 0.03],
    ];
    lock(f, [
      ...(helm ? [] : crown),
      [x * 0.086, helm ? 0.14 : 0.165, z * 0.082 - 0.005], [x * 0.094, 0.05, z * 0.108],
      [x * (0.1 + 0.03 * n), -drop * 0.5, z * 0.125 - 0.01], [x * (0.1 + 0.04 * n), -drop, z * 0.14 - 0.012],
    ], 0.019, hair);
  }
}

/** Full beard hanging `length` metres from the chin, `spread` wide and `out` metres forward over the chest. */
function beard(f: Forge, hair: [number, number], length: number, spread: number, out = 0): void {
  f.add('head', new THREE.SphereGeometry(1, 20, 12).scale(0.058, 0.038, 0.045).translate(0, 0.004, 0.058), { color: hair[0] });
  for (let row = 0; row < 3; row++) for (let i = 0; i < 11; i++) {
    const u = i / 5 - 1;
    const n = Math.abs(Math.sin(i * 3.1 + row * 5.3));
    const side = Math.abs(u);
    const drop = length * (1 - 0.55 * side * side) * (0.8 + 0.25 * n) * (1 - row * 0.12);
    const start: V3 = [u * 0.068, 0.012 + 0.058 * side ** 1.6 - row * 0.008, 0.1 - 0.075 * side ** 1.8 - row * 0.012];
    lock(f, [start, [u * (0.07 + spread * 0.25), start[1] - drop * 0.35, start[2] + 0.02 * (1 - side) + out * 0.6], [u * spread, start[1] - drop * 0.7, start[2] + 0.012 + out], [u * spread * 0.55, start[1] - drop, start[2] + out]], 0.0165 + out * 0.06, hair);
  }
  // Moustache
  for (const s of [-1, 1]) for (const [y, r] of [[0.055, 0.0105], [0.05, 0.008]]) {
    lock(f, mirrored([[0.002, y, 0.114], [0.022, y - 0.004, 0.113], [0.046, y - 0.026, 0.096], [0.054, y - 0.06 - length * 0.15, 0.094]], s), r, hair);
  }
}

/** Ring of fur tufts round the shoulders, open for `gap` radians to each side of the front. */
function fur(f: Forge, from: number, to: number, size: number, gap = 0): void {
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    if (Math.min(a, Math.PI * 2 - a) < gap) continue;
    const row = i % 2;
    const x = Math.sin(a) * (0.1 + row * 0.02) * 1.35, z = Math.cos(a) * (0.1 + row * 0.02);
    f.add('upperChest', spike([[x * 0.8, 0.12 - row * 0.015, z * 0.8], [x * 1.15, 0.108 - row * 0.02, z * 1.15], [x * 1.4 * size, 0.045 - row * 0.03, z * 1.4 * size]], 0.023 * size, { sides: 5, seg: 6 }), { color: from, to });
  }
}

function plates(f: Forge, k: Look): void {
  const { plate, dark, trim } = k;
  f.plate('upperChest', { wrap: 82, top: 0.1, bottom: -0.09, r0: [0.152, 0.102], r1: [0.17, 0.134], bulge: 0.018, peak: -0.03, point: 0.03 }, plate, trim, 0.0055);
  f.plate('upperChest', { face: 180, wrap: 82, top: 0.1, bottom: -0.09, r0: [0.152, 0.102], r1: [0.17, 0.13], peak: 0.02 }, dark, trim, 0.0045);
  for (let i = 0; i < 3; i++) f.plate('chest', { wrap: 178, top: 0.07 - i * 0.055, bottom: 0.0 - i * 0.055, r0: [0.142 - i * 0.004, 0.108 - i * 0.003], r1: [0.154 - i * 0.004, 0.12 - i * 0.003] }, i % 2 ? plate : dark, trim, 0.003);
  f.plate('hips', { wrap: 179, top: 0.09, bottom: 0.025, r0: [0.142, 0.112], r1: [0.15, 0.12] }, { color: 0x4a2f1c }, trim, 0.005);
  f.pair('UpperArm', new THREE.SphereGeometry(1, 18, 12).scale(0.08, 0.084, 0.096).translate(0.004, 0.005, 0), dark);
  for (let i = 0; i < 3; i++) {
    f.plate('UpperArm', { face: 90, wrap: 100 - i * 8, top: 0.088 - i * 0.046, bottom: -i * 0.048, r0: i ? [0.08, 0.092] : [0.058, 0.08], r1: [0.108, 0.12], bulge: i ? 0 : 0.012, point: 0.014 }, i % 2 ? dark : plate, trim, 0.005);
  }
  f.plate('LowerArm', { face: 90, wrap: 175, top: -0.05, bottom: -0.225, r0: [0.056, 0.055], r1: [0.042, 0.043], bulge: 0.004 }, { color: 0x5a3a22 }, trim, 0.004);
  f.plate('LowerArm', { face: 90, wrap: 62, top: -0.065, bottom: -0.21, r0: [0.063, 0.061], r1: [0.052, 0.052], peak: 0.03, point: 0.02 }, plate, trim, 0.004);
  f.plate('LowerLeg', { wrap: 174, top: -0.05, bottom: -0.375, r0: [0.066, 0.074], r1: [0.05, 0.056], bulge: 0.01, center: [0, -0.006] }, { color: 0x4a2f1c }, trim, 0.004);
  f.plate('LowerLeg', { wrap: 70, top: 0.05, bottom: -0.31, r0: [0.074, 0.078], r1: [0.058, 0.066], peak: 0.03, point: 0.05, bulge: 0.01 }, plate, trim, 0.0045);
  f.plate('UpperLeg', { face: 72, wrap: 60, top: 0.08, bottom: -0.1, r0: [0.1, 0.11], r1: [0.125, 0.132], point: 0.03 }, dark, trim, 0.0045);
}

type ClothSpec = { bone: 'upperChest' | 'hips'; at: V3; spec: ConstructorParameters<typeof Cloth>[1] };

function buildHalvar(k: Look): { f: Forge; cloths: ClothSpec[] } {
  const f = new Forge();
  forgeBody(f, k);
  plates(f, k);
  f.stretch(/Arm/, 1, 1.12, 1.12).stretch(/upperChest/, 1.07, 1, 1.06);
  forgeFace(f, 'halvar');
  mane(f, HUMAN.halvar.hair, 0.13);
  beard(f, HUMAN.halvar.hair, 0.085, 0.045);
  fur(f, 0x5a4636, 0xb79a78, 1);
  // Circlet with raven wings
  f.plate('head', { wrap: 105, top: 0.158, bottom: 0.14, r0: [0.09, 0.108], r1: [0.091, 0.111], point: 0.012 }, k.trim, null);
  f.add('head', gem(0.0095, [0.8, 1.4, 0.6], [0, 0.146, 0.114]), k.glow);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    f.add('head', spike(mirrored([[0.088, 0.142 - i * 0.012, 0.03 - i * 0.012], [0.108, 0.165 - i * 0.012, -0.01 - i * 0.012], [0.116 - i * 0.004, 0.225 - i * 0.032, -0.075 - i * 0.008]], s), 0.013, { flat: 0.3, sides: 6 }), { color: 0x8f9db0, to: 0xe9f1fa });
  }
  // Storm knot on the breastplate, and the belt buckle
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    f.add('upperChest', spike([[Math.sin(a) * 0.012, Math.cos(a) * 0.012 - 0.01, 0.152], [Math.sin(a + 0.7) * 0.036, Math.cos(a + 0.7) * 0.036 - 0.01, 0.158], [Math.sin(a + 1.7) * 0.046, Math.cos(a + 1.7) * 0.046 - 0.01, 0.153]], 0.0055, { tip: 0.002, sides: 5 }), k.trim);
  }
  f.add('upperChest', gem(0.013, [1, 1, 0.6], [0, -0.01, 0.16]), k.glow);
  f.add('hips', new THREE.CylinderGeometry(0.042, 0.042, 0.016, 8).rotateX(Math.PI / 2).translate(0, 0.055, 0.125), k.trim);
  f.add('hips', gem(0.017, [1, 1, 0.5], [0, 0.055, 0.135]), k.glow);
  return {
    f, cloths: [
      { bone: 'upperChest', at: [0, 0.09, -0.02], spec: { width: 0.42, hem: 0.95, length: 1.2, arc: 1.1, depth: 0.115, flare: 0.28, seed: 31, cols: 36, from: 0xa51d2a, to: 0x5c0f1c } },
      { bone: 'hips', at: [0, 0.03, 0], spec: { width: 0.2, hem: 0.26, length: 0.48, arc: 0.5, depth: 0.13, flare: 0.05, seed: 34, face: 1, cols: 12, from: 0x2f3d63, to: 0x1c2540 } },
      { bone: 'hips', at: [0, 0.04, 0], spec: { width: 0.3, hem: 0.5, length: 0.5, arc: 1.3, depth: 0.125, flare: 0.1, seed: 37, cols: 24, from: 0x2f3d63, to: 0x1c2540 } },
    ],
  };
}

function buildDurgan(k: Look): { f: Forge; cloths: ClothSpec[] } {
  const f = new Forge();
  forgeBody(f, k);
  plates(f, k);
  // Barrel of a belly under the belt
  f.add('spine', loft([[0.14, 0.14, 0.11], [0.05, 0.158, 0.145, 0, 0.012], [-0.05, 0.15, 0.135, 0, 0.01], [-0.1, 0.13, 0.11]], 18), { color: 0x5a3f2a });
  f.add('hips', slab([[-0.045, -0.04], [0.045, -0.04], [0.055, 0], [0.045, 0.04], [-0.045, 0.04], [-0.055, 0]], 0.026, 0.008).translate(0, 0.05, 0.16), k.trim);
  f.add('hips', gem(0.02, [1, 1, 0.5], [0, 0.05, 0.176]), k.glow);
  f.stretch(/UpperLeg|LowerLeg/, 1.28, 0.72, 1.24).stretch(/Foot/, 1.25, 1, 1.12);
  f.stretch(/Arm/, 1, 1.22, 1.2).stretch(/Hand/, 1.12, 1.25, 1.25);
  f.stretch(/upperChest|chest|spine|hips/, 1.28, 1, 1.24);
  // After the stretching, because these are measured on the finished body.
  forgeFace(f, 'durgan');
  mane(f, HUMAN.durgan.hair, 0.09, true);
  beard(f, HUMAN.durgan.hair, 0.27, 0.1, 0.085);
  // Three braids with rings
  for (const [x, len, r] of [[0, 0.42, 0.034], [-0.07, 0.33, 0.026], [0.07, 0.33, 0.026]]) {
    f.add('head', spike([[x * 0.6, -0.01, 0.11], [x, -len * 0.4, 0.215], [x * 1.1, -len * 0.75, 0.24], [x, -len, 0.235]], r, { tip: r * 0.45, sides: 7, seg: 36, ridges: 9 }), { color: HUMAN.durgan.hair[0], to: HUMAN.durgan.hair[1] });
    f.add('head', new THREE.CylinderGeometry(r * 0.95, r * 0.9, 0.026, 10).translate(x * 1.08, -len * 0.8, 0.24), k.trim);
  }
  // Riveted helm with short horns
  f.add('head', new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, 1.42).scale(0.098, 0.115, 0.118).rotateX(-0.1).translate(0, 0.128, 0.006), k.plate);
  f.add('head', new THREE.TorusGeometry(0.105, 0.0085, 6, 32).rotateX(Math.PI / 2).scale(0.94, 1.5, 1.13).rotateX(-0.1).translate(0, 0.142, 0.007), k.trim);
  f.add('head', spike([[0, 0.144, 0.126], [0, 0.215, 0.098], [0, 0.247, 0.02], [0, 0.2, -0.085]], 0.011, { tip: 0.008, sides: 5 }), k.trim);
  f.add('head', slab([[-0.008, 0.14], [0.008, 0.14], [0.0085, 0.09], [0, 0.078], [-0.0085, 0.09]], 0.01, 0.002).translate(0, 0, 0.127), k.trim);
  for (const s of [-1, 1]) f.add('head', spike(mirrored([[0.092, 0.17, 0.0], [0.145, 0.185, 0.005], [0.175, 0.23, 0.02], [0.168, 0.28, 0.035]], s), 0.024, { ridges: 7, sides: 8, seg: 22 }), { color: 0x9a8568, to: 0xf2e6cc });
  fur(f, 0x4a3524, 0x9a7850, 1.18, 0.75);
  return {
    f, cloths: [
      { bone: 'upperChest', at: [0, 0.07, -0.03], spec: { width: 0.5, hem: 0.72, length: 0.72, arc: 1.1, depth: 0.14, flare: 0.16, seed: 41, cols: 30, from: 0x2e5a4a, to: 0x17332b } },
      { bone: 'hips', at: [0, 0.03, 0], spec: { width: 0.24, hem: 0.3, length: 0.4, arc: 0.5, depth: 0.165, flare: 0.04, seed: 44, face: 1, cols: 12, from: 0x2e5a4a, to: 0x17332b } },
      { bone: 'hips', at: [0, 0.04, 0], spec: { width: 0.36, hem: 0.5, length: 0.4, arc: 1.3, depth: 0.155, flare: 0.08, seed: 47, cols: 22, from: 0x4a3524, to: 0x2c1f16 } },
    ],
  };
}

const SCALE: Record<HeavyId, number> = { halvar: 1.08, durgan: 1 };

/** Puts the body, clothes and armour of a hero on the avatar. Dress before its animations are made. */
export function dressHeavy(vrm: VRM, id: HeavyId): ElfCostume {
  const look = LOOKS[id];
  const human = HUMAN[id];
  const restoreBody = takeOverBody(vrm, id === 'durgan' ? DWARF : FRAME);
  const size = vrm.scene.scale.clone();
  vrm.scene.scale.multiplyScalar(SCALE[id]);
  const { f, cloths } = id === 'halvar' ? buildHalvar(look) : buildDurgan(look);
  const rim = new THREE.Color(look.embers).multiplyScalar(0.16);
  const solid = armourMaterial(rim, { roughness: 0.55, metalness: 0.15 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const added = f.attach(vrm, solid, glow);
  const cloth: Cloth[] = [];
  for (const c of cloths) {
    const node = vrm.humanoid.getNormalizedBoneNode(c.bone);
    if (!node) continue;
    const piece = new Cloth(rim, c.spec);
    piece.mesh.position.set(-c.at[0], c.at[1], -c.at[2]);
    node.add(piece.mesh);
    cloth.push(piece);
    added.push(piece.mesh);
  }

  // Moving parts of the face: a mouth that opens and lids that close.
  const head = vrm.humanoid.getNormalizedBoneNode('head')!;
  const part = (geo: THREE.BufferGeometry, color: number, at: V3) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    mesh.position.set(-at[0], at[1], -at[2]);
    head.add(mesh);
    added.push(mesh);
    return mesh;
  };
  const mouth = part(new THREE.SphereGeometry(1, 14, 10), 0x3a1210, [0, 0.034, 0.101]);
  const lids = [-1, 1].map((s) => part(new THREE.SphereGeometry(1, 14, 10), human.skin, [s * 0.028, 0.0945, 0.0945]));
  const face = (open: number, shut: number) => {
    mouth.scale.set(0.019 - open * 0.004, 0.002 + open * 0.013, 0.008);
    for (const lid of lids) {
      lid.visible = shut > 0.05;
      lid.scale.set(0.0158, 0.0095 * Math.max(0.05, shut), 0.0125);
      lid.position.y = 0.0945 + 0.0085 * (1 - shut);
    }
  };

  let time = 0, blink = 2.4, open = 0, shut = 0;
  const now = new THREE.Vector3(), before = new THREE.Vector3(Infinity);
  const pull = new THREE.Vector3(), drag = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const costume: ElfCostume = {
    express(mouthOpen, eyesShut) { open = mouthOpen; shut = eyesShut; },
    update(dt) {
      time += dt;
      vrm.scene.getWorldPosition(now);
      const moved = before.x === Infinity ? 0 : now.distanceTo(before);
      // Ignore teleports and respawns, otherwise the cape would snap straight out.
      pull.set(0, 0, 0);
      if (dt > 0 && moved > 0 && moved < 1) pull.subVectors(before, now).divideScalar(dt).setY(0).multiplyScalar(0.085).clampLength(0, 0.55);
      before.copy(now);
      drag.lerp(pull, Math.min(1, dt * 6));
      for (const piece of cloth) {
        piece.mesh.parent!.getWorldQuaternion(turn).invert();
        piece.update(time, pull.copy(drag).applyQuaternion(turn));
      }
      blink -= dt;
      const wink = blink < 0.16 ? Math.max(0, 1 - Math.abs(blink - 0.08) / 0.08) : 0;
      if (blink <= 0) blink = 3.6 + Math.sin(time * 7.3) * 1.5;
      face(open, Math.max(shut, wink));
    },
    dispose() {
      for (const object of added) {
        object.removeFromParent();
        (object as THREE.Mesh).geometry.dispose();
      }
      [solid, glow, mouth.material, ...lids.map((lid) => lid.material), ...cloth.map((piece) => piece.mesh.material)].forEach((m) => m.dispose());
      vrm.scene.scale.copy(size);
      restoreBody();
    },
  };
  costume.update(0);
  return costume;
}

// ---------------------------------------------------------------------------
// Weapons. The grip is at the origin and the head is up along +Y.
// ---------------------------------------------------------------------------

function hammer(add: Add): void {
  const steel = { color: 0x8794a8 }, gold = { color: 0xd9b25e }, rune = { color: 0x7fd4ff, glow: 1.8 };
  add(spike([[0, -0.2, 0], [0, 0.42, 0]], 0.0185, { tip: 0.0185, sides: 8, seg: 4 }), { color: 0x4a2c1a });
  for (let i = 0; i < 7; i++) add(new THREE.TorusGeometry(0.0195, 0.0035, 5, 12).rotateX(Math.PI / 2 + 0.25).translate(0, -0.14 + i * 0.045, 0), { color: 0x7a5232 });
  for (const y of [-0.2, 0.36]) add(gem(0.034, [1, 0.8, 1], [0, y, 0]), gold);
  // Block with bevelled faces, a gold band round the middle and runes on the sides
  add(slab([[-0.17, 0.42], [-0.19, 0.45], [-0.19, 0.6], [-0.17, 0.63], [0.17, 0.63], [0.19, 0.6], [0.19, 0.45], [0.17, 0.42]], 0.2, 0.016), steel);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.028, 0.235, 0.215).translate(s * 0.135, 0.525, 0), gold);
    add(new THREE.BoxGeometry(0.02, 0.17, 0.15).translate(s * 0.2, 0.525, 0), { color: 0xaab6c6 });
    add(spike([[-0.06, 0.48, s * 0.103], [-0.03, 0.57, s * 0.103], [0.0, 0.5, s * 0.103], [0.03, 0.57, s * 0.103], [0.06, 0.48, s * 0.103]], 0.0065, { tip: 0.0065, sides: 4, seg: 20 }), rune);
  }
  add(gem(0.032, [1, 1.3, 1], [0, 0.65, 0]), gold);
}

function axeHead(add: Add, y: number, size: number, both: boolean): void {
  const half: [number, number][] = [[0.02, -0.05], [0.09, -0.07], [0.17, -0.17], [0.235, -0.1], [0.255, 0], [0.235, 0.1], [0.17, 0.17], [0.09, 0.07], [0.02, 0.05]];
  for (const s of both ? [-1, 1] : [1]) {
    const outline = half.map(([x, h]): [number, number] => [x * s * size, y + h * size]);
    add(slab(s > 0 ? outline : outline.reverse(), 0.036 * size, 0.012 * size), { color: 0x8c8a88 });
    const edge = half.slice(2, 7).map(([x, h]): V3 => [x * s * size * 1.005, y + h * size, 0]);
    add(spike(edge, 0.009 * size, { tip: 0.009 * size, sides: 4, seg: 16 }), { color: 0xe8ecf0 });
    for (const z of [-1, 1]) add(spike([[0.05, 0.03], [0.1, 0], [0.15, 0.06], [0.19, 0], [0.15, -0.06], [0.1, 0]].map(([x, h]): V3 => [x * s * size, y + h * size, z * 0.021 * size]), 0.0052 * size, { tip: 0.003 * size, sides: 4, seg: 22 }), { color: 0xffa040, glow: 1.7 });
  }
}

function greatAxe(add: Add): void {
  const gold = { color: 0xc98a3c };
  add(spike([[0, -0.34, 0], [0, 0.72, 0]], 0.0195, { tip: 0.0185, sides: 8, seg: 6 }), { color: 0x553420 });
  for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(0.021, 0.004, 5, 12).rotateX(Math.PI / 2 + 0.25).translate(0, -0.12 + i * 0.048, 0), { color: 0x8a5a34 });
  for (const y of [-0.34, 0.3, 0.72]) add(gem(0.036, [1, 1, 1], [0, y, 0]), gold);
  add(new THREE.CylinderGeometry(0.036, 0.036, 0.16, 8).translate(0, 0.56, 0), gold);
  axeHead(add, 0.56, 1, true);
  add(spike([[0, 0.72, 0], [0, 0.86, 0]], 0.02, { sides: 5 }), { color: 0xc4c8cc });
}

function hatchet(add: Add): void {
  add(spike([[0, -0.2, 0], [0, 0.24, 0]], 0.015, { tip: 0.014, sides: 7, seg: 4 }), { color: 0x553420 });
  add(gem(0.024, [1, 1, 1], [0, -0.2, 0]), { color: 0xc98a3c });
  axeHead(add, 0.18, 0.72, false);
}

const made = new Map<string, THREE.Group>();
/** A copy of a weapon. All copies share shapes and materials, so effects must not free them. */
export function heavyWeapon(kind: 'hammer' | 'axe' | 'hatchet'): THREE.Group {
  let template = made.get(kind);
  if (!template) {
    const rim = new THREE.Color(kind === 'hammer' ? 0x3a6a9a : 0x7a4a20).multiplyScalar(0.7);
    template = Forge.weapon(kind === 'hammer' ? hammer : kind === 'axe' ? greatAxe : hatchet,
      armourMaterial(rim, { roughness: 0.38, metalness: 0.3 }), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    template.traverse((o) => { o.userData.shared = true; });
    made.set(kind, template);
  }
  return template.clone();
}
