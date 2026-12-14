import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import motionData from './motions.json';

export type MotionKey = keyof typeof motionData.clips | 'throw' | 'cast' | 'hurt' | 'stagger' | 'death' | 'fall' | 'glide' | 'land' | 'swim' | 'guard';
export type CharacterClips = Record<MotionKey, THREE.AnimationClip>;
/** Euler angles or a finished rotation, in the T-pose's own axes. */
export type Pose = Partial<Record<VRMHumanBoneName, [number, number, number] | THREE.Quaternion>>;
export type PoseFrame = { time: number; pose: Pose; drop?: number };
export const LOOPING_MOTIONS = new Set<MotionKey>(['idle', 'walk', 'run', 'fall', 'glide', 'swim', 'guard']);

/** Original supplemental keyframes, authored in the normalized humanoid T-pose. */
const guard: Pose = {
  leftUpperArm: [0.15, 0.1, -1.12], rightUpperArm: [-0.15, -0.2, 1.05],
  leftLowerArm: [0, -0.3, -0.25], rightLowerArm: [0, 0.35, 0.35],
  leftUpperLeg: [-0.06, 0, -0.06], rightUpperLeg: [0.05, 0, 0.06],
  leftLowerLeg: [0.08, 0, 0], rightLowerLeg: [0.08, 0, 0],
};

