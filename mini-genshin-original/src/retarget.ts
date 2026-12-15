import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';

interface BoneMapEntry {
  sourceName: string;
  sourceChildName?: string;
  vrmBone: VRMHumanBoneName;
  tPoseDir: THREE.Vector3;
}

const BONE_MAP: BoneMapEntry[] = [
  { sourceName: 'Body', vrmBone: 'hips', tPoseDir: new THREE.Vector3(0, 1, 0) },
  { sourceName: 'Abdomen', sourceChildName: 'Torso', vrmBone: 'spine', tPoseDir: new THREE.Vector3(0, 1, 0) },
  { sourceName: 'Torso', sourceChildName: 'Neck', vrmBone: 'chest', tPoseDir: new THREE.Vector3(0, 1, 0) },
  { sourceName: 'Neck', sourceChildName: 'Head', vrmBone: 'neck', tPoseDir: new THREE.Vector3(0, 1, 0) },
  { sourceName: 'Head', sourceChildName: 'Head_end', vrmBone: 'head', tPoseDir: new THREE.Vector3(0, 1, 0) },

  { sourceName: 'UpperArm.L', sourceChildName: 'LowerArm.L', vrmBone: 'leftUpperArm', tPoseDir: new THREE.Vector3(1, 0, 0) },
  { sourceName: 'LowerArm.L', sourceChildName: 'Palm.L', vrmBone: 'leftLowerArm', tPoseDir: new THREE.Vector3(1, 0, 0) },
  { sourceName: 'Palm.L', sourceChildName: 'MiddleHand.L', vrmBone: 'leftHand', tPoseDir: new THREE.Vector3(1, 0, 0) },

  { sourceName: 'UpperArm.R', sourceChildName: 'LowerArm.R', vrmBone: 'rightUpperArm', tPoseDir: new THREE.Vector3(-1, 0, 0) },
  { sourceName: 'LowerArm.R', sourceChildName: 'Palm.R', vrmBone: 'rightLowerArm', tPoseDir: new THREE.Vector3(-1, 0, 0) },
  { sourceName: 'Palm.R', sourceChildName: 'MiddleHand.R', vrmBone: 'rightHand', tPoseDir: new THREE.Vector3(-1, 0, 0) },

  { sourceName: 'UpperLeg.L', sourceChildName: 'LowerLeg.L', vrmBone: 'leftUpperLeg', tPoseDir: new THREE.Vector3(0, -1, 0) },
  { sourceName: 'LowerLeg.L', sourceChildName: 'LowerLeg.L_end', vrmBone: 'leftLowerLeg', tPoseDir: new THREE.Vector3(0, -1, 0) },
  { sourceName: 'Foot.L', sourceChildName: 'Foot.L_end', vrmBone: 'leftFoot', tPoseDir: new THREE.Vector3(0, 0, 1) },

  { sourceName: 'UpperLeg.R', sourceChildName: 'LowerLeg.R', vrmBone: 'rightUpperLeg', tPoseDir: new THREE.Vector3(0, -1, 0) },
  { sourceName: 'LowerLeg.R', sourceChildName: 'LowerLeg.R_end', vrmBone: 'rightLowerLeg', tPoseDir: new THREE.Vector3(0, -1, 0) },
  { sourceName: 'Foot.R', sourceChildName: 'Foot.R_end', vrmBone: 'rightFoot', tPoseDir: new THREE.Vector3(0, 0, 1) },
];

export interface HumanoidAnimSource {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

export interface RetargetedVrmClips {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
  jump: THREE.AnimationClip;
  roll: THREE.AnimationClip;
  slash: THREE.AnimationClip;
  jumpSlash: THREE.AnimationClip;
}

function findBone(root: THREE.Object3D, name: string): THREE.Object3D | null {
  return (
    root.getObjectByName(name) ??
    root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) ??
    null
  );
}

/**
 * Retargets a keyframed clip from Quaternius KnightCharacter onto any VRM normalized rig
 * using world-space bind-to-T-pose alignment so limbs never twist or flip.
 */
