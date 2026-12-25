import * as THREE from 'three';
import {
  ANIMATION_LABELS,
  ACCESSORY_IDS,
  EYE_COLORS,
  FOOTWEAR_IDS,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  appearanceSignature,
  bodyFrame,
  defaultAppearance,
  normalizeAppearance,
  seededAppearance,
  type AccessoryId,
  type AnchorId,
  type AnimationClipId,
  type BodyFrame,
  type CharacterAppearance,
  type ExpressionId,
  type FootwearId,
  type Gender,
  type HairStyleId,
} from './body.ts';
import { normalizeDesign, type GarmentDesign } from './fashion.ts';
import { attachGarmentParts, buildGarment, detachGarment, type BuiltGarment } from './garments.ts';
import { hardwareMaterial, hexMix, torsoRadiusAt } from './garments-core.ts';
import {
  ellipsePoints,
  extrudePolygon,
  limbGeometry,
  loftGeometry,
  pointOnSegment,
  polylineGeometry,
  ribbonGeometry,
  transformGeometry,
  type LoftRing,
} from './garment-geometry.ts';

export interface CharacterOptions {
  lod?: 'high' | 'low';
  outfit?: GarmentDesign | null;
  clip?: AnimationClipId;
  expression?: ExpressionId;
}

const BASE_LAYER_GARMENTS = new Set([
  't-shirt', 'polo-shirt', 'formal-shirt', 'hoodie', 'jacket', 'blazer', 'coat', 'kurta',
]);

export interface CharacterInstance {
  readonly root: THREE.Group;
  readonly rig: THREE.Group;
  readonly joints: Record<AnchorId, THREE.Bone | THREE.Group>;
  readonly appearance: CharacterAppearance;
  readonly frame: BodyFrame;
  readonly mixer: THREE.AnimationMixer;
  readonly clip: AnimationClipId;
  readonly lod: 'high' | 'low';
  setClip(clip: AnimationClipId, blend?: number): void;
  setExpression(expression: ExpressionId): void;
  setOutfit(design: GarmentDesign | null): void;
  setAccessory(accessory: AccessoryId): void;
  setAppearance(appearance: CharacterAppearance): void;
  reach(side: 'L' | 'R', target: THREE.Vector3 | null, pole?: THREE.Vector3 | null): void;
  update(delta: number): void;
  dispose(): void;
  readonly outfit: BuiltGarment | null;
}

export function solveTwoBoneIK(
  shoulder: THREE.Vector3,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  length1: number,
  length2: number,
): { elbow: THREE.Vector3; wrist: THREE.Vector3; reachable: boolean } {
  const toTarget = target.clone().sub(shoulder);
  const rawDistance = toTarget.length();
  const minReach = Math.abs(length1 - length2) + 0.002;
  const maxReach = length1 + length2 - 0.002;
  const distance = Math.max(minReach, Math.min(maxReach, rawDistance));
  const direction = toTarget.lengthSq() > 1e-8 ? toTarget.clone().normalize() : new THREE.Vector3(0, -1, 0);
  const wrist = shoulder.clone().addScaledVector(direction, distance);
  const poleVector = pole.clone().sub(shoulder);
  poleVector.addScaledVector(direction, -poleVector.dot(direction));
  if (poleVector.lengthSq() < 1e-6) {
    poleVector.set(0, 0, -1).addScaledVector(direction, -new THREE.Vector3(0, 0, -1).dot(direction));
  }
  if (poleVector.lengthSq() < 1e-6) poleVector.set(1, 0, 0);
  poleVector.normalize();
  const cosAngle = (length1 * length1 + distance * distance - length2 * length2) / (2 * length1 * distance);
  const clampedCos = Math.max(-1, Math.min(1, cosAngle));
  const along = length1 * clampedCos;
  const height = Math.sqrt(Math.max(0, length1 * length1 - along * along));
  const elbow = shoulder.clone().addScaledVector(direction, along).addScaledVector(poleVector, height);
  return { elbow, wrist, reachable: rawDistance <= maxReach + 1e-4 && rawDistance >= minReach - 1e-4 };
}

function makeMaterial(color: string, roughness: number, metalness = 0, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...extra });
}

type ClipSet = Map<AnimationClipId, THREE.AnimationClip>;
const clipCache = new Map<string, ClipSet>();

function quatFromEuler(x: number, y: number, z: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  return [q.x, q.y, q.z, q.w];
}

function rotationTrack(
  joint: string,
  duration: number,
  count: number,
  compute: (phase: number) => [number, number, number],
): THREE.QuaternionKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    times.push(phase * duration);
    const [x, y, z] = compute(phase);
    values.push(...quatFromEuler(x, y, z));
  }
  return new THREE.QuaternionKeyframeTrack(`${joint}.quaternion`, times, values);
}

function scalarTrack(
  joint: string,
  property: 'position[x]' | 'position[y]' | 'position[z]',
  duration: number,
  count: number,
  compute: (phase: number) => number,
): THREE.NumberKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    times.push(phase * duration);
    values.push(compute(phase));
  }
  return new THREE.NumberKeyframeTrack(`${joint}.${property}`, times, values);
}

function constantRotationTrack(joint: string, duration: number, euler: [number, number, number]): THREE.QuaternionKeyframeTrack {
  return new THREE.QuaternionKeyframeTrack(
    `${joint}.quaternion`,
    [0, duration],
    [...quatFromEuler(...euler), ...quatFromEuler(...euler)],
  );
}

