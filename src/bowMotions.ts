import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { Pose, PoseFrame, poseClip } from './characterMotions';

/**
 * Archery animations. Hands are placed where the bow and string are, and the arms are
 * solved to reach them, so the draw fits avatars of any proportions.
 * Axes: facing +Z, left on +X, as in the T-pose.
 */
export type BowMotion = 'shot1' | 'shot2' | 'shot3' | 'leapshot' | 'rainshot' | 'skyshot';

/** Seconds at which the string is gripped and let go. */
interface Timing { duration: number; nock: number; loose: number }

const UP = new THREE.Vector3(0, 1, 0);
const yaw = (angle: number) => new THREE.Quaternion().setFromAxisAngle(UP, angle);

interface Stance {
  /** Turn of the body, so that the bow shoulder points at the target. */
  turn: number;
  /** Upward angle of the shot. */
  pitch: number;
  /** 0 = string at rest, 1 = drawn to the cheek. */
  pull: number;
  /** How far the bow arm is raised, 0 to 1. */
  raise: number;
  /** Hand opens and flies back after the release. */
  follow?: number;
  legs: Pose;
}

/** Finger curl, as rotations about the T-pose's forward axis. */
export function fingers(side: 'left' | 'right', curl: [number, number, number], only = ['Index', 'Middle', 'Ring', 'Little']): Pose {
  const s = side === 'left' ? -1 : 1;
  const pose: Pose = {};
  for (const finger of only) {
    (['Proximal', 'Intermediate', 'Distal'] as const).forEach((joint, i) => { pose[`${side}${finger}${joint}` as VRMHumanBoneName] = [0, 0, s * curl[i]]; });
  }
  return pose;
}
export const GRIP: Pose = {
  ...fingers('left', [1.15, 1.25, 0.7]),
  leftThumbMetacarpal: [0, 0.35, 0], leftThumbProximal: [0, 0.5, -0.5], leftThumbDistal: [0, 0.5, 0],
};

class Archer {
  private readonly rest = new Map<VRMHumanBoneName, THREE.Vector3>();

  constructor(private readonly vrm: VRM) {
    const flip = vrm.meta?.metaVersion === '0' ? -1 : 1;
    for (const bone of ['hips', 'spine', 'chest', 'upperChest', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'neck', 'head'] as VRMHumanBoneName[]) {
      const p = vrm.humanoid.getNormalizedBoneNode(bone)?.position;
      if (p) this.rest.set(bone, new THREE.Vector3(p.x * flip, p.y, p.z * flip));
    }
  }

  pose(s: Stance): Pose {
    const pose: Pose = { ...s.legs, ...GRIP };
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    // Twist up the spine; the hips take part of it, so the feet stand along the shot.
    const share: [VRMHumanBoneName, number, number][] = [['hips', 0.5, 0], ['spine', 0.15, -0.2], ['chest', 0.2, -0.25], ['upperChest', 0.15, -0.15]];
    for (const [bone, part, back] of share) {
      const offset = this.rest.get(bone);
      if (!offset) continue;
      if (bone !== 'hips') at.add(offset.clone().applyQuaternion(turn));
      const local = yaw(s.turn * part);
      // Lean away from a high shot, about the axis across the line of fire.
      const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(turn.clone().multiply(local).invert()), s.pitch * back);
      local.multiply(lean);
      turn.multiply(local);
      pose[bone] = local;
    }
    const torso = turn.clone();
    const origin = at.clone();

