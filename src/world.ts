import { Landscape } from './landscape';
import { weatherSurfaces } from './surfaces';
import { dressShore, shoreHeight } from './shore';
import { buildWater } from './water';
import * as THREE from 'three';
import { LeafSprays } from './foliage';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WorldAssetPack } from './assets';
import {
  createToonMaterial,
  getGrassTexture,
  getGlowTexture,
  getPetalTexture,
  getStoneTexture,
  getToonGradientMap,
} from './toon';
import {
  ENKA, getActiveMap, inTown, getGroundHeight, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight,
  getTrailCenterX, isInfernoPaved, ISLAND_RADIUS, isEnkanomiyaPaved, SUMMIT, WATER_LEVEL,
} from './terrain';
import { buildEnkanomiya, enkanomiyaPalette } from './enkanomiya';
import { buildInferno, GEYSER_VENTS, infernoPalette } from './inferno';
import { FireGeysers } from './geysers';
import { buildLava, lavaTile, scorchGround } from './lava';
import { buildWindhaven } from './windhaven';
import { buildWisteriaPeak, isSanctuaryPaved, wisteriaPalette, WISTERIA_TREES } from './wisteria';

export * from './terrain';

export type TimePhase = 'Day' | 'Afternoon' | 'Night';

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  blocksCamera?: boolean;
}

/** Colours and strengths for one time of day. */
export interface SkyKey {
  top: THREE.Color; mid: THREE.Color; hor: THREE.Color; fog: THREE.Color;
  sunCol: THREE.Color; sunInt: number;
  hemiSky: THREE.Color; hemiGnd: THREE.Color; hemiInt: number;
  cloud: THREE.Color; waterShallow: THREE.Color; waterDeep: THREE.Color;
  stars: number; lantern: number;
}

export interface WorldHandles {
  water: ReturnType<typeof buildWater>;
  obstacles: Obstacle[];
  /** Only in the Infernal Abyss. */
  geysers: FireGeysers | null;
  getTimePhaseLabel: () => TimePhase;
  advanceTimePhase: () => void;
  update: (dt: number, elapsed: number, viewer: THREE.Vector3) => void;
}

export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Converts a small normalized GLB model into instanced meshes to keep FPS high.
 */
function scatterInstancedModel(
  scene: THREE.Scene,
  template: THREE.Object3D,
  transforms: { pos: THREE.Vector3; rotY: number; scale: number }[],
  castShadow = false,
  range?: { updates: ((viewer: THREE.Vector3) => void)[]; distance: number; distant?: boolean }
): void {
  if (transforms.length === 0) return;
  template.updateMatrixWorld(true);
  const meshParts: { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; localMat: THREE.Matrix4 }[] = [];
  template.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      meshParts.push({
        geo: m.geometry,
        mat: m.material,
        localMat: m.matrixWorld.clone(),
      });
    }
  });

  const dummy = new THREE.Object3D();
  const finalMat = new THREE.Matrix4();

  for (const part of meshParts) {
    const inst = new THREE.InstancedMesh(part.geo, part.mat, transforms.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      dummy.position.copy(t.pos);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      finalMat.multiplyMatrices(dummy.matrix, part.localMat);
      inst.setMatrixAt(i, finalMat);
    }
    if (range) {
      // Keep the full batch bounds for frustum culling. Compact the visible
      // instances only when the viewer has moved a few metres.
      inst.computeBoundingSphere();
      const original = inst.instanceMatrix.array.slice();
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      range.updates.push(viewer => {
        let n = 0;
        for (let i=0; i<transforms.length; i++) {
          const near = transforms[i].pos.distanceToSquared(viewer) < range.distance ** 2;
          if (near === !!range.distant) continue;
          inst.instanceMatrix.array.set(original.subarray(i*16,i*16+16),n++*16);
        }
        inst.count = n;
        inst.visible = n > 0;
        inst.instanceMatrix.needsUpdate = true;
      });
    }
    scene.add(inst);
  }
}

