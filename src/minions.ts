import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { armourMaterial, Finish, gem, loft, paint, panel, PanelSpec, panelTrim, slab, spike, V3 } from './armor';

// ---------------------------------------------------------------------------
// Gate Warden
// ---------------------------------------------------------------------------

/**
 * The rig is about five units tall and stands in its rest pose facing +Z, with
 * its left on +X. All shapes below are authored in that space.
 */
const WARDEN_SCALE = 0.56;

export type WardenKind = 'gate' | 'infernal';
const LOOKS = {
  gate: {
    STEEL: { color: 0x4f6878 }, DARK: { color: 0x222b38 }, MAIL: { color: 0x1c222c }, BRASS: { color: 0xbd8740 },
    CLOTH: { color: 0x8c2028, to: 0x3f0d18 }, GLOW: { color: 0xff9526, glow: 1.9 },
    HORN: { color: 0x8d6a3a, to: 0xf3e2b8 }, SPUR: { color: 0x9b7440, to: 0xf3e2b8 }, PLUME: { color: 0xc23a36, to: 0x5c1420 },
  },
  // Scorched iron with fire behind every seam, and a burning mane
  infernal: {
    STEEL: { color: 0x4a3a3c }, DARK: { color: 0x241a1d }, MAIL: { color: 0x160f12 }, BRASS: { color: 0x8a3f22 },
    CLOTH: { color: 0x2a1216, to: 0xb03412 }, GLOW: { color: 0xff5216, glow: 2.3 },
    HORN: { color: 0x2a1c1c, to: 0xff6a20 }, SPUR: { color: 0x2e2020, to: 0xe85a1e }, PLUME: { color: 0xff8a24, to: 0xa81804, glow: 1.7 },
  },
} satisfies Record<WardenKind, Record<string, Finish>>;

/** Shapes grouped by the bone that carries them. */
class Suit {
  readonly parts: { bone: string; geo: THREE.BufferGeometry; glow: boolean }[] = [];

  constructor(private readonly border: Finish) {}

  add(bone: string, geo: THREE.BufferGeometry, finish: Finish): void {
    // The rig's neck is long for a brute: settle the helm down between the shoulders.
    if (bone === 'Head') geo.translate(0, -0.3, 0.04);
    this.parts.push({ bone, geo: paint(geo, finish.color, finish.to, finish.glow ?? 1), glow: !!finish.glow });
  }

  plate(bone: string, spec: PanelSpec, finish: Finish, trim: Finish | null = this.border, radius = 0.022): void {
    this.add(bone, panel(spec), finish);
    if (trim) this.add(bone, panelTrim(spec, radius), trim);
  }

  /** Runs `build` for the left side, then mirrors everything it added to the right. */
  both(build: (side: Suit) => void): void {
    const left = new Suit(this.border);
    build(left);
    for (const { bone, geo, glow } of left.parts) {
      const right = geo.clone().scale(-1, 1, 1);
      for (const attr of Object.values(right.attributes) as THREE.BufferAttribute[]) {
        // Mirroring flips the winding, so swap two corners of every triangle.
        for (let i = 0; i < attr.count; i += 3) for (let k = 0; k < attr.itemSize; k++) {
          const a = attr.getComponent(i + 1, k);
          attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
          attr.setComponent(i + 2, k, a);
        }
      }
      this.parts.push({ bone: `${bone}L`, geo, glow }, { bone: `${bone}R`, geo: right, glow });
    }
  }
}

const ball = (at: V3, size: V3) => new THREE.SphereGeometry(1, 18, 12).scale(...size).translate(...at);

