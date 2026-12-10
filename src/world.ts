import * as THREE from 'three';
import {
  createToonMaterial,
  getBarkTexture,
  getGrassTexture,
  getGlowTexture,
  getPetalTexture,
  getStoneTexture,
  getToonGradientMap,
} from './toon';

export const ISLAND_RADIUS = 30;

export type TimePhase = 'Day' | 'Afternoon' | 'Night';

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
}

export interface WorldHandles {
  obstacles: Obstacle[];
  getTimePhaseLabel: () => TimePhase;
  getTimeProgress: () => number;
  advanceTimePhase: () => void;
  update: (dt: number, elapsed: number) => void;
}

/**
 * S-curve river centerline Z coordinate as a function of X.
 */
export function getRiverCenterZ(x: number): number {
  return Math.sin(x * 0.12) * 3.4 - 1.5;
}

export function getRiverHalfWidth(x: number): number {
  return 2.6 + Math.cos(x * 0.18) * 0.35;
}

/**
 * Checks if (x, z) is on the arched bridge crossing the river around x in [-2.0, 2.0].
 */
function getBridgeDeckHeight(x: number, z: number): number | null {
  const halfWidth = 2.0;
  if (Math.abs(x) > halfWidth) return null;

  const riverZ = getRiverCenterZ(x);
  const spanHalf = getRiverHalfWidth(x) + 1.4;
  const dz = z - riverZ;
  if (Math.abs(dz) > spanHalf) return null;

  const t = dz / spanHalf;
  return 0.35 + (1 - t * t) * 0.72;
}

/**
 * Terrain height including the carved river bed and walkable bridge.
 */
