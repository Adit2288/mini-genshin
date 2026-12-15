import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { HumanoidAnimSource } from './retarget';
import type { HeroId } from './heroes';
import type { ElfTextures } from './elf';

export interface WorldAssetPack {
  trees: THREE.Object3D[];
  sakuraTrees: THREE.Object3D[];
  bushes: THREE.Object3D[];
  grassTufts: THREE.Object3D[];
  flowers: THREE.Object3D[];
  rocks: THREE.Object3D[];
  columns: THREE.Object3D[];
  walls: THREE.Object3D[];
  candelabrum: THREE.Object3D | null;
}

export interface LoadedGameAssets {
  heroVrm: VRM | null;
  /** Who the hero is dressed as. Vita when left out. */
  hero?: HeroId;
  elfTextures?: ElfTextures | null;
  ultimateMonsterVrm: VRM | null;
  animSource: HumanoidAnimSource | null;
  katanaTemplate: THREE.Object3D | null;
  shurikenTemplate: THREE.Object3D | null;
  hammerTemplate: THREE.Object3D | null;
  scytheTemplate: THREE.Object3D | null;
  regularMonsterTemplate: THREE.Object3D | null;
  worldPack: WorldAssetPack;
}

const gltfLoader = new GLTFLoader();
gltfLoader.register((parser) => new VRMLoaderPlugin(parser));

function normalizeObject(
  obj: THREE.Object3D,
  targetMaxDimension: number,
  groundAtZero: boolean
): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(obj);

  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);

  const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
  const scale = targetMaxDimension / maxDim;
  obj.scale.multiplyScalar(scale);

  obj.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(obj);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  obj.position.x -= scaledCenter.x;
  obj.position.z -= scaledCenter.z;
  obj.position.y -= groundAtZero ? scaledBox.min.y : scaledCenter.y;

  wrapper.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return wrapper;
}

export function prepareKatana(raw: THREE.Object3D): THREE.Group {
  const norm = normalizeObject(raw, 1.15, false);
  const pivot = new THREE.Group();
  // Handle extends 0.155m behind the grip; blade extends 0.995m forward.
  // The supplied file's long axis is already Y, so no axis rotation is needed.
  norm.position.y = 0.42;
  pivot.add(norm);
  return pivot;
}

function makeSakuraVariant(treeObj: THREE.Object3D, tintHex: number): THREE.Object3D {
  const clone = treeObj.clone(true);
  clone.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const replaced = mats.map((m) => {
      const matName = (m?.name || '').toLowerCase();
      if (matName.includes('green') || matName.includes('leaf') || matName.includes('foliage')) {
        const next = m.clone() as THREE.MeshStandardMaterial;
        next.color.setHex(tintHex).multiplyScalar(matName.includes('dark') ? 0.70 : 1);
        next.emissive = new THREE.Color(tintHex);
        next.emissiveIntensity = 0.08;
        return next;
      }
      return m;
    });
    mesh.material = Array.isArray(mesh.material) ? replaced : replaced[0];
  });
  return clone;
}

/** Limit oversized model textures before the first WebGL upload. Cloned VRM
 * materials share their Texture.source, so each source is scaled at most once. */
function fitModelTextures(root: THREE.Object3D): void {
  const fit = (texture: unknown) => {
    if (!(texture instanceof THREE.Texture)) return;
    const image = texture.image;
    if (!(image instanceof HTMLImageElement || (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap))) return;
    const scale = 1024 / Math.max(image.width, image.height);
    if (scale >= 1) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    texture.image = canvas;
    texture.needsUpdate = true;
  };
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      Object.values(material).forEach(fit);
      if (material instanceof THREE.ShaderMaterial) {
        for (const uniform of Object.values(material.uniforms)) fit(uniform.value);
      }
    }
  });
}

export async function loadVrmFromUrl(url: string, performanceMode = false): Promise<VRM | null> {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) return null;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    if (performanceMode) fitModelTextures(vrm.scene);
    vrm.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });
    return vrm;
  } catch {
    return null;
  }
}