export function retargetClipToVrm(
  sourceRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  vrm: VRM,
  fps = 30
): THREE.AnimationClip {
  // Always reset source skeleton back to true bind pose before sampling
  sourceRoot.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      sm.skeleton.pose();
    }
  });

  // Orient source root so its UpperArm.L points to +X (matching VRM +Z forward, +X left)
  sourceRoot.position.set(0, 0, 0);
  sourceRoot.rotation.set(0, 0, 0);
  sourceRoot.updateMatrixWorld(true);

  const armL = findBone(sourceRoot, 'UpperArm.L');
  const armR = findBone(sourceRoot, 'UpperArm.R');
  if (armL && armR) {
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    armL.getWorldPosition(pL);
    armR.getWorldPosition(pR);
    if (pL.x < pR.x) {
      sourceRoot.rotation.y = Math.PI;
      sourceRoot.updateMatrixWorld(true);
    }
  }

  // Record bind-pose world transforms & T-pose alignment quaternions
  const sourceBones = new Map<VRMHumanBoneName, THREE.Object3D>();
  const bindWorldQ = new Map<VRMHumanBoneName, THREE.Quaternion>();
  const tPoseAlignQ = new Map<VRMHumanBoneName, THREE.Quaternion>();

  const tmpPos = new THREE.Vector3();
  const childPos = new THREE.Vector3();
  const bindDir = new THREE.Vector3();

  for (const entry of BONE_MAP) {
    const sb = findBone(sourceRoot, entry.sourceName);
    if (!sb) continue;
    sourceBones.set(entry.vrmBone, sb);
    const bq = new THREE.Quaternion();
    sb.getWorldQuaternion(bq);
    bindWorldQ.set(entry.vrmBone, bq);

    // Compute rotation from VRM T-pose limb direction -> source bind-pose limb direction
    const align = new THREE.Quaternion();
    if (entry.sourceChildName && entry.vrmBone !== 'hips' && entry.vrmBone !== 'leftFoot' && entry.vrmBone !== 'rightFoot') {
      const child = findBone(sourceRoot, entry.sourceChildName);
      if (child) {
        sb.getWorldPosition(tmpPos);
        child.getWorldPosition(childPos);
        bindDir.subVectors(childPos, tmpPos);
        if (bindDir.lengthSq() > 1e-6) {
          bindDir.normalize();
          align.setFromUnitVectors(entry.tPoseDir, bindDir);
        }
      }
    }
    tPoseAlignQ.set(entry.vrmBone, align);
  }

  // Hip height ratio for root vertical motion scaling
  const vrmHips = vrm.humanoid.getNormalizedBoneNode('hips');
  const srcHips = sourceBones.get('hips');
  const srcHipBindWorldPos = new THREE.Vector3();
  let hipRatio = 1;
  if (srcHips && vrmHips) {
    srcHips.getWorldPosition(srcHipBindWorldPos);
    const vrmHipRestPos = new THREE.Vector3();
    vrm.scene.updateMatrixWorld(true);
    vrmHips.getWorldPosition(vrmHipRestPos);
    if (srcHipBindWorldPos.y > 0.1) {
      hipRatio = vrmHipRestPos.y / srcHipBindWorldPos.y;
    }
  }

  // Sample source clip cleanly across frames
  const duration = Math.max(0.1, sourceClip.duration);
  const numFrames = Math.max(2, Math.round(duration * fps) + 1);
  const dt = duration / (numFrames - 1);

  const mixer = new THREE.AnimationMixer(sourceRoot);
  const action = mixer.clipAction(sourceClip);
  action.play();

  const times = new Float32Array(numFrames);
  const quatBuffers = new Map<VRMHumanBoneName, Float32Array>();
  for (const entry of BONE_MAP) {
    if (sourceBones.has(entry.vrmBone) && vrm.humanoid.getNormalizedBoneNode(entry.vrmBone)) {
      quatBuffers.set(entry.vrmBone, new Float32Array(numFrames * 4));
    }
  }
  const hipPosValues = new Float32Array(numFrames * 3);
  const vrmHipBasePos = vrmHips ? vrmHips.position.clone() : new THREE.Vector3(0, 0.9, 0);

  const animQ = new THREE.Quaternion();
  const deltaWorld = new THREE.Quaternion();
  const worldOut = new Map<VRMHumanBoneName, THREE.Quaternion>();
  const localQ = new THREE.Quaternion();
  const invParent = new THREE.Quaternion();
  const animHipPos = new THREE.Vector3();

  // Parent chain in VRM normalized skeleton
  const parentOf = new Map<VRMHumanBoneName, VRMHumanBoneName | null>([
    ['hips', null],
    ['spine', 'hips'],
    ['chest', 'spine'],
    ['neck', 'chest'],
    ['head', 'neck'],
    ['leftUpperArm', 'chest'],
    ['leftLowerArm', 'leftUpperArm'],
    ['leftHand', 'leftLowerArm'],
    ['rightUpperArm', 'chest'],
    ['rightLowerArm', 'rightUpperArm'],
    ['rightHand', 'rightLowerArm'],
    ['leftUpperLeg', 'hips'],
    ['leftLowerLeg', 'leftUpperLeg'],
    ['leftFoot', 'leftLowerLeg'],
    ['rightUpperLeg', 'hips'],
    ['rightLowerLeg', 'rightUpperLeg'],
    ['rightFoot', 'rightLowerLeg'],
  ]);

  const isVrm0 = vrm.meta?.metaVersion === '0';

  for (let f = 0; f < numFrames; f++) {
    const t = f * dt;
    times[f] = t;
    mixer.setTime(Math.min(t, duration - 0.0001));
    sourceRoot.updateMatrixWorld(true);

    // 1. Compute world orientation for every mapped bone
    for (const entry of BONE_MAP) {
      const sb = sourceBones.get(entry.vrmBone);
      const bq = bindWorldQ.get(entry.vrmBone);
      const align = tPoseAlignQ.get(entry.vrmBone);
      if (!sb || !bq || !align) continue;

      sb.getWorldQuaternion(animQ);
      // deltaWorld = animQ * bindQ^-1
      deltaWorld.copy(bq).invert();
      deltaWorld.premultiply(animQ);

      // W_vrm = deltaWorld * align
      const wVrm = new THREE.Quaternion().copy(deltaWorld).multiply(align);
      worldOut.set(entry.vrmBone, wVrm);
    }

    // 2. Convert to local VRM normalized bone quaternions
    for (const [vrmBone, buf] of quatBuffers) {
      const wQ = worldOut.get(vrmBone);
      if (!wQ) continue;
      const pName = parentOf.get(vrmBone) ?? null;
      const pQ = pName ? worldOut.get(pName) : undefined;
      if (pQ) {
        invParent.copy(pQ).invert();
        localQ.copy(invParent).multiply(wQ);
      } else {
        localQ.copy(wQ);
      }
      if (isVrm0) {
        localQ.x = -localQ.x;
        localQ.z = -localQ.z;
      }
      localQ.normalize();
      localQ.toArray(buf, f * 4);
    }

    // 3. Root hip vertical bounce (keep XZ centered so player movement controls XZ)
    if (srcHips) {
      srcHips.getWorldPosition(animHipPos);
      const dy = (animHipPos.y - srcHipBindWorldPos.y) * hipRatio;
      hipPosValues[f * 3] = vrmHipBasePos.x;
      hipPosValues[f * 3 + 1] = vrmHipBasePos.y + dy;
      hipPosValues[f * 3 + 2] = vrmHipBasePos.z;
    }
  }

  action.stop();
  mixer.uncacheClip(sourceClip);

  // Restore sourceRoot back to bind transforms for subsequent retargets
  const tracks: THREE.KeyframeTrack[] = [];
  if (vrmHips) {
    const safeHip = THREE.PropertyBinding.sanitizeNodeName(vrmHips.name);
    if (vrmHips.name !== safeHip) vrmHips.name = safeHip;
    tracks.push(new THREE.VectorKeyframeTrack(`${safeHip}.position`, times, hipPosValues));
  }
  for (const [vrmBone, buf] of quatBuffers) {
    const node = vrm.humanoid.getNormalizedBoneNode(vrmBone);
    if (!node) continue;
    const safeName = THREE.PropertyBinding.sanitizeNodeName(node.name);
    if (node.name !== safeName) node.name = safeName;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${safeName}.quaternion`, times, buf));
  }

  return new THREE.AnimationClip(`vrm_${sourceClip.name}`, duration, tracks);
}

export function buildVrmClipsFromSource(
  source: HumanoidAnimSource,
  vrm: VRM
): RetargetedVrmClips {
  const findClip = (suffix: string) =>
    source.clips.find((c) => c.name.endsWith(suffix)) ?? source.clips[0];

  // Clone clean bind-pose root per retargeting batch
  return {
    idle: retargetClipToVrm(source.root, findClip('Idle_swordRight'), vrm),
    walk: retargetClipToVrm(source.root, findClip('Walking'), vrm),
    run: retargetClipToVrm(source.root, findClip('Run_swordRight'), vrm),
    jump: retargetClipToVrm(source.root, findClip('Jump'), vrm),
    roll: retargetClipToVrm(source.root, findClip('Roll_sword'), vrm),
    slash: retargetClipToVrm(source.root, findClip('Run_swordAttack'), vrm),
    jumpSlash: retargetClipToVrm(source.root, findClip('swordAttackJump'), vrm),
  };
}
