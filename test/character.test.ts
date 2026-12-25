import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  createCharacter,
  solveTwoBoneIK,
} from '../src/character.ts';
import {
  ANIMATION_CLIPS,
  ACCESSORY_IDS,
  FOOTWEAR_IDS,
  HAIR_STYLES,
  SKIN_TONES,
  defaultAppearance,
  normalizeAppearance,
} from '../src/body.ts';
import { defaultDesign, normalizeDesign } from '../src/fashion.ts';

function findByName(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((object) => {
    if (object.name === name) found = object;
  });
  return found;
}

function meshStats(root: THREE.Object3D): { meshes: number; vertices: number } {
  let meshes = 0;
  let vertices = 0;
  root.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) {
      meshes++;
      vertices += object.geometry.getAttribute('position')?.count ?? 0;
    }
  });
  return { meshes, vertices };
}

test('character engine builds a rounded skinned rig with face, hands, footwear and costume support', () => {
  const character = createCharacter(defaultAppearance('female'), { outfit: defaultDesign('dress') });
  const requiredBones = [
    'pelvis', 'spine', 'chest', 'neck', 'head',
    'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR',
    'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR',
  ];
  for (const bone of requiredBones) {
    assert.ok(findByName(character.root, bone), `missing bone ${bone}`);
  }
  const skinned = findByName(character.root, 'skinned-torso');
  assert.ok(skinned instanceof THREE.SkinnedMesh, 'torso uses a real SkinnedMesh with a skeleton');
  assert.ok(skinned.skeleton.bones.length >= 3);
  assert.ok(findByName(character.root, 'eyeL') && findByName(character.root, 'eyeR'));
  assert.ok(findByName(character.root, 'mouth'));
  assert.ok(findByName(character.root, 'hair'));
  const stats = meshStats(character.root);
  assert.ok(stats.meshes > 45, 'character includes detailed facial features, fingers, hair and clothing');
  assert.ok(stats.vertices > 4500);
  assert.ok(character.outfit && character.outfit.parts.length > 0);
  assert.equal(character.appearance.gender, 'female');

  character.setOutfit(defaultDesign('suit'));
  assert.equal(character.outfit?.design.garment, 'suit');
  character.setOutfit(null);
  assert.equal(character.outfit, null);
  character.dispose();
});

test('hair styles, skin tones, body proportions and footwear all produce distinct procedural characters', () => {
  const hairStats = new Set<string>();
  for (const hairStyle of HAIR_STYLES) {
    const appearance = normalizeAppearance({ ...defaultAppearance('female'), hairStyle });
    const character = createCharacter(appearance);
    hairStats.add(JSON.stringify(meshStats(character.root)));
    character.dispose();
  }
  assert.ok(hairStats.size >= 6, 'hairstyles should produce visually distinct geometry');

  const skinColors = new Set<string>();
  for (const tone of [0, 3, 6]) {
    const character = createCharacter(normalizeAppearance({ ...defaultAppearance('male'), skinTone: tone }));
    const colors = new Set<string>();
    character.root.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.Material && 'color' in object.material) {
        const color = (object.material as THREE.MeshStandardMaterial).color;
        if (color) colors.add(color.getHexString());
      }
    });
    assert.ok(colors.has(SKIN_TONES[tone]!.slice(1)), `skin tone ${tone} should be visible on materials`);
    skinColors.add(SKIN_TONES[tone]!);
    character.dispose();
  }
  assert.equal(skinColors.size, 3);

  const narrow = createCharacter(normalizeAppearance({
    ...defaultAppearance('female'), height: 1.6, shoulders: 0.8, bust: 0.82, waist: 0.8, hips: 0.8,
  }));
  const broad = createCharacter(normalizeAppearance({
    ...defaultAppearance('male'), height: 1.95, shoulders: 1.25, bust: 1.25, waist: 1.2, hips: 1.2,
  }));
  narrow.root.updateMatrixWorld(true);
  broad.root.updateMatrixWorld(true);
  const narrowBox = new THREE.Box3().setFromObject(narrow.root);
  const broadBox = new THREE.Box3().setFromObject(broad.root);
  assert.ok(broadBox.max.y - broadBox.min.y > narrowBox.max.y - narrowBox.min.y + 0.2);
  assert.ok(broadBox.max.x - broadBox.min.x > narrowBox.max.x - narrowBox.min.x + 0.1);
  narrow.dispose();
  broad.dispose();

  for (const footwear of FOOTWEAR_IDS) {
    const character = createCharacter(normalizeAppearance({ ...defaultAppearance('female'), footwear }));
    const leftAnkle = character.joints.ankleL;
    assert.ok(leftAnkle.children.length > 0, `footwear ${footwear} should be attached to the ankle`);
    assert.ok(meshStats(character.root).meshes > 25);
    character.dispose();
  }
});

