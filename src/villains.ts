import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { armourMaterial, Cloth, Finish, Forge, gem, loft, PanelSpec, sculptHead, slab, spike, V3 } from './armor';

export type VillainId = 'overlord' | 'ember' | 'rime' | 'void';

/** The special attack that sets each villain apart. `null` keeps the original boss moves. */
export type Signature = 'eruption' | 'volley' | 'blink' | null;

export interface VillainDef {
  name: string;
  awakening: string;
  /** Colour of slashes, projectiles, telegraphs and the aura ring. */
  fx: number | null;
  signature: Signature;
  scale: number;
  hp: number;
  speed: number;
}

export const VILLAINS: Record<VillainId, VillainDef> = {
  overlord: { name: 'REMNANT OVERLORD', awakening: 'ABYSSAL AWAKENING', fx: null, signature: null, scale: 1.25, hp: 2800, speed: 3.6 },
  ember: { name: 'VHAROK, THE EMBER TYRANT', awakening: 'DRAGONHEART IGNITED', fx: 0xff5a26, signature: 'eruption', scale: 1.36, hp: 3200, speed: 3.4 },
  rime: { name: 'SKALDRITH, THE RIME REAVER', awakening: 'ENDLESS WINTER', fx: 0x6fd3ff, signature: 'volley', scale: 1.34, hp: 3000, speed: 3.7 },
  void: { name: 'NYXAROTH, THE HOLLOW SEER', awakening: 'THE EYE OPENS', fx: 0xb04dff, signature: 'blink', scale: 1.32, hp: 2900, speed: 3.9 },
};

/** One villain per wave, in this order, then repeating. */
export const VILLAIN_ORDER: VillainId[] = ['overlord', 'ember', 'rime', 'void'];

export function villainForWave(wave: number, first: VillainId = VILLAIN_ORDER[0]): VillainId {
  return VILLAIN_ORDER[(VILLAIN_ORDER.indexOf(first) + wave - 1) % VILLAIN_ORDER.length];
}

export interface Costume {
  update(dt: number): void;
  dispose(): void;
}

export interface Look {
  skin: number;
  shade: number;
  under: number;
  hair: [number, number];
  plate: Finish;
  dark: Finish;
  trim: Finish;
  glow: Finish;
  embers: number;
}

const LOOKS: Record<Exclude<VillainId, 'overlord'>, Look> = {
  ember: {
    skin: 0x75676f, shade: 0x2a1c22, under: 0x1d181d, hair: [0x1d1519, 0x8c1c1a],
    plate: { color: 0x4c414a }, dark: { color: 0x2c242a }, trim: { color: 0xb08a48 },
    glow: { color: 0xff5a1c, glow: 1.9 }, embers: 0xff6a24,
  },
  rime: {
    skin: 0x7e9cbc, shade: 0x1f3350, under: 0x141c2b, hair: [0xc4d6e8, 0x7fb4dc],
    plate: { color: 0x3c5273 }, dark: { color: 0x1d293f }, trim: { color: 0xc3d2e0 },
    glow: { color: 0x58c8ff, glow: 1.7 }, embers: 0xbfeaff,
  },
  void: {
    skin: 0x584a72, shade: 0x1a1228, under: 0x100d17, hair: [0x17111f, 0x5b2a8c],
    plate: { color: 0x2d2540 }, dark: { color: 0x15111e }, trim: { color: 0x8a7bb0 },
    glow: { color: 0xa63dff, glow: 2.0 }, embers: 0xb45cff,
  },
};

/** Same spike on both sides of a central bone. */
function twin(f: Forge, bone: 'head' | 'upperChest' | 'hips' | 'spine' | 'chest', path: V3[], radius: number, finish: Finish, opts: Parameters<typeof spike>[2] = {}): void {
  f.add(bone, spike(path, radius, opts), finish);
  f.add(bone, spike(path.map(([x, y, z]): V3 => [-x, y, z]), radius, opts), finish);
}

/** Heroic build: the avatar's bones are moved by these factors before dressing. */
export const FRAME: Partial<Record<VRMHumanBoneName, V3>> = {
  spine: [1, 1.25, 1], chest: [1, 1.2, 1], upperChest: [1, 1.12, 1], neck: [1, 1.12, 1], head: [1, 1.1, 1],
  leftUpperArm: [1.95, 1, 1], rightUpperArm: [1.95, 1, 1], leftLowerArm: [1.22, 1, 1], rightLowerArm: [1.22, 1, 1],
  leftHand: [1.16, 1, 1], rightHand: [1.16, 1, 1], leftUpperLeg: [1.3, 1, 1], rightUpperLeg: [1.3, 1, 1],
};

