import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getGlowTexture, getToonGradientMap } from './toon';
import {
  ENKA,
  getBridgeDeckHeight,
  getGroundHeight,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainOnlyHeight,
  ISLAND_RADIUS,
  isEnkanomiyaPaved,
  WATER_LEVEL,
} from './terrain';
import type { Obstacle, SkyKey } from './world';

const c = (hex: number) => new THREE.Color(hex);

/** Silver-bark subterranean ghost-trees placed on dry crags framing the vistas. */
export const ENKA_TREES = [
  { x: -13.5, z: 24.0, s: 1.15 },
  { x: 14.0, z: 23.0, s: 1.2 },
  { x: -18.5, z: 11.5, s: 1.25 },
  { x: 19.0, z: 12.0, s: 1.2 },
  { x: -17.5, z: -13.0, s: 1.1 },
  { x: 17.5, z: -13.0, s: 1.15 },
  { x: -36.0, z: -18.0, s: 1.35 },
  { x: 36.5, z: -19.0, s: 1.3 },
  { x: -35.0, z: -31.0, s: 1.25 },
  { x: 35.5, z: -30.5, s: 1.3 },
  { x: -18.5, z: -43.0, s: 1.3 },
  { x: 18.5, z: -43.0, s: 1.3 },
  { x: -42.0, z: 16.0, s: 1.4 },
  { x: 43.0, z: 15.0, s: 1.35 },
];

/** Whitenight (Day), Eclipse (Afternoon), and Evernight (Night) subterranean cavern palettes. */
export const enkanomiyaPalette: Record<'day' | 'afternoon' | 'night', Partial<SkyKey>> = {
  day: {
    top: c(0x16243e),
    mid: c(0x3383a0),
    hor: c(0xffeec9),
    fog: c(0x78aab4),
    sunCol: c(0xfff3cf),
    sunInt: 2.05,
    hemiSky: c(0xe8eef8),
    hemiGnd: c(0x3a4a62),
    hemiInt: 1.12,
    cloud: c(0xdbe4f0),
    waterShallow: c(0x34859b),
    waterDeep: c(0x133252),
    stars: 0.28,
    lantern: 1.15,
  },
  afternoon: {
    top: c(0x0f1330),
    mid: c(0x3e326e),
    hor: c(0xe59d56),
    fog: c(0x443c6a),
    sunCol: c(0xffbf75),
    sunInt: 1.58,
    hemiSky: c(0xc7b8ea),
    hemiGnd: c(0x282644),
    hemiInt: 1.02,
    cloud: c(0x8a79b8),
    waterShallow: c(0x4aa3c8),
    waterDeep: c(0x121d42),
    stars: 0.68,
    lantern: 2.05,
  },
  night: {
    top: c(0x050d22),
    mid: c(0x0d3358),
    hor: c(0x4b95ab),
    fog: c(0x22476c),
    sunCol: c(0x7dd3fc),
    sunInt: 0.98,
    hemiSky: c(0x95c5ed),
    hemiGnd: c(0x314166),
    hemiInt: 1.53,
    cloud: c(0x233863),
    waterShallow: c(0x277997),
    waterDeep: c(0x08243d),
    stars: 1.0,
    lantern: 3.25,
  },
};