export function buildWorld(scene: THREE.Scene, pack: WorldAssetPack, lowQuality = false): WorldHandles {
  const rand = seededRandom(303);
  const updates: ((viewer: THREE.Vector3) => void)[] = [];
  const lastViewer = new THREE.Vector3(Infinity,0,0);
  const near = (distance: number) => lowQuality ? {updates,distance} : undefined;
  const obstacles: Obstacle[] = [];
  const city = getActiveMap() === 'windhaven';
  const onPeak = getActiveMap() === 'wisteria';
  const enka = getActiveMap() === 'enkanomiya';
  const hell = getActiveMap() === 'inferno';
  /** Two lasting moods instead of a passing day. */
  const timeless = enka || hell;

  const leafSprays = new LeafSprays(seededRandom(911));
  const identity = new THREE.Matrix4();
  const grassTex = getGrassTexture();
  grassTex.repeat.setScalar(city ? 33 : 12);
  const stoneTex = getStoneTexture();
  if (enka) stoneTex.repeat.setScalar(68);

  // 1. Atmospheric Sky Dome + Stars + Distance Fog
  const fog = new THREE.FogExp2(0xdbf0ff, city ? .0068 : .009);
  scene.fog = fog;

  const skyGeo = new THREE.SphereGeometry(320, 32, 22);
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x2563eb) },
    midColor: { value: new THREE.Color(0x7dd3fc) },
    horizonColor: { value: new THREE.Color(0xe0f2fe) },
    starAlpha: { value: 0.0 },
    abyssSky: {value: enka},
    hellSky: { value: hell },
    uCrust: { value: hell ? lavaTile(seededRandom(733)) : null },
    uEclipse: { value: 0 },
    uTime: { value: 0 },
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
      uniform bool abyssSky;
      uniform bool hellSky;
      uniform sampler2D uCrust;
      uniform float uEclipse;
      uniform float uTime;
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
        if (hellSky) {
          // Smoke, lit from below by the fires
          vec2 p = dir.xz / (abs(h) + .22);
          float smoke = texture2D(uCrust, p * .045 + uTime * .0016).g * .62 + texture2D(uCrust, p.yx * .13 - uTime * .003).g * .38;
          col *= .5 + 1.15 * smoothstep(.25, .75, smoke);
          col += horizonColor * .5 * smoothstep(.55, .8, smoke) * (1. - smoothstep(.1, .7, h));
          // A black sun over the volcano
          vec3 sun = normalize(vec3(-.3, .5, -1.));
          float away = acos(clamp(dot(dir, sun), -1., 1.));
          float a = atan(dot(dir, normalize(cross(sun, vec3(0., 1., 0.)))), dir.y - sun.y);
          float ray = texture2D(uCrust, vec2(a * .48, uTime * .004)).g;
          float corona = exp(-max(0., away - .105) * (13. - 9. * ray)) * smoothstep(.095, .108, away);
          col += uEclipse * corona * vec3(1.9, .5, .24);
          col *= 1. - uEclipse * (1. - smoothstep(.099, .105, away));
        } else if (abyssSky) {
          float a = atan(dir.z, dir.x);
          float rays = pow(max(0., .5 + .23*cos(21.*a+2.*h) + .18*sin(39.*a) + .12*cos(73.*a)), 3.);
          col += vec3(.028,.16,.25) * rays * (1.-smoothstep(.1,.77,h));
          col += vec3(.08,.25,.41) * exp(-9.*abs(h-.075));
          vec3 tile = dir * 155.;
          float sparkle = hash(floor(tile));
          float pt = max(0.,1. - length(fract(tile)-.5)*2.3);
          col += vec3(.48,.8,1.) * pt * step(.981,sparkle) * starAlpha;
        } else if (starAlpha > 0.01 && h > 0.05) {
          float s = hash(floor(dir * 220.0));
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
    new THREE.SphereGeometry(6.5, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 0.9), fog: false })
  );
  const moonDisc = new THREE.Mesh(
    new THREE.SphereGeometry(4.8, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.5, 1.9), fog: false })
  );
  scene.add(sunDisc, moonDisc);

  // 2. Lights
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x4d7c3f, 0.95);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xfff5db, 1.95);
  sunLight.position.set(35, 52, 28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = city ? 215 : enka || hell ? 195 : 160;
  const d = city ? 78 : enka ? 72 : hell ? 60 : 56;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  if (city) sunLight.target.position.z = -35;
  if (enka) sunLight.target.position.set(0, 2, -20);
  if (hell) sunLight.target.position.set(0, 2, -20);
  scene.add(sunLight, sunLight.target);

  // 3. Large Rolling Terrain Mesh with Vertex Splatting (Grass + Dirt Trail + Sandy Riverbank)
  const resolution = city ? (lowQuality ? 196 : 256) : timeless ? (lowQuality ? 120 : 148) : 128;
  const topGeo = new THREE.PlaneGeometry(2, 2, resolution, resolution);
  topGeo.rotateX(-Math.PI / 2);
  const posAttr = topGeo.attributes.position;
  const colorArr = new Float32Array(posAttr.count * 3);

  const cGrass = new THREE.Color(hell ? 0x37323a : enka ? 0x6f7f99 : city ? 0xa7ca88 : 0x90ad79);
  const cDirt = new THREE.Color(hell ? 0x7c7478 : enka ? 0xcbd5e1 : 0xc29b6b);
  const cSand = new THREE.Color(hell ? 0x35292a : enka ? 0x45738a : 0xd1bc92);
  const cStone = new THREE.Color(enka ? 0xdde5f2 : city ? 0xe5e4dc : 0x9ca3af);
  const cSlate = new THREE.Color(0x3e4b63);
  const cTmp = new THREE.Color();
  const cPetals = new THREE.Color(0xe5a3c4);

  for (let i = 0; i < posAttr.count; i++) {
    const u = posAttr.getX(i);
    const v = posAttr.getZ(i);
    const vx = u * ISLAND_RADIUS * Math.sqrt(1 - v * v / 2);
    const vz = v * ISLAND_RADIUS * Math.sqrt(1 - u * u / 2);
    posAttr.setX(i, vx);
    posAttr.setZ(i, vz);
    const gh = getTerrainOnlyHeight(vx, vz);
    posAttr.setY(i, gh);

    const riverDist = Math.abs(vz - getRiverCenterZ(vx));
    const halfW = getRiverHalfWidth(vx);
    const bankMix = Math.max(0, Math.min(1, 1 - (riverDist - (city ? halfW + 0.6 : halfW * 0.4)) / 2.8));

    const trailDist = Math.abs(vx - getTrailCenterX(vz));
    const trailMix =
      (city ? vz > -115 && vz < 105 : enka ? vz > -51 && vz < 31 : vz > -22 && vz < 29) && riverDist > halfW + 1.1
        ? Math.max(0, 1 - trailDist / (city ? 4.8 : enka ? 4.2 : 2.6))
        : 0;

    const ruinFloorMix = Math.max(0, 1 - Math.hypot(vx, vz + 20) / 9.5);

    cTmp.copy(cGrass);
    cTmp.lerp(cDirt, trailMix * 0.85);
    cTmp.lerp(cSand, bankMix);
    if (hell) {
      // Ash on the trodden ground, so that the way on is easy to read.
      const wild = isInfernoPaved(vx, vz) ? 0 : 1;
      const ash = Math.max(1 - THREE.MathUtils.smoothstep(Math.abs(vx), 2.6, 5.4), wild ? 0 : 0.55);
      cTmp.copy(cGrass).lerp(cDirt, vz < 32 && vz > -64 ? ash * 0.8 : 0).lerp(cSand, bankMix * 0.7);
    } else if (enka) {
      const steep = Math.hypot(getTerrainOnlyHeight(vx + 0.5, vz) - gh, getTerrainOnlyHeight(vx, vz + 0.5) - gh) * 2;
      cTmp.lerp(cSlate, THREE.MathUtils.smoothstep(steep, 0.45, 1.05) * 0.8);
      if (isEnkanomiyaPaved(vx, vz)) cTmp.lerp(cStone, 0.86);
      const altarRing = Math.abs(Math.hypot(vx, vz - ENKA.altarZ) - (ENKA.altarRadius - 1.2));
      if (altarRing < 1.2) cTmp.lerp(new THREE.Color(0xeab308), (1 - altarRing / 1.2) * 0.45);
    } else if (onPeak) {
      // Paving along the axis, bare rock on steep ground, fallen petals under the trees.
      const steep = Math.hypot(getTerrainOnlyHeight(vx + 0.5, vz) - gh, getTerrainOnlyHeight(vx, vz + 0.5) - gh) * 2;
      let petals = 0;
      for (const tree of WISTERIA_TREES) petals = Math.max(petals, 1 - Math.hypot(vx - tree.x, vz - tree.z) / (5.5 * tree.s));
      cTmp.lerp(cPetals, Math.max(0, petals) * 0.75);
      cTmp.lerp(cStone, THREE.MathUtils.smoothstep(steep, 0.55, 1.1) * 0.75);
      cTmp.lerp(cStone, 0.8 * (1 - THREE.MathUtils.smoothstep(Math.hypot(vx, vz - SUMMIT.courtZ), 8.5, 10.5)));
    } else if (city) {
      const street = Math.min(Math.abs(vx) - 4.5, Math.abs(Math.abs(vx) - 25) - 2.4,
        Math.abs(vz + 51) - 3, Math.abs(vz + 66) - 3, Math.hypot(vx, vz + 51) - 12,
        Math.hypot(vx, vz + 78) - 14);
      const paving = inTown(vx, vz) ? 1 - THREE.MathUtils.smoothstep(street, 0, 1.5) : 0;

      cTmp.lerp(cStone, paving);
    } else {
      cTmp.lerp(cStone, ruinFloorMix * 0.72);
    }
    // Saturated rock and silt below the high-water mark, instead of dry grass.
    if (!hell) {
      const waterline = THREE.MathUtils.smoothstep(gh - WATER_LEVEL, -.45, .62);
      if (waterline < 1) cTmp.lerp(cSlate, (1-waterline)*.69);
    }
    colorArr[i * 3] = cTmp.r;
    colorArr[i * 3 + 1] = cTmp.g;
    colorArr[i * 3 + 2] = cTmp.b;
  }
  topGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  topGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshToonMaterial({
    map: hell ? null : enka ? stoneTex : grassTex,
    vertexColors: true,
    gradientMap: getToonGradientMap(),
  });
  const terrainMesh = new THREE.Mesh(topGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Rocky Underside
  const rockMat = createToonMaterial(hell ? 0x2c2226 : enka ? 0x263044 : 0x525b68, { map: stoneTex });
  rockMat.name = 'Rock';
  const cliff = new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS * 0.91, 1, 192, 1, true);
  const rim = cliff.attributes.position;
  for (let i = 0; i < rim.count; i++) {
    rim.setY(i, rim.getY(i) > 0 ? getTerrainOnlyHeight(rim.getX(i), rim.getZ(i)) - 0.03 : -4.1);
  }
  cliff.computeVertexNormals();
  scene.add(new THREE.Mesh(cliff, rockMat));
  const underGeo = new THREE.ConeGeometry(ISLAND_RADIUS * 0.91, 28, 22);
  const underAttr = underGeo.attributes.position;
  for (let i = 0; i < underAttr.count; i++) {
    if (underAttr.getY(i) > -11) {
      underAttr.setX(i, underAttr.getX(i) * (0.92 + rand() * 0.16));
      underAttr.setZ(i, underAttr.getZ(i) * (0.92 + rand() * 0.16));
    }
  }
  underGeo.computeVertexNormals();
  const underMesh = new THREE.Mesh(underGeo, rockMat);
  underMesh.rotation.x = Math.PI;
  underMesh.position.y = -18.0;
  scene.add(underMesh);

  const bankHeight = shoreHeight(topGeo, ISLAND_RADIUS);
  const landscape = new Landscape(bankHeight, seededRandom(1881), lowQuality);
  const water = hell
    ? buildLava(scene, seededRandom(733), skyUniforms.horizonColor.value, sunLight.position, bankHeight)
    : buildWater(scene, lowQuality, seededRandom(733), skyUniforms.horizonColor.value, sunLight.position, bankHeight);
  const riverUniforms = water.uniforms;
  if (hell) scorchGround(terrainMat, riverUniforms.uFlow.value, riverUniforms.uShallowColor);
  else dressShore(scene, lowQuality, seededRandom(829), bankHeight);

  // Lanterns brighten at night on both maps.
  const lanternLights: THREE.PointLight[] = [];
  const lanternCores: THREE.MeshBasicMaterial[] = [];

  const peak = onPeak ? buildWisteriaPeak({ scene, obstacles, lanternLights }) : null;
  const abyss = enka ? buildEnkanomiya({ scene, obstacles, lanternLights, lowQuality }) : null;
  const inferno = hell ? buildInferno({ scene, obstacles, lanternLights, lava: riverUniforms }) : null;
  const geysers = hell ? new FireGeysers(scene, GEYSER_VENTS, riverUniforms.uFlow.value) : null;

  function buildIslandLandmarks(): void {
    // 5. Arched Stone Bridge + Glowing Candelabra / Lanterns
    const trimStoneMat = createToonMaterial(0x94a3b8, { map: stoneTex });
    const spanHalf = getRiverHalfWidth(0) + 1.8;
    const riverMidZ = getRiverCenterZ(0);
    // Each paver follows the collision deck. Worn caps, ribs and inlays share
    // the same geometry and one draw call across the entire span.
    const blocks: THREE.Matrix4[] = [];
    const tones: THREE.Color[] = [];
    const piece = new THREE.Object3D();
    const segs = 16;
    const paving = [0xc8c7c0,0xb6b7b5,0xc0c4c3,0xb7bcc2];
    for (let i = 0; i < segs; i++) {
      const t = (i+.5)*2/segs-1;
      const pz = riverMidZ + t*spanHalf;
      const py = .45 + (1-t*t)*.9;
      const slope = Math.atan(1.8*t/spanHalf);
      const depth = 2*spanHalf/segs/Math.cos(slope);
      const put = (x:number, dy:number, w:number, h:number, d:number, color:number, yaw=0) => {
        piece.position.set(x,py+dy,pz);
        piece.scale.set(w,h,d);
        piece.rotation.set(slope,yaw,0);
        piece.updateMatrix();
        blocks.push(piece.matrix.clone());
        tones.push(new THREE.Color(color));
      };
      put(0,-.26,4.7,.24,depth+.04,0x676b73);
      for (let j=-2; j<=2; j++) {
        put(j*.8,-.1,.795,.2,depth-.006,paving[(i*7+j+4)%4]);
      }
      if (i%3===2) {
        put(0,.004,.38,.012,.38,0x516781,Math.PI/4);
        put(0,.012,.19,.012,.19,0xfad185,Math.PI/4);
      }
      for (const side of [-1,1]) {
        put(side*2.18,.13,.36,.57,depth,0x65727e);
        put(side*2.18,.44,.43,.105,depth+.01,0xb6c2bc);
        put(side*2.07,-.53,.58,.42,depth+.09,0x737d87);
        put(side*1.88,.004,.056,.015,depth,0xa68a56);
        if (i%5===0) {
          put(side*2.19,.42,.46,.78,.52,0x8696a3);
          put(side*2.19,.8,.55,.13,.61,0xc5c9c4);
          put(side*2.19,.68,.49,.067,.54,0xe7bc74);
        }
      }
    }

    function addTorch(x: number, y: number, z: number): void {
      if (pack.candelabrum) {
        const torch = pack.candelabrum.clone();
        torch.position.set(x, y, z);
        scene.add(torch);
      } else {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.5, 8), trimStoneMat);
        post.position.set(x, y + 0.75, z);
        scene.add(post);
      }

      const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.05, 0.45) });
      lanternCores.push(coreMat);
      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), coreMat);
      flame.position.set(x, y + 1.95, z);
      scene.add(flame);

      const pLight = new THREE.PointLight(0xffb74d, 0.0, 12);
      pLight.position.set(x, y + 2.05, z);
      scene.add(pLight);
      lanternLights.push(pLight);
    }

    for (const sx of [-2.35, 2.35]) {
      for (const sz of [-spanHalf * 0.92, spanHalf * 0.92]) {
        const pz = riverMidZ + sz;
        const t = sz / spanHalf;
        const py = 0.45 + (1 - t * t) * 0.9;
        addTorch(sx, py, pz);
      }
    }


    // 6. Real Sculpted Stone Ruins around Boss Courtyard (z around -20)
    if (pack.columns.length > 0) {
      const columnSpots = [
        { x: -9.5, z: -15.5, idx: 0, rot: 0.2 },
        { x: 9.5, z: -15.5, idx: 0, rot: 1.4 },
        { x: -11.5, z: -24.5, idx: 1, rot: 0.9 },
        { x: 11.5, z: -24.5, idx: 2, rot: 2.1 },
        { x: -4.2, z: -29.0, idx: 0, rot: 0.5 },
        { x: 4.2, z: -29.0, idx: 0, rot: 2.8 },
      ];
      for (const cs of columnSpots) {
        const tmpl = pack.columns[cs.idx % pack.columns.length];
        const col = tmpl.clone();
        col.position.set(cs.x, getTerrainOnlyHeight(cs.x, cs.z) - 0.1, cs.z);
        col.rotation.y = cs.rot;
        scene.add(col);
        obstacles.push({ x: cs.x, z: cs.z, radius: 0.95 });
      }
      // Ruins entrance torches
      addTorch(-5.2, getGroundHeight(-5.2, -13.5), -13.5);
      addTorch(5.2, getGroundHeight(5.2, -13.5), -13.5);
    }

    // Broken courses of dressed stone around the courtyard. The gaps are wide enough to dodge through.
    for (const [cx, cz, yaw] of [[-8, -27, 0.3], [8, -27, -0.3], [-12, -19, 1.25]]) {
      for (let col = 0; col < 6; col++) {
        const rows = [2, 3, 4, 4, 3, 1][col];
        for (let row = 0; row < rows; row++) {
          const along = (col - 2.5 + (row % 2) * 0.38) * 0.94;
          const x = cx + Math.cos(yaw) * along, z = cz - Math.sin(yaw) * along;
          const block = new THREE.Object3D();
          block.position.set(x, getTerrainOnlyHeight(x, z) + row * 0.46 + 0.14, z);
          block.rotation.set(0, yaw + (rand() - 0.5) * 0.06, (rand() - 0.5) * 0.05);
          block.scale.set(0.92, 0.48, 0.72 + 0.1 * rand());
          block.updateMatrix();
          blocks.push(block.matrix);
          tones.push(new THREE.Color(row === rows - 1 ? 0x9eac93 : 0x949d9e).multiplyScalar(0.78 + rand() * 0.24));
          if (row === 0) obstacles.push({ x, z, radius: 0.53 });
        }
      }
    }
    const masonry = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 1, 0.045),
      new THREE.MeshLambertMaterial({ name: 'Rock', map: stoneTex }), blocks.length);
    blocks.forEach((matrix, i) => { masonry.setMatrixAt(i, matrix); masonry.setColorAt(i, tones[i]); });
    masonry.castShadow = masonry.receiveShadow = true;
    scene.add(masonry);

    // 7. Real Sculpted Cherry Blossom Trees & Lush Woodland Trees
    const sakuraLocations = [
      { x: -6.5, z: 23.0, s: 1.15 },
      { x: 7.5, z: 21.5, s: 1.2 },
      { x: -18.5, z: 10.5, s: 1.3 },
      { x: 19.0, z: 9.0, s: 1.25 },
      { x: -19.5, z: -12.0, s: 1.35 },
      { x: 19.5, z: -14.0, s: 1.3 },
      { x: 0.0, z: -36.5, s: 1.4 },
    ];
    for (let i = 0; i < sakuraLocations.length; i++) {
      const loc = sakuraLocations[i];
      if (pack.sakuraTrees.length > 0) {
        const tree = pack.sakuraTrees[i % pack.sakuraTrees.length].clone();
        tree.position.set(loc.x, getTerrainOnlyHeight(loc.x, loc.z) - 0.2, loc.z);
        tree.rotation.y = rand() * Math.PI * 2;
        tree.scale.setScalar(loc.s);
        scene.add(tree);
        leafSprays.collect(tree, identity, true, lowQuality ? 4 : 7);
        landscape.tree(tree,loc.s,true);
        obstacles.push({ x: loc.x, z: loc.z, radius: 0.85 * loc.s });
      }
    }

    // Green woodland trees scattered around hills & cliffs
    for (let i = 0; i < 16; i++) {
      if (pack.trees.length === 0) break;
      const a = (i / 16) * Math.PI * 2 + (rand() - 0.5) * 0.2;
      const r = 26 + rand() * (ISLAND_RADIUS - 30);
      const tx = Math.cos(a) * r;
      const tz = Math.sin(a) * r;
      if (Math.abs(tz - getRiverCenterZ(tx)) < getRiverHalfWidth(tx) + 2.8) continue;
      if (Math.abs(tx - getTrailCenterX(tz)) < 4.5) continue;

      const tree = pack.trees[i % pack.trees.length].clone();
      const sc = 0.95 + rand() * 0.5;
      tree.position.set(tx, getTerrainOnlyHeight(tx, tz) - 0.2, tz);
      tree.rotation.y = rand() * Math.PI * 2;
      tree.scale.setScalar(sc);
      scene.add(tree);
      leafSprays.collect(tree, identity, false, lowQuality ? 2 : 4);
      landscape.tree(tree,sc,false);
      obstacles.push({ x: tx, z: tz, radius: 0.8 * sc });
    }
  }
  if (!onPeak && !city && !timeless) buildIslandLandmarks();
  const turnMills = city ? buildWindhaven(scene, obstacles, getGroundHeight, WATER_LEVEL) : null;
  if (city) {
    // The south trail ends at a broken stone circle with an opening facing town.
    const ruins = pack.columns.map(() => [] as {pos: THREE.Vector3; rotY: number; scale: number}[]);
    for (let i = 1; i < 14 && ruins.length; i++) {
      const angle = i*Math.PI/7;
      const x = 10*Math.sin(angle), z = 91-10*Math.cos(angle);
      const scale = 1.18 + 0.32*Math.sin(i*7);
      ruins[(i%4 === 0 ? 0 : i)%ruins.length].push({
        pos: new THREE.Vector3(x,getGroundHeight(x,z)-0.25,z), rotY:angle, scale
      });
      obstacles.push({x,z,radius:0.82*scale});
    }
    ruins.forEach((items,i) => scatterInstancedModel(scene,pack.columns[i],items,true));

    // 7. Real Sculpted Cherry Blossom Trees & Lush Woodland Trees
    const sakuraLocations = [
      {x:-8,z:19,s:1.25}, {x:9,z:22,s:1.45}, {x:-18,z:14,s:1.15}, {x:21,z:15,s:1.3},
      {x:-14,z:-49,s:1.05}, {x:14,z:-49,s:1.02}, {x:-11,z:-67,s:1.2}, {x:11,z:-67,s:1.35},
      {x:-13,z:-91,s:1.12}, {x:13,z:-91,s:1.2}, {x:-48,z:56,s:1.4}, {x:48,z:56,s:1.4},
    ];
    for (let i = 0; i < sakuraLocations.length; i++) {
      const loc = sakuraLocations[i];
      if (pack.sakuraTrees.length > 0) {
        const tree = pack.sakuraTrees[i % pack.sakuraTrees.length].clone();
        tree.position.set(loc.x, getTerrainOnlyHeight(loc.x, loc.z) - 0.2, loc.z);
        tree.rotation.y = rand() * Math.PI * 2;
        tree.scale.setScalar(loc.s);
        scene.add(tree);
        leafSprays.collect(tree, identity, true, lowQuality ? 4 : 7);
        landscape.tree(tree,loc.s,true);
        obstacles.push({ x: loc.x, z: loc.z, radius: 0.85 * loc.s });
      }
    }

    const forest = pack.trees.map(() => [] as {pos: THREE.Vector3; rotY: number; scale: number}[]);
    for (let i = 0; i < 345 && forest.length; i++) {
      const angle = rand() * 2 * Math.PI;
      const radius = 26 + rand() * 105;
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      if (inTown(x,z) || Math.abs(z - getRiverCenterZ(x)) < getRiverHalfWidth(x) + 4 ||
        Math.abs(x - getTrailCenterX(z)) < 6 || Math.hypot(Math.abs(x)-50,z-51) < 14 ||
        Math.hypot(x,z-91)<14 || Math.hypot(Math.abs(x)-46,z+69) < 9) continue;
      const scale = 0.88 + rand()*0.94;
      forest[i % forest.length].push({ pos:new THREE.Vector3(x,getTerrainOnlyHeight(x,z)-0.22,z), rotY:rand()*6.28, scale });
      obstacles.push({x,z,radius:0.52*scale});
    }
    forest.forEach((trees,i) => scatterInstancedModel(scene,pack.trees[i],trees,true,near(58)));
    if (lowQuality) {
      // Preserve the distant treeline without submitting full branch geometry.
      const silhouette = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.13,.27,4,5),
        new THREE.MeshLambertMaterial({color:0x765140}));
      trunk.position.y = 2;
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.64,0),
        new THREE.MeshLambertMaterial({color:0x669260}));
      crown.position.y = 4.65;
      crown.scale.y = .82;
      silhouette.add(trunk,crown);
      scatterInstancedModel(scene,silhouette,forest.flat(),false,{updates,distance:58,distant:true});
    }
  }

  // 8. Real Sculpted Mossy Rocks & Rim Boulders
  if (pack.rocks.length > 0 && !hell) {
    const rockTransforms = pack.rocks.map(() => [] as { pos: THREE.Vector3; rotY: number; scale: number }[]);

    // Cliff rim boulders
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + (rand() - 0.5) * 0.1;
      const dist = ISLAND_RADIUS - 2.2 + (rand() - 0.5) * 2.2;
      const rx = Math.cos(a) * dist;
      const rz = Math.sin(a) * dist;
      if (Math.abs(rz - getRiverCenterZ(rx)) < getRiverHalfWidth(rx) + 1.4) continue;
      if (onPeak && isSanctuaryPaved(rx, rz)) continue;
      if (enka && isEnkanomiyaPaved(rx, rz)) continue;
      rockTransforms[i % pack.rocks.length].push({
        pos: new THREE.Vector3(rx, getTerrainOnlyHeight(rx, rz) - 0.35, rz),
        rotY: rand() * Math.PI * 2,
        scale: 1.0 + rand() * 1.45,
      });
    }

    // Riverbank rocks
    for (let i = 0; i < 24; i++) {
      const rx = -ISLAND_RADIUS + 6 + rand() * (ISLAND_RADIUS * 2 - 12);
      if (Math.abs(rx) < (city ? 10 : enka ? 7 : 4.2)) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const rz = getRiverCenterZ(rx) + side * (getRiverHalfWidth(rx) + 0.6 + rand() * 1.4);
      if (inTown(rx,rz) || Math.hypot(rx, rz) > ISLAND_RADIUS - 4) continue;
      rockTransforms[i % pack.rocks.length].push({
        pos: new THREE.Vector3(rx, getTerrainOnlyHeight(rx, rz) - 0.25, rz),
        rotY: rand() * Math.PI * 2,
        scale: 0.65 + rand() * 0.85,
      });
    }

    for (let i = 0; i < pack.rocks.length; i++) {
      scatterInstancedModel(scene, pack.rocks[i], rockTransforms[i], true);
      const size = new THREE.Box3().setFromObject(pack.rocks[i]).getSize(new THREE.Vector3());
      for (const rock of rockTransforms[i]) {
        landscape.stones(rock.pos.x,rock.pos.z,Math.min(size.x,size.z)*rock.scale*.42);
        obstacles.push({ x: rock.pos.x, z: rock.pos.z, radius: Math.min(size.x, size.z) * rock.scale * 0.42 });
      }
    }
  }

  // 9. Real Sculpted Bushes, Soft Grass Clumps & Wildflowers (Instanced for 60 FPS!)
  if (pack.bushes.length > 0 && !timeless) {
    const bushTransforms = pack.bushes.map(() => [] as { pos: THREE.Vector3; rotY: number; scale: number }[]);
    for (let i = 0; i < (city ? 120 : 42); i++) {
      const a = rand() * Math.PI * 2;
      const r = 8 + rand() * (ISLAND_RADIUS - 12);
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      if (inTown(bx, bz) || Math.abs(bz - getRiverCenterZ(bx)) < getRiverHalfWidth(bx) + 1.8) continue;
      if (Math.abs(bx - getTrailCenterX(bz)) < 3.6 && bz > -20 && bz < (city ? 105 : 28)) continue;
      if (Math.hypot(bx, bz + 20) < 9.5) continue;
      if (onPeak && isSanctuaryPaved(bx, bz)) continue;
      bushTransforms[i % pack.bushes.length].push({
        pos: new THREE.Vector3(bx, getTerrainOnlyHeight(bx, bz) - 0.12, bz),
        rotY: rand() * Math.PI * 2,
        scale: 0.8 + rand() * 0.65,
      });
    }
    for (let i = 0; i < pack.bushes.length; i++) {
      scatterInstancedModel(scene, pack.bushes[i], bushTransforms[i], true);
      const transform = new THREE.Object3D();
      for (const bush of bushTransforms[i]) {
        landscape.shade(bush.pos.x,bush.pos.z,bush.scale*1.88,.54);
        transform.position.copy(bush.pos);
        transform.rotation.y = bush.rotY;
        transform.scale.setScalar(bush.scale);
        transform.updateMatrix();
        leafSprays.collect(pack.bushes[i], transform.matrix, false, 8);
      }
    }
  }

  leafSprays.addTo(scene);

  if (pack.grassTufts.length > 0 && !timeless) {
    const grassTransforms = pack.grassTufts.map(() => [] as { pos: THREE.Vector3; rotY: number; scale: number }[]);
    for (let i = 0; i < (city ? 2200 : 650); i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (ISLAND_RADIUS - 3.0);
      const gx = Math.cos(a) * r;
      const gz = Math.sin(a) * r;
      if (inTown(gx, gz) || Math.abs(gz - getRiverCenterZ(gx)) < getRiverHalfWidth(gx) + 1.2) continue;
      if (Math.abs(gx - getTrailCenterX(gz)) < 2.2 && gz > -20 && gz < (city ? 105 : 28)) continue;
      if (Math.hypot(gx, gz + 20) < 8.5) continue;
      if (onPeak && isSanctuaryPaved(gx, gz)) continue;
      grassTransforms[i % pack.grassTufts.length].push({
        pos: new THREE.Vector3(gx, getTerrainOnlyHeight(gx, gz) - 0.08, gz),
        rotY: rand() * Math.PI * 2,
        scale: 0.42 + rand() * 0.48,
      });
    }
    for (let i = 0; i < pack.grassTufts.length; i++) {
      scatterInstancedModel(scene, pack.grassTufts[i], grassTransforms[i], false, near(28));
    }
  }

  if (pack.flowers.length > 0 && !timeless) {
    const flowerTransforms: { pos: THREE.Vector3; rotY: number; scale: number }[] = [];
    for (let i = 0; i < (city ? 480 : 160); i++) {
      const a = rand() * Math.PI * 2;
      const r = 4 + rand() * (ISLAND_RADIUS - 7.5);
      const fx = Math.cos(a) * r;
      const fz = Math.sin(a) * r;
      if (inTown(fx, fz) || Math.abs(fz - getRiverCenterZ(fx)) < getRiverHalfWidth(fx) + 1.4) continue;
      if (city ? Math.abs(fx - getTrailCenterX(fz)) < 2.5 && fz > -20 && fz < 105 : Math.hypot(fx, fz + 20) < 8.5) continue;
      if (onPeak && isSanctuaryPaved(fx, fz)) continue;
      flowerTransforms.push({
        pos: new THREE.Vector3(fx, getTerrainOnlyHeight(fx, fz) - 0.04, fz),
        rotY: rand() * Math.PI * 2,
        scale: 0.7 + rand() * 0.55,
      });
    }
    scatterInstancedModel(scene, pack.flowers[0], flowerTransforms, false, near(36));
  }

  if (city || onPeak || timeless) {
    for (const o of obstacles) {
      if (o.radius < .7) continue;
      landscape.shade(o.x,o.z,o.radius+1.45,.34);
    }
  }
  const wind = landscape.add(scene,topGeo);
  // 10. Distant Horizon Mountains + Floating Islands + Clouds
  const mtnMat = createToonMaterial(0x647d96);
  for (let i = 0; i < (onPeak || timeless ? 0 : 16); i++) {
    const a = (i / 16) * Math.PI * 2 + 0.15;
    const dist = city ? 196 + rand() * 32 : 128 + rand() * 35;
    const h = city ? 58 + rand() * 52 : 36 + rand() * 34;
    const rad = city ? 48 + rand() * 24 : 28 + rand() * 22;
    const ridge = new THREE.ConeGeometry(rad,h,14,7);
    {
      const points = ridge.attributes.position;
      for (let j=0; j<points.count; j++) {
        const x = points.getX(j), y = points.getY(j), z = points.getZ(j);
        const height = y/h+0.5;
        const crag = 1 + 0.19*Math.sin(0.2*x + i)*Math.cos(0.24*z);
        points.setXYZ(j,x*crag + 16*height*height, y + 8*Math.sin(x*0.21+z*0.08), z*crag);
      }
      ridge.computeVertexNormals();
    }
    const mtn = new THREE.Mesh(ridge, mtnMat);
    mtn.position.set(Math.cos(a) * dist, h * 0.35 - 12, Math.sin(a) * dist);
    mtn.rotation.y = rand() * Math.PI;
    scene.add(mtn);
  }

  const cloudMat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: getToonGradientMap(),
    transparent: true,
    opacity: 0.9,
  });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < (timeless ? 0 : 18); i++) {
    const cGrp = new THREE.Group();
    const angle = (i / 18) * Math.PI * 2;
    const dist = city ? 145 + rand() * 55 : 78 + rand() * 65;
    const y = city ? 25 + rand() * 28 : i % 2 === 0 ? -6 + rand() * 6 : 22 + rand() * 18;
    cGrp.position.set(Math.cos(angle) * dist, y, Math.sin(angle) * dist);
    for (let k = 0; k < 5; k++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(4.5 + rand() * 4.0, 1), cloudMat);
      puff.position.set((k - 2) * 4.2, (rand() - 0.5) * 1.8, (rand() - 0.5) * 3.0);
      puff.scale.y = 0.58;
      cGrp.add(puff);
    }
    scene.add(cGrp);
    clouds.push(cGrp);
  }

  // 11. Falling Cherry Blossom Petals + Night Fireflies
  // The peak has its own, denser petal fall; Enkanomiya has rising spirit motes.
  const petalCount = onPeak || timeless ? 0 : 80;
  const petalTex = getPetalTexture();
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
    const r = rand() * (ISLAND_RADIUS - 4);
    sp.position.set(Math.cos(a) * r, 1 + rand() * 16, Math.sin(a) * r);
    const sc = 0.07 + rand() * 0.09;
    sp.scale.set(sc, sc, 1);
    scene.add(sp);
    petals.push({
      sprite: sp,
      speedY: 0.8 + rand() * 0.85,
      phase: rand() * Math.PI * 2,
      drift: 0.65 + rand() * 0.85,
    });
  }

  const fireflyCount = timeless ? 0 : 60;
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
    const r = 3 + rand() * (ISLAND_RADIUS - 6);
    const base = new THREE.Vector3(
      Math.cos(a) * r,
      getTerrainOnlyHeight(Math.cos(a) * r, Math.sin(a) * r) + 1.2 + rand() * 2.4,
      Math.sin(a) * r
    );
    sp.position.copy(base);
    sp.scale.setScalar(0.32);
    scene.add(sp);
    fireflies.push({ sprite: sp, base, phase: rand() * Math.PI * 2 });
  }

  // Day -> Afternoon -> Night Cycle (Enkanomiya starts in Evernight with Dainichi Mikoshi blazing)
  let timeOfDay = timeless ? 0.68 : 0.08;
  const cycleSpeed = 1 / 90;

  const dayKey: SkyKey = {
    top: new THREE.Color(0x2563eb),
    mid: new THREE.Color(0x7dd3fc),
    hor: new THREE.Color(0xe0f2fe),
    fog: new THREE.Color(0xdbf3ff),
    sunCol: new THREE.Color(0xfffbeb),
    sunInt: 2.0,
    hemiSky: new THREE.Color(0xe0f2fe),
    hemiGnd: new THREE.Color(0x858291),
    hemiInt: 1.16,
    cloud: new THREE.Color(0xffffff),
    waterShallow: new THREE.Color(0x83bcad),
    waterDeep: new THREE.Color(0x40858b),
    stars: 0,
    lantern: 0,
  };

  const afternoonKey: SkyKey = {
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
    waterShallow: new THREE.Color(0xa5b39a),
    waterDeep: new THREE.Color(0x496c78),
    stars: 0.18,
    lantern: 0.9,
  };

  const nightKey: SkyKey = {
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
    waterShallow: new THREE.Color(0x526f83),
    waterDeep: new THREE.Color(0x0f172a),
    stars: 1.0,
    lantern: 2.5,
  };

  if (onPeak) {
    Object.assign(dayKey, wisteriaPalette.day);
    Object.assign(afternoonKey, wisteriaPalette.afternoon);
    Object.assign(nightKey, wisteriaPalette.night);
    fog.density = 0.0062;
  } else if (enka) {
    Object.assign(dayKey, enkanomiyaPalette.day);
    Object.assign(afternoonKey, enkanomiyaPalette.afternoon);
    Object.assign(nightKey, enkanomiyaPalette.night);
    fog.density = 0.009;
  } else if (hell) {
    Object.assign(dayKey, infernoPalette.day);
    Object.assign(afternoonKey, infernoPalette.afternoon);
    Object.assign(nightKey, infernoPalette.night);
    fog.density = 0.0075;
  }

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

    peak?.setSky(skyUniforms.horizonColor.value, cloudMat.color, sunLight.intensity);
    inferno?.setSky(skyUniforms.horizonColor.value, cloudMat.color);
    abyss?.setSky(skyUniforms.horizonColor.value, cloudMat.color, sunLight.intensity);

    const lanternStrength = THREE.MathUtils.lerp(a.lantern, b.lantern, k);
    for (const pl of lanternLights) pl.intensity = lanternStrength;
    for (const cm of lanternCores) {
      const glow = 0.55 + lanternStrength * 0.45;
      cm.color.setRGB(1.25 * glow, 0.88 * glow, 0.35 * glow);
    }
    for (const mat of fireflyMats) {
      mat.opacity = Math.max(0, (skyUniforms.starAlpha.value - 0.15) * 1.1);
    }

    if (enka) {
      sunDisc.visible = false;
      moonDisc.visible = false;
      sunLight.position.set(10, 36, ENKA.towerZ + 6);
    } else if (hell) {
      sunDisc.visible = moonDisc.visible = false;
      skyUniforms.uEclipse.value = 1 - THREE.MathUtils.smoothstep(t, 0.3, 0.6);
      sunLight.position.set(-38, 52, 6);
    } else {
      const sunAngle = t * Math.PI * 2 + 0.35;
      const sx = Math.cos(sunAngle) * 180;
      const sy = Math.sin(sunAngle) * 140;
      const sz = -90;
      sunDisc.position.set(sx, sy, sz);
      sunDisc.visible = sy > -12;

      moonDisc.position.set(-sx, -sy, -sz);
      moonDisc.visible = -sy > -12;

      if (sy > 5) {
        sunLight.position.set(sx * 0.32, Math.max(18, sy * 0.4), sz * 0.32);
      } else {
        sunLight.position.set(-sx * 0.32, Math.max(20, -sy * 0.4), -sz * 0.32);
      }
    }
  }

  weatherSurfaces(scene, riverUniforms.uFlow.value);
  return {
    water,
    obstacles,
    geysers,
    getTimePhaseLabel(): TimePhase {
      if (timeOfDay < 0.26 || timeOfDay > 0.88) return 'Day';
      if (timeOfDay < 0.56) return 'Afternoon';
      return 'Night';
    },
    advanceTimePhase(): void {
      const phase = this.getTimePhaseLabel();
      if (timeless) timeOfDay = phase === 'Night' ? 0.08 : 0.68;
      else if (phase === 'Day') timeOfDay = 0.36;
      else if (phase === 'Afternoon') timeOfDay = 0.68;
      else timeOfDay = 0.08;
      applyAtmosphere(timeOfDay);
    },
    update(dt: number, elapsed: number, viewer: THREE.Vector3) {
      wind.value = elapsed;
      if (updates.length && lastViewer.distanceToSquared(viewer) > 4) {
        lastViewer.copy(viewer);
        updates.forEach(update => update(viewer));
      }
      riverUniforms.uTime.value = elapsed;
      skyUniforms.uTime.value = elapsed;
      if (!timeless) timeOfDay = (timeOfDay + dt * cycleSpeed) % 1;
      applyAtmosphere(timeOfDay);

      peak?.update(elapsed);
      abyss?.update(elapsed);
      inferno?.update(elapsed);
      turnMills?.(elapsed);

      for (const p of petals) {
        p.sprite.position.y -= p.speedY * dt;
        p.sprite.position.x += Math.sin(elapsed * 1.4 + p.phase) * p.drift * dt + 0.45 * dt;
        p.sprite.position.z += Math.cos(elapsed * 1.1 + p.phase) * p.drift * dt;
        p.sprite.material.rotation = elapsed * 1.6 + p.phase;
        if (p.sprite.position.y < -0.5) {
          p.sprite.position.y = 13 + Math.random() * 5;
          p.sprite.position.x = (Math.random() - 0.5) * ISLAND_RADIUS * 1.4;
          p.sprite.position.z = (Math.random() - 0.5) * ISLAND_RADIUS * 1.4;
        }
      }

      for (const f of fireflies) {
        f.sprite.position.x = f.base.x + Math.sin(elapsed * 1.2 + f.phase) * 0.9;
        f.sprite.position.y = f.base.y + Math.sin(elapsed * 1.8 + f.phase) * 0.45;
        f.sprite.position.z = f.base.z + Math.cos(elapsed * 1.1 + f.phase) * 0.9;
      }

      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x += Math.sin(elapsed * 0.06 + i) * 0.009;
      }
    },
  };
}