    const neck = torso.clone().invert();
    const look = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -s.pitch * 0.7).premultiply(neck);
    pose.neck = new THREE.Quaternion().slerp(look, 0.45);
    pose.head = pose.neck.clone().invert().multiply(look);

    const reach = (bone: VRMHumanBoneName, parent: THREE.Vector3, rotation = torso) => parent.clone().add((this.rest.get(bone) ?? new THREE.Vector3()).clone().applyQuaternion(rotation));
    const headAt = reach('head', reach('neck', origin));
    const aim = new THREE.Vector3(0, Math.sin(s.pitch), Math.cos(s.pitch));
    const above = new THREE.Vector3(0, Math.cos(s.pitch), -Math.sin(s.pitch));

    // The string hand anchors beside the chin.
    const anchor = headAt.clone().add(new THREE.Vector3(-0.055, -0.035, 0.075));
    const bowShoulder = reach('leftUpperArm', reach('leftShoulder', origin));
    const armLength = this.rest.get('leftLowerArm')!.length() + this.rest.get('leftHand')!.length();
    // The bow hand lies on the line of fire through the anchor, as far out as the arm allows.
    const toShoulder = bowShoulder.clone().sub(anchor);
    const along = toShoulder.dot(aim);
    const off = toShoulder.lengthSq() - along * along;
    const bowHand = anchor.clone().addScaledVector(aim, along + Math.sqrt(Math.max(0.01, (armLength * 0.985) ** 2 - off)));
    const lowered = bowShoulder.clone().add(new THREE.Vector3(0.08, -0.34, 0.2));
    const wrist = lowered.clone().lerp(bowHand, s.raise);
    this.arm(pose, 'left', torso, bowShoulder, wrist, new THREE.Vector3(0.6, -1, 0), aim, above, s.raise);

    const grip = bowHand.clone().addScaledVector(aim, 0.075);
    const string = grip.clone().addScaledVector(aim, -0.17).lerp(anchor, s.pull);
    const hand = string.addScaledVector(aim, -0.085 - 0.11 * (s.follow ?? 0)).add(new THREE.Vector3(-0.12 * (s.follow ?? 0), 0, 0));
    const stringShoulder = reach('rightUpperArm', reach('rightShoulder', origin));
    const down = stringShoulder.clone().add(new THREE.Vector3(-0.1, -0.36, 0.12));
    this.arm(pose, 'right', torso, stringShoulder, down.lerp(hand, s.raise), new THREE.Vector3(-0.5, 0.25, -1), aim, above, s.raise);
    const open = s.follow ?? 0;
    Object.assign(pose, fingers('right', [0.55 - 0.4 * open, 1.5 - 1.2 * open, 0.6 - 0.5 * open]), fingers('right', [1.1 - 0.7 * open, 1.4 - open, 0.8 - 0.6 * open], ['Little']));
    return pose;
  }

  /** Two-bone reach with the thumb side turned up. */
  private arm(pose: Pose, side: 'left' | 'right', torso: THREE.Quaternion, shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, aim: THREE.Vector3, thumb: THREE.Vector3, level: number): void {
    const s = side === 'left' ? 1 : -1;
    const a = this.rest.get(`${side}LowerArm`)!.length();
    const b = this.rest.get(`${side}Hand`)!.length();
    const to = target.clone().sub(shoulder);
    const d = THREE.MathUtils.clamp(to.length(), Math.abs(a - b) + 0.03, (a + b) * 0.998);
    to.normalize();
    const bend = pole.clone().addScaledVector(to, -pole.dot(to)).normalize();
    const x = (a * a - b * b + d * d) / (2 * d);
    const elbow = shoulder.clone().addScaledVector(to, x).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - x * x)));
    const wrist = shoulder.clone().addScaledVector(to, d);
    const face = (direction: THREE.Vector3, up: THREE.Vector3) => {
      const X = direction.clone().normalize().multiplyScalar(s);
      const Z = up.clone().addScaledVector(X, -up.dot(X)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, new THREE.Vector3().crossVectors(Z, X), Z));
    };
    // With the arm hanging, thumbs point forward rather than up.
    const up = thumb.clone().lerp(new THREE.Vector3(0, 0.1, 1), 1 - level);
    const upperDirection = elbow.clone().sub(shoulder);
    // Half of the roll happens at the shoulder, the rest along the forearm.
    const relaxed = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(s, 0, 0).applyQuaternion(torso), upperDirection.clone().normalize()).multiply(torso);
    const upper = relaxed.slerp(face(upperDirection, up), 0.6);
    const lower = face(wrist.clone().sub(elbow), up);
    const hand = lower.clone().slerp(face(aim, up), level);
    pose[`${side}Shoulder`] = new THREE.Quaternion();
    pose[`${side}UpperArm`] = torso.clone().invert().multiply(upper);
    pose[`${side}LowerArm`] = upper.clone().invert().multiply(lower);
    pose[`${side}Hand`] = lower.clone().invert().multiply(hand);
  }
}

