import * as THREE from 'three';
import { sound } from './audio';
import { getGroundHeight } from './terrain';
import type { Enemy } from './enemies';
import type { PlayerController } from './player';
import type { VfxSystem } from './vfx';

export const GEYSER = { period: 8, warning: 1.6, burn: 0.95, radius: 1.75, height: 7, playerDamage: 300, enemyDamage: 420 };

interface Vent {
  at: THREE.Vector3;
  /** Seconds into the cycle: quiet, then warning, then fire at the end. */
  clock: number;
  burning: boolean;
  /** Everyone hit by the present eruption. */
  struck: Set<unknown>;
}

/**
 * Cracks in the ground that glow, then erupt. They hurt everyone, so enemies can be lured onto them.
 * All vents share two draw calls. Their moments in the cycle are uniforms, because re-uploading an
 * instance buffer every frame stalls integrated GPUs.
 */
export class FireGeysers {
  readonly vents: Vent[];
  /** Per vent: how far the warning has come, and how tall the flames are. */
  private readonly moments: THREE.Vector2[];
  private readonly uTime = { value: 0 };

  constructor(scene: THREE.Scene, spots: readonly { x: number; z: number }[], crust: THREE.Texture) {
    // Neighbours take turns.
    this.vents = spots.map(({ x, z }, i) => ({
      at: new THREE.Vector3(x, getGroundHeight(x, z), z), clock: (i * 0.381966 % 1) * GEYSER.period * 0.8, burning: false, struck: new Set(),
    }));
    this.moments = spots.map(() => new THREE.Vector2());
    const uniforms = { uTime: this.uTime, uCrust: { value: crust }, uMoments: { value: this.moments } };
    const add = (geo: THREE.BufferGeometry, material: THREE.ShaderMaterialParameters, order: number) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...material }), spots.length);
      this.vents.forEach((v, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(v.at)));
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
    };
    add(new THREE.CircleGeometry(GEYSER.radius, 36).rotateX(-Math.PI / 2).translate(0, 0.1, 0), {
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `
        uniform vec2 uMoments[${spots.length}];
        varying vec2 vP, vMoment;
        void main() { vP = position.xz; vMoment = uMoments[gl_InstanceID]; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
      fragmentShader: `
        uniform float uTime; uniform sampler2D uCrust;
        varying vec2 vP, vMoment;
        void main() {
          float r = length(vP) / ${GEYSER.radius.toFixed(2)};
          float warn = vMoment.x, fire = vMoment.y;
          float seam = 1. - smoothstep(.0, .1 + .5 * warn + .4 * fire, texture2D(uCrust, vP * .085 + .31).r);
          float heat = .3 + warn * (.9 + .35 * sin(uTime * 22.)) + fire;
          vec3 col = mix(vec3(.8, .1, .015), vec3(1.6, .5, .08), clamp(seam * heat, 0., 1.)) * (.6 + heat);
          // The rim fills as the eruption comes closer.
          float rim = smoothstep(.9, .94, r) * step(.001, warn + fire);
          float front = (1. - smoothstep(.0, .05, abs(r - warn))) * step(.001, warn);
          float a = seam * (.5 + .5 * heat) * (1. - smoothstep(.7, 1., r)) + warn * .3 + fire * .6 + rim + front * .8;
          gl_FragColor = vec4(col + rim * vec3(1.2, .4, .05), clamp(a, 0., 1.) * (1. - smoothstep(.98, 1., r)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }, 1);
    add(new THREE.CylinderGeometry(1, 0.72, 1, 20, 10, true).translate(0, 0.5, 0), {
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float uTime;
        uniform vec2 uMoments[${spots.length}];
        varying vec2 vUv; varying float vFire, vFace, vNear;
        void main() {
          vUv = uv;
          vec2 moment = uMoments[gl_InstanceID];
          vFire = moment.y;
          float tall = ${GEYSER.height.toFixed(1)} * smoothstep(.0, .35, moment.y);
          float wide = (.75 + .5 * position.y + .12 * sin(uTime * 19. + position.y * 9.)) * step(.001, moment.y);
          vec4 view = modelViewMatrix * instanceMatrix * vec4(position.x * wide, position.y * tall, position.z * wide, 1.);
          vFace = abs(dot(normalize(normalMatrix * vec3(position.x, 0., position.z)), normalize(view.xyz)));
          // Never hide the fight behind a wall of fire.
          vNear = smoothstep(3., 9., -view.z);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float uTime; uniform sampler2D uCrust;
        varying vec2 vUv; varying float vFire, vFace, vNear;
        void main() {
          float n = texture2D(uCrust, vec2(vUv.x * 2., vUv.y * .5 - uTime * 1.1)).g * .6 + texture2D(uCrust, vec2(vUv.x * 3., vUv.y * .4 - uTime * 1.7)).a * .4;
          float k = clamp((n - .18 + (1. - vUv.y) * .5) * 1.4, 0., 1.);
          vec3 col = mix(vec3(.75, .07, .01), vec3(1.25, .42, .06), smoothstep(.35, 1., k));
          float a = smoothstep(.25, .7, k) * (1. - smoothstep(.45, 1., vUv.y)) * smoothstep(.05, .6, vFace) * smoothstep(.0, .3, vFire) * vNear;
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }, 2);
    this.show();
  }

  private show(): void {
    this.vents.forEach((v, i) => {
      const left = GEYSER.period - v.clock;
      const warn = v.burning ? 0 : THREE.MathUtils.clamp(1 - (left - GEYSER.burn) / GEYSER.warning, 0, 1);
      // Full height at once, sinking back at the end
      const fire = v.burning ? Math.min(1, (GEYSER.burn - left) * 6 + 0.15, left * 3.5) : 0;
      this.moments[i].set(warn, Math.max(0, fire));
    });
  }

  /** `scorch` burns one enemy, and is called at most once per enemy and eruption. */
  update(dt: number, player: PlayerController, enemies: Enemy[], vfx: VfxSystem, scorch: (enemy: Enemy, from: THREE.Vector3) => void): void {
    this.uTime.value += dt;
    for (const v of this.vents) {
      const before = v.clock;
      v.clock += dt;
      const warns = GEYSER.period - GEYSER.burn - GEYSER.warning;
      if (before < warns && v.clock >= warns && v.at.distanceToSquared(player.position) < 260) sound.playGeyserWarning(v.at);
      if (v.clock >= GEYSER.period) {
        v.clock -= GEYSER.period;
        v.burning = false;
      } else if (!v.burning && v.clock >= GEYSER.period - GEYSER.burn) {
        v.burning = true;
        v.struck.clear();
        if (v.at.distanceToSquared(player.position) < 900) {
          sound.playGeyser(v.at);
          vfx.spawnParticles(v.at.clone().setY(v.at.y + 0.6), 0xff7a22, 8, 7);
        }
      }
      if (!v.burning) continue;
      const inside = (p: THREE.Vector3, reach: number) =>
        Math.hypot(p.x - v.at.x, p.z - v.at.z) < reach && p.y > v.at.y - 1 && p.y < v.at.y + GEYSER.height * 0.75;
      // A dodge through the flames does not count as a hit, so keep trying.
      if (!player.isDefeated && !v.struck.has(player) && inside(player.position, GEYSER.radius) &&
        player.takeDamage(GEYSER.playerDamage, vfx, v.at)) v.struck.add(player);
      for (const e of enemies) {
        if (e.dead || v.struck.has(e) || !inside(e.position, GEYSER.radius + e.radius * 0.5)) continue;
        v.struck.add(e);
        scorch(e, v.at);
      }
    }
    this.show();
  }
}