/** Muscled body under the armour. */
export function forgeBody(f: Forge, k: Look): void {
  const skin = { color: k.skin };
  const under = { color: k.under };
  f.add('hips', loft([[0.1, 0.12, 0.092], [0.02, 0.14, 0.105], [-0.06, 0.135, 0.105], [-0.11, 0.06, 0.07]]), under);
  f.add('spine', loft([[0.17, 0.135, 0.1], [0.06, 0.122, 0.092], [-0.03, 0.122, 0.092]]), under);
  f.add('upperChest', loft([[0.15, 0.05, 0.05], [0.115, 0.12, 0.07], [0.07, 0.168, 0.098], [0.0, 0.172, 0.116], [-0.08, 0.138, 0.1], [-0.16, 0.12, 0.088]], 18), under);
  f.add('neck', loft([[0.12, 0.044, 0.048, 0, 0.005], [0.03, 0.05, 0.054], [-0.03, 0.085, 0.066, 0, -0.01]]), skin);
  f.pair('UpperArm', loft([[0.05, 0.025, 0.03], [0.02, 0.058, 0.062], [-0.05, 0.063, 0.066], [-0.13, 0.052, 0.058, 0, 0.004], [-0.22, 0.041, 0.043], [-0.275, 0.038, 0.04]]), skin);
  f.pair('LowerArm', loft([[0.02, 0.036, 0.038], [-0.05, 0.049, 0.048], [-0.12, 0.043, 0.042], [-0.21, 0.029, 0.031], [-0.255, 0.027, 0.032]]), skin);
  f.pair('UpperLeg', loft([[0.05, 0.085, 0.095], [-0.05, 0.086, 0.094], [-0.17, 0.075, 0.084], [-0.28, 0.058, 0.064], [-0.36, 0.053, 0.056]]), under);
  f.pair('LowerLeg', loft([[0.03, 0.053, 0.056], [-0.08, 0.058, 0.062, 0, -0.012], [-0.17, 0.052, 0.058, 0, -0.014], [-0.32, 0.037, 0.04], [-0.42, 0.037, 0.042]]), under);

  // Armoured boots
  f.pair('Foot', loft([[0.07, 0.045, 0.05], [-0.01, 0.046, 0.06, 0, 0.01], [-0.07, 0.048, 0.06, 0, 0], [-0.11, 0.04, 0.045, 0, 0]]), k.dark);
const sole = (length: number, width: number, height: number): [number, number, number, number, number] => [length, width, height, 0, 0.14 - height];
  f.pair('Foot', loft([sole(0.21, 0.008, 0.008), sole(0.17, 0.034, 0.022), sole(0.09, 0.056, 0.038), sole(0, 0.055, 0.05), sole(-0.065, 0.044, 0.045), sole(-0.085, 0.02, 0.025)]).rotateX(Math.PI / 2), k.plate);
  f.pair('Foot', spike([[0, -0.03, 0.06], [0, -0.055, 0.1], [0, -0.095, 0.17], [0, -0.125, 0.212]], 0.006, { tip: 0.004, sides: 4 }), k.trim);
  f.plate('Foot', { wrap: 75, top: 0.04, bottom: -0.045, r0: [0.05, 0.062], r1: [0.058, 0.088], peak: 0.02, point: 0.02 }, k.dark, k.trim, 0.004);
  f.pair('Foot', spike([[0, -0.03, -0.045], [0, -0.06, -0.09], [0, -0.06, -0.13]], 0.014), k.trim);

  // Clawed gauntlets, curled round a grip
  f.pair('Hand', loft([[0.015, 0.03, 0.034], [-0.04, 0.026, 0.043], [-0.085, 0.02, 0.042], [-0.1, 0.012, 0.03]]), k.dark);
  f.plate('Hand', { face: 90, wrap: 75, top: 0.01, bottom: -0.075, r0: [0.034, 0.042], r1: [0.028, 0.048], point: 0.015 }, k.plate, k.trim, 0.003);
  for (let i = 0; i < 4; i++) {
    const z = 0.033 - i * 0.022;
    f.pair('Hand', spike([[0.006, -0.085, z], [0.004, -0.125, z * 1.1], [-0.024, -0.145, z * 1.1], [-0.05, -0.125, z]], 0.0125, { tip: 0.0035, sides: 5, seg: 10 }), { color: k.skin, to: k.shade });
  }
  f.pair('Hand', spike([[-0.005, -0.03, 0.04], [-0.02, -0.065, 0.062], [-0.04, -0.1, 0.05]], 0.0135, { tip: 0.004, sides: 5, seg: 8 }), { color: k.skin, to: k.shade });
}

function forgeHead(f: Forge, k: Look): void {
  f.add('head', sculptHead(k.skin, k.shade), { color: k.skin });
  const bone = { color: 0xe6dcc8 };
  for (const s of [-1, 1]) {
    // Slanted eyes under heavy brows
    f.add('head', spike([[s * 0.011, 0.089, 0.0995], [s * 0.026, 0.094, 0.099], [s * 0.045, 0.105, 0.088]], 0.0062, { tip: 0.0008, sides: 5, seg: 8 }), k.glow);
    f.add('head', spike([[s * 0.005, 0.1, 0.113], [s * 0.028, 0.111, 0.111], [s * 0.06, 0.132, 0.086]], 0.0075, { tip: 0.001, sides: 5, seg: 8, flat: 0.7 }), { color: k.hair[0] });
    f.add('head', spike([[s * 0.07, 0.085, 0.015], [s * 0.095, 0.105, -0.005], [s * 0.145, 0.155, -0.04]], 0.02, { flat: 0.35 }), { color: k.skin, to: k.shade });
    // Bared teeth, with fangs at the corners
    for (const [x, len, r] of [[0.004, 0.006, 0.0032], [0.011, 0.007, 0.0032], [0.018, 0.014, 0.0036]]) {
      f.add('head', spike([[s * x, 0.0425, 0.1 - x * 0.25], [s * x, 0.0425 - len, 0.102 - x * 0.25]], r, { tip: 0.0005, sides: 4, seg: 3 }), bone);
    }
    f.add('head', spike([[s * 0.0145, 0.029, 0.099], [s * 0.015, 0.04, 0.101]], 0.0028, { tip: 0.0005, sides: 4, seg: 3 }), bone);
  }
  f.add('head', spike([[-0.026, 0.034, 0.088], [0, 0.0365, 0.0985], [0.026, 0.034, 0.088]], 0.0055, { tip: 0.0055, sides: 5, seg: 10 }), { color: 0x14080b });
}

