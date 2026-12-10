import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

export interface LoadedGameAssets {
  heroVrm: VRM | null;
  ultimateMonsterVrm: VRM | null;
  katanaTemplate: THREE.Object3D | null;
  shurikenTemplate: THREE.Object3D | null;
  regularMonsterTemplate: THREE.Object3D | null;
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
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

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

export async function loadVrmFromUrl(url: string): Promise<VRM | null> {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) return null;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    // VRM 0.0 models face -Z by default; rotateVRM0 aligns them to +Z
    VRMUtils.rotateVRM0(vrm);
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

async function loadFirstAvailableVrm(urls: string[]): Promise<VRM | null> {
  for (const url of urls) {
    const vrm = await loadVrmFromUrl(url);
    if (vrm) return vrm;
  }
  return null;
}

export async function loadAllGameAssets(): Promise<LoadedGameAssets> {
  const forcePublic = new URLSearchParams(window.location.search).has('public');
  const heroUrls = forcePublic ? ['./assets/vita-hero.vrm'] : ['./assets/hero.vrm', './assets/vita-hero.vrm'];
  const bossUrls = forcePublic
    ? ['./assets/shibu-boss.vrm']
    : ['./assets/ultimate_monster.vrm', './assets/shibu-boss.vrm'];

  const [heroVrm, ultimateMonsterVrm, katanaRaw, shurikenRaw, regularRaw] = await Promise.all([
    loadFirstAvailableVrm(heroUrls),
    loadFirstAvailableVrm(bossUrls),
    loadGlbSafe(encodeURI('./assets/Katana by Pichuliru - 15A7InejC7.glb')),
    loadGlbSafe(encodeURI('./assets/Shuriken by iPoly3D - w0Bl7XGt2w.glb')),
    loadGlbSafe('./assets/regular_monster.glb'),
  ]);

  let katanaTemplate: THREE.Object3D | null = null;
  if (katanaRaw) {
    const norm = normalizeObject(katanaRaw, 1.15, false);
    // Rotate so blade extends forward/up along +Y from grip
    norm.rotation.x = Math.PI / 2;
    const pivot = new THREE.Group();
    norm.position.y = 0.42;
    pivot.add(norm);
    katanaTemplate = pivot;
  }

  let shurikenTemplate: THREE.Object3D | null = null;
  if (shurikenRaw) {
    const norm = normalizeObject(shurikenRaw, 0.52, false);
    // Flat horizontal disc for spinning throws
    norm.rotation.x = Math.PI / 2;
    const pivot = new THREE.Group();
    pivot.add(norm);
    shurikenTemplate = pivot;
  }

  let regularMonsterTemplate: THREE.Object3D | null = null;
  if (regularRaw) {
    regularMonsterTemplate = normalizeObject(regularRaw, 2.05, true);
  }

  return {
    heroVrm,
    ultimateMonsterVrm,
    katanaTemplate,
    shurikenTemplate,
    regularMonsterTemplate,
  };
}