/** Feet apart along the line of fire. `depth` bends the knees. */
function stand(depth: number, spread = 0.2): Pose {
  return {
    leftUpperLeg: [-0.1 - depth, 0, spread], rightUpperLeg: [0.05 - depth * 0.6, 0, -spread],
    leftLowerLeg: [0.12 + depth * 1.9, 0, 0], rightLowerLeg: [0.1 + depth * 1.5, 0, 0],
    leftFoot: [-0.02 - depth * 0.9, 0.35, -spread], rightFoot: [-0.15 - depth * 0.9, 0, spread],
  };
}
const TUCKED: Pose = {
  leftUpperLeg: [-0.85, 0, 0.12], leftLowerLeg: [1.25, 0, 0], leftFoot: [0.35, 0, 0],
  rightUpperLeg: [-0.25, 0, -0.12], rightLowerLeg: [0.9, 0, 0], rightFoot: [0.5, 0, 0],
};

const TIMINGS: Record<BowMotion, Timing> = {
  shot1: { duration: 0.56, nock: 0.1, loose: 0.28 },
  shot2: { duration: 0.56, nock: 0.1, loose: 0.28 },
  shot3: { duration: 0.96, nock: 0.12, loose: 0.54 },
  leapshot: { duration: 0.86, nock: 0.12, loose: 0.43 },
  rainshot: { duration: 0.96, nock: 0.12, loose: 0.48 },
  skyshot: { duration: 2.8, nock: 0.35, loose: 1.4 },
};

export function buildBowClips(vrm: VRM): Record<BowMotion, THREE.AnimationClip> {
  const archer = new Archer(vrm);
  const clips = {} as Record<BowMotion, THREE.AnimationClip>;
  const looks: Record<BowMotion, { turn: number; pitch: number; depth: number; drop?: number; legs?: Pose }> = {
    shot1: { turn: -1.0, pitch: 0, depth: 0.04 },
    shot2: { turn: -1.15, pitch: 0.02, depth: 0.24 },
    shot3: { turn: -1.2, pitch: 0, depth: 0.14 },
    leapshot: { turn: -0.9, pitch: -0.12, depth: 0, legs: TUCKED },
    rainshot: { turn: -1.0, pitch: 0.95, depth: 0.1 },
    skyshot: { turn: -0.9, pitch: 1.0, depth: 0, legs: { ...TUCKED, leftUpperLeg: [-0.45, 0, 0.08], leftLowerLeg: [0.85, 0, 0], rightUpperLeg: [0.1, 0, -0.05], rightLowerLeg: [0.35, 0, 0] } },
  };
  for (const key of Object.keys(TIMINGS) as BowMotion[]) {
    const { duration, nock, loose } = TIMINGS[key];
    const { turn, pitch, depth, legs } = looks[key];
    const stance = legs ?? stand(depth);
    const settle = stand(0.02, 0.1);
    const frame = (time: number, raise: number, pull: number, follow = 0, base = stance, turned = 1, high = 1): PoseFrame =>
      ({ time, pose: archer.pose({ turn: turn * turned, pitch: pitch * high, pull, raise, follow, legs: base }) });
    const drawn = Math.min(loose - 0.05, nock + Math.max(0.14, (loose - nock) * 0.5));
    clips[key] = poseClip(vrm, key, [
      frame(0, 0.35, 0, 0, key === 'leapshot' ? stand(0.4, 0.12) : settle, 0.5, 0.2),
      frame(nock, 0.92, 0, 0, stance, 0.85, 0.7),
      frame(drawn, 1, 0.94),
      frame(loose, 1, 1),
      frame(loose + 0.045, 1, 1, 0.75),
      frame(loose + (duration - loose) * 0.45, 0.96, 0.9, 1, stance, 0.95, 0.85),
      frame(duration, 0.3, 0, 0, settle, 0.45, 0.1),
    ]);
  }
  return clips;
}