function supplemental(): Record<string, PoseFrame[]> {
  const rest = { ...guard };
  return {
    swim: [0, 0.25, 0.5, 0.75, 1].map(time => {
      const stroke = Math.sin(time * Math.PI * 2);
      const reach = Math.cos(time * Math.PI * 2);
      return { time: time * 1.4, pose: {
        hips: [1.02, 0, 0.09 * stroke], neck: [-0.52, 0, 0],
        leftUpperArm: [-0.35, -0.8 * reach, -0.3 - 0.4 * stroke],
        rightUpperArm: [-0.35, -0.8 * reach, 0.3 - 0.4 * stroke],
        leftLowerArm: [0, -0.7 + 0.3 * stroke, 0], rightLowerArm: [0, 0.7 + 0.3 * stroke, 0],
        leftUpperLeg: [0.22 * stroke, 0, -0.07], rightUpperLeg: [-0.22 * stroke, 0, 0.07],
        leftLowerLeg: [0.23 - 0.18 * stroke, 0, 0], rightLowerLeg: [0.23 + 0.18 * stroke, 0, 0],
      } };
    }),
    guard: [0, 0.8, 1.6].map(time => ({ time, drop: time === 0.8 ? -0.09 : -0.07, pose: {
      ...rest, chest: [0.12, -0.23, 0], rightUpperArm: [-0.36, -0.32, 0.78],
      rightLowerArm: [0, 0.92, 0.25], leftUpperLeg: [-0.26, 0, -0.14],
      leftLowerLeg: [0.34, 0, 0], rightUpperLeg: [0.12, 0, 0.16],
    } })),
    throw: [
      { time: 0, pose: rest },
      { time: 0.16, pose: { ...rest, chest: [0, -0.35, -0.08], leftUpperArm: [-0.6, -0.5, -0.35], leftLowerArm: [0, -1.7, 0] } },
      { time: 0.25, pose: { ...rest, chest: [0.1, 0.3, 0], leftUpperArm: [-1.1, 0.1, -0.7], leftLowerArm: [0, -0.1, 0] } },
      { time: 0.4, pose: { ...rest, chest: [0.15, 0.12, 0], leftUpperArm: [-0.9, 0.2, -0.95], leftLowerArm: [0, -0.15, 0] } },
      { time: 0.6, pose: rest },
    ],
    cast: [
      { time: 0, pose: rest },
      { time: 0.28, drop: -0.08, pose: { ...rest, chest: [-0.12, -0.25, 0], leftUpperArm: [-0.8, 0, -0.65], rightUpperArm: [-0.5, 0, 0.7], leftLowerArm: [0, -1.5, 0], rightLowerArm: [0, 1.2, 0] } },
      { time: 0.52, pose: { ...rest, chest: [0.12, 0.18, 0], leftUpperArm: [-1.25, 0, -0.35], rightUpperArm: [-1.1, 0, 0.35] } },
      { time: 0.68, pose: { ...rest, leftUpperArm: [-0.9, 0, -0.6], rightUpperArm: [-0.8, 0, 0.65] } },
      { time: 0.9, pose: rest },
    ],
    hurt: [
      { time: 0, pose: rest },
      { time: 0.07, drop: -0.04, pose: { ...rest, chest: [-0.25, 0.12, 0.12], neck: [0.15, 0, 0], leftUpperArm: [-0.1, 0, -0.7], rightUpperArm: [-0.2, 0, 0.75] } },
      { time: 0.18, pose: { ...rest, chest: [-0.12, 0, 0.05] } },
      { time: 0.34, pose: rest },
    ],
    stagger: [
      { time: 0, pose: rest },
      { time: 0.12, drop: -0.18, pose: { ...rest, spine: [0.4, 0, 0], chest: [0.2, -0.15, 0], leftUpperLeg: [-0.4, 0, -0.1], leftLowerLeg: [0.8, 0, 0], rightLowerLeg: [0.4, 0, 0] } },
      { time: 0.32, drop: -0.12, pose: { ...rest, chest: [0.25, 0, 0], leftLowerLeg: [0.5, 0, 0] } },
      { time: 0.6, pose: rest },
    ],
    death: [
      { time: 0, pose: rest },
      { time: 0.22, drop: -0.2, pose: { ...rest, spine: [0.55, 0, 0], leftUpperLeg: [-0.6, 0, 0], leftLowerLeg: [1.1, 0, 0], rightLowerLeg: [0.9, 0, 0] } },
      { time: 0.65, drop: -0.75, pose: { ...rest, hips: [1.35, 0.1, 0], chest: [0.2, 0, 0], leftUpperArm: [0, 0, -0.75], rightUpperArm: [0, 0, 0.75] } },
      { time: 1.1, drop: -0.8, pose: { ...rest, hips: [1.5, 0.1, 0] } },
    ],
    fall: [{ time: 0, pose: { ...rest, leftUpperArm: [0, 0, -0.55], rightUpperArm: [0, 0, 0.55], leftUpperLeg: [-0.18, 0, 0], leftLowerLeg: [0.35, 0, 0] } }, { time: 1, pose: { ...rest, leftUpperArm: [0.08, 0, -0.58], rightUpperArm: [0.08, 0, 0.58], leftUpperLeg: [-0.18, 0, 0], leftLowerLeg: [0.35, 0, 0] } }],
    glide: [{ time: 0, pose: { hips: [0.15, 0, 0], leftUpperArm: [0.12, 0, -0.18], rightUpperArm: [0.12, 0, 0.18], leftLowerArm: [0, -0.12, 0], rightLowerArm: [0, 0.12, 0], leftUpperLeg: [0.12, 0, -0.08], rightUpperLeg: [0.12, 0, 0.08], leftLowerLeg: [0.18, 0, 0], rightLowerLeg: [0.18, 0, 0] } }, { time: 1.4, pose: { hips: [0.15, 0, 0], leftUpperArm: [0.12, 0, -0.18], rightUpperArm: [0.12, 0, 0.18], leftLowerArm: [0, -0.12, 0], rightLowerArm: [0, 0.12, 0], leftUpperLeg: [0.12, 0, -0.08], rightUpperLeg: [0.12, 0, 0.08], leftLowerLeg: [0.18, 0, 0], rightLowerLeg: [0.18, 0, 0] } }],
    land: [{ time: 0, drop: -0.12, pose: { ...rest, chest: [0.18, 0, 0], leftUpperLeg: [-0.4, 0, 0], rightUpperLeg: [-0.4, 0, 0], leftLowerLeg: [0.75, 0, 0], rightLowerLeg: [0.75, 0, 0] } }, { time: 0.24, pose: rest }],
  };
}

function trackName(vrm: VRM, bone: string): string | null {
  const node = vrm.humanoid.getNormalizedBoneNode(bone as VRMHumanBoneName);
  return node ? `${node.uuid}.quaternion` : null;
}

function hipRestOf(vrm: VRM): THREE.Vector3 {
  const storedRest = vrm.scene.userData.motionHipRest as number[] | undefined;
  const hipRest = storedRest ? new THREE.Vector3().fromArray(storedRest)
    : vrm.humanoid.getNormalizedBoneNode('hips')?.position.clone() ?? new THREE.Vector3(0, 0.9, 0);
  vrm.scene.userData.motionHipRest = hipRest.toArray();
  return hipRest;
}

