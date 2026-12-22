import * as THREE from 'three';
import { getActiveMap, getRiverCenterZ, getRiverHalfWidth, getTrailCenterX, inTown, ISLAND_RADIUS } from './terrain';
import { isSanctuaryPaved } from './wisteria';

const { sin, cos, PI } = Math;
type Ground = (x: number, z: number) => number;

/** A batch of small static details with per-instance tint. No collision objects. */
class Scatter {
  private items: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  private transform = new THREE.Object3D();

  put(x: number, y: number, z: number, w: number, h: number, d: number,
      yaw: number, color: number, gain = 1, roll = 0) {
    const o = this.transform;
    o.position.set(x,y,z);
    o.scale.set(w,h,d);
    o.rotation.set(0,yaw,roll,'YXZ');
    o.updateMatrix();
    this.items.push({matrix:o.matrix.clone(), color:new THREE.Color(color).multiplyScalar(gain)});
  }

  add(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material) {
    if (!this.items.length) return;
    const mesh = new THREE.InstancedMesh(geometry,material,this.items.length);
    this.items.forEach(({matrix,color},i) => {
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,color);
    });
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

export class Landscape {
  private roots = new Scatter();
  private chips = new Scatter();
  private petals = new Scatter();
  private grass = new Scatter();
  private shadows: {x:number;z:number;r:number;strength:number}[] = [];
  private map = getActiveMap();
  private wind = {value:0};

  constructor(private ground: Ground, private random: () => number, private low: boolean) {}

  shade(x: number,z: number,r: number,strength: number) {
    this.shadows.push({x,z,r,strength});
  }