function forgeWarden(kind: WardenKind): Suit {
  const { STEEL, DARK, MAIL, BRASS, CLOTH, GLOW, HORN, SPUR, PLUME }: Record<string, Finish> = LOOKS[kind];
  const s = new Suit(BRASS);

  // Body: mail underneath, barrel-chested plate on top
  s.add('Hips', loft([[1.5, 0.42, 0.34], [1.75, 0.62, 0.46], [2.15, 0.62, 0.44]], 18), MAIL);
  s.add('Abdomen', loft([[2.05, 0.6, 0.43], [2.4, 0.6, 0.45], [2.95, 0.7, 0.48]], 18), MAIL);
  for (let i = 0; i < 3; i++) {
    s.plate('Abdomen', { wrap: 92, top: 2.92 - i * 0.25, bottom: 2.6 - i * 0.25, r0: [0.7 - i * 0.02, 0.5], r1: [0.74 - i * 0.02, 0.57], point: 0.08 }, i % 2 ? STEEL : DARK);
  }
  s.add('Torso', loft([[2.72, 0.66, 0.46], [2.95, 0.84, 0.6], [3.3, 0.94, 0.66], [3.65, 0.8, 0.54], [3.85, 0.45, 0.36]], 24), STEEL);
  // Keel and collar lines give the breastplate a shape to catch the light
  s.add('Torso', spike([[0, 3.72, 0.46], [0, 3.35, 0.69], [0, 2.95, 0.64], [0, 2.75, 0.5]], 0.05, { tip: 0.03, sides: 5 }), BRASS);
  s.add('Torso', spike([[-0.84, 3.6, 0.2], [-0.5, 3.45, 0.57], [0, 3.28, 0.7], [0.5, 3.45, 0.57], [0.84, 3.6, 0.2]], 0.04, { tip: 0.04, sides: 5, seg: 26 }), BRASS);
  s.plate('Torso', { wrap: 178, top: 2.86, bottom: 2.7, r0: [0.82, 0.58], r1: [0.78, 0.55] }, DARK, BRASS, 0.026);
  // Burning core in the chest
  s.add('Torso', new THREE.TorusGeometry(0.17, 0.045, 8, 24).translate(0, 3.28, 0.7), BRASS);
  s.add('Torso', gem(0.14, [1, 1, 0.5], [0, 3.28, 0.7]), GLOW);
  for (const side of [-1, 1]) for (const y of [3.08, 3.0]) {
    s.add('Torso', spike([[side * 0.2, y, 0.645], [side * 0.5, y + 0.09, 0.53]], 0.016, { tip: 0.006, sides: 4, seg: 5 }), GLOW);
  }
  s.plate('Torso', { wrap: 179, top: 3.98, bottom: 3.68, r0: [0.46, 0.46], r1: [0.66, 0.52], point: 0.04 }, DARK, BRASS, 0.03);

  // Great helm: horned, with a burning eye slit
  s.add('Neck', loft([[3.7, 0.3, 0.3], [3.95, 0.26, 0.28]], 14), MAIL);
  s.add('Head', loft([[4.02, 0.27, 0.3], [4.2, 0.35, 0.39], [4.55, 0.38, 0.42], [4.82, 0.31, 0.35], [4.96, 0.13, 0.15], [4.99, 0.01, 0.01]], 22), STEEL);
  s.add('Head', slab([[-0.3, -0.075], [0.3, -0.075], [0.34, 0.085], [0, 0.03], [-0.34, 0.085]], 0.1).translate(0, 4.53, 0.4), { color: 0x05070b });
  for (const side of [-1, 1]) {
    s.add('Head', spike([[side * 0.05, 4.505, 0.46], [side * 0.15, 4.53, 0.445], [side * 0.27, 4.59, 0.38]], 0.034, { tip: 0.008, sides: 6, seg: 8, flat: 0.7 }), GLOW);
    // Horns
    s.add('Head', spike([[side * 0.32, 4.66, 0.04], [side * 0.6, 4.7, 0.06], [side * 0.82, 4.94, 0.12], [side * 0.8, 5.3, 0.22]], 0.12, { ridges: 7, seg: 22, sides: 8 }), HORN);
    s.add('Head', new THREE.TorusGeometry(0.13, 0.035, 6, 14).rotateY(Math.PI / 2).translate(side * 0.38, 4.67, 0.04), BRASS);
    // Breathing slits
    for (let i = 0; i < 3; i++) s.add('Head', spike([[side * (0.1 + i * 0.07), 4.36, 0.458 - i * 0.03], [side * (0.09 + i * 0.06), 4.29, 0.45 - i * 0.03]], 0.014, { tip: 0.01, sides: 4, seg: 3 }), { color: 0x05070b });
  }
  s.plate('Head', { wrap: 64, top: 4.46, bottom: 4.06, r0: [0.395, 0.44], r1: [0.3, 0.37], point: 0.12 }, DARK);
  s.add('Head', spike([[-0.4, 4.71, 0.1], [-0.22, 4.64, 0.4], [0, 4.58, 0.48], [0.22, 4.64, 0.4], [0.4, 4.71, 0.1]], 0.045, { tip: 0.045, sides: 5, seg: 20 }), BRASS);
  s.add('Head', spike([[0, 4.56, 0.47], [0, 4.8, 0.37], [0, 5.02, 0.06], [0, 4.85, -0.33], [0, 4.5, -0.43]], 0.06, { tip: 0.05, sides: 6, seg: 20 }), BRASS);
  // Plume
  for (let i = 0; i < 9; i++) {
    const n = Math.sin(i * 5.3);
    const back = i / 8;
    s.add('Head', spike([
      [0, 5.0 - back * 0.08, 0.08 - back * 0.3],
      [n * 0.05, 5.34 - back * 0.14, -0.06 - back * 0.4],
      [n * 0.1, 5.22 - back * 0.3, -0.5 - back * 0.4],
      [n * 0.16, 4.75 - back * 0.5, -0.74 - back * 0.22],
    ], 0.1, { sides: 5, seg: 14, flat: 0.5, bud: true }), PLUME);
  }

  // Belt, hip plates and tabard
  s.plate('Hips', { wrap: 179, top: 2.2, bottom: 2.0, r0: [0.66, 0.48], r1: [0.69, 0.51] }, DARK, BRASS, 0.028);
  s.plate('Hips', { wrap: 24, top: 2.06, bottom: 0.98, r0: [0.72, 0.53], r1: [0.8, 0.68], point: 0.14 }, CLOTH, BRASS, 0.018);
  s.plate('Hips', { face: 180, wrap: 30, top: 2.06, bottom: 0.95, r0: [0.72, 0.51], r1: [0.8, 0.7], point: 0.12 }, CLOTH, BRASS, 0.018);
  s.add('Hips', slab([[0, -0.17], [0.16, 0], [0, 0.17], [-0.16, 0]], 0.1).translate(0, 2.08, 0.55), BRASS);
  s.add('Hips', gem(0.075, [1, 1, 0.6], [0, 2.08, 0.61]), GLOW);
  for (const face of [58, -58, 118, -118]) {
    s.plate('Hips', { face, wrap: 26, top: 2.05, bottom: 1.68, r0: [0.71, 0.53], r1: [0.84, 0.66], point: 0.06 }, STEEL);
    s.plate('Hips', { face, wrap: 25, top: 1.74, bottom: 1.42, r0: [0.78, 0.6], r1: [0.89, 0.71], point: 0.08 }, DARK);
  }

  s.both((l) => {
    // Pauldrons: a dome over three overlapping bands
    const shoulder: [number, number] = [0.72, -0.12];
    l.add('UpperArm', ball([0.74, 3.66, -0.12], [0.4, 0.36, 0.42]), STEEL);
    l.add('UpperArm', spike([[0.42, 3.94, -0.12], [0.74, 4.05, -0.12], [1.06, 3.86, -0.12]], 0.045, { tip: 0.03, sides: 5 }), BRASS);
    for (let i = 0; i < 3; i++) {
      l.plate('UpperArm', { face: 90, wrap: 112 - i * 8, top: 3.64 - i * 0.2, bottom: 3.36 - i * 0.21, r0: [0.42 - i * 0.03, 0.43 - i * 0.03], r1: [0.49 - i * 0.04, 0.49 - i * 0.04], point: 0.06, center: shoulder }, i % 2 ? STEEL : DARK, BRASS, 0.026);
    }
    for (const [x, y, len] of [[0.6, 3.96, 0.34], [0.86, 3.92, 0.42], [1.05, 3.72, 0.34]]) {
      const out = (x - 0.5) * 0.9;
      l.add('UpperArm', spike([[x, y, -0.12], [x + out * len, y + len, -0.14]], 0.07, { sides: 6, seg: 6 }), SPUR);
    }
    l.add('UpperArm', loft([[2.62, 0.2, 0.21, 0.8, -0.2], [3.1, 0.25, 0.26, 0.74, -0.16], [3.6, 0.28, 0.29, 0.68, -0.12]], 14), MAIL);

    // Elbow, flared gauntlet and fist
    l.add('LowerArm', ball([0.8, 2.7, -0.2], [0.25, 0.23, 0.26]), STEEL);
    l.add('LowerArm', spike([[0.98, 2.72, -0.22], [1.28, 2.84, -0.3]], 0.09, { sides: 6, seg: 6 }), SPUR);
    l.add('LowerArm', loft([[1.62, 0.2, 0.21, 0.95, -0.21], [1.9, 0.23, 0.24, 0.91, -0.21], [2.3, 0.29, 0.3, 0.85, -0.21], [2.56, 0.34, 0.35, 0.82, -0.2]], 16), DARK);
    l.plate('LowerArm', { face: 60, wrap: 84, top: 2.56, bottom: 1.74, r0: [0.4, 0.41], r1: [0.29, 0.3], peak: 0.12, point: 0.06, center: [0.87, -0.21] }, STEEL, BRASS, 0.026);
    l.add('LowerArm', spike([[1.16, 2.42, 0.08], [1.12, 1.9, 0.03]], 0.024, { tip: 0.008, sides: 4, seg: 5 }), GLOW);
    l.add('Palm', ball([0.95, 1.42, -0.2], [0.17, 0.24, 0.22]), MAIL);
    for (let i = 0; i < 4; i++) {
      const y = 1.56 - i * 0.105;
      l.add('Palm', spike([[1.12, y, -0.26], [1.15, y - 0.01, -0.04], [0.99, y - 0.01, 0.07], [0.84, y, 0.0]], 0.066, { tip: 0.05, sides: 6, seg: 10 }), i % 2 ? DARK : STEEL);
    }
    l.add('Palm', spike([[0.86, 1.62, -0.24], [0.76, 1.6, -0.06], [0.82, 1.6, 0.08]], 0.07, { tip: 0.045, sides: 6, seg: 8 }), STEEL);

    // Legs
    const thigh: [number, number] = [0.53, -0.02];
    l.add('UpperLeg', loft([[0.78, 0.25, 0.27, 0.53, 0.05], [1.2, 0.31, 0.33, 0.53, 0.0], [1.75, 0.36, 0.38, 0.48, -0.04]], 16), MAIL);
    l.plate('UpperLeg', { face: 20, wrap: 88, top: 1.62, bottom: 0.96, r0: [0.37, 0.39], r1: [0.32, 0.35], bulge: 0.03, point: 0.06, center: thigh }, DARK);
    l.add('LowerLeg', ball([0.53, 0.84, 0.16], [0.25, 0.24, 0.25]), STEEL);
    l.add('LowerLeg', spike([[0.53, 0.86, 0.36], [0.53, 1.0, 0.54]], 0.085, { sides: 6, seg: 6 }), SPUR);
    l.add('LowerLeg', loft([[0.12, 0.22, 0.24, 0.53, -0.08], [0.4, 0.27, 0.3, 0.53, -0.02], [0.7, 0.3, 0.31, 0.53, 0.05]], 16), DARK);
    l.plate('LowerLeg', { wrap: 78, top: 0.72, bottom: 0.16, r0: [0.32, 0.36], r1: [0.25, 0.29], bulge: 0.03, peak: 0.06, point: 0.04, center: [0.53, 0] }, STEEL, BRASS, 0.026);
    // Sabatons with overlapping toe plates
    l.add('Foot', ball([0.53, 0.1, 0.02], [0.25, 0.15, 0.3]), DARK);
    for (let i = 0; i < 4; i++) {
      l.add('Foot', ball([0.53, 0.1 - i * 0.012, 0.1 + i * 0.115], [0.265 - i * 0.02, 0.16 - i * 0.024, 0.14]), i % 2 ? DARK : STEEL);
    }
    l.add('Foot', spike([[0.53, 0.08, 0.5], [0.53, 0.13, 0.74]], 0.075, { sides: 6, seg: 5 }), BRASS);
  });

  // War hammer, gripped in the right fist. The thumb side points along +Z in the rest pose.
  const [hx, hy] = [-0.96, 1.43];
  const along = (from: number, to: number, radius: number, finish: Finish, sides = 8) =>
    s.add('PalmR', new THREE.CylinderGeometry(radius, radius, to - from, sides).rotateX(Math.PI / 2).translate(hx, hy, (from + to) / 2), finish);
  along(-0.95, 2.35, 0.062, { color: 0x4a3020 });
  for (const z of [-0.95, -0.35, 0.35, 1.2]) along(z, z + 0.09, 0.09, BRASS);
  s.add('PalmR', spike([[hx, hy, -0.9], [hx, hy, -1.22]], 0.085, { sides: 6, seg: 5 }), BRASS);
  const head = (geo: THREE.BufferGeometry, finish: Finish) => s.add('PalmR', geo.translate(hx, hy, 2.05), finish);
  head(new THREE.BoxGeometry(0.46, 0.62, 0.46), DARK);
  for (const side of [-1, 1]) {
    // Striking faces point up and down the swing
    head(new THREE.CylinderGeometry(0.27, 0.36, 0.3, 8).rotateX(side < 0 ? Math.PI : 0).translate(0, side * 0.42, 0), STEEL);
    head(new THREE.CylinderGeometry(0.4, 0.4, 0.16, 8).translate(0, side * 0.62, 0), STEEL);
    head(new THREE.TorusGeometry(0.4, 0.035, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8).translate(0, side * 0.55, 0), BRASS);
    head(gem(0.13, [0.35, 1.4, 1], [side * 0.235, 0, 0]), GLOW);
  }
  head(spike([[0, 0, 0.2], [0, 0, 0.62]], 0.13, { sides: 6, seg: 6 }), BRASS);
  if (kind === 'infernal') {
    for (const side of [-1, 1]) {
      // A second pair of horns sweeps down around the jaw
      s.add('Head', spike([[side * 0.34, 4.5, -0.06], [side * 0.66, 4.36, -0.02], [side * 0.74, 4.06, 0.22], [side * 0.52, 3.94, 0.5]], 0.1, { ridges: 7, seg: 20, sides: 8 }), HORN);
      // Seams of fire across the breastplate and over the shoulders
      s.add('Torso', spike([[side * 0.16, 3.5, 0.64], [side * 0.34, 3.42, 0.62], [side * 0.42, 3.22, 0.62], [side * 0.66, 3.12, 0.5]], 0.024, { tip: 0.008, sides: 4, seg: 12 }), GLOW);
      // Spines down the back
      for (let i = 0; i < 3; i++) s.add('Torso', spike([[side * 0.28, 3.7 - i * 0.32, -0.5], [side * 0.46, 3.95 - i * 0.32, -0.95]], 0.1, { sides: 6, seg: 6 }), SPUR);
    }
    s.both((l) => {
      l.add('UpperArm', spike([[0.5, 3.86, 0.22], [0.78, 3.82, 0.29], [0.96, 3.66, 0.22], [1.1, 3.5, 0.06]], 0.026, { tip: 0.01, sides: 4, seg: 12 }), GLOW);
      l.add('LowerLeg', spike([[0.46, 0.64, 0.38], [0.56, 0.46, 0.36], [0.5, 0.26, 0.31]], 0.02, { tip: 0.008, sides: 4, seg: 8 }), GLOW);
    });
  }
  return s;
}