/** Plate armour shared by every villain. Each one adds its own silhouette on top. */
function forgeSuit(f: Forge, k: Look): void {
  const { plate, dark, trim, glow } = k;

  // Torso
  const chest: PanelSpec = { wrap: 84, top: 0.1, bottom: -0.08, r0: [0.15, 0.1], r1: [0.17, 0.136], bulge: 0.018, peak: -0.03, point: 0.03 };
  f.plate('upperChest', chest, plate, trim, 0.006);
  f.plate('upperChest', { ...chest, face: 180, r0: [0.15, 0.1], r1: [0.17, 0.13], peak: 0.02 }, dark, trim, 0.005);
  for (let i = 0; i < 4; i++) {
    f.plate('chest', { wrap: 80 - i * 5, top: 0.085 - i * 0.05, bottom: 0.015 - i * 0.05, r0: [0.138 - i * 0.005, 0.106 - i * 0.003], r1: [0.16 - i * 0.005, 0.127 - i * 0.003], point: 0.04 }, i % 2 ? dark : plate, trim, 0.0032);
  }
  f.plate('chest', { face: 180, wrap: 88, top: 0.08, bottom: -0.12, r0: [0.158, 0.12], r1: [0.134, 0.1] }, dark, null);
  for (const side of [-1, 1]) {
    f.add('upperChest', spike([[side * 0.022, 0.0, 0.153], [side * 0.075, 0.025, 0.145], [side * 0.14, 0.075, 0.085]], 0.007, { tip: 0.004, sides: 4 }), trim);
  }

  // Belt and buckle
  f.plate('hips', { wrap: 179, top: 0.085, bottom: 0.03, r0: [0.14, 0.11], r1: [0.148, 0.118] }, dark, trim, 0.005);
  f.add('hips', slab([[0, -0.07], [0.045, -0.015], [0.085, 0.06], [0.03, 0.04], [0, 0.085], [-0.03, 0.04], [-0.085, 0.06], [-0.045, -0.015]], 0.03).translate(0, 0.045, 0.135), trim);
  f.add('hips', slab([[0, -0.04], [0.024, -0.005], [0.016, 0.03], [0, 0.045], [-0.016, 0.03], [-0.024, -0.005]], 0.02).translate(0, 0.035, 0.152), dark);
  for (const side of [-1, 1]) {
    f.add('hips', gem(0.008, [1.5, 0.7, 0.8], [side * 0.02, 0.055, 0.153]), glow);
    // Chains looped from the belt
    f.add('hips', spike([[side * 0.05, 0.04, 0.142], [side * 0.085, -0.02, 0.135], [side * 0.125, 0.03, 0.1]], 0.005, { tip: 0.005, ridges: 14, seg: 28, sides: 5 }), trim);
    f.add('hips', spike([[side * 0.062, 0.02, 0.145], [side * 0.066, -0.07, 0.152], [side * 0.066, -0.15, 0.155]], 0.0045, { tip: 0.0045, ridges: 12, seg: 24, sides: 5 }), trim);
    f.add('hips', gem(0.014, [0.8, 2.1, 0.5], [side * 0.066, -0.175, 0.156]), trim);
  }

  // Hip plates
  for (let i = 0; i < 4; i++) {
    f.plate('UpperLeg', { face: 72, wrap: 66 - i * 6, top: 0.085 - i * 0.052, bottom: -0.005 - i * 0.06, r0: [0.1 + i * 0.005, 0.11 + i * 0.005], r1: [0.134 + i * 0.005, 0.142 + i * 0.005], point: 0.03 }, i % 2 ? dark : plate, trim, 0.0045);
  }

  // Legs
  f.plate('LowerLeg', { wrap: 82, top: 0.07, bottom: -0.05, r0: [0.066, 0.07], r1: [0.067, 0.076], peak: 0.055, point: 0.03, bulge: 0.014 }, plate, trim, 0.0048);
  f.plate('LowerLeg', { wrap: 174, top: -0.05, bottom: -0.375, r0: [0.066, 0.074], r1: [0.05, 0.056], bulge: 0.01, center: [0, -0.006] }, dark, trim, 0.004);
  f.plate('LowerLeg', { wrap: 48, top: -0.09, bottom: -0.31, r0: [0.076, 0.078], r1: [0.058, 0.066], peak: 0.035, point: 0.06 }, plate, trim, 0.004);

  // Bracers
  f.plate('LowerArm', { face: 90, wrap: 174, top: -0.06, bottom: -0.225, r0: [0.054, 0.054], r1: [0.04, 0.042], bulge: 0.004 }, dark, trim, 0.004);
  f.plate('LowerArm', { face: 90, wrap: 72, top: -0.045, bottom: -0.225, r0: [0.064, 0.062], r1: [0.052, 0.052], peak: 0.06, point: 0.025 }, plate, trim, 0.0045);

  // Gorget and layered pauldrons
  f.plate('upperChest', { wrap: 179, top: 0.175, bottom: 0.085, r0: [0.062, 0.062], r1: [0.145, 0.1], point: 0.02, center: [0, -0.002] }, dark, trim, 0.0045);
  f.pair('UpperArm', new THREE.SphereGeometry(1, 18, 12).scale(0.082, 0.085, 0.1).translate(0.004, 0.005, 0), plate);
  for (let i = 0; i < 4; i++) {
    f.plate('UpperArm', { face: 90, wrap: 104 - i * 7, top: 0.088 - i * 0.046, bottom: 0.0 - i * 0.048, r0: i ? [0.08, 0.092] : [0.058, 0.08], r1: [0.114, 0.125], bulge: i ? 0 : 0.012, point: 0.016 }, i % 2 ? dark : plate, trim, 0.0055);
  }
}

