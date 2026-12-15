import * as THREE from 'three';
import { getActiveMap, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, ISLAND_RADIUS, WATER_LEVEL } from './terrain';

type P = [number,number,number];
const {sin,cos,PI} = Math;

/**
 * Sample the actual triangles used for the banks. Invert the square-to-disk
 * projection in buildWorld, then interpolate across the same diagonal as
 * PlaneGeometry. This is used at load time only, including on coarse meshes.
 */
export function shoreHeight(terrain: THREE.PlaneGeometry, radius: number) {
  const grid = terrain.attributes.position;
  const n = terrain.parameters.widthSegments;
  const row = n + 1;
  const cell = (x: number, d: number) => {
    const b = 2 + d;
    const uv = 2*x / Math.sqrt(b + Math.sqrt(Math.max(0, b*b - 8*x*x)));
    return THREE.MathUtils.clamp((uv+1)*.5*n,0,n);
  };
  return (x: number, z: number) => {
    const u = x/radius, v = z/radius;
    const d = u*u - v*v;
    const i = cell(u,d), j = cell(v,-d);
    const col = Math.min(n-1,Math.floor(i)), line = Math.min(n-1,Math.floor(j));
    const a = col + line*row;
    const s = i-col, t = j-line;
    const left = grid.getY(a+row), right = grid.getY(a+1);
    if (s+t <= 1) return (1-s-t)*grid.getY(a) + s*right + t*left;
    return (s+t-1)*grid.getY(a+row+1) + (1-s)*left + (1-t)*right;
  };
}

/** Low shore props use one static mesh. Placement has a separate seed so changing
 * their density cannot change the tree colliders or the routes across a map. */
