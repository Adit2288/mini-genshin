import * as THREE from 'three';
import type { WorldAssetPack } from '../assets';
import type { PlayerController } from '../player';
import { getGlowTexture, getPetalTexture } from '../toon';
import { ARENA, SIDES, type Pair } from './match';

// Tile joints, inlaid brass compass and perimeter markings share a single draw call.
function inlay(low: boolean) {
  const canvas = document.createElement('canvas');
  const s = canvas.width = canvas.height = low ? 1024 : 2048;
  const g = canvas.getContext('2d')!;
  g.translate(s / 2, s / 2);
  g.scale(s / 1024, s / 1024);
  g.fillStyle = '#152943';
  g.fillRect(-512, -512, 1024, 1024);
  for (let i = -7; i < 7; i++) for (let j = -7; j < 7; j++) {
    const x = i * 80, y = j * 80;
    const n = Math.sin(31 * i + 73 * j) * 3;
    g.fillStyle = `hsl(209, 29%, ${38 + n}%)`;
    g.fillRect(x + .8, y + .8, 78.4, 78.4);
    g.fillStyle = '#b8d7ed42';
    g.fillRect(x + 1, y + 1, 78, 1);
  }
  function circle(r: number, w: number, color: string) {
    g.beginPath(); g.arc(0, 0, r, 0, 2 * Math.PI);
    g.strokeStyle = color; g.lineWidth = w; g.stroke();
  }
  circle(475, 79, '#162e48');
  circle(450, 8, '#bffbff');
  circle(438, 3, '#e9bf79');
  circle(504, 5, '#d3bb78');
  for (const r of [86, 97, 273, 277, 421]) circle(r, r === 97 ? 5 : 2, '#edce8f');
  for (let i = 0; i < 16; i++) {
    g.rotate(Math.PI / 8);
    g.beginPath(); g.moveTo(0, 34); g.lineTo(-31, 112);
    g.lineTo(0, i % 2 ? 196 : 270); g.lineTo(31, 112); g.closePath();
    g.fillStyle = '#1e3d57a6'; g.fill();
    g.lineWidth = 2.5; g.strokeStyle = '#f4d69c'; g.stroke();
    g.beginPath(); g.moveTo(0, 109); g.lineTo(0, i % 2 ? 196 : 270); g.stroke();
    g.beginPath(); g.arc(0, 428, 121, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    for (let d = -3; d <= 3; d++) {
      g.save(); g.rotate(d * Math.PI / 64);
      g.fillStyle = d ? '#c6b48f' : '#9defff';
      g.fillRect(d ? -1.5 : -5, 465, d ? 11 : 10, d ? 4 : 26); g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = low ? 2 : 8;
  return tex;
}

export function buildArena(scene: THREE.Scene, pack: WorldAssetPack, low: boolean) {
  const base = new THREE.Group();
  scene.add(base);
  base.position.set(0, ARENA.y, ARENA.z);
  scene.fog = new THREE.FogExp2(0x6784b0, .03);
  scene.background = new THREE.Color(0x6784b0);
  scene.add(new THREE.HemisphereLight(0xe7f4ff, 0xb0a7c4, 1.7));
  const sun = new THREE.DirectionalLight(0xffdfad, 2.1);
  sun.position.set(-7, 16, ARENA.z + 8);
  sun.target = base;
  if (!low) {
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left:-12, right:12, bottom:-12, top:12, far:46 });
    sun.shadow.normalBias = .018;
    sun.shadow.mapSize.set(1024, 1024);
  }
  scene.add(sun);
  const deck = new THREE.Mesh(new THREE.CircleGeometry(9.1, 128),
    new THREE.MeshStandardMaterial({ map: inlay(low), roughness: .79 }));
  deck.rotation.x = -Math.PI / 2;
  deck.receiveShadow = true;
  base.add(deck);
  const tide = {value:0};
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(9.1,9.18,.5,128,1,true), new THREE.MeshStandardMaterial({color:0x29374c}));
  rim.position.y = -.25;
  base.add(rim);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(115, 56),new THREE.ShaderMaterial({
    uniforms: {tide},
    vertexShader: `varying vec2 p;
      void main(){
        p=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 p;
      uniform float tide;
      void main(){
        float r=length(p);
        float waves=sin(p.x*2.3+p.y*3.1+tide)+sin(p.y*5.8+sin(p.x*3.4)-tide*1.4);
        float crest=sin((r+waves*.085)*12.-tide*2.);
        vec3 col=mix(vec3(.018,.11,.205),vec3(.1,.28,.44),smoothstep(9.,25.,r+waves));
        col+=vec3(.13,.36,.39)*smoothstep(.93,1.,crest)*max(0.,waves)*.44;
        col+=vec3(.05,.45,.5)*exp(-abs(r-9.15+waves*.05)*2.4);
        gl_FragColor=vec4(mix(col,vec3(.135,.24,.43),smoothstep(20.,44.,r)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -.38;
  base.add(pool);
  const stone = new THREE.MeshStandardMaterial({color: 0x445876, flatShading: true});
  const peak = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 48; i++) {
    const a = Math.PI * 2 * i / 48, r = 29 + 9 * Math.sin(i * 17);
    const m = new THREE.Mesh(peak, stone);
    m.position.set(r * Math.sin(a), -3, r * Math.cos(a));
    m.scale.set(5, 9 + 5 * Math.sin(i * 109), 5);
    m.rotation.z = Math.cos(i) * .28;
    base.add(m);
  }
  const gold = new THREE.MeshBasicMaterial({color: 0xffde95});
  const gem = new THREE.OctahedronGeometry(.48);
  const glowMat = new THREE.SpriteMaterial({map: getGlowTexture(), color: 0xffba56, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false});
  const stars: THREE.Mesh[] = [];
  const place = (source: THREE.Object3D | undefined, height: number, x: number, z: number) => {
    if (!source) return;
    const model = source.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const scale = height / Math.max(.01, bounds.max.y - bounds.min.y);
    model.scale.multiplyScalar(scale);
    model.position.set(x, -bounds.min.y * scale - .48, z);
    base.add(model);
  };
  for (let i = 0; i < 12; i++) {
    const a = Math.PI * 2 * i / 12, x = Math.sin(a), z = Math.cos(a);
    place(pack.columns[0], 4.7, x * 18.5, z * 18.5);
    const star = new THREE.Mesh(gem, gold);
    star.position.set(x * 18.5, 5, z * 18.5);
    star.scale.y = 1.7;
    stars.push(star); base.add(star);
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(5); star.add(glow);
    const trees = pack.sakuraTrees.length ? pack.sakuraTrees : pack.trees;
    place(trees[i % trees.length], 6 + (i % 3), Math.sin(a + .26) * 21, Math.cos(a + .26) * 21);
    place(pack.rocks[i % pack.rocks.length], 1.7, x * 18.5, z * 18.5);
  }
  const flecks = new THREE.BufferGeometry();
  const coords = Array.from({length: low ? 360 : 930}, (_, n) => n % 3 === 1 ? Math.random() * 11 : Math.random() * 36 - 18);
  flecks.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  const petals = new THREE.Points(flecks, new THREE.PointsMaterial({map:getPetalTexture(), transparent:true, size:.14, color:0xffcfde, depthWrite:false}));
  base.add(petals);
  const rings = SIDES.map(i => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(.47, .51, 48), new THREE.MeshBasicMaterial({color: i ? 0xff967c : 0x72f4ff}));
    ring.rotation.x = -Math.PI / 2;
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.65), new THREE.MeshBasicMaterial({
      color:0x071634, map:getGlowTexture(), transparent:true, opacity:.74, depthWrite:false,
    }));
    shade.position.z = -.006;
    ring.add(shade); base.add(ring);
    return ring;
  });
  return (seconds: number, fighters: Pair<PlayerController>) => {
    tide.value = seconds;
    petals.rotation.y = seconds * .045;
    petals.position.y = Math.cos(seconds * .4) * .8;
    stars.forEach((star, i) => { star.rotation.y = seconds; star.position.y = 5.4 + .2 * Math.sin(seconds * 1.5 + i); });
    fighters.forEach((p,i) => rings[i].position.set(p.position.x, .017, p.position.z - ARENA.z));
  };
}