/** Swept-back hair: a solid cap plus long curling locks. */
function longHair(f: Forge, [from, to]: [number, number], length: number): void {
  f.add('head', new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, 1.35).scale(0.084, 0.115, 0.108).rotateX(-0.3).translate(0, 0.107, 0.006), { color: from });
  for (let i = 0; i < 26; i++) {
    const a = ((i / 25) * 230 - 115) * (Math.PI / 180);
    const n = Math.abs(Math.sin(i * 4.7));
    const x = -Math.sin(a);
    const z = -Math.cos(a);
    const side = Math.abs(a) > 1.45;
    const across = 1 - i / 12.5;
    const drop = length * (0.7 + 0.45 * n) * (side ? 0.6 : 1);
    f.add('head', spike([
      [across * 0.05, 0.183 - Math.abs(across) * 0.012, 0.093 - Math.abs(across) * 0.02],
      [across * 0.066, 0.226 - Math.abs(across) * 0.03, 0.03],
      [x * 0.084, 0.17, z * 0.08 - 0.005],
      [x * 0.092, 0.04, z * 0.11],
      [x * (0.13 + 0.08 * n), -drop * 0.5, z * 0.15 - 0.02],
      [x * (0.12 + 0.12 * n), -drop * 0.8, z * (0.16 + 0.08 * n) - 0.02],
      [x * (0.17 + 0.2 * n), -drop, z * (0.18 + 0.14 * n) - 0.02],
    ], 0.021, { sides: 5, seg: 22, flat: 0.55, bud: true }), { color: from, to });
  }
}

function cracks(f: Forge, glow: Finish, onFace = true): void {
  const line = (bone: string, path: V3[]) => f.pair(bone, spike(path, 0.0034, { tip: 0.0006, sides: 4, seg: 12 }), glow);
  line('UpperArm', [[0.048, -0.16, 0.03], [0.047, -0.185, 0.015], [0.044, -0.2, 0.026], [0.04, -0.235, 0.012], [0.038, -0.26, 0.018]]);
  line('UpperArm', [[0.03, -0.165, 0.052], [0.02, -0.195, 0.05], [0.028, -0.22, 0.039], [0.018, -0.25, 0.039]]);
  line('LowerLeg', [[0.02, -0.12, 0.08], [0.006, -0.17, 0.08], [0.016, -0.21, 0.076], [0.002, -0.28, 0.069]]);
  if (onFace) for (const s of [-1, 1]) f.add('head', spike([[s * 0.034, 0.085, 0.088], [s * 0.041, 0.068, 0.086], [s * 0.036, 0.055, 0.083], [s * 0.04, 0.038, 0.072]], 0.002, { tip: 0.0004, sides: 4, seg: 10 }), glow);
}

type Build = { f: Forge; cloths: { bone: 'upperChest' | 'hips'; at: V3; spec: ConstructorParameters<typeof Cloth>[1] }[]; weapon: (add: (g: THREE.BufferGeometry, finish: Finish) => void) => void; orbit?: (add: (g: THREE.BufferGeometry, finish: Finish) => void) => void };

