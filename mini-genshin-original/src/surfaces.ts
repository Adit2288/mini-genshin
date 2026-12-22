import * as THREE from 'three';
import { getGroundHeight, riverDepth } from './terrain';
import type { Enemy } from './enemies';

/** World-space grain keeps a large wall from stretching a single texture.
 * Reuse the noise channels already uploaded for the river. */
export function weatherSurfaces(scene: THREE.Scene, noise: THREE.Texture) {
  const seen = new Set<THREE.Material>();
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const m of materials) {
      if (seen.has(m) || m.transparent || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) continue;
      if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshToonMaterial || m instanceof THREE.MeshStandardMaterial)) continue;
      seen.add(m);
      m.onBeforeCompile = shader => {
        shader.uniforms.grainTile = {value:noise};
        shader.vertexShader = 'varying vec2 vGrain;\n' + shader.vertexShader.replace(
          '#include <project_vertex>', `
            #include <project_vertex>
            vec4 grainPoint = vec4(transformed,1.);
            #ifdef USE_INSTANCING
              grainPoint = instanceMatrix * grainPoint;
            #endif
            grainPoint = modelMatrix * grainPoint;
            vGrain = grainPoint.xz + grainPoint.y * vec2(.64,-.82);
          `);
        shader.fragmentShader = 'uniform sampler2D grainTile; varying vec2 vGrain;\n' + shader.fragmentShader.replace(
          '#include <color_fragment>', `
            #include <color_fragment>
            vec2 grains = texture2D(grainTile, vGrain*.105).ba;
            float fine = texture2D(grainTile, vGrain*.68).a;
            float wear = (grains.x-.5)*.22 + (grains.y-.5)*.13 + (fine-.5)*.115;
            diffuseColor.rgb *= 1.+wear;
            diffuseColor.rgb += vec3(.018,.015,.01)*smoothstep(.78,.96,fine);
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