  tree(tree: THREE.Object3D, scale: number, blossom: boolean) {
    // The glTFs are centred on the whole crown. Find the foot of the actual trunk.
    tree.updateWorldMatrix(true,true);
    const p = new THREE.Vector3(), base = new THREE.Box3();
    tree.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const v = node.geometry.attributes.position;
      for (let i=0; i<v.count; i++) {
        p.fromBufferAttribute(v,i).applyMatrix4(node.matrixWorld);
        if (p.y < tree.position.y + .45*scale) base.expandByPoint(p);
      }
    });
    if (base.isEmpty()) return;
    const {x,z} = base.getCenter(p);
    const rand = this.random;
    this.shade(x,z,4.9*scale,.4);
    this.shade(x,z,2.15*scale,.60);
    for (let i=0; i<8; i++) {
      const a = i*PI/4 + rand()*.52, len = scale*(.57 + rand()*.69);
      const dx = cos(a)*len, dz = -sin(a)*len;
      const y = this.ground(x,z)+scale*(.15+rand()*.28);
      const end = this.ground(x+dx,z+dz)-.12;
      this.roots.put(x+dx/2,(y+end)/2,z+dz/2,.19*scale, Math.hypot(y-end,len),.15*scale,
        a,i%2 ? 0x725441 : 0x785743,.9+rand()*.25,-Math.PI/2-Math.atan2(y-end,len));
    }
    if (!blossom) return;
    for (let i=0; i<(this.low ? 95 : 185); i++) {
      const a = rand()*2*PI, r = Math.sqrt(rand())*4.1*scale;
      const u=x+cos(a)*r, v=z+sin(a)*r;
      this.petals.put(u,this.ground(u,v)+.022,v,.048+rand()*.056,.018,.05,a,
        rand()<.45 ? 0xffc6d8 : 0xf586af,1+rand()*.42);
    }
  }

  stones(x: number, z: number, radius: number) {
    const rand = this.random;
    this.shade(x,z,radius*1.9+.55,.55);
    for (let i=0; i<10; i++) {
      const a = i*2.4, d = radius*(.86 + rand()*.67);
      const u=x+cos(a)*d, v=z+sin(a)*d;
      if (Math.hypot(u,v)>ISLAND_RADIUS-.25) continue;
      const size = Math.min(.44,radius*(.07+.26*rand()));
      this.chips.put(u,this.ground(u,v)-.03,v,size,size*(.36+rand()*.55),size*.77,
        rand()*PI, i%3 ? 0x8c9085 : 0x717d65,.75+rand()*.45);
    }
  }

  private meadow() {
    const rand = this.random;
    const city = this.map==='windhaven', peak = this.map==='wisteria';
    const count = this.low ? 3900 : 7600;
    for (let i=0; i<count; i++) {
      const z = i%3 ? rand()*52 - 15 : (rand()-.5)*1.78*ISLAND_RADIUS;
      const path = getTrailCenterX(z);
      const x = i%3 ? path+(rand()-.5)*32 : (rand()-.5)*1.65*ISLAND_RADIUS;
      if (Math.hypot(x,z) > ISLAND_RADIUS-2 || inTown(x,z) || (peak && isSanctuaryPaved(x,z)) ||
        Math.abs(z-getRiverCenterZ(x)) < getRiverHalfWidth(x)+1.25 || Math.hypot(x,z+20)<9) continue;
      const dist = Math.abs(x-path);
      if (dist<2.25) {
        if (rand()<.58) continue;
        const r = .04+rand()**2*.19;
        this.chips.put(x,this.ground(x,z)-.012,z,r,r*.3,r*.69,rand()*PI,0xc4ac8c,.78+rand()*.4);
        continue;
      }
      if ((city && dist<3.6) || (peak && dist<4.2)) continue;
      const scale = (.14+rand()*.23) * Math.min(1,(dist-1.8)*.62);
      const sun = .82+.25*sin(x*1.36+sin(z)) + rand()*.25;
      this.grass.put(x,this.ground(x,z)-.019,z,scale*1.45,scale,scale*1.45,rand()*PI,
        rand()<.31 ? 0xc4cd67 : 0x91ba62,sun);
    }
  }

  add(scene: THREE.Scene, terrain: THREE.PlaneGeometry) {
    if (this.map!=='enkanomiya' && this.map!=='inferno') this.meadow();
    // Bake soft occlusion into existing ground vertices, including Performance.
    const pos = terrain.attributes.position, color = terrain.attributes.color;
    for (let i=0; i<pos.count; i++) {
      let shade=1;
      const x=pos.getX(i), z=pos.getZ(i);
      for (const s of this.shadows) {
        const dx=x-s.x;
        if (Math.abs(dx)>s.r) continue;
        const dz=z-s.z;
        const f=1-(dx*dx+dz*dz)/(s.r*s.r);
        if (f>0) shade *= 1-s.strength*f*f;
      }
      shade = Math.max(.35,shade);
      color.setXYZ(i,color.getX(i)*shade,color.getY(i)*shade,color.getZ(i)*Math.sqrt(shade));
    }
    this.roots.add(scene,new THREE.CylinderGeometry(.18,1,1,6),new THREE.MeshLambertMaterial({name:'Bark'}));
    this.chips.add(scene,new THREE.DodecahedronGeometry(),new THREE.MeshLambertMaterial({name:'Rock'}));
    this.petals.add(scene,new THREE.OctahedronGeometry(),new THREE.MeshLambertMaterial({emissive:0x260713}));
    const verts:number[]=[], tints:number[]=[];
    for (let j=0; j<7; j++) {
      const a=j*2.4, u=cos(a), v=sin(a), d=.08+j*.073;
      verts.push(u*d-.088*v,0,d*v+.088*u, u*(d+.23),1.2-.12*j,v*(d+.23),
        u*d+.088*v,0,d*v-.088*u);
      tints.push(.24,.36,.29, 1.12,1.24,1.1, .24,.36,.29);
    }
    const blades = new THREE.BufferGeometry();
    blades.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    blades.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));
    blades.computeVertexNormals();
    const grass = new THREE.MeshLambertMaterial({side:THREE.DoubleSide,vertexColors:true,emissive:0x0c1506});
    grass.onBeforeCompile = shader => {
      shader.uniforms.uWind = this.wind;
      shader.vertexShader = 'uniform float uWind;\n'+shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float gust = dot(instanceMatrix[3].xz,vec2(.53,.81)) + uWind * 1.75;
        transformed.x += position.y * (.14*sin(gust)+.08*sin(gust*2.1));
      `);
    };
    this.grass.add(scene,blades,grass);
    return this.wind;
  }
}
