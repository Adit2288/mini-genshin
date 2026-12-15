import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { Pose, PoseFrame } from './characterMotions';

/** Directions of the upper arm and forearm, relative to travel.
 * Reach, catch under the surface, pull, push past the hip, elbow-led recovery.
 * Mirroring a half-cycle later keeps one hand in the water during recovery. */
const upper = [
  [.21,-.24,1], [.35,-.47,.89], [.61,-.73,.36], [.47,-.68,-.6],
  [.32,-.18,-1], [.62,.65,-.59], [.75,.62,.32], [.47,.16,.91],
];
const lower = [
  [-.12,-.35,.92], [-.24,-.86,.42], [-.44,-.9,-.16], [-.42,-.61,-.7],
  [-.12,-.35,-.96], [.46,-.78,-.52], [.38,-.52,.72], [-.22,-.32,.88],
];

function path(points: number[][]) {
  return new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), true, 'catmullrom');
}
const elbow = path(upper), wrist = path(lower);
const rotate = (x: number, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));

/** Bake once, in normalized (+Z forward) space. No IK solve during rendering. */
export function waterMotion(tread: boolean): PoseFrame[] {
  const frames: PoseFrame[] = [];
  for (let i = 0; i <= 32; ++i) {
    const phase = i / 32;
    const a = phase * Math.PI * 2;
    const roll = tread ? .055 * Math.sin(a) : -.27 * Math.sin(a - .55);
    const hips = rotate(tread ? .21 : 1.27, roll * .54);
    const spine = rotate(tread ? -.05 : -.085, roll * .46);
    const trunk = hips.clone().multiply(spine);
    const pose: Pose = {
      hips, spine, chest: [0, 0, 0], upperChest: [0, 0, 0],
      neck: rotate(tread ? -.09 : -.56, -roll * .58),
      head: [tread ? -.06 : -.38, tread ? 0 : -.24 * Math.max(0, -Math.sin(a)), -roll * .4],
    };
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      const p = (phase + (s < 0 ? .5 : 0)) % 1;
      const sweep = 2 * Math.PI * p;
      const rest = new THREE.Vector3(s, 0, 0);
      const up = tread ? new THREE.Vector3(.78, -.55, .34 * Math.cos(sweep)) : elbow.getPoint(p);
      const fore = tread ? new THREE.Vector3(.6 * Math.sin(sweep), -.14, .8) : wrist.getPoint(p);
      up.x *= s;
      fore.x *= s;
      const upperWorld = new THREE.Quaternion().setFromUnitVectors(rest, up.normalize());
      const lowerWorld = new THREE.Quaternion().setFromUnitVectors(rest, fore.normalize());
      pose[side + 'Shoulder' as VRMHumanBoneName] = [0, 0, 0];
      pose[side + 'UpperArm' as VRMHumanBoneName] = trunk.clone().invert().multiply(upperWorld);
      pose[side + 'LowerArm' as VRMHumanBoneName] = upperWorld.invert().multiply(lowerWorld);
      pose[side + 'Hand' as VRMHumanBoneName] = [0, .08 * s, -.12 * s];
      for (const finger of ['Index','Middle','Ring','Little']) {
        for (const joint of ['Proximal','Intermediate','Distal']) {
          pose[side + finger + joint as VRMHumanBoneName] = [0, 0, -.075 * s];
        }
      }
      // Flutter kick, with the lower leg trailing the thigh. Slow sculling when upright.
      const kick = sweep * (tread ? 1 : 3);
      pose[side + 'UpperLeg' as VRMHumanBoneName] = [
        tread ? -.65 + .27 * Math.sin(kick) : .07 + .19 * Math.sin(kick),
        tread ? -.21 * s : 0, s * (tread ? .29 + .11 * Math.cos(kick) : .068),
      ];
      pose[side + 'LowerLeg' as VRMHumanBoneName] = [tread ? .99 + .31 * Math.cos(kick) : .2 + .17 * Math.sin(kick - 1.12), 0, 0];
      pose[side + 'Foot' as VRMHumanBoneName] = [.49 + .12 * Math.cos(kick), 0, 0];
    }
    frames.push({ time: phase * (tread ? 2.16 : 1.34), pose,
      drop: tread ? -.39 + .022 * Math.cos(a * 2) : -.174 + .022 * Math.sin(a * 2) });
  }
  return frames;
}