function buildEmber(k: Look): Build {
  const f = new Forge();
  forgeBody(f, k);
  forgeSuit(f, k);
  forgeHead(f, k);
  longHair(f, k.hair, 0.46);
  cracks(f, k.glow);
  const horn = { color: 0x2c2429, to: 0xd8301c };
  twin(f, 'head', [[0.055, 0.155, 0.04], [0.115, 0.175, 0.035], [0.165, 0.235, 0.01], [0.155, 0.32, -0.01], [0.115, 0.385, 0], [0.12, 0.45, 0.015]], 0.034, horn, { ridges: 9, sides: 7, seg: 30 });
  twin(f, 'head', [[0.085, 0.015, 0.0], [0.125, 0.03, -0.02], [0.175, 0.065, -0.045]], 0.016, { color: 0x6f646c }, { flat: 0.4 });

  // Dragon face on the breastplate, with the burning heart in its jaws
  for (const s of [-1, 1]) {
    f.add('upperChest', spike([[s * 0.012, 0.04, 0.155], [s * 0.06, 0.062, 0.15], [s * 0.11, 0.115, 0.115]], 0.015, { flat: 0.6 }), k.dark);
    f.add('upperChest', gem(0.012, [1.6, 0.6, 0.8], [s * 0.038, 0.02, 0.159]), k.glow);
    f.add('upperChest', spike([[s * 0.04, -0.005, 0.16], [s * 0.052, -0.05, 0.174], [s * 0.026, -0.1, 0.17]], 0.009, {}), k.trim);
  }
  f.add('upperChest', slab([[0, -0.02], [0.016, 0.012], [0.012, 0.045], [0, 0.062], [-0.012, 0.045], [-0.016, 0.012]], 0.022).translate(0, 0.005, 0.158), k.plate);
  const heart = slab([[0, -0.04], [0.02, -0.012], [0.042, 0.018], [0.021, 0.013], [0, 0.028], [-0.021, 0.013], [-0.042, 0.018], [-0.02, -0.012]], 0.016);
  f.add('upperChest', heart.translate(0, -0.045, 0.172), { color: 0xff7a24, glow: 2.2 });

  // Dragon buckle horns, shoulder horns and elbow fins
  twin(f, 'hips', [[0.03, 0.08, 0.135], [0.065, 0.1, 0.135], [0.08, 0.145, 0.125]], 0.011, k.trim, {});
  const claw = { color: 0x2c2429, to: 0xe0391f };
  f.pair('UpperArm', spike([[0.06, 0.03, 0], [0.12, 0.075, -0.005], [0.14, 0.15, -0.01], [0.115, 0.235, 0]], 0.026, { ridges: 4 }), claw);
  f.pair('UpperArm', spike([[0.085, 0.0, 0.035], [0.14, 0.03, 0.06], [0.165, 0.085, 0.07]], 0.017), claw);
  f.pair('UpperArm', spike([[0.085, 0.0, -0.035], [0.14, 0.03, -0.06], [0.165, 0.085, -0.07]], 0.017), claw);
  f.pair('LowerArm', spike([[0.055, -0.06, -0.01], [0.095, -0.02, -0.02], [0.11, 0.04, -0.015]], 0.014), claw);
  f.pair('UpperArm', gem(0.017, [0.6, 1.2, 1], [0.096, -0.005, 0]), k.glow);

  const red = { from: 0x6d1620, to: 0x2a1015 };
  return {
    f,
    cloths: [
      { bone: 'upperChest', at: [0, 0.085, -0.02], spec: { width: 0.4, hem: 1.0, length: 1.2, arc: 1.1, depth: 0.1, flare: 0.3, seed: 1, cols: 36, ...red } },
      { bone: 'hips', at: [0, 0.03, 0], spec: { width: 0.15, hem: 0.21, length: 0.62, arc: 0.5, depth: 0.135, flare: 0.06, seed: 4, face: 1, cols: 12, from: 0x7a1a24, to: 0x3a1016 } },
      { bone: 'hips', at: [0, 0.04, 0], spec: { width: 0.3, hem: 0.62, length: 0.78, arc: 1.3, depth: 0.13, flare: 0.14, seed: 7, cols: 28, from: 0x3a2a3c, to: 0x5a151d } },
    ],
    weapon: (add) => {
      // Jagged greatsword with a molten core
      add(spike([[0, -0.2, 0], [0, 0.1, 0]], 0.016, { tip: 0.014, sides: 6, seg: 4 }), { color: 0x3a1f1c });
      add(gem(0.032, [1, 1.3, 1], [0, -0.22, 0]), { color: 0x7a1a1c });
      const edge: [number, number][] = [[0.05, 0.13], [0.085, 0.24], [0.065, 0.32], [0.1, 0.45], [0.075, 0.55], [0.095, 0.7], [0.07, 0.82], [0.082, 0.95], [0.04, 1.14], [0, 1.28]];
      add(slab([...edge, ...edge.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x * 0.86, y + 0.02])], 0.03, 0.012), { color: 0x4a2029 });
      add(slab([[0.03, 0.14], [0.042, 0.4], [0.034, 0.75], [0, 1.0], [-0.034, 0.72], [-0.04, 0.42], [-0.03, 0.14]], 0.046, 0.012), { color: 0x1d0f13 });
      for (const z of [-0.026, 0.026]) add(spike([[0, 0.16, z], [0.014, 0.28, z], [-0.012, 0.42, z], [0.012, 0.58, z], [-0.006, 0.74, z], [0, 0.96, z]], 0.009, { tip: 0.002, sides: 4, seg: 22 }), { color: 0xff6a1e, glow: 2.2 });
      for (const s of [-1, 1]) {
        add(spike([[0, 0.1, 0], [s * 0.1, 0.11, 0], [s * 0.17, 0.17, 0], [s * 0.15, 0.27, 0]], 0.026, { flat: 0.6 }), { color: 0x2c1c22, to: 0xa02420 });
        add(spike([[s * 0.06, 0.11, 0], [s * 0.12, 0.05, 0], [s * 0.15, -0.02, 0]], 0.014, { flat: 0.6 }), { color: 0x2c1c22, to: 0x7a1a1c });
      }
    },
  };
}