function buildClips(frame: BodyFrame): ClipSet {
  const sin = (p: number, offset = 0): number => Math.sin(p * Math.PI * 2 + offset);
  const cos = (p: number, offset = 0): number => Math.cos(p * Math.PI * 2 + offset);
  const clips: ClipSet = new Map();

  // Idle breathing
  clips.set('idle', new THREE.AnimationClip('idle', 4.2, [
    rotationTrack('chest', 4.2, 8, (p) => [0.018 * sin(p), 0, 0]),
    rotationTrack('spine', 4.2, 8, (p) => [-0.01 * sin(p), 0.012 * sin(p, 0.7), 0]),
    rotationTrack('head', 4.2, 8, (p) => [-0.008 * sin(p), 0.055 * sin(p, 0.4), 0.012 * sin(p, 1.1)]),
    rotationTrack('shoulderL', 4.2, 8, (p) => [0.04, 0, -0.07 - 0.018 * sin(p)]),
    rotationTrack('shoulderR', 4.2, 8, (p) => [0.04, 0, 0.07 + 0.018 * sin(p)]),
    rotationTrack('elbowL', 4.2, 8, (p) => [-0.14 - 0.03 * sin(p), 0, -0.02]),
    rotationTrack('elbowR', 4.2, 8, (p) => [-0.14 - 0.03 * sin(p), 0, 0.02]),
    rotationTrack('hipL', 4.2, 8, (p) => [0, 0, 0.025 + 0.01 * sin(p)]),
    rotationTrack('hipR', 4.2, 8, (p) => [0, 0, -0.025 - 0.01 * sin(p)]),
    scalarTrack('bodyOffset', 'position[y]', 4.2, 8, (p) => 0.003 * sin(p)),
  ]));

  // Walk
  const walkDuration = 1.05;
  clips.set('walk', new THREE.AnimationClip('walk', walkDuration, [
    rotationTrack('hipL', walkDuration, 10, (p) => [-0.46 * sin(p), 0, 0.02]),
    rotationTrack('hipR', walkDuration, 10, (p) => [0.46 * sin(p), 0, -0.02]),
    rotationTrack('kneeL', walkDuration, 10, (p) => [0.08 + 0.78 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', walkDuration, 10, (p) => [0.08 + 0.78 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('ankleL', walkDuration, 10, (p) => [-0.12 * sin(p, 0.6), 0, 0]),
    rotationTrack('ankleR', walkDuration, 10, (p) => [0.12 * sin(p, 0.6), 0, 0]),
    rotationTrack('shoulderL', walkDuration, 10, (p) => [0.34 * sin(p), 0, -0.09]),
    rotationTrack('shoulderR', walkDuration, 10, (p) => [-0.34 * sin(p), 0, 0.09]),
    rotationTrack('elbowL', walkDuration, 10, (p) => [-0.22 - 0.18 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('elbowR', walkDuration, 10, (p) => [-0.22 - 0.18 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('pelvis', walkDuration, 10, (p) => [0, 0.055 * sin(p), 0.025 * sin(p, 0.5)]),
    rotationTrack('chest', walkDuration, 10, (p) => [0.025, -0.07 * sin(p), -0.015 * sin(p, 0.5)]),
    rotationTrack('head', walkDuration, 10, (p) => [-0.02, 0.05 * sin(p), 0]),
    scalarTrack('bodyOffset', 'position[y]', walkDuration, 10, (p) => 0.015 * Math.abs(sin(p, 0.4))),
  ]));

  // Run
  const runDuration = 0.72;
  clips.set('run', new THREE.AnimationClip('run', runDuration, [
    rotationTrack('hipL', runDuration, 12, (p) => [-0.86 * sin(p), 0, 0.025]),
    rotationTrack('hipR', runDuration, 12, (p) => [0.86 * sin(p), 0, -0.025]),
    rotationTrack('kneeL', runDuration, 12, (p) => [0.16 + 1.15 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', runDuration, 12, (p) => [0.16 + 1.15 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('shoulderL', runDuration, 12, (p) => [0.72 * sin(p), 0, -0.15]),
    rotationTrack('shoulderR', runDuration, 12, (p) => [-0.72 * sin(p), 0, 0.15]),
    rotationTrack('elbowL', runDuration, 12, (p) => [-1.15 - 0.2 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('elbowR', runDuration, 12, (p) => [-1.15 - 0.2 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('spine', runDuration, 12, (p) => [0.02, 0.02 * sin(p), 0]),
    rotationTrack('chest', runDuration, 12, (p) => [0.03, -0.04 * sin(p), 0]),
    rotationTrack('head', runDuration, 12, (p) => [-0.06, 0.04 * sin(p), 0]),
    rotationTrack('pelvis', runDuration, 12, (p) => [0, 0.08 * sin(p), 0.03 * sin(p, 0.5)]),
    scalarTrack('bodyOffset', 'position[y]', runDuration, 24, (p) => 0.032 * Math.abs(sin(p, 0.4)) + 0.012),
  ]));

  // Sitting
  const sitDuration = 4.6;
  const sitBase = frame.hipJointY - 0.47;
  clips.set('sit', new THREE.AnimationClip('sit', sitDuration, [
    rotationTrack('hipL', sitDuration, 8, (p) => [-1.42 + 0.008 * sin(p), 0.06, -0.045]),
    rotationTrack('hipR', sitDuration, 8, (p) => [-1.42 + 0.008 * sin(p), -0.06, 0.045]),
    rotationTrack('kneeL', sitDuration, 8, () => [1.38, 0, 0]),
    rotationTrack('kneeR', sitDuration, 8, () => [1.38, 0, 0]),
    rotationTrack('ankleL', sitDuration, 8, () => [-0.05, 0, 0]),
    rotationTrack('ankleR', sitDuration, 8, () => [-0.05, 0, 0]),
    rotationTrack('spine', sitDuration, 8, (p) => [0.015, 0, 0.006 * sin(p)]),
    rotationTrack('chest', sitDuration, 8, (p) => [0.015 + 0.01 * sin(p), 0, 0]),
    rotationTrack('shoulderL', sitDuration, 8, () => [-0.12, 0, -0.14]),
    rotationTrack('shoulderR', sitDuration, 8, () => [-0.12, 0, 0.14]),
    rotationTrack('elbowL', sitDuration, 8, () => [-0.58, 0, 0.04]),
    rotationTrack('elbowR', sitDuration, 8, () => [-0.58, 0, -0.04]),
    rotationTrack('head', sitDuration, 8, (p) => [-0.03 + 0.01 * sin(p), 0.05 * sin(p, 0.6), 0]),
    constantRotationTrack('bodyOffset', sitDuration / 2, [0, 0, 0]),
    scalarTrack('bodyOffset', 'position[y]', sitDuration, 4, () => sitBase),
  ]));

  // Turning
  const turnDuration = 2.4;
  clips.set('turn', new THREE.AnimationClip('turn', turnDuration, [
    new THREE.QuaternionKeyframeTrack('bodyOffset.quaternion', [0, 0.6, 1.2, 1.8, 2.4], [
      ...quatFromEuler(0, 0, 0), ...quatFromEuler(0, Math.PI * 0.25, 0),
      ...quatFromEuler(0, Math.PI * 0.5, 0), ...quatFromEuler(0, Math.PI * 0.25, 0),
      ...quatFromEuler(0, 0, 0),
    ]),
    rotationTrack('hipL', turnDuration, 12, (p) => [-0.12 * Math.abs(sin(p * 2)), 0, 0.02]),
    rotationTrack('hipR', turnDuration, 12, (p) => [0.12 * Math.abs(sin(p * 2)), 0, -0.02]),
    rotationTrack('kneeL', turnDuration, 12, (p) => [0.16 * Math.abs(sin(p * 2)), 0, 0]),
    rotationTrack('kneeR', turnDuration, 12, (p) => [0.16 * Math.abs(sin(p * 2)), 0, 0]),
    rotationTrack('chest', turnDuration, 12, (p) => [0, 0.16 * sin(p * 0.5), 0]),
    rotationTrack('shoulderL', turnDuration, 12, (p) => [0.12 * sin(p * 2), 0, -0.1]),
    rotationTrack('shoulderR', turnDuration, 12, (p) => [-0.12 * sin(p * 2), 0, 0.1]),
    rotationTrack('head', turnDuration, 12, (p) => [0, 0.18 * sin(p * 0.5), 0]),
  ]));

  // Shopping
  const shopDuration = 3.4;
  clips.set('shop', new THREE.AnimationClip('shop', shopDuration, [
    rotationTrack('hipL', shopDuration, 10, (p) => [-0.1 * sin(p), 0, 0.02]),
    rotationTrack('hipR', shopDuration, 10, (p) => [0.1 * sin(p), 0, -0.02]),
    rotationTrack('kneeL', shopDuration, 10, (p) => [0.12 + 0.1 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', shopDuration, 10, (p) => [0.12 + 0.1 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('pelvis', shopDuration, 10, () => [0, 0.12, 0]),
    rotationTrack('chest', shopDuration, 10, (p) => [0.025, -0.085 + 0.03 * sin(p), 0.01 * sin(p)]),
    rotationTrack('spine', shopDuration, 10, (p) => [0.01, -0.04, 0.006 * sin(p, 0.5)]),
    rotationTrack('head', shopDuration, 10, (p) => [0.1, -0.26 + 0.08 * sin(p), 0.04]),
    rotationTrack('shoulderL', shopDuration, 10, (p) => [0.08, 0, -0.2 - 0.02 * sin(p)]),
    rotationTrack('elbowL', shopDuration, 10, (p) => [-0.38 - 0.04 * sin(p), 0, 0]),
    scalarTrack('bodyOffset', 'position[x]', shopDuration, 10, (p) => 0.018 * sin(p)),
  ]));

  // Holding shopping bags
  const bagsDuration = 1.2;
  clips.set('holdBags', new THREE.AnimationClip('holdBags', bagsDuration, [
    rotationTrack('hipL', bagsDuration, 10, (p) => [-0.32 * sin(p), 0, 0.02]),
    rotationTrack('hipR', bagsDuration, 10, (p) => [0.32 * sin(p), 0, -0.02]),
    rotationTrack('kneeL', bagsDuration, 10, (p) => [0.08 + 0.5 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', bagsDuration, 10, (p) => [0.08 + 0.5 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('shoulderL', bagsDuration, 10, (p) => [0.06 + 0.08 * sin(p), 0, -0.2]),
    rotationTrack('shoulderR', bagsDuration, 10, (p) => [0.06 - 0.08 * sin(p), 0, 0.2]),
    rotationTrack('elbowL', bagsDuration, 10, (p) => [-0.34 - 0.04 * sin(p), 0, 0]),
    rotationTrack('elbowR', bagsDuration, 10, (p) => [-0.34 - 0.04 * sin(p), 0, 0]),
    rotationTrack('chest', bagsDuration, 10, (p) => [0.015, -0.02 * sin(p), 0]),
    rotationTrack('head', bagsDuration, 10, (p) => [-0.01, 0.05 * sin(p), 0]),
    scalarTrack('bodyOffset', 'position[y]', bagsDuration, 10, (p) => 0.011 * Math.abs(sin(p, 0.4))),
  ]));

  // Examining clothes (IK applied after mixer)
  const examineDuration = 3.2;
  clips.set('examine', new THREE.AnimationClip('examine', examineDuration, [
    rotationTrack('spine', examineDuration, 8, (p) => [0.01, 0, 0.005 * sin(p)]),
    rotationTrack('chest', examineDuration, 8, (p) => [0.02, 0.015 * sin(p), 0]),
    rotationTrack('head', examineDuration, 8, (p) => [0.2 + 0.02 * sin(p), 0.08 * sin(p, 0.5), 0.02]),
    rotationTrack('hipL', examineDuration, 8, (p) => [0, 0, 0.025 + 0.005 * sin(p)]),
    rotationTrack('hipR', examineDuration, 8, (p) => [0, 0, -0.025 - 0.005 * sin(p)]),
    rotationTrack('kneeL', examineDuration, 8, () => [0.05, 0, 0]),
    rotationTrack('kneeR', examineDuration, 8, () => [0.05, 0, 0]),
    rotationTrack('shoulderL', examineDuration, 8, () => [-0.35, 0, -0.1]),
    rotationTrack('shoulderR', examineDuration, 8, () => [-0.35, 0, 0.1]),
    scalarTrack('bodyOffset', 'position[y]', examineDuration, 8, (p) => 0.002 * sin(p)),
  ]));

  // Fashion pose (right hand on hip via IK)
  const poseDuration = 4.6;
  clips.set('pose', new THREE.AnimationClip('pose', poseDuration, [
    rotationTrack('pelvis', poseDuration, 8, (p) => [0, -0.035, 0.05 + 0.006 * sin(p)]),
    rotationTrack('spine', poseDuration, 8, (p) => [0.005, 0.012, -0.032]),
    rotationTrack('chest', poseDuration, 8, (p) => [0.006 + 0.01 * sin(p), 0.03, -0.018]),
    rotationTrack('head', poseDuration, 8, (p) => [-0.06 + 0.01 * sin(p), 0.14 + 0.03 * sin(p, 0.4), 0.06]),
    rotationTrack('hipL', poseDuration, 8, () => [-0.04, 0, 0.055]),
    rotationTrack('hipR', poseDuration, 8, (p) => [-0.2 + 0.01 * sin(p), -0.08, -0.03]),
    rotationTrack('kneeL', poseDuration, 8, () => [0.06, 0, 0]),
    rotationTrack('kneeR', poseDuration, 8, () => [0.26, 0, 0]),
    rotationTrack('ankleR', poseDuration, 8, () => [-0.18, 0, 0]),
    rotationTrack('shoulderL', poseDuration, 8, (p) => [-0.04 + 0.02 * sin(p), 0, -0.24 - 0.02 * sin(p)]),
    rotationTrack('elbowL', poseDuration, 8, (p) => [-0.32 + 0.03 * sin(p), 0, -0.06]),
    scalarTrack('bodyOffset', 'position[x]', poseDuration, 8, (p) => 0.025 + 0.003 * sin(p)),
    scalarTrack('bodyOffset', 'position[y]', poseDuration, 8, (p) => 0.002 * sin(p)),
  ]));

  // Runway walk
  const runwayDuration = 1.18;
  clips.set('runway', new THREE.AnimationClip('runway', runwayDuration, [
    rotationTrack('hipL', runwayDuration, 12, (p) => [-0.62 * sin(p), 0, 0.015]),
    rotationTrack('hipR', runwayDuration, 12, (p) => [0.62 * sin(p), 0, -0.015]),
    rotationTrack('kneeL', runwayDuration, 12, (p) => [0.08 + 0.82 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', runwayDuration, 12, (p) => [0.08 + 0.82 * Math.max(0, sin(p)), 0, 0]),
    rotationTrack('ankleL', runwayDuration, 12, (p) => [-0.16 * sin(p), 0, 0]),
    rotationTrack('ankleR', runwayDuration, 12, (p) => [0.16 * sin(p), 0, 0]),
    rotationTrack('pelvis', runwayDuration, 12, (p) => [0, 0.1 * sin(p), 0.035 * sin(p, 0.5)]),
    rotationTrack('chest', runwayDuration, 12, (p) => [-0.025, -0.09 * sin(p), -0.02 * sin(p, 0.5)]),
    rotationTrack('head', runwayDuration, 12, (p) => [-0.05, 0.04 * sin(p), 0.015]),
    rotationTrack('shoulderL', runwayDuration, 12, (p) => [0.46 * sin(p), 0, -0.12]),
    rotationTrack('shoulderR', runwayDuration, 12, (p) => [-0.46 * sin(p), 0, 0.12]),
    rotationTrack('elbowL', runwayDuration, 12, (p) => [-0.28 - 0.12 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('elbowR', runwayDuration, 12, (p) => [-0.28 - 0.12 * Math.max(0, sin(p)), 0, 0]),
    scalarTrack('bodyOffset', 'position[x]', runwayDuration, 12, (p) => 0.014 * sin(p)),
    scalarTrack('bodyOffset', 'position[y]', runwayDuration, 12, (p) => 0.018 * Math.abs(sin(p, 0.4))),
  ]));

  for (const clip of clips.values()) {
    clip.optimize();
  }
  return clips;
}

function getClips(frame: BodyFrame): ClipSet {
  const key = `${Math.round(frame.hipJointY * 100)}:${Math.round(frame.chestY * 100)}`;
  const cached = clipCache.get(key);
  if (cached) return cached;
  const clips = buildClips(frame);
  clipCache.set(key, clips);
  return clips;
}

interface ExpressionParams {
  browRaise: number;
  browStern: number;
  eyeOpen: number;
  mouthW: number;
  mouthH: number;
  mouthLift: number;
  mouthTilt: number;
}

const EXPRESSIONS: Record<ExpressionId, ExpressionParams> = {
  neutral: { browRaise: 0, browStern: 0.02, eyeOpen: 1, mouthW: 1, mouthH: 0.86, mouthLift: 0, mouthTilt: 0 },
  smile: { browRaise: 0.003, browStern: -0.015, eyeOpen: 0.86, mouthW: 1.18, mouthH: 0.96, mouthLift: 0.006, mouthTilt: 0 },
  confident: { browRaise: 0.002, browStern: 0.05, eyeOpen: 0.84, mouthW: 1.04, mouthH: 0.86, mouthLift: 0.002, mouthTilt: 0.07 },
  surprised: { browRaise: 0.016, browStern: -0.04, eyeOpen: 1.2, mouthW: 0.72, mouthH: 1.42, mouthLift: -0.002, mouthTilt: 0 },
  serious: { browRaise: -0.004, browStern: 0.17, eyeOpen: 0.8, mouthW: 0.94, mouthH: 0.72, mouthLift: -0.002, mouthTilt: 0 },
};

export function createCharacter(
  appearanceInput: Partial<CharacterAppearance> | CharacterAppearance = defaultAppearance(),
  options: CharacterOptions = {},
): CharacterInstance {
  const appearance = normalizeAppearance(appearanceInput);
  const frame = bodyFrame(appearance);
  const lod = options.lod ?? 'high';
  const seg = lod === 'high' ? 28 : 16;
  const smallSeg = lod === 'high' ? 18 : 10;
  const root = new THREE.Group();
  root.name = 'character-root';
  root.scale.setScalar(frame.rootScale);
  const rig = new THREE.Group();
  rig.name = 'bodyOffset';
  root.add(rig);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const disposeCallbacks: Array<() => void> = [];

  function ownGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    ownedGeometries.push(geometry);
    return geometry;
  }

  function ownMaterial<T extends THREE.Material>(material: T): T {
    ownedMaterials.push(material);
    return material;
  }

  function addBone(name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  }

  const pelvis = addBone('pelvis', rig, 0, frame.pelvisY, 0);
  const spine = addBone('spine', pelvis, 0, frame.waistY - frame.pelvisY, 0);
  const chest = addBone('chest', spine, 0, frame.chestY - frame.waistY, 0);
  const neck = addBone('neck', chest, 0, frame.neckY - frame.chestY, 0);
  const head = addBone('head', neck, 0, frame.headY - frame.neckY, 0);

  const joints: Record<AnchorId, THREE.Bone | THREE.Group> = {
    root: rig, pelvis, spine, chest, neck, head,
  } as Record<AnchorId, THREE.Bone | THREE.Group>;

  for (const side of ['L', 'R'] as const) {
    const shoulderPoint = frame.anchor[`shoulder${side}`];
    const elbowPoint = frame.anchor[`elbow${side}`];
    const wristPoint = frame.anchor[`wrist${side}`];
    const shoulder = addBone(
      `shoulder${side}`, chest,
      shoulderPoint.x, shoulderPoint.y - frame.chestY, shoulderPoint.z,
    );
    const elbow = addBone(
      `elbow${side}`, shoulder,
      elbowPoint.x - shoulderPoint.x, elbowPoint.y - shoulderPoint.y, elbowPoint.z - shoulderPoint.z,
    );
    const wrist = addBone(
      `wrist${side}`, elbow,
      wristPoint.x - elbowPoint.x, wristPoint.y - elbowPoint.y, wristPoint.z - elbowPoint.z,
    );
    joints[`shoulder${side}`] = shoulder;
    joints[`elbow${side}`] = elbow;
    joints[`wrist${side}`] = wrist;

    const hipPoint = frame.anchor[`hip${side}`];
    const kneePoint = frame.anchor[`knee${side}`];
    const anklePoint = frame.anchor[`ankle${side}`];
    const hip = addBone(
      `hip${side}`, pelvis,
      hipPoint.x, hipPoint.y - frame.pelvisY, hipPoint.z,
    );
    const knee = addBone(
      `knee${side}`, hip,
      kneePoint.x - hipPoint.x, kneePoint.y - hipPoint.y, kneePoint.z - hipPoint.z,
    );
    const ankle = addBone(
      `ankle${side}`, knee,
      anklePoint.x - kneePoint.x, anklePoint.y - kneePoint.y, anklePoint.z - kneePoint.z,
    );
    joints[`hip${side}`] = hip;
    joints[`knee${side}`] = knee;
    joints[`ankle${side}`] = ankle;
  }

  // Materials
  const skinColor = SKIN_TONES[appearance.skinTone] ?? SKIN_TONES[2]!;
  const skinMaterial = ownMaterial(makeMaterial(skinColor, 0.5, 0, {
    sheen: 0.24,
    sheenColor: new THREE.Color(hexMix(skinColor, '#ffe2d2', 0.35)),
    sheenRoughness: 0.8,
    clearcoat: 0.04,
    clearcoatRoughness: 0.6,
  }));
  const skinShadeMaterial = ownMaterial(makeMaterial(hexMix(skinColor, '#5e2f24', 0.28), 0.58));
  const hairMaterial = ownMaterial(makeMaterial(appearance.hairColor, 0.34, 0.02, {
    sheen: 0.5,
    sheenColor: new THREE.Color(hexMix(appearance.hairColor, '#d9b88e', 0.32)),
    sheenRoughness: 0.55,
    clearcoat: 0.16,
    clearcoatRoughness: 0.48,
    side: THREE.DoubleSide,
  }));
  const browMaterial = ownMaterial(makeMaterial(hexMix(appearance.hairColor, '#120d0a', 0.3), 0.62));
  const lashMaterial = ownMaterial(makeMaterial(hexMix(appearance.hairColor, '#080605', 0.35), 0.55));
  const eyeWhiteMaterial = ownMaterial(makeMaterial('#f4f1ec', 0.16, 0, { clearcoat: 0.5, clearcoatRoughness: 0.16 }));
  const irisMaterial = ownMaterial(makeMaterial(appearance.eyeColor, 0.18, 0, { clearcoat: 0.55, clearcoatRoughness: 0.12 }));
  const pupilMaterial = ownMaterial(makeMaterial('#0d0c0c', 0.14, 0, { clearcoat: 0.45, clearcoatRoughness: 0.15 }));
  const lipColor = hexMix(skinColor, appearance.gender === 'female' ? '#9d3f4c' : '#85514c', appearance.gender === 'female' ? 0.48 : 0.26);
  const lipMaterial = ownMaterial(makeMaterial(lipColor, 0.4, 0, { sheen: 0.32, sheenColor: new THREE.Color('#ffd6d2'), clearcoat: 0.16, clearcoatRoughness: 0.4 }));
  const nailMaterial = ownMaterial(makeMaterial(hexMix(skinColor, '#fff3ea', 0.25), 0.34, 0, { clearcoat: 0.35 }));

  const shoeMain = ownMaterial(makeMaterial(
    appearance.footwear === 'heels' ? '#3a2d2a' : appearance.footwear === 'boots' ? '#4a3529' : appearance.footwear === 'loafers' ? '#4b3a30' : '#ece5d8',
    0.46,
    appearance.footwear === 'heels' ? 0.08 : 0.02,
    { sheen: 0.2, clearcoat: appearance.footwear === 'heels' || appearance.footwear === 'loafers' ? 0.32 : 0.06 },
  ));
  const shoeAccent = ownMaterial(makeMaterial(
    appearance.footwear === 'sneakers' ? '#586b61' : appearance.footwear === 'sandals' ? '#9b6a4d' : '#2d2927',
    0.5,
  ));

  function addMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(ownGeometry(geometry), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function addCurve(parent: THREE.Object3D, points: THREE.Vector3[], radius: number, material: THREE.Material, closed = false): THREE.Mesh {
    return addMesh(parent, polylineGeometry(points, radius, closed), material);
  }

  // ------------------------- Skinned torso -------------------------
  const torsoLevels = [
    frame.hipJointY - 0.045,
    frame.pelvisY,
    frame.pelvisY + 0.06,
    frame.waistY - 0.03,
    frame.waistY + 0.045,
    frame.chestY - 0.055,
    frame.chestY + 0.045,
    frame.shoulderY - 0.06,
    frame.shoulderY - 0.015,
    frame.shoulderY + 0.03,
  ].filter((y, index, array) => index === 0 || y - array[index - 1]! > 0.02);
  const torsoRings: LoftRing[] = torsoLevels.map((y) => {
    if (y >= frame.shoulderY + 0.02) return { y, rx: 0.056, rz: 0.053 };
    const radius = torsoRadiusAt(frame, y, -0.009, 0);
    return { y, rx: radius.rx, rz: radius.rz };
  });
  const torsoGeometry = ownGeometry(loftGeometry(torsoRings, { segments: seg }));
  {
    const position = torsoGeometry.getAttribute('position');
    const skinIndices: number[] = [];
    const skinWeights: number[] = [];
    const smooth = (value: number, min: number, max: number): number => {
      const t = Math.max(0, Math.min(1, (value - min) / Math.max(1e-4, max - min)));
      return t * t * (3 - 2 * t);
    };
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const toSpine = smooth(y, frame.pelvisY + 0.02, frame.waistY + 0.055);
      const toChest = smooth(y, frame.chestY - 0.09, frame.chestY + 0.05);
      const weights = [
        (1 - toSpine),
        toSpine * (1 - toChest),
        toSpine * toChest,
      ];
      const total = weights[0]! + weights[1]! + weights[2]! || 1;
      const normalized = weights.map((weight) => weight / total);
      let first = 0;
      let second = 1;
      if (normalized[1]! > normalized[first]!) { first = 1; second = 0; }
      if (normalized[2]! > normalized[first]!) { second = first; first = 2; }
      if (normalized[second]! > normalized[first]!) { const swap = first; first = second; second = swap; }
      skinIndices.push(first, second, 0, 0);
      skinWeights.push(normalized[first]!, normalized[second]!, 0, 0);
    }
    torsoGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    torsoGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  }
  const torsoBones = [pelvis, spine, chest];
  const torsoMesh = new THREE.SkinnedMesh(torsoGeometry, skinMaterial);
  torsoMesh.name = 'skinned-torso';
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoMesh.frustumCulled = false;
  rig.add(torsoMesh);
  root.updateMatrixWorld(true);
  const torsoBoneList: THREE.Bone[] = torsoBones;
  const torsoBindMatrix = torsoMesh.matrixWorld.clone();
  torsoMesh.bind(new THREE.Skeleton(torsoBoneList), torsoBindMatrix);

  // Rounded hip volume under the skinned torso
  {
    const hipGeometry = ownGeometry(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)));
    const hipMesh = addMesh(pelvis, hipGeometry, skinMaterial, 0, -0.03, 0);
    hipMesh.scale.set(frame.hipHalfX * 0.93, 0.116, frame.hipZ * 0.98);
  }

  // Neck
  {
    const neckHeight = Math.max(0.07, frame.headY - frame.neckY - 0.085);
    const neckGeometry = ownGeometry(new THREE.CylinderGeometry(0.052, 0.058, neckHeight + 0.06, smallSeg, 4, true));
    const neckMesh = addMesh(neck, neckGeometry, skinMaterial, 0, neckHeight * 0.36, -0.004);
    neckMesh.scale.z = 0.92;
    const collarBoneGeometry = ownGeometry(new THREE.TorusGeometry(0.052, 0.008, 8, smallSeg));
    const collarBone = addMesh(chest, collarBoneGeometry, skinMaterial, 0, frame.neckY - frame.chestY - 0.02, -0.002);
    collarBone.rotation.x = Math.PI / 2;
    collarBone.scale.set(1.22, 1.0, 1);
  }
  // Collarbone subtle definition
  for (const side of [-1, 1]) {
    const collarPoints = [
      new THREE.Vector3(side * 0.025, frame.neckY - frame.chestY - 0.035, 0.036),
      new THREE.Vector3(side * 0.085, frame.neckY - frame.chestY - 0.042, 0.068),
      new THREE.Vector3(side * 0.145, frame.neckY - frame.chestY - 0.025, 0.032),
    ];
    addCurve(chest, collarPoints, 0.0042, skinShadeMaterial);
  }

  // Arms and legs
  for (const side of ['L', 'R'] as const) {
    const shoulder = joints[`shoulder${side}`];
    const elbow = joints[`elbow${side}`];
    const wrist = joints[`wrist${side}`];
    const hip = joints[`hip${side}`];
    const knee = joints[`knee${side}`];
    const ankle = joints[`ankle${side}`];
    const shoulderPoint = frame.anchor[`shoulder${side}`];
    const elbowPoint = frame.anchor[`elbow${side}`];
    const wristPoint = frame.anchor[`wrist${side}`];
    const hipPoint = frame.anchor[`hip${side}`];
    const kneePoint = frame.anchor[`knee${side}`];
    const anklePoint = frame.anchor[`ankle${side}`];

    const shoulderCap = addMesh(shoulder, ownGeometry(new THREE.SphereGeometry(frame.upperArmRadius * 1.08, smallSeg, Math.round(smallSeg * 0.7))), skinMaterial, 0, 0, 0);
    shoulderCap.scale.set(1.08, 1.05, 1.02);
    const upperArmEnd = new THREE.Vector3(elbowPoint.x - shoulderPoint.x, elbowPoint.y - shoulderPoint.y, elbowPoint.z - shoulderPoint.z);
    addMesh(
      shoulder,
      ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), upperArmEnd, frame.upperArmRadius, frame.lowerArmRadius * 1.07, { segments: smallSeg, rings: 5, bulge: 0.045 })),
      skinMaterial,
    );
    const lowerArmEnd = new THREE.Vector3(wristPoint.x - elbowPoint.x, wristPoint.y - elbowPoint.y, wristPoint.z - elbowPoint.z);
    addMesh(
      elbow,
      ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), lowerArmEnd, frame.lowerArmRadius * 1.04, frame.lowerArmRadius * 0.76, { segments: smallSeg, rings: 5, bulge: 0.035 })),
      skinMaterial,
    );

    const thighEnd = new THREE.Vector3(kneePoint.x - hipPoint.x, kneePoint.y - hipPoint.y, kneePoint.z - hipPoint.z);
    addMesh(
      hip,
      ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), thighEnd, frame.thighRadius, frame.calfRadius * 1.04, { segments: smallSeg, rings: 6, bulge: 0.035 })),
      skinMaterial,
    );
    const kneeCap = addMesh(knee, ownGeometry(new THREE.SphereGeometry(frame.calfRadius * 1.01, smallSeg, Math.round(smallSeg * 0.65))), skinMaterial, 0, 0, 0.002);
    kneeCap.scale.set(1.02, 0.92, 1.03);
    const calfEnd = new THREE.Vector3(anklePoint.x - kneePoint.x, anklePoint.y - kneePoint.y, anklePoint.z - kneePoint.z);
    addMesh(
      knee,
      ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), calfEnd, frame.calfRadius, frame.calfRadius * 0.58, { segments: smallSeg, rings: 5, bulge: 0.055 })),
      skinMaterial,
    );

    // Procedural hands
    buildHand(wrist, elbowPoint, wristPoint, side);
    // Footwear
    buildFootwear(ankle, side, frame.ankleY);
  }

  function buildHand(
    wrist: THREE.Object3D,
    elbowPoint: { x: number; y: number; z: number },
    wristPoint: { x: number; y: number; z: number },
    side: 'L' | 'R',
  ): void {
    const direction = new THREE.Vector3(wristPoint.x - elbowPoint.x, wristPoint.y - elbowPoint.y, wristPoint.z - elbowPoint.z).normalize();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const sideAxis = new THREE.Vector3().crossVectors(direction, zAxis).normalize();
    if (sideAxis.lengthSq() < 0.1) sideAxis.set(1, 0, 0);
    if (side === 'L') sideAxis.negate();
    const palmStart = direction.clone().multiplyScalar(0.002);
    const palmEnd = direction.clone().multiplyScalar(0.074);
    addMesh(
      wrist,
      ownGeometry(limbGeometry(palmStart, palmEnd, 0.028, 0.03, { segments: smallSeg, rings: 3, widthScale: 1.08, depthScale: 0.55 })),
      skinMaterial,
    );
    if (lod === 'low') {
      const thumbStart = direction.clone().multiplyScalar(0.032).addScaledVector(sideAxis, 0.022);
      const thumbEnd = direction.clone().multiplyScalar(0.06).addScaledVector(sideAxis, 0.034).addScaledVector(zAxis, 0.012);
      addMesh(wrist, ownGeometry(limbGeometry(thumbStart, thumbEnd, 0.01, 0.0075, { segments: 8, rings: 2 })), skinMaterial);
      return;
    }
    for (let finger = 0; finger < 4; finger++) {
      const offset = (finger - 1.5) * 0.0168;
      const start = direction.clone().multiplyScalar(0.07).addScaledVector(sideAxis, offset);
      const length = finger === 1 || finger === 2 ? 0.049 : 0.041;
      const middle = start.clone().addScaledVector(direction, length * 0.55).addScaledVector(zAxis, 0.005);
      const tip = start.clone().addScaledVector(direction, length).addScaledVector(zAxis, 0.014);
      addMesh(wrist, ownGeometry(limbGeometry(start, middle, 0.0086, 0.0077, { segments: 8, rings: 2 })), skinMaterial);
      addMesh(wrist, ownGeometry(limbGeometry(middle, tip, 0.0077, 0.0062, { segments: 8, rings: 2 })), skinMaterial);
      const nail = addMesh(
        wrist,
        ownGeometry(new THREE.SphereGeometry(0.0052, 8, 5)),
        nailMaterial,
        tip.x + zAxis.x * 0.002,
        tip.y + zAxis.y * 0.002,
        tip.z + zAxis.z * 0.0055,
      );
      nail.scale.set(0.85, 1.15, 0.35);
    }
    const thumbStart = direction.clone().multiplyScalar(0.03).addScaledVector(sideAxis, 0.026).addScaledVector(zAxis, 0.004);
    const thumbMid = direction.clone().multiplyScalar(0.052).addScaledVector(sideAxis, 0.042).addScaledVector(zAxis, 0.013);
    const thumbTip = direction.clone().multiplyScalar(0.07).addScaledVector(sideAxis, 0.04).addScaledVector(zAxis, 0.024);
    addMesh(wrist, ownGeometry(limbGeometry(thumbStart, thumbMid, 0.0115, 0.0095, { segments: 8, rings: 2 })), skinMaterial);
    addMesh(wrist, ownGeometry(limbGeometry(thumbMid, thumbTip, 0.0095, 0.0074, { segments: 8, rings: 2 })), skinMaterial);
  }

  function buildFootwear(ankleBone: THREE.Object3D, side: 'L' | 'R', ankleY: number): void {
    const floor = -ankleY + 0.005;
    const style: FootwearId = appearance.footwear;
    if (style === 'sandals') {
      const foot = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.6)), skinMaterial, 0, floor + 0.035, 0.065);
      foot.scale.set(0.046, 0.03, 0.12);
      const toes = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.5)), skinMaterial, 0, floor + 0.028, 0.15);
      toes.scale.set(0.042, 0.022, 0.045);
    } else {
      const sole = addMesh(ankleBone, ownGeometry(new THREE.BoxGeometry(0.088, 0.024, 0.24)), hardwareMaterial('sole'), 0, floor + 0.012, 0.058);
      if (style === 'sneakers') {
        sole.scale.set(1, 0.65, 1);
        const upper = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.65)), shoeMain, 0, floor + 0.048, 0.06);
        upper.scale.set(0.046, 0.044, 0.112);
        const toe = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.6)), shoeAccent, 0, floor + 0.036, 0.14);
        toe.scale.set(0.042, 0.03, 0.056);
        const soleFront = addMesh(ankleBone, ownGeometry(new THREE.BoxGeometry(0.086, 0.035, 0.17)), shoeAccent, 0, floor + 0.02, 0.095);
        soleFront.scale.set(1, 0.24, 1);
        for (let i = 0; i < 3; i++) {
          const z = 0.035 + i * 0.032;
          addCurve(ankleBone, [
            new THREE.Vector3(-0.032, floor + 0.076 + i * 0.002, z),
            new THREE.Vector3(0, floor + 0.083 + i * 0.002, z + 0.006),
            new THREE.Vector3(0.032, floor + 0.076 + i * 0.002, z),
          ], 0.0035, shoeAccent);
        }
      } else if (style === 'heels') {
        const arch = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.6)), shoeMain, 0, floor + 0.048, 0.055);
        arch.scale.set(0.041, 0.03, 0.115);
        const toe = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.5)), shoeMain, 0, floor + 0.032, 0.135);
        toe.scale.set(0.035, 0.022, 0.068);
        const heel = addMesh(ankleBone, ownGeometry(new THREE.CylinderGeometry(0.012, 0.007, 0.058, 10)), shoeMain, 0, floor + 0.03, -0.03);
        heel.rotation.x = 0.08;
        const strap = addMesh(ankleBone, ownGeometry(new THREE.TorusGeometry(0.041, 0.0058, 8, smallSeg)), shoeAccent, 0, -0.004, 0.006);
        strap.rotation.x = Math.PI / 2;
        strap.scale.set(1.0, 0.88, 1);
      } else if (style === 'boots') {
        const shaft = addMesh(
          ankleBone,
          ownGeometry(limbGeometry(new THREE.Vector3(0, 0.02, -0.004), new THREE.Vector3(0, 0.23, -0.008), 0.052, 0.064, { segments: smallSeg, rings: 4 })),
          shoeMain,
        );
        shaft.scale.x = 1.04;
        const foot = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.65)), shoeMain, 0, floor + 0.047, 0.06);
        foot.scale.set(0.049, 0.046, 0.118);
        const toe = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.55)), shoeAccent, 0, floor + 0.033, 0.14);
        toe.scale.set(0.043, 0.03, 0.058);
        const cuff = addMesh(ankleBone, ownGeometry(new THREE.TorusGeometry(0.064, 0.007, 8, smallSeg)), shoeAccent, 0, 0.228, -0.008);
        cuff.rotation.x = Math.PI / 2;
        const bootStrap = addMesh(ankleBone, ownGeometry(new THREE.TorusGeometry(0.05, 0.006, 8, smallSeg)), shoeAccent, 0, floor + 0.08, 0.03);
        bootStrap.rotation.x = Math.PI / 2;
        bootStrap.scale.set(1, 1.3, 1);
      } else {
        const upper = addMesh(ankleBone, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.65)), shoeMain, 0, floor + 0.044, 0.058);
        upper.scale.set(0.047, 0.035, 0.115);
        const saddle = addMesh(ankleBone, ownGeometry(new THREE.TorusGeometry(0.043, 0.008, 8, smallSeg, Math.PI)), shoeAccent, 0, floor + 0.06, 0.035);
        saddle.rotation.set(Math.PI / 2, 0, Math.PI / 2);
        saddle.scale.set(1.1, 1.4, 1);
        const toeLine = addCurve(ankleBone, [
          new THREE.Vector3(-0.036, floor + 0.04, 0.128),
          new THREE.Vector3(0, floor + 0.046, 0.146),
          new THREE.Vector3(0.036, floor + 0.04, 0.128),
        ], 0.0025, shoeAccent);
        toeLine.name = 'loafer-toe-seam';
      }
    }
    if (!ankleBone.children.length) return;
    void side;
  }

  // ------------------------- Head, face and hair -------------------------
  const hx = frame.headRadiusX;
  const hy = frame.headRadiusY;
  const hz = frame.headRadiusZ;

  {
    const skullSegments = lod === 'high' ? 40 : 22;
    const skull = ownGeometry(new THREE.SphereGeometry(1, skullSegments, Math.round(skullSegments * 0.72)));
    const pos = skull.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const ux = pos.getX(i);
      const uy = pos.getY(i);
      const uz = pos.getZ(i);
      let x = ux;
      let y = uy;
      let z = uz;
      if (y < 0) {
        const t = -y;
        const taper = 1 - 0.29 * Math.pow(t, 1.7);
        x *= taper;
        z = z * taper * 0.97 + 0.085 * Math.pow(t, 2.4);
        y = y * 0.98;
      }
      if (y > 0.35) {
        const crown = (y - 0.35) / 0.65;
        z *= 1 - crown * 0.035;
      }
      pos.setXYZ(i, x * hx, y * hy, z * hz);
    }
    pos.needsUpdate = true;
    skull.computeVertexNormals();
    addMesh(head, skull, skinMaterial, 0, 0, 0.002);
  }

  const faceZ = (x: number, y: number): number => {
    const nx = x / hx;
    const ny = y / hy;
    const support = Math.sqrt(Math.max(0.06, 1 - nx * nx - ny * ny));
    let z = hz * support;
    if (ny < 0) z += 0.085 * Math.pow(-ny, 2.4) * hz * 0.6;
    return z;
  };

  // Ears
  for (const side of [-1, 1]) {
    const earGeometry = ownGeometry(new THREE.SphereGeometry(1, smallSeg, Math.round(smallSeg * 0.65)));
    const ear = addMesh(head, earGeometry, skinMaterial, side * (hx * 0.97), 0.002, -0.006);
    ear.scale.set(0.018, 0.037, 0.026);
    ear.rotation.z = side * -0.12;
    ear.rotation.y = side * 0.25;
    if (lod === 'high') {
      const inner = addMesh(head, ownGeometry(new THREE.SphereGeometry(1, 10, 8)), skinShadeMaterial, side * (hx * 1.01), 0.002, -0.001);
      inner.scale.set(0.007, 0.022, 0.014);
      inner.rotation.y = side * 0.25;
    }
  }

  // Eyes
  const eyeY = 0.016;
  const eyeX = 0.042;
  const eyeGroups: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const x = side * eyeX;
    const z = faceZ(x, eyeY) - 0.0025;
    const eyeGroup = new THREE.Group();
    eyeGroup.name = side < 0 ? 'eyeL' : 'eyeR';
    eyeGroup.position.set(x, eyeY, z);
    head.add(eyeGroup);
    eyeGroups.push(eyeGroup);

    const white = addMesh(eyeGroup, ownGeometry(new THREE.SphereGeometry(1, smallSeg, Math.round(smallSeg * 0.65))), eyeWhiteMaterial, 0, 0, 0);
    white.scale.set(0.0255, 0.0165, 0.012);
    const iris = addMesh(eyeGroup, ownGeometry(new THREE.SphereGeometry(1, smallSeg, Math.round(smallSeg * 0.65))), irisMaterial, 0.002, 0, 0.0098);
    iris.scale.set(0.0115, 0.0118, 0.0036);
    const pupil = addMesh(eyeGroup, ownGeometry(new THREE.SphereGeometry(1, 12, 10)), pupilMaterial, 0.002, 0, 0.0125);
    pupil.scale.set(0.0056, 0.006, 0.002);
    const highlight = addMesh(eyeGroup, ownGeometry(new THREE.SphereGeometry(0.0028, 8, 6)), eyeWhiteMaterial, -0.001, 0.004, 0.0142);
    highlight.castShadow = false;

    const upperLid = addMesh(head, ownGeometry(new THREE.SphereGeometry(1, smallSeg, 8)), skinMaterial, x, eyeY + 0.0165, z + 0.001);
    upperLid.scale.set(0.0265, 0.0072, 0.0125);
    // Upper lash line
    const lashPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const theta = Math.PI * (0.06 + (0.88 * i) / 10);
      const px = x + Math.cos(theta) * 0.0258 * side;
      const py = eyeY + 0.0062 + Math.sin(theta) * 0.0148;
      lashPoints.push(new THREE.Vector3(px, py, faceZ(x, eyeY) + 0.0105));
    }
    addCurve(head, lashPoints, 0.0021, lashMaterial);
    if (lod === 'high') {
      const lowerLash: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const px = x + (t - 0.5) * 0.039 * side;
        const py = eyeY - 0.0142 - Math.sin(t * Math.PI) * 0.0022;
        lowerLash.push(new THREE.Vector3(px, py, faceZ(px, eyeY - 0.013) + 0.0055));
      }
      addCurve(head, lowerLash, 0.0012, lashMaterial);
    }
  }

  // Eyebrows
  const browGroups: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const browGroup = new THREE.Group();
    const browCenter = new THREE.Vector3(side * 0.043, 0.06, faceZ(side * 0.043, 0.06) + 0.004);
    browGroup.position.copy(browCenter);
    head.add(browGroup);
    browGroups.push(browGroup);
    const points = [
      new THREE.Vector3(side * -0.028, -0.004, -0.002),
      new THREE.Vector3(side * -0.01, 0.004, 0.002),
      new THREE.Vector3(side * 0.012, 0.005, 0.001),
      new THREE.Vector3(side * 0.03, -0.002, -0.003),
    ];
    addCurve(browGroup, points, 0.0042, browMaterial);
    if (lod === 'high') {
      const inner = addCurve(browGroup, points.map((point) => point.clone().multiplyScalar(0.84)), 0.0032, browMaterial);
      inner.position.z += 0.001;
    }
  }

  // Nose
  {
    const tipZ = faceZ(0, -0.014);
    const bridge = addMesh(head, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.7)), skinMaterial, 0, 0.017, tipZ - 0.013);
    bridge.scale.set(0.0092, 0.036, 0.014);
    bridge.rotation.x = -0.18;
    const tip = addMesh(head, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.7)), skinMaterial, 0, -0.017, tipZ + 0.004);
    tip.scale.set(0.0145, 0.012, 0.0175);
    const nostrilGeometry = ownGeometry(new THREE.SphereGeometry(1, 10, 6));
    for (const side of [-1, 1]) {
      const nostril = addMesh(head, nostrilGeometry, skinShadeMaterial, side * 0.0092, -0.0265, tipZ + 0.013);
      nostril.scale.set(0.0046, 0.003, 0.0042);
    }
    const noseWingGeometry = ownGeometry(new THREE.SphereGeometry(1, 12, 8));
    for (const side of [-1, 1]) {
      const wing = addMesh(head, noseWingGeometry, skinMaterial, side * 0.0115, -0.022, tipZ + 0.001);
      wing.scale.set(0.0078, 0.007, 0.010);
    }
  }

  // Mouth
  const mouthGroup = new THREE.Group();
  mouthGroup.name = 'mouth';
  const mouthBaseY = -0.058;
  const mouthZ = faceZ(0, mouthBaseY);
  mouthGroup.position.set(0, mouthBaseY, mouthZ + 0.002);
  head.add(mouthGroup);
  const mouthInterior = addMesh(mouthGroup, ownGeometry(new THREE.SphereGeometry(1, 14, 8)), aimDarkMaterial(), 0, -0.002, 0.001);
  mouthInterior.scale.set(0.021, 0.007, 0.006);
  const upperLip = addMesh(mouthGroup, ownGeometry(new THREE.SphereGeometry(1, 18, 8)), lipMaterial, 0, 0.003, 0.004);
  upperLip.scale.set(0.031, 0.0065, 0.011);
  const upperLobeLeft = addMesh(mouthGroup, ownGeometry(new THREE.SphereGeometry(1, 12, 8)), lipMaterial, -0.016, 0.006, 0.0025);
  upperLobeLeft.scale.set(0.016, 0.0065, 0.01);
  upperLobeLeft.rotation.z = 0.24;
  const upperLobeRight = addMesh(mouthGroup, ownGeometry(new THREE.SphereGeometry(1, 12, 8)), lipMaterial, 0.016, 0.006, 0.0025);
  upperLobeRight.scale.set(0.016, 0.0065, 0.01);
  upperLobeRight.rotation.z = -0.24;
  const lowerLip = addMesh(mouthGroup, ownGeometry(new THREE.SphereGeometry(1, 18, 8)), lipMaterial, 0, -0.0055, 0.005);
  lowerLip.scale.set(0.029, 0.0095, 0.012);
  const smileLineLeft = addCurve(head, [
    new THREE.Vector3(-0.029, mouthBaseY + 0.002, moodLineZ(-0.029, mouthBaseY)),
    new THREE.Vector3(-0.035, mouthBaseY + 0.009, moodLineZ(-0.035, mouthBaseY + 0.009)),
  ], 0.0013, skinShadeMaterial);
  const smileLineRight = addCurve(head, [
    new THREE.Vector3(0.029, mouthBaseY + 0.002, moodLineZ(0.029, mouthBaseY)),
    new THREE.Vector3(0.035, mouthBaseY + 0.009, moodLineZ(0.035, mouthBaseY + 0.009)),
  ], 0.0013, skinShadeMaterial);
  void smileLineLeft;
  void smileLineRight;

  function aimDarkMaterial(): THREE.Material {
    return ownMaterial(makeMaterial('#3e2222', 0.62));
  }
  function moodLineZ(x: number, y: number): number {
    return faceZ(x, y) + 0.003;
  }

  // Hair
  const hairRoot = new THREE.Group();
  hairRoot.name = 'hair';
  head.add(hairRoot);
  buildHair(hairRoot, appearance.hairStyle);

  function headProfileRadius(y: number, thickness = 0.007): { rx: number; rz: number } {
    const normalized = Math.max(-0.98, Math.min(0.98, y / hy));
    const profile = Math.sqrt(Math.max(0.02, 1 - normalized * normalized));
    return { rx: hx * profile + thickness, rz: hz * profile + thickness };
  }

  function addHairCap(thetaLength = Math.PI * 0.3, scale = 1.045, yOffset = 0.008, zOffset = -0.004): THREE.Mesh {
    const geometry = ownGeometry(new THREE.SphereGeometry(1, Math.max(16, smallSeg + 4), Math.max(10, Math.round(smallSeg * 0.65)), 0, Math.PI * 2, 0, thetaLength));
    const mesh = addMesh(hairRoot, geometry, hairMaterial, 0, yOffset, zOffset);
    mesh.scale.set(hx * scale, hy * scale, hz * scale);
    return mesh;
  }

  function addHairShell(
    specs: Array<{ y: number; rx: number; rz: number; cz: number }>,
    startAngle: number,
    endAngle: number,
    segments = 22,
  ): void {
    const rings: LoftRing[] = specs
      .map((spec) => ({ y: spec.y, rx: spec.rx, rz: spec.rz, cz: spec.cz }))
      .sort((a, b) => a.y - b.y);
    addMesh(hairRoot, ownGeometry(loftGeometry(rings, { segments, startAngle, endAngle })), hairMaterial);
  }

  function addHairBack(yBottom: number, fullness = 1.0, arc = 0.36, thickness = 0.006): void {
    const levels = [yBottom, yBottom + (0.094 - yBottom) * 0.5, 0.094];
    const specs = levels.map((y, index) => {
      const profile = headProfileRadius(Math.max(y, -hy * 0.86), thickness);
      const flare = index === 0 && y < -0.05 ? 1.05 : 1;
      return { y, rx: profile.rx * fullness * flare, rz: profile.rz * fullness * flare, cz: -0.004 };
    });
    addHairShell(specs, Math.PI * arc, Math.PI * (2 - arc), 24);
  }

  function addHairFringe(volume = 0.034, shiftX = 0): void {
    const lowY = hy * 0.62 - volume * 0.28;
    const midY = hy * 0.8;
    const topY = hy * 0.92;
    const specs = [lowY, midY, topY].map((y) => {
      const profile = headProfileRadius(y, 0.0075);
      return { y, rx: profile.rx, rz: profile.rz, cz: -0.002 };
    });
    addMesh(
      hairRoot,
      ownGeometry(loftGeometry(specs, { segments: 22, startAngle: -1.22, endAngle: 1.22 })),
      hairMaterial,
    ).position.x = shiftX;
  }

  function buildHair(target: THREE.Group, style: HairStyleId): void {
    void target;
    if (style === 'short') {
      addHairCap(Math.PI * 0.3, 1.055, 0.008, -0.005);
      addHairBack(-0.032, 1.03);
      addHairFringe(0.032, 0.018);
      for (const side of [-1, 1]) {
        const sideburn = addMesh(hairRoot, ownGeometry(new THREE.SphereGeometry(1, 12, 8)), hairMaterial, side * hx * 0.96, 0.02, 0.018);
        sideburn.scale.set(0.012, 0.042, 0.022);
      }
    } else if (style === 'fade') {
      addHairCap(Math.PI * 0.27, 1.04, 0.008, -0.004);
      addHairBack(0.018, 1.0, 0.4, 0.004);
      addHairFringe(0.022, 0.01);
      const top = addMesh(hairRoot, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.6)), hairMaterial, 0, hy * 0.8, 0.0);
      top.scale.set(hx * 0.6, 0.017, hz * 0.58);
      for (const side of [-1, 1]) {
        const edge = addMesh(hairRoot, ownGeometry(new THREE.SphereGeometry(1, 10, 6)), hairMaterial, side * hx * 0.94, 0.045, 0.015);
        edge.scale.set(0.009, 0.034, 0.026);
      }
    } else if (style === 'bob') {
      addHairCap(Math.PI * 0.3, 1.045, 0.008, -0.004);
      addHairShell([
        { y: -0.132, rx: 0.126, rz: 0.112, cz: -0.014 },
        { y: -0.075, rx: 0.128, rz: 0.122, cz: -0.01 },
        { y: -0.01, rx: 0.119, rz: 0.126, cz: -0.006 },
        { y: 0.05, rx: 0.111, rz: 0.118, cz: -0.004 },
        { y: 0.094, rx: 0.088, rz: 0.094, cz: -0.003 },
      ], Math.PI * 0.32, Math.PI * 1.68, 26);
      addHairFringe(0.04, 0);
    } else if (style === 'long') {
      addHairCap(Math.PI * 0.3, 1.05, 0.008, -0.004);
      addHairShell([
        { y: -0.36, rx: 0.128, rz: 0.078, cz: -0.09 },
        { y: -0.26, rx: 0.14, rz: 0.088, cz: -0.075 },
        { y: -0.17, rx: 0.136, rz: 0.102, cz: -0.048 },
        { y: -0.085, rx: 0.124, rz: 0.118, cz: -0.02 },
        { y: -0.01, rx: 0.12, rz: 0.127, cz: -0.006 },
        { y: 0.05, rx: 0.111, rz: 0.119, cz: -0.004 },
        { y: 0.094, rx: 0.088, rz: 0.094, cz: -0.003 },
      ], Math.PI * 0.32, Math.PI * 1.68, 28);
      addHairFringe(0.036, 0.01);
      for (const side of [-1, 1]) {
        const start = new THREE.Vector3(side * hx * 0.95, 0.032, 0.038);
        const mid = new THREE.Vector3(side * 0.132, -0.14, 0.064);
        const end = new THREE.Vector3(side * 0.117, -0.32, 0.088);
        addMesh(hairRoot, ownGeometry(limbGeometry(start, mid, 0.03, 0.024, { segments: 10, rings: 4, bulge: 0.05 })), hairMaterial);
        addMesh(hairRoot, ownGeometry(limbGeometry(mid, end, 0.024, 0.013, { segments: 10, rings: 4, bulge: 0.04 })), hairMaterial);
      }
    } else if (style === 'bun') {
      addHairCap(Math.PI * 0.3, 1.05, 0.008, -0.005);
      addHairBack(-0.018, 1.025);
      addHairFringe(0.032, -0.008);
      const bun = addMesh(hairRoot, ownGeometry(new THREE.SphereGeometry(1, smallSeg, smallSeg * 0.7)), hairMaterial, 0, hy * 1.12, -0.04);
      bun.scale.set(0.062, 0.052, 0.06);
      const tie = addMesh(hairRoot, ownGeometry(new THREE.TorusGeometry(0.045, 0.006, 8, 20)), hardwareMaterial('gold'), 0, hy * 0.92, -0.03);
      tie.rotation.x = Math.PI / 2;
      for (const side of [-1, 1]) {
        const wisp = addMesh(hairRoot, ownGeometry(new THREE.SphereGeometry(1, 10, 6)), hairMaterial, side * 0.09, 0.05, 0.04);
        wisp.scale.set(0.022, 0.04, 0.024);
      }
    } else if (style === 'ponytail') {
      addHairCap(Math.PI * 0.3, 1.05, 0.008, -0.005);
      addHairBack(-0.015, 1.025);
      addHairFringe(0.03, 0.016);
      const points = [
        new THREE.Vector3(0, 0.11, -0.09),
        new THREE.Vector3(0.014, 0.135, -0.175),
        new THREE.Vector3(0.016, 0.05, -0.235),
        new THREE.Vector3(0.008, -0.09, -0.255),
        new THREE.Vector3(-0.004, -0.25, -0.245),
      ];
      const radii = [0.044, 0.05, 0.042, 0.031, 0.014];
      for (let i = 0; i < points.length - 1; i++) {
        addMesh(hairRoot, ownGeometry(limbGeometry(points[i]!, points[i + 1]!, radii[i]!, radii[i + 1]!, { segments: 12, rings: 4, bulge: 0.08 })), hairMaterial);
      }
      const hairTie = addMesh(hairRoot, ownGeometry(new THREE.TorusGeometry(0.042, 0.008, 8, 18)), hardwareMaterial('gold'), 0, 0.105, -0.095);
      hairTie.rotation.x = 0.5;
    } else if (style === 'curly') {
      addHairCap(Math.PI * 0.3, 1.05, 0.008, -0.005);
      addHairBack(-0.025, 1.03);
      addHairFringe(0.026, 0.0);
      const curlGeometry = sharedHairCurlGeometry();
      const positions: THREE.Vector3[] = [];
      const curlCount = lod === 'high' ? 34 : 18;
      let seed = 1337;
      const rand = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      for (let i = 0; i < curlCount; i++) {
        const theta = Math.PI + (rand() * 2 - 1) * 1.35;
        const layer = i % 4;
        const y = 0.08 - layer * 0.045 + (rand() - 0.5) * 0.03;
        const rx = hx + 0.025;
        const rz = hz + 0.028;
        positions.push(new THREE.Vector3(Math.sin(theta) * rx, y, Math.cos(theta) * rz - 0.01));
      }
      for (let i = 0; i < Math.round(curlCount * 0.35); i++) {
        positions.push(new THREE.Vector3((rand() - 0.5) * hx * 1.4, hy * 0.75 + rand() * 0.035, (rand() - 0.5) * hz * 1.2 - 0.01));
      }
      const mesh = new THREE.InstancedMesh(ownGeometry(curlGeometry), hairMaterial, positions.length);
      const matrix = new THREE.Matrix4();
      const quaternion = new THREE.Quaternion();
      positions.forEach((position, index) => {
        const scale = 0.032 + (index % 5) * 0.003;
        matrix.compose(position, quaternion, new THREE.Vector3(scale, scale * 1.05, scale));
        mesh.setMatrixAt(index, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      hairRoot.add(mesh);
    } else if (style === 'braid') {
      addHairCap(Math.PI * 0.3, 1.055, 0.008, -0.005);
      addHairBack(-0.028, 1.03);
      addHairFringe(0.032, 0.008);
      const path = [
        new THREE.Vector3(-0.088, -0.005, -0.01),
        new THREE.Vector3(-0.108, -0.105, 0.005),
        new THREE.Vector3(-0.116, -0.205, 0.03),
        new THREE.Vector3(-0.106, -0.305, 0.055),
        new THREE.Vector3(-0.092, -0.395, 0.072),
      ];
      for (let i = 0; i < path.length - 1; i++) {
        const start = path[i]!;
        const end = path[i + 1]!;
        for (let step = 0; step < 3; step++) {
          const t = (step + 0.5) / 3;
          const center = start.clone().lerp(end, t);
          const radius = 0.04 - (i * 3 + step) * 0.0017;
          const segment = addMesh(
            hairRoot,
            ownGeometry(new THREE.SphereGeometry(1, 10, 7)),
            hairMaterial,
            center.x + ((i * 3 + step) % 2 === 0 ? -0.008 : 0.008),
            center.y,
            center.z,
          );
          segment.scale.set(radius, radius * 1.5, radius * 0.92);
          segment.rotation.z = ((i * 3 + step) % 2 === 0 ? 0.55 : -0.55);
        }
      }
      const tie = addMesh(hairRoot, ownGeometry(new THREE.TorusGeometry(0.026, 0.006, 8, 16)), hardwareMaterial('gold'), -0.092, -0.4, 0.072);
      tie.rotation.x = Math.PI / 2;
    }
  }

  function sharedHairCurlGeometry(): THREE.SphereGeometry {
    return new THREE.SphereGeometry(1, lod === 'high' ? 10 : 7, lod === 'high' ? 8 : 5);
  }

  // ------------------------- Underwear (shown when no outfit) -------------------------
  const underwearGroup = new THREE.Group();
  underwearGroup.name = 'underwear';
  rig.add(underwearGroup);
  const underwearMat = ownMaterial(makeMaterial('#d8d2c6', 0.82));
  {
    const band = addMesh(
      underwearGroup,
      ownGeometry(loftGeometry([
        { y: frame.hipJointY - 0.045, rx: frame.hipHalfX * 0.93, rz: frame.hipZ * 0.92 },
        { y: frame.pelvisY + 0.045, rx: frame.hipHalfX * 0.96, rz: frame.hipZ * 0.96 },
      ], { segments: 26 })),
      underwearMat,
    );
    band.name = 'briefs';
    const chestBand = addMesh(
      underwearGroup,
      ownGeometry(loftGeometry([
        { y: frame.chestY - 0.06, rx: frame.chestHalfX + 0.002, rz: frame.chestZ + 0.002 },
        { y: frame.chestY + 0.03, rx: frame.chestHalfX * 0.96 + 0.002, rz: frame.chestZ * 0.95 + 0.002 },
      ], { segments: 26 })),
      underwearMat,
    );
    chestBand.name = 'camisole';
  }

  // Neutral fitted base layer shown under top-only garments so the model reads
  // as a styled mannequin rather than unclothed below the hem.
  const baseLeggingsMeshes: THREE.Mesh[] = [];
  {
    const leggingMat = ownMaterial(makeMaterial('#39443e', 0.78, 0.01, {
      sheen: 0.16,
      sheenColor: new THREE.Color('#7d8d82'),
      sheenRoughness: 0.75,
    }));
    const hipsLevels = [
      frame.hipJointY - 0.05,
      frame.pelvisY - 0.02,
      frame.pelvisY + 0.045,
      frame.waistY + 0.02,
    ];
    const hipRings: LoftRing[] = hipsLevels.map((rootY) => {
      const radius = torsoRadiusAt(frame, rootY, 0.007, 0);
      return { y: rootY - frame.pelvisY, rx: radius.rx, rz: radius.rz };
    });
    const pelvic = addMesh(pelvis, ownGeometry(loftGeometry(hipRings, { segments: smallSeg + 6 })), leggingMat);
    baseLeggingsMeshes.push(pelvic);
    for (const side of ['L', 'R'] as const) {
      const hipBone = joints[`hip${side}`];
      const kneeBone = joints[`knee${side}`];
      const hipPoint = frame.anchor[`hip${side}`];
      const kneePoint = frame.anchor[`knee${side}`];
      const anklePoint = frame.anchor[`ankle${side}`];
      const kneeLocal = new THREE.Vector3(kneePoint.x - hipPoint.x, kneePoint.y - hipPoint.y, kneePoint.z - hipPoint.z);
      const ankleLocal = new THREE.Vector3(anklePoint.x - kneePoint.x, anklePoint.y - kneePoint.y, anklePoint.z - kneePoint.z);
      const thigh = addMesh(
        hipBone,
        ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), kneeLocal, frame.thighRadius + 0.006, frame.calfRadius * 1.04 + 0.007, { segments: smallSeg, rings: 5, bulge: 0.02 })),
        leggingMat,
      );
      const calf = addMesh(
        kneeBone,
        ownGeometry(limbGeometry(new THREE.Vector3(0, 0, 0), ankleLocal, frame.calfRadius + 0.006, frame.calfRadius * 0.58 + 0.007, { segments: smallSeg, rings: 5, bulge: 0.03 })),
        leggingMat,
      );
      const kneeCover = addMesh(
        kneeBone,
        ownGeometry(new THREE.SphereGeometry(frame.calfRadius * 1.01 + 0.008, smallSeg, Math.round(smallSeg * 0.65))),
        leggingMat,
      );
      kneeCover.scale.set(1.03, 1.07, 1.05);
      baseLeggingsMeshes.push(thigh, calf, kneeCover);
    }
    for (const mesh of baseLeggingsMeshes) mesh.visible = false;
  }

  // ------------------------- Accessories -------------------------
  const accessoryGroups = new Map<AccessoryId, THREE.Group>();
  const accessoryMats = {
    bag: ownMaterial(makeMaterial('#75503c', 0.45, 0.03, { clearcoat: 0.18, sheen: 0.25 })),
    bagLight: ownMaterial(makeMaterial('#d6c4a5', 0.64, 0.02, { sheen: 0.15 })),
    bagAccent: ownMaterial(makeMaterial('#a8483e', 0.52)),
    paper: ownMaterial(makeMaterial('#eee4d3', 0.78)),
    paperAccent: ownMaterial(makeMaterial('#5d7264', 0.72)),
    lens: hardwareMaterial('lens'),
    frame: hardwareMaterial('dark'),
    straw: ownMaterial(makeMaterial('#d4bb88', 0.68, 0.02, { sheen: 0.2 })),
    hatBand: ownMaterial(makeMaterial('#5a3e33', 0.48)),
    gold: hardwareMaterial('gold'),
  };

  function createAccessory(id: AccessoryId): THREE.Group | null {
    if (id === 'none') return null;
    const group = new THREE.Group();
    group.name = `accessory-${id}`;
    if (id === 'sunglasses') {
      head.add(group);
      for (const side of [-1, 1]) {
        const lens = addMesh(group, ownGeometry(new THREE.SphereGeometry(1, smallSeg, 12)), accessoryMats.lens, side * eyeX, eyeY + 0.001, faceZ(side * eyeX, eyeY) + 0.016);
        lens.scale.set(0.026, 0.0175, 0.006);
        const rim = addMesh(group, ownGeometry(new THREE.TorusGeometry(0.022, 0.0032, 8, 22)), accessoryMats.frame, side * eyeX, eyeY + 0.001, faceZ(side * eyeX, eyeY) + 0.019);
        rim.scale.set(1.14, 0.78, 0.5);
        const arm = addMesh(group, ownGeometry(new THREE.BoxGeometry(0.004, 0.006, 0.082)), accessoryMats.frame, side * (hx * 0.93), eyeY + 0.008, 0.048);
        arm.rotation.y = side * 0.18;
      }
      const bridge = addMesh(group, ownGeometry(new THREE.BoxGeometry(0.018, 0.005, 0.005)), accessoryMats.frame, 0, eyeY + 0.004, faceZ(0, eyeY) + 0.02);
      bridge.name = 'glasses-bridge';
    } else if (id === 'hat') {
      head.add(group);
      const brim = addMesh(group, ownGeometry(new THREE.CylinderGeometry(0.255, 0.265, 0.012, 36)), accessoryMats.straw, 0, hy * 0.86, -0.005);
      brim.rotation.x = -0.06;
      const crown = addMesh(group, ownGeometry(new THREE.CylinderGeometry(0.086, 0.108, 0.105, 28)), accessoryMats.straw, 0, hy * 0.86 + 0.052, -0.005);
      crown.rotation.x = -0.06;
      const band = addMesh(group, ownGeometry(new THREE.CylinderGeometry(0.095, 0.11, 0.026, 28, 1, true)), accessoryMats.hatBand, 0, hy * 0.86 + 0.032, -0.008);
      band.rotation.x = -0.06;
    } else if (id === 'necklace') {
      chest.add(group);
      const points = [
        new THREE.Vector3(-0.056, frame.neckY - frame.chestY - 0.012, 0.045),
        new THREE.Vector3(-0.048, frame.neckY - frame.chestY - 0.072, 0.098),
        new THREE.Vector3(0, frame.neckY - frame.chestY - 0.105, 0.128),
        new THREE.Vector3(0.048, frame.neckY - frame.chestY - 0.072, 0.098),
        new THREE.Vector3(0.056, frame.neckY - frame.chestY - 0.012, 0.045),
      ];
      addCurve(group, points, 0.0028, accessoryMats.gold);
      const pendant = addMesh(group, ownGeometry(new THREE.OctahedronGeometry(0.011, 0)), accessoryMats.gold, 0, frame.neckY - frame.chestY - 0.126, 0.132);
      pendant.scale.set(0.8, 1.25, 0.4);
    } else if (id === 'handbag' || id === 'tote') {
      const wrist = joints.wristR;
      wrist.add(group);
      const tote = id === 'tote';
      const width = tote ? 0.19 : 0.155;
      const height = tote ? 0.18 : 0.135;
      const depth = tote ? 0.075 : 0.07;
      const centerY = tote ? -0.19 : -0.165;
      const body = extrudePolygon([
        [-width / 2, height / 2], [width / 2, height / 2],
        [width / 2 * 0.92, -height / 2], [-width / 2 * 0.92, -height / 2],
      ], depth);
      transformGeometry(body, [0, centerY, -depth / 2 + 0.02], [0, 0, 0]);
      addMesh(group, body, tote ? accessoryMats.paper : accessoryMats.bag);
      if (tote) {
        const stripe = addMesh(group, ownGeometry(new THREE.BoxGeometry(0.026, height * 0.92, 0.004)), accessoryMats.paperAccent, 0, centerY, 0.022);
        stripe.name = 'tote-stripe';
      } else {
        const flap = addMesh(group, ownGeometry(new THREE.SphereGeometry(1, 14, 8)), accessoryMats.bag, 0, centerY + height / 2 - 0.022, 0.024);
        flap.scale.set(width * 0.4, 0.022, 0.018);
        const clasp = addMesh(group, ownGeometry(new THREE.BoxGeometry(0.022, 0.018, 0.008)), accessoryMats.gold, 0, centerY + height / 2 - 0.045, 0.028);
        clasp.name = 'bag-clasp';
      }
      for (const side of [-1, 1]) {
        const handle = [
          new THREE.Vector3(side * width * 0.26, centerY + height / 2 - 0.004, 0.012),
          new THREE.Vector3(side * width * 0.18, -0.055, 0.004),
          new THREE.Vector3(0, -0.002, 0),
          new THREE.Vector3(-side * width * 0.18, -0.055, 0.004),
          new THREE.Vector3(-side * width * 0.26, centerY + height / 2 - 0.004, 0.012),
        ];
        addCurve(group, handle, tote ? 0.0045 : 0.0038, tote ? accessoryMats.paperAccent : accessoryMats.bag);
      }
    }
    accessoryGroups.set(id, group);
    return group;
  }

  for (const id of ACCESSORY_IDS) {
    if (id === 'none') continue;
    createAccessory(id);
  }

  // Shopping bag props for the holdBags animation
  const bagProps = new Map<'L' | 'R', THREE.Group>();
  for (const side of ['L', 'R'] as const) {
    const group = new THREE.Group();
    group.name = `shopping-prop-${side}`;
    joints[`wrist${side}`].add(group);
    const width = 0.115;
    const height = 0.155;
    const depth = 0.065;
    const body = extrudePolygon([
      [-width / 2, height / 2], [width / 2, height / 2],
      [width / 2 * 0.9, -height / 2], [-width / 2 * 0.9, -height / 2],
    ], depth);
    transformGeometry(body, [0.0, -0.185, 0.007]);
    addMesh(group, body, side === 'L' ? accessoryMats.paper : accessoryMats.paperAccent);
    const handle = [
      new THREE.Vector3(-0.026, -0.112, 0.024),
      new THREE.Vector3(-0.018, -0.065, 0.012),
      new THREE.Vector3(0.018, -0.065, 0.012),
      new THREE.Vector3(0.026, -0.112, 0.024),
    ];
    addCurve(group, handle, 0.0038, side === 'L' ? accessoryMats.paperAccent : accessoryMats.paper);
    group.visible = false;
    bagProps.set(side, group);
  }

  // ------------------------- Outfit management -------------------------
  let outfit: BuiltGarment | null = null;
  function setOutfit(designInput: GarmentDesign | null): void {
    if (outfit) {
      detachGarment(outfit);
      outfit.dispose();
      outfit = null;
    }
    underwearGroup.visible = !designInput;
    const showBaseLayer = designInput !== null && BASE_LAYER_GARMENTS.has(designInput.garment);
    for (const mesh of baseLeggingsMeshes) mesh.visible = showBaseLayer;
    if (!designInput) return;
    outfit = buildGarment(normalizeDesign(designInput), appearance);
    attachGarmentParts(outfit, joints, frame.anchor);
    updateBagVisibility();
  }

  // ------------------------- Expression state -------------------------
  let currentExpression: ExpressionId = options.expression ?? 'neutral';
  let expressionParams: ExpressionParams = { ...EXPRESSIONS[currentExpression] };
  let targetExpressionParams: ExpressionParams = { ...EXPRESSIONS[currentExpression] };
  let blinkTimer = 2.5;
  let blinkProgress = 0;
  let blinkRand = 0.4;
  {
    const signature = appearanceSignature(appearance);
    let hash = 2166136261;
    for (let i = 0; i < signature.length; i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619) >>> 0;
    blinkRand = (hash % 1000) / 1000;
  }
  const browBase = browGroups.map((group) => group.position.clone());

  // ------------------------- Animation state -------------------------
  const clips = getClips(frame);
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<AnimationClipId, THREE.AnimationAction>();
  let currentClip: AnimationClipId = options.clip ?? 'idle';
  let activeAction: THREE.AnimationAction | null = null;
  const manualReach: { L: THREE.Vector3 | null; R: THREE.Vector3 | null } = { L: null, R: null };

  function updateBagVisibility(): void {
    const clip = currentClip;
    for (const side of ['L', 'R'] as const) {
      const showProp = clip === 'holdBags' && !(side === 'R' && (appearance.accessory === 'handbag' || appearance.accessory === 'tote'));
      const prop = bagProps.get(side);
      if (prop) prop.visible = showProp;
    }
    for (const [id, group] of accessoryGroups) {
      group.visible = id === appearance.accessory;
    }
  }

  function setClip(clip: AnimationClipId, blend = 0.25): void {
    if (!ANIMATION_LABELS[clip]) return;
    const interval = blend <= 0 ? 0 : blend;
    currentClip = clip;
    let next = actions.get(clip);
    if (!next) {
      const animation = clips.get(clip);
      if (!animation) return;
      next = mixer.clipAction(animation);
      next.setLoop(THREE.LoopRepeat, Infinity);
      actions.set(clip, next);
    }
    if (activeAction === next && next.isRunning()) {
      updateBagVisibility();
      return;
    }
    next.reset();
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(1);
    if (interval <= 0 || !activeAction) {
      if (activeAction) activeAction.stop();
      next.play();
    } else {
      next.fadeIn(interval).play();
      activeAction.fadeOut(interval);
    }
    activeAction = next;
    updateBagVisibility();
  }

  function applyWorldQuaternionDelta(bone: THREE.Object3D, deltaWorld: THREE.Quaternion): void {
    const worldQuaternion = bone.getWorldQuaternion(new THREE.Quaternion());
    const desiredWorld = deltaWorld.clone().multiply(worldQuaternion);
    const parent = bone.parent;
    if (parent) {
      const parentWorld = parent.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(parentWorld.invert().multiply(desiredWorld));
    } else {
      bone.quaternion.copy(desiredWorld);
    }
    bone.updateMatrixWorld(true);
  }

  function solveArm(side: 'L' | 'R', targetBase: THREE.Vector3, poleBase: THREE.Vector3): void {
    root.updateMatrixWorld(true);
    const shoulder = joints[`shoulder${side}`];
    const elbow = joints[`elbow${side}`];
    const wrist = joints[`wrist${side}`];
    const shoulderWorld = shoulder.getWorldPosition(new THREE.Vector3());
    const elbowWorld = elbow.getWorldPosition(new THREE.Vector3());
    const wristWorld = wrist.getWorldPosition(new THREE.Vector3());
    const length1 = shoulderWorld.distanceTo(elbowWorld);
    const length2 = elbowWorld.distanceTo(wristWorld);
    if (length1 < 1e-4 || length2 < 1e-4) return;
    const targetWorld = root.localToWorld(targetBase.clone());
    const poleWorld = root.localToWorld(poleBase.clone());
    const solved = solveTwoBoneIK(shoulderWorld, targetWorld, poleWorld, length1, length2);
    const currentUpper = elbowWorld.clone().sub(shoulderWorld).normalize();
    const desiredUpper = solved.elbow.clone().sub(shoulderWorld).normalize();
    if (currentUpper.lengthSq() > 0.5 && desiredUpper.lengthSq() > 0.5) {
      const deltaUpper = new THREE.Quaternion().setFromUnitVectors(currentUpper, desiredUpper);
      applyWorldQuaternionDelta(shoulder, deltaUpper);
    }
    root.updateMatrixWorld(true);
    const elbowAfter = elbow.getWorldPosition(new THREE.Vector3());
    const wristAfter = wrist.getWorldPosition(new THREE.Vector3());
    const currentLower = wristAfter.clone().sub(elbowAfter).normalize();
    const desiredLower = solved.wrist.clone().sub(elbowAfter).normalize();
    if (currentLower.lengthSq() > 0.5 && desiredLower.lengthSq() > 0.5) {
      const deltaLower = new THREE.Quaternion().setFromUnitVectors(currentLower, desiredLower);
      applyWorldQuaternionDelta(elbow, deltaLower);
    }
    root.updateMatrixWorld(true);
  }

  function defaultPole(side: 'L' | 'R'): THREE.Vector3 {
    const x = side === 'R' ? 1 : -1;
    return new THREE.Vector3(x * (frame.shoulderHalf + 0.42), frame.shoulderY - 0.22, -0.18);
  }

  function applyClipIK(time: number): void {
    const rightPole = defaultPole('R');
    const leftPole = defaultPole('L');
    if (currentClip === 'examine') {
      const wobble = Math.sin(time * 2.1) * 0.012;
      solveArm('R', new THREE.Vector3(0.092, frame.chestY + 0.035 + wobble, frame.chestZ + 0.225), rightPole);
      solveArm('L', new THREE.Vector3(-0.092, frame.chestY + 0.015 - wobble, frame.chestZ + 0.225), leftPole);
    } else if (currentClip === 'shop') {
      solveArm('R', new THREE.Vector3(0.14, frame.chestY + 0.035 + Math.sin(time * 1.6) * 0.01, frame.chestZ + 0.24), rightPole);
    } else if (currentClip === 'pose') {
      solveArm('R', new THREE.Vector3(frame.hipHalfX * 0.82, frame.waistY + 0.015, frame.hipZ * 0.45), new THREE.Vector3(frame.hipHalfX + 0.45, frame.waistY - 0.12, -0.05));
    }
    if (manualReach.R) {
      solveArm('R', manualReach.R, rightPole);
    }
    if (manualReach.L) {
      solveArm('L', manualReach.L, leftPole);
    }
  }

  setOutfit(options.outfit ?? null);
  setClip(currentClip, 0);
  updateBagVisibility();

  function applyExpressionSmoothing(delta: number): void {
    expressionParams = {
      browRaise: THREE.MathUtils.damp(expressionParams.browRaise, targetExpressionParams.browRaise, 12, delta),
      browStern: THREE.MathUtils.damp(expressionParams.browStern, targetExpressionParams.browStern, 12, delta),
      eyeOpen: THREE.MathUtils.damp(expressionParams.eyeOpen, targetExpressionParams.eyeOpen, 12, delta),
      mouthW: THREE.MathUtils.damp(expressionParams.mouthW, targetExpressionParams.mouthW, 12, delta),
      mouthH: THREE.MathUtils.damp(expressionParams.mouthH, targetExpressionParams.mouthH, 12, delta),
      mouthLift: THREE.MathUtils.damp(expressionParams.mouthLift, targetExpressionParams.mouthLift, 12, delta),
      mouthTilt: THREE.MathUtils.damp(expressionParams.mouthTilt, targetExpressionParams.mouthTilt, 12, delta),
    };
  }

  function applyFace(): void {
    blinkTimer -= 1 / 60;
    if (blinkProgress > 0) {
      blinkProgress = Math.max(0, blinkProgress - 1 / 60);
    } else if (blinkTimer <= 0) {
      blinkProgress = 0.14;
      blinkTimer = 2.3 + blinkRand * 3.4;
      blinkRand = (blinkRand * 9301 + 49297) % 1;
    }
    const blinkPhase = blinkProgress > 0 ? Math.sin((blinkProgress / 0.14) * Math.PI) : 0;
    const eyeScale = expressionParams.eyeOpen * (1 - blinkPhase * 0.93);
    for (const eye of eyeGroups) {
      eye.scale.set(1 + (1 - Math.min(1, expressionParams.eyeOpen)) * 0.1, Math.max(0.05, eyeScale), 1);
    }
    for (let index = 0; index < browGroups.length; index++) {
      const group = browGroups[index]!;
      const side = index === 0 ? -1 : 1;
      const base = browBase[index]!;
      group.position.set(base.x, base.y + expressionParams.browRaise, base.z);
      const asymmetry = currentExpression === 'confident' && side === 1 ? 0.035 : 0;
      group.rotation.z = side * expressionParams.browStern + (side === 1 ? asymmetry : 0);
    }
    mouthGroup.position.y = mouthBaseY + expressionParams.mouthLift;
    mouthGroup.rotation.z = expressionParams.mouthTilt;
    mouthGroup.scale.set(expressionParams.mouthW, expressionParams.mouthH, 1);
    mouthInterior.visible = expressionParams.mouthH > 1.02;
    mouthInterior.scale.set(0.021 * (0.8 + expressionParams.mouthW * 0.15), Math.max(0.004, (expressionParams.mouthH - 0.85) * 0.02), 0.006);
  }

  const instance: CharacterInstance = {
    root,
    rig,
    joints,
    appearance,
    frame,
    mixer,
    lod,
    get clip() { return currentClip; },
    get outfit() { return outfit; },
    setClip,
    setExpression(expression: ExpressionId) {
      if (!EXPRESSIONS[expression]) return;
      currentExpression = expression;
      targetExpressionParams = { ...EXPRESSIONS[expression] };
    },
    setOutfit,
    setAccessory(accessory: AccessoryId) {
      if (!ACCESSORY_IDS.includes(accessory)) return;
      (appearance as { accessory: AccessoryId }).accessory = accessory;
      updateBagVisibility();
    },
    setAppearance(nextAppearance: CharacterAppearance) {
      // Appearance is immutable for an instance; scenes rebuild the character when proportions change.
      (instance as { appearance: CharacterAppearance }).appearance = normalizeAppearance(nextAppearance);
    },
    reach(side, target, pole) {
      manualReach[side] = target ? target.clone() : null;
      if (pole && target) {
        solveArm(side, target, pole);
      }
    },
    update(delta: number) {
      const dt = Math.min(0.05, Math.max(0.001, delta));
      mixer.update(dt);
      applyClipIK(mixer.time);
      applyExpressionSmoothing(dt);
      applyFace();
      root.updateMatrixWorld(true);
    },
    dispose() {
      if (outfit) {
        detachGarment(outfit);
        outfit.dispose();
        outfit = null;
      }
      for (const dispose of disposeCallbacks) {
        try { dispose(); } catch { /* ignore cleanup errors */ }
      }
      for (const geometry of ownedGeometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      for (const action of actions.values()) action.stop();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      root.removeFromParent();
    },
  };

  applyFace();
  return instance;
}

export function createShopperAppearance(seed: number): CharacterAppearance {
  return seededAppearance(seed);
}

export function characterSummary(appearance: CharacterAppearance): string {
  const safe = normalizeAppearance(appearance);
  const names = {
    female: 'Female model', male: 'Male model',
  } as const;
  return `${names[safe.gender]} · ${safe.height.toFixed(2)} m · ${HAIR_STYLES.includes(safe.hairStyle) ? safe.hairStyle : 'short'}`;
}