export function dressShore(scene: THREE.Scene, low: boolean, rand: () => number, ground = getTerrainOnlyHeight) {
  const cave = getActiveMap() === 'enkanomiya';
  const lake = getActiveMap() === 'windhaven';
  const positions: number[] = [], colors: number[] = [];
  const tri = (a: P,b: P,c: P, base: THREE.Color,tip=base) => {
    positions.push(...a,...b,...c);
    colors.push(base.r,base.g,base.b, base.r,base.g,base.b, tip.r,tip.g,tip.b);
  };
  const tone = (hex: number, gain = 1) => new THREE.Color(hex).multiplyScalar(gain);
  const wet = tone(cave ? 0x122c51 : 0x394041);
  const edge = tone(cave ? 0x4694a6 : 0x84925c);
  const leaf = tone(cave ? 0x11798c : 0x49703d);
  const tip = tone(cave ? 0x6afaff : 0xcbd570, cave ? 1.75 : 1);
  const bloom = tone(cave ? 0x74dfff : 0xff94bb, 1.4);
  const white = tone(0xfff6eb,1.3);
  const stamen = tone(cave ? 0x57ffff : 0xffc14e, 1.6);
  const pebble = (x: number,z: number,r: number) => {
    const y = ground(x,z)-Math.min(.034,r*.21);
    const yaw = rand()*PI, height = r*(.46+rand()*.57);
    const rock = tone(cave ? 0x507a95 : rand() < .45 ? 0x999891 : 0x747b7a, .69 + rand()*.58);
    const top = r > .19 && rand() > .33 ? edge : rock.clone().multiplyScalar(1.24);
    const sides = r > .21 ? 7 : 5;
    const bot: P[] = [], rim: P[] = [];
    for (let j=0;j<sides;j++) {
      const a = j*2*PI/sides;
      const u = cos(a)*r*(1+rand()*.32), v = sin(a)*r*.82;
      const dx = u*cos(yaw)-v*sin(yaw), dz = u*sin(yaw)+v*cos(yaw);
      bot.push([x+dx,Math.min(y-height*.63,ground(x+dx,z+dz)-.11),z+dz]);
      const lip = THREE.MathUtils.lerp(y,ground(x+dx*.78,z+dz*.78),.68);
      rim.push([x+dx*.78,lip+height*(.42+.48*rand()),z+dz*.78]);
    }
    for (let j=0;j<sides;j++) {
      const k = (j+1)%sides;
      tri(bot[j],bot[k],rim[j],wet,rock);
      tri(rim[j],rim[k],bot[k],rock,wet);
      tri(rim[k],rim[j],[x+r*.13,y+height,z],rock,top);
    }
  };
  function spray(x: number,z: number,height: number) {
    const y = ground(x,z)-.115;
    for (let i=0;i<10;i++) {
      const a = i*2.4+rand()*.5, w = .025+rand()*.037;
      const h = height*(.56+rand()*.73);
      const bend = h*(.22+rand()*.51);
      const p = (f: number, side: number, lift: number): P =>
        [x+cos(a)*bend*f-sin(a)*side,y+h*lift,z+sin(a)*bend*f+cos(a)*side];
      const l = p(.23,-w*.64,.69), r = p(.23,w*.64,.69);
      tri(p(0,-w,0),p(0,w,0),l,wet,leaf);
      tri(l,r,p(0,w,0),leaf,wet);
      tri(l,r,p(1,0,.93+rand()*.29),leaf,tip);
    }
    if (rand() < .43) {
      const h = y+height*1.41;
      const color = cave ? stamen : tone(0x905937);
      for (let j=0;j<4;j++) {
        const point = (i: number, r: number, lift: number): P => [x+cos(i*PI*.5)*r,lift,z+sin(i*PI*.5)*r];
        tri(point(j,.018,h),point(j+1,.018,h),[x,y,z],edge,leaf);
        tri(point(j,.038,h),point(j+1,.038,h),[x,h+.19,z],color,cave ? white : color);
        tri(point(j,.038,h),point(j+1,.038,h),[x,h-.055,z],color);
      }
    }
  }
  function lily(x: number,z: number, flower: boolean) {
    const y = WATER_LEVEL+.036;
    const r = .125+rand()*.131, spin = rand()*PI*2;
    const p = (a: number, k: number, dy: number): P => [x+cos(a)*k,y+dy,z+sin(a)*k];
    for (let i=0;i<12;i++) {
      const a = spin+i*.49;
      tri(p(a,r,0),p(a+.49,r,.015),[x,y+.026,z],i%2 ? leaf : edge,leaf);
      if (!flower) continue;
      const f = spin+i*2.4, inner = i>6;
      const apex = p(f,inner ? .075 : .153,inner ? .2 : .128);
      const l = p(f-.55,.082,.078), b = p(f+.55,.082,.078);
      tri(l,b,[x,y+.025,z],bloom,stamen);
      tri(l,b,apex,bloom,white);
    }
  }
  for (const sign of [-1,1]) {
    for (let x = 4.2-ISLAND_RADIUS; x<ISLAND_RADIUS-3; x+= (low ? 2.25 : 1.4)*(.54+rand())) {
      if (Math.abs(x) < (lake ? 5.5 : 3.9)) continue;
      const bank = (px: number,d: number) => getRiverCenterZ(px) + sign*(getRiverHalfWidth(px)+d);
      if (Math.hypot(x,bank(x,1)) > ISLAND_RADIUS-2.4) continue;
      const inland = rand()*1.12;
      const rocks = low ? 6 : 11;
      for(let i=0;i<rocks;i++) {
        const px = x+rand()*1.9-.95;
        const r = i===0 ? .24+rand()*.28 : .046+rand()**2*.14;
        pebble(px,bank(px,inland-1.42+rand()*1.74),r);
      }
      if(rand()<.71) for(let i=0;i<4;i++) {
        const px = x+rand()*.81;
        spray(px,bank(px,rand()*.46-.32),.34+rand()*.54);
      }
      if(rand()<.24) for(let i=0;i<5;i++) {
        const px = x+cos(i*2.4)*.37;
        lily(px,bank(px,-.96+sin(i*2.4)*.29),i===0 || i===3);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({vertexColors:true, side:THREE.DoubleSide});
  const bank = new THREE.Mesh(geo,mat);
  bank.name = 'River stones, reeds and lilies';
  bank.receiveShadow = true;
  scene.add(bank);
}