function buildRime(k: Look): Build {
  const f = new Forge();
  forgeBody(f, k);
  forgeSuit(f, k);
  forgeHead(f, k);
  longHair(f, k.hair, 0.52);
  cracks(f, k.glow);
  const ice = { color: 0x4d8fc4, to: 0xe6f8ff };
  // Antlers of ice, with a crown of shards at the brow
  twin(f, 'head', [[0.06, 0.16, 0.0], [0.12, 0.22, -0.03], [0.2, 0.27, -0.05], [0.25, 0.36, -0.03], [0.24, 0.47, 0.0]], 0.022, ice, { sides: 5, seg: 20 });
  twin(f, 'head', [[0.125, 0.22, -0.03], [0.14, 0.31, 0.0], [0.125, 0.4, 0.02]], 0.015, ice, { sides: 5 });
  twin(f, 'head', [[0.205, 0.275, -0.05], [0.28, 0.28, -0.03], [0.34, 0.34, 0.0]], 0.013, ice, { sides: 5 });
  f.plate('head', { wrap: 100, top: 0.172, bottom: 0.142, r0: [0.086, 0.104], r1: [0.089, 0.112], peak: 0.015, point: 0.008 }, k.trim, null);
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.42;
    const h = 0.085 - Math.abs(i) * 0.013;
    f.add('head', gem(0.018, [0.8, h / 0.018, 0.6], [Math.sin(a) * 0.09, 0.165 + h * 0.45, Math.cos(a) * 0.11]), ice);
  }

  // Fur mantle
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2;
    const row = i % 2;
    const r = 0.1 + row * 0.02;
    const x = Math.sin(a) * r * 1.3;
    const z = Math.cos(a) * r * 0.95;
    f.add('upperChest', spike([[x * 0.8, 0.11 - row * 0.015, z * 0.8], [x * 1.12, 0.1 - row * 0.02, z * 1.15], [x * 1.4, 0.045 - row * 0.025, z * 1.5]], 0.022, { sides: 5, seg: 6 }), { color: 0x8d9fb5, to: 0xe9f1f8 });
  }
  f.add('upperChest', gem(0.03, [0.75, 1.5, 0.55], [0, -0.02, 0.142]), k.glow);

  // Glacier pauldrons
  const shards: [V3, number, V3][] = [
    [[0.1, 0.09, 0], 0.14, [0, 0, -0.45]], [[0.12, 0.04, 0.045], 0.1, [0.35, 0, -0.75]], [[0.12, 0.04, -0.045], 0.1, [-0.35, 0, -0.75]],
    [[0.08, 0.08, 0.05], 0.08, [0.4, 0, -0.2]], [[0.08, 0.08, -0.05], 0.085, [-0.4, 0, -0.2]],
  ];
  for (const [at, h, rot] of shards) {
    const shard = new THREE.CylinderGeometry(0.006, 0.027, h, 5, 1).translate(0, h * 0.4, 0);
    const tip = new THREE.ConeGeometry(0.006, 0.02, 5).translate(0, h * 0.9 + 0.01, 0);
    for (const g of [shard, tip]) f.pair('UpperArm', g.rotateZ(rot[2]).rotateX(rot[0]).translate(...at), { color: 0x9adcf8 });
  }
  f.pair('LowerArm', spike([[0.055, -0.08, 0], [0.11, -0.04, -0.01], [0.135, 0.05, -0.01]], 0.016, { sides: 5 }), ice);
  f.pair('LowerLeg', spike([[0, 0.06, 0.085], [0, 0.11, 0.11], [0, 0.17, 0.11]], 0.016, { sides: 5 }), ice);

  return {
    f,
    cloths: [
      { bone: 'upperChest', at: [0, 0.07, -0.02], spec: { width: 0.4, hem: 0.9, length: 1.17, arc: 1.1, depth: 0.11, flare: 0.28, seed: 11, cols: 34, from: 0x2c4468, to: 0xa9cfe8 } },
      { bone: 'hips', at: [0, 0.03, 0], spec: { width: 0.17, hem: 0.24, length: 0.66, arc: 0.5, depth: 0.135, flare: 0.06, seed: 14, face: 1, cols: 12, from: 0x2a4063, to: 0x9cc6e2 } },
      { bone: 'hips', at: [0, 0.04, 0], spec: { width: 0.3, hem: 0.6, length: 0.74, arc: 1.3, depth: 0.13, flare: 0.13, seed: 17, cols: 26, from: 0x1f2d47, to: 0x5c86ab } },
    ],
    weapon: (add) => {
      // Ice glaive: long haft with a hooked crystal blade
      add(spike([[0, -0.62, 0], [0, 0.72, 0]], 0.015, { tip: 0.014, sides: 7, seg: 6 }), { color: 0x24344f });
      for (const y of [-0.12, 0.14, 0.6, 0.7]) add(gem(0.026, [1, 0.6, 1], [0, y, 0]), { color: 0xc3d2e0 });
      add(gem(0.03, [0.8, 2.4, 0.8], [0, -0.66, 0]), { color: 0x9adcf8 });
      add(slab([[-0.02, 0.6], [0.06, 0.68], [0.15, 0.7], [0.1, 0.8], [0.16, 0.92], [0.13, 1.08], [0.02, 1.3], [0.03, 1.08], [-0.01, 0.9], [-0.07, 0.84], [-0.13, 0.86], [-0.07, 0.74]], 0.026, 0.01), { color: 0x9bd8f5 });
      for (const z of [-0.018, 0.018]) add(spike([[0.02, 0.7, z], [0.07, 0.86, z], [0.075, 1.02, z], [0.035, 1.2, z]], 0.008, { tip: 0.001, sides: 4 }), { color: 0x7fe0ff, glow: 1.9 });
    },
  };
}

