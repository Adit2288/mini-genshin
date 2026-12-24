import * as THREE from 'three';
import { getGroundHeight, type MapId } from '../terrain';
import type { Obstacle } from '../world';
import { getGlowTexture } from '../toon';

export const chapters = {
  island: ['The last ferry', 'The ferryman tied his boat here at sunset. Now his lantern is drifting back alone.', 'The light in the east orchard will lead his boat past the rocks.'],
  wisteria: ['A bell under snow', 'The mountain bell fell silent this morning. Without it, the pilgrims have lost the path.', 'Light the shrine above the steps. Listen for the bell on your way down.'],
  enkanomiya: ['The drowned observatory', 'An astronomer went below the strait to bring back a star. All we found was her empty chart.', 'She left a lens on the western terrace. Light it and the chart will show the way out.'],
  inferno: ['Letters from the ash', 'The last courier never came back from the throne. His sister still waits by the gate.', 'I found his letters beneath the stairs. Light the brazier there so we can read the ink.'],
  windhaven: ['The dark coast', 'Three signal fires have gone out. The harbor fleet has one tide left before it hits the reefs.', 'Light the eastern grove, the southern watch and the western arch. The fleet needs all three.'],
} satisfies Record<MapId, string[]>;
export const endings: Record<MapId,string> = {
  island: 'The ferryman made it home. He left a seat for you on the morning boat.',
  wisteria: 'I can hear it again. Look down the pass. The pilgrims are already on their way.',
  enkanomiya: 'Her chart marks a second sky under the water. She signed it this morning.',
  inferno: 'His sister recognized the handwriting. The courier took the survivors through the old mine.',
  windhaven: 'Three lights on the coast, three sails in the harbor. Every ship came home.',
};
type Coord = [number, number, string];
const sites: Record<MapId, Coord[]> = {
  island: [[13, -18, 'East Orchard']],
  wisteria: [[4, -31, 'Pilgrim Shrine']],
  enkanomiya: [[-21, -24, 'Western Lens']],
  inferno: [[3, -26, 'Ash Brazier']],
  windhaven: [[139, 62, 'Moonbell Grove'], [0, 150, 'South Watch'], [-139, 62, 'Tidal Arch']],
};
export interface Place {
  name: string; position: THREE.Vector3; kind: 'mira' | 'orin' | 'beacon'; id: number;
  group: THREE.Group;
}
const amber = new THREE.MeshStandardMaterial({color:0xffc15c, metalness:.48, roughness:.38});
const ink = new THREE.MeshStandardMaterial({color:0x15273c, roughness:.65});
const stone = new THREE.MeshStandardMaterial({color:0x76879a, roughness:.91});
const porcelain = new THREE.MeshStandardMaterial({color:0xffefd7});
const orb = new THREE.SphereGeometry(1, 14, 10);
const block = new THREE.BoxGeometry();
const diamond = new THREE.OctahedronGeometry(1);
function piece(root: THREE.Group, geometry: THREE.BufferGeometry, mat: THREE.Material,
  x: number, y: number, z: number, w: number, h=w, d=w) {
  const mesh = new THREE.Mesh(geometry,mat);
  mesh.position.set(x,y,z);
  mesh.scale.set(w,h,d);
  root.add(mesh);
  return mesh;
}
function keeper(kind: 'mira'|'orin', hue: number) {
  const root = new THREE.Group();
  const cloak = new THREE.MeshStandardMaterial({color:hue, roughness:.45});
  piece(root, new THREE.CylinderGeometry(.16,.38,.59,12),cloak,0,-.24,0,1);
  piece(root, new THREE.CylinderGeometry(.365,.39,.045,12),amber,0,-.53,0,1);
  piece(root, orb,porcelain,0,.15,0,.34,.31,.32);
  piece(root, orb,ink,0,.14,.11,.307,.232,.244);
  const eye = new THREE.MeshBasicMaterial({color:0xffe0a1});
  for (const side of [-1,1]) {
    piece(root,orb,eye,side*.106,.16,.34,.032,.071,.026);
    piece(root,orb,porcelain,side*.33,-.2,.02,.078,.097,.088);
    piece(root,diamond,amber,side*.37,.19,-.04,.06,.17,.07).rotation.z = -side*.33;
  }
  piece(root,diamond,amber,0,-.18,.267,.053,.088,.055);
  if (kind === 'orin') {
    piece(root,new THREE.ConeGeometry(.54,.28,12),cloak,0,.48,0,1);
    piece(root,new THREE.CylinderGeometry(.54,.54,.024,12),amber,0,.34,0,1);
  } else {
    piece(root,new THREE.TorusGeometry(.31,.019,6,24),amber,0,.57,0,1).rotation.x = 1.2;
  }
  piece(root,diamond,eye,0,.84,0,.072,.13,.072);
  return root;
}
function beacon(root: THREE.Group, index: number, frontier: boolean) {
  piece(root,new THREE.CylinderGeometry(.32,.52,.75,8),stone,0,.31,0,1);
  piece(root,new THREE.CylinderGeometry(.4,.4,.078,8),amber,0,.7,0,1);
  if (!frontier) return;
  // Separate landmarks in the continuous southern region, with no scene or camera switch.
  for (let i=0;i<8;i++) {
    const a = i * Math.PI/4;
    const x=Math.sin(a)*6, z=Math.cos(a)*6;
    const y=getGroundHeight(root.position.x+x,root.position.z+z)-root.position.y;
    if (index===0) {
      piece(root,block,ink,x,y+1,z,.45,4,.45);
      const crown = new THREE.MeshStandardMaterial({color:i%2 ? 0xc696dd : 0x877bcc,flatShading:true});
      piece(root,new THREE.IcosahedronGeometry(1,1),crown,x,y+3.6,z,2.4,1.65,2.4);
    } else {
      const h = index===1 ? 2+Math.cos(a)*1.4 : 4.5;
      piece(root,block,stone,x,y+h/2-.3,z,.72,h+.6,.72);
      piece(root,block,amber,x,y+h,z,.85,.16,.85);
      if(index===1) piece(root,diamond,amber,x,y+h+.9,z,.66,1,.66);
      else piece(root,block,stone,x,y+h+.32,z,4.7,.5,.8).rotation.y=a;
    }
  }
}
export function buildPlaces(scene: THREE.Scene, map: MapId, obstacles: Obstacle[]) {
  const places: Place[] = [];
  const mobile: {p: Place; mesh: THREE.Group; spin: boolean}[] = [];
  function create(kind: Place['kind'], [x,z,name]: Coord, id = 0) {
    // Search dry, walkable space in case the scenery generator put a rock here.
    let px=x, pz=z;
    for (let i=0; i<140; i++) {
      px=x+Math.sqrt(i)*.39*Math.cos(i*2.4);
      pz=z+Math.sqrt(i)*.39*Math.sin(i*2.4);
      if (!obstacles.some(o=>Math.hypot(o.x-px,o.z-pz)<o.radius+1.35)) break;
    }
    const group = new THREE.Group();
    group.position.set(px,getGroundHeight(px,pz),pz);
    const p = {kind, name, group, position: group.position, id};
    const mesh = kind === 'beacon' ? new THREE.Group() : keeper(kind,kind==='mira'?0x198b9e:0xa64538);
    if (kind==='beacon') {
      beacon(group,id,map==='windhaven');
      const gem = new THREE.MeshBasicMaterial({color:0xffdc8a});
      piece(mesh,diamond,gem,0,0,0,.22,.46,.22);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({map:getGlowTexture(),transparent:true,
        color:0xffc34f, depthWrite:false, blending:THREE.AdditiveBlending}));
      halo.scale.setScalar(2.5);
      mesh.add(halo);
    }
    group.add(mesh);
    scene.add(group);
    places.push(p);
    mobile.push({p,mesh,spin:kind==='beacon'});
  }
  create('mira',[2.1,20.5,'Mira']);
  create('orin',[-2.3,map==='windhaven'?-28:map==='inferno'?-12:-16,'Orin']);
  sites[map].forEach((site,i)=>create('beacon',site,i));
  return {places, update(at: THREE.Vector3, time: number, mask: number, visible: boolean) {
    for (const {p,mesh,spin} of mobile) {
      p.group.visible = visible && p.position.distanceToSquared(at)<75*75;
      if (!p.group.visible) continue;
      mesh.position.y=(spin?1.5:1.14)+.075*Math.sin(time*2.1+p.id);
      mesh.rotation.y=spin?time:Math.atan2(at.x-p.position.x,at.z-p.position.z);
      if (spin) {
        const lit = !!(mask & (1 << p.id));
        mesh.scale.setScalar(lit?1.25:1);
        (mesh.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.setHex(lit?0x65ffcf:0xffdc8a);
      }
    }
  }};
}
