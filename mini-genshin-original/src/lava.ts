import * as THREE from 'three';
import type { buildWater } from './water';
import { getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, INFERNO, ISLAND_RADIUS, WATER_LEVEL } from './terrain';

let tile: THREE.DataTexture | null = null;

/**
 * Tileable cracked crust, computed once. Red: distance to the nearest crack.
 * Green and alpha: broad and fine noise. Blue: one random value per plate.
 */
export function lavaTile(random: () => number): THREE.DataTexture {
  if (tile) return tile;
  const size = 256, cells = 9;
  const px = Float32Array.from({ length: cells * cells }, random);
  const py = Float32Array.from({ length: cells * cells }, random);
  const tone = Float32Array.from({ length: cells * cells }, random);
  const noise = (scale: number) => {
    const grid = Float32Array.from({ length: scale * scale }, random);
    const at = (x: number, y: number) => grid[(x % scale) + (y % scale) * scale];
    return (i: number, j: number) => {
      const x = (i * scale) / size, y = (j * scale) / size;
      const a = Math.floor(x), b = Math.floor(y);
      const u = THREE.MathUtils.smoothstep(x - a, 0, 1), v = THREE.MathUtils.smoothstep(y - b, 0, 1);
      return (1 - v) * ((1 - u) * at(a, b) + u * at(a + 1, b)) + v * ((1 - u) * at(a, b + 1) + u * at(a + 1, b + 1));
    };
  };
  const broad = noise(6), middle = noise(14), fine = noise(64);
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const b = 0.62 * broad(i, j) + 0.38 * middle(i, j);
    // Bend the cells, so that no crack is a straight line.
    const x = (i * cells) / size + (middle(i, j) - 0.5) * 0.7, y = (j * cells) / size + (broad(i, j) - 0.5) * 0.7;
    const cx = Math.floor(x), cy = Math.floor(y);
    let d1 = 9, d2 = 9, id = 0;
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
      const c = ((cx + u + 2 * cells) % cells) + ((cy + v + 2 * cells) % cells) * cells;
      const d = Math.hypot(cx + u + px[c] - x, cy + v + py[c] - y);
      if (d < d1) { d2 = d1; d1 = d; id = c; } else if (d < d2) d2 = d;
    }
    data.set([Math.min(255, (d2 - d1) * 340), 255 * b, 255 * tone[id], 255 * fine(i, j)], 4 * (i + j * size));
  }
  tile = new THREE.DataTexture(data, size, size);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.generateMipmaps = true;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.anisotropy = 4;
  tile.needsUpdate = true;
  return tile;
}

/** Shared by the river, the falls and the sea of fire below. */
export const LAVA_GLSL = /* glsl */ `
  uniform sampler2D uCrust;
  uniform vec3 uShallowColor, uDeepColor;
  // Dark plates drifting on molten rock. heat: 0 is mostly crust, 1 is mostly molten.
  vec3 molten(vec2 p, vec2 drift, float heat, float t) {
    vec4 swirl = texture2D(uCrust, p * .021 - drift * .2 + vec2(.0, .004 * t));
    vec2 bend = (swirl.ga - .5) * .16;
    vec4 a = texture2D(uCrust, p * .062 - drift + bend);
    vec4 b = texture2D(uCrust, p.yx * .151 - drift.yx * 1.7 + bend.yx * 1.4);
    float warm = heat + (swirl.g - .5) * 1.5;
    float seam = 1. - smoothstep(.0, .16 + .52 * clamp(warm, 0., 1.), a.r);
    float vein = 1. - smoothstep(.0, .2, b.r);
    float glow = clamp(seam * 1.05 + vein * .36 * (.4 + seam) + smoothstep(.45, 1.15, warm) * (.46 + .4 * b.g), 0., 1.);
    vec3 crust = uDeepColor * (.45 + .9 * a.b) * (.65 + .7 * b.a);
    vec3 fire = mix(uShallowColor * vec3(.42, .16, .1), uShallowColor * .82, smoothstep(.2, .62, glow));
    fire = mix(fire, uShallowColor * vec3(1.05, 1.75, 1.5), smoothstep(.8, 1., glow) * .7);
    return mix(crust, fire, smoothstep(.06, .36, glow));
  }
`;

