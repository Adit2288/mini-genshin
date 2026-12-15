import * as THREE from 'three';

let cachedGradientMap: THREE.DataTexture | null = null;
let cachedGlowTexture: THREE.CanvasTexture | null = null;
let cachedSlashTexture: THREE.CanvasTexture | null = null;
let cachedPetalTexture: THREE.CanvasTexture | null = null;
let cachedGrassTexture: THREE.CanvasTexture | null = null;
let cachedStoneTexture: THREE.CanvasTexture | null = null;
let cachedBarkTexture: THREE.CanvasTexture | null = null;

/**
 * 4-band anime/cel shading gradient map for MeshToonMaterial.
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (cachedGradientMap) return cachedGradientMap;

  const colors = new Uint8Array([
    72, 74, 92, 255,
    145, 148, 165, 255,
    218, 220, 226, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  cachedGradientMap = tex;
  return tex;
}

export function createToonMaterial(
  color: number,
  options: {
    map?: THREE.Texture;
    emissive?: number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  } = {}
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    map: options.map ?? null,
    gradientMap: getToonGradientMap(),
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
  });
}

/**
 * Hand-painted stylized meadow grass texture (bright greens + warm sunlit patches).
 */
export function getGrassTexture(): THREE.CanvasTexture {
  if (cachedGrassTexture) return cachedGrassTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cac3a5';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 450; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 14 + Math.random() * 38;
    const hue = 65 + Math.random() * 18;
    const light = 42 + Math.random() * 18;
    ctx.fillStyle = `hsla(${hue}, 16%, ${light}%, 0.14)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(175, 240, 100, 0.28)' : 'rgba(55, 118, 42, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 8, y - 6 - Math.random() * 8);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedGrassTexture = tex;
  return tex;
}

/**
 * Weathered mossy stone ruin texture.
 */
export function getStoneTexture(): THREE.CanvasTexture {
  if (cachedStoneTexture) return cachedStoneTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Stagger the masonry joints across the tile boundary. Small chips and
  // warmer upper bevels catch the light without adding geometry to each block.
  ctx.fillStyle = '#55595f';
  ctx.fillRect(0, 0, 256, 256);
  for (let row=0; row<4; row++) {
    for (let column=-1; column<2; column++) {
      const x = column*128 + row%2*64, y = row*64;
      const light = 64 + Math.random()*7;
      const gradient = ctx.createLinearGradient(0,y,0,y+64);
      gradient.addColorStop(0, '#e4dec9');
      gradient.addColorStop(.06, 'hsl(206 7% '+light+'%)');
      gradient.addColorStop(.92, 'hsl(211 9% '+(light-7)+'%)');
      gradient.addColorStop(1, '#656873');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.roundRect(x+1,y+1,126,62,4);
      ctx.fill();
      for(let k=0;k<36;k++) {
        ctx.fillStyle = k%3 ? 'rgba(56,59,67,.12)' : 'rgba(220,226,198,.16)';
        ctx.beginPath();
        ctx.ellipse(x+6+Math.random()*116,y+4+Math.random()*55,Math.random()*5+.1,Math.random()*2+.1,0,0,Math.PI*2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedStoneTexture = tex;
  return tex;
}

/**
 * Textured dark cherry-tree bark.
 */
export function getBarkTexture(): THREE.CanvasTexture {
  if (cachedBarkTexture) return cachedBarkTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e342e';
  ctx.fillRect(0, 0, 128, 256);

  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 128;
    const y = Math.random() * 256;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(40, 24, 18, 0.55)' : 'rgba(121, 85, 72, 0.32)';
    ctx.lineWidth = 1.5 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 4, y + 18 + Math.random() * 24);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBarkTexture = tex;
  return tex;
}

/**
 * Soft radial glow sprite texture for particles, fireflies & energy cores.
 */
export function getGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTexture) return cachedGlowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(195, 245, 255, 0.85)');
  grad.addColorStop(1, 'rgba(0, 180, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  cachedGlowTexture = tex;
  return tex;
}

/**
 * Cherry blossom petal sprite texture.
 */
export function getPetalTexture(): THREE.CanvasTexture {
  if (cachedPetalTexture) return cachedPetalTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(32, 34, 4, 32, 32, 26);
  grad.addColorStop(0, '#ffe4ef');
  grad.addColorStop(0.65, '#f9a8d4');
  grad.addColorStop(1, 'rgba(244, 114, 182, 0)');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(32, 32, 16, 24, 0.3, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedPetalTexture = tex;
  return tex;
}

/**
 * Crescent slash arc texture mapped onto curved blade ribbons.
 */
export function getSlashTexture(): THREE.CanvasTexture {
  if (cachedSlashTexture) return cachedSlashTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const horiz = ctx.createLinearGradient(0, 0, 256, 0);
  horiz.addColorStop(0, 'rgba(255, 255, 255, 0)');
  horiz.addColorStop(0.28, 'rgba(120, 245, 255, 0.72)');
  horiz.addColorStop(0.75, 'rgba(255, 255, 255, 1)');
  horiz.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.fillStyle = horiz;
  ctx.fillRect(0, 0, 256, 64);

  ctx.globalCompositeOperation = 'destination-in';
  const vert = ctx.createLinearGradient(0, 0, 0, 64);
  vert.addColorStop(0, 'rgba(0,0,0,0)');
  vert.addColorStop(0.32, 'rgba(0,0,0,0.88)');
  vert.addColorStop(0.75, 'rgba(0,0,0,1)');
  vert.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(canvas);
  cachedSlashTexture = tex;
  return tex;
}
