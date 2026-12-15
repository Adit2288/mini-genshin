import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { getActiveMap, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, ISLAND_RADIUS, WATER_LEVEL } from './terrain';

/** Tileable slopes and two scales of noise. Precompute once instead of running
 * a noise function for every pixel of the lake, every frame. */
function flowTile(random: () => number) {
  const size = 192;
  const data = new Uint8Array(size * size * 4);
  const h = new Float32Array(size * size);
  for (const scale of [4, 8, 16, 32, 64]) {
    const grid = Float32Array.from({ length: scale * scale }, random);
    const value = (x: number, y: number) => grid[(x % scale) + (y % scale) * scale];
    for (let j = 0; j < size; j++) {
      const y = j * scale / size, b = Math.floor(y);
      const v = THREE.MathUtils.smoothstep(y - b, 0, 1);
      for (let i = 0; i < size; i++) {
        const x = i * scale / size, a = Math.floor(x);
        const u = THREE.MathUtils.smoothstep(x - a, 0, 1);
        const z = (1-v)*((1-u)*value(a,b)+u*value(a+1,b)) + v*((1-u)*value(a,b+1)+u*value(a+1,b+1));
        const index = i + j * size;
        h[index] += (z - .5) / Math.sqrt(scale);
        if (scale === 16) data[4*index+2] = 255*z;
        if (scale === 64) data[4*index+3] = 255*z;
      }
    }
  }
  const slope = (d: number) => THREE.MathUtils.clamp(128 + 1580*d, 0, 255);
  for (let i = 0; i < h.length; i++) {
    data[4*i] = slope(h[i] - h[(i+1)%size === 0 ? i+1-size : i+1]);
    data[4*i+1] = slope(h[i] - h[(i+size)%h.length]);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform mat4 textureMatrix;
  attribute float bedDepth;
  varying vec3 vPoint;
  varying float vDepth;
  varying vec4 vMirror;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.);
    float h = .022*sin(1.6*wp.x+.86*wp.z-uTime*2.15)
            + .014*sin(2.43*wp.z-uTime*1.49+.62*wp.x)
            + .009*sin(3.9*wp.x+2.1*wp.z-uTime*3.47);
    wp.y += h * smoothstep(.0,.4,bedDepth);
    vPoint = wp.xyz;
    vDepth = bedDepth;
    vMirror = textureMatrix * vec4(position, 1.);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vPoint;
  varying float vDepth;
  varying vec4 vMirror;
  uniform float uTime, uMirror;
  uniform vec3 uShallowColor, uDeepColor, uSky, uSun, uFoam;
  uniform vec4 uSplashes[6], uWake;
  uniform sampler2D uFlow, tDiffuse;
  uniform bool uCave;
  void main() {
    vec2 p = vPoint.xz;
    vec3 v = cameraPosition - vPoint;
    float dist = length(v);
    v /= max(.01,dist);
    float nearDetail = 1.-smoothstep(16.,64.,dist);
    float t = uTime;
    vec4 n1 = texture2D(uFlow,p*vec2(.082,.16)-vec2(.025,.009)*t);
    vec4 n2 = texture2D(uFlow,p.yx*vec2(.31,.19)+vec2(.016,-.037)*t+.009*n1.rg);
    vec4 n3 = texture2D(uFlow,p*vec2(.44,.73)-vec2(.081,.013)*t+.014*n1.gr);
    float grain = .56*n1.b + .29*n2.b + .15*n3.a;
    vec2 slope = (n1.rg-.5)*.28 + ((n2.gr-.5)*.135 + (n3.rg-.5)*.085)*nearDetail;
    float wash = 0.;
    // Local pressure fronts spread from hand entries and footfalls.
    if (dist < 35.) {
      for (int i=0; i<6; i++) {
        vec4 s = uSplashes[i];
        float age = t-s.z;
        if (age > 1.35 || s.w <= 0.) continue;
        vec2 d = p - s.xy - vec2(.12*age,0.);
        float radius = length(d);
        float front = radius - (.06+age*(.82+s.w*.34)) + .085*(grain-.5);
        float falloff = (1.-smoothstep(.04,1.35,age))*s.w;
        float ring = falloff*(1.-smoothstep(.0,.26,abs(front)));
        slope += d / max(radius,.05)*sin(32.*front)*ring*.48;
        wash += ring*(.22+.78*smoothstep(.37,.77,grain))*smoothstep(.32,1.,cos(front*39.));
      }
      // Twin diverging wakes. Water behind a swimmer breaks up into streaks.
      if (uWake.z > .01) {
        vec2 f = vec2(sin(uWake.w),cos(uWake.w));
        vec2 delta = p - uWake.xy;
        float back = .39-dot(delta,f);
        float width = abs(dot(delta,vec2(f.y,-f.x)));
        float wake = smoothstep(-.16,.24,back)*(1.-smoothstep(.45,3.2,back))*uWake.z;
        float ridge = width - .19 - .31*back + (grain-.5)*.34;
        wash += wake * ((1.-smoothstep(.0,.16,abs(ridge)))*.72 + .66*(1.-smoothstep(.0,.44,width)))
            * smoothstep(.27,.8,n2.a);
        slope += .18 * wake * cos(ridge*26.)*(1.-smoothstep(.0,.35,abs(ridge)));
      }
    }
    vec3 normal = normalize(vec3(slope.x,1.,slope.y));
    float fresnel = pow(1.-clamp(dot(normal,v),0.,1.),3.);
    vec3 r = reflect(-v,normal);
    float depth = max(.0,vDepth + (grain-.5)*.13);
    float shallows = 1.-smoothstep(.05,1.85,depth);
    vec3 water = mix(uDeepColor,uShallowColor,.15+.77*shallows);
    water *= vec3(.33,.8,1.)*(.66+grain*.41);
    // Broken light filaments on the shallows and foam where the bed rises.
    float lens = abs(n1.b+n2.b-1.);
    float filament = (1.-smoothstep(.0,.055,lens))*smoothstep(.3,.95,n3.b);
    water += uFoam*filament*(.035+.125*shallows)*nearDetail;
    float edge = depth + .046*sin(t*2.1+grain*6.+p.x*1.8);
    float foam = (1.-smoothstep(.02,.16,edge))*smoothstep(.28,.65,grain);
    foam += .30*(1.-smoothstep(.0,.036,abs(edge-.22)))*smoothstep(.4,.75,n2.b);
    vec3 sky = mix(uSky,uDeepColor,.55)*vec3(.54,.84,1.);
    vec3 reflection = sky*(.83+.24*n1.b+.15*n2.a);
    #ifdef PLANAR
      if (uMirror > .0) {
        vec2 uv = vMirror.xy / max(vMirror.w,.001);
        uv += slope * vec2(.054,.135) * (1.+fresnel);
        vec3 image = min(texture2D(tDiffuse,clamp(uv,.002,.998)).rgb,vec3(2.));
        reflection = mix(sky,image,uMirror);
      }
    #endif
    float glitter = pow(max(0.,dot(r,normalize(uSun))),180.);
    float glints = smoothstep(.67,.92,n2.a)*smoothstep(.62,.92,n1.b)*smoothstep(.48,.85,n3.r);
    vec3 col = mix(water,reflection,.15+.57*fresnel);
    col += (glitter*1.48 + glints*1.25)*uFoam;
    if (uCave) col += uFoam*exp(-abs(p.x+1.6*(n1.b-.5))*.48)*(.13+n2.b*.17);
    float white = clamp(foam + wash,0.,1.);
    col = mix(col, uFoam*1.35,white*.82);
    float alpha = .39 + .43*smoothstep(.0,1.45,depth) + .12*fresnel;
    gl_FragColor = vec4(col, mix(alpha,.98,white));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function buildWater(scene: THREE.Scene, low: boolean, random: () => number, sky: THREE.Color, sun: THREE.Vector3, ground = getTerrainOnlyHeight) {
  const cave = getActiveMap() === 'enkanomiya';
  const lake = getActiveMap() === 'windhaven';
  const geo = new THREE.PlaneGeometry(ISLAND_RADIUS*2.02, 1, lake ? 222 : 144, lake ? 52 : 28);
  const pos = geo.attributes.position;
  const depth = new Float32Array(pos.count);
  for (let i=0; i<pos.count; ++i) {
    const x = pos.getX(i);
    const z = getRiverCenterZ(x) - pos.getY(i)*getRiverHalfWidth(x)*2;
    const k = Math.min(1,(ISLAND_RADIUS-.55)/Math.hypot(x,z));
    pos.setXY(i,x*k,-z*k);
    depth[i] = Math.max(0,WATER_LEVEL-ground(x*k,z*k));
  }
  geo.setAttribute('bedDepth', new THREE.BufferAttribute(depth,1));
  const shared = {
    uTime: { value: 0 }, uFlow: { value: flowTile(random) },
    uShallowColor: { value: new THREE.Color() }, uDeepColor: { value: new THREE.Color() },
    uFoam: { value: new THREE.Color(cave ? 0x79eaff : 0xd6fcff) },
    uSky: { value: sky }, uSun: { value: sun }, uCave: { value: cave },
    uSplashes: { value: Array.from({length:6}, () => new THREE.Vector4(0,0,-10,0)) },
    uWake: { value: new THREE.Vector4(0,0,0,0) }, uMirror: { value: 0 },
  };
  const shader = { vertexShader, fragmentShader, uniforms: {
    textureMatrix: { value: new THREE.Matrix4() }, tDiffuse: { value: null }, color: { value: null },
  }};
  const mesh = low ? new THREE.Mesh(geo, new THREE.ShaderMaterial(shader)) :
    new Reflector(geo, { shader, textureWidth: 480, textureHeight: 272, multisample: 0, clipBias: .002 });
  const material = mesh.material as THREE.ShaderMaterial;
  Object.assign(material.uniforms, shared);
  material.transparent = true;
  material.depthWrite = false;
  if (!low) {
    material.defines.PLANAR = 1;
    const reflect = mesh.onBeforeRender.bind(mesh);
    mesh.onBeforeRender = (...args) => {
      const eye = args[2].position;
      const shore = Math.abs(eye.z-getRiverCenterZ(eye.x))-getRiverHalfWidth(eye.x);
      shared.uMirror.value = 1-THREE.MathUtils.smoothstep(shore,13,24);
      if (shared.uMirror.value > 0 && eye.y > WATER_LEVEL) reflect(...args);
    };
  }
  mesh.name = 'River surface';
  mesh.rotation.x = -Math.PI/2;
  mesh.position.y = WATER_LEVEL;
  mesh.renderOrder = 1;
  scene.add(mesh);

  let cursor = 0;
  return {
    uniforms: shared,
    ripple(point: THREE.Vector3, strength: number) {
      shared.uSplashes.value[cursor].set(point.x,point.z,shared.uTime.value,strength);
      cursor = (cursor+1)%shared.uSplashes.value.length;
    },
    wake(at: THREE.Vector3, yaw: number, speed: number, dt: number) {
      const w = shared.uWake.value;
      const intensity = THREE.MathUtils.damp(w.z,Math.min(1,speed/2.35),7,dt);
      if (speed > .01) w.set(at.x,at.z,intensity,yaw);
      else w.z = intensity;
    },
  };
}