/** The river of fire. Same handles as `buildWater`, so the rest of the game need not know which one is there. */
export function buildLava(scene: THREE.Scene, random: () => number, sky: THREE.Color, sun: THREE.Vector3, ground = getTerrainOnlyHeight): ReturnType<typeof buildWater> {
  const position: number[] = [], bed: number[] = [], index: number[] = [];
  const point = (x: number, z: number) => {
    position.push(x, WATER_LEVEL, z);
    bed.push(Math.max(0, WATER_LEVEL - ground(x, z)));
  };
  const long = 150, across = 18;
  for (let i = 0; i <= long; i++) for (let j = 0; j <= across; j++) {
    const x = (i / long * 2 - 1) * (ISLAND_RADIUS - 0.3);
    const z = getRiverCenterZ(x) + (j / across * 2 - 1) * (getRiverHalfWidth(x) + 0.1);
    const k = Math.min(1, (ISLAND_RADIUS - 0.4) / Math.hypot(x, z));
    point(x * k, z * k);
    if (i === long || j === across) continue;
    const q = i * (across + 1) + j;
    index.push(q, q + 1, q + across + 1, q + 1, q + across + 2, q + across + 1);
  }
  for (const p of INFERNO.pools) {
    const start = bed.length;
    point(p.x, p.z);
    for (let ring = 1; ring <= 4; ring++) for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, r = (p.r + 0.1) * ring / 4;
      point(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r);
      const here = start + 1 + (ring - 1) * 28, next = (i + 1) % 28;
      if (ring === 1) index.push(start, here + i, here + next);
      else index.push(here - 28 + i, here + i, here + next, here - 28 + i, here + next, here - 28 + next);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('bedDepth', new THREE.Float32BufferAttribute(bed, 1));
  geo.setIndex(index);

  const uniforms = {
    uTime: { value: 0 }, uFlow: { value: lavaTile(random) },
    uShallowColor: { value: new THREE.Color() }, uDeepColor: { value: new THREE.Color() },
    uFoam: { value: new THREE.Color(0xffc46a) }, uSky: { value: sky }, uSun: { value: sun }, uCave: { value: false },
    uSplashes: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -10, 0)) },
    uWake: { value: new THREE.Vector4(0, 0, 0, 0) }, uMirror: { value: 0 },
  };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime, uCrust: uniforms.uFlow, uShallowColor: uniforms.uShallowColor, uDeepColor: uniforms.uDeepColor,
      uSplashes: uniforms.uSplashes, uHaze: uniforms.uSky,
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float bedDepth;
      varying vec3 vPoint;
      varying float vDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.);
        wp.y += (.05 * sin(.7 * wp.x + .5 * wp.z - uTime * .8) + .03 * sin(1.3 * wp.z - .9 * wp.x - uTime * 1.1)) * smoothstep(.1, .9, bedDepth);
        vPoint = wp.xyz;
        vDepth = bedDepth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uHaze;
      uniform vec4 uSplashes[6];
      varying vec3 vPoint;
      varying float vDepth;
      ${LAVA_GLSL}
      void main() {
        vec2 p = vPoint.xz;
        float bank = 1. - smoothstep(.0, .55, vDepth);
        vec3 col = molten(p, vec2(.016, .003) * uTime, .2 + .75 * bank, uTime);
        for (int i = 0; i < 6; i++) {
          vec4 s = uSplashes[i];
          float age = uTime - s.z;
          if (age > 1.5 || s.w <= 0.) continue;
          float d = distance(p, s.xy);
          float ring = (1. - smoothstep(.0, .5, abs(d - age * 2.4))) + (1. - smoothstep(.0, 1.1, d)) * (1. - age / 1.5);
          col += uShallowColor * vec3(1.2, 1.5, 1.6) * ring * s.w * (1. - age / 1.5) * .7;
        }
        col = mix(col, uHaze, smoothstep(40., 130., distance(cameraPosition, vPoint)) * .5);
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.name = 'River of fire';
  mesh.frustumCulled = false;
  scene.add(mesh);

  let cursor = 0;
  return {
    uniforms,
    ripple(at, strength) {
      uniforms.uSplashes.value[cursor].set(at.x, at.z, uniforms.uTime.value, strength);
      cursor = (cursor + 1) % uniforms.uSplashes.value.length;
    },
    // Nobody swims here.
    wake() {},
  };
}

/**
 * Cracked volcanic ground: the terrain material takes its plates from the crust texture.
 * Wild ground glows through its cracks, and everything near the lava is lit from below.
 */
export function scorchGround(material: THREE.Material, crust: THREE.Texture, hot: { value: THREE.Color }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCrust = { value: crust };
    shader.uniforms.uHot = hot;
    shader.vertexShader = 'varying vec3 vRock;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvRock = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = 'uniform sampler2D uCrust; uniform vec3 uHot; varying vec3 vRock;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 plate = texture2D(uCrust, vRock.xz * .07);
        vec4 chip = texture2D(uCrust, vRock.zx * .21);
        vec4 patches = texture2D(uCrust, vRock.xz * .013);
        float rift = 1. - smoothstep(.0, .2, plate.r);
        diffuseColor.rgb *= (.68 + .5 * plate.b) * (.7 + .55 * chip.a) * (1. - .55 * rift) * (.82 + .18 * smoothstep(.0, .2, chip.r));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float low = exp(-max(0., vRock.y - ${WATER_LEVEL.toFixed(2)}) * 2.3);
        // No glow under the road, the field and the throne, where it could hide a vent.
        float open = smoothstep(.5, .72, patches.g) * smoothstep(4.5, 9., abs(vRock.x)) *
          smoothstep(13., 18., distance(vRock.xz, vec2(0., ${INFERNO.fieldZ.toFixed(1)}))) * smoothstep(13., 17., distance(vRock.xz, vec2(0., ${INFERNO.throneZ.toFixed(1)})));
        totalEmissiveRadiance += uHot * (pow(1. - smoothstep(.0, .13, plate.r), 2.) * (.75 * open + low) + low * low * .4);`);
  };
  material.customProgramCacheKey = () => 'scorched-ground';
}
