import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';

/**
 * Procedural armour for VRM characters.
 *
 * Shapes are authored in metres, relative to the bone they follow, in a T-pose
 * facing +Z with the character's left on +X. Limb shapes are authored hanging
 * down (-Y runs towards the hand or foot).
 */
export type V3 = [number, number, number];

const DEG = Math.PI / 180;

/** Bake one colour (or a gradient over the `t` attribute) into a geometry. Shapes painted already keep their colours. */
export function paint(geo: THREE.BufferGeometry, from: number, to = from, boost = 1): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  const count = flat.attributes.position.count;
  const a = new THREE.Color(from).multiplyScalar(boost);
  const b = new THREE.Color(to).multiplyScalar(boost);
  const c = new THREE.Color();
  const t = flat.getAttribute('t');
  if (flat.getAttribute('color')) {
    for (const name of Object.keys(flat.attributes)) if (!/^(position|normal|color)$/.test(name)) flat.deleteAttribute(name);
    return flat;
  }
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.lerpColors(a, b, t ? t.getX(i) ** 2 : 0).toArray(colors, i * 3);
  for (const name of Object.keys(flat.attributes)) {
    if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

/** Tapered tube through `path`. Horns, spikes, hair locks, trim and cracks all use it. */
export function spike(
  path: V3[],
  radius: number,
  opts: { tip?: number; sides?: number; seg?: number; ridges?: number; flat?: number; closed?: boolean; bud?: boolean } = {}
): THREE.BufferGeometry {
  const { tip = 0, sides = 6, seg = path.length * 4, ridges = 0, flat = 1, closed = false, bud = false } = opts;
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), closed);
  const frames = curve.computeFrenetFrames(seg, closed);
  const pos: number[] = [];
  const ts: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, p);
    const ridge = ridges ? 1 + 0.16 * Math.abs(Math.sin(t * Math.PI * ridges)) : 1;
    const r = THREE.MathUtils.lerp(radius, tip, Math.pow(t, 1.25)) * ridge * (bud ? Math.min(1, 0.1 + t * 7) : 1);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const n = frames.normals[i];
      const b = frames.binormals[i];
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r * flat;
      pos.push(p.x + n.x * ca + b.x * sa, p.y + n.y * ca + b.y * sa, p.z + n.z * ca + b.z * sa);
      ts.push(t);
      if (i === seg) continue;
      const q = i * sides + s;
      const w = i * sides + ((s + 1) % sides);
      index.push(q, w, q + sides, w, w + sides, q + sides);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('t', new THREE.Float32BufferAttribute(ts, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export interface PanelSpec {
  /** Direction the plate faces: 0 = front, 90 = outward/left, 180 = back. */
  face?: number;
  /** Half of the angle the plate wraps around the body, in degrees. */
  wrap: number;
  top: number;
  bottom: number;
  /** Ellipse half-width and half-depth at the top, and the same at the bottom. */
  r0: [number, number];
  r1: [number, number];
  /** Extra length at the middle of the lower edge (chevron). */
  point?: number;
  /** Extra height at the middle of the upper edge. */
  peak?: number;
  bulge?: number;
  center?: [number, number];
}

function panelPoint(s: PanelSpec, u: number, v: number, lift = 0): V3 {
  const mid = 1 - Math.abs(u);
  const y = THREE.MathUtils.lerp(s.top + (s.peak ?? 0) * mid, s.bottom - (s.point ?? 0) * mid, v);
  const a = ((s.face ?? 0) + u * s.wrap) * DEG;
  const swell = (s.bulge ?? 0) * Math.sin(Math.PI * v) + lift;
  const [cx, cz] = s.center ?? [0, 0];
  return [
    cx + Math.sin(a) * (THREE.MathUtils.lerp(s.r0[0], s.r1[0], v) + swell),
    y,
    cz + Math.cos(a) * (THREE.MathUtils.lerp(s.r0[1], s.r1[1], v) + swell),
  ];
}

export function panel(s: PanelSpec): THREE.BufferGeometry {
  const nu = 12;
  const nv = 5;
  const pos: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      pos.push(...panelPoint(s, (i / nu) * 2 - 1, j / nv));
      if (i === nu || j === nv) continue;
      const a = j * (nu + 1) + i;
      index.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Raised border following the edge of a panel. */
export function panelTrim(s: PanelSpec, radius: number): THREE.BufferGeometry {
  const edge: V3[] = [];
  const n = 6;
  for (let i = 0; i < n; i++) edge.push(panelPoint(s, (i / n) * 2 - 1, 0, 0.002));
  for (let i = 0; i < 3; i++) edge.push(panelPoint(s, 1, i / 3, 0.002));
  for (let i = 0; i < n; i++) edge.push(panelPoint(s, 1 - (i / n) * 2, 1, 0.002));
  for (let i = 0; i < 3; i++) edge.push(panelPoint(s, -1, 1 - i / 3, 0.002));
  return spike(edge, radius, { tip: radius, sides: 4, seg: 44, closed: true });
}

/** Flat bevelled shape in the XY plane, centred on Z. */
export function slab(outline: [number, number][], depth: number, bevel = depth * 0.45): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth * 0.2, bevelEnabled: true, bevelThickness: depth * 0.4, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.1);
  return geo;
}

export function gem(radius: number, scale: V3 = [1, 1, 1], at: V3 = [0, 0, 0]): THREE.BufferGeometry {
  return new THREE.OctahedronGeometry(radius, 0).scale(...scale).translate(...at);
}

/** Closed organic shape lofted through elliptical rings: [y, half-width, half-depth, offset x, offset z]. */
export function loft(rings: [number, number, number, number?, number?][], sides = 14): THREE.BufferGeometry {
  const curves = [0, 1, 2, 3, 4].map((k) => rings.map((r) => r[k] ?? 0));
  const steps = (rings.length - 1) * 3;
  const pos: number[] = [];
  const index: number[] = [];
  const at = (values: number[], t: number) => {
    const i = Math.min(values.length - 2, Math.floor(t));
    return THREE.MathUtils.lerp(values[i], values[i + 1], THREE.MathUtils.smoothstep(t - i, 0, 1));
  };
  for (let j = 0; j <= steps; j++) {
    const t = j / 3;
    const [, rx, rz, cx, cz] = curves.map((c) => at(c, t));
    const i0 = Math.min(rings.length - 2, Math.floor(t));
    const y = THREE.MathUtils.lerp(rings[i0][0], rings[i0 + 1][0], t - i0);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz);
      if (j === steps) continue;
      const q = j * sides + i;
      const w = j * sides + ((i + 1) % sides);
      index.push(q, q + sides, w, w, q + sides, w + sides);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Demon head: an ellipsoid pushed into brow, cheekbones, nose and jaw. Skull base is at the origin. */
export function sculptHead(skin: number, shade: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 56, 44);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(skin);
  const dark = new THREE.Color(shade);
  const c = new THREE.Color();
  const bump = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
    Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i);
    const y = 0.095 + ny * 0.115;
    const low = Math.max(0, -ny);
    let x = pos.getX(i) * 0.076 * (1 - 0.36 * low ** 1.8) * (1 + 0.16 * bump(0, y, 0, 0.018, 1, 0.022));
    let z = pos.getZ(i) * 0.094;
    const ax = Math.abs(x);
    let tone = 0;
    if (z > 0) {
      const front = Math.min(1, z / 0.04);
      z = Math.min(z, 0.078 + 0.16 * z) - ax * ax * 1.4;
      const socket = bump(ax, y, 0.028, 0.094, 0.015, 0.009);
      const mouth = bump(x, y, 0, 0.036, 0.024, 0.005);
      const hollow = bump(ax, y, 0.047, 0.045, 0.012, 0.018);
      z += front * (
        0.011 * bump(ax, y, 0.026, 0.113, 0.024, 0.009)
        - 0.011 * socket
        + 0.02 * bump(x, y, 0, 0.07, 0.008, 0.011)
        + 0.009 * bump(x, y, 0, 0.088, 0.0065, 0.018)
        + 0.008 * bump(ax, y, 0.044, 0.073, 0.014, 0.01)
        - 0.006 * hollow
        + 0.013 * bump(x, y, 0, 0.0, 0.02, 0.014)
        + 0.005 * bump(x, y, 0, 0.048, 0.02, 0.006)
        - 0.005 * mouth
      );
      tone = front * Math.min(1, socket * 1.1 + mouth + hollow * 0.45);
    } else {
      x *= 1.05;
      z *= 1.1;
    }
    pos.setXYZ(i, x, y, z + 0.018);
    c.lerpColors(base, dark, tone).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export interface Finish { color: number; to?: number; glow?: number }

/** Self-light plus a coloured rim, so dark armour keeps its shape with the sun behind it. */
function rimLight(shader: THREE.WebGLProgramParametersWithUniforms, rim: THREE.Color): void {
  shader.uniforms.uRim = { value: rim };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float edge = 1.0 - abs(dot(normalize(vViewPosition), normal));
      totalEmissiveRadiance += diffuseColor.rgb * 0.45 + uRim * edge * edge * edge;`);
}

export function armourMaterial(rim: THREE.Color, options: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, ...options });
  material.onBeforeCompile = (shader) => rimLight(shader, rim);
  material.customProgramCacheKey = () => 'villain-armour';
  return material;
}

/** Hanging cloth with a torn hem. `update` adds wind sway and drag from movement, applied on the GPU. */
export class Cloth {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private uniforms = { uTime: { value: 0 }, uDrag: { value: new THREE.Vector3() } };

  constructor(
    rim: THREE.Color,
    spec: { width: number; hem: number; length: number; arc: number; depth: number; flare: number; from: number; to: number; seed: number; face?: 1 | -1; cols?: number }
  ) {
    const cols = spec.cols ?? 30;
    const rows = 12;
    const face = spec.face ?? -1;
    const pos: number[] = [];
    const col: number[] = [];
    const index: number[] = [];
    const depth: number[] = [];
    const a = new THREE.Color(spec.from);
    const b = new THREE.Color(spec.to);
    const c = new THREE.Color();
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * 2 - 1;
        // Deterministic noise keeps the torn silhouette the same on every spawn.
        const broad = Math.sin(i * 0.9 + spec.seed) * 0.5 + 0.5;
        const tear = Math.abs(Math.sin(i * 12.9898 + spec.seed * 78.233) * 43758.5453) % 1;
        const length = spec.length * (1 - 0.2 * broad - (i % 2 ? 0.24 * tear : 0));
        const half = THREE.MathUtils.lerp(spec.width, spec.hem, Math.pow(v, 0.8)) / 2;
        const fold = Math.sin(u * 11 + spec.seed) * 0.022 * (0.3 + v);
        pos.push(u * half, -v * length, face * (spec.depth * Math.cos(u * spec.arc) + v * spec.flare + fold));
        depth.push(v);
        c.lerpColors(a, b, Math.pow(v, 1.6)).toArray(col, col.length);
        if (i === cols || j === rows) continue;
        const q = j * (cols + 1) + i;
        index.push(q, q + cols + 1, q + 1, q + 1, q + cols + 1, q + cols + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(index);
    // Match the model's own axes, which face -Z.
    geo.rotateY(Math.PI);
    geo.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      rimLight(shader, rim);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float depth;\nuniform float uTime;\nuniform vec3 uDrag;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float bend = depth * depth;
          transformed += uDrag * bend;
          transformed.y += min(0.5, length(uDrag) * 0.45) * bend;
          transformed.x += sin(uTime * 1.7 + depth * 3.0) * 0.018 * depth;
          transformed.z += sin(uTime * 2.4 - depth * 4.5 + position.x * 6.0) * 0.045 * depth;`);
    };
    material.customProgramCacheKey = () => 'villain-cloth';
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** `drag` is the offset of the hem, in the cloth's own space. */
  update(time: number, drag: THREE.Vector3): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uDrag.value.set(drag.x, 0, drag.z);
  }
}

