import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { getGroundHeight } from './terrain';

const up = new THREE.Vector3(0,1,0);
const position = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
const worldTurn = (bone: THREE.Object3D) => bone.getWorldQuaternion(new THREE.Quaternion());

/** Two-bone leg adjustment on uneven ground. Restore the mixer pose before the next sample,
 * including when Three skips an unchanged track or the hero leaves the ground. */
export class Footing {
  private previous = new Map<THREE.Object3D,THREE.Quaternion>();
  restore() {
    for (const [bone, rotation] of this.previous) bone.quaternion.copy(rotation);
    this.previous.clear();
  }
  private rotate(bone: THREE.Object3D, turn: THREE.Quaternion) {
    if (!bone.parent) return;
    this.previous.set(bone,bone.quaternion.clone());
    const inverse = worldTurn(bone.parent).invert();
    bone.quaternion.copy(inverse.multiply(turn));
    bone.updateWorldMatrix(false,true);
  }
  private aim(bone: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3) {
    const origin = position(bone);
    const delta = new THREE.Quaternion().setFromUnitVectors(position(end).sub(origin).normalize(),
      target.clone().sub(origin).normalize());
    this.rotate(bone,delta.multiply(worldTurn(bone)));
  }
  plant(vrm: VRM, side: 'left'|'right', floor: number, rest: number, yaw: number) {
    const get = vrm.humanoid;
    const thigh = get.getNormalizedBoneNode(`${side}UpperLeg`);
    const shin = get.getNormalizedBoneNode(`${side}LowerLeg`);
    const foot = get.getNormalizedBoneNode(`${side}Foot`);
    if (!thigh || !shin || !foot) return;
    const point = position(foot);
    // Preserve the recovery phase of a stride instead of dragging the raised foot down.
    const weight = 1 - THREE.MathUtils.smoothstep(point.y-floor-rest, .018, .13);
    if (weight < .02) return;
    const {x,z} = point;
    const diff = getGroundHeight(x,z) - floor;
    const dx = getGroundHeight(x-.09,z) - getGroundHeight(x+.09,z);
    const dz = getGroundHeight(x,z-.09) - getGroundHeight(x,z+.09);
    if (Math.abs(diff)>.19 || Math.hypot(dx,dz)>.15 || Math.abs(diff)+Math.hypot(dx,dz)<.007) return;
    const original = worldTurn(foot);
    const goal = point.clone();
    goal.y += THREE.MathUtils.clamp(diff,-.095,.12)*weight;
    const hip = position(thigh), knee = position(shin);
    const a = hip.distanceTo(knee), b = point.distanceTo(knee);
    if (a < .02 || b < .02) return;
    const axis = goal.clone().sub(hip);
    const d = THREE.MathUtils.clamp(axis.length(), Math.abs(a-b)+.002, a+b-.0001);
    axis.normalize();
    const bend = knee.clone().sub(hip).projectOnPlane(axis);
    if (bend.lengthSq()<.00008) bend.set(Math.sin(yaw),0,Math.cos(yaw)).projectOnPlane(axis);
    const along = (a*a-b*b+d*d)/(2*d);
    const targetKnee = hip.clone().addScaledVector(axis,along)
      .addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,a*a-along*along)));
    this.aim(thigh,shin,targetKnee);
    this.aim(shin,foot,goal);
    const tilt = new THREE.Quaternion().setFromUnitVectors(up,new THREE.Vector3(dx,.18,dz).normalize());
    this.rotate(foot, new THREE.Quaternion().slerp(tilt,weight*.7).multiply(original));
  }
}
