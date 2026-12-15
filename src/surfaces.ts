import * as THREE from 'three';
import { getGroundHeight, riverDepth } from './terrain';
import type { Enemy } from './enemies';

// Project detail in metres, including on imported models with no usable UVs.
// Each surface only compiles the section it needs and shares the water noise tile.
const finish = {
  stone: `
    float strata = texture2D(grainTile, vec2((p.x+p.z)*.045,p.y*.31 + .029*grain.x)).b;
    float vein = 1.-smoothstep(.0, .044 + fwidth(grain.x), abs(.44-grain.x-.18*grain.y));
    float lichen = smoothstep(.51,.71, .36*face.y+.41*grain.y+.28*grain.x+.16*fine);
    col *= .65 + .36*strata + .24*grain.y + .34*max(0.,face.y);
    col = mix(col, col*vec3(.49,.75,.32), lichen*.88);
    col += vec3(.089,.080,.069) * vein * (.37+fine) * detail;
    col *= 1. - .26*smoothstep(.84,.97,fine)*detail;
  `,
  masonry: `
    // Stagger courses across the wall. Bright upper arrises frame dark mortar.
    vec2 wall = vec2(abs(face.x)>abs(face.z) ? p.z : p.x, p.y) * vec2(.86,2.15);
    wall.y += .018*(grain.x-.5);
    wall.x += .5*mod(floor(wall.y),2.);
    vec2 seam = abs(fract(wall)-.5);
    vec2 aa = max(fwidth(wall),vec2(.005));
    vec2 joints = smoothstep(vec2(.485,.467)-aa*.48, vec2(.49,.48)+aa*.48, seam);
    float block = texture2D(grainTile, (floor(wall)+.5)/16.).b;
    float bevel = smoothstep(.87,.94,fract(wall.y));
    float mortar = max(joints.x,joints.y);
    float fade = (1.-smoothstep(.14,.53,max(aa.x,aa.y)))*(1.-abs(face.y));
    col *= 1.+fade*(.25*(block-.5)+.21*bevel-.54*mortar);
    col *= .90+.16*grain.x+.12*fine;
  `,
  bark: `
    float ridge = texture2D(grainTile,vec2((p.x+p.z*.84)*.58+.06*grain.x,p.y*.04)).b;
    col *= .66+.60*ridge+.31*grain.y-.39*smoothstep(.65,.83,ridge);
    col += vec3(.074,.042,.025)*smoothstep(.62,.71,ridge)*fine;
  `,
  crown: `
    float clusters = smoothstep(.33,.71,.62*grain.x+.38*fine);
    col *= .73+.27*face.y+.54*clusters;
    col += vec3(.13,.10,.04)*smoothstep(.68,.92,fine)*clusters;
  `,
  roof: `
    vec2 tile = vBoards * vec2(14.,10.);
    tile.x += .5*mod(floor(tile.y),2.);
    vec2 q = fract(tile);
    float end = q.y - .23*pow(abs(q.x-.5)*2.,2.);
    float light = .5+.5*cos(6.283*q.x);
    float variation = texture2D(grainTile,(floor(tile)+.5)/16.).b;
    col *= mix(1.,.86+.28*variation-.18*light-.26*step(end,.06)+.3*step(.91,q.y),
      1.-smoothstep(.2,.67,length(fwidth(tile))));
  `,
  plain: '',
};

function surface(name: string): keyof typeof finish {
  if (/^Rock|^Basalt/.test(name)) return 'stone';
  if (/^Wood|^Bark/.test(name)) return 'bark';
  if (/Green|Crown/.test(name)) return 'crown';
  if (name === 'Ashlar') return 'masonry';
  if (name === 'Shingles') return 'roof';
  return 'plain';
}

export function weatherSurfaces(scene: THREE.Scene, noise: THREE.Texture) {
  const seen = new Set<THREE.Material>();
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const m of materials) {
      if (seen.has(m) || m.transparent || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) continue;
      if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshToonMaterial || m instanceof THREE.MeshStandardMaterial)) continue;
      seen.add(m);
      const kind = surface(m.name);
      const varyings = 'varying vec3 vWeather; varying vec2 vBoards;\n';
      m.customProgramCacheKey = () => 'weather-' + kind;
      m.onBeforeCompile = shader => {
        shader.uniforms.grainTile = {value:noise};
        shader.vertexShader = varyings + shader.vertexShader.replace(
          '#include <project_vertex>', `
            #include <project_vertex>
            vec4 grainPoint = vec4(transformed,1.);
            #ifdef USE_INSTANCING
              grainPoint = instanceMatrix * grainPoint;
            #endif
            vWeather = (modelMatrix * grainPoint).xyz;
            vBoards = uv.yx;
          `);
        shader.fragmentShader = 'uniform sampler2D grainTile;\n' + varyings + shader.fragmentShader.replace(
          '#include <color_fragment>', `
            #include <color_fragment>
            {
              vec3 p = vWeather;
              vec3 face = normalize(cross(dFdx(p),dFdy(p)));
              vec2 plane = p.xz + p.y * vec2(.64,-.82);
              vec2 grain = texture2D(grainTile, plane*.105).ba;
              float fine = texture2D(grainTile, plane*.49).a;
              float detail = 1.-smoothstep(18.,54.,length(cameraPosition-p));
              vec3 col = diffuseColor.rgb * (1.+(grain.x-.5)*.24+(grain.y-.5)*.13+(fine-.5)*.14);
              ${finish[kind]}
              diffuseColor.rgb = col;
            }
          `);
      };
    }
  });
}


/** A single draw call for soft contact shadows, including in Performance mode.
 * Sample the local slope so a moving character stays anchored to sloped ground. */
export function contactShadows(scene: THREE.Scene) {
  const quad = new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2);
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
    vertexShader: `
      varying vec2 local;
      void main(){
        local = uv*2.-1.;
        gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 local;
      void main(){
        float d = max(0., 1.-dot(local,local));
        gl_FragColor = vec4(.016,.025,.045,.47*d*d);
        #include <colorspace_fragment>
      }`,
  });
  const shadows = new THREE.InstancedMesh(quad,material,32);
  shadows.name = 'Contact shadows';
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.frustumCulled = false;
  shadows.count = 0;
  scene.add(shadows);
  const mat = new THREE.Matrix4();
  const put = (p: THREE.Vector3, r: number) => {
    if (shadows.count >= 32 || riverDepth(p.x,p.z) > .07) return;
    const {x,y,z} = p;
    const h = getGroundHeight(x,z);
    r *= 1 - THREE.MathUtils.smoothstep(y-h,.38,2.5);
    if (r < .06) return;
    const slope = (u: number,v: number) => THREE.MathUtils.clamp((u-v)*.5,-r*.5,r*.5);
    const dx = slope(getGroundHeight(x+r,z),getGroundHeight(x-r,z));
    const dz = slope(getGroundHeight(x,z+r),getGroundHeight(x,z-r));
    mat.set(r,0,0,x, dx,1,dz,h+.057, 0,0,r,z, 0,0,0,1);
    shadows.setMatrixAt(shadows.count++,mat);
  };
  return (hero: THREE.Vector3,enemies: Enemy[]) => {
    shadows.count = 0;
    put(hero,.59);
    for (const e of enemies) if (!e.dead && hero.distanceToSquared(e.position)<1600) put(e.position,e.radius*1.14);
    shadows.instanceMatrix.needsUpdate = true;
  };
}