export function getGroundHeight(x: number, z: number): number {
  const bridgeH = getBridgeDeckHeight(x, z);
  if (bridgeH !== null) return bridgeH;

  const dist = Math.hypot(x, z);
  const edgeDip = Math.max(0, (dist - (ISLAND_RADIUS - 3.6)) * 0.16);

  const riverZ = getRiverCenterZ(x);
  const halfW = getRiverHalfWidth(x);
  const distToRiver = Math.abs(z - riverZ);

  let riverCarve = 0;
  if (distToRiver < halfW + 1.4) {
    const k = Math.max(0, 1 - distToRiver / (halfW + 1.4));
    riverCarve = Math.pow(k, 1.5) * 1.35;
  }

  const hills =
    Math.sin(x * 0.11) * Math.cos(z * 0.11) * 0.42 +
    Math.sin(x * 0.25 + z * 0.2) * 0.14;

  return hills - edgeDip - riverCarve;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildWorld(scene: THREE.Scene): WorldHandles {
  const rand = seededRandom(77);
  const obstacles: Obstacle[] = [];

  const grassTex = getGrassTexture();
  const stoneTex = getStoneTexture();
  const barkTex = getBarkTexture();

  // 1. Sky Dome + Stars + Fog (Animated by Day -> Afternoon -> Night cycle)
  const fog = new THREE.FogExp2(0xc7ebff, 0.0048);
  scene.fog = fog;

  const skyGeo = new THREE.SphereGeometry(240, 32, 22);
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x2563eb) },
    midColor: { value: new THREE.Color(0x7dd3fc) },
    horizonColor: { value: new THREE.Color(0xe0f2fe) },
    starAlpha: { value: 0.0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform float starAlpha;
      varying vec3 vWorldPos;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = mix(horizonColor, midColor, smoothstep(-0.08, 0.25, h));
        col = mix(col, topColor, smoothstep(0.25, 0.82, h));
        if (starAlpha > 0.01 && h > 0.05) {
          float s = hash(floor(dir * 210.0));
          if (s > 0.993) {
            col += vec3(0.95, 0.97, 1.0) * starAlpha * smoothstep(0.05, 0.28, h) * 1.4;
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(5.5, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 0.9), fog: false })
  );
  const moonDisc = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.5, 1.9), fog: false })
  );
  scene.add(sunDisc, moonDisc);

  // 2. Lights
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x4d7c3f, 0.95);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff5db, 1.95);
  sunLight.position.set(28, 42, 22);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 120;
  const d = 34;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0006;
  scene.add(sunLight);

  // 3. Sculpted Floating Island with Riverbed & Textured Meadow
  const topGeo = new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS * 0.93, 2.8, 64, 16);
  const posAttr = topGeo.attributes.position;
  const colorArr = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0xffffff);
  const cSand = new THREE.Color(0xc9b48a);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    if (vy > 0) {
      const riverDist = Math.abs(vz - getRiverCenterZ(vx));
      const halfW = getRiverHalfWidth(vx);
      const rawTerrainY =
        Math.sin(vx * 0.11) * Math.cos(vz * 0.11) * 0.42 +
        Math.sin(vx * 0.25 + vz * 0.2) * 0.14 -
        Math.max(0, (Math.hypot(vx, vz) - (ISLAND_RADIUS - 3.6)) * 0.16) -
        (riverDist < halfW + 1.4
          ? Math.pow(Math.max(0, 1 - riverDist / (halfW + 1.4)), 1.5) * 1.35
          : 0);
      posAttr.setY(i, rawTerrainY);
      const bankMix = Math.max(0, Math.min(1, 1 - (riverDist - halfW * 0.5) / 2.4));
      cTmp.copy(cGrass).lerp(cSand, bankMix);
    } else {
      posAttr.setY(i, -2.8 + Math.sin(vx * 0.3 + vz * 0.3) * 0.45);
      cTmp.setHex(0x6b7280);
    }
    colorArr[i * 3] = cTmp.r;
    colorArr[i * 3 + 1] = cTmp.g;
    colorArr[i * 3 + 2] = cTmp.b;
  }
  topGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  topGeo.computeVertexNormals();

  const islandMat = new THREE.MeshToonMaterial({
    map: grassTex,
    vertexColors: true,
    gradientMap: getToonGradientMap(),
  });
  const islandTop = new THREE.Mesh(topGeo, islandMat);
  islandTop.receiveShadow = true;
  scene.add(islandTop);

  // Rocky Underside
  const rockMat = createToonMaterial(0x525b68, { map: stoneTex });
  const mossRockMat = createToonMaterial(0x67795b, { map: stoneTex });
  const underGeo = new THREE.ConeGeometry(ISLAND_RADIUS * 0.91, 19, 18);
  const underAttr = underGeo.attributes.position;
  for (let i = 0; i < underAttr.count; i++) {
    if (underAttr.getY(i) > -8) {
      underAttr.setX(i, underAttr.getX(i) * (0.9 + rand() * 0.18));
      underAttr.setZ(i, underAttr.getZ(i) * (0.9 + rand() * 0.18));
    }
  }
  underGeo.computeVertexNormals();
  const underMesh = new THREE.Mesh(underGeo, rockMat);
  underMesh.rotation.x = Math.PI;
  underMesh.position.y = -12.0;
  scene.add(underMesh);

  // Cliff Rim Rocks
  const boulderGeo = new THREE.DodecahedronGeometry(1, 1);
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2 + (rand() - 0.5) * 0.16;
    const dist = ISLAND_RADIUS - 0.7 + (rand() - 0.5) * 1.2;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    if (Math.abs(bz - getRiverCenterZ(bx)) < getRiverHalfWidth(bx) + 0.6) continue;
    const sc = 0.8 + rand() * 1.35;
    const rock = new THREE.Mesh(boulderGeo, i % 3 === 0 ? mossRockMat : rockMat);
    rock.position.set(bx, getGroundHeight(bx, bz) - 0.2, bz);
    rock.scale.set(sc * 1.25, sc * 0.72, sc);
    rock.rotation.set(rand(), rand(), rand());
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
  }

  // 4. Flowing Animated River Shader
  const riverGeo = new THREE.PlaneGeometry(ISLAND_RADIUS * 2.02, 1, 64, 16);
  riverGeo.rotateX(-Math.PI / 2);
  const rPos = riverGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const rx = rPos.getX(i);
    const uZ = rPos.getZ(i);
    const halfW = getRiverHalfWidth(rx) + 0.9;
    rPos.setZ(i, getRiverCenterZ(rx) + uZ * halfW * 2);
    const rDist = Math.hypot(rx, rPos.getZ(i));
    if (rDist > ISLAND_RADIUS - 0.4) {
      const k = (ISLAND_RADIUS - 0.4) / rDist;
      rPos.setX(i, rx * k);
      rPos.setZ(i, rPos.getZ(i) * k);
    }
  }
  riverGeo.computeVertexNormals();

  const riverUniforms = {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color(0x38bdf8) },
    uDeepColor: { value: new THREE.Color(0x0284c7) },
    uFoamColor: { value: new THREE.Color(0xe0f2fe) },
  };
  const riverMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: riverUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.y += sin(p.x * 1.4 + uTime * 2.6) * 0.03 + cos(p.z * 2.1 - uTime * 2.0) * 0.02;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float edge = abs(vUv.y - 0.5) * 2.0;
        float flow1 = sin(vWorld.x * 2.2 - uTime * 3.1 + sin(vWorld.z * 2.5) * 1.4);
        float flow2 = cos(vWorld.x * 3.6 - uTime * 4.4 + vWorld.z * 3.1);
        float ripple = (flow1 + flow2) * 0.5;
        vec3 base = mix(uDeepColor, uShallowColor, smoothstep(0.15, 0.85, edge));
        float sparkle = smoothstep(0.76, 0.96, ripple);
        float bankFoam = smoothstep(0.72, 0.95, edge + ripple * 0.08);
        vec3 col = mix(base, uFoamColor, clamp(sparkle * 0.55 + bankFoam * 0.72, 0.0, 1.0));
        float alpha = mix(0.84, 0.25, smoothstep(0.82, 1.0, edge));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.position.y = -0.34;
  scene.add(riverMesh);

  // 5. Arched Wooden Bridge + Glowing Night Lanterns
  const bridgeGroup = new THREE.Group();
  const woodMat = createToonMaterial(0x854d0e, { map: barkTex });
  const plankCount = 14;
  const spanHalf = getRiverHalfWidth(0) + 1.4;
  const riverMidZ = getRiverCenterZ(0);

  for (let i = 0; i < plankCount; i++) {
    const t = -1 + (i / (plankCount - 1)) * 2;
    const pz = riverMidZ + t * spanHalf;
    const py = 0.35 + (1 - t * t) * 0.72;
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.54), woodMat);
    plank.position.set(0, py - 0.06, pz);
    plank.rotation.x = Math.atan((2 * t * 0.72) / spanHalf);
    plank.castShadow = true;
    plank.receiveShadow = true;
    bridgeGroup.add(plank);
  }

  const lanternLights: THREE.PointLight[] = [];
  const lanternCores: THREE.MeshBasicMaterial[] = [];
  const postMat = createToonMaterial(0x78350f, { map: barkTex });

  for (const sx of [-1.85, 1.85]) {
    for (const sz of [-spanHalf * 0.92, spanHalf * 0.92]) {
      const pz = riverMidZ + sz;
      const t = sz / spanHalf;
      const py = 0.35 + (1 - t * t) * 0.72;

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.35, 8), postMat);
      post.position.set(sx, py + 0.65, pz);
      post.castShadow = true;
      bridgeGroup.add(post);

      const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.0, 0.45) });
      lanternCores.push(coreMat);
      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), coreMat);
      lantern.position.set(sx, py + 1.45, pz);
      bridgeGroup.add(lantern);

      const pLight = new THREE.PointLight(0xffb74d, 0.0, 9.5);
      pLight.position.set(sx, py + 1.55, pz);
      bridgeGroup.add(pLight);
      lanternLights.push(pLight);
    }
  }
  scene.add(bridgeGroup);

  // 6. Ancient Stone Ruins
  const ruinMat = createToonMaterial(0xa8b0bc, { map: stoneTex });
  const ruinMossMat = createToonMaterial(0x7aa66a, { map: stoneTex });
  const pillarCoords = [
    { x: -10.5, z: -12.5, h: 6.4, tilt: 0 },
    { x: -2.5, z: -16.0, h: 7.4, tilt: 0.02 },
    { x: 5.5, z: -15.2, h: 6.8, tilt: -0.02 },
    { x: 13.5, z: -9.5, h: 5.0, tilt: 0.05 },
    { x: -16.5, z: 7.5, h: 4.5, tilt: -0.03 },
  ];
  for (const p of pillarCoords) {
    const gy = getGroundHeight(p.x, p.z);
    const grp = new THREE.Group();
    grp.position.set(p.x, gy, p.z);
    grp.rotation.z = p.tilt;

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.75, 1.85), ruinMat);
    base.position.y = 0.37;
    base.castShadow = true;
    base.receiveShadow = true;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, p.h, 12), ruinMat);
    shaft.position.y = 0.75 + p.h / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 1.75), ruinMossMat);
    cap.position.y = 0.75 + p.h + 0.25;
    cap.castShadow = true;

    grp.add(base, shaft, cap);
    scene.add(grp);
    obstacles.push({ x: p.x, z: p.z, radius: 1.2 });
  }

  // 7. Realistic Multi-Branch Cherry Blossom (Sakura) Trees & Lush Green Trees
  const trunkMat = createToonMaterial(0x5d4037, { map: barkTex });
  const sakuraMats = [
    createToonMaterial(0xfbcfe8, { emissive: 0xf472b6, emissiveIntensity: 0.08 }),
    createToonMaterial(0xf9a8d4, { emissive: 0xec4899, emissiveIntensity: 0.06 }),
    createToonMaterial(0xfdf2f8, { emissive: 0xfbcfe8, emissiveIntensity: 0.1 }),
  ];
  const leafMats = [
    createToonMaterial(0x2f855a),
    createToonMaterial(0x48bb78),
    createToonMaterial(0x68d391),
  ];

  function buildOrganicTree(x: number, z: number, scale: number, isCherryBlossom: boolean): void {
    const gy = getGroundHeight(x, z);
    const tree = new THREE.Group();
    tree.position.set(x, gy - 0.1, z);
    tree.scale.setScalar(scale);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3((rand() - 0.5) * 0.6, 1.6, (rand() - 0.5) * 0.6),
      new THREE.Vector3((rand() - 0.5) * 0.9, 3.3, (rand() - 0.5) * 0.9),
      new THREE.Vector3(0, 4.4, 0),
    ]);
    const trunkGeo = new THREE.TubeGeometry(curve, 10, 0.42, 8, false);
    const tPos = trunkGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const py = tPos.getY(i);
      const factor = Math.max(0.42, 1.15 - (py / 4.4) * 0.72);
      tPos.setX(i, tPos.getX(i) * factor);
      tPos.setZ(i, tPos.getZ(i) * factor);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + rand() * 0.5;
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 1.1, 6), trunkMat);
      root.position.set(Math.cos(a) * 0.42, 0.35, Math.sin(a) * 0.42);
      root.rotation.z = -Math.cos(a) * 0.65;
      root.rotation.x = Math.sin(a) * 0.65;
      tree.add(root);
    }

    const palette = isCherryBlossom ? sakuraMats : leafMats;
    const branchCount = 4;
    for (let b = 0; b < branchCount; b++) {
      const ang = (b / branchCount) * Math.PI * 2 + rand() * 0.5;
      const len = 2.1 + rand() * 0.7;
      const bx = Math.cos(ang) * len;
      const bz = Math.sin(ang) * len;
      const by = 4.6 + rand() * 1.1;

      const bCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 3.1, 0),
        new THREE.Vector3(bx * 0.5, 3.9, bz * 0.5),
        new THREE.Vector3(bx, by, bz),
      ]);
      const bGeo = new THREE.TubeGeometry(bCurve, 6, 0.16, 6, false);
      const bMesh = new THREE.Mesh(bGeo, trunkMat);
      bMesh.castShadow = true;
      tree.add(bMesh);

      for (let c = 0; c < 4; c++) {
        const puff = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.15 + rand() * 0.65, 1),
          palette[(b + c) % palette.length]
        );
        puff.position.set(
          bx + (rand() - 0.5) * 1.4,
          by + 0.35 + (rand() - 0.3) * 0.9,
          bz + (rand() - 0.5) * 1.4
        );
        puff.scale.set(1.18, 0.76, 1.18);
        puff.castShadow = true;
        tree.add(puff);
      }
    }

    const topPuff = new THREE.Mesh(new THREE.IcosahedronGeometry(1.75, 1), palette[0]);
    topPuff.position.set(0, 5.9, 0);
    topPuff.scale.set(1.25, 0.78, 1.25);
    topPuff.castShadow = true;
    tree.add(topPuff);

    scene.add(tree);
    obstacles.push({ x, z, radius: 0.95 * scale });
  }

  const treeSpots = [
    { x: -13.5, z: -10.0, s: 1.25, sakura: true },
    { x: 14.5, z: -12.0, s: 1.35, sakura: true },
    { x: 17.5, z: 6.5, s: 1.2, sakura: true },
    { x: -17.0, z: 12.0, s: 1.15, sakura: true },
    { x: 10.5, z: 14.5, s: 1.05, sakura: true },
    { x: -20.5, z: -3.5, s: 1.15, sakura: false },
    { x: 20.5, z: -2.0, s: 1.1, sakura: false },
  ];
  for (const t of treeSpots) {
    buildOrganicTree(t.x, t.z, t.s, t.sakura);
  }

  // Leafy Bushes
  const bushMat = createToonMaterial(0x3a9d4f);
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const r = 7 + rand() * (ISLAND_RADIUS - 9.5);
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    if (Math.abs(bz - getRiverCenterZ(bx)) < getRiverHalfWidth(bx) + 1.2) continue;
    const gy = getGroundHeight(bx, bz);
    const bush = new THREE.Group();
    bush.position.set(bx, gy + 0.25, bz);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + rand() * 0.35, 1), bushMat);
      m.position.set((k - 1) * 0.42, rand() * 0.2, (rand() - 0.5) * 0.4);
      m.castShadow = true;
      bush.add(m);
    }
    scene.add(bush);
  }

  // 8. Dense Swaying Grass Blades + Wildflowers
  const grassCount = 2100;
  const bladeGeo = new THREE.ConeGeometry(0.1, 0.78, 3);
  bladeGeo.translate(0, 0.39, 0);
  const bladeMat = new THREE.MeshToonMaterial({
    color: 0x7ae24f,
    gradientMap: getToonGradientMap(),
  });
  const windUniform = { value: 0 };
  bladeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader = `uniform float uTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float sway = sin(uTime * 2.5 + instanceMatrix[3][0] * 0.42 + instanceMatrix[3][2] * 0.42) * 0.18;
       transformed.x += sway * position.y;
       transformed.z += sway * 0.45 * position.y;`
    );
  };

  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color(0x63cf45);
  const c2 = new THREE.Color(0xa6f062);
  const cTmpGrass = new THREE.Color();

  for (let i = 0; i < grassCount; i++) {
    const r = Math.sqrt(rand()) * (ISLAND_RADIUS - 1.5);
    const a = rand() * Math.PI * 2;
    const gx = Math.cos(a) * r;
    const gz = Math.sin(a) * r;
    const riverDist = Math.abs(gz - getRiverCenterZ(gx));
    if (riverDist < getRiverHalfWidth(gx) + 0.8) {
      dummy.scale.setScalar(0);
    } else {
      dummy.position.set(gx, getGroundHeight(gx, gz) - 0.05, gz);
      dummy.rotation.y = rand() * Math.PI * 2;
      const sc = 0.7 + rand() * 0.9;
      dummy.scale.set(sc, sc * (0.75 + rand() * 0.7), sc);
    }
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
    cTmpGrass.lerpColors(c1, c2, rand());
    grassInst.setColorAt(i, cTmpGrass);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  scene.add(grassInst);

  // Wildflowers
  const flowerCount = 220;
  const flowerGeo = new THREE.OctahedronGeometry(0.14, 0);
  const flowerMat = createToonMaterial(0xffffff);
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerPalette = [
    new THREE.Color(0xfef08a),
    new THREE.Color(0xfbcfe8),
    new THREE.Color(0xffffff),
    new THREE.Color(0xd8b4fe),
  ];
  for (let i = 0; i < flowerCount; i++) {
    const r = 2.0 + rand() * (ISLAND_RADIUS - 4.0);
    const a = rand() * Math.PI * 2;
    const fx = Math.cos(a) * r;
    const fz = Math.sin(a) * r;
    if (Math.abs(fz - getRiverCenterZ(fx)) < getRiverHalfWidth(fx) + 1.0) {
      dummy.scale.setScalar(0);
    } else {
      dummy.position.set(fx, getGroundHeight(fx, fz) + 0.16, fz);
      dummy.rotation.set(rand(), rand(), rand());
      dummy.scale.set(1, 0.55, 1);
    }
    dummy.updateMatrix();
    flowerInst.setMatrixAt(i, dummy.matrix);
    flowerInst.setColorAt(i, flowerPalette[i % flowerPalette.length]);
  }
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  scene.add(flowerInst);

  // 9. Falling Drifting Cherry Blossom Petals + Night Fireflies
  const petalCount = 240;
  const petalTex = getPetalTexture();
  const petalGroup = new THREE.Group();
  const petals: { sprite: THREE.Sprite; speedY: number; phase: number; drift: number }[] = [];
  for (let i = 0; i < petalCount; i++) {
    const pMat = new THREE.SpriteMaterial({
      map: petalTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(pMat);
    const a = rand() * Math.PI * 2;
    const r = rand() * (ISLAND_RADIUS - 1);
    sp.position.set(Math.cos(a) * r, 1 + rand() * 14, Math.sin(a) * r);
    const sc = 0.22 + rand() * 0.2;
    sp.scale.set(sc, sc, 1);
    petalGroup.add(sp);
    petals.push({ sprite: sp, speedY: 0.85 + rand() * 0.9, phase: rand() * Math.PI * 2, drift: 0.7 + rand() * 0.9 });
  }
  scene.add(petalGroup);

  const fireflyCount = 45;
  const glowTex = getGlowTexture();
  const fireflyMats: THREE.SpriteMaterial[] = [];
  const fireflies: { sprite: THREE.Sprite; base: THREE.Vector3; phase: number }[] = [];
  for (let i = 0; i < fireflyCount; i++) {
    const fMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(1.4, 1.8, 0.7),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    fireflyMats.push(fMat);
    const sp = new THREE.Sprite(fMat);
    const a = rand() * Math.PI * 2;
    const r = 2 + rand() * (ISLAND_RADIUS - 4);
    const base = new THREE.Vector3(Math.cos(a) * r, 1.2 + rand() * 2.5, Math.sin(a) * r);
    sp.position.copy(base);
    sp.scale.setScalar(0.32);
    scene.add(sp);
    fireflies.push({ sprite: sp, base, phase: rand() * Math.PI * 2 });
  }

  // 10. Distant Floating Islands + Cloud Banks
  const bgGrassMat = createToonMaterial(0x52a844);
  const bgIslands: THREE.Group[] = [];
  const bgData = [
    { x: -65, y: 8, z: -60, r: 10 },
    { x: 68, y: 12, z: -72, r: 12 },
    { x: 0, y: 18, z: -95, r: 8 },
    { x: -72, y: 4, z: 32, r: 9 },
  ];
  for (const bg of bgData) {
    const grp = new THREE.Group();
    grp.position.set(bg.x, bg.y, bg.z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(bg.r, bg.r * 0.9, 1.6, 12), bgGrassMat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(bg.r * 0.88, bg.r * 1.45, 9), rockMat);
    cone.rotation.x = Math.PI;
    cone.position.y = -bg.r * 0.72 - 0.75;
    grp.add(cap, cone);
    scene.add(grp);
    bgIslands.push(grp);
  }

  const cloudMat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: getToonGradientMap(),
    transparent: true,
    opacity: 0.92,
  });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 16; i++) {
    const cGrp = new THREE.Group();
    const angle = (i / 16) * Math.PI * 2;
    const dist = 42 + rand() * 48;
    const y = i % 2 === 0 ? -4.5 + rand() * 4 : 11 + rand() * 14;
    cGrp.position.set(Math.cos(angle) * dist, y, Math.sin(angle) * dist);
    for (let k = 0; k < 5; k++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(3.5 + rand() * 3.0, 1), cloudMat);
      puff.position.set((k - 2) * 3.2, (rand() - 0.5) * 1.4, (rand() - 0.5) * 2.5);
      puff.scale.y = 0.62;
      cGrp.add(puff);
    }
    scene.add(cGrp);
    clouds.push(cGrp);
  }

  let timeOfDay = 0.08;
  const cycleSpeed = 1 / 75;

  const dayKey = {
    top: new THREE.Color(0x2563eb),
    mid: new THREE.Color(0x7dd3fc),
    hor: new THREE.Color(0xe0f2fe),
    fog: new THREE.Color(0xdbf3ff),
    sunCol: new THREE.Color(0xfffbeb),
    sunInt: 2.0,
    hemiSky: new THREE.Color(0xe0f2fe),
    hemiGnd: new THREE.Color(0x4d7c3f),
    hemiInt: 1.0,
    cloud: new THREE.Color(0xffffff),
    waterShallow: new THREE.Color(0x38bdf8),
    waterDeep: new THREE.Color(0x0284c7),
    stars: 0,
    lantern: 0,
  };

  const afternoonKey = {
    top: new THREE.Color(0x3b82f6),
    mid: new THREE.Color(0xfdba74),
    hor: new THREE.Color(0xfb7185),
    fog: new THREE.Color(0xfed7aa),
    sunCol: new THREE.Color(0xffb36b),
    sunInt: 1.85,
    hemiSky: new THREE.Color(0xfed7aa),
    hemiGnd: new THREE.Color(0x574c3a),
    hemiInt: 0.85,
    cloud: new THREE.Color(0xffe4c4),
    waterShallow: new THREE.Color(0xf59e0b),
    waterDeep: new THREE.Color(0x0369a1),
    stars: 0.18,
    lantern: 0.85,
  };

  const nightKey = {
    top: new THREE.Color(0x050816),
    mid: new THREE.Color(0x111c3a),
    hor: new THREE.Color(0x1e293b),
    fog: new THREE.Color(0x0f172a),
    sunCol: new THREE.Color(0x93c5fd),
    sunInt: 0.72,
    hemiSky: new THREE.Color(0x334155),
    hemiGnd: new THREE.Color(0x0f172a),
    hemiInt: 0.52,
    cloud: new THREE.Color(0x334155),
    waterShallow: new THREE.Color(0x1d4ed8),
    waterDeep: new THREE.Color(0x0f172a),
    stars: 1.0,
    lantern: 2.4,
  };

  function applyAtmosphere(t: number): void {
    let a = dayKey;
    let b = afternoonKey;
    let k = 0;

    if (t < 0.38) {
      a = dayKey;
      b = afternoonKey;
      k = THREE.MathUtils.smoothstep(t, 0.14, 0.38);
    } else if (t < 0.68) {
      a = afternoonKey;
      b = nightKey;
      k = THREE.MathUtils.smoothstep(t, 0.42, 0.68);
    } else {
      a = nightKey;
      b = dayKey;
      k = THREE.MathUtils.smoothstep(t, 0.78, 1.0);
    }

    skyUniforms.topColor.value.lerpColors(a.top, b.top, k);
    skyUniforms.midColor.value.lerpColors(a.mid, b.mid, k);
    skyUniforms.horizonColor.value.lerpColors(a.hor, b.hor, k);
    skyUniforms.starAlpha.value = THREE.MathUtils.lerp(a.stars, b.stars, k);

    fog.color.lerpColors(a.fog, b.fog, k);
    sunLight.color.lerpColors(a.sunCol, b.sunCol, k);
    sunLight.intensity = THREE.MathUtils.lerp(a.sunInt, b.sunInt, k);
    hemi.color.lerpColors(a.hemiSky, b.hemiSky, k);
    hemi.groundColor.lerpColors(a.hemiGnd, b.hemiGnd, k);
    hemi.intensity = THREE.MathUtils.lerp(a.hemiInt, b.hemiInt, k);
    cloudMat.color.lerpColors(a.cloud, b.cloud, k);
    riverUniforms.uShallowColor.value.lerpColors(a.waterShallow, b.waterShallow, k);
    riverUniforms.uDeepColor.value.lerpColors(a.waterDeep, b.waterDeep, k);

    const lanternStrength = THREE.MathUtils.lerp(a.lantern, b.lantern, k);
    for (const pl of lanternLights) pl.intensity = lanternStrength;
    for (const cm of lanternCores) {
      const glow = 0.55 + lanternStrength * 0.45;
      cm.color.setRGB(1.2 * glow, 0.85 * glow, 0.35 * glow);
    }
    for (const mat of fireflyMats) {
      mat.opacity = Math.max(0, (skyUniforms.starAlpha.value - 0.15) * 1.1);
    }
    for (const sMat of sakuraMats) {
      sMat.emissiveIntensity = 0.06 + skyUniforms.starAlpha.value * 0.22;
    }

    const sunAngle = t * Math.PI * 2 + 0.35;
    const sx = Math.cos(sunAngle) * 140;
    const sy = Math.sin(sunAngle) * 110;
    const sz = -75;
    sunDisc.position.set(sx, sy, sz);
    sunDisc.visible = sy > -12;

    moonDisc.position.set(-sx, -sy, -sz);
    moonDisc.visible = -sy > -12;

    if (sy > 5) {
      sunLight.position.set(sx * 0.32, Math.max(14, sy * 0.4), sz * 0.32);
    } else {
      sunLight.position.set(-sx * 0.32, Math.max(16, -sy * 0.4), -sz * 0.32);
    }
  }

  return {
    obstacles,
    getTimePhaseLabel(): TimePhase {
      if (timeOfDay < 0.26 || timeOfDay > 0.88) return 'Day';
      if (timeOfDay < 0.56) return 'Afternoon';
      return 'Night';
    },
    getTimeProgress(): number {
      return timeOfDay;
    },
    advanceTimePhase(): void {
      const phase = this.getTimePhaseLabel();
      if (phase === 'Day') timeOfDay = 0.36;
      else if (phase === 'Afternoon') timeOfDay = 0.68;
      else timeOfDay = 0.08;
      applyAtmosphere(timeOfDay);
    },
    update(dt: number, elapsed: number) {
      windUniform.value = elapsed;
      riverUniforms.uTime.value = elapsed;

      timeOfDay = (timeOfDay + dt * cycleSpeed) % 1;
      applyAtmosphere(timeOfDay);

      for (const p of petals) {
        p.sprite.position.y -= p.speedY * dt;
        p.sprite.position.x += Math.sin(elapsed * 1.4 + p.phase) * p.drift * dt + 0.45 * dt;
        p.sprite.position.z += Math.cos(elapsed * 1.1 + p.phase) * p.drift * dt;
        p.sprite.material.rotation = elapsed * 1.6 + p.phase;
        if (p.sprite.position.y < -0.5) {
          p.sprite.position.y = 11 + Math.random() * 5;
          p.sprite.position.x = (Math.random() - 0.5) * ISLAND_RADIUS * 1.6;
          p.sprite.position.z = (Math.random() - 0.5) * ISLAND_RADIUS * 1.6;
        }
      }

      for (const f of fireflies) {
        f.sprite.position.x = f.base.x + Math.sin(elapsed * 1.2 + f.phase) * 0.9;
        f.sprite.position.y = f.base.y + Math.sin(elapsed * 1.8 + f.phase) * 0.45;
        f.sprite.position.z = f.base.z + Math.cos(elapsed * 1.1 + f.phase) * 0.9;
      }

      for (let i = 0; i < bgIslands.length; i++) {
        bgIslands[i].position.y += Math.sin(elapsed * 0.5 + i * 1.7) * 0.004;
      }
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x += Math.sin(elapsed * 0.07 + i) * 0.007;
      }
    },
  };
}