function buildVoid(k: Look): Build {
  const f = new Forge();
  forgeBody(f, k);
  forgeSuit(f, k);
  f.add('head', new THREE.SphereGeometry(1, 20, 16).scale(0.074, 0.11, 0.088).translate(0, 0.09, 0.012), k.dark);
  longHair(f, k.hair, 0.34);
  cracks(f, k.glow, false);

  // Faceless mask with a single vertical eye
  const mask: PanelSpec = { wrap: 88, top: 0.165, bottom: 0.0, r0: [0.086, 0.104], r1: [0.066, 0.098], bulge: 0.014, peak: 0.02, point: 0.06 };
  f.plate('head', mask, { color: 0x241c33 }, k.trim, 0.0035);
  f.add('head', gem(0.016, [0.8, 2.5, 0.6], [0, 0.085, 0.118]), { color: 0xd79bff, glow: 2.4 });
  for (const s of [-1, 1]) f.add('head', spike([[s * 0.028, 0.095, 0.116], [s * 0.036, 0.055, 0.112], [s * 0.026, 0.0, 0.105]], 0.003, { tip: 0.0005, sides: 3 }), k.glow);

  // Ram horns that curl back and under
  const horn = { color: 0x191322, to: 0x8f4ad0 };
  twin(f, 'head', [[0.06, 0.15, 0.0], [0.12, 0.2, -0.04], [0.185, 0.175, -0.07], [0.21, 0.09, -0.04], [0.185, 0.015, 0.03], [0.15, 0.005, 0.09], [0.14, 0.04, 0.13]], 0.034, horn, { ridges: 13, sides: 7, seg: 34 });

  // High collar
  f.plate('upperChest', { face: 180, wrap: 112, top: 0.25, bottom: 0.07, r0: [0.185, 0.17], r1: [0.1, 0.095], peak: 0.07 }, k.dark, k.trim, 0.005);
  f.add('upperChest', gem(0.03, [1, 1, 0.5], [0, -0.005, 0.142]), k.glow);
  f.add('upperChest', new THREE.TorusGeometry(0.044, 0.005, 5, 20).translate(0, -0.005, 0.146), k.trim);

  // Blade pauldrons sweep outwards
  for (let i = 0; i < 3; i++) {
    f.pair('UpperArm', spike([[0.07, 0.03 - i * 0.04, 0], [0.15, 0.07 - i * 0.045, -0.01], [0.25 - i * 0.025, 0.17 - i * 0.075, -0.03]], 0.026 - i * 0.003, { flat: 0.45 }), horn);
  }
  f.pair('LowerArm', spike([[0.055, -0.14, 0], [0.1, -0.06, -0.01], [0.12, 0.08, -0.02]], 0.018, { flat: 0.4 }), horn);

  return {
    f,
    cloths: [
      { bone: 'upperChest', at: [0, 0.08, -0.02], spec: { width: 0.38, hem: 0.8, length: 1.22, arc: 1.1, depth: 0.1, flare: 0.24, seed: 21, cols: 30, from: 0x21182f, to: 0x5c2394 } },
      { bone: 'hips', at: [0, 0.03, 0], spec: { width: 0.18, hem: 0.27, length: 0.74, arc: 0.5, depth: 0.135, flare: 0.07, seed: 24, face: 1, cols: 14, from: 0x2a1f3d, to: 0x6a2ca8 } },
      { bone: 'hips', at: [0, 0.04, 0], spec: { width: 0.3, hem: 0.68, length: 0.84, arc: 1.3, depth: 0.13, flare: 0.16, seed: 27, cols: 28, from: 0x1b1427, to: 0x43206b } },
    ],
    weapon: (add) => {
      // Split crescent scythe holding a caged eye
      add(spike([[0, -0.6, 0], [0.01, 0, 0], [0, 0.85, 0]], 0.015, { tip: 0.015, sides: 7, seg: 10 }), { color: 0x1c1528 });
      for (const y of [-0.14, 0.14, 0.72]) add(gem(0.025, [1, 0.7, 1], [0, y, 0]), { color: 0x8a7bb0 });
      add(slab([[0, 0.78], [0.14, 0.86], [0.3, 0.84], [0.45, 0.72], [0.55, 0.5], [0.52, 0.78], [0.4, 0.97], [0.22, 1.05], [0.04, 0.98], [-0.1, 1.05], [-0.2, 1.18], [-0.16, 0.98], [-0.07, 0.86]], 0.024, 0.01), { color: 0x4a3a6b });
      add(gem(0.038, [1, 1.25, 0.8], [0.02, 0.92, 0]), { color: 0xc070ff, glow: 2.2 });
      for (const z of [-0.017, 0.017]) add(spike([[0.1, 0.94, z], [0.26, 0.95, z], [0.4, 0.86, z], [0.5, 0.68, z]], 0.007, { tip: 0.001, sides: 4 }), k.glow);
    },
    // Broken halo of blades that turns behind the head
    orbit: (add) => {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const blade = slab([[0, 0.28], [0.024, 0.38], [0, i % 3 ? 0.49 : 0.58], [-0.024, 0.38]], 0.014, 0.005);
        add(blade.rotateZ(a), { color: 0x3a2d57 });
        add(gem(0.011, [0.7, 2.2, 0.8]).translate(0, 0.38, 0).rotateZ(a), k.glow);
      }
      for (let i = 0; i < 3; i++) {
        add(new THREE.TorusGeometry(0.255, 0.0055, 4, 22, 1.65).rotateZ((i / 3) * Math.PI * 2), k.glow);
      }
    },
  };
}

const BUILDERS = { ember: buildEmber, rime: buildRime, void: buildVoid };

