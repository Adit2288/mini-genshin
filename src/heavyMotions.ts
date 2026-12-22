import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { Pose, PoseFrame, poseClip } from './characterMotions';

/** Swings for the hammer and the axe. Same axes as in `characterMotions.ts`; the weapon continues the forearm. */
export type HeavyMotion = 'smash' | 'leapsmash' | 'hurl' | 'whirl' | 'quake' | 'skybreak' | 'summon';

const stand: Pose = {
  leftUpperLeg: [-0.12, 0, 0.16], leftLowerLeg: [0.2, 0, 0], leftFoot: [-0.08, 0.25, -0.16],
  rightUpperLeg: [0.06, 0, -0.16], rightLowerLeg: [0.12, 0, 0], rightFoot: [-0.18, -0.2, 0.16],
};
const ready: Pose = {
  ...stand, spine: [0.04, 0, 0], chest: [0.04, 0.1, 0],
  rightUpperArm: [-0.25, 0, 1.12], rightLowerArm: [0, 0.6, 0], leftUpperArm: [0.05, 0, -1.1], leftLowerArm: [0, -0.5, 0],
};
/** Weapon high behind the head, chest open. */
const raised: Pose = {
  ...stand, spine: [-0.12, 0, 0], chest: [-0.22, 0.12, 0], neck: [0.08, 0, 0], head: [0.1, 0, 0],
  rightUpperArm: [-2.75, 0, 1.3], rightLowerArm: [0, 0.75, 0], leftUpperArm: [-2.45, 0, -1.2], leftLowerArm: [0, -0.95, 0],
};
/** Weapon driven into the ground in front. */
const struck: Pose = {
  spine: [0.42, 0, 0], chest: [0.3, -0.08, 0], neck: [-0.3, 0, 0], head: [-0.25, 0, 0],
  rightUpperArm: [-0.95, 0, 1.35], rightLowerArm: [0, 0.12, 0], leftUpperArm: [-0.85, 0, -1.2], leftLowerArm: [0, -0.35, 0],
  leftUpperLeg: [-1.15, 0, 0.14], leftLowerLeg: [1.3, 0, 0], leftFoot: [-0.2, 0.1, -0.14],
  rightUpperLeg: [0.3, 0, -0.16], rightLowerLeg: [0.85, 0, 0], rightFoot: [-0.2, 0, 0.1], rightToes: [-0.6, 0, 0],
};
const tucked: Pose = {
  leftUpperLeg: [-1.1, 0, 0.12], leftLowerLeg: [1.5, 0, 0], leftFoot: [0.3, 0, 0],
  rightUpperLeg: [-0.3, 0, -0.12], rightLowerLeg: [1.2, 0, 0], rightFoot: [0.5, 0, 0],
};

/** Raise by `up`, hold, and land exactly at `contact`. Seconds. */
function overhead(up: number, contact: number, end: number, legs: Pose = {}): PoseFrame[] {
  const high = { ...raised, ...legs };
  return [
    { time: 0, pose: ready },
    { time: up, pose: high },
    { time: Math.max(up + 0.02, contact - 0.11), pose: { ...high, chest: [-0.28, 0.14, 0] } },
    { time: contact, pose: struck, drop: -0.3 },
    { time: contact + (end - contact) * 0.45, pose: struck, drop: -0.32 },
    { time: end, pose: ready },
  ];
}

function whirl(): PoseFrame[] {
  const spread: Pose = {
    ...stand, chest: [0.1, 0.1, 0], rightUpperArm: [0, 0.35, 0.12], rightLowerArm: [0, 0.15, 0],
    leftUpperArm: [0, -0.5, -0.25], leftLowerArm: [0, -0.6, 0], leftUpperLeg: [-0.35, 0, 0.25], leftLowerLeg: [0.55, 0, 0], leftFoot: [-0.2, 0, -0.25],
  };
  const frames: PoseFrame[] = [{ time: 0, pose: ready }];
  // Steps below half a turn, so that the rotation cannot take the short way back.
  const steps = 15;
  for (let i = 0; i <= steps; i++) {
    frames.push({ time: 0.16 + (i / steps) * 0.86, drop: -0.14, pose: { ...spread, hips: [0, -0.5 + (i / steps) * Math.PI * 4 + 0.5 * (i / steps), 0] } });
  }
  frames.push({ time: 1.2, pose: ready });
  return frames;
}

/** Lengths must match `duration`, and the blows `contact`, in `heroes.ts`. */
export function buildHeavyClips(vrm: VRM): Record<HeavyMotion, THREE.AnimationClip> {
  const wound: Pose = {
    ...stand, chest: [-0.1, -0.55, 0], spine: [0, -0.2, 0], neck: [0, 0.35, 0],
    rightUpperArm: [-1.9, -0.4, 0.75], rightLowerArm: [0, 1.5, 0], leftUpperArm: [-1.0, 0, -0.9], leftLowerArm: [0, -0.3, 0],
  };
  const let_go: Pose = {
    ...stand, chest: [0.22, 0.45, 0], spine: [0.12, 0.15, 0], neck: [0, -0.3, 0],
    rightUpperArm: [-1.45, 0.2, 1.2], rightLowerArm: [0, 0.05, 0], leftUpperArm: [0.4, 0, -0.9], leftLowerArm: [0, -0.4, 0],
  };
  const skyward: Pose = {
    ...stand, chest: [-0.12, 0.05, 0], neck: [-0.1, 0, 0], head: [-0.12, -0.05, 0],
    rightUpperArm: [0, 0, -1.25], rightLowerArm: [0, 0.1, 0], leftUpperArm: [0.2, 0, -0.95], leftLowerArm: [0, -0.6, 0],
  };
  return {
    smash: poseClip(vrm, 'smash', overhead(0.3, 0.52, 1)),
    leapsmash: poseClip(vrm, 'leapsmash', overhead(0.22, 0.5, 1, tucked)),
    quake: poseClip(vrm, 'quake', overhead(0.32, 0.6, 1.1)),
    skybreak: poseClip(vrm, 'skybreak', overhead(0.55, 2.24, 2.8)),
    hurl: poseClip(vrm, 'hurl', [
      { time: 0, pose: ready }, { time: 0.15, pose: wound }, { time: 0.252, pose: let_go }, { time: 0.42, pose: let_go }, { time: 0.6, pose: ready },
    ]),
    summon: poseClip(vrm, 'summon', [
      { time: 0, pose: ready }, { time: 0.3, pose: skyward }, { time: 0.72, pose: { ...skyward, chest: [-0.2, 0.05, 0] } }, { time: 0.9, pose: ready },
    ]),
    whirl: poseClip(vrm, 'whirl', whirl()),
  };
}