test('accessories toggle real 3D props and expressions animate face controls', () => {
  const character = createCharacter(defaultAppearance('female'));
  for (const accessory of ACCESSORY_IDS) {
    if (accessory === 'none') continue;
    character.setAccessory(accessory);
    assert.equal(character.appearance.accessory, accessory);
    const group = findByName(character.root, `accessory-${accessory}`);
    assert.ok(group, `accessory ${accessory} should exist`);
    assert.equal(group.visible, true, `accessory ${accessory} should be visible`);
  }
  character.setAccessory('hat');
  assert.equal(findByName(character.root, 'accessory-hat')?.visible, true);
  assert.equal(findByName(character.root, 'accessory-sunglasses')?.visible, false);

  const mouth = findByName(character.root, 'mouth');
  const eye = findByName(character.root, 'eyeL');
  assert.ok(mouth && eye);
  character.setExpression('neutral');
  for (let i = 0; i < 20; i++) character.update(0.05);
  const neutralMouthY = mouth.scale.y;
  const neutralEyeY = eye.scale.y;
  character.setExpression('surprised');
  for (let i = 0; i < 20; i++) character.update(0.05);
  assert.ok(mouth.scale.y > neutralMouthY * 1.15, 'surprised expression opens the mouth');
  assert.ok(eye.scale.y > neutralEyeY * 1.05, 'surprised expression widens the eyes');
  character.setExpression('serious');
  for (let i = 0; i < 20; i++) character.update(0.05);
  assert.ok(mouth.scale.y < neutralMouthY, 'serious expression compresses the mouth');
  character.dispose();
});

test('all ten animation clips drive the rig and crossfade without breaking', () => {
  const character = createCharacter(defaultAppearance('female'));
  const uniquePoses = new Set<string>();
  for (const clip of ANIMATION_CLIPS) {
    character.setClip(clip, 0);
    character.update(0.05);
    character.update(0.2);
    const sample = [
      character.joints.hipL.quaternion.toArray().map((value) => value.toFixed(3)).join(','),
      character.joints.shoulderR.quaternion.toArray().map((value) => value.toFixed(3)).join(','),
      character.joints.head.quaternion.toArray().map((value) => value.toFixed(3)).join(','),
      character.root.getObjectByName('bodyOffset')?.position.toArray().map((value) => value.toFixed(3)).join(','),
    ].join('|');
    uniquePoses.add(sample);
  }
  assert.ok(uniquePoses.size >= 8, 'clips should produce distinct full-body poses');
  character.setClip('walk', 0);
  character.update(0.02);
  const first = character.joints.hipL.quaternion.clone();
  for (let i = 0; i < 8; i++) character.update(0.05);
  assert.ok(first.angleTo(character.joints.hipL.quaternion) > 0.05, 'walking animation moves the legs');
  character.setClip('run', 0.1);
  character.update(0.05);
  character.setClip('pose', 0.2);
  for (let i = 0; i < 6; i++) character.update(0.05);
  assert.equal(character.clip, 'pose');
  character.dispose();
});

test('two-bone IK reaches valid targets, clamps unreachable ones and drives pose clips', () => {
  const shoulder = new THREE.Vector3(0, 1.4, 0);
  const target = new THREE.Vector3(0.25, 1.05, 0.3);
  const pole = new THREE.Vector3(1, 0, 0);
  const l1 = 0.3;
  const l2 = 0.27;
  const reachable = solveTwoBoneIK(shoulder, target, pole, l1, l2);
  assert.equal(reachable.reachable, true);
  assert.ok(Math.abs(reachable.elbow.distanceTo(shoulder) - l1) < 1e-4);
  assert.ok(Math.abs(reachable.wrist.distanceTo(reachable.elbow) - l2) < 1e-4);
  assert.ok(reachable.wrist.distanceTo(target) < 1e-4);

  const far = solveTwoBoneIK(shoulder, new THREE.Vector3(5, 1.4, 0), pole, l1, l2);
  assert.equal(far.reachable, false);
  assert.ok(Math.abs(far.wrist.distanceTo(shoulder) - (l1 + l2 - 0.002)) < 1e-4);

  const character = createCharacter(defaultAppearance('female'));
  character.setClip('pose', 0);
  character.update(0.05);
  character.update(0.05);
  character.root.updateMatrixWorld(true);
  const frame = character.frame;
  const hipTargetBase = new THREE.Vector3(frame.hipHalfX * 0.82, frame.waistY + 0.015, frame.hipZ * 0.45);
  const hipTargetWorld = character.root.localToWorld(hipTargetBase.clone());
  const wristWorld = character.joints.wristR.getWorldPosition(new THREE.Vector3());
  assert.ok(wristWorld.distanceTo(hipTargetWorld) < 0.06, 'pose clip puts the right hand on the hip with IK');

  character.setClip('examine', 0);
  for (let i = 0; i < 6; i++) character.update(0.04);
  character.root.updateMatrixWorld(true);
  const examineTarget = character.root.localToWorld(new THREE.Vector3(0.092, frame.chestY + 0.035, frame.chestZ + 0.225));
  const examineWrist = character.joints.wristR.getWorldPosition(new THREE.Vector3());
  assert.ok(examineWrist.distanceTo(examineTarget) < 0.06, 'examine clip raises the hands to the garment using IK');
  character.dispose();
});
