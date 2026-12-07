import * as THREE from 'three';

let cachedGradientMap: THREE.DataTexture | null = null;
let cachedGlowTexture: THREE.CanvasTexture | null = null;
let cachedSlashTexture: THREE.CanvasTexture | null = null;

/**
 * Creates a crisp 3-band toon gradient map for anime/cel-style lighting.
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (cachedGradientMap) return cachedGradientMap;

  const colors = new Uint8Array([
    82, 82, 95, 255,     // shadow band
    178, 178, 190, 255,  // midtone band
    255, 255, 255, 255,  // lit highlight band
  ]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  cachedGradientMap = tex;
  return tex;
}

export function createToonMaterial(
  color: number,
  options: {
    emissive?: number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  } = {}
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
  });
}

/**
 * Soft radial glow sprite texture for particles & energy cores.
 */
export function getGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTexture) return cachedGlowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(180, 245, 255, 0.85)');
  grad.addColorStop(1, 'rgba(0, 180, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  cachedGlowTexture = tex;
  return tex;
}

/**
 * Crescent slash arc texture mapped onto a curved ring segment.
 */
export function getSlashTexture(): THREE.CanvasTexture {
  if (cachedSlashTexture) return cachedSlashTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const horiz = ctx.createLinearGradient(0, 0, 256, 0);
  horiz.addColorStop(0, 'rgba(255, 255, 255, 0)');
  horiz.addColorStop(0.3, 'rgba(120, 245, 255, 0.65)');
  horiz.addColorStop(0.75, 'rgba(255, 255, 255, 1)');
  horiz.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, 256, 64);

  // Fade top & bottom edges smoothly to form a sharp blade ribbon
  ctx.globalCompositeOperation = 'destination-in';
  const vert = ctx.createLinearGradient(0, 0, 0, 64);
  vert.addColorStop(0, 'rgba(0,0,0,0)');
  vert.addColorStop(0.35, 'rgba(0,0,0,0.85)');
  vert.addColorStop(0.75, 'rgba(0,0,0,1)');
  vert.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(canvas);
  cachedSlashTexture = tex;
  return tex;
}