function randomSource(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Merges static architectural parts into single draw-call vertex-colored meshes. */
class Batch {
  private list: THREE.BufferGeometry[] = [];

  add(
    source: THREE.BufferGeometry,
    color: number,
    place?: THREE.Matrix4,
    toColor?: (x: number, y: number, z: number, out: THREE.Color) => void
  ): void {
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
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    for (const name of Object.keys(geo.attributes)) {
      if (!/^(position|normal|uv)$/.test(name)) geo.deleteAttribute(name);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (place) geo.applyMatrix4(place);
    this.list.push(geo);
    source.dispose();
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, place?: THREE.Matrix4): void {
    const m = new THREE.Matrix4().makeTranslation(x, y, z);
    this.add(new THREE.BoxGeometry(w, h, d), color, place ? m.premultiply(place) : m);
  }

  cyl(
    rt: number,
    rb: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    color: number,
    place?: THREE.Matrix4
  ): void {
    const m = new THREE.Matrix4().makeTranslation(x, y + h / 2, z);
    this.add(new THREE.CylinderGeometry(rt, rb, h, segs), color, place ? m.premultiply(place) : m);
  }

  mesh(material: THREE.Material, castShadow = true): THREE.Mesh {
    const merged = mergeGeometries(this.list);
    this.list.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function makeTransform(x: number, y: number, z: number, yaw = 0, scale = 1): THREE.Matrix4 {
  const dummy = new THREE.Object3D();
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, yaw, 0);
  dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  return dummy.matrix.clone();
}

function safeCanvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext?.('2d');
    if (ctx) {
      paint(ctx);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }
  }
  const fallback = new THREE.DataTexture(new Uint8Array([220, 240, 255, 255]), 1, 1);
  fallback.needsUpdate = true;
  return fallback;
}

/** Procedural Byakuyakoku astrological Ouroboros & Sun-Moon seal for The Serpent's Heart floor. */
function buildSerpentSealTexture(): THREE.Texture {
  return safeCanvasTexture(512, 512, (ctx) => {
    ctx.clearRect(0, 0, 512, 512);
    const cx = 256;
    const cy = 256;

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.92)';
    for (const [r, lw] of [
      [238, 6],
      [222, 2.5],
      [176, 4.5],
      [124, 3.5],
      [68, 4],
    ]) {
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Dual interlocked Byakuyakoku triangles (Whitenight & Evernight)
    ctx.strokeStyle = 'rgba(253, 224, 138, 0.95)';
    ctx.lineWidth = 4;
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3 - Math.PI / 2;
        const px = cx + Math.cos(a) * 174;
        const py = cy + Math.sin(a) * 174;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 12 celestial spokes & rune nodes
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(253, 224, 138, 0.8)' : 'rgba(103, 232, 249, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
      ctx.lineTo(cx + Math.cos(a) * 222, cy + Math.sin(a) * 222);
      ctx.stroke();

      const rx = cx + Math.cos(a) * 199;
      const ry = cy + Math.sin(a) * 199;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(254, 240, 138, 0.95)' : 'rgba(125, 211, 252, 0.95)';
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central Helios emblem
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
    grad.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
    grad.addColorStop(0.45, 'rgba(253, 224, 71, 0.55)');
    grad.addColorStop(0.85, 'rgba(56, 189, 248, 0.35)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();
  });
}

export interface EnkanomiyaHandles {
  update: (elapsed: number) => void;
  setSky: (horizon: THREE.Color, cloud: THREE.Color, sunIntensity: number) => void;
}

export function buildEnkanomiya({
  scene,
  obstacles,
  lanternLights,
  lowQuality = false,
}: {
  lowQuality?: boolean;
  scene: THREE.Scene;
  obstacles: Obstacle[];
  lanternLights: THREE.PointLight[];
}): EnkanomiyaHandles {
  const rand = randomSource(2401);
  const timeUniform = { value: 0 };

  // Stone, dark abyssal basalt, and antique gold batches
  const stoneBatch = new Batch();
  const goldBatch = new Batch();
  const glowBatch = new Batch();

  const MARBLE = 0xd7dfec;
  const LIMESTONE = 0xb8c4d8;
  const SLATE = 0x62708a;
  const OBSIDIAN = 0x2b354b;
  const GOLD = 0xd9b468;
  const GOLD_BRIGHT = 0xf4d58d;
  const CYAN_GLOW = 0x67e8f9;
  const SOLAR_GLOW = 0xfef08a;

  /** Classical fluted Greek/Byakuyakoku column with plinth, base torus, shaft, capital, and optional broken top. */
  function addClassicalColumn(x: number, y: number, z: number, height: number, radius = 0.58, broken = false): void {
    stoneBatch.box(radius * 2.5, 0.42, radius * 2.5, x, y + 0.21, z, SLATE);
    stoneBatch.cyl(radius * 1.14, radius * 1.22, 0.28, 12, x, y + 0.42, z, MARBLE);
    for (let k=0;k<6;k+=lowQuality ? 3 : 1) {
      const a = k*Math.PI/3;
      const m = makeTransform(x,y,z,a);
      stoneBatch.box(.085,height*.61,.12,0,height*.5,radius*.935,MARBLE,m);
    }
    const shaftH = Math.max(1.0, height - 1.1);
    stoneBatch.cyl(radius * 0.88, radius, shaftH, 10, x, y + 0.7, z, LIMESTONE, undefined);
    goldBatch.cyl(radius * 0.98, radius * 0.98, 0.14, 10, x, y + 0.82, z, GOLD);
    if (!broken) {
      goldBatch.cyl(radius * 0.94, radius * 0.94, 0.14, 10, x, y + 0.7 + shaftH - 0.18, z, GOLD);
      stoneBatch.cyl(radius * 1.24, radius * 0.9, 0.34, 12, x, y + 0.7 + shaftH, z, MARBLE);
      stoneBatch.box(radius * 2.4, 0.28, radius * 2.4, x, y + 0.7 + shaftH + 0.48, z, MARBLE);
    } else {
      // Jagged tilted fracture cap
      const capM = makeTransform(x, y + 0.7 + shaftH + 0.05, z, rand() * 6.28);
      const tilt = new THREE.Matrix4().makeRotationZ(0.32);
      capM.multiply(tilt);
      stoneBatch.add(new THREE.CylinderGeometry(radius * 0.72, radius * 0.88, 0.45, 7), SLATE, capM);
    }
  }

  /** Triangular Byakuyakoku pediment gate (two columns + classical entablature + triangular gable + glowing core). */
  function addPedimentArch(cx: number, y: number, cz: number, span: number, height: number, yaw = 0): void {
    const place = makeTransform(cx, y, cz, yaw);
    const half = span / 2;
    // Left & right twin columns
    for (const sx of [-half, half]) {
      stoneBatch.box(1.5, 0.45, 1.5, sx, 0.22, 0, SLATE, place);
      stoneBatch.cyl(0.54, 0.62, height, 10, sx, 0.45, 0, MARBLE, place);
      goldBatch.cyl(0.64, 0.64, 0.18, 10, sx, height + 0.2, 0, GOLD, place);
      stoneBatch.box(1.48, 0.35, 1.48, sx, height + 0.55, 0, MARBLE, place);

      const wx = cx + Math.cos(yaw) * sx;
      const wz = cz - Math.sin(yaw) * sx;
      obstacles.push({ x: wx, z: wz, radius: 0.85 });
    }
    // Lintel & triangular gable
    const topY = height + 0.75;
    stoneBatch.box(span + 1.8, 0.55, 1.35, 0, topY + 0.27, 0, LIMESTONE, place);
    goldBatch.box(span + 1.9, 0.14, 1.42, 0, topY + 0.58, 0, GOLD, place);

    const roofRise = 1.85;
    const slopeLen = Math.hypot(half + 1.0, roofRise);
    const angle = Math.atan2(roofRise, half + 1.0);
    for (const side of [-1, 1]) {
      const m = new THREE.Matrix4()
        .makeTranslation((side * (half + 1.0)) / 2, topY + 0.65 + roofRise / 2, 0)
        .multiply(new THREE.Matrix4().makeRotationZ(-side * angle));
      stoneBatch.add(new THREE.BoxGeometry(slopeLen, 0.34, 1.42), MARBLE, m.clone().premultiply(place));
      goldBatch.add(new THREE.BoxGeometry(slopeLen, 0.1, 1.48), GOLD, m.premultiply(place));
    }
    // Recessed obsidian tympanum triangle + glowing sun-triangle emblem
    const face = new THREE.Shape([new THREE.Vector2(-half,0),new THREE.Vector2(0,1.49),new THREE.Vector2(half,0)]);
    const relief = new THREE.ExtrudeGeometry(face, {depth: 1.06, bevelEnabled:false}).translate(0,topY+0.68,-0.53);
    stoneBatch.add(relief, OBSIDIAN, place);
    for (let j=-4; j<=4; j++) {
      const xx = j*span/11;
      const medallion = new THREE.Matrix4().makeTranslation(xx, topY+0.28,0)
        .multiply(new THREE.Matrix4().makeRotationZ(Math.PI/4)).premultiply(place);
      goldBatch.add(new THREE.BoxGeometry(.23,.23,1.4),GOLD,medallion);
    }
    for (const side of [-1,1]) {
      const z = side*.57;
      const m = new THREE.Matrix4().makeTranslation(0,topY+1.29,z).premultiply(place);
      goldBatch.add(new THREE.TorusGeometry(.45,.055,4,18),GOLD_BRIGHT,m);
      glowBatch.add(new THREE.OctahedronGeometry(.28),CYAN_GLOW,m);
    }
  }

  /** Glowing Byakuyakoku stone brazier wired into dynamic lanternLights. */
  function addEssenceBrazier(x: number, y: number, z: number, withLight = false): void {
    stoneBatch.cyl(0.36, 0.48, 0.35, 8, x, y, z, SLATE);
    stoneBatch.cyl(0.22, 0.28, 0.85, 8, x, y + 0.35, z, MARBLE);
    goldBatch.cyl(0.52, 0.26, 0.34, 8, x, y + 1.2, z, GOLD);
    glowBatch.add(
      new THREE.OctahedronGeometry(0.28, 0),
      CYAN_GLOW,
      makeTransform(x, y + 1.72, z, 0.4)
    );
    if (!lowQuality && withLight && lanternLights.length < 2) {
      const pl = new THREE.PointLight(0x67e8f9, 1.4, 15);
      pl.position.set(x, y + 1.9, z);
      scene.add(pl);
      lanternLights.push(pl);
    }
  }

  // ============================================================================
  // 1. BRIDGE OF HELIOS (Arched Classical Viaduct across the Abyssal Strait)
  // ============================================================================
  const riverMidZ = getRiverCenterZ(0);
  const spanHalf = getRiverHalfWidth(0) + 2.1; // 7.8
  const bridgeSegs = 20;
  for (let i = 0; i < bridgeSegs; i++) {
    const t0 = -1 + (i / bridgeSegs) * 2;
    const t1 = -1 + ((i + 1) / bridgeSegs) * 2;
    const tm = (t0 + t1) * 0.5;
    const z0 = riverMidZ + t0 * spanHalf;
    const z1 = riverMidZ + t1 * spanHalf;
    const zm = (z0 + z1) * 0.5;
    const y0 = 0.95 + (1 - t0 * t0) * 1.1;
    const y1 = 0.95 + (1 - t1 * t1) * 1.1;
    const ym = (y0 + y1) * 0.5;
    const segLen = Math.hypot(z1-z0,y1-y0) + 0.007;
    const pitch = Math.atan2(y1 - y0, z1 - z0);

    const segM = new THREE.Matrix4()
      .makeTranslation(0, ym - 0.18, zm)
      .multiply(new THREE.Matrix4().makeRotationX(-pitch));
    stoneBatch.add(new THREE.BoxGeometry(6.3, 0.38, segLen), MARBLE, segM);
    goldBatch.add(
      new THREE.BoxGeometry(0.24, 0.4, segLen),
      GOLD,
      new THREE.Matrix4().makeTranslation(-2.75, ym - 0.17, zm).multiply(new THREE.Matrix4().makeRotationX(-pitch))
    );
    goldBatch.add(
      new THREE.BoxGeometry(0.24, 0.4, segLen),
      GOLD,
      new THREE.Matrix4().makeTranslation(2.75, ym - 0.17, zm).multiply(new THREE.Matrix4().makeRotationX(-pitch))
    );

    for (const side of [-1,1]) {
      stoneBatch.box(.34,.08,segLen,side*2.39,.17,0,SLATE,segM);
      glowBatch.box(.055,.06,segLen,side*2.39,.19,0,0x56b6cd,segM);
    }
    if (i%4 === 1) {
      const gem = segM.clone().multiply(new THREE.Matrix4().makeTranslation(0,.21,0))
        .multiply(new THREE.Matrix4().makeRotationY(Math.PI/4));
      goldBatch.box(.47,.025,.47,0,0,0,GOLD,gem);
      stoneBatch.box(.33,.03,.33,0,.006,0,OBSIDIAN,gem);
    }
    // Classical carved balustrades
    for (const sx of [-3.02, 3.02]) {
      const railM = new THREE.Matrix4()
        .makeTranslation(sx, ym + 0.42, zm)
        .multiply(new THREE.Matrix4().makeRotationX(-pitch));
      stoneBatch.add(new THREE.BoxGeometry(0.32, 0.22, segLen), MARBLE, railM);
      if (i % 2 === 0) {
        stoneBatch.cyl(0.11, 0.13, 0.52, 6, sx, ym - 0.02, zm, LIMESTONE);
      }
    }
    // Deep arch keystone ribs underneath
    stoneBatch.add(
      new THREE.BoxGeometry(5.6, 0.55, segLen * 0.95),
      SLATE,
      new THREE.Matrix4().makeTranslation(0, ym - 0.58, zm).multiply(new THREE.Matrix4().makeRotationX(-pitch))
    );
  }
  // Twin submerged bridge support piers in the Abyssal Strait
  for (const pz of [riverMidZ - 3.4, riverMidZ + 3.4]) {
    for (const px of [-2.3, 2.3]) {
      stoneBatch.cyl(0.68, 0.92, 4.2, 8, px, WATER_LEVEL - 2.4, pz, SLATE);
    }
  }
  // Bridgehead portals & glowing braziers (kept outside |x| <= 3.7 so center lane is wide open)
  for (const bz of [riverMidZ + spanHalf - 0.2, riverMidZ - spanHalf + 0.2]) {
    const by = getGroundHeight(0, bz);
    for (const bx of [-3.9, 3.9]) {
      addClassicalColumn(bx, by - 0.2, bz, 4.2, 0.48, false);
      addEssenceBrazier(bx, by + 4.0, bz, true);
      obstacles.push({ x: bx, z: bz, radius: 0.72 });
    }
  }
  // Grand north bridgehead pediment arch framing Serpent's Heart & Dainichi Mikoshi
  addPedimentArch(0, 0.95, riverMidZ - spanHalf - 0.6, 8.2, 5.4, 0);

  // ============================================================================
  // 2. THE NARROWS (South Spawn Overlook Ruined Colonnade & Inlaid Marble Avenue)
  // ============================================================================
  // Crisp inlaid marble processional flagstones & golden trim borders from spawn to Bridge of Helios
  // Follow the same slope used by the player, including the join with the bridge.
  for (let i=0;i<24;i++) {
    const z = riverMidZ + spanHalf + i + .5;
    const y0 = getTerrainOnlyHeight(0,z-.5), y1 = getTerrainOnlyHeight(0,z+.5);
    const mat = makeTransform(0,(y0+y1)*.5,z).multiply(new THREE.Matrix4().makeRotationX(-Math.atan(y1-y0)));
    const depth = Math.hypot(1,y1-y0);
    for (let j=-2;j<=2;j++) {
      stoneBatch.box(1.245,.18,depth-.018,j*1.26,-.059,0,(i+j)%3 ? LIMESTONE : MARBLE,mat);
    }
    for (const side of [-1,1]) {
      stoneBatch.box(.46,.19,depth,side*2.8,-.05,0,SLATE,mat);
      for(const u of [2.58,3.02]) goldBatch.box(.058,.1,depth,side*u,.004,0,GOLD,mat);
      if(i%2===0) glowBatch.box(.14,.04,.36,side*2.8,.04,0,0x65c5d9,mat);
    }
  }
  for (let i = 0; i < 4; i++) {
    const cz = 14.5 + i * 3.8;
    for (const sx of [-6.4, 6.4]) {
      const cy = getTerrainOnlyHeight(sx, cz);
      addClassicalColumn(sx, cy - 0.15, cz, i % 2 === 0 ? 4.8 : 3.1, 0.52, i % 2 === 1);
      obstacles.push({ x: sx, z: cz, radius: 0.75 });
    }
  }
  addEssenceBrazier(-4.8, getTerrainOnlyHeight(-4.8, 20.5), 20.5, true);
  addEssenceBrazier(4.8, getTerrainOnlyHeight(4.8, 20.5), 20.5, true);

  // ============================================================================
  // 3. CEREMONIAL MARBLE STAIRCASES (stair1 -> Serpent's Heart, stair2 -> Sanctum)
  // ============================================================================
  function addMonumentalStairs(zStart: number, zEnd: number, yStart: number, yEnd: number, width: number, steps: number): void {
    const dz = (zEnd - zStart) / steps;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sz = zStart + (i + 0.5) * dz;
      const sy = getGroundHeight(0, sz);
      stoneBatch.box(width, 0.36, Math.abs(dz) + 0.12, 0, sy - 0.16, sz, MARBLE);
      goldBatch.box(width * 0.72, 0.06, 0.14, 0, sy + 0.01, sz, GOLD);
    }
    // Stepped cheek-walls outside the walkable stair width
    const wallX = width / 2 + 0.45;
    for (const sx of [-wallX, wallX]) {
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5;
        const wz = THREE.MathUtils.lerp(zStart, zEnd, t);
        const wy = getGroundHeight(0, wz);
        stoneBatch.box(0.75, 0.95, Math.abs(zEnd - zStart) / 4.6, sx, wy + 0.22, wz, LIMESTONE);
        obstacles.push({ x: sx, z: wz, radius: 0.58 });
      }
      addEssenceBrazier(sx, yEnd + 0.45, zEnd, true);
    }
  }
  addMonumentalStairs(ENKA.stair1Start, ENKA.stair1End, 0.95, ENKA.altarHeight, 8.2, 12);
  addMonumentalStairs(ENKA.stair2Start, ENKA.stair2End, ENKA.altarHeight, ENKA.sanctumHeight, 9.2, 14);

  // ============================================================================
  // 4. THE SERPENT'S HEART (12-Pillar Ritual Dais & Glowing Ouroboros Seal)
  // ============================================================================
  const altarY = ENKA.altarHeight;
  // Outer carved marble rim segments
  const rimCount = 24;
  for (let i = 0; i < rimCount; i++) {
    const a = (i / rimCount) * Math.PI * 2;
    const rx = Math.cos(a) * (ENKA.altarRadius + 0.4);
    const rz = ENKA.altarZ + Math.sin(a) * (ENKA.altarRadius + 0.4);
    stoneBatch.add(
      new THREE.BoxGeometry(3.45, 0.42, 1.15),
      MARBLE,
      makeTransform(rx, altarY - 0.16, rz, -a + Math.PI / 2)
    );
    goldBatch.add(
      new THREE.BoxGeometry(3.48, 0.1, 0.28),
      GOLD,
      makeTransform(rx * 0.96, altarY + 0.03, ENKA.altarZ + (rz - ENKA.altarZ) * 0.96, -a + Math.PI / 2)
    );
  }

  // Glowing astrological floor seal disc
  const sealTex = buildSerpentSealTexture();
  const sealMat = new THREE.MeshBasicMaterial({
    map: sealTex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sealDisc = new THREE.Mesh(new THREE.CircleGeometry(ENKA.altarRadius - 0.6, 48).rotateX(-Math.PI / 2), sealMat);
  sealDisc.position.set(0, altarY + 0.045, ENKA.altarZ);
  scene.add(sealDisc);

  // 12 monumental perimeter columns (leaving N, S, E, W processional axes completely clear!)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12; // offset by 15° so 0°, 90°, 180°, 270° axes stay wide open!
    const px = Math.cos(a) * (ENKA.altarRadius + 0.35);
    const pz = ENKA.altarZ + Math.sin(a) * (ENKA.altarRadius + 0.35);
    const broken = i % 3 === 1;
    const h = broken ? 4.4 + (i % 2) * 1.1 : 6.8;
    addClassicalColumn(px, altarY, pz, h, 0.62, broken);
    obstacles.push({ x: px, z: pz, radius: 0.88 });

    // Connect adjacent intact pairs with elevated classical stone architraves
    const nextBroken = (i + 1) % 3 === 1;
    if (!broken && !nextBroken) {
      const a2 = ((i + 1) / 12) * Math.PI * 2 + Math.PI / 12;
      const nx = Math.cos(a2) * (ENKA.altarRadius + 0.35);
      const nz = ENKA.altarZ + Math.sin(a2) * (ENKA.altarRadius + 0.35);
      const mx = (px + nx) * 0.5;
      const mz = (pz + nz) * 0.5;
      const span = Math.hypot(nx - px, nz - pz) + 0.9;
      const yaw = Math.atan2(nx - px, nz - pz);
      stoneBatch.add(
        new THREE.BoxGeometry(1.15, 0.72, span),
        LIMESTONE,
        makeTransform(mx, altarY + 7.25, mz, yaw)
      );
      goldBatch.add(
        new THREE.BoxGeometry(1.22, 0.16, span + 0.05),
        GOLD,
        makeTransform(mx, altarY + 7.66, mz, yaw)
      );
    }

    // Toppled column drum outside broken pillars (well outside arena combat circle)
    if (broken) {
      const ox = Math.cos(a) * (ENKA.altarRadius + 2.7);
      const oz = ENKA.altarZ + Math.sin(a) * (ENKA.altarRadius + 2.7);
      const oy = getTerrainOnlyHeight(ox, oz);
      const drumM = makeTransform(ox, oy + 0.45, oz, a + 0.5).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
      stoneBatch.add(new THREE.CylinderGeometry(0.52, 0.54, 2.3, 10), LIMESTONE, drumM);
    }
  }

  // ============================================================================
  // 5. TEMPLE OF EVERNIGHT (East & West Archive Wings + Broken Aqueducts)
  // ============================================================================
  for (const side of [-1, 1]) {
    const wx = side * 25;
    const wz = ENKA.altarZ;
    const wy = ENKA.altarHeight;

    // Stepped classical archive temple podium
    stoneBatch.box(13.5, 0.55, 15.5, wx, wy - 0.25, wz, LIMESTONE);
    for (const edge of [-1,1]) goldBatch.box(13.5,0.1,0.16,wx,wy,wz+edge*7.58,GOLD);

    // Temple pediment facing inward toward Serpent's Heart
    addPedimentArch(wx - side * 5.8, wy, wz, 6.4, 5.0, side * (Math.PI / 2));

    // Side colonnades & ancient stone archive steles
    for (const dz of [-5.8, -2.0, 2.0, 5.8]) {
      const colX = wx + side * 4.8;
      addClassicalColumn(colX, wy, wz + dz, dz === 5.8 ? 3.5 : 5.2, 0.5, dz === 5.8);
      obstacles.push({ x: colX, z: wz + dz, radius: 0.75 });

      // Archive stele monoliths
      const stX = wx + side * 1.4;
      stoneBatch.box(0.45, 2.35, 1.15, stX, wy + 1.15, wz + dz, OBSIDIAN);
      goldBatch.box(0.5, 0.12, 1.2, stX, wy + 2.32, wz + dz, GOLD);
      glowBatch.box(0.52, 0.9, 0.16, stX, wy + 1.2, wz + dz, CYAN_GLOW);
      obstacles.push({ x: stX, z: wz + dz, radius: 0.72 });
    }
    addEssenceBrazier(wx - side * 2.2, wy, wz, true);

    // Soaring broken stone aqueduct arches framing the flanks (z = -6..-15, x = ±30)
    const aqX = side * 31;
    for (let k = 0; k < 4; k++) {
      const aqZ = -7 - k * 6.5;
      const ay = getTerrainOnlyHeight(aqX, aqZ);
      stoneBatch.box(1.9, 8.8 - k * 0.7, 1.9, aqX, ay + 4.1 - k * 0.35, aqZ, SLATE);
      goldBatch.box(2.05, 0.25, 2.05, aqX, ay + 8.3 - k * 0.7, aqZ, GOLD);
      if (k < 3) {
        stoneBatch.box(1.5, 1.1, 6.6, aqX, ay + 8.1 - k * 0.65, aqZ - 3.25, LIMESTONE);
      }
      obstacles.push({ x: aqX, z: aqZ, radius: 1.25 });
    }
  }

  // ============================================================================
  // 6. TRIANGULAR DAY/NIGHT MECHANISMS (Levitating Rotating Prism Cores)
  // ============================================================================
  const mechanismCores: { mesh: THREE.Object3D; baseY: number }[] = [];
  const mechanismRings: { mesh: THREE.Object3D; baseY: number }[] = [];
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });

  const mechanismSpots = [
    { x: -5.4, z: 18.0 },
    { x: 5.4, z: 18.0 },
    { x: -7.4, z: -15.0 },
    { x: 7.4, z: -15.0 },
    { x: -8.2, z: -44.5 },
    { x: 8.2, z: -44.5 },
  ];
  for (const ms of mechanismSpots) {
    const my = getTerrainOnlyHeight(ms.x, ms.z);
    // Triangular stone tripod pedestal
    const baseTri = new THREE.CylinderGeometry(0.65, 0.95, 0.85, 3);
    stoneBatch.add(baseTri, OBSIDIAN, makeTransform(ms.x, my + 0.42, ms.z, 0.5));
    const midTri = new THREE.CylinderGeometry(0.82, 0.52, 0.32, 3);
    goldBatch.add(midTri, GOLD, makeTransform(ms.x, my + 0.98, ms.z, 0.5));

    // Levitating crystal prism + orbiting gold ring
    const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), coreMat);
    const baseY = my + 1.88;
    prism.position.set(ms.x, baseY, ms.z);
    prism.scale.set(0.85, 1.35, 0.85);
    scene.add(prism);
    mechanismCores.push({ mesh: prism, baseY });

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 6, 24), ringMat);
    ring.position.copy(prism.position);
    scene.add(ring);
    mechanismRings.push({ mesh: ring, baseY });

    obstacles.push({ x: ms.x, z: ms.z, radius: 0.9 });
  }

  // Dainichi Sanctum Esplanade balustrade & flanking monoliths (z = -41..-50)
  for (const sx of [-11.5, 11.5]) {
    for (let i = 0; i < 3; i++) {
      const sz = -42.5 - i * 3.4;
      addClassicalColumn(sx, ENKA.sanctumHeight, sz, 6.2, 0.58, false);
      obstacles.push({ x: sx, z: sz, radius: 0.85 });
    }
  }
  addPedimentArch(0, ENKA.sanctumHeight, -49.2, 10.2, 6.6, 0);

  // ============================================================================
  // 7. COLOSSAL DAINICHI MIKOSHI (Artificial Sun Tower at (0, -62), ~54m tall!)
  // ============================================================================
  const ty = ENKA.sanctumHeight - 0.3;
  const tz = ENKA.towerZ;

  // Multi-tiered octagonal stone & obsidian citadel plinth
  stoneBatch.cyl(11.5, 11.9, 4.5, 8, 0, ty - 1.0, tz, OBSIDIAN);
  goldBatch.cyl(12.4, 12.4, 0.35, 8, 0, ty + 3.5, tz, GOLD);
  stoneBatch.cyl(10.0, 11.6, 5.5, 8, 0, ty + 3.8, tz, MARBLE);
  goldBatch.cyl(10.2, 10.2, 0.38, 8, 0, ty + 9.3, tz, GOLD);
  stoneBatch.cyl(8.2, 9.6, 5.2, 8, 0, ty + 9.6, tz, LIMESTONE);
  goldBatch.cyl(8.5, 8.5, 0.42, 8, 0, ty + 14.8, tz, GOLD_BRIGHT);

  // 8 soaring outer buttress ribs framing the open Helios Sun Chamber (y = ty+15 .. ty+35)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 7.4;
    const bx = Math.cos(a) * r;
    const bz = tz + Math.sin(a) * r;

    // Lower flying buttress fin
    const finM = makeTransform(Math.cos(a) * 10.8, ty + 7.5, tz + Math.sin(a) * 10.8, -a + Math.PI / 2);
    stoneBatch.add(new THREE.BoxGeometry(1.3, 13.5, 3.8), SLATE, finM);
    goldBatch.add(new THREE.BoxGeometry(1.38, 0.4, 3.95), GOLD, makeTransform(Math.cos(a) * 10.8, ty + 14.2, tz + Math.sin(a) * 10.8, -a + Math.PI / 2));

    // Tall hollow-cage sanctuary pier
    stoneBatch.cyl(0.82, 1.05, 19.5, 8, bx, ty + 15.0, bz, MARBLE);
    goldBatch.cyl(0.95, 0.95, 0.45, 8, bx, ty + 24.5, bz, GOLD_BRIGHT);
    goldBatch.cyl(0.92, 0.92, 0.45, 8, bx, ty + 33.8, bz, GOLD_BRIGHT);
  }

  for (let j=0;j<16;j++) {
    const a = Math.PI*j/8;
    const m=makeTransform(0,ty,tz,a);
    stoneBatch.box(.81,5.42,.64,0,6.42,10.78,SLATE,m);
    glowBatch.box(.12,3.67,.12,0,6.42,11.12,0x78c5d9,m);
    if (j%2) {
      stoneBatch.cyl(.12,.62,6.4,5,0,36.8,7.64,LIMESTONE,m);
      goldBatch.cyl(.01,.29,2.1,5,0,42.8,7.64,GOLD_BRIGHT,m);
      glowBatch.box(.24,10,.25,0,25,7.98,0xffda83,m);
    }
  }
  // Upper entablature crown, 4 cardinal triangular gables, and soaring celestial spire (y = ty+34.5 .. ty+53)
  stoneBatch.cyl(8.6, 7.9, 2.6, 8, 0, ty + 34.5, tz, MARBLE);
  goldBatch.cyl(8.8, 8.8, 0.45, 8, 0, ty + 37.1, tz, GOLD_BRIGHT);
  stoneBatch.cyl(5.4, 7.6, 5.2, 8, 0, ty + 37.5, tz, OBSIDIAN);
  goldBatch.cyl(5.6, 5.6, 0.38, 8, 0, ty + 42.7, tz, GOLD);
  stoneBatch.cyl(0.25, 3.6, 11.5, 8, 0, ty + 43.0, tz, MARBLE);
  goldBatch.cyl(0.12, 1.1, 4.5, 8, 0, ty + 52.5, tz, GOLD_BRIGHT);

  // Block walking through the massive tower base while keeping Dainichi Sanctum (z >= -49) clear
  obstacles.push({ x: 0, z: tz, radius: 11.9 });

  // Animated Helios Artificial Sun Core + 3 Counter-Rotating Celestial Astrolabe Rings + Divine Light Beam
  const heliosY = ty + 25.0;
  const heliosGroup = new THREE.Group();
  heliosGroup.position.set(0, heliosY, tz);
  scene.add(heliosGroup);

  const heliosCoreMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false });
  const heliosCore = new THREE.Mesh(new THREE.SphereGeometry(2.75, 24, 24), heliosCoreMat);
  heliosGroup.add(heliosCore);

  const glowTex = getGlowTexture();
  const heliosHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color(1.0, 0.88, 0.48),
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const heliosHalo = new THREE.Sprite(heliosHaloMat);
  heliosHalo.scale.set(22, 22, 1);
  heliosGroup.add(heliosHalo);

  const heliosOuterHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color(0.38, 0.78, 1.0),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const heliosOuterHalo = new THREE.Sprite(heliosOuterHaloMat);
  heliosOuterHalo.scale.set(47, 47, 1);
  heliosGroup.add(heliosOuterHalo);

  // Vertical divine light beam piercing through Dainichi Mikoshi
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const lightBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.74, 137, 12, 1, true), beamMat);
  lightBeam.position.set(0, heliosY + 44, tz);
  scene.add(lightBeam);

  const astrolabeRingMat = new THREE.MeshStandardMaterial({
    color: GOLD_BRIGHT,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85,
    metalness: 0.65,
    roughness: 0.25,
  });
  const astrolabeRings: THREE.Mesh[] = [];
  for (const [rad, tube, rx, rz] of [
    [4.2, 0.16, 0.35, 0.1],
    [5.35, 0.14, -0.55, 0.42],
    [6.4, 0.12, 0.18, -0.68],
  ]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 8, 48), astrolabeRingMat);
    ring.rotation.set(rx, 0, rz);
    heliosGroup.add(ring);
    astrolabeRings.push(ring);
  }

  const heliosLight = new THREE.PointLight(0xffe8a3, 3.8, 110, 1.2);
  heliosLight.position.set(0, heliosY, tz + 9);
  if (!lowQuality) scene.add(heliosLight);

  // ============================================================================
  // 8. 8 FLOATING ABYSSAL SUB-ISLANDS & GIANT CATENARY CHAINS
  // ============================================================================
  const chainTransforms: THREE.Matrix4[] = [];
  const outerIslands = [
    { angle: -0.52, dist: 112, y: 12, scale: 1.15, anchorX: -28, anchorZ: -44, anchorY: 7.5 },
    { angle: 0.52, dist: 114, y: 13, scale: 1.2, anchorX: 28, anchorZ: -44, anchorY: 7.5 },
    { angle: -1.08, dist: 118, y: 8, scale: 1.05, anchorX: -52, anchorZ: -22, anchorY: 4.0 },
    { angle: 1.08, dist: 120, y: 9, scale: 1.1, anchorX: 52, anchorZ: -22, anchorY: 4.0 },
    { angle: -1.75, dist: 115, y: 6, scale: 0.95, anchorX: -58, anchorZ: 12, anchorY: 3.2 },
    { angle: 1.75, dist: 116, y: 7, scale: 1.0, anchorX: 58, anchorZ: 12, anchorY: 3.2 },
    { angle: -2.55, dist: 128, y: 15, scale: 1.25, anchorX: -8, anchorZ: tz, anchorY: ty + 15 },
    { angle: 2.55, dist: 128, y: 15, scale: 1.25, anchorX: 8, anchorZ: tz, anchorY: ty + 15 },
  ];

  // Note: angle 0 is +Z, angle PI is -Z; adjust so last two flank Dainichi Mikoshi in -Z!
  const islandAngles = [
    -Math.PI * 0.78,
    Math.PI * 0.78,
    -Math.PI * 0.58,
    Math.PI * 0.58,
    -Math.PI * 0.34,
    Math.PI * 0.34,
    -Math.PI * 0.91,
    Math.PI * 0.91,
  ];

  for (let idx = 0; idx < outerIslands.length; idx++) {
    const isl = outerIslands[idx];
    const ang = islandAngles[idx];
    const ix = Math.sin(ang) * isl.dist;
    const iz = Math.cos(ang) * isl.dist;
    const iy = isl.y;
    const r = 9.5 * isl.scale;

    // Inverted jagged stone spire island body
    stoneBatch.cyl(r, r * 0.88, 2.2, 7, ix, iy - 2.2, iz, LIMESTONE);
    const spire = new THREE.ConeGeometry(r * 0.9, 17 * isl.scale, 7);
    spire.rotateX(Math.PI);
    stoneBatch.add(spire, OBSIDIAN, makeTransform(ix, iy - 2.2 - (17 * isl.scale) / 2, iz, idx * 0.9));

    // Ruined Greek columns + beacon on top of floating island
    addClassicalColumn(ix - r * 0.38, iy, iz, 5.2 * isl.scale, 0.55, idx % 2 === 0);
    addClassicalColumn(ix + r * 0.38, iy, iz, 6.4 * isl.scale, 0.55, false);
    goldBatch.box(r * 0.95, 0.5, 1.1, ix, iy + 6.7 * isl.scale, iz, GOLD);
    glowBatch.add(new THREE.OctahedronGeometry(0.95, 0), SOLAR_GLOW, makeTransform(ix, iy + 2.4, iz, idx));

    // Giant catenary chain links spanning the abyssal void
    const start = new THREE.Vector3(isl.anchorX, isl.anchorY, isl.anchorZ);
    const end = new THREE.Vector3(ix, iy - 1.2, iz);
    const links = Math.ceil(start.distanceTo(end)/2.78);
    for (let k = 0; k < links; k++) {
      const t = (k + 0.5) / links;
      const p = new THREE.Vector3().lerpVectors(start, end, t);
      p.y -= Math.sin(t * Math.PI) * 5.2; // realistic heavy catenary sag
      const dir = new THREE.Vector3().subVectors(end, start);
      dir.y -= 5.2 * Math.PI * Math.cos(t * Math.PI);
      dir.normalize();
      const dummy = new THREE.Object3D();
      dummy.position.copy(p);
      dummy.lookAt(p.clone().add(dir));
      dummy.rotateZ(k % 2 === 0 ? 0 : Math.PI / 2);
      dummy.scale.set(1.15, 0.72, 1.85);
      dummy.updateMatrix();
      chainTransforms.push(dummy.matrix.clone());
    }
  }

  // Build the cavern in several layers so landmarks stay readable through the mist.
  const horizon = new Batch();
  const strata = randomSource(873);
  for(let i=0;i<154;i++) {
    const a=i*2.4;
    const r=115+strata()*88;
    const x=r*Math.cos(a),z=r*Math.sin(a);
    const height=16+strata()*65;
    const width=6+strata()*18;
    const m=makeTransform(x,height/2-14,z,a).multiply(new THREE.Matrix4().makeRotationZ((strata()-.5)*.39));
    horizon.add(new THREE.CylinderGeometry(width*.47,width,height,6),i%3?0x101e36:0x143350,m);
    horizon.add(new THREE.ConeGeometry(width*.64,17+strata()*38,5).rotateX(Math.PI),0x112540,makeTransform(x,67+strata()*40,z,a));
  }
  for (const side of [-1,1]) {
    for(let i=0;i<11;i++) {
      const x=side*(24+8*i),z=-76+Math.sin(i*.64)*8;
      const h=24+Math.cos(i*.65)*6;
      horizon.box(3, h+8,4,x,h/2-4,z,SLATE);
      horizon.box(4.5,1.15,5,x,h-1,z,LIMESTONE);
      if (i<10 && i!==2 && i!==7) {
        const next = new THREE.Vector3(x+side*8,24+Math.cos((i+1)*.65)*6,z-8*Math.sin(i*.64)+Math.sin((i+1)*.64)*8);
        const from = new THREE.Vector3(x,h,z);
        const span = next.clone().sub(from);
        const frame = new THREE.Matrix4().makeRotationFromQuaternion(
          new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),span.clone().normalize()));
        frame.setPosition(from.lerp(next,.5));
        // Stone voussoirs under each surviving span.
        for(let k=0;k<9;k++) {
          const v=(k+.5)*Math.PI/9;
          const joint=frame.clone().multiply(new THREE.Matrix4().makeTranslation(0,-3.75+Math.sin(v)*2.75,3*Math.cos(v)))
            .multiply(new THREE.Matrix4().makeRotationX(-Math.PI/2+v));
          horizon.box(3.2,.88,1.26,0,0,0,LIMESTONE,joint);
        }
        horizon.box(4,1.6,span.length()+.4,0,0,0,SLATE,frame);
        horizon.box(4.3,.23,span.length(),0,.9,0,0x8db9ca,frame);
      }
    }
    // Long tapered rock splinters and fragments hanging beneath the outer isles.
    for(let j=0;j<62;j++){
      const angle=strata()*Math.PI*2;
      const x=side*(j%2?36:77)+Math.cos(angle)*strata()*12;
      const z=(j%2?-123:-86)+Math.sin(angle)*8;
      const h=4+strata()*16;
      horizon.cyl(1+strata()*2.6,.08,h,5,x,13-h,z,OBSIDIAN);
    }
  }
  // Light streaks form a curtain of falling water behind the sanctuary.
  const falls = new Batch();
  for (const side of [-1,1]) for (const k of [1,5,8]) {
    const x=side*(24+8*k), z=-76+Math.sin(k*.64)*8+2.6;
    const h=24+Math.cos(k*.65)*6-1;
    falls.box(2.16,h+5,.1,x,(h-5)/2,z,0xffffff);
  }
  scene.add(falls.mesh(new THREE.ShaderMaterial({
    uniforms:{uTime:timeUniform}, transparent:true, depthWrite:false,
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv; uniform float uTime;
      void main(){
        float x=vUv.x, y=vUv.y;
        float lines=.52+.25*sin(x*61.+y*2.)+.12*sin(x*125.);
        float speed=sin(y*32.+uTime*4.+x*17.);
        float fade=smoothstep(.17,.65,y)*smoothstep(0.,.17,min(x,1.-x));
        gl_FragColor=vec4(.21,.74,.92,fade*(lines+speed*.13)*.68);
      }`
  }),false));
  scene.add(horizon.mesh(new THREE.MeshLambertMaterial({vertexColors:true}),false));
  const chainGeo = new THREE.TorusGeometry(0.95, 0.22, lowQuality ? 3 : 4, lowQuality ? 7 : 10);
  chainGeo.rotateY(Math.PI / 2);
  const chainMesh = new THREE.InstancedMesh(
    chainGeo,
    new THREE.MeshToonMaterial({ color: 0x3b455e, gradientMap: getToonGradientMap() }),
    chainTransforms.length
  );
  chainTransforms.forEach((m, i) => chainMesh.setMatrixAt(i, m));
  chainMesh.instanceMatrix.needsUpdate = true;
  scene.add(chainMesh);

  // ============================================================================
  // 9. SILVER-BARK GHOST-TREES & BIOLUMINESCENT ABYSSAL CRYSTALS
  // ============================================================================
  // A canopy of silver coral, with thin branch tips and hanging light.
  const ghostCrownBatch = new Batch();
  const flora = randomSource(98625);
  const up = new THREE.Vector3(0,1,0);
  function branch(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: number) {
    const axis = b.clone().sub(a);
    const mat = new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(up,axis.clone().normalize()));
    mat.setPosition(a.clone().lerp(b,.5));
    stoneBatch.add(new THREE.CylinderGeometry(radius*.55,radius,axis.length()+.04,5), color,mat);
  }
  const trees = [...ENKA_TREES, {x:-10,z:16,s:1.4},{x:11,z:16.2,s:1.33}];
  for (const gt of trees) {
    const foot = new THREE.Vector3(gt.x,getTerrainOnlyHeight(gt.x,gt.z)-.1,gt.z);
    const crown = foot.clone().add(new THREE.Vector3(.38,2.3,.2).multiplyScalar(gt.s));
    branch(foot,crown,.45*gt.s,0x92aecd);
    for(let b=0;b<(lowQuality ? 5 : 8);b++) {
      const a = b*2.399 + gt.x;
      const r = (1.5+flora()*1.9)*gt.s;
      const elbow = crown.clone().add(new THREE.Vector3(Math.cos(a)*r*.56,gt.s*(.45+flora()),Math.sin(a)*r*.56));
      const tip = crown.clone().add(new THREE.Vector3(Math.cos(a)*r,(1.1+flora()*2.7)*gt.s,Math.sin(a)*r));
      branch(crown,elbow,.22*gt.s,0xa6c6da);
      branch(elbow,tip,.13*gt.s,0xd6e9ec);
      for(let j=0;j<(lowQuality ? 3 : 4);j++) {
        const u = a+j*1.8;
        const end = tip.clone().add(new THREE.Vector3(Math.cos(u),.1+flora(),Math.sin(u)).multiplyScalar(.88*gt.s));
        branch(tip,end,.065*gt.s,0xb0dddf);
        const mat = makeTransform(end.x,end.y,end.z,u).scale(new THREE.Vector3(1.16,.28+flora()*.3,.94).multiplyScalar(gt.s));
        ghostCrownBatch.add(new THREE.IcosahedronGeometry(1,0),j%2?0x649cb6:0x80cfce,mat);
        if (j%2) {
          const len = (.48+flora()*1.84)*gt.s;
          ghostCrownBatch.cyl(.052,.01,len,3,end.x,end.y-len,end.z,0x50b2b7);
          glowBatch.add(new THREE.OctahedronGeometry(.074),0x86efef,makeTransform(end.x,end.y-len,end.z));
        }
      }
    }
    obstacles.push({x:gt.x,z:gt.z,radius:.62*gt.s});
  }

  // Fan-shaped ground cover, shaded roots, small luminous flowers. One GPU batch.
  const spray = new THREE.BufferGeometry();
  const blades: number[] = [], shades: number[] = [];
  for(let i=0;i<9;i++) {
    const a=i*2.4,r=.22+flora()*.53,h=.32+flora()*.61;
    const x=Math.cos(a),z=Math.sin(a);
    blades.push(-.095*z,0,.095*x,.095*z,0,-.095*x,r*x,h,r*z);
    shades.push(.07,.17,.21,.12,.24,.26,.82,1,1);
  }
  spray.setAttribute('position',new THREE.Float32BufferAttribute(blades,3));
  spray.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
  const fans = new THREE.InstancedMesh(spray,new THREE.MeshBasicMaterial({side:THREE.DoubleSide,vertexColors:true}),2300);
  let n=0;
  for(let i=0;i<(lowQuality ? 183 : 410);i++) {
    const side = i%2?1:-1;
    const cx=side*(i<80?3.7+flora()*4:5+flora()*48);
    const cz=i<80?8+flora()*23:flora()*95-58;
    for(let j=0;j<7 && n<fans.instanceMatrix.count;j++) {
      const x=cx+flora()*3-1.5,z=cz+flora()*3-1.5;
      if(Math.abs(x)<3.26 || (z<7 && isEnkanomiyaPaved(x,z)) || Math.abs(z-getRiverCenterZ(x))<getRiverHalfWidth(x)+.6) continue;
      const y=getTerrainOnlyHeight(x,z);
      const size=.32+flora()*.92;
      fans.setMatrixAt(n,makeTransform(x,y-.08,z,flora()*6,size));
      fans.setColorAt(n++,c(i%5===0?0x7979b8:i%3?0x2f8993:0x4cb6b6));
      if(j===0) {
        const m=makeTransform(x,y+.38*size,z,.3,size);
        ghostCrownBatch.cyl(.025,.035,.47,4,0,-.42,0,0x4f9e98,m);
        glowBatch.cyl(.108,.038,.16,5,0,0,0,i%3?0x93ffff:0xe4b1ff,m);
      }
    }
  }
  fans.count=n;
  scene.add(fans);
  // Instanced bioluminescent abyssal crystals sprouting along riverbanks & crags
  const crystalCount = 190;
  const crystalGeo = new THREE.ConeGeometry(0.22, 1.15, 5);
  crystalGeo.translate(0, 0.5, 0);
  const crystalMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const crystals = new THREE.InstancedMesh(crystalGeo, crystalMat, crystalCount);
  const crystalColors = [0x236990, 0x4eb3bc, 0x5977bc, 0x986fbc, 0x4a95aa];
  const cDummy = new THREE.Object3D();
  let placed = 0;
  for (let attempt = 0; attempt < 700 && placed < crystalCount; attempt++) {
    const a = rand() * Math.PI * 2;
    const r = 8 + rand() * (ISLAND_RADIUS - 11);
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    if (isEnkanomiyaPaved(cx, cz)) continue;
    if (Math.abs(cz - getRiverCenterZ(cx)) < getRiverHalfWidth(cx) + 0.5) continue;
    const cy = getTerrainOnlyHeight(cx, cz);
    cDummy.position.set(cx, cy - 0.1, cz);
    cDummy.rotation.set((rand() - 0.5) * 0.45, rand() * Math.PI * 2, (rand() - 0.5) * 0.45);
    const sc = 0.18 + rand() * 0.6;
    cDummy.scale.set(sc, sc * (0.85 + rand() * 0.7), sc);
    cDummy.updateMatrix();
    crystals.setMatrixAt(placed, cDummy.matrix);
    crystals.setColorAt(placed, c(crystalColors[placed % crystalColors.length]));
    placed++;
  }
  while (placed < crystalCount) {
    cDummy.scale.setScalar(0.0001);
    cDummy.position.set(0, -50, 0);
    cDummy.updateMatrix();
    crystals.setMatrixAt(placed, cDummy.matrix);
    crystals.setColorAt(placed, c(0x38bdf8));
    placed++;
  }
  crystals.instanceMatrix.needsUpdate = true;
  scene.add(crystals);

  // Batch the static architecture by material.
  // Leave walkable corridors between the archive towers.
  for (const side of [-1,1]) {
    for (const z of [-51,-46,-41]) {
      const x=side*(23+Math.sin(z)*2);
      const y=getTerrainOnlyHeight(x,z);
      const h=z===-46?12:8;
      addClassicalColumn(x,y,z,h,.88,z===-41);
      obstacles.push({x,z,radius:1.04});
    }
    for (let i=0;i<6;i++) {
      const x=side*(14+i*7.4),z=-59+Math.sin(i*2)*6;
      const y=getTerrainOnlyHeight(x,z);
      const height=14+Math.sin(i*1.8)*5.6;
      stoneBatch.box(4.8,height,4.8,x,y+height*.5,z,SLATE);
      stoneBatch.box(5.6,.62,5.6,x,y+height,z,LIMESTONE);
      for(const u of [-1,0,1]) {
        stoneBatch.box(.8,height*.68,.24,x+u*1.27,y+height*.56,z+2.42,OBSIDIAN);
        glowBatch.box(.15,height*.5,.11,x+u*1.27,y+height*.56,z+2.58,0x5496b3);
      }
      obstacles.push({x,z,radius:2.86});
    }
  }
  const stoneTex = safeCanvasTexture(256,256,ctx => {
    const noise = randomSource(314);
    ctx.fillStyle = '#dde1e6';
    ctx.fillRect(0,0,256,256);
    for (let i=0;i<500;i++) {
      ctx.fillStyle = i%3 ? 'rgba(81,107,139,.045)' : 'rgba(255,253,235,.1)';
      ctx.fillRect(noise()*256,noise()*256,noise()*26+2,noise()*9+2);
    }
    for(let i=0;i<9;i++){
      let x=noise()*256, y=noise()*256;
      ctx.strokeStyle='rgba(105,131,155,.22)';
      ctx.lineWidth=.65;
      ctx.beginPath();ctx.moveTo(x,y);
      for(let n=0;n<9;n++){x+=noise()*9-1;y+=noise()*14-6;ctx.lineTo(x,y);}
      ctx.stroke();
    }
  });
  stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
  stoneTex.repeat.set(1,2);
  stoneTex.needsUpdate = true;
  scene.add(
    stoneBatch.mesh(
      new THREE.MeshToonMaterial({
        name: 'Ashlar', map: stoneTex,
        vertexColors: true,
        gradientMap: getToonGradientMap(),
      })
    )
  );
  scene.add(
    goldBatch.mesh(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.55,
        roughness: 0.32,
        emissive: 0x5c4214,
        emissiveIntensity: 0.35,
      })
    )
  );
  const ruinGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  scene.add(glowBatch.mesh(ruinGlowMat, false));

  const ghostCrownMat = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: getToonGradientMap(),
    emissive: 0x367e9e,
    emissiveIntensity: 0.19,
  });
  scene.add(ghostCrownBatch.mesh(ghostCrownMat, false));

  // ============================================================================
  // 10. SUBTERRANEAN ABYSSAL VOID SEA / SWIRLING CAVERN MIST
  // ============================================================================
  const voidUniforms = {
    uTime: timeUniform,
    uDeep: { value: c(0x040817) },
    uGlow: { value: c(0x1e40af) },
  };
  const voidMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: voidUniforms,
    vertexShader: `
      varying vec2 vWorldXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uGlow;
      varying vec2 vWorldXZ;
      void main() {
        float r = length(vWorldXZ);
        float swirl = sin(vWorldXZ.x * 0.035 + uTime * 0.35) * cos(vWorldXZ.y * 0.035 - uTime * 0.28);
        float ring = sin(r * 0.08 - uTime * 0.6) * 0.5 + 0.5;
        vec3 col = mix(uDeep, uGlow, clamp(swirl * 0.45 + ring * 0.35, 0.0, 1.0));
        float hole = smoothstep(${(ISLAND_RADIUS - 14).toFixed(1)}, ${(ISLAND_RADIUS + 8).toFixed(1)}, r);
        float fade = 1.0 - smoothstep(170.0, 295.0, r);
        gl_FragColor = vec4(col, hole * fade * 0.82);
      }
    `,
  });
  const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), voidMat);
  voidPlane.position.y = -7.6;
  scene.add(voidPlane);

  // ============================================================================
  // 11. SPECTRAL SPIRIT MANTA RAYS ("Ghostfish" gliding around Enkanomiya)
  // ============================================================================
  const mantaMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mantaCoreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  interface SpiritRay {
    root: THREE.Group;
    wingL: THREE.Mesh;
    wingR: THREE.Mesh;
    centerZ: number;
    rx: number;
    rz: number;
    baseY: number;
    speed: number;
    phase: number;
  }

  const spiritRays: SpiritRay[] = [];
  const wingGeoL = new THREE.BufferGeometry();
  wingGeoL.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.95,
        -2.25, 0.12, -0.15,
        0, 0, -0.95,
        0, 0, -0.95,
        -2.25, 0.12, -0.15,
        -0.85, -0.05, -1.45,
      ],
      3
    )
  );
  wingGeoL.computeVertexNormals();

  const wingGeoR = new THREE.BufferGeometry();
  wingGeoR.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.95,
        0, 0, -0.95,
        2.25, 0.12, -0.15,
        0, 0, -0.95,
        0.85, -0.05, -1.45,
        2.25, 0.12, -0.15,
      ],
      3
    )
  );
  wingGeoR.computeVertexNormals();

  for (let i = 0; i < (lowQuality ? 5 : 10); i++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 5).rotateX(Math.PI / 2), mantaCoreMat);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 2.6, 5).rotateX(Math.PI / 2), mantaMat);
    tail.position.z = -2.1;
    const wingL = new THREE.Mesh(wingGeoL, mantaMat);
    const wingR = new THREE.Mesh(wingGeoR, mantaMat);
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: i % 2 === 0 ? 0x38bdf8 : 0xa78bfa,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    aura.scale.set(2.4, 2.4, 1);

    const sc = 0.52 + (i % 4) * 0.17;
    root.scale.setScalar(sc);
    root.add(body, tail, wingL, wingR, aura);
    scene.add(root);

    spiritRays.push({
      root,
      wingL,
      wingR,
      centerZ: i < 4 ? ENKA.towerZ + 6 : i < 8 ? ENKA.altarZ : -1.5,
      rx: 18 + (i % 5) * 8,
      rz: 12 + (i % 4) * 6,
      baseY: i < 4 ? 22 + (i % 3) * 5 : 10.5 + (i % 4) * 3.2,
      speed: 0.18 + (i % 3) * 0.05,
      phase: (i / 10) * Math.PI * 2,
    });
  }

  // ============================================================================
  // 12. 460 RISING BIOLUMINESCENT ABYSSAL SPIRIT MOTES (GPU Vertex Shader)
  // ============================================================================
  const MOTE_COUNT = lowQuality ? 260 : 650;
  const moteSeeds = new Float32Array(MOTE_COUNT * 4);
  for (let i = 0; i < MOTE_COUNT; i++) {
    moteSeeds.set([(rand() * 2 - 1) * 78, rand(), (rand() * 2 - 1) * 82 - 8, rand()], i * 4);
  }
  const moteGeo = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTE_COUNT * 3), 3))
    .setAttribute('seed', new THREE.BufferAttribute(moteSeeds, 4));
  const moteMat = new THREE.PointsMaterial({
    map: glowTex,
    color: 0x7dd3fc,
    size: 0.34,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  moteMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 seed;\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `
        float t = fract(seed.y + uTime * (0.022 + seed.w * 0.025));
        vec3 transformed = vec3(
          seed.x + sin(uTime * (0.45 + seed.w * 0.5) + seed.y * 18.0) * 1.4,
          0.4 + t * 24.0,
          seed.z + cos(uTime * (0.4 + seed.w * 0.4) + seed.w * 18.0) * 1.4
        );`
      );
  };
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  scene.add(motes);

  function updateRayPositions(elapsed: number): void {
    for (let i = 0; i < spiritRays.length; i++) {
      const ray = spiritRays[i];
      const t = elapsed * ray.speed + ray.phase;
      const nx = Math.cos(t) * ray.rx;
      const nz = ray.centerZ + Math.sin(t * 2) * ray.rz * 0.65;
      const ny = ray.baseY + Math.sin(t * 1.7) * 2.1;

      const dtStep = 0.05;
      const fx = Math.cos(t + dtStep) * ray.rx;
      const fz = ray.centerZ + Math.sin((t + dtStep) * 2) * ray.rz * 0.65;
      const fy = ray.baseY + Math.sin((t + dtStep) * 1.7) * 2.1;

      ray.root.position.set(nx, ny, nz);
      ray.root.lookAt(fx, fy, fz);

      const flap = Math.sin(elapsed * 3.1 + i * 1.1) * 0.38;
      ray.wingL.rotation.z = flap;
      ray.wingR.rotation.z = -flap;
    }
  }
  updateRayPositions(0);

  return {
    update(elapsed: number) {
      timeUniform.value = elapsed;

      // Rotate Dainichi Mikoshi Helios astrolabe rings & pulse solar corona
      astrolabeRings[0].rotation.y = elapsed * 0.42;
      astrolabeRings[0].rotation.x = 0.35 + Math.sin(elapsed * 0.3) * 0.18;
      astrolabeRings[1].rotation.y = -elapsed * 0.31;
      astrolabeRings[1].rotation.z = 0.42 + Math.cos(elapsed * 0.27) * 0.22;
      astrolabeRings[2].rotation.x = elapsed * 0.26;
      astrolabeRings[2].rotation.z = -0.68 + Math.sin(elapsed * 0.22) * 0.16;

      const pulse = 1 + Math.sin(elapsed * 2.2) * 0.06;
      heliosCore.scale.setScalar(pulse);
      heliosHalo.scale.set(22 * pulse, 22 * pulse, 1);

      // Levitate & spin Triangular Day/Night Mechanisms
      for (let i = 0; i < mechanismCores.length; i++) {
        const prism = mechanismCores[i];
        const ring = mechanismRings[i];
        const bob = Math.sin(elapsed * 2.4 + i) * 0.15;
        prism.mesh.rotation.y = elapsed * 1.4 + i;
        prism.mesh.position.y = prism.baseY + bob;
        ring.mesh.position.y = ring.baseY + bob;
        ring.mesh.rotation.x = Math.PI / 2 + Math.sin(elapsed * 1.2 + i) * 0.45;
        ring.mesh.rotation.y = elapsed * 0.9 + i;
      }

      updateRayPositions(elapsed);
    },
    setSky(_horizon: THREE.Color, _cloud: THREE.Color, sunIntensity: number) {
      // Dainichi Mikoshi's Helios core always blazes warm golden-solar (contrasting against Evernight's deep indigo & cyan)
      const whitenight = THREE.MathUtils.clamp((sunIntensity - 0.98) / 1.07, 0, 1);
      heliosCoreMat.color.setHex(whitenight > 0.5 ? 0xfffef0 : 0xffe494);
      heliosHaloMat.color.setRGB(
        1.0,
        THREE.MathUtils.lerp(0.76, 0.92, whitenight),
        THREE.MathUtils.lerp(0.26, 0.55, whitenight)
      );
      heliosOuterHaloMat.color.setHex(whitenight > 0.5 ? 0xfde047 : 0x38bdf8);
      heliosOuterHaloMat.opacity = THREE.MathUtils.lerp(0.62, 0.42, whitenight);
      beamMat.color.setHex(whitenight > 0.5 ? 0xfff3b0 : 0xfbbf24);
      beamMat.opacity = THREE.MathUtils.lerp(0.32, 0.22, whitenight);
      heliosLight.color.setHex(whitenight > 0.5 ? 0xffeaa8 : 0xffb74d);
      heliosLight.intensity = THREE.MathUtils.lerp(4.2, 5.2, whitenight);

      coreMat.color.setHex(whitenight > 0.5 ? 0xfef08a : 0x38bdf8);
      sealMat.color.setHex(whitenight > 0.5 ? 0xffe89e : 0x7dd3fc);
      moteMat.color.setHex(whitenight > 0.5 ? 0xfde68a : 0x67e8f9);
      voidUniforms.uGlow.value.setHex(whitenight > 0.5 ? 0x3b5998 : 0x1d4ed8);
    },
  };
}