export async function loadVrmFromFile(file: File): Promise<VRM | null> {
  const blobUrl = URL.createObjectURL(file);
  try {
    return await loadVrmFromUrl(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

async function loadGlbSafe(url: string): Promise<THREE.Object3D | null> {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}

async function loadAnimSource(url: string): Promise<HumanoidAnimSource | null> {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    return { root: gltf.scene, clips: gltf.animations || [] };
  } catch {
    return null;
  }
}

export async function loadAllGameAssets(performanceMode = false): Promise<LoadedGameAssets> {
  const [
    heroVrm,
    ultimateMonsterVrm,
    animSource,
    katanaRaw,
    shurikenRaw,
    hammerRaw,
    scytheRaw,
    regularRaw,
    tree1,
    tree3,
    tree4,
    birch2,
    bush1,
    bush2,
    bushBerries,
    grass1,
    grassShort,
    flowers1,
    plant3,
    rock1,
    rock4,
    rockMoss1,
    rockMoss3,
    rockMoss5,
    col1,
    colBroken1,
    colBroken2,
    stoneWall,
    candelabrumRaw,
  ] = await Promise.all([
    loadVrmFromUrl('./assets/vita-hero.vrm', performanceMode),
    loadVrmFromUrl('./assets/shibu-boss.vrm', performanceMode),
    loadAnimSource('./assets/anims-humanoid.glb'),
    loadGlbSafe(encodeURI('./assets/Katana by Pichuliru - 15A7InejC7.glb')),
    loadGlbSafe(encodeURI('./assets/Shuriken by iPoly3D - w0Bl7XGt2w.glb')),
    loadGlbSafe('./assets/weapons/Hammer_Double.glb'),
    loadGlbSafe('./assets/weapons/Scythe.glb'),
    loadGlbSafe('./assets/regular_monster.glb'),
    loadGlbSafe('./assets/world/CommonTree_1.glb'),
    loadGlbSafe('./assets/world/CommonTree_3.glb'),
    loadGlbSafe('./assets/world/CommonTree_4.glb'),
    loadGlbSafe('./assets/world/BirchTree_2.glb'),
    loadGlbSafe('./assets/world/Bush_1.glb'),
    loadGlbSafe('./assets/world/Bush_2.glb'),
    loadGlbSafe('./assets/world/BushBerries_1.glb'),
    loadGlbSafe('./assets/world/Grass.glb'),
    loadGlbSafe('./assets/world/Grass_Short.glb'),
    loadGlbSafe('./assets/world/Flowers.glb'),
    loadGlbSafe('./assets/world/Plant_3.glb'),
    loadGlbSafe('./assets/world/Rock_1.glb'),
    loadGlbSafe('./assets/world/Rock_4.glb'),
    loadGlbSafe('./assets/world/Rock_Moss_1.glb'),
    loadGlbSafe('./assets/world/Rock_Moss_3.glb'),
    loadGlbSafe('./assets/world/Rock_Moss_5.glb'),
    loadGlbSafe('./assets/world/Column.glb'),
    loadGlbSafe('./assets/world/Column_Broken.glb'),
    loadGlbSafe('./assets/world/Column_Broken2.glb'),
    loadGlbSafe('./assets/world/ModularStoneWall.glb'),
    loadGlbSafe('./assets/world/Candelabrum_tall.glb'),
  ]);

  let katanaTemplate: THREE.Object3D | null = null;
  if (katanaRaw) {
    katanaTemplate = prepareKatana(katanaRaw);
  }

  let shurikenTemplate: THREE.Object3D | null = null;
  if (shurikenRaw) {
    const norm = normalizeObject(shurikenRaw, 0.5, false);
    norm.rotation.x = Math.PI / 2;
    const pivot = new THREE.Group();
    pivot.add(norm);
    shurikenTemplate = pivot;
  }

  let hammerTemplate: THREE.Object3D | null = null;
  if (hammerRaw) {
    const norm = normalizeObject(hammerRaw, 1.85, false);
    const pivot = new THREE.Group();
    norm.position.y = 0.5;
    pivot.add(norm);
    hammerTemplate = pivot;
  }

  let scytheTemplate: THREE.Object3D | null = null;
  if (scytheRaw) {
    const norm = normalizeObject(scytheRaw, 1.75, false);
    const pivot = new THREE.Group();
    norm.position.y = 0.45;
    pivot.add(norm);
    scytheTemplate = pivot;
  }

  const regularMonsterTemplate = regularRaw ? normalizeObject(regularRaw, 2.1, true) : null;

  // Keep organic surfaces matte. Shared materials keep the instanced vegetation inexpensive.
  const colors: Record<string, number> = { Green: 0x83ac73, DarkGreen: 0x567f62,
    Wood: 0x80624e, Rock: 0x899497, RockLight: 0xadb6ac };
  for (const asset of [tree1, tree3, tree4, birch2, bush1, bush2, bushBerries, grass1,
    grassShort, flowers1, plant3, rock1, rock4, rockMoss1, rockMoss3, rockMoss5, stoneWall, col1, colBroken1, colBroken2]) {
    asset?.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        const key = mat.name.split('.')[0];
        if (colors[key]) mat.color.setHex(colors[key]);
        mat.metalness = 0;
        mat.roughness = 0.94;
      }
    });
  }

  const greenRaw = [tree1, tree3, birch2].filter((x): x is THREE.Object3D => x !== null);
  const trees = greenRaw.map((t) => normalizeObject(t.clone(true), 6.8, true));

  const sakuraRaw = [tree4, tree1, tree3].filter((x): x is THREE.Object3D => x !== null);
  const sakuraTints = [0xf9a8d4, 0xfbcfe8, 0xf472b6];
  const sakuraTrees = sakuraRaw.map((t, i) =>
    normalizeObject(makeSakuraVariant(t, sakuraTints[i % sakuraTints.length]), 7.2, true)
  );

  const bushes = [bush1, bush2, bushBerries, plant3]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((b) => normalizeObject(b, 1.8, true));

  const grassTufts = [grass1, grassShort]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((g) => {
      const n = normalizeObject(g, 0.72, true);
      n.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.castShadow = false;
      });
      return n;
    });

  const flowers = [flowers1]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((f) => {
      const n = normalizeObject(f, 0.7, true);
      n.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.castShadow = false;
      });
      return n;
    });

  const rocks = [rockMoss1, rockMoss3, rockMoss5, rock1, rock4]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((r) => normalizeObject(r, 2.2, true));

  const columns = [col1, colBroken1, colBroken2]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((c, idx) => normalizeObject(c, idx === 0 ? 5.8 : 3.2, true));

  const walls = [stoneWall]
    .filter((x): x is THREE.Object3D => x !== null)
    .map((w) => normalizeObject(w, 4.8, true));

  const candelabrum = candelabrumRaw ? normalizeObject(candelabrumRaw, 1.9, true) : null;

  return {
    heroVrm,
    ultimateMonsterVrm,
    animSource,
    katanaTemplate,
    shurikenTemplate,
    hammerTemplate,
    scytheTemplate,
    regularMonsterTemplate,
    worldPack: {
      trees,
      sakuraTrees,
      bushes,
      grassTufts,
      flowers,
      rocks,
      columns,
      walls,
      candelabrum,
    },
  };
}
