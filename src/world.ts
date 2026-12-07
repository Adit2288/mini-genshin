import * as THREE from 'three';
import { createToonMaterial, getToonGradientMap } from './toon';

export const ISLAND_RADIUS = 24;

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
}

export interface WorldHandles {
  obstacles: Obstacle[];
  update: (elapsed: number) => void;
}

/**
 * Gentle procedural terrain height on the floating island.
 */
export function getGroundHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const edgeDip = Math.max(0, (dist - (ISLAND_RADIUS - 3.5)) * 0.14);
  const rolling =
    Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.35 +
    Math.sin(x * 0.32 + z * 0.25) * 0.12;
  return rolling - edgeDip;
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
  const rand = seededRandom(42);
  const obstacles: Obstacle[] = [];

  // 1. Stylized Gradient Sky Dome + Warm Horizon Fog
  scene.fog = new THREE.FogExp2(0xffe7c2, 0.0065);

  const skyGeo = new THREE.SphereGeometry(220, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3b82f6) },
      midColor: { value: new THREE.Color(0x8be0ff) },
      horizonColor: { value: new THREE.Color(0xffe2b0) },
    },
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
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = mix(horizonColor, midColor, smoothstep(-0.08, 0.22, h));
        col = mix(col, topColor, smoothstep(0.22, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // 2. Lighting (Warm Golden Sun + Sky/Grass Hemisphere)
  const hemi = new THREE.HemisphereLight(0xbef2ff, 0x5f8c3a, 0.88);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d0, 1.85);
  sun.position.set(28, 38, 22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 110;
  const d = 30;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // 3. Main Floating Grass Island
  const topGeo = new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS * 0.94, 2.4, 36, 4);
  const posAttr = topGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    if (vy > 0) {
      posAttr.setY(i, getGroundHeight(vx, vz));
    } else {
      posAttr.setY(i, -2.4 + Math.sin(vx * 0.4 + vz * 0.3) * 0.4);
    }
  }
  topGeo.computeVertexNormals();

  const grassMat = createToonMaterial(0x63b846);
  const islandTop = new THREE.Mesh(topGeo, grassMat);
  islandTop.receiveShadow = true;
  scene.add(islandTop);

  // Rocky underside cone
  const rockMat = createToonMaterial(0x5b6472);
  const mossRockMat = createToonMaterial(0x6d7d64);
  const underGeo = new THREE.ConeGeometry(ISLAND_RADIUS * 0.92, 16, 14);
  const underAttr = underGeo.attributes.position;
  for (let i = 0; i < underAttr.count; i++) {
    const vy = underAttr.getY(i);
    if (vy > -7) {
      underAttr.setX(i, underAttr.getX(i) * (0.92 + rand() * 0.16));
      underAttr.setZ(i, underAttr.getZ(i) * (0.92 + rand() * 0.16));
    }
  }
  underGeo.computeVertexNormals();
  const underMesh = new THREE.Mesh(underGeo, rockMat);
  underMesh.rotation.x = Math.PI;
  underMesh.position.y = -10.2;
  scene.add(underMesh);

  // Rim boulders around the cliff edge
  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 22; i++) {
    const angle = (i / 22) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const dist = ISLAND_RADIUS - 0.8 + (rand() - 0.5) * 1.4;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const scale = 0.8 + rand() * 1.3;
    const rock = new THREE.Mesh(boulderGeo, i % 3 === 0 ? mossRockMat : rockMat);
    rock.position.set(bx, getGroundHeight(bx, bz) - 0.25, bz);
    rock.scale.set(scale * 1.2, scale * 0.75, scale);
    rock.rotation.set(rand(), rand(), rand());
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
  }

  // 4. Ancient Ruin Courtyard Stones & Pillars
  const ruinMat = createToonMaterial(0x9ca3af);
  const ruinMossMat = createToonMaterial(0x7ca669);

  // Central subtle stone ring pad
  const padMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.9, 0.24, 16), ruinMat);
  padMesh.position.set(0, getGroundHeight(0, 0) - 0.04, 0);
  padMesh.receiveShadow = true;
  scene.add(padMesh);

  const pillarCoords = [
    { x: -7.5, z: -8.5, h: 6.2, tilt: 0 },
    { x: -1.8, z: -12.2, h: 7.0, tilt: 0.03 },
    { x: 4.5, z: -11.5, h: 6.5, tilt: -0.02 },
    { x: 11.2, z: -6.5, h: 4.8, tilt: 0.06 },
    { x: -12.8, z: -2.2, h: 4.2, tilt: -0.04 },
  ];

  for (const p of pillarCoords) {
    const gy = getGroundHeight(p.x, p.z);
    const group = new THREE.Group();
    group.position.set(p.x, gy, p.z);
    group.rotation.z = p.tilt;

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 1.7), ruinMat);
    base.position.y = 0.35;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, p.h, 10), ruinMat);
    shaft.position.y = 0.7 + p.h / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 1.6), ruinMossMat);
    cap.position.y = 0.7 + p.h + 0.25;
    cap.castShadow = true;
    group.add(cap);

    scene.add(group);
    obstacles.push({ x: p.x, z: p.z, radius: 1.15 });
  }

  // Fallen broken pillar
  const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 5.2, 10), ruinMat);
  fallen.position.set(-5.8, getGroundHeight(-5.8, -5.2) + 0.6, -5.2);
  fallen.rotation.z = Math.PI * 0.42;
  fallen.rotation.y = 0.5;
  fallen.castShadow = true;
  fallen.receiveShadow = true;
  scene.add(fallen);

  // 5. Stylized Trees around the outer edge
  const trunkMat = createToonMaterial(0x6b4423);
  const leafDarkMat = createToonMaterial(0x2e8b57);
  const leafLightMat = createToonMaterial(0x4ade80);
  const treeCoords = [
    { x: 14.5, z: -10.5, s: 1.25 },
    { x: -15.5, z: -9.0, s: 1.1 },
    { x: 16.0, z: 7.5, s: 1.15 },
    { x: -16.5, z: 8.5, s: 1.05 },
  ];

  for (const t of treeCoords) {
    const gy = getGroundHeight(t.x, t.z);
    const tree = new THREE.Group();
    tree.position.set(t.x, gy, t.z);
    tree.scale.setScalar(t.s);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 4.2, 8), trunkMat);
    trunk.position.y = 2.1;
    trunk.castShadow = true;
    tree.add(trunk);

    const puffs = [
      { x: 0, y: 4.8, z: 0, r: 2.1, mat: leafDarkMat },
      { x: -1.1, y: 4.3, z: 0.7, r: 1.5, mat: leafLightMat },
      { x: 1.1, y: 4.5, z: -0.5, r: 1.55, mat: leafLightMat },
      { x: 0.2, y: 5.8, z: 0.2, r: 1.4, mat: leafLightMat },
    ];
    for (const pf of puffs) {
      const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(pf.r, 1), pf.mat);
      canopy.position.set(pf.x, pf.y, pf.z);
      canopy.castShadow = true;
      tree.add(canopy);
    }

    scene.add(tree);
    obstacles.push({ x: t.x, z: t.z, radius: 0.85 * t.s });
  }

  // 6. Instanced Swaying Grass Blades + Wildflowers
  const grassCount = 950;
  const bladeGeo = new THREE.ConeGeometry(0.11, 0.75, 3);
  bladeGeo.translate(0, 0.375, 0);
  const bladeMat = new THREE.MeshToonMaterial({
    color: 0x76d94c,
    gradientMap: getToonGradientMap(),
  });

  // Add subtle vertex wind sway in shader
  const windUniform = { value: 0 };
  bladeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader = `uniform float uTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float sway = sin(uTime * 2.4 + instanceMatrix[3][0] * 0.45 + instanceMatrix[3][2] * 0.45) * 0.16;
       transformed.x += sway * position.y;
       transformed.z += sway * 0.5 * position.y;`
    );
  };

  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color(0x6bd446);
  const c2 = new THREE.Color(0x9ee85c);
  const cTmp = new THREE.Color();

  for (let i = 0; i < grassCount; i++) {
    const r = Math.sqrt(rand()) * (ISLAND_RADIUS - 1.5);
    const a = rand() * Math.PI * 2;
    const gx = Math.cos(a) * r;
    const gz = Math.sin(a) * r;
    // Keep central stone pad mostly clear
    if (Math.hypot(gx, gz) < 5.3) {
      dummy.scale.setScalar(0);
    } else {
      dummy.position.set(gx, getGroundHeight(gx, gz) - 0.05, gz);
      dummy.rotation.y = rand() * Math.PI * 2;
      const sc = 0.75 + rand() * 0.85;
      dummy.scale.set(sc, sc * (0.8 + rand() * 0.6), sc);
    }
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
    cTmp.lerpColors(c1, c2, rand());
    grassInst.setColorAt(i, cTmp);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  scene.add(grassInst);

  // Wildflowers (yellow, white, lavender)
  const flowerCount = 160;
  const flowerGeo = new THREE.OctahedronGeometry(0.14, 0);
  const flowerMat = createToonMaterial(0xffffff);
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerPalette = [
    new THREE.Color(0xfef08a),
    new THREE.Color(0xffffff),
    new THREE.Color(0xd8b4fe),
  ];
  for (let i = 0; i < flowerCount; i++) {
    const r = 5.5 + rand() * (ISLAND_RADIUS - 7.0);
    const a = rand() * Math.PI * 2;
    const fx = Math.cos(a) * r;
    const fz = Math.sin(a) * r;
    dummy.position.set(fx, getGroundHeight(fx, fz) + 0.16, fz);
    dummy.rotation.set(rand(), rand(), rand());
    dummy.scale.set(1, 0.55, 1);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(i, dummy.matrix);
    flowerInst.setColorAt(i, flowerPalette[i % flowerPalette.length]);
  }
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  scene.add(flowerInst);

  // 7. Distant Floating Background Islands + Stylized Clouds
  const bgIslands: THREE.Group[] = [];
  const bgData = [
    { x: -55, y: 8, z: -55, r: 9 },
    { x: 60, y: 12, z: -65, r: 11 },
    { x: 5, y: 16, z: -85, r: 7 },
    { x: -65, y: 3, z: 28, r: 8 },
  ];
  for (const bg of bgData) {
    const grp = new THREE.Group();
    grp.position.set(bg.x, bg.y, bg.z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(bg.r, bg.r * 0.9, 1.5, 10), grassMat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(bg.r * 0.88, bg.r * 1.4, 8), rockMat);
    cone.rotation.x = Math.PI;
    cone.position.y = -bg.r * 0.7 - 0.7;
    grp.add(cap, cone);
    scene.add(grp);
    bgIslands.push(grp);
  }

  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xfff8eb, transparent: true, opacity: 0.9 });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 12; i++) {
    const cGrp = new THREE.Group();
    const angle = (i / 12) * Math.PI * 2;
    const dist = 55 + rand() * 45;
    cGrp.position.set(Math.cos(angle) * dist, 12 + rand() * 18, Math.sin(angle) * dist);
    for (let k = 0; k < 4; k++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2 + rand() * 2.8, 1), cloudMat);
      puff.position.set((k - 1.5) * 3.1, (rand() - 0.5) * 1.4, (rand() - 0.5) * 2.2);
      puff.scale.y = 0.65;
      cGrp.add(puff);
    }
    scene.add(cGrp);
    clouds.push(cGrp);
  }

  return {
    obstacles,
    update(elapsed: number) {
      windUniform.value = elapsed;
      for (let i = 0; i < bgIslands.length; i++) {
        bgIslands[i].position.y += Math.sin(elapsed * 0.5 + i * 1.7) * 0.004;
      }
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x += Math.sin(elapsed * 0.08 + i) * 0.008;
      }
    },
  };
}