/**
 * Collects shapes per bone and merges them, so a full suit costs at most two
 * draw calls for each bone it covers.
 */
export class Forge {
  private parts = new Map<VRMHumanBoneName, { solid: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[] }>();

  add(bone: VRMHumanBoneName, geo: THREE.BufferGeometry, finish: Finish): this {
    const entry = this.parts.get(bone) ?? { solid: [], glow: [] };
    this.parts.set(bone, entry);
    entry[finish.glow ? 'glow' : 'solid'].push(paint(geo, finish.color, finish.to, finish.glow ?? 1));
    return this;
  }

  /** Adds the shape to the left bone and its mirror image to the right one. */
  pair(bone: string, geo: THREE.BufferGeometry, finish: Finish): this {
    const arm = /Arm|Hand|Shoulder/.test(bone);
    const left = geo.clone();
    // Arms run sideways in the T-pose: swing the hanging shape out to +X.
    if (arm) left.rotateZ(Math.PI / 2);
    const right = (left.index ? left.toNonIndexed() : left.clone());
    right.scale(-1, 1, 1);
    for (const name of Object.keys(right.attributes)) {
      const attr = right.attributes[name] as THREE.BufferAttribute;
      // Mirroring flips the winding, so swap two corners of every triangle.
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < attr.itemSize; k++) {
          const a = attr.getComponent(i + 1, k);
          attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
          attr.setComponent(i + 2, k, a);
        }
      }
    }
    this.add(`left${bone}` as VRMHumanBoneName, left, finish);
    this.add(`right${bone}` as VRMHumanBoneName, right, finish);
    return this;
  }

  /** Stretches everything made so far for bones whose name matches. Bone space: arms lie along X. */
  stretch(bones: RegExp, x: number, y: number, z: number): this {
    for (const [bone, { solid, glow }] of this.parts) if (bones.test(bone)) for (const geo of [...solid, ...glow]) geo.scale(x, y, z);
    return this;
  }

  /** Plate with a raised border. */
  plate(bone: string, spec: PanelSpec, finish: Finish, trim: Finish | null, trimRadius = 0.005): this {
    const put = /^[A-Z]/.test(bone) ? this.pair.bind(this) : (this.add.bind(this) as Forge['pair']);
    put(bone, panel(spec), finish);
    if (trim) put(bone, panelTrim(spec, trimRadius), trim);
    return this;
  }

  /** Attach everything to the character. Returned meshes are owned by the caller. */
  attach(vrm: VRM, solid: THREE.Material, glow: THREE.Material): THREE.Object3D[] {
    const made: THREE.Object3D[] = [];
    for (const [bone, { solid: s, glow: g }] of this.parts) {
      const node = vrm.humanoid.getNormalizedBoneNode(bone);
      if (!node) continue;
      for (const [list, material] of [[s, solid], [g, glow]] as const) {
        if (!list.length) continue;
        const geo = mergeGeometries(list);
        list.forEach((item) => item.dispose());
        geo.rotateY(Math.PI);
        const mesh = new THREE.Mesh(geo, material);
        mesh.castShadow = material === solid;
        mesh.receiveShadow = material === solid;
        node.add(mesh);
        made.push(mesh);
      }
    }
    return made;
  }

  /** Merge everything added to one bone into a loose object, e.g. a weapon. */
  static weapon(build: (add: (geo: THREE.BufferGeometry, finish: Finish) => void) => void, solid: THREE.Material, glow: THREE.Material): THREE.Group {
    const lists = { solid: [] as THREE.BufferGeometry[], glow: [] as THREE.BufferGeometry[] };
    build((geo, finish) => lists[finish.glow ? 'glow' : 'solid'].push(paint(geo, finish.color, finish.to, finish.glow ?? 1)));
    const group = new THREE.Group();
    for (const [list, material] of [[lists.solid, solid], [lists.glow, glow]] as const) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = material === solid;
      group.add(mesh);
    }
    return group;
  }
}