/** Hide the avatar's own mesh and apply the heroic proportions. Returns the undo. */
export function takeOverBody(vrm: VRM, frame = FRAME): () => void {
  const hidden: THREE.Object3D[] = [];
  vrm.scene.traverse((node) => {
    if ((node as THREE.Mesh).isMesh && node.visible) {
      node.visible = false;
      hidden.push(node);
    }
  });
  const moved: [THREE.Object3D, THREE.Vector3][] = [];
  for (const [bone, factor] of Object.entries(frame)) {
    const node = vrm.humanoid.getNormalizedBoneNode(bone as VRMHumanBoneName);
    if (!node) continue;
    moved.push([node, node.position.clone()]);
    node.position.multiply(new THREE.Vector3(...factor));
  }
  return () => {
    hidden.forEach((node) => { node.visible = true; });
    moved.forEach(([node, rest]) => node.position.copy(rest));
  };
}

let emberSprite: THREE.DataTexture | null = null;
function getEmberSprite(): THREE.DataTexture {
  if (emberSprite) return emberSprite;
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const d = Math.hypot((i % n) - n / 2 + 0.5, Math.floor(i / n) - n / 2 + 0.5) / (n / 2);
    const v = 255 * Math.max(0, 1 - d) ** 1.6;
    data.set([v, v, v, 255], i * 4);
  }
  emberSprite = new THREE.DataTexture(data, n, n);
  emberSprite.needsUpdate = true;
  return emberSprite;
}

const worn = new WeakMap<VRM, Costume>();

/**
 * Turn the shared boss avatar into a villain. Only one boss is ever alive, so each
 * wave re-dresses the same model instead of loading another 20 MB avatar.
 */
export function dressVillain(vrm: VRM, id: VillainId): Costume {
  worn.get(vrm)?.dispose();
  vrm.scene.scale.setScalar(VILLAINS[id].scale);
  if (id === 'overlord') {
    const plain: Costume = { update() {}, dispose() {} };
    worn.set(vrm, plain);
    return plain;
  }

  const look = LOOKS[id];
  const restoreBody = takeOverBody(vrm);
  const { f, cloths, weapon, orbit } = BUILDERS[id](look);
  const rim = new THREE.Color(look.embers).multiplyScalar(0.45);
  const solid = armourMaterial(rim, { roughness: 0.46, metalness: 0.2 });
  const steel = armourMaterial(rim, { roughness: 0.8, metalness: 0.1, flatShading: true });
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

  const held = Forge.weapon(weapon, steel, glow);
  held.name = 'VillainWeapon';
  held.rotation.set(0.1, 0.55, -Math.PI / 2 + 0.12);
  held.position.set(0.07, -0.02, -0.02);
  vrm.humanoid.getNormalizedBoneNode('rightHand')?.add(held);
  added.push(held);

  let halo: THREE.Group | null = null;
  if (orbit) {
    halo = Forge.weapon(orbit, solid, glow);
    halo.position.set(0, 0.16, 0.24);
    vrm.humanoid.getNormalizedBoneNode('upperChest')?.add(halo);
    added.push(halo);
  }

  // Embers spiral upwards; each one's angle, radius, phase and speed is fixed, the shader does the rest.
  const COUNT = 44;
  const home = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) home.set([Math.random() * Math.PI * 2, 0.22 + Math.random() * 0.4, Math.random(), 0.25 + Math.random() * 0.3], i * 4);
  const sparkTime = { value: 0 };
  const sparks = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3))
      .setAttribute('home', new THREE.BufferAttribute(home, 4)),
    new THREE.PointsMaterial({ map: getEmberSprite(), color: new THREE.Color(look.embers).multiplyScalar(1.6), size: 0.055, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  sparks.material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sparkTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 home;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `
        float life = fract(home.z + uTime * home.w);
        float swirl = home.x + life * 1.4;
        vec3 transformed = vec3(cos(swirl) * home.y, life * 1.75, sin(swirl) * home.y);`);
  };
  sparks.material.customProgramCacheKey = () => 'villain-embers';
  sparks.frustumCulled = false;
  vrm.scene.add(sparks);
  added.push(sparks);

  let time = 0;
  const now = new THREE.Vector3();
  const before = new THREE.Vector3(Infinity);
  const drag = new THREE.Vector3();
  const pull = new THREE.Vector3();
  const turn = new THREE.Quaternion();

  const costume: Costume = {
    update(dt) {
      time += dt;
      vrm.scene.getWorldPosition(now);
      const moved = before.x === Infinity ? 0 : now.distanceTo(before);
      // Ignore teleports and respawns, otherwise the cape would snap straight out.
      pull.set(0, 0, 0);
      if (dt > 0 && moved > 0 && moved < 1) pull.subVectors(before, now).divideScalar(dt).setY(0).multiplyScalar(0.085).clampLength(0, 0.7);
      before.copy(now);
      drag.lerp(pull, Math.min(1, dt * 6));
      for (const piece of cloth) {
        piece.mesh.parent!.getWorldQuaternion(turn).invert();
        pull.copy(drag).applyQuaternion(turn);
        piece.update(time, pull);
      }
      if (halo) {
        halo.rotation.z = time * 0.35;
        halo.position.y = 0.16 + Math.sin(time * 1.6) * 0.015;
      }
      sparkTime.value = time;
    },
    dispose() {
      for (const object of added) {
        object.removeFromParent();
        object.traverse((child) => (child as THREE.Mesh).geometry?.dispose());
      }
      solid.dispose();
      steel.dispose();
      glow.dispose();
      cloth.forEach((piece) => piece.mesh.material.dispose());
      sparks.material.dispose();
      restoreBody();
      worn.delete(vrm);
    },
  };
  costume.update(0);
  worn.set(vrm, costume);
  return costume;
}
