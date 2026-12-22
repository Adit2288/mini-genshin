import * as THREE from 'three';
import type { Obstacle } from './world';

const { PI, sin, cos } = Math;
const stone = 0xb6b3aa, pale = 0xebe0c8, dark = 0x61545a, timber = 0x784d39;
const gold = 0xffc464, blue = 0x315579, teal = 0x208e94, tile = 0xc35534;
const roofs = [tile, 0x9e3c30, 0xd77844, 0x476b87];
const cream = [0xffe5bb, 0xf5ce99, 0xffefcf, 0xe7d2ad];
type Height = (x: number, z: number) => number;

// Compose local building parts, then batch repeated geometry across the town.
class Kit {
  parts = new Map<THREE.BufferGeometry, { matrix: THREE.Matrix4; color: number }[]>();
  cube = new THREE.BoxGeometry();
  courses = new THREE.BoxGeometry();
  shingles = new THREE.BoxGeometry();
  turret = new THREE.CylinderGeometry(.5,.5,1,20);
  round = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  cone = new THREE.ConeGeometry(0.5, 1, 12);
  gem = new THREE.OctahedronGeometry(0.5);
  ring = new THREE.TorusGeometry(0.47, 0.03, 5, 24);
  frame = new THREE.Object3D();
  local = new THREE.Object3D();

  origin(x: number, y: number, z: number, yaw = 0) {
    this.frame.position.set(x, y, z);
    this.frame.rotation.set(0, yaw, 0);
    this.frame.updateMatrix();
  }

  part(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number,
    width: number, height: number, depth: number, roll = 0, pitch = 0, yaw = 0) {
    this.local.position.set(x, y, z);
    this.local.rotation.set(pitch, yaw, roll);
    this.local.scale.set(width, height, depth);
    this.local.updateMatrix();
    if (!this.parts.has(geo)) this.parts.set(geo, []);
    this.parts.get(geo)!.push({ matrix: new THREE.Matrix4().multiplyMatrices(this.frame.matrix, this.local.matrix), color });
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0) {
    const masonry = (color === stone || color === pale) && h > 1.7 && Math.max(w,d) > .65;
    this.part(masonry ? this.courses : this.cube, color, x, y, z, w, h, d, roll);
  }

  finish(parent: THREE.Object3D, lit = false) {
    const material = lit ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
    for (const [geometry, parts] of this.parts) {
      let finish = material;
      if (geometry === this.courses || geometry === this.turret || geometry === this.shingles) {
        finish = material.clone();
        finish.name = geometry === this.shingles ? 'Shingles' : 'Ashlar';
      }
      const mesh = new THREE.InstancedMesh(geometry, finish, parts.length);
      parts.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, new THREE.Color(color));
      });
      mesh.castShadow = mesh.receiveShadow = !lit;
      parent.add(mesh);
    }
  }
}