interface WardenModel { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry }
/** Built once, then shared by every warden of its kind. */
const wardenModels: Partial<Record<WardenKind, WardenModel & { materials: { solid: THREE.Material; glow: THREE.Material } }>> = {};

/** Turn the suit into two skinned geometries in which every shape follows a single bone. */
function skinWarden(root: THREE.Object3D, body: THREE.SkinnedMesh, kind: WardenKind): WardenModel {
  root.updateMatrixWorld(true);
  const { bones, boneInverses } = body.skeleton;
  const lists = { solid: [] as THREE.BufferGeometry[], glow: [] as THREE.BufferGeometry[] };
  for (const { bone, geo, glow } of forgeWarden(kind).parts) {
    const index = bones.findIndex((b) => b.name === bone);
    if (index < 0) continue;
    // Rest pose -> the space the skeleton was bound in.
    geo.applyMatrix4(boneInverses[index].clone().invert().multiply(bones[index].matrixWorld.clone().invert()));
    const count = geo.attributes.position.count;
    const ids = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { ids[i * 4] = index; weights[i * 4] = 1; }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    lists[glow ? 'glow' : 'solid'].push(geo);
  }
  return { solid: mergeGeometries(lists.solid), glow: mergeGeometries(lists.glow) };
}

/** The knight rig from the animation pack, wearing a forged suit instead of its own mesh. */
export function buildWarden(source: THREE.Object3D, kind: WardenKind = 'gate'): THREE.Object3D {
  const knight = SkeletonUtils.clone(source);
  const meshes: THREE.SkinnedMesh[] = [];
  knight.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  const body = meshes[0];
  if (body) {
    const model = (wardenModels[kind] ??= {
      ...skinWarden(knight, body, kind),
      materials: {
        solid: armourMaterial(new THREE.Color(kind === 'gate' ? 0x6fa8d8 : 0xff6a2a).multiplyScalar(0.5), { roughness: 0.5, metalness: 0.3 }),
        glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      },
    });
    for (const part of ['solid', 'glow'] as const) {
      const mesh = new THREE.SkinnedMesh(model[part], model.materials[part]);
      mesh.name = `Warden_${part}`;
      mesh.castShadow = mesh.receiveShadow = part === 'solid';
      body.parent!.add(mesh);
      mesh.position.copy(body.position);
      mesh.quaternion.copy(body.quaternion);
      mesh.scale.copy(body.scale);
      mesh.bind(body.skeleton, body.bindMatrix);
    }
    for (const mesh of meshes) mesh.removeFromParent();
  }
  knight.scale.setScalar(WARDEN_SCALE);
  return knight;
}