export function buildCharacterClips(vrm: VRM): CharacterClips {
  const clips = {} as CharacterClips;
  const legacy = vrm.meta?.metaVersion === '0';
  const root = vrm.humanoid.getNormalizedBoneNode('hips');
  const hipRest = hipRestOf(vrm);
  for (const [key, data] of Object.entries(motionData.clips)) {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const [bone, values] of Object.entries(data.rotations)) {
      const name = trackName(vrm, bone);
      if (!name) continue;
      // VRM0's normalized rig faces -Z internally; VRM1 uses +Z.
      const out = values.flatMap(q => legacy ? q : [-q[0], q[1], -q[2], q[3]]);
      tracks.push(new THREE.QuaternionKeyframeTrack(name, data.times, out));
    }
    if (root) tracks.push(new THREE.VectorKeyframeTrack(`${root.uuid}.position`, data.times,
      data.hipOffsets.flatMap(offset => [hipRest.x, hipRest.y * (1 + offset), hipRest.z])));
    clips[key as MotionKey] = new THREE.AnimationClip(key, data.duration, tracks);
  }
  for (const [key, frames] of Object.entries(supplemental())) {
    if (!(key in clips)) clips[key as MotionKey] = poseClip(vrm, key, frames);
  }
  return clips;
}

/** Turns authored poses into a clip. Bones that a frame leaves out hold their idle pose. */
export function poseClip(vrm: VRM, key: string, frames: PoseFrame[]): THREE.AnimationClip {
  const legacy = vrm.meta?.metaVersion === '0';
  const idle = motionData.clips.idle.rotations;
  const root = vrm.humanoid.getNormalizedBoneNode('hips');
  const hipRest = hipRestOf(vrm);
  const tracks: THREE.KeyframeTrack[] = [];
  const bones = new Set([...Object.keys(idle), ...frames.flatMap(f => Object.keys(f.pose))]);
  for (const bone of bones) {
    const name = trackName(vrm, bone);
    if (!name) continue;
    const values: number[] = [];
    for (const frame of frames) {
      const turn = frame.pose[bone as VRMHumanBoneName];
      let q: THREE.Quaternion;
      if (turn) {
        q = turn instanceof THREE.Quaternion ? turn.clone() : new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'XYZ'));
        if (legacy) { q.x = -q.x; q.z = -q.z; }
      } else {
        const saved = idle[bone as keyof typeof idle]?.[0] ?? [0, 0, 0, 1];
        q = new THREE.Quaternion().fromArray(saved);
        if (!legacy) { q.x = -q.x; q.z = -q.z; }
      }
      q.normalize().toArray(values, values.length);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(name, frames.map(f => f.time), values));
  }
  if (root) tracks.push(new THREE.VectorKeyframeTrack(`${root.uuid}.position`, frames.map(f => f.time), frames.flatMap(f => [hipRest.x, hipRest.y + (f.drop ?? 0), hipRest.z])));
  return new THREE.AnimationClip(key, frames[frames.length - 1].time, tracks);
}

/** Recoil for the bundled knight rig; uses its own rest axes and existing idle. */
export function buildKnightReactions(root: THREE.Object3D, idle: THREE.AnimationClip): Record<'hurt' | 'stagger', THREE.AnimationClip> {
  const sampler = new THREE.AnimationMixer(root);
  sampler.clipAction(idle).play();
  sampler.setTime(0);
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  root.traverse(node => { if ((node as THREE.Bone).isBone) rest.set(node, node.quaternion.clone()); });
  const clips = {} as Record<'hurt' | 'stagger', THREE.AnimationClip>;
  for (const key of ['hurt', 'stagger'] as const) {
    const strength = key === 'stagger' ? 1.6 : 1;
    const duration = key === 'stagger' ? 0.55 : 0.24;
    const tracks: THREE.KeyframeTrack[] = [];
    for (const [node, base] of rest) {
      let angle = 0;
      if (/Torso|Abdomen/.test(node.name)) angle = 0.2 * strength;
      else if (/Neck|Head/.test(node.name)) angle = -0.1 * strength;
      else if (/UpperArm/.test(node.name)) angle = -0.2 * strength;
      const peak = base.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(angle, 0, 0)));
      tracks.push(new THREE.QuaternionKeyframeTrack(`${node.uuid}.quaternion`, [0, duration * 0.25, duration], [...base.toArray(), ...peak.toArray(), ...base.toArray()]));
    }
    clips[key] = new THREE.AnimationClip(key, duration, tracks);
  }
  sampler.stopAllAction();
  sampler.uncacheRoot(root);
  return clips;
}