export function buildWindhaven(scene: THREE.Scene, obstacles: Obstacle[], ground: Height, waterLevel: number) {
  const kit = new Kit(), lamps = new Kit();
  const rotors: THREE.Group[] = [];
  const box = kit.box.bind(kit);
  const part = kit.part.bind(kit);
  const at = (x: number, z: number, angle = 0) => {
    const y = ground(x, z);
    kit.origin(x, y, z, angle);
    lamps.origin(x, y, z, angle);
  };
  // Closely spaced circles follow each facade, leaving the alleys and gates clear.
  function solid(w: number, d: number) {
    const radius = Math.min(w, d, 2) / 2;
    const nx = Math.ceil(w / (radius * 1.5)), nz = Math.ceil(d / (radius * 1.5));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      if (i && j && i < nx && j < nz) continue;
      const v = new THREE.Vector3((i/nx - 0.5) * (w - 2*radius), 0, (j/nz - 0.5) * (d - 2*radius));
      v.applyMatrix4(kit.frame.matrix);
      obstacles.push({x: v.x, z: v.z, radius, blocksCamera:true});
    }
  }

  function spire(x: number, bottom: number, z: number, width: number, h: number, color: number) {
    part(kit.cone, color, x, bottom + h/2, z, width, h, width);
    part(kit.round, dark, x, bottom, z, width, 0.23, width);
    part(kit.round, gold, x, bottom + h, z, 0.10, 1.6, 0.10);
    for (let j=1;j<=3;j++) {
      const d=width*(1-j*.21)+.12;
      part(kit.round, j===1 ? gold : dark, x, bottom+h*j*.21, z, d,.097,d);
    }
    part(kit.gem, gold, x, bottom + h + 0.74, z, 0.5, 0.8, 0.5);
    box(teal, x + 0.75, bottom + h + 0.28, z, 1.5, 0.47, 0.08);
  }

  const roofCore = new THREE.ExtrudeGeometry(
    new THREE.Shape([new THREE.Vector2(-0.5,0), new THREE.Vector2(0,1), new THREE.Vector2(0.5,0)]),
    {depth:1, bevelEnabled:false}
  ).translate(0,0,-0.5);
  const millCore = new THREE.CylinderGeometry(2.08, 3.35, 14, 12);

  function gable(width: number, depth: number, y: number, roof: number, plaster: number) {
    const rise = width * 0.48;
    part(roofCore, plaster, 0, y, 0, width, rise, depth);
    for (const side of [-1, 1]) {
      const slope = -side * Math.atan2(rise, width/2);
      part(kit.shingles, roof, side * width * 0.26, y + rise * 0.48, 0, width * 0.8, 0.23, depth + 1.15, slope);
      box(timber, side * width * 0.26, y + rise * 0.48, depth/2 + 0.58, width * 0.81, 0.28, 0.16, slope);
      for (let j = 1; j < 5; j++) {
        box(roof, side * width * j * 0.11, y + rise * (1 - j * 0.22) + 0.14, 0, 0.1, 0.12, depth + 1.1);
      }
    }
    box(dark, 0, y + rise, 0, 0.29, 0.3, depth + 1.35);
  }

  function joinery(w: number, h: number, n: number) {
    const trim = n % 3 === 0 ? 0x457c79 : n % 3 === 1 ? 0x485a78 : 0x934737;
    const front = 3.17;
    const flowers = [0xf67372, 0xffbf56, 0xbb92de, 0xffddcb];
    // The attic window and the bargeboards sit under the projecting roof.
    const cy = h + 1.02;
    part(kit.round, dark, 0, cy, front, 1.32, .15, 1.32, 0, PI/2);
    lamps.part(lamps.round, 0xffbc61, 0, cy, front+.09, .94, .06, .94, 0, PI/2);
    part(kit.ring, gold, 0, cy, front+.14, 1.13, 1.13, 1.13);
    for (const sign of [-1,1]) {
      box(timber, 0, cy, front+.15, .08, .98, .08, sign*PI/4);
      // Posts, iron straps, recessed door panels and a brass threshold.
      box(timber, sign*.79, 1.28, 3.26, .18, 2.62, .24);
      box(pale, sign*.79, .24, 3.28, .27, .48, .29);
      for (const y of [.59,1.65]) {
        box(0x233541, sign*.315, y, 3.29, .53, .85, .09);
        box(trim, sign*.315, y, 3.35, .42, .72, .06);
        box(dark, sign*.57, y+.26, 3.395, .29, .062, .04);
      }
      for (const side of [-1,1]) {
        // Secondary windows used to be flat yellow rectangles in the alleys.
        const u = sign*(w/2+.17);
        for (const wy of [1.76, h-1.5]) {
          box(timber, u, wy, side*.49, .13, 1.56, .09);
          box(timber, u, wy+side*.24, 0, .15, .07, 1.04);
        }
        box(timber, u, h*.68, side*1.86, .14, h*.56, .17);
        box(timber, u, 1.78, side*1.64, .15, .15, 3.18, 0);
        part(kit.cube, timber, u, h*.5+1.47, side*1.57, .16, 3, .16, 0, side*.75);
      }
      // Louvered shutters, corbels and trailing flowers under the upper sill.
      const wx = sign*w*.335, y = h-1.5;
      for (const side of [-1,1]) {
        const sx = wx+side*.805;
        box(trim, sx, y, 3.105, .32, 1.59, .14);
        for (let j=-2;j<=2;j++) box(0x332f37,sx,y+.235*j,3.184,.265,.044,.05);
        box(timber, wx+side*.49, y-1.28, 3.26, .14, .64, .17);
        part(kit.cube, timber, wx+side*.49, y-1.35, 3.43, .115, .61, .11, 0, .65);
      }
      box(0x573332, wx,y-.93,3.43,1.55,.29,.53);
      box(0xa96843, wx,y-.8,3.43,1.63,.09,.59);
      box(0x405b33, wx,y-.71,3.45,1.44,.14,.46);
      for (let k=-3;k<=3;k++) {
        const base = y-.63 + .065*sin(k*3.7+n);
        part(kit.gem, k%2 ? 0x639043 : 0x7da353, wx+k*.21, base-.07, 3.62, .38, .39, .36, k);
        part(kit.gem, flowers[(k+4+n)%4], wx+k*.2, base+.075, 3.72, .21, .21, .21, k);
        if (k%3 === 0) part(kit.gem,0x558448,wx+k*.2,base-.31,3.74,.19,.56,.19,k*.09);
      }
    }
    box(dark,0,2.49,3.25,1.95,.21,.31);
    box(gold,0,2.45,3.43,.62,.077,.052);
    box(stone,0,.066,3.42,2.05,.18,.63);
    part(kit.ring,gold,.41,1.08,3.43,.24,.24,.24);
    for (let i=-2;i<=2;i++) box(timber,i*.205,2.24,3.285,.052,.19,.06);
    lamps.box(0xffc074,0,2.24,3.247,1.18,.2,.04);
    // Frame the rear gable for views from the outer path.
    box(timber,0,h/2,-3.05,.22,h,.15);
    for (const side of [-1,1]) {
      const x = side*w*.265;
      box(dark,x,h-1.47,-3.06,1.32,1.62,.18);
      lamps.box(0xffca73,x,h-1.47,-3.17,1.09,1.37,.06);
      box(timber,x,h-1.47,-3.22,.09,1.44,.06);
      box(timber,x,h-1.27,-3.22,1.16,.09,.06);
      box(timber,x,h-2.32,-3.24,1.51,.16,.46);
    }
  }


  function house(x: number, z: number, yaw: number, n: number) {
    at(x, z, yaw);
    const w = 6 + n % 3 * 0.56, h = 5.8 + (n % 4) * 0.46;
    const roof = roofs[n % 4], plaster = cream[(n * 3) % 4];
    solid(w, 6);
    box(stone, 0, -0.8, 0, w + 0.26, 2.9, 6.25);
    box(plaster, 0, h/2, 0, w, h, 6);
    for (const y of [0.66, 3, h]) box(timber, 0, y, 0, w + 0.25, 0.24, 6.27);
    for (const side of [-1, 1]) {
      for (const f of [-1, 1]) box(timber, side*w/2, h/2, f*3, 0.22, h, 0.22);
      box(timber, side*w*0.2, h/2, 3.05, 0.16, h, 0.14);
      box(timber, side*w*0.29, h+0.66, 3.08, 0.18, 1.95, 0.15, -side * 0.8);
      for (const y of [1.76, h-1.5]) {
        const wx = side*w*0.335;
        box(dark, wx, y, 3.08, 1.23, 1.68, 0.14);
        lamps.box(0xffca73, wx, y, 3.16, 0.98, 1.4, 0.045);
        box(timber, wx, y, 3.21, 0.1, 1.46, 0.06);
        box(timber, wx, y+0.21, 3.21, 1.12, 0.095, 0.07);
        box(timber, wx, y-0.84, 3.22, 1.42, 0.14, 0.34);
        box(dark, side*(w/2+0.03), y, 0, 0.14, 1.64, 1.2);
        lamps.box(0xf5c675, side*(w/2+0.12), y, 0, 0.06, 1.42, 0.94);
      }
    }
    box(timber, 0, 1.25, 3.11, 1.65, 2.5, 0.18);
    box(0x36535b, 0, 1.17, 3.23, 1.36, 2.34, 0.1);
    box(gold, 0.41, 1.18, 3.405, 0.09, 0.09, 0.10);
    gable(w, 6, h, roof, plaster);
    joinery(w, h, n);
    box(timber, 0, h + w*0.22, 3.06, 0.18, w*0.46, 0.15);
    box(stone, w*0.28, h+1.6, -1.35, 0.74, 3.6, 0.8);
    box(dark, w*0.28, h+3.4, -1.35, 0.94, 0.25, 1);
    if (n % 3 !== 0) for (let j = -3; j <= 3; j++) {
      const c = j%2 ? pale : n%2 ? teal : tile;
      part(kit.cube, c, j*0.58, 2.81, 3.74, 0.58, 0.1, 1.55, 0, 0.25);
      box(c, j*.58, 2.5, 4.47, .58, .26, .09);
      part(kit.round,c,j*.58,2.38,4.47,.58,.09,.36,0,PI/2);
      box(gold,j*.58,2.62,4.53,.58,.042,.04);
    }
  }

  function tower(x: number, z: number, h: number, r: number) {
    at(x, z);
    obstacles.push({x, z, radius:r, blocksCamera:true});
    part(kit.turret, stone, 0, h/2-1, 0, r*2, h+2, r*2);
    for (const y of [0.5, h*0.58, h-1, h]) part(kit.round, pale, 0, y, 0, 2*r+0.55, 0.36, 2*r+0.55);
    for (let i = 0; i < 8; i++) {
      const angle = i * PI/4;
      part(kit.cube, dark, sin(angle)*r, h-2.2, cos(angle)*r, 0.44, 1.48, 0.16, 0, 0, angle);
    }
    spire(0, h+0.2, 0, r*2.55, h*0.61, blue);
    for (let i=0; i<12; i++) {
      const a = i*PI/6;
      part(kit.cube,pale,sin(a)*r,h-.57,cos(a)*r,.36,.72,.55,0,0,a);
    }
    box(0x164550, 0, h*.43, r-.03, 1.62, 4.92, .13);
    box(teal, 0, h*.43, r+.04, 1.45, 4.8, .1);
    for (const sign of [-1,1]) {
      box(gold,sign*.63,h*.43,r+.105,.045,4.8,.045);
      box(gold,0,h*.43+sign*1.71,r+.12,.24,.24,.035,PI/4);
    }
    part(kit.ring,gold,0,h*.43,r+.12,1.16,1.16,1);
    box(gold, 0, h*0.43, r+0.13, 0.75, 0.75, 0.08, PI/4);
  }

  function mill(x: number, z: number, yaw: number) {
    at(x,z,yaw);
    obstacles.push({x,z,radius:3.3,blocksCamera:true});
    part(millCore, pale, 0, 6.6, 0, 1, 1, 1);
    for (const y of [1, 7, 12.7]) {
      const w = 7.15 - y * 0.18;
      part(kit.round, timber, 0, y, 0, w, 0.44, w);
    }
    spire(0, 13.6, 0, 6.2, 4.4, tile);
    box(timber, 0, 1.6, 3.17, 1.8, 3.2, 0.28);
    const rotor = new THREE.Group(), blades = new Kit();
    rotor.position.set(x, ground(x,z)+10.6, z);
    rotor.rotation.y = yaw;
    rotor.translateZ(3.72);
    for (let i = 0; i < 4; i++) {
      const a = i*PI/2;
      blades.box(timber, -sin(a)*4.32, cos(a)*4.32, 0, 0.23, 8.64, 0.24, a);
      for (let j = 0; j < 7; j++) {
        const r = 2.6 + j*0.88, w = 1.18 + j*0.12;
        blades.box(j === 5 ? tile : pale, -sin(a)*r + cos(a)*w/2, cos(a)*r + sin(a)*w/2, 0, w, 0.84, 0.09, a);
      }
    }
    blades.part(blades.gem, gold, 0, 0, 0, 1.42, 1.42, 1.42);
    blades.finish(rotor);
    scene.add(rotor);
    rotors.push(rotor);
  }

  // The sun gate opens onto two shopping streets and the high court.
  for (const side of [-1, 1]) {
    tower(side*7, -23, 10.6, 2.85);
    tower(side*33, -23, 8.2, 2.6);
    at(side*20,-23);
    solid(23, 1.5);
    box(stone, 0, 2.1, 0, 23, 6.5, 1.5);
    for (const y of [0.3, 4.85]) box(pale, 0, y, 0, 23.4, 0.45, 1.85);
    for (let j = -5; j <= 5; j++) box(stone, j*2, 5.7, 0, 1.02, 0.84, 1.48);
    for (const x of [-8, -4, 0, 4, 8]) {
      box(pale,x,2.55,0.79,0.65,4.6,0.48);
      box(pale,x,0.74,0.86,1,1,0.74);
      box(pale,x,4.5,0.84,0.95,0.48,0.74);
    }
    mill(side*22, -32, -side*0.42);
    mill(side*46, -69, -side*0.54);
    for (const [i,z] of [-32,-41,-52,-73,-82,-98].entries()) {
      house(side * (i < 2 ? 10 : 19), z, -side*PI/2, i + (side > 0 ? 1 : 0));
      if (i !== 1) house(side * 31, z, -side*PI/2, 9-i);
    }
    for (const [i,x] of [11,20,29].entries()) house(side*x,-109,0,i+4);
    for (const [i,x] of [21,31,41].entries()) house(side*x,-42,0,i+1);
    tower(side*42, -51, 9.5, 2.85);
    mill(side*52, 45, -side*0.8);
    house(side*42, 52, -side*0.8, 2);
    house(side*58, 58, -side*0.8, 5);
  }
  at(0,-23);
  box(stone, 0, 7.7, 0, 11, 2.8, 2);
  box(pale, 0, 9.15, 0, 11, 0.42, 2.3);
  for (const side of [-1,1]) box(pale, side*3.7, 5.7, 0, 3.2, 0.72, 2, side*0.72);
  part(kit.gem, gold, 0, 7.6, 1.2, 1.6, 2, 0.65);
  // Rose window, nave, and two belfries.
  at(0,-104);
  solid(14, 16);
  box(pale, 0, 8.4, 0, 14, 17, 16);
  gable(14,16,17,blue,stone);
  for (const side of [-1,1]) {
    box(stone, side*6, 11, 7.5, 3.7, 22, 4.6);
    for (const y of [1.3, 8.5, 16.5, 21.8]) box(pale, side*6, y, 7.5, 4.4, 0.52, 5);
    box(blue, side*6, 19, 9.84, 1.42, 3.28, 0.15);
    spire(side*6, 22, 7.5, 6.15, 10, blue);
    box(timber, side*1.1, 3.3, 8.1, 2.16, 6.6, 0.36);
    box(gold, side*0.34, 3, 8.33, 0.12, 1.52, 0.12);
    for (const dx of [4.3,7.7]) box(pale,side*dx,11,9.8,0.43,22,0.52);
    for (const y of [4.7,12.5]) {
      box(dark,side*6,y,9.83,1.5,4.6,0.15);
      lamps.box(0x59c8dd,side*6,y,9.95,1.14,4.15,0.14);
      box(gold,side*6,y,10.05,0.12,4.15,0.12);
      box(gold,side*6,y+0.64,10.05,1.14,0.14,0.12);
    }
    box(stone,side*2.48,3.36,8.21,0.54,6.75,0.74);
    box(pale,side*1.28,7.3,8.3,3.48,0.56,0.86,-side*0.6);
    box(gold,side*1.3,6.92,8.3,3.12,0.15,0.82,-side*0.6);
    for (let j=0;j<5;j++) {
      box(pale,side*6,2.12+j*3.24,9.86,3.86,.105,.15);
      box(gold,side*6,18.94,10, .084,2.42,.09, (j-2)*.29);
    }
    box(teal,side*3.48,4.7,8.17,0.94,6.55,0.2);
    box(gold,side*3.48,4.8,8.3,0.65,0.65,0.12,PI/4);
    for (let i=0;i<4;i++) box(stone,side*7.18,6.8,4-i*4,1,14,1.2);
  }
  part(kit.ring, gold, 0, 12, 8.3, 6.4, 6.4, 6.4);
  for (let i=0;i<12;i++) {
    const a = i*PI/6;
    box(gold,sin(a)*1.57,12+cos(a)*1.57,8.53,.095,3.08,.13,-a);
    part(kit.ring,pale,sin(a)*3.42,12+cos(a)*3.42,8.32,.54,.54,1.4);
    lamps.part(lamps.gem, i%2 ? 0x60cbeb : 0xffac53, sin(a)*1.75,12+cos(a)*1.75,8.35,0.88,2.6,0.25,-a);
  }
  spire(0, 21, -4, 7.5, 17, blue);
  // Market fountain with an open avenue on either side.
  at(-5.8,-51);
  obstacles.push({x:-5.8,z:-51,radius:3.15});
  for (const [y,w] of [[0.33,6.4],[1.52,3.1],[2.64,1.7]]) {
    part(kit.round,pale,0,y,0,w,0.44,w);
    part(kit.round,teal,0,y+0.24,0,w-0.35,0.08,w-0.35);
  }
  part(kit.round,stone,0,1.6,0,0.84,3.2,0.84);
  lamps.part(lamps.gem,0x52eada,0,3.8,0,1,1.95,1);

  // Pavers on the level streets and shallow treads on the two climbs.
  // Physics follows the same continuous slope to keep the run cycle smooth.
  const pavers = [0xb8aa97,0xc9bcac,0xc4b8a5,0xbeb3a1];
  for (const [start,end] of [[18,56],[68,84],[95,96]]) {
    for (let z=start; z<end; z++) {
      const y = ground(0,-z-0.5);
      kit.origin(0,y,-z-0.5);
      for (let j=-3; j<=3; j++) {
        box(pavers[(z*7+j*j+3*j+8)%4],j*1.4,-0.081,0,1.38,0.2,0.98);
      }
      for (const side of [-1,1]) {
        box(blue,side*5.16,-0.066,0,0.5,0.2,1);
        box(pale,side*5.52,-0.064,0,0.2,0.2,1);
      }
    }
  }
  for (const [start,end] of [[56,68],[84,95]]) {
    const count = (end-start)*3;
    for (let i=0; i<count; i++) {
      const z = -start - (i+0.5)/3;
      kit.origin(0,ground(0,z),z);
      box(i%2 ? 0xd6cbb6 : 0xc8bfae,0,-0.18,0,10.1,0.48,0.335);
      for (const side of [-1,1]) box(blue,side*5.32,-0.14,0,0.55,0.51,0.336);
    }
  }
  function lantern(x: number, z: number) {
    at(x,z);
    obstacles.push({x,z,radius:0.29});
    part(kit.round,stone,0,0.25,0,0.75,0.64,0.75);
    part(kit.round,blue,0,1.88,0,0.18,3.4,0.18);
    for (const y of [0.62,3.22,4.1]) box(gold,0,y,0,0.64,0.12,0.64);
    lamps.box(0xffcf73,0,3.65,0,0.48,0.78,0.48);
    part(kit.cone,blue,0,4.39,0,1.04,0.58,1.04);
    part(kit.gem,gold,0,4.74,0,0.23,0.4,0.23);
  }
  for (const side of [-1,1]) {
    for (const z of [-18,-28,-37,-45,-56,-68,-84,-94]) lantern(side*5.36,z);
    for (const z of [-58,-65,-86,-92]) {
      at(side*7.2,z);
      obstacles.push({x:side*7.2,z,radius:0.48});
      box(stone,0,0.15,0,1.12,1.4,1.12);
      box(pale,0,0.9,0,1.26,0.26,1.26);
      part(kit.round,blue,0,3.62,0,0.13,5.45,0.13);
      part(kit.gem,gold,0,6.45,0,0.44,0.76,0.44);
      box(gold,0,5.98,0,2.18,0.13,0.13);
      box(teal,0,4.44,0.12,1.74,2.92,0.08);
      box(teal,0,2.98,0.12,1.23,1.23,0.08,PI/4);
      box(gold,0,4.53,0.2,0.92,0.92,0.06,PI/4);
      box(blue,0,4.53,0.25,0.59,0.59,0.06,PI/4);
    }
  }
  // Fruit and flower counters opening onto the fountain square.
  for (const [x,z,yaw,c] of [[9,-49,-0.5,tile], [10,-54,-1,teal], [-11,-55,0.85,blue]]) {
    at(x,z,yaw);
    solid(3.6,1.8);
    box(timber,0,0.47,0,3.6,0.94,1.65);
    box(0xae7852,0,0.96,0,3.85,0.18,1.86);
    for (const side of [-1,1]) box(timber,side*1.7,1.4,-0.55,0.15,2.8,0.15);
    for (let j=-4;j<=4;j++) {
      const color = j%2 ? pale : c;
      part(kit.cube,color,j*0.46,2.71,0,0.46,0.12,2.36,0,0.23);
      box(color,j*0.46,2.34,1.1,0.46,0.3,0.09);
      for (let k=-1;k<=1;k++) part(kit.gem,j<0 ? 0xe83e37 : j<3 ? gold : 0x8ec43d,j*0.34,1.18,0.36*k,0.36,0.42,0.36);
    }
  }
  // Small moored sailboats mark the wider channels beyond the bridge.
  const sail = new THREE.ExtrudeGeometry(
    new THREE.Shape([new THREE.Vector2(0,0), new THREE.Vector2(0,1), new THREE.Vector2(1,0)]),
    {depth:0.04, bevelEnabled:false}
  );
  for (const [x,z,yaw,color] of [[-20,-6,0.5,teal],[29,1,-0.38,tile],[-64,4,0.65,blue],[76,-11,0.42,teal]]) {
    kit.origin(x,waterLevel,z,yaw);
    for (const offset of [-2,-1,0,1,2]) {
      const k = 1-offset*offset*0.12;
      box(timber,offset,0.23,0,1,0.92,k*2.08);
      box(gold,offset,0.71,0,1,0.12,k*2.13);
      obstacles.push({x:x+cos(yaw)*offset,z:z-sin(yaw)*offset,radius:k});
    }
    part(kit.round,timber,0,3.2,0,0.14,6.1,0.14);
    part(sail,pale,0.13,1.37,0,2.45,4.4,1);
    part(sail,color,-0.13,1.37,0,1.94,3.46,1,0,0,PI);
    box(color,0.56,6.01,0,1.13,0.39,0.07);
  }

  // The bridge shares its arc with the movement surface.
  for (let i=0;i<36;i++) {
    const z = -2 + (i-17.5)*2/3;
    const y = ground(0,z);
    const pitch = -Math.atan((ground(0,z+0.33)-ground(0,z-0.33))/0.66);
    kit.origin(0,y,z);
    part(kit.cube, i%2 ? 0xc4bcae : 0xbab5ae, 0,-0.305,0,7.6,0.6,0.68,0,pitch);
    for (const side of [-1,1]) {
      part(kit.cube, pale, side*3.64,0.22,0,0.33,0.54,0.69,0,pitch);
      if (i%7 === 0) {
        box(stone, side*3.64,-1.18,0,0.8,5.4,0.92);
        box(pale, side*3.64,1.47,0,1,0.22,1);
        lamps.origin(0,y,z);
        lamps.part(lamps.gem,gold,side*3.64,1.94,0,0.48,0.74,0.48);
        obstacles.push({x:side*3.64,z,radius:0.44});
      }
    }
  }
  kit.finish(scene);
  lamps.finish(scene,true);
  return (elapsed: number) => rotors.forEach((rotor,i) => {
    rotor.rotation.z = elapsed * (0.32 + i*0.016) + i*0.65;
  });
}