// ---------------------------------------------------------------------------
// Hydro Slime
// ---------------------------------------------------------------------------

/** Silhouette from the ground up: [height, radius]. A plump drop with a soft tip. */
const DROP: [number, number][] = [
  [0.0, 0.0], [0.0, 0.5], [0.03, 0.74], [0.14, 0.87], [0.34, 0.92], [0.56, 0.88], [0.76, 0.75], [0.93, 0.55], [1.06, 0.34], [1.18, 0.18], [1.3, 0.09], [1.38, 0.0],
];
const dropCurve = new THREE.SplineCurve(DROP.map(([y, r]) => new THREE.Vector2(r, y)));
/** The tip leans back. */
const lean = (y: number) => -Math.pow(Math.max(0, y - 0.95), 1.6) * 0.75;

/** Place an object on the skin, `yaw` radians from the front, facing outward. */
function stick(object: THREE.Object3D, yaw: number, y: number, lift = 0): THREE.Object3D {
  const points = dropCurve.getPoints(80);
  const i = Math.max(1, points.findIndex((p, n) => n > 8 && p.y >= y));
  const r = points[i].x;
  const slope = Math.atan2(points[i - 1].x - points[i + 1].x, points[i + 1].y - points[i - 1].y);
  const normal = new THREE.Vector3(Math.sin(yaw) * Math.cos(slope), Math.sin(slope), Math.cos(yaw) * Math.cos(slope));
  object.position.set(Math.sin(yaw) * r, y, Math.cos(yaw) * r + lean(y)).addScaledVector(normal, lift);
  object.lookAt(object.position.clone().add(normal));
  return object;
}

export type SlimeKind = 'hydro' | 'magma';

function slimeMaterial(kind: SlimeKind): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: kind === 'hydro',
    uniforms: { uTime: { value: 0 }, uFlash: { value: 0 } },
    vertexShader: `
      uniform float uTime;
      varying vec3 vN, vV, vP, vUp;
      void main() {
        vec3 p = position;
        float w = smoothstep(0.1, 1.3, p.y);
        p.x += sin(uTime * 5.0 + p.y * 3.0) * 0.07 * w * w;
        p.z += cos(uTime * 4.1 + p.y * 3.0) * 0.05 * w * w;
        vP = position;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vUp = normalize((viewMatrix * vec4(0.3, 1.0, -0.12, 0.0)).xyz);
        vV = normalize(-view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: kind === 'magma' ? MAGMA : `
      uniform float uTime, uFlash;
      varying vec3 vN, vV, vP, vUp;
      void main() {
        vec3 n = normalize(vN), v = normalize(vV);
        float h = clamp(vP.y / 1.25, 0.0, 1.0);
        float edge = 1.0 - max(dot(n, v), 0.0);
        float light = 0.5 + 0.5 * dot(n, vUp);
        // Deep water below, bright water above
        vec3 col = mix(vec3(0.008, 0.07, 0.38), vec3(0.025, 0.33, 0.86), smoothstep(0.0, 0.75, h));
        col = mix(col, vec3(0.12, 0.62, 1.0), smoothstep(0.65, 1.05, h));
        col *= 0.55 + 0.65 * light;
        // Light gathers on the side away from the sun, as it does in jelly
        col += vec3(0.02, 0.32, 0.5) * pow(1.0 - light, 2.0) * (1.0 - edge);
        // Drifting caustics
        vec3 q = vP * 6.0;
        float web = sin(q.x + sin(q.y * 1.3 + uTime)) * sin(q.z + sin(q.x * 1.1 - uTime * 0.8)) * sin(q.y * 1.2 - uTime * 0.6);
        col += vec3(0.1, 0.4, 0.5) * smoothstep(0.35, 0.8, abs(web)) * 0.35;
        // Bubbles rise inside
        for (int i = 0; i < 7; i++) {
          float k = float(i);
          float a = k * 2.4 + 0.6;
          float y = fract(k * 0.37 + uTime * (0.07 + 0.012 * k));
          vec3 c = vec3(sin(a) * 0.82 * sqrt(1.0 - y * 0.8), y * 1.0 + 0.06, cos(a) * 0.82 * sqrt(1.0 - y * 0.8));
          float size = 0.035 + 0.02 * fract(k * 0.61);
          float d = distance(vP, c) / size;
          col += vec3(0.4, 0.75, 0.9) * (smoothstep(1.9, 1.5, d) - 0.75 * smoothstep(1.5, 1.1, d)) * sin(y * 3.14);
        }
        col = mix(col, vec3(0.35, 0.85, 1.0), pow(edge, 3.4) * 0.85);
        // Wet highlights: a broad window and a sharp glint
        float s = max(dot(reflect(-vUp, n), v), 0.0);
        col += vec3(1.0) * (smoothstep(0.93, 0.95, s) * 0.5 + smoothstep(0.984, 0.992, s) * 0.5);
        col = mix(col, vec3(1.6, 1.75, 1.9), uFlash);
        gl_FragColor = vec4(col, 0.93);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Molten inside, with a crust of cooling rock over the top and back. The face stays clear of it. */
const MAGMA = `
  uniform float uTime, uFlash;
  varying vec3 vN, vV, vP, vUp;
  vec3 h3(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  void main() {
    vec3 n = normalize(vN), v = normalize(vV);
    float h = clamp(vP.y / 1.25, 0.0, 1.0);
    float edge = 1.0 - max(dot(n, v), 0.0);
    float light = 0.5 + 0.5 * dot(n, vUp);
    // Distance to the nearest border between plates
    vec3 q = vP * 3.1, cell = floor(q);
    float d1 = 9.0, d2 = 9.0;
    vec3 id = vec3(0.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = cell + vec3(float(x), float(y), float(z));
      vec3 r = h3(o);
      float d = distance(q, o + r);
      if (d < d1) { d2 = d1; d1 = d; id = r; } else if (d < d2) d2 = d;
    }
    float seam = d2 - d1;
    float flow = sin(vP.x * 5.0 + sin(vP.y * 6.0 - uTime * 0.9)) * sin(vP.z * 5.0 + uTime * 0.7);
    vec3 fire = mix(vec3(0.5, 0.025, 0.004), vec3(0.95, 0.15, 0.012), smoothstep(0.0, 0.8, h + flow * 0.18));
    fire = mix(fire, vec3(1.15, 0.36, 0.04), smoothstep(0.35, 0.95, flow) * 0.6) * (0.8 + 0.3 * light);
    float face = 1.0 - smoothstep(0.5, 0.72, length(vec2(vP.x * 0.85, (vP.y - 0.56) * 1.15))) ;
    face *= step(0.0, vP.z);
    float cover = smoothstep(0.02, 0.2, (vP.y - 0.5) * 0.55 - vP.z * 0.42 + id.x * 0.35 - face * 1.4 + 0.02);
    vec3 rock = vec3(0.075, 0.05, 0.052) * (0.6 + 0.9 * id.y) * (0.5 + light);
    float crust = cover * smoothstep(0.07, 0.16, seam);
    vec3 col = mix(fire, rock, crust);
    col += vec3(1.2, 0.25, 0.02) * cover * (1.0 - smoothstep(0.0, 0.13, seam)) * (0.75 + 0.25 * sin(uTime * 3.0));
    col = mix(col, vec3(1.2, 0.3, 0.03), pow(edge, 3.0) * (1.0 - 0.6 * crust));
    col = mix(col, vec3(1.9, 1.7, 1.4), uFlash);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const slimeParts: Partial<Record<SlimeKind, ReturnType<typeof buildSlimeParts>>> = {};

/** Geometry and plain materials shared by every slime. */
function buildSlimeParts(kind: SlimeKind) {
  const magma = kind === 'magma';
  const body = new THREE.LatheGeometry(dropCurve.getPoints(40), 36);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + lean(pos.getY(i)));
  body.computeVertexNormals();
  // The first and last columns meet at the front: share their normals so no seam shows.
  const normals = body.attributes.normal;
  const last = pos.count - 41;
  const n = new THREE.Vector3();
  for (let i = 0; i <= 40; i++) {
    n.fromBufferAttribute(normals, i).add(new THREE.Vector3().fromBufferAttribute(normals, last + i)).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
    normals.setXYZ(last + i, n.x, n.y, n.z);
  }
  const disc = new THREE.SphereGeometry(1, 20, 14);
  // Three soft curls of water, fanned out like a fish's fin
  const fin = mergeGeometries([[0.46, 0.3, 0.1], [0.5, 0.06, 0.095], [0.4, -0.14, 0.075]].map(([x, y, radius]) =>
    spike([[-0.06, 0, 0], [x * 0.5, y * 0.35, 0.02], [x * 0.9, y, 0], [x, y + 0.14, -0.02]], radius, { sides: 10, seg: 14, flat: 0.45 })));
  const smile = spike([[-0.1, 0.035, 0], [-0.05, -0.015, 0.008], [0, 0.015, 0.012], [0.05, -0.015, 0.008], [0.1, 0.035, 0]], 0.016, { tip: 0.016, sides: 6, seg: 20 });
  const fang = new THREE.ConeGeometry(0.022, 0.055, 6).rotateX(Math.PI);
  const brow = spike([[-0.13, 0.05, 0], [0, 0.035, 0.02], [0.13, -0.03, 0.01]], 0.03, { tip: 0.02, sides: 6, seg: 8 });
  const puddle = new THREE.CircleGeometry(1.08, 36).rotateX(-Math.PI / 2);
  const basic = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  return {
    body, disc, fin, smile, fang, brow, puddle,
    horn: spike([[0.42, 0.86, 0.12], [0.62, 1.1, 0.12], [0.6, 1.36, 0.2]], 0.15, { ridges: 5, sides: 8, seg: 14 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x3a2a2a, emissive: 0x3a0e04, roughness: 0.9, side: THREE.DoubleSide }),
    ink: basic(magma ? 0x1c0604 : 0x0a1438),
    iris: basic(magma ? 0xffc021 : 0x2f7bff),
    white: basic(0xffffff),
    blush: basic(magma ? 0xffd24a : 0xff7fb2, { transparent: true, opacity: 0.6, depthWrite: false }),
    finMat: new THREE.MeshStandardMaterial({ color: magma ? 0xc8420e : 0x7fe3ff, emissive: magma ? 0xb82404 : 0x1c8fd0, emissiveIntensity: magma ? 1 : 0.55, roughness: 0.25, side: THREE.DoubleSide }),
    water: basic(magma ? 0xe03c08 : 0x6fd4ff, { transparent: true, opacity: magma ? 0.6 : 0.42, depthWrite: false }),
  };
}

export interface Slime {
  object: THREE.Group;
  material: THREE.ShaderMaterial;
  /** Opened wide by default; `update` blinks them now and then. */
  update(time: number, flash: number, angry: boolean): void;
}

export function buildSlime(kind: SlimeKind = 'hydro'): Slime {
  const p = (slimeParts[kind] ??= buildSlimeParts(kind));
  const object = new THREE.Group();
  const material = slimeMaterial(kind);
  const body = new THREE.Mesh(p.body, material);
  body.castShadow = true;
  const puddle = new THREE.Mesh(p.puddle, p.water);
  puddle.position.y = 0.035;
  object.add(puddle, body);

  const dot = (parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number) => {
    const mesh = new THREE.Mesh(p.disc, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, 0.02);
    parent.add(mesh);
  };
  const eyes: THREE.Group[] = [];
  const brows: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    dot(eye, p.ink, 0, 0, 0, 0.125, 0.17);
    dot(eye, p.iris, 0, -0.06, 0.012, 0.085, 0.085);
    dot(eye, p.white, -0.04, 0.065, 0.02, 0.045, 0.055);
    dot(eye, p.white, 0.045, -0.06, 0.024, 0.02, 0.024);
    object.add(stick(eye, side * 0.36, 0.6, 0.015));
    eyes.push(eye);

    const brow = new THREE.Mesh(p.brow, p.ink);
    brow.scale.x = -side;
    object.add(stick(brow, side * 0.36, 0.83, 0.02));
    brow.rotateZ(side * 0.3);
    brow.visible = false;
    brows.push(brow);

    const blush = new THREE.Group();
    dot(blush, p.blush, 0, 0, 0, 0.1, 0.055);
    object.add(stick(blush, side * 0.68, 0.42, 0.012));

    const fin = new THREE.Mesh(p.fin, p.finMat);
    fin.position.set(side * 0.82, 0.5, -0.1);
    fin.scale.set(side * 1.05, 1.05, 1.05);
    fin.rotation.y = side * 0.35;
    fin.castShadow = true;
    object.add(fin);
  }
  const mouth = new THREE.Group();
  mouth.add(new THREE.Mesh(p.smile, p.ink));
  for (const side of [-1, 1]) {
    const fang = new THREE.Mesh(p.fang, p.white);
    fang.position.set(side * 0.05, -0.035, 0.012);
    mouth.add(fang);
  }
  object.add(stick(mouth, 0, 0.43, 0.012));

  if (kind === 'magma') {
    // Two stubby horns of cooled rock
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(p.horn, p.rock);
      horn.scale.x = side;
      horn.castShadow = true;
      object.add(horn);
    }
  }

  const phase = Math.random() * 10;
  return {
    object, material,
    update(time, flash, angry) {
      material.uniforms.uTime.value = time + phase;
      material.uniforms.uFlash.value = flash;
      const blink = (time + phase) % 3.4 < 0.13 && !angry;
      for (const eye of eyes) eye.scale.y = blink ? 0.12 : angry ? 0.78 : 1;
      for (const brow of brows) brow.visible = angry;
    },
  };
}
