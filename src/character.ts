import * as THREE from 'three';
import {
  ANIMATION_LABELS,
  ACCESSORY_IDS,
  FOOTWEAR_IDS,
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
  type HairStyleId,
} from './body.ts';
import { normalizeDesign, type GarmentDesign } from './fashion.ts';
import { attachGarmentParts, buildGarment, detachGarment, type BuiltGarment } from './garments.ts';
import { hardwareMaterial, hexMix, torsoRadiusAt } from './garments-core.ts';
import { getFaceTemplate } from './faceModel.ts';
import { ClothPanel, type ClothCapsule } from './cloth.ts';
import {
  extrudePolygon,
  gridGeometry,
  limbGeometry,
  loftGeometry,
  polylineGeometry,
  transformGeometry,
  type LoftRing,
} from './garment-geometry.ts';

export interface CharacterOptions {
  lod?: 'high' | 'low';
  outfit?: GarmentDesign | null;
  clip?: AnimationClipId;
  expression?: ExpressionId;
}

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

const BASE_LEGGING_GARMENTS = new Set(['t-shirt', 'polo-shirt', 'formal-shirt', 'hoodie', 'jacket', 'blazer', 'coat']);
const BASE_TOP_GARMENTS = new Set(['jeans', 'trousers', 'shorts', 'skirt']);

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

const smooth = (value: number, min: number, max: number): number => {
  if (max <= min) return value >= max ? 1 : 0;
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

function seeded(seed: number): () => number {
  let value = (Math.floor(Math.abs(seed)) + 1) * 2654435761;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function mergeGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const expanded = geometries.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));
  let total = 0;
  for (const geometry of expanded) total += geometry.getAttribute('position').count;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  let offset = 0;
  for (const geometry of expanded) {
    const pos = geometry.getAttribute('position');
    const nor = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    positions.set(pos.array as Float32Array, offset * 3);
    if (nor) normals.set(nor.array as Float32Array, offset * 3);
    if (uv) uvs.set(uv.array as Float32Array, offset * 2);
    offset += pos.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  for (const geometry of geometries) geometry.dispose();
  return merged;
}

let skinNormalCache: THREE.Texture | null | undefined;

function getSkinNormal(): THREE.Texture | null {
  if (skinNormalCache !== undefined) return skinNormalCache;
  if (typeof document === 'undefined') {
    skinNormalCache = null;
    return null;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    skinNormalCache = null;
    return null;
  }
  const image = ctx.createImageData(size, size);
  const random = seeded(7331);
  for (let i = 0; i < size * size; i++) {
    const shade = 118 + Math.floor(random() * 20);
    image.data[i * 4] = shade;
    image.data[i * 4 + 1] = shade;
    image.data[i * 4 + 2] = 255;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 7);
  texture.needsUpdate = true;
  skinNormalCache = texture;
  return texture;
}

let skinAlbedoCache: THREE.Texture | null | undefined;

function getSkinAlbedo(): THREE.Texture | null {
  if (skinAlbedoCache !== undefined) return skinAlbedoCache;
  if (typeof document === 'undefined') {
    skinAlbedoCache = null;
    return null;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    skinAlbedoCache = null;
    return null;
  }
  const image = ctx.createImageData(size, size);
  const random = seeded(4127);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      const blotch = Math.sin(x * 0.08 + y * 0.05) * 2.2 + (random() - 0.5) * 4.5;
      image.data[index] = Math.max(0, Math.min(255, 252 + blotch));
      image.data[index + 1] = Math.max(0, Math.min(255, 248 + blotch * 0.9 - 1));
      image.data[index + 2] = Math.max(0, Math.min(255, 245 + blotch * 0.8 - 2));
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  skinAlbedoCache = texture;
  return texture;
}

let hairNormalCache: THREE.Texture | null | undefined;
let hairAlbedoCache: THREE.Texture | null | undefined;

function getHairNormal(): THREE.Texture | null {
  if (hairNormalCache !== undefined) return hairNormalCache;
  if (typeof document === 'undefined') { hairNormalCache = null; return null; }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) { hairNormalCache = null; return null; }
  const image = ctx.createImageData(size, size);
  const height = (x: number, y: number): number =>
    Math.sin((x / size) * Math.PI * 2 * 28 + Math.sin((y / size) * Math.PI * 2 * 2) * 1.1) * 0.5
    + Math.sin((x / size) * Math.PI * 2 * 60 + y * 0.04) * 0.22;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = height((x - 1 + size) % size, y);
      const right = height((x + 1) % size, y);
      const up = height(x, (y - 1 + size) % size);
      const down = height(x, (y + 1) % size);
      const dx = (right - left) * 1.1;
      const dy = (down - up) * 0.35;
      const length = Math.hypot(dx, dy, 1);
      const index = (y * size + x) * 4;
      image.data[index] = Math.round(((-dx / length) * 0.5 + 0.5) * 255);
      image.data[index + 1] = Math.round(((-dy / length) * 0.5 + 0.5) * 255);
      image.data[index + 2] = Math.round(((1 / length) * 0.5 + 0.5) * 255);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 1.1);
  texture.needsUpdate = true;
  hairNormalCache = texture;
  return texture;
}

function getHairAlbedo(): THREE.Texture | null {
  if (hairAlbedoCache !== undefined) return hairAlbedoCache;
  if (typeof document === 'undefined') { hairAlbedoCache = null; return null; }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) { hairAlbedoCache = null; return null; }
  const image = ctx.createImageData(size, size);
  const random = seeded(9917);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const streak = Math.sin((x / size) * Math.PI * 2 * 34 + Math.sin(y * 0.025) * 0.8) * 12
        + Math.sin((x / size) * Math.PI * 2 * 71 + y * 0.012) * 6;
      const grain = (random() - 0.5) * 7;
      const value = Math.max(176, Math.min(255, 234 + streak + grain));
      const index = (y * size + x) * 4;
      image.data[index] = value;
      image.data[index + 1] = Math.max(170, value - 3);
      image.data[index + 2] = Math.max(165, value - 6);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 1.1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  hairAlbedoCache = texture;
  return texture;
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

function rotationTrack(joint: string, duration: number, count: number, compute: (phase: number) => [number, number, number]): THREE.QuaternionKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    times.push(phase * duration);
    values.push(...quatFromEuler(...compute(phase)));
  }
  return new THREE.QuaternionKeyframeTrack(`${joint}.quaternion`, times, values);
}

function scalarTrack(joint: string, property: 'position[x]' | 'position[y]' | 'position[z]', duration: number, count: number, compute: (phase: number) => number): THREE.NumberKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= count; i++) {
    const phase = i / count;
    times.push(phase * duration);
    values.push(compute(phase));
  }
  return new THREE.NumberKeyframeTrack(`${joint}.${property}`, times, values);
}

function buildClips(frame: BodyFrame): ClipSet {
  const sin = (p: number, offset = 0): number => Math.sin(p * Math.PI * 2 + offset);
  const cos = (p: number, offset = 0): number => Math.cos(p * Math.PI * 2 + offset);
  const clips: ClipSet = new Map();

  // Relaxed idle with breathing, weight shift and natural arms
  const idleDur = 5.6;
  clips.set('idle', new THREE.AnimationClip('idle', idleDur, [
    rotationTrack('chest', idleDur, 12, (p) => [0.012 + 0.012 * sin(p), 0.008 * sin(p, 0.8), 0.006 * sin(p, 0.3)]),
    rotationTrack('spine', idleDur, 12, (p) => [-0.004 * sin(p), 0.01 * sin(p, 0.5), 0.012 * sin(p, 0.2)]),
    rotationTrack('pelvis', idleDur, 12, (p) => [0, 0.012 * sin(p, 0.2), 0.012 * sin(p, 0.7)]),
    rotationTrack('head', idleDur, 12, (p) => [-0.012 + 0.006 * sin(p), 0.035 * sin(p, 0.4), 0.008 * sin(p, 1.0)]),
    rotationTrack('shoulderL', idleDur, 12, (p) => [0.02, 0, -0.08 - 0.012 * sin(p)]),
    rotationTrack('shoulderR', idleDur, 12, (p) => [0.02, 0, 0.08 + 0.012 * sin(p)]),
    rotationTrack('elbowL', idleDur, 12, (p) => [-0.12 - 0.02 * sin(p), 0, -0.02]),
    rotationTrack('elbowR', idleDur, 12, (p) => [-0.12 - 0.02 * sin(p), 0, 0.02]),
    scalarTrack('bodyOffset', 'position[y]', idleDur, 12, (p) => 0.0025 * sin(p)),
    scalarTrack('bodyOffset', 'position[x]', idleDur, 12, (p) => 0.006 * sin(p, 0.5)),
  ]));

  // Natural in-place walk (foot IK drives planted contact; cadence-matched to 0.90 m/s)
  const walkDur = 1.11;
  clips.set('walk', new THREE.AnimationClip('walk', walkDur, [
    rotationTrack('pelvis', walkDur, 12, (p) => [0.012, 0.06 * sin(p), 0.026 * sin(p, 0.5)]),
    rotationTrack('spine', walkDur, 12, (p) => [0.012, -0.03 * sin(p), -0.016 * sin(p, 0.5)]),
    rotationTrack('chest', walkDur, 12, (p) => [0.018, -0.052 * sin(p), -0.01 * sin(p, 0.5)]),
    rotationTrack('head', walkDur, 12, (p) => [-0.02, 0.024 * sin(p), 0.004 * sin(p, 0.5)]),
    rotationTrack('shoulderL', walkDur, 12, (p) => [0.22 * sin(p), 0, -0.1]),
    rotationTrack('shoulderR', walkDur, 12, (p) => [-0.22 * sin(p), 0, 0.1]),
    rotationTrack('elbowL', walkDur, 12, (p) => [-0.2 - 0.14 * Math.max(0, -sin(p)), 0, 0.01]),
    rotationTrack('elbowR', walkDur, 12, (p) => [-0.2 - 0.14 * Math.max(0, sin(p)), 0, -0.01]),
    rotationTrack('ankleL', walkDur, 12, () => [0, 0, 0]),
    rotationTrack('ankleR', walkDur, 12, () => [0, 0, 0]),
    scalarTrack('bodyOffset', 'position[y]', walkDur, 12, (p) => 0.009 * Math.abs(sin(p, 0.2))),
    scalarTrack('bodyOffset', 'position[x]', walkDur, 12, (p) => 0.012 * sin(p, 0.2)),
  ]));

  // Dynamic run
  const runDur = 0.72;
  clips.set('run', new THREE.AnimationClip('run', runDur, [
    rotationTrack('pelvis', runDur, 12, (p) => [0.02, 0.09 * sin(p), 0.03 * sin(p, 0.5)]),
    rotationTrack('spine', runDur, 12, (p) => [0.055, -0.05 * sin(p), -0.02 * sin(p, 0.5)]),
    rotationTrack('chest', runDur, 12, (p) => [0.05, -0.07 * sin(p), -0.015 * sin(p, 0.5)]),
    rotationTrack('head', runDur, 12, (p) => [-0.075, 0.025 * sin(p), 0]),
    rotationTrack('shoulderL', runDur, 12, (p) => [0.05 + 0.62 * sin(p), 0, -0.15]),
    rotationTrack('shoulderR', runDur, 12, (p) => [0.05 - 0.62 * sin(p), 0, 0.15]),
    rotationTrack('elbowL', runDur, 12, (p) => [-1.12 - 0.22 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('elbowR', runDur, 12, (p) => [-1.12 - 0.22 * Math.max(0, sin(p)), 0, 0]),
    scalarTrack('bodyOffset', 'position[y]', runDur, 24, (p) => 0.026 * Math.abs(sin(p, 0.2)) + 0.008),
  ]));

  // Seated pose with relaxed hands
  const sitDur = 4.8;
  const sitBase = frame.hipJointY - 0.47;
  clips.set('sit', new THREE.AnimationClip('sit', sitDur, [
    rotationTrack('hipL', sitDur, 8, (p) => [-1.44 + 0.006 * sin(p), 0.05, -0.04]),
    rotationTrack('hipR', sitDur, 8, (p) => [-1.44 + 0.006 * sin(p), -0.05, 0.04]),
    rotationTrack('kneeL', sitDur, 8, () => [1.36, 0, 0]),
    rotationTrack('kneeR', sitDur, 8, () => [1.36, 0, 0]),
    rotationTrack('ankleL', sitDur, 8, () => [-0.04, 0, 0]),
    rotationTrack('ankleR', sitDur, 8, () => [-0.04, 0, 0]),
    rotationTrack('spine', sitDur, 8, (p) => [0.015, 0, 0.005 * sin(p)]),
    rotationTrack('chest', sitDur, 8, (p) => [0.012 + 0.008 * sin(p), 0, 0]),
    rotationTrack('head', sitDur, 8, (p) => [-0.015, 0.05 * sin(p, 0.4), 0.01]),
    rotationTrack('shoulderL', sitDur, 8, () => [-0.04, 0, -0.13]),
    rotationTrack('shoulderR', sitDur, 8, () => [-0.04, 0, 0.13]),
    rotationTrack('elbowL', sitDur, 8, () => [-0.55, 0, 0.04]),
    rotationTrack('elbowR', sitDur, 8, () => [-0.55, 0, -0.04]),
    scalarTrack('bodyOffset', 'position[y]', sitDur, 4, () => sitBase),
  ]));

  // Runway turn / pivot
  const turnDur = 2.4;
  clips.set('turn', new THREE.AnimationClip('turn', turnDur, [
    new THREE.QuaternionKeyframeTrack('bodyOffset.quaternion', [0, 0.6, 1.2, 1.8, 2.4], [
      ...quatFromEuler(0, 0, 0), ...quatFromEuler(0, Math.PI * 0.28, 0),
      ...quatFromEuler(0, Math.PI * 0.55, 0), ...quatFromEuler(0, Math.PI * 0.28, 0),
      ...quatFromEuler(0, 0, 0),
    ]),
    rotationTrack('pelvis', turnDur, 12, (p) => [0, 0.06 * sin(p * 2), 0.025 * sin(p * 4)]),
    rotationTrack('chest', turnDur, 12, (p) => [0, -0.09 * sin(p * 2), 0]),
    rotationTrack('head', turnDur, 12, (p) => [0, 0.16 * Math.sin(p * Math.PI), 0.02]),
    rotationTrack('hipL', turnDur, 12, (p) => [-0.14 * Math.abs(sin(p * 2)), 0, 0.02]),
    rotationTrack('hipR', turnDur, 12, (p) => [0.14 * Math.abs(sin(p * 2)), 0, -0.02]),
    rotationTrack('kneeL', turnDur, 12, (p) => [0.18 * Math.abs(sin(p * 2)), 0, 0]),
    rotationTrack('kneeR', turnDur, 12, (p) => [0.18 * Math.abs(sin(p * 2)), 0, 0]),
    rotationTrack('shoulderL', turnDur, 12, (p) => [0.09 * sin(p * 2), 0, -0.11]),
    rotationTrack('shoulderR', turnDur, 12, (p) => [-0.09 * sin(p * 2), 0, 0.11]),
  ]));

  // Boutique shopping / inspecting a rail
  const shopDur = 3.6;
  clips.set('shop', new THREE.AnimationClip('shop', shopDur, [
    rotationTrack('pelvis', shopDur, 10, (p) => [0, 0.1 + 0.02 * sin(p), 0.02]),
    rotationTrack('spine', shopDur, 10, (p) => [0.015, -0.02, 0.008 * sin(p)]),
    rotationTrack('chest', shopDur, 10, (p) => [0.02, -0.03, 0.006 * sin(p)]),
    rotationTrack('head', shopDur, 10, (p) => [0.08, -0.18 + 0.06 * sin(p), 0.025]),
    rotationTrack('shoulderL', shopDur, 10, () => [0.04, 0, -0.16]),
    rotationTrack('elbowL', shopDur, 10, (p) => [-0.38 - 0.03 * sin(p), 0, 0]),
    rotationTrack('hipL', shopDur, 10, (p) => [-0.07 * sin(p), 0, 0.02]),
    rotationTrack('hipR', shopDur, 10, (p) => [0.07 * sin(p), 0, -0.02]),
    rotationTrack('kneeL', shopDur, 10, (p) => [0.09 + 0.08 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', shopDur, 10, (p) => [0.09 + 0.08 * Math.max(0, sin(p)), 0, 0]),
    scalarTrack('bodyOffset', 'position[x]', shopDur, 10, (p) => 0.012 * sin(p)),
  ]));

  // Holding shopping bags with relaxed wrists
  const bagsDur = 1.3;
  clips.set('holdBags', new THREE.AnimationClip('holdBags', bagsDur, [
    rotationTrack('pelvis', bagsDur, 10, (p) => [0, 0.04 * sin(p), 0.016 * sin(p, 0.5)]),
    rotationTrack('chest', bagsDur, 10, (p) => [0.01, -0.035 * sin(p), 0]),
    rotationTrack('head', bagsDur, 10, (p) => [-0.01, 0.03 * sin(p), 0]),
    rotationTrack('shoulderL', bagsDur, 10, (p) => [0.04 + 0.05 * sin(p), 0, -0.16]),
    rotationTrack('shoulderR', bagsDur, 10, (p) => [0.04 - 0.05 * sin(p), 0, 0.16]),
    rotationTrack('elbowL', bagsDur, 10, () => [-0.2, 0, -0.02]),
    rotationTrack('elbowR', bagsDur, 10, () => [-0.2, 0, 0.02]),
    rotationTrack('hipL', bagsDur, 10, (p) => [-0.26 * sin(p), 0, 0.02]),
    rotationTrack('hipR', bagsDur, 10, (p) => [0.26 * sin(p), 0, -0.02]),
    rotationTrack('kneeL', bagsDur, 10, (p) => [0.07 + 0.44 * Math.max(0, -sin(p)), 0, 0]),
    rotationTrack('kneeR', bagsDur, 10, (p) => [0.07 + 0.44 * Math.max(0, sin(p)), 0, 0]),
    scalarTrack('bodyOffset', 'position[y]', bagsDur, 10, (p) => 0.008 * Math.abs(sin(p, 0.3))),
  ]));

  // Examining a garment on the rail (hands IK)
  const examineDur = 3.4;
  clips.set('examine', new THREE.AnimationClip('examine', examineDur, [
    rotationTrack('spine', examineDur, 8, (p) => [0.01, 0, 0.004 * sin(p)]),
    rotationTrack('chest', examineDur, 8, (p) => [0.018, 0.012 * sin(p), 0]),
    rotationTrack('head', examineDur, 8, (p) => [0.17 + 0.015 * sin(p), 0.07 * sin(p, 0.5), 0.018]),
    rotationTrack('hipL', examineDur, 8, (p) => [0, 0, 0.02 + 0.004 * sin(p)]),
    rotationTrack('hipR', examineDur, 8, (p) => [0, 0, -0.02 - 0.004 * sin(p)]),
    rotationTrack('kneeL', examineDur, 8, () => [0.04, 0, 0]),
    rotationTrack('kneeR', examineDur, 8, () => [0.04, 0, 0]),
    rotationTrack('shoulderL', examineDur, 8, () => [-0.2, 0, -0.12]),
    rotationTrack('shoulderR', examineDur, 8, () => [-0.2, 0, 0.12]),
    scalarTrack('bodyOffset', 'position[y]', examineDur, 8, (p) => 0.0015 * sin(p)),
  ]));

  // Editorial fashion pose (right hand on hip via IK, contrapposto stance)
  const poseDur = 5.2;
  clips.set('pose', new THREE.AnimationClip('pose', poseDur, [
    rotationTrack('pelvis', poseDur, 12, (p) => [0.01, -0.05, 0.05 + 0.004 * sin(p)]),
    rotationTrack('spine', poseDur, 12, (p) => [-0.012, 0.015, -0.035 + 0.003 * sin(p)]),
    rotationTrack('chest', poseDur, 12, (p) => [-0.01 + 0.008 * sin(p), 0.025, -0.015]),
    rotationTrack('head', poseDur, 12, (p) => [-0.035 + 0.008 * sin(p), 0.16 + 0.025 * sin(p, 0.4), 0.055]),
    rotationTrack('hipL', poseDur, 12, (p) => [-0.04 + 0.006 * sin(p), 0, 0.065]),
    rotationTrack('hipR', poseDur, 12, (p) => [-0.12 - 0.006 * sin(p), -0.05, -0.025]),
    rotationTrack('kneeL', poseDur, 12, () => [0.04, 0, 0]),
    rotationTrack('kneeR', poseDur, 12, (p) => [0.2 + 0.008 * sin(p), 0, 0]),
    rotationTrack('ankleR', poseDur, 12, () => [-0.12, 0, 0]),
    rotationTrack('shoulderL', poseDur, 12, (p) => [-0.02 + 0.015 * sin(p), 0, -0.2 + 0.012 * sin(p)]),
    rotationTrack('elbowL', poseDur, 12, (p) => [-0.3 + 0.02 * sin(p), 0, -0.05]),
    scalarTrack('bodyOffset', 'position[x]', poseDur, 12, (p) => 0.018 + 0.002 * sin(p)),
    scalarTrack('bodyOffset', 'position[y]', poseDur, 12, (p) => 0.0015 * sin(p)),
  ]));

  // Professional catwalk: controlled hip/shoulder counter-rotation, confident posture
  const runwayDur = 0.95;
  clips.set('runway', new THREE.AnimationClip('runway', runwayDur, [
    rotationTrack('pelvis', runwayDur, 14, (p) => [0.008, 0.06 * sin(p), 0.034 * sin(p, 0.5)]),
    rotationTrack('spine', runwayDur, 14, (p) => [-0.018, -0.03 * sin(p), -0.02 * sin(p, 0.5)]),
    rotationTrack('chest', runwayDur, 14, (p) => [-0.02, -0.05 * sin(p), -0.014 * sin(p, 0.5)]),
    rotationTrack('neck', runwayDur, 14, () => [-0.01, 0, 0]),
    rotationTrack('head', runwayDur, 14, (p) => [-0.025, 0.018 * sin(p), 0.008]),
    rotationTrack('shoulderL', runwayDur, 14, (p) => [0.04 + 0.16 * sin(p), 0, -0.1]),
    rotationTrack('shoulderR', runwayDur, 14, (p) => [0.04 - 0.16 * sin(p), 0, 0.1]),
    rotationTrack('elbowL', runwayDur, 14, (p) => [-0.16 - 0.08 * Math.max(0, -sin(p)), 0, -0.01]),
    rotationTrack('elbowR', runwayDur, 14, (p) => [-0.16 - 0.08 * Math.max(0, sin(p)), 0, 0.01]),
    rotationTrack('ankleL', runwayDur, 14, (p) => [-0.08 * sin(p, 0.5), 0, 0]),
    rotationTrack('ankleR', runwayDur, 14, (p) => [0.08 * sin(p, 0.5), 0, 0]),
    scalarTrack('bodyOffset', 'position[x]', runwayDur, 14, (p) => 0.01 * sin(p, 0.2)),
    scalarTrack('bodyOffset', 'position[y]', runwayDur, 14, (p) => 0.005 * Math.abs(sin(p, 0.2))),
  ]));

  for (const clip of clips.values()) clip.optimize();
  return clips;
}

function getClips(frame: BodyFrame): ClipSet {
  const key = `${Math.round(frame.hipJointY * 100)}:${Math.round(frame.chestY * 100)}:${Math.round(frame.waistY * 100)}`;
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
  smile: { browRaise: 0.0025, browStern: -0.016, eyeOpen: 0.88, mouthW: 1.16, mouthH: 0.98, mouthLift: 0.004, mouthTilt: 0 },
  confident: { browRaise: 0.0015, browStern: 0.04, eyeOpen: 0.86, mouthW: 1.04, mouthH: 0.88, mouthLift: 0.002, mouthTilt: 0.055 },
  surprised: { browRaise: 0.013, browStern: -0.035, eyeOpen: 1.2, mouthW: 0.74, mouthH: 1.42, mouthLift: -0.001, mouthTilt: 0 },
  serious: { browRaise: -0.004, browStern: 0.15, eyeOpen: 0.82, mouthW: 0.94, mouthH: 0.72, mouthLift: -0.001, mouthTilt: 0 },
};

export function createCharacter(
  appearanceInput: Partial<CharacterAppearance> | CharacterAppearance = defaultAppearance(),
  options: CharacterOptions = {},
): CharacterInstance {
  const appearance = normalizeAppearance(appearanceInput);
  const frame = bodyFrame(appearance);
  const lod = options.lod ?? 'high';
  const seg = lod === 'high' ? 30 : 18;
  const smallSeg = lod === 'high' ? 18 : 10;
  const root = new THREE.Group();
  root.name = 'character-root';
  root.scale.setScalar(frame.rootScale);
  const rig = new THREE.Group();
  rig.name = 'bodyOffset';
  root.add(rig);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => { ownedGeometries.push(geometry); return geometry; };
  const ownMaterial = <T extends THREE.Material>(material: T): T => { ownedMaterials.push(material); return material; };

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
  const joints: Record<AnchorId, THREE.Bone | THREE.Group> = { root: rig, pelvis, spine, chest, neck, head } as Record<AnchorId, THREE.Bone | THREE.Group>;

  for (const side of ['L', 'R'] as const) {
    const sp = frame.anchor[`shoulder${side}`];
    const ep = frame.anchor[`elbow${side}`];
    const wp = frame.anchor[`wrist${side}`];
    const shoulder = addBone(`shoulder${side}`, chest, sp.x, sp.y - frame.chestY, sp.z);
    const elbow = addBone(`elbow${side}`, shoulder, ep.x - sp.x, ep.y - sp.y, ep.z - sp.z);
    const wrist = addBone(`wrist${side}`, elbow, wp.x - ep.x, wp.y - ep.y, wp.z - ep.z);
    joints[`shoulder${side}`] = shoulder;
    joints[`elbow${side}`] = elbow;
    joints[`wrist${side}`] = wrist;
    const hp = frame.anchor[`hip${side}`];
    const kp = frame.anchor[`knee${side}`];
    const ap = frame.anchor[`ankle${side}`];
    const hip = addBone(`hip${side}`, pelvis, hp.x, hp.y - frame.pelvisY, hp.z);
    const knee = addBone(`knee${side}`, hip, kp.x - hp.x, kp.y - hp.y, kp.z - hp.z);
    const ankle = addBone(`ankle${side}`, knee, ap.x - kp.x, ap.y - kp.y, ap.z - kp.z);
    joints[`hip${side}`] = hip;
    joints[`knee${side}`] = knee;
    joints[`ankle${side}`] = ankle;
  }

  const skinColor = SKIN_TONES[appearance.skinTone] ?? SKIN_TONES[2]!;
  const skinNormal = getSkinNormal();
  const skinAlbedo = getSkinAlbedo();
  const skinMaterial = ownMaterial(makeMaterial(skinColor, 0.58, 0, {
    sheen: 0.12,
    sheenColor: new THREE.Color(hexMix(skinColor, '#ffe4d4', 0.28)),
    sheenRoughness: 0.82,
    clearcoat: 0.025,
    clearcoatRoughness: 0.68,
    envMapIntensity: 0.5,
    ...(skinAlbedo ? { map: skinAlbedo } : {}),
    ...(skinNormal ? { normalMap: skinNormal, normalScale: new THREE.Vector2(0.1, 0.1) } : {}),
  }));
  skinMaterial.name = 'skin';
  const skinShadeMaterial = ownMaterial(makeMaterial(hexMix(skinColor, '#5e2f24', 0.3), 0.6));
  const hairNormal = getHairNormal();
  const hairAlbedo = getHairAlbedo();
  const hairMaterial = ownMaterial(makeMaterial(appearance.hairColor, 0.66, 0.01, {
    sheen: 0.3,
    sheenColor: new THREE.Color(hexMix(appearance.hairColor, '#e2c39a', 0.3)),
    sheenRoughness: 0.55,
    clearcoat: 0.03,
    clearcoatRoughness: 0.6,
    envMapIntensity: 0.35,
    anisotropy: 0.6,
    anisotropyRotation: Math.PI * 0.5,
    side: THREE.DoubleSide,
    ...(hairAlbedo ? { map: hairAlbedo } : {}),
    ...(hairNormal ? { normalMap: hairNormal, normalScale: new THREE.Vector2(0.16, 0.16) } : {}),
  }));
  const hairShine = ownMaterial(makeMaterial(hexMix(appearance.hairColor, '#f0d7ae', 0.24), 0.3, 0.02, { sheen: 0.6, clearcoat: 0.22, anisotropy: 0.7, anisotropyRotation: Math.PI * 0.5, side: THREE.DoubleSide }));
  const browMaterial = ownMaterial(makeMaterial(hexMix(appearance.hairColor, '#120d0a', 0.28), 0.64, 0, { side: THREE.DoubleSide }));
  const lashMaterial = ownMaterial(makeMaterial(hexMix(appearance.hairColor, '#080605', 0.35), 0.55));
  const eyeWhiteMaterial = ownMaterial(makeMaterial('#f3f0ea', 0.16, 0, { clearcoat: 0.5, clearcoatRoughness: 0.14 }));
  const irisMaterial = ownMaterial(makeMaterial(appearance.eyeColor, 0.18, 0, { clearcoat: 0.55, clearcoatRoughness: 0.1 }));
  const pupilMaterial = ownMaterial(makeMaterial('#0c0b0b', 0.12, 0, { clearcoat: 0.45 }));
  const lipColor = hexMix(skinColor, appearance.gender === 'female' ? '#9d4a53' : '#8a5750', appearance.gender === 'female' ? 0.36 : 0.2);
  const lipMaterial = ownMaterial(makeMaterial(lipColor, 0.42, 0, { sheen: 0.28, sheenColor: new THREE.Color('#ffd8d3'), clearcoat: 0.12, clearcoatRoughness: 0.4, side: THREE.DoubleSide }));
  const nailMaterial = ownMaterial(makeMaterial(hexMix(skinColor, '#fff1e6', 0.3), 0.3, 0, { clearcoat: 0.38, clearcoatRoughness: 0.2 }));
  const mouthInteriorMat = ownMaterial(makeMaterial('#3c2021', 0.6));

  const leggingMaterial = ownMaterial(makeMaterial('#303734', 0.86, 0.01, { sheen: 0.14, sheenColor: new THREE.Color('#718278') }));
  const baseTopMaterial = ownMaterial(makeMaterial('#ece4d7', 0.84, 0.01, { sheen: 0.12 }));
  const underwearMaterial = ownMaterial(makeMaterial('#e7dfd2', 0.85));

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

  function bindSkinned(geometry: THREE.BufferGeometry, material: THREE.Material, bones: THREE.Bone[], name: string): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    rig.add(mesh);
    root.updateMatrixWorld(true);
    const bind = mesh.matrixWorld.clone();
    mesh.bind(new THREE.Skeleton(bones), bind);
    return mesh;
  }

  function setSkinWeights(
    geometry: THREE.BufferGeometry,
    weightFor: (x: number, y: number, z: number) => number[],
  ): void {
    const pos = geometry.getAttribute('position');
    const indices: number[] = [];
    const weights: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const w = weightFor(pos.getX(i), pos.getY(i), pos.getZ(i));
      const sorted = w.map((weight, index) => ({ weight, index })).sort((a, b) => b.weight - a.weight);
      const total = sorted.reduce((sum, item) => sum + item.weight, 0) || 1;
      indices.push(sorted[0]!.index, sorted[1]?.index ?? 0, 0, 0);
      weights.push(sorted[0]!.weight / total, (sorted[1]?.weight ?? 0) / total, 0, 0);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  }

  // ---------------------------------- Body ----------------------------------
  const torsoRings: LoftRing[] = [];
  const torsoBottom = frame.hipJointY - 0.075;
  const torsoTop = frame.shoulderY + 0.045;
  for (let i = 0; i <= 18; i++) {
    const y = THREE.MathUtils.lerp(torsoBottom, torsoTop, i / 18);
    const radius = torsoRadiusAt(frame, y, -0.009, 0);
    torsoRings.push({ y, rx: radius.rx, rz: radius.rz });
  }
  const torsoGeometry = ownGeometry(loftGeometry(torsoRings, { segments: seg + 6 }));
  setSkinWeights(torsoGeometry, (_x, y) => {
    const toSpine = smooth(y, frame.pelvisY + 0.01, frame.waistY + 0.03);
    const toChest = smooth(y, frame.chestY - 0.1, frame.chestY + 0.04);
    return [1 - toSpine, toSpine * (1 - toChest), toSpine * toChest];
  });
  const torsoMesh = bindSkinned(torsoGeometry, skinMaterial, [pelvis, spine, chest], 'skinned-torso');

  // Base layer tank top (skinned torso copy, shown under open/bottom-only looks)
  const baseTopGeo = ownGeometry(loftGeometry(
    Array.from({ length: 14 }, (_, index) => {
      const y = THREE.MathUtils.lerp(frame.waistY - 0.035, frame.shoulderY + 0.032, index / 13);
      const radius = torsoRadiusAt(frame, y, -0.002, 0);
      if (y > frame.shoulderY + 0.005) return { y, rx: radius.rx * 0.72 + 0.012, rz: radius.rz * 0.76 + 0.008 };
      return { y, rx: radius.rx + 0.001, rz: radius.rz + 0.001 };
    }),
    { segments: seg },
  ));
  setSkinWeights(baseTopGeo, (_x, y) => {
    const toSpine = smooth(y, frame.pelvisY + 0.01, frame.waistY + 0.03);
    const toChest = smooth(y, frame.chestY - 0.1, frame.chestY + 0.04);
    return [1 - toSpine, toSpine * (1 - toChest), toSpine * toChest];
  });
  const baseTopMesh = bindSkinned(baseTopGeo, baseTopMaterial, [pelvis, spine, chest], 'base-top');
  baseTopMesh.visible = false;

  // High-waisted hips for the base leggings so no skin shows between the legs or under top-only garments
  const leggingHipGeo = ownGeometry(loftGeometry(
    Array.from({ length: 12 }, (_, index) => {
      const y = THREE.MathUtils.lerp(frame.hipJointY - 0.08, frame.waistY + 0.025, index / 11);
      const radius = torsoRadiusAt(frame, y, 0.0025, 0);
      return { y, rx: radius.rx, rz: radius.rz };
    }), { segments: seg + 4 },
  ));
  setSkinWeights(leggingHipGeo, (_x, y) => {
    const toSpine = smooth(y, frame.pelvisY - 0.01, frame.waistY + 0.02);
    return [1 - toSpine, toSpine, 0];
  });
  const leggingHipMesh = bindSkinned(leggingHipGeo, leggingMaterial, [pelvis, spine, chest], 'base-legging-hip');
  leggingHipMesh.visible = false;

  // Smooth continuous skinned arms and legs
  const baseArm = frame.upperArmRadius;
  const armProfile = (t: number): { rx: number; rz: number } => {
    const keys: Array<[number, number, number]> = [
      [0, 1.14, 1.18], [0.09, 1.12, 1.15], [0.28, 0.98, 1.02], [0.46, 0.82, 0.84],
      [0.53, 0.76, 0.78], [0.62, 0.82, 0.84], [0.78, 0.86, 0.88], [0.92, 0.62, 0.68], [1, 0.56, 0.62],
    ];
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, a0, b0] = keys[i]!;
      const [t1, a1, b1] = keys[i + 1]!;
      if (t <= t1) {
        const k = smooth(t, t0, t1);
        return { rx: baseArm * THREE.MathUtils.lerp(a0, a1, k), rz: baseArm * THREE.MathUtils.lerp(b0, b1, k) };
      }
    }
    return { rx: baseArm * 0.56, rz: baseArm * 0.62 };
  };
  const baseThigh = frame.thighRadius;
  const legProfile = (t: number, extra = 0): { rx: number; rz: number } => {
    const keys: Array<[number, number, number]> = [
      [0, 1.06, 1.12], [0.16, 1.02, 1.04], [0.38, 0.86, 0.9], [0.52, 0.64, 0.7],
      [0.56, 0.61, 0.67], [0.66, 0.76, 0.84], [0.76, 0.66, 0.72], [0.9, 0.48, 0.54], [1, 0.4, 0.46],
    ];
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, a0, b0] = keys[i]!;
      const [t1, a1, b1] = keys[i + 1]!;
      if (t <= t1) {
        const k = smooth(t, t0, t1);
        return {
          rx: baseThigh * THREE.MathUtils.lerp(a0, a1, k) + extra,
          rz: baseThigh * THREE.MathUtils.lerp(b0, b1, k) + extra,
        };
      }
    }
    return { rx: baseThigh * 0.4 + extra, rz: baseThigh * 0.46 + extra };
  };

  const legMeshes: THREE.SkinnedMesh[] = [];
  const leggingMeshes: THREE.SkinnedMesh[] = [];
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? -1 : 1;
    const shoulderPoint = frame.anchor[`shoulder${side}`];
    const elbowPoint = frame.anchor[`elbow${side}`];
    const wristPoint = frame.anchor[`wrist${side}`];
    const topY = frame.shoulderY + 0.064;
    const bottomY = wristPoint.y - 0.004;
    const armRings: LoftRing[] = [];
    const armLevels = lod === 'high' ? 24 : 14;
    const armJoinY = frame.shoulderY - 0.015;
    for (let i = 0; i <= armLevels; i++) {
      const y = THREE.MathUtils.lerp(bottomY, topY, i / armLevels);
      const t = (topY - y) / Math.max(1e-4, topY - bottomY);
      const baseCxAtShoulder = shoulderPoint.x - sign * 0.012;
      let cx: number;
      let cz: number;
      if (y >= elbowPoint.y) {
        const f = (armJoinY - y) / Math.max(1e-4, armJoinY - elbowPoint.y);
        const cf = Math.max(0, Math.min(1, f));
        cx = THREE.MathUtils.lerp(baseCxAtShoulder, elbowPoint.x, smooth(cf, 0, 1));
        cz = THREE.MathUtils.lerp(0, elbowPoint.z, cf);
      } else {
        const f = smooth((elbowPoint.y - y) / Math.max(1e-4, elbowPoint.y - bottomY), 0, 1);
        cx = THREE.MathUtils.lerp(elbowPoint.x, wristPoint.x, f);
        cz = THREE.MathUtils.lerp(elbowPoint.z, wristPoint.z, f);
      }
      let r = armProfile(Math.min(1, Math.max(0, (frame.shoulderY + 0.02 - y) / Math.max(1e-4, frame.shoulderY + 0.02 - bottomY))));
      if (y > armJoinY) {
        const dome = Math.max(0, Math.min(1, (y - armJoinY) / Math.max(1e-4, topY - armJoinY)));
        const shrink = 1 - Math.pow(dome, 1.35) * 0.9;
        r = { rx: r.rx * shrink, rz: r.rz * shrink };
        cx -= sign * dome * 0.03;
        cz = THREE.MathUtils.lerp(cz, -0.004, dome);
      }
      armRings.push({ y, rx: r.rx, rz: r.rz, cx, cz });
    }
    const armGeo = ownGeometry(loftGeometry(armRings, { segments: lod === 'high' ? 28 : 16 }));
    const shoulderY = shoulderPoint.y;
    const wristY = wristPoint.y;
    setSkinWeights(armGeo, (_x, y) => {
      const t = (shoulderY + 0.02 - y) / Math.max(1e-4, shoulderY + 0.02 - wristY);
      const tElbow = frame.upperArmLength / Math.max(1e-4, frame.upperArmLength + frame.lowerArmLength);
      const wElbow = smooth(t, tElbow - 0.12, tElbow + 0.09);
      return [1 - wElbow, wElbow, 0];
    });
    bindSkinned(armGeo, skinMaterial, [joints[`shoulder${side}`] as THREE.Bone, joints[`elbow${side}`] as THREE.Bone, joints[`wrist${side}`] as THREE.Bone], `arm-${side}`);

    const hipPoint = frame.anchor[`hip${side}`];
    const kneePoint = frame.anchor[`knee${side}`];
    const anklePoint = frame.anchor[`ankle${side}`];
    const legTopY = frame.hipJointY + 0.075;
    const legBottomY = anklePoint.y + 0.005;
    const buildLegRings = (extra: number): LoftRing[] => {
      const rings: LoftRing[] = [];
      const levels = lod === 'high' ? 22 : 14;
      for (let i = 0; i <= levels; i++) {
        const y = THREE.MathUtils.lerp(legBottomY, legTopY, i / levels);
        const t = (legTopY - y) / Math.max(1e-4, legTopY - legBottomY);
        let cx: number;
        let cz: number;
        if (y >= kneePoint.y) {
          const f = smooth((legTopY - y) / Math.max(1e-4, legTopY - kneePoint.y), 0, 1);
          cx = THREE.MathUtils.lerp(hipPoint.x * 0.99, kneePoint.x, f);
          cz = THREE.MathUtils.lerp(0, kneePoint.z, f);
        } else {
          const f = smooth((kneePoint.y - y) / Math.max(1e-4, kneePoint.y - legBottomY), 0, 1);
          cx = THREE.MathUtils.lerp(kneePoint.x, anklePoint.x, f);
          cz = THREE.MathUtils.lerp(kneePoint.z, anklePoint.z, f);
        }
        const r = legProfile(t, extra);
        rings.push({ y, rx: r.rx, rz: r.rz, cx, cz });
      }
      return rings;
    };
    const legGeo = ownGeometry(loftGeometry(buildLegRings(0), { segments: lod === 'high' ? 22 : 14 }));
    const hipY = hipPoint.y;
    const kneeY = kneePoint.y;
    setSkinWeights(legGeo, (_x, y) => {
      const t = (hipY - y) / Math.max(1e-4, hipY - kneeY);
      const wKnee = smooth(t, 0.84, 1.1);
      return [1 - wKnee, wKnee, 0];
    });
    const legMesh = bindSkinned(legGeo, skinMaterial, [joints[`hip${side}`] as THREE.Bone, joints[`knee${side}`] as THREE.Bone, joints[`ankle${side}`] as THREE.Bone], `leg-${side}`);
    legMeshes.push(legMesh);

    const leggingGeo = ownGeometry(loftGeometry(buildLegRings(0.0065), { segments: lod === 'high' ? 18 : 12 }));
    setSkinWeights(leggingGeo, (_x, y) => {
      const t = (hipY - y) / Math.max(1e-4, hipY - kneeY);
      const wKnee = smooth(t, 0.84, 1.1);
      return [1 - wKnee, wKnee, 0];
    });
    const leggingMesh = bindSkinned(leggingGeo, leggingMaterial, [joints[`hip${side}`] as THREE.Bone, joints[`knee${side}`] as THREE.Bone, joints[`ankle${side}`] as THREE.Bone], `base-legging-${side}`);
    leggingMesh.visible = false;
    leggingMeshes.push(leggingMesh);
    if (side === 'L') leggingMeshes.push(leggingHipMesh);

    buildHand(joints[`wrist${side}`] as THREE.Bone, side, sign);
    buildFootwear(joints[`ankle${side}`] as THREE.Bone, side, sign);
  }

  // Neck
  {
    const neckBottomY = frame.shoulderY + 0.005 - frame.neckY;
    const neckTopY = frame.headY - frame.headRadiusY + 0.045 - frame.neckY;
    const rings: LoftRing[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const y = THREE.MathUtils.lerp(neckBottomY, neckTopY, t);
      const base = 0.058 * (1 - t) + 0.043 * t;
      rings.push({ y, rx: base, rz: base * 1.02, cz: -0.004 + t * 0.006 });
    }
    addMesh(neck, loftGeometry(rings, { segments: smallSeg + 4 }), skinMaterial, 0, 0, 0);
  }

  // Briefs / modesty layer when no outfit
  const underwearGroup = new THREE.Group();
  underwearGroup.name = 'underwear';
  rig.add(underwearGroup);
  {
    const briefs = addMesh(underwearGroup, loftGeometry([
      { y: frame.hipJointY - 0.04, rx: frame.hipHalfX * 0.92, rz: frame.hipZ * 0.92 },
      { y: frame.pelvisY + 0.02, rx: frame.hipHalfX * 0.96, rz: frame.hipZ * 0.96 },
    ], { segments: 26 }), underwearMaterial);
    briefs.name = 'briefs';
  }

  // ---------------------------------- Hands ---------------------------------
  function buildHand(wristBone: THREE.Bone, side: 'L' | 'R', sign: number): void {
    const palmRings: LoftRing[] = [];
    const steps = 5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = THREE.MathUtils.lerp(-0.092, 0.002, t);
      const rx = THREE.MathUtils.lerp(0.0125, 0.0155, Math.sin(t * Math.PI)) + (t < 0.2 ? 0.002 : 0);
      const rz = THREE.MathUtils.lerp(0.04, 0.026, Math.pow(t, 1.4));
      palmRings.push({ y, rx, rz });
    }
    addMesh(wristBone, loftGeometry(palmRings, { segments: lod === 'high' ? 20 : 12 }), skinMaterial);
    const fingerZ = [0.029, 0.009, -0.011, -0.03];
    const fingerLengths = [0.069, 0.078, 0.071, 0.057];
    const curlSign = -sign; // curl toward body/palm
    for (let f = 0; f < 4; f++) {
      const baseZ = fingerZ[f]! + 0.002;
      const len = fingerLengths[f]! * (appearance.gender === 'male' ? 1.06 : 1);
      const base = new THREE.Vector3(curlSign * 0.002, -0.082, baseZ);
      const p1 = base.clone().add(new THREE.Vector3(curlSign * 0.004, -len * 0.42, 0.002));
      const p2 = p1.clone().add(new THREE.Vector3(curlSign * 0.008, -len * 0.33, -0.001));
      const p3 = p2.clone().add(new THREE.Vector3(curlSign * 0.006, -len * 0.25, -0.002));
      if (lod === 'low') {
        addMesh(wristBone, limbGeometry(base, p2, 0.0082, 0.0062, { segments: 8, rings: 3, widthScale: 1.02, depthScale: 0.94 }), skinMaterial);
        continue;
      }
      addMesh(wristBone, limbGeometry(base, p1, 0.0088, 0.008, { segments: 10, rings: 3, widthScale: 1.03, depthScale: 0.94 }), skinMaterial);
      addMesh(wristBone, limbGeometry(p1, p2, 0.008, 0.007, { segments: 10, rings: 3, widthScale: 1.02, depthScale: 0.92 }), skinMaterial);
      addMesh(wristBone, limbGeometry(p2, p3, 0.007, 0.0055, { segments: 10, rings: 3, widthScale: 1.02, depthScale: 0.9 }), skinMaterial);
      const nail = addMesh(wristBone, new THREE.SphereGeometry(0.0048, 8, 6), nailMaterial, p3.x + sign * 0.004, p3.y + 0.006, p3.z);
      nail.scale.set(0.32, 1.15, 0.85);
    }
    const thumbBase = new THREE.Vector3(curlSign * 0.01, -0.025, 0.03);
    const thumbMid = new THREE.Vector3(curlSign * 0.024, -0.058, 0.048);
    const thumbTip = new THREE.Vector3(curlSign * 0.034, -0.088, 0.055);
    if (lod === 'high') {
      addMesh(wristBone, limbGeometry(thumbBase, thumbMid, 0.0118, 0.0102, { segments: 10, rings: 3 }), skinMaterial);
      addMesh(wristBone, limbGeometry(thumbMid, thumbTip, 0.0102, 0.0078, { segments: 10, rings: 3 }), skinMaterial);
      const nail = addMesh(wristBone, new THREE.SphereGeometry(0.0052, 8, 6), nailMaterial, thumbTip.x + sign * 0.003, thumbTip.y + 0.005, thumbTip.z + 0.004);
      nail.scale.set(0.85, 1.1, 0.35);
    } else {
      addMesh(wristBone, limbGeometry(thumbBase, thumbTip, 0.0112, 0.008, { segments: 8, rings: 2 }), skinMaterial);
    }
  }

  // --------------------------------- Footwear --------------------------------
  function buildFootwear(ankleBone: THREE.Bone, side: 'L' | 'R', sign: number): void {
    const floor = -frame.ankleY;
    const style: FootwearId = appearance.footwear;
    const shoeColor = style === 'heels' ? '#2e2526' : style === 'boots' ? '#4a3528' : style === 'loafers' ? '#3b2f28' : style === 'sandals' ? '#805940' : '#e7e0d4';
    const accentColor = style === 'sneakers' ? '#52645b' : style === 'heels' ? '#8c6b47' : '#2b2623';
    const shoeMat = ownMaterial(makeMaterial(shoeColor, style === 'heels' ? 0.28 : style === 'sandals' ? 0.62 : 0.44, style === 'heels' ? 0.06 : 0.02, {
      clearcoat: style === 'heels' || style === 'loafers' ? 0.3 : 0.06,
      clearcoatRoughness: 0.32,
      sheen: 0.18,
    }));
    const accentMat = ownMaterial(makeMaterial(accentColor, 0.5, style === 'sneakers' ? 0.02 : 0.06));
    const soleMat = style === 'sneakers' ? ownMaterial(makeMaterial('#f0ebe1', 0.68)) : hardwareMaterial('sole');
    const metalMat = hardwareMaterial('gold');

    const footprint = (width: number, length: number, height: number, toeScale: number, centerZ: number): THREE.BufferGeometry => {
      const shape = new THREE.Shape();
      const w = width / 2;
      const l = length / 2;
      shape.moveTo(0, -l - 0.006);
      shape.bezierCurveTo(w * 0.7, -l, w * 0.98, -l * 0.45, w * 0.9, 0);
      shape.bezierCurveTo(w * toeScale, l * 0.45, w * toeScale * 0.75, l * 0.95, 0, l);
      shape.bezierCurveTo(-w * toeScale * 0.75, l * 0.95, -w * toeScale, l * 0.45, -w * 0.9, 0);
      shape.bezierCurveTo(-w * 0.98, -l * 0.45, -w * 0.7, -l, 0, -l - 0.006);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: height, bevelEnabled: true, bevelSize: Math.min(0.003, height * 0.3),
        bevelThickness: Math.min(0.0025, height * 0.22), bevelSegments: 2, curveSegments: 14,
      });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, height, centerZ);
      geo.computeVertexNormals();
      return geo;
    };

    if (style === 'sandals') {
      addMesh(ankleBone, footprint(0.088, 0.255, 0.012, 0.86, 0.066), soleMat, 0, floor, 0);
      // Sculpted bare foot
      const heel = addMesh(ankleBone, new THREE.SphereGeometry(1, 16, 12), skinMaterial, 0, floor + 0.038, -0.012);
      heel.scale.set(0.037, 0.034, 0.05);
      const instep = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), skinMaterial, 0, floor + 0.042, 0.07);
      instep.scale.set(0.04, 0.032, 0.075);
      const ball = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), skinMaterial, 0, floor + 0.032, 0.14);
      ball.scale.set(0.043, 0.026, 0.05);
      for (let t = 0; t < 5; t++) {
        const toe = addMesh(ankleBone, new THREE.SphereGeometry(1, 10, 8), skinMaterial, (t - 2) * 0.0155, floor + 0.024, 0.177 - Math.abs(t - 1.5) * 0.008);
        toe.scale.set(0.0092 - Math.abs(t - 1.4) * 0.0009, 0.0082, 0.019 - t * 0.0015);
      }
      for (const z of [0.1, 0.145]) {
        const strap = new THREE.TorusGeometry(0.043, 0.0075, 8, 22, Math.PI * 1.08);
        strap.rotateX(Math.PI / 2);
        strap.rotateY(Math.PI * 0.5);
        addMesh(ankleBone, strap, shoeMat, 0, floor + 0.049, z);
      }
      const ankleStrap = addMesh(ankleBone, new THREE.TorusGeometry(0.036, 0.0065, 8, 22), shoeMat, 0, -0.012, -0.004);
      ankleStrap.rotation.x = Math.PI / 2;
      addMesh(ankleBone, new THREE.BoxGeometry(0.016, 0.014, 0.006), metalMat, sign * 0.024, -0.012, 0.024);
      return;
    }

    if (style === 'heels') {
      addMesh(ankleBone, footprint(0.074, 0.135, 0.008, 0.55, 0.112), soleMat, 0, floor, 0);
      const toeBox = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), shoeMat, 0, floor + 0.043, 0.112);
      toeBox.scale.set(0.033, 0.03, 0.07);
      const arch = addMesh(ankleBone, new THREE.SphereGeometry(1, 16, 10), shoeMat, 0, floor + 0.058, 0.02);
      arch.scale.set(0.032, 0.022, 0.08);
      arch.rotation.x = -0.22;
      const heel = addMesh(ankleBone, new THREE.CylinderGeometry(0.0085, 0.0055, 0.065, 12), shoeMat, 0, floor + 0.033, -0.02);
      heel.rotation.x = 0.07;
      const heelCap = addMesh(ankleBone, new THREE.CylinderGeometry(0.0055, 0.006, 0.008, 10), soleMat, 0, floor + 0.004, -0.017);
      heelCap.name = 'heel-tip';
      const strap = addMesh(ankleBone, new THREE.TorusGeometry(0.034, 0.0055, 8, 22), shoeMat, 0, -0.012, 0.0);
      strap.rotation.x = Math.PI / 2;
      addMesh(ankleBone, new THREE.BoxGeometry(0.01, 0.008, 0.004), metalMat, sign * 0.022, -0.012, 0.026);
      const counter = addMesh(ankleBone, new THREE.SphereGeometry(1, 14, 10), shoeMat, 0, floor + 0.07, -0.035);
      counter.scale.set(0.03, 0.04, 0.022);
      return;
    }

    if (style === 'boots') {
      addMesh(ankleBone, footprint(0.096, 0.26, 0.032, 0.8, 0.064), soleMat, 0, floor, 0);
      const vamp = addMesh(ankleBone, new THREE.SphereGeometry(1, 20, 14), shoeMat, 0, floor + 0.062, 0.072);
      vamp.scale.set(0.047, 0.055, 0.115);
      const toe = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), accentMat, 0, floor + 0.043, 0.15);
      toe.scale.set(0.04, 0.03, 0.05);
      const shaftRings: LoftRing[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const y = THREE.MathUtils.lerp(floor + 0.04, 0.22, t);
        const r = THREE.MathUtils.lerp(0.052, 0.062, t);
        shaftRings.push({ y, rx: r, rz: r * 1.06 });
      }
      addMesh(ankleBone, loftGeometry(shaftRings, { segments: 20 }), shoeMat, 0, 0, -0.005);
      const cuff = addMesh(ankleBone, new THREE.TorusGeometry(0.062, 0.007, 8, 22), accentMat, 0, 0.222, -0.005);
      cuff.rotation.x = Math.PI / 2;
      for (const y of [0.045, 0.085]) {
        const strap = addMesh(ankleBone, new THREE.TorusGeometry(0.052, 0.006, 8, 20), accentMat, 0, y, 0.012);
        strap.rotation.x = Math.PI / 2;
        strap.scale.set(1, 1.3, 1);
        addMesh(ankleBone, new THREE.BoxGeometry(0.014, 0.012, 0.005), metalMat, sign * 0.04, y, 0.045);
      }
      return;
    }

    if (style === 'loafers') {
      addMesh(ankleBone, footprint(0.09, 0.255, 0.022, 0.72, 0.06), soleMat, 0, floor, 0);
      const upper = addMesh(ankleBone, new THREE.SphereGeometry(1, 22, 14), shoeMat, 0, floor + 0.052, 0.064);
      upper.scale.set(0.045, 0.042, 0.118);
      const heelBlock = addMesh(ankleBone, new THREE.BoxGeometry(0.075, 0.022, 0.075), soleMat, 0, floor + 0.011, -0.018);
      heelBlock.name = 'loafer-heel';
      const saddle = addMesh(ankleBone, new THREE.TorusGeometry(0.041, 0.0075, 8, 20, Math.PI), accentMat, 0, floor + 0.075, 0.062);
      saddle.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      saddle.scale.set(1.1, 1.5, 0.8);
      addMesh(ankleBone, new THREE.BoxGeometry(0.024, 0.012, 0.006), metalMat, 0, floor + 0.079, 0.112);
      const collar = addMesh(ankleBone, new THREE.TorusGeometry(0.036, 0.006, 8, 20), accentMat, 0, floor + 0.08, 0.01);
      collar.rotation.x = Math.PI / 2;
      collar.scale.set(1, 1.25, 1);
      return;
    }

    // Sneakers
    addMesh(ankleBone, footprint(0.094, 0.26, 0.03, 0.84, 0.062), soleMat, 0, floor, 0);
    const midsole = addMesh(ankleBone, footprint(0.088, 0.252, 0.014, 0.84, 0.062), accentMat, 0, floor + 0.026, 0);
    midsole.name = 'sneaker-midsole';
    const upper = addMesh(ankleBone, new THREE.SphereGeometry(1, 24, 16), shoeMat, 0, floor + 0.066, 0.064);
    upper.scale.set(0.046, 0.05, 0.115);
    const heelCounter = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), accentMat, 0, floor + 0.074, -0.012);
    heelCounter.scale.set(0.043, 0.056, 0.045);
    const toeCap = addMesh(ankleBone, new THREE.SphereGeometry(1, 18, 12), shoeMat, 0, floor + 0.052, 0.145);
    toeCap.scale.set(0.042, 0.034, 0.056);
    const tongue = addMesh(ankleBone, new THREE.SphereGeometry(1, 16, 10), shoeMat, 0, floor + 0.094, 0.06);
    tongue.scale.set(0.028, 0.022, 0.055);
    const collar = addMesh(ankleBone, new THREE.TorusGeometry(0.039, 0.009, 10, 22), accentMat, 0, floor + 0.092, 0.01);
    collar.rotation.x = Math.PI / 2;
    collar.scale.set(1, 1.28, 1);
    for (let i = 0; i < 4; i++) {
      const z = 0.035 + i * 0.028;
      const y = floor + 0.103 - i * 0.004;
      addCurve(ankleBone, [
        new THREE.Vector3(-0.03, y, z),
        new THREE.Vector3(0, y + 0.008, z + 0.008),
        new THREE.Vector3(0.03, y, z),
      ], 0.0038, accentMat);
    }
    const sideStripe = addMesh(ankleBone, new THREE.BoxGeometry(0.006, 0.02, 0.075), accentMat, sign * 0.044, floor + 0.074, 0.035);
    sideStripe.rotation.x = -0.12;
  }

  // ----------------------------------- Head ----------------------------------
  const hx = frame.headRadiusX;
  const hy = frame.headRadiusY;
  const hz = frame.headRadiusZ;
  const faceTemplate = getFaceTemplate();
  const eyeGroups: THREE.Group[] = [];
  const browGroups: THREE.Group[] = [];
  const mouthBaseY = -0.054;
  const mouthGroup = new THREE.Group();
  const mouthInterior = new THREE.Mesh(ownGeometry(new THREE.SphereGeometry(1, 14, 8)), mouthInteriorMat);
  const teeth = new THREE.Mesh(ownGeometry(new THREE.BoxGeometry(0.025, 0.0035, 0.0025)), ownMaterial(makeMaterial('#f4f0e8', 0.35)));
  let scannedMorphs: number[] | null = null;
  let scannedDict: Record<string, number> = {};
  let scannedBrowGroup: THREE.Group | null = null;
  const eyeY = 0.01;
  const eyeX = 0.032;
  const faceZ = (x: number, y: number): number => {
    const nx = x / hx;
    const ny = y / hy;
    const support = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
    let z = hz * support;
    if (ny < 0) z += 0.05 * Math.pow(-ny, 2.2) * hz * 0.62;
    return z;
  };
  if (!faceTemplate) {
    const skull = ownGeometry(new THREE.SphereGeometry(1, lod === 'high' ? 46 : 24, lod === 'high' ? 34 : 18));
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
        const taper = 1 - 0.13 * Math.pow(t, 1.9);
        x *= taper;
        if (z > 0) z += 0.05 * Math.pow(t, 2.2) * z;
        y *= 0.985;
      }
      if (z < 0) z *= 1.025;
      // Subtle cheekbone volume
      const cheek = Math.exp(-Math.pow((y + 0.04) / 0.18, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.62) / 0.24, 2));
      x *= 1 + cheek * 0.018;
      pos.setXYZ(i, x * hx, y * hy, z * hz);
    }
    pos.needsUpdate = true;
    skull.computeVertexNormals();
    addMesh(head, skull, skinMaterial, 0, 0, 0.001);


  // Ears
  for (const side of [-1, 1]) {
    const ear = addMesh(head, new THREE.SphereGeometry(1, 16, 12), skinMaterial, side * (hx * 0.98), 0.001, -0.008);
    ear.scale.set(0.014, 0.031, 0.021);
    ear.rotation.z = side * -0.12;
    ear.rotation.y = side * 0.24;
    const inner = addMesh(head, new THREE.SphereGeometry(1, 12, 8), skinShadeMaterial, side * (hx * 1.005), 0.001, -0.004);
    inner.scale.set(0.0055, 0.019, 0.012);
    inner.rotation.y = side * 0.24;
    const helix = addMesh(head, new THREE.TorusGeometry(0.018, 0.0038, 6, 14, Math.PI * 1.45), skinMaterial, side * (hx * 0.995), 0.001, -0.011);
    helix.rotation.set(0.25, side * 1.15, side * -0.4);
    helix.scale.set(0.72, 1.05, 0.9);
    const lobe = addMesh(head, new THREE.SphereGeometry(1, 10, 8), skinMaterial, side * (hx * 0.97), -0.029, -0.007);
    lobe.scale.set(0.011, 0.011, 0.014);
  }

  // Eyes with lids, iris, pupil, highlights and lashes
  for (const side of [-1, 1]) {
    const x = side * eyeX;
    const z = faceZ(x, eyeY) - 0.0035;
    const eyeGroup = new THREE.Group();
    eyeGroup.name = side < 0 ? 'eyeL' : 'eyeR';
    eyeGroup.position.set(x, eyeY, z);
    head.add(eyeGroup);
    eyeGroups.push(eyeGroup);
    const white = addMesh(eyeGroup, new THREE.SphereGeometry(1, smallSeg, 14), eyeWhiteMaterial);
    white.scale.set(0.0182, 0.0088, 0.008);
    const iris = addMesh(eyeGroup, new THREE.SphereGeometry(1, 18, 14), irisMaterial, 0, -0.0002, 0.0064);
    iris.scale.set(0.0088, 0.0082, 0.0024);
    const pupil = addMesh(eyeGroup, new THREE.SphereGeometry(1, 12, 10), pupilMaterial, 0, -0.0002, 0.008);
    pupil.scale.set(0.0042, 0.0044, 0.0014);
    const highlight = addMesh(eyeGroup, new THREE.SphereGeometry(0.0016, 8, 6), eyeWhiteMaterial, -0.002 * side, 0.0028, 0.009);
    highlight.castShadow = false;
    // Lids hug the eyeball rim and leave a natural almond opening
    const upperLid = addMesh(head, new THREE.SphereGeometry(1, 20, 10), skinMaterial, x, eyeY + 0.0118, z + 0.0014);
    upperLid.scale.set(0.0194, 0.0036, 0.009);
    upperLid.rotation.z = side * -0.05;
    const lowerLid = addMesh(head, new THREE.SphereGeometry(1, 18, 8), skinMaterial, x, eyeY - 0.0118, z + 0.0014);
    lowerLid.scale.set(0.0172, 0.002, 0.0074);
    const lashPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const lx = x + (t - 0.5) * 0.031 * side;
      const ly = eyeY + 0.0092 + Math.sin(t * Math.PI) * 0.0062;
      lashPoints.push(new THREE.Vector3(lx, ly, faceZ(lx, ly) + 0.0032));
    }
    addCurve(head, lashPoints, 0.00125, lashMaterial);
    if (lod === 'high') {
      const lowerLash: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const lx = x + (t - 0.5) * 0.026 * side;
        const ly = eyeY - 0.0122 - Math.sin(t * Math.PI) * 0.0012;
        lowerLash.push(new THREE.Vector3(lx, ly, faceZ(lx, ly) + 0.003));
      }
      addCurve(head, lowerLash, 0.0008, lashMaterial);
    }
  }

  // Eyebrows — soft tapered ribbons following the brow ridge
  for (const side of [-1, 1]) {
    const browGroup = new THREE.Group();
    const browY = 0.0315;
    const browFront = faceZ(0, browY) + 0.0025;
    browGroup.position.set(0, browY, browFront);
    head.add(browGroup);
    browGroups.push(browGroup);
    const rows: THREE.Vector3[][] = [];
    const cols = 8;
    for (let c = 0; c <= cols; c++) {
      const t = c / cols;
      const lx = side * (0.011 + t * 0.043);
      const centerY = Math.sin(t * Math.PI * 0.7) * 0.0036 - t * 0.0016;
      const half = 0.0029 * (1 - Math.pow(t, 1.35) * 0.72) * (0.72 + Math.sin(Math.min(1, t * 3.6) * Math.PI * 0.5) * 0.28);
      const points: THREE.Vector3[] = [];
      for (const dy of [-half, 0, half]) {
        const worldY = browY + centerY + dy;
        points.push(new THREE.Vector3(lx, centerY + dy, faceZ(lx, worldY) + 0.0012 - browFront));
      }
      rows.push(points);
    }
    const browMesh = new THREE.Mesh(ownGeometry(gridGeometry(rows, { flip: side > 0 })), browMaterial);
    browMesh.name = side < 0 ? 'browL' : 'browR';
    browGroup.add(browMesh);
  }

  // Nose with bridge, tip, wings and nostrils
  {
    const noseRings: LoftRing[] = [];
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      const y = THREE.MathUtils.lerp(0.03, -0.021, t);
      const baseZ = faceZ(0, y);
      const depth = THREE.MathUtils.lerp(0.0012, 0.0096, Math.pow(t, 1.3));
      const rx = THREE.MathUtils.lerp(0.0038, 0.0086, Math.pow(t, 1.8));
      const rz = THREE.MathUtils.lerp(0.0038, 0.007, t);
      noseRings.push({ y, rx, rz, cz: baseZ + depth });
    }
    addMesh(head, loftGeometry(noseRings, { segments: 20 }), skinMaterial);
    const tip = addMesh(head, new THREE.SphereGeometry(1, 18, 12), skinMaterial, 0, -0.0222, faceZ(0, -0.02) + 0.0108);
    tip.scale.set(0.009, 0.0068, 0.0076);
    for (const side of [-1, 1]) {
      const wing = addMesh(head, new THREE.SphereGeometry(1, 12, 9), skinMaterial, side * 0.0078, -0.0248, faceZ(0, -0.02) + 0.0062);
      wing.scale.set(0.0054, 0.0044, 0.006);
      const nostril = addMesh(head, new THREE.SphereGeometry(1, 10, 6), skinShadeMaterial, side * 0.0044, -0.0278, faceZ(0, -0.022) + 0.0096);
      nostril.scale.set(0.0022, 0.0012, 0.0022);
    }
  }

  // Mouth / lips — sculpted lip patches hugging the face surface
  mouthGroup.name = 'mouth';
  const mouthZ = faceZ(0, mouthBaseY);
  mouthGroup.position.set(0, mouthBaseY, mouthZ + 0.0014);
  head.add(mouthGroup);
  mouthInterior.scale.set(0.02, 0.0052, 0.0016);
  mouthInterior.position.set(0, -0.001, -0.0018);
  mouthGroup.add(mouthInterior);
  teeth.position.set(0, 0.0002, 0.0032);
  teeth.visible = false;
  mouthGroup.add(teeth);
  const lipWidth = 0.063;
  const makeLip = (upper: boolean): THREE.BufferGeometry => {
    const rows: THREE.Vector3[][] = [];
    const cols = lod === 'high' ? 12 : 6;
    const steps = 4;
    for (let v = 0; v <= steps; v++) {
      const f = v / steps;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const bell = Math.pow(Math.sin(Math.PI * u), upper ? 0.72 : 0.62);
        const x = (u - 0.5) * lipWidth;
        let y: number;
        if (upper) {
          const cupid = Math.exp(-Math.pow((u - 0.5) / 0.075, 2)) * 0.0011;
          const edge = 0.0005 + 0.0062 * bell - cupid * bell;
          y = edge * (1 - f);
        } else {
          const edge = 0.0004 + 0.0084 * bell;
          y = -edge * f;
        }
        const bulge = (upper ? 0.0024 : 0.0034) * Math.sin(Math.PI * f) * bell;
        const faceSurface = faceZ(x, mouthBaseY + y) - mouthZ;
        row.push(new THREE.Vector3(x, y, faceSurface + 0.0006 + bulge));
      }
      rows.push(row);
    }
    return gridGeometry(rows, { flip: !upper });
  };
  const upperLipMesh = new THREE.Mesh(ownGeometry(makeLip(true)), lipMaterial);
  const lowerLipMesh = new THREE.Mesh(ownGeometry(makeLip(false)), lipMaterial);
  upperLipMesh.castShadow = false;
  lowerLipMesh.castShadow = false;
  mouthGroup.add(upperLipMesh, lowerLipMesh);
  // Subtle mouth line
  const mouthLinePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const x = (u - 0.5) * lipWidth * 0.88;
    mouthLinePoints.push(new THREE.Vector3(x, 0.0, faceZ(x, mouthBaseY) - mouthZ + 0.0032));
  }
  addCurve(mouthGroup, mouthLinePoints, 0.00075, mouthInteriorMat);
  for (const side of [-1, 1]) {
    const corner = addMesh(head, new THREE.SphereGeometry(1, 8, 6), skinShadeMaterial, side * 0.0315, mouthBaseY + 0.001, faceZ(side * 0.0315, mouthBaseY) + 0.0015);
    corner.scale.set(0.003, 0.0016, 0.0022);
  }

  } else {
    const faceMat = ownMaterial(makeMaterial(skinColor, 0.58, 0, {
      map: faceTemplate.texture ?? undefined,
      sheen: 0.12,
      sheenColor: new THREE.Color(hexMix(skinColor, '#ffe4d4', 0.28)),
      sheenRoughness: 0.82,
      clearcoat: 0.025,
      clearcoatRoughness: 0.68,
      envMapIntensity: 0.5,
    }));
    faceMat.name = 'skin';
    // Match the body skin albedo map attenuation (its near-white albedo texture) so the scanned
    // face renders at the same value and warmth as the neck and arms.
    faceMat.color.multiply(new THREE.Color(0.96, 0.94, 0.9));
    const faceLuma = Math.max(0.05, faceTemplate.textureLuma);
    faceMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFaceLuma = { value: faceLuma };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uFaceLuma;')
        .replace('#include <map_fragment>', `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          float scanLuma = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          float skinMatch = clamp( pow( scanLuma / max( uFaceLuma, 0.02 ), 1.3 ), 0.22, 1.0 );
          diffuseColor.rgb *= skinMatch;
        #endif`);
    };
    faceMat.customProgramCacheKey = () => `face-skin-match:${skinColor}`;
    const faceGroup = new THREE.Group();
    faceGroup.name = 'scanned-face';
    // Align the scan with the rig's head frame: slimmer for female models and scaled in
    // depth so the nose/forehead sit inside the same silhouette as the hair volume.
    faceGroup.position.set(0, 0.01, 0.068);
    faceGroup.scale.set(appearance.gender === 'female' ? 0.93 : 0.97, 1, 0.9);
    head.add(faceGroup);
    const headScan = new THREE.Mesh(faceTemplate.headGeometry, faceMat);
    headScan.name = 'scanned-head';
    headScan.updateMorphTargets();
    headScan.castShadow = true;
    headScan.receiveShadow = true;
    faceGroup.add(headScan);
    scannedMorphs = headScan.morphTargetInfluences ?? null;
    scannedDict = headScan.morphTargetDictionary ?? {};
    // Procedural eyeballs sit inside the scanned eyelids so eye colour and sclera stay natural
    // while the scan's blendshapes still drive blinks and eye movement.
    const eyeRadius = faceTemplate.eyeRadius;
    const eyeCenters = faceTemplate.eyeCenters.length >= 2
      ? faceTemplate.eyeCenters
      : [new THREE.Vector3(-0.0315, 0, 0), new THREE.Vector3(0.0315, 0, 0)];
    for (const center of eyeCenters) {
      const sclera = new THREE.Mesh(ownGeometry(new THREE.SphereGeometry(1, 20, 16)), eyeWhiteMaterial);
      sclera.name = 'eye-sclera';
      sclera.position.copy(center);
      sclera.scale.set(eyeRadius * 0.96, eyeRadius * 0.96, eyeRadius * 0.9);
      sclera.castShadow = false;
      faceGroup.add(sclera);
      const iris = new THREE.Mesh(ownGeometry(new THREE.SphereGeometry(1, 18, 12)), irisMaterial);
      iris.position.set(center.x, center.y, center.z + eyeRadius * 0.84);
      iris.scale.set(eyeRadius * 0.5, eyeRadius * 0.5, eyeRadius * 0.14);
      iris.castShadow = false;
      faceGroup.add(iris);
      const pupil = new THREE.Mesh(ownGeometry(new THREE.SphereGeometry(1, 12, 10)), pupilMaterial);
      pupil.position.set(center.x, center.y, center.z + eyeRadius * 0.9);
      pupil.scale.set(eyeRadius * 0.23, eyeRadius * 0.23, eyeRadius * 0.1);
      pupil.castShadow = false;
      faceGroup.add(pupil);
      const glint = new THREE.Mesh(ownGeometry(new THREE.SphereGeometry(1, 8, 6)), eyeWhiteMaterial);
      glint.position.set(center.x - eyeRadius * 0.16, center.y + eyeRadius * 0.2, center.z + eyeRadius * 0.94);
      glint.scale.setScalar(eyeRadius * 0.075);
      glint.castShadow = false;
      faceGroup.add(glint);
    }
    if (faceTemplate.teethGeometry) {
      const teethMesh = new THREE.Mesh(faceTemplate.teethGeometry, ownMaterial(makeMaterial('#ece5d8', 0.4)));
      faceGroup.add(teethMesh);
    }
    // Expressive eyebrows resting on the scanned brow ridge so expressions read clearly
    scannedBrowGroup = new THREE.Group();
    scannedBrowGroup.name = 'scanned-brows';
    faceGroup.add(scannedBrowGroup);
    for (const side of [-1, 1]) {
      const rows: THREE.Vector3[][] = [];
      const cols = 8;
      for (let c = 0; c <= cols; c++) {
        const t = c / cols;
        const lx = side * (0.011 + t * 0.044);
        const arch = Math.sin(t * Math.PI * 0.72) * 0.0042 - t * 0.0016;
        const baseHalf = appearance.gender === 'female' ? 0.0023 : 0.0029;
        const half = baseHalf * (1 - Math.pow(t, 1.35) * 0.78) * (0.72 + Math.sin(Math.min(1, t * 3.4) * Math.PI * 0.5) * 0.28);
        const ax = Math.abs(lx);
        let surfaceZ: number;
        if (ax <= 0.012) surfaceZ = 0.0335;
        else if (ax <= 0.03) surfaceZ = THREE.MathUtils.lerp(0.0335, 0.0315, (ax - 0.012) / 0.018);
        else surfaceZ = THREE.MathUtils.lerp(0.0315, 0.0205, Math.min(1, (ax - 0.03) / 0.03));
        const row: THREE.Vector3[] = [];
        for (const dy of [-half, 0, half]) {
          row.push(new THREE.Vector3(lx, 0.0215 + arch + dy, surfaceZ + 0.0032 - Math.abs(dy) * 0.15));
        }
        rows.push(row);
      }
      const browMesh = new THREE.Mesh(ownGeometry(gridGeometry(rows, { flip: side > 0 })), browMaterial);
      browMesh.name = side < 0 ? 'scanned-browL' : 'scanned-browR';
      browMesh.castShadow = false;
      scannedBrowGroup.add(browMesh);
    }
  }

  // ------------------------------------ Hair ---------------------------------
  const hairRoot = new THREE.Group();
  hairRoot.name = 'hair';
  head.add(hairRoot);
  const hairSway = new THREE.Group();
  hairSway.name = 'hair-sway';
  head.add(hairSway);

  const hairPoint = (lon: number, lat: number, offset = 0.008): THREE.Vector3 => {
    const cl = Math.cos(lat);
    return new THREE.Vector3(
      (hx + offset) * cl * Math.sin(lon),
      (hy + offset) * Math.sin(lat) + 0.004,
      (hz + offset) * cl * Math.cos(lon),
    );
  };

  function curvedTube(points: THREE.Vector3[], radiusStart: number, radiusEnd: number, radial = 10, flatten = 1): THREE.BufferGeometry {
    if (points.length < 2) return new THREE.BufferGeometry();
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const segments = lod === 'high' ? Math.max(10, points.length * 4) : Math.max(6, points.length * 2);
    const columns = radial + 1;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let previousNormal: THREE.Vector3 | null = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const center = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      let normal: THREE.Vector3;
      if (previousNormal) {
        normal = previousNormal.clone().addScaledVector(tangent, -previousNormal.dot(tangent));
        if (normal.lengthSq() < 1e-6) normal = new THREE.Vector3(0, 0, 1).addScaledVector(tangent, -tangent.z);
      } else {
        const reference = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        normal = new THREE.Vector3().crossVectors(tangent, reference);
      }
      if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0);
      normal.normalize();
      previousNormal = normal.clone();
      const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
      const taper = Math.pow(t, 0.8);
      const radius = Math.max(0.0015, THREE.MathUtils.lerp(radiusStart, radiusEnd, taper));
      const tipFade = t > 0.9 ? Math.max(0.22, 1 - (t - 0.9) * 7.5) : 1;
      for (let j = 0; j < columns; j++) {
        const theta = (j / radial) * Math.PI * 2;
        const r = radius * tipFade;
        const p = center.clone()
          .addScaledVector(normal, Math.cos(theta) * r * flatten)
          .addScaledVector(binormal, Math.sin(theta) * r);
        positions.push(p.x, p.y, p.z);
        uvs.push(j / radial, t);
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * columns + j;
        const b = a + 1;
        const c = a + columns;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }

  function buildHair(style: HairStyleId): void {
    const baseGeoms: THREE.BufferGeometry[] = [];
    const swayGeoms: THREE.BufferGeometry[] = [];
    const random = seeded(style.length * 97 + appearance.hairColor.charCodeAt(1) * 13 + 5);
    const lowerLat = (lon: number, front: number, side: number, back: number): number => {
      const a = Math.abs(lon);
      if (a < 0.82) return front - 0.1 * Math.pow(a / 0.82, 2);
      if (a < 1.55) return THREE.MathUtils.lerp(front - 0.1, side, smooth(a, 0.82, 1.55));
      return THREE.MathUtils.lerp(side, back, smooth(a, 1.55, Math.PI));
    };
    const addCap = (frontHairline: number, sideHairline: number, backHairline: number, edgeOffset: number, crownOffset: number, groove: number, partOffset = 0): void => {
      const rows: THREE.Vector3[][] = [];
      const latSteps = lod === 'high' ? 14 : 8;
      const lonSteps = lod === 'high' ? 52 : 28;
      for (let r = 0; r <= latSteps; r++) {
        const row: THREE.Vector3[] = [];
        const rowT = r / latSteps;
        const baseOffset = edgeOffset + (crownOffset - edgeOffset) * Math.sin(Math.min(1, rowT * 1.12) * Math.PI * 0.5);
        for (let c = 0; c <= lonSteps; c++) {
          const lon = (c / lonSteps) * Math.PI * 2 - Math.PI;
          const low = lowerLat(lon, frontHairline, sideHairline, backHairline);
          const lat = THREE.MathUtils.lerp(low, Math.PI / 2 - 0.012, rowT);
          const strandWave = Math.sin(lon * 9 + rowT * 5.2) * groove * Math.pow(rowT, 0.8) * Math.sin(Math.min(1, rowT * 1.15) * Math.PI * 0.86);
          const partLift = partOffset * Math.exp(-Math.pow((lon - 0.35) / 0.5, 2)) * Math.sin(rowT * Math.PI);
          row.push(hairPoint(lon, lat, baseOffset + strandWave + partLift));
        }
        rows.push(row);
      }
      baseGeoms.push(gridGeometry(rows, { flip: true }));
    };

    const addCurtain = (options: {
      target: THREE.BufferGeometry[];
      topY: number; bottomY: number; lonStart: number; lonEnd: number;
      bottomRadiusX: number; bottomRadiusZ: number; bottomZ: number;
      offset: number; groove: number; strandFreq: number; waveBottom: number; curlIn?: number; layerPhase?: number;
    }): void => {
      const rows: THREE.Vector3[][] = [];
      const rowCount = lod === 'high' ? 20 : 10;
      const colCount = lod === 'high' ? 38 : 18;
      for (let r = 0; r <= rowCount; r++) {
        const t = r / rowCount;
        const row: THREE.Vector3[] = [];
        for (let c = 0; c <= colCount; c++) {
          const u = c / colCount;
          const lon = THREE.MathUtils.lerp(options.lonStart, options.lonEnd, u);
          const sinLon = Math.sin(lon);
          const cosLon = Math.cos(lon);
          const nominalY = THREE.MathUtils.lerp(options.topY, options.bottomY, t);
          let rx: number;
          let rz: number;
          let cz: number;
          if (nominalY >= 0) {
            const normalized = Math.max(-0.95, Math.min(0.95, nominalY / hy));
            const profile = Math.sqrt(Math.max(0.06, 1 - normalized * normalized));
            rx = (hx + options.offset) * profile;
            rz = (hz + options.offset) * profile;
            cz = -0.002;
          } else {
            const fall = smooth(-nominalY, 0, Math.max(0.1, hy * 1.15));
            rx = THREE.MathUtils.lerp(hx + options.offset, options.bottomRadiusX, fall);
            rz = THREE.MathUtils.lerp(hz + options.offset, options.bottomRadiusZ, fall);
            cz = THREE.MathUtils.lerp(-0.002, options.bottomZ, fall);
            if (options.curlIn) {
              const curl = smooth(t, 0.76, 1) * options.curlIn;
              rx += curl;
              rz += curl * 0.7;
            }
          }
          const groove = Math.sin(lon * options.strandFreq + t * 3.4 + (options.layerPhase ?? 0)) * options.groove * (0.25 + 0.75 * t);
          const hemFactor = Math.pow(t, 5);
          const hemWave = hemFactor * (
            Math.sin(u * Math.PI) * 0.018 + Math.sin(lon * 4.5 + (options.layerPhase ?? 0)) * options.waveBottom
          );
          const y = nominalY - hemWave;
          const radial = (rx + groove) * 1;
          const radialZ = (rz + groove) * 1;
          row.push(new THREE.Vector3(
            sinLon * radial,
            y,
            cosLon * radialZ + cz,
          ));
        }
        rows.push(row);
      }
      options.target.push(gridGeometry(rows, { flip: true }));
      // Fine surface strands follow the hair flow from crown to hem, catching anisotropic highlights
      const strandCols = lod === 'high' ? 11 : 5;
      for (let sIdx = 1; sIdx < strandCols; sIdx++) {
        const c = Math.round((sIdx / strandCols) * colCount);
        const strandPoints: THREE.Vector3[] = [];
        const step = lod === 'high' ? 2 : 3;
        for (let r = 0; r < rows.length; r += step) {
          const point = rows[r]![c]!;
          strandPoints.push(new THREE.Vector3(point.x * 1.014, point.y, point.z * 1.014 + (point.z >= 0 ? 0.0025 : -0.0025)));
        }
        const hemPoint = rows[rows.length - 1]![c]!;
        strandPoints.push(new THREE.Vector3(hemPoint.x * 1.02, hemPoint.y - 0.014 - (sIdx % 3) * 0.006, hemPoint.z * 1.02));
        const strandRadius = 0.0036 + (sIdx % 3) * 0.0006;
        options.target.push(curvedTube(strandPoints, strandRadius, 0.0011, 4, 0.7));
      }
      // Loose border strands break the shell silhouette along the face opening
      for (const edge of [0, colCount]) {
        const edgePoints: THREE.Vector3[] = [];
        for (let r = 2; r < rows.length; r += 3) {
          const point = rows[r]![Math.min(colCount, Math.max(0, edge + (edge === 0 ? 1 : -1)))]!;
          edgePoints.push(new THREE.Vector3(point.x * 1.03, point.y, point.z * 1.03));
        }
        if (edgePoints.length >= 3) options.target.push(curvedTube(edgePoints, 0.003, 0.0009, 4, 0.65));
      }
    };

    const addHairMass = (options: {
      target: THREE.BufferGeometry[];
      topY: number; bottomY: number;
      offsetTop: number; offsetMid: number;
      bottomRadiusX: number; bottomRadiusZ: number; bottomZ: number;
      gapTop: number; gapFace: number; gapBottom: number;
      groove: number; waveBottom: number; curlIn?: number;
    }): void => {
      const rowCount = lod === 'high' ? 26 : 14;
      const colCount = lod === 'high' ? 44 : 22;
      const rows: THREE.Vector3[][] = [];
      const edgeLeft: THREE.Vector3[] = [];
      const edgeRight: THREE.Vector3[] = [];
      for (let r = 0; r <= rowCount; r++) {
        const t = r / rowCount;
        const y = THREE.MathUtils.lerp(options.topY, options.bottomY, t);
        let gap: number;
        if (y >= 0) gap = THREE.MathUtils.lerp(options.gapTop, options.gapFace, smooth(options.topY - y, 0, Math.max(0.03, options.topY)));
        else gap = THREE.MathUtils.lerp(options.gapFace, options.gapBottom, smooth(-y, 0.01, 0.26));
        let rx: number;
        let rz: number;
        let cz: number;
        if (y >= 0) {
          const normalized = Math.max(-0.95, Math.min(0.95, y / hy));
          const profile = Math.sqrt(Math.max(0.05, 1 - normalized * normalized));
          const offset = THREE.MathUtils.lerp(options.offsetTop, options.offsetMid, smooth(y, options.topY, 0));
          rx = (hx + offset) * profile;
          rz = (hz + offset) * profile;
          cz = -0.002;
        } else {
          const fall = smooth(-y, 0, Math.max(0.1, hy * 1.15));
          rx = THREE.MathUtils.lerp(hx + options.offsetMid, options.bottomRadiusX, fall);
          rz = THREE.MathUtils.lerp(hz + options.offsetMid, options.bottomRadiusZ, fall);
          cz = THREE.MathUtils.lerp(-0.002, options.bottomZ, fall);
          if (options.curlIn) {
            const curl = smooth(t, 0.74, 1) * options.curlIn;
            rx += curl;
            rz += curl * 0.7;
          }
        }
        const row: THREE.Vector3[] = [];
        for (let c = 0; c <= colCount; c++) {
          const u = c / colCount;
          const lon = THREE.MathUtils.lerp(gap, Math.PI * 2 - gap, u);
          const groove = Math.sin(lon * 17 + t * 4.2) * options.groove * (0.25 + 0.75 * t);
          const hemWave = Math.pow(t, 6) * (Math.sin(u * Math.PI) * 0.02 + Math.sin(lon * 4.6) * options.waveBottom);
          const point = new THREE.Vector3(
            Math.sin(lon) * (rx + groove),
            y - hemWave,
            Math.cos(lon) * (rz + groove) + cz,
          );
          row.push(point);
          if (c === 0) edgeLeft.push(point.clone());
          if (c === colCount) edgeRight.push(point.clone());
        }
        rows.push(row);
      }
      options.target.push(gridGeometry(rows, { flip: true }));
    };

    const addFrontCurtain = (options: {
      target: THREE.BufferGeometry[];
      side: number;
      topX: number; topY: number; topZ: number;
      shoulderX: number; chestX: number; bottomX: number;
      shoulderY: number; chestY: number; bottomY: number;
      topZShoulder: number; chestZFront: number;
      widthTop: number; widthShoulder: number; widthChest: number; widthBottom: number;
      groove: number; wave: number;
    }): void => {
      const rows: THREE.Vector3[][] = [];
      const rowCount = lod === 'high' ? 18 : 9;
      const colCount = lod === 'high' ? 9 : 5;
      for (let r = 0; r <= rowCount; r++) {
        const t = r / rowCount;
        let cx: number;
        let cy: number;
        let cz: number;
        let half: number;
        if (t < 0.36) {
          const k = t / 0.36;
          cx = THREE.MathUtils.lerp(options.topX, options.shoulderX, smooth(k, 0, 1));
          cy = THREE.MathUtils.lerp(options.topY, options.shoulderY, k);
          cz = THREE.MathUtils.lerp(options.topZ, options.topZShoulder, k);
          half = THREE.MathUtils.lerp(options.widthTop, options.widthShoulder, k);
        } else if (t < 0.62) {
          const k = (t - 0.36) / 0.26;
          cx = THREE.MathUtils.lerp(options.shoulderX, options.chestX, k);
          cy = THREE.MathUtils.lerp(options.shoulderY, options.chestY, k);
          cz = THREE.MathUtils.lerp(options.topZShoulder, options.chestZFront, smooth(k, 0, 1));
          half = THREE.MathUtils.lerp(options.widthShoulder, options.widthChest, k);
        } else {
          const k = (t - 0.62) / 0.38;
          cx = THREE.MathUtils.lerp(options.chestX, options.bottomX, k);
          cy = THREE.MathUtils.lerp(options.chestY, options.bottomY, k);
          cz = options.chestZFront + Math.sin(k * Math.PI) * 0.004;
          half = THREE.MathUtils.lerp(options.widthChest, options.widthBottom, k);
        }
        const row: THREE.Vector3[] = [];
        for (let c = 0; c <= colCount; c++) {
          const u = c / colCount;
          const w = (u - 0.5) * 2;
          const edgeTaper = Math.cos(w * Math.PI * 0.5);
          const groove = Math.sin(u * Math.PI * 4 + t * 7.5) * options.groove * (0.3 + 0.7 * t);
          const wave = Math.pow(t, 4) * Math.sin(u * Math.PI * 2.2) * options.wave;
          const px = cx + w * half;
          const py = cy + wave + (1 - edgeTaper) * 0.004;
          const pz = cz + (1 - edgeTaper) * 0.006 + groove;
          row.push(new THREE.Vector3(px, py, pz));
        }
        rows.push(row);
      }
      options.target.push(gridGeometry(rows, { flip: options.side < 0 }));
    };

    const addStrand = (target: THREE.BufferGeometry[], points: THREE.Vector3[], r0: number, r1: number, flat = 0.7): void => {
      target.push(curvedTube(points, r0, r1, 8, flat));
    };

    if (style === 'short') {
      addCap(0.62, 0.1, -0.45, 0.004, 0.02, 0.004, 0.004);
      // Swept voluminous top clumps blending into the cap
      for (let i = 0; i < (lod === 'high' ? 5 : 3); i++) {
        const u = i / Math.max(1, (lod === 'high' ? 5 : 3) - 1);
        const startLon = -0.32 + u * 0.2;
        const p0 = hairPoint(startLon, 1.08, 0.021);
        const p1 = hairPoint(0.2 + u * 0.45, 1.0, 0.03);
        const p2 = hairPoint(0.55 + u * 0.5, 0.82, 0.025);
        const p3 = hairPoint(0.8 + u * 0.35, 0.62, 0.017);
        addStrand(baseGeoms, [p0, p1, p2, p3], 0.02, 0.007, 0.42);
      }
      for (const side of [-1, 1]) {
        addStrand(baseGeoms, [
          hairPoint(side * 1.37, 0.18, 0.006),
          hairPoint(side * 1.38, 0.0, 0.006),
          hairPoint(side * 1.35, -0.17, 0.004),
        ], 0.01, 0.004, 0.4);
      }
    } else if (style === 'fade') {
      addCap(0.7, 0.22, 0.02, 0.003, 0.014, 0.0035, 0.002);
      for (let i = 0; i < (lod === 'high' ? 6 : 3); i++) {
        const u = i / Math.max(1, (lod === 'high' ? 6 : 3) - 1);
        const p0 = hairPoint(-0.35 + u * 0.25, 1.16, 0.015);
        const p1 = hairPoint(0.0 + u * 0.35, 1.0, 0.022);
        const p2 = hairPoint(0.4 + u * 0.35, 0.84, 0.017);
        addStrand(baseGeoms, [p0, p1, p2], 0.015, 0.006, 0.5);
      }
    } else if (style === 'bob') {
      addCap(0.55, 0.02, -0.68, 0.0035, 0.022, 0.0022, 0.003);
      addHairMass({
        target: swayGeoms, topY: 0.055, bottomY: -0.118,
        offsetTop: 0.008, offsetMid: 0.022,
        bottomRadiusX: hx + 0.032, bottomRadiusZ: hz + 0.026, bottomZ: -0.018,
        gapTop: 0.9, gapFace: 0.94, gapBottom: 1.04,
        groove: 0.0028, waveBottom: 0.004, curlIn: -0.012,
      });
    } else if (style === 'long') {
      addCap(0.52, 0.06, -0.55, 0.0035, 0.022, 0.0024, 0.003);
      addHairMass({
        target: swayGeoms, topY: 0.055, bottomY: -0.36,
        offsetTop: 0.008, offsetMid: 0.02,
        bottomRadiusX: Math.max(0.175, frame.shoulderHalf * 0.94), bottomRadiusZ: 0.105, bottomZ: -0.062,
        gapTop: 0.9, gapFace: 0.94, gapBottom: 1.06,
        groove: 0.003, waveBottom: 0.008,
      });
    } else if (style === 'bun') {
      addCap(0.58, 0.12, -0.45, 0.004, 0.018, 0.003, 0.003);
      const bunCenter = new THREE.Vector3(0, 0.118, -0.092);
      const bun = new THREE.SphereGeometry(1, 24, 18);
      transformGeometry(bun, [bunCenter.x, bunCenter.y, bunCenter.z], [0, 0, 0], [0.052, 0.05, 0.048]);
      baseGeoms.push(bun);
      for (let i = 0; i < 5; i++) {
        const coil = new THREE.TorusGeometry(0.042 - i * 0.0025, 0.0105, 8, 24, Math.PI * (1.3 + i * 0.08));
        coil.rotateX(Math.PI / 2 + (i - 2) * 0.2);
        coil.rotateY(i * 1.1);
        coil.translate(bunCenter.x, bunCenter.y + (i - 2) * 0.006, bunCenter.z);
        baseGeoms.push(coil);
      }
      const pin = new THREE.CylinderGeometry(0.0032, 0.0022, 0.16, 8);
      pin.rotateZ(Math.PI / 2 - 0.24);
      pin.rotateY(0.14);
      pin.translate(0, bunCenter.y, bunCenter.z);
      addSharedHairPin(pin);
      for (const side of [-1, 1]) {
        addStrand(baseGeoms, [
          new THREE.Vector3(side * (hx - 0.002), 0.038, 0.03),
          new THREE.Vector3(side * (hx + 0.008), -0.01, 0.04),
          new THREE.Vector3(side * (hx + 0.012), -0.068, 0.036),
        ], 0.006, 0.0018, 0.5);
      }
    } else if (style === 'ponytail') {
      addCap(0.6, 0.14, -0.42, 0.004, 0.018, 0.003, 0.002);
      const tiePoint = new THREE.Vector3(0, 0.096, -0.096);
      const tie = new THREE.TorusGeometry(0.03, 0.008, 8, 18);
      tie.rotateX(Math.PI / 2.35);
      tie.translate(tiePoint.x, tiePoint.y, tiePoint.z);
      addSharedHairTie(tie);
      const ponyCount = lod === 'high' ? 5 : 2;
      for (let i = 0; i < ponyCount; i++) {
        const u = i / (ponyCount - 1);
        const start = tiePoint.clone().add(new THREE.Vector3((u - 0.5) * 0.026, 0.004, -0.006));
        const p1 = new THREE.Vector3((u - 0.5) * 0.055, 0.112 + (u - 0.5) * 0.006, -0.15);
        const p2 = new THREE.Vector3((u - 0.5) * 0.08 + 0.014, 0.02 - random() * 0.012, -0.196);
        const p3 = new THREE.Vector3((u - 0.5) * 0.095 + 0.012, -0.145 - random() * 0.025, -0.205 + (u - 0.5) * 0.03);
        const p4 = new THREE.Vector3((u - 0.5) * 0.08, -0.295 + Math.abs(u - 0.5) * 0.05, -0.18 + (u - 0.5) * 0.04);
        addStrand(swayGeoms, [start, p1, p2, p3, p4], 0.019, 0.0045, 0.75);
      }
    } else if (style === 'curly') {
      addCap(0.56, 0.05, -0.6, 0.006, 0.02, 0.002, 0);
      const curlCount = lod === 'high' ? 52 : 24;
      for (let i = 0; i < curlCount; i++) {
        const lon = THREE.MathUtils.lerp(-Math.PI, Math.PI, random());
        const lat = THREE.MathUtils.lerp(-0.68, 1.1, random());
        if (Math.abs(lon) < 0.78 && lat < 0.55) continue;
        const base = hairPoint(lon, lat, 0.022 + random() * 0.018);
        const size = 0.024 + random() * 0.012;
        const curl = new THREE.SphereGeometry(size, 8, 6);
        curl.scale(0.95 + random() * 0.25, 0.88 + random() * 0.22, 0.88 + random() * 0.2);
        curl.translate(base.x, base.y, base.z);
        baseGeoms.push(curl);
        if (lod === 'high' && i % 2 === 0) {
          const twist = new THREE.TorusGeometry(size * 0.64, size * 0.23, 5, 10, Math.PI * 1.35);
          twist.rotateX(random() * Math.PI);
          twist.rotateY(random() * Math.PI);
          twist.translate(base.x + Math.sin(lon) * 0.009, base.y + 0.006, base.z + Math.cos(lon) * 0.009);
          baseGeoms.push(twist);
        }
      }
    } else if (style === 'braid') {
      addCap(0.6, 0.1, -0.48, 0.004, 0.018, 0.0032, 0.003);
      const path: THREE.Vector3[] = [
        new THREE.Vector3(0.086, 0.01, 0.03),
        new THREE.Vector3(0.1, -0.085, 0.062),
        new THREE.Vector3(0.112, -0.2, 0.118),
        new THREE.Vector3(0.122, -0.32, 0.132),
        new THREE.Vector3(0.12, -0.43, 0.124),
      ];
      addStrand(swayGeoms, path, 0.02, 0.009, 0.8);
      for (let i = 0; i < 14; i++) {
        const t = i / 13;
        const pp = new THREE.CatmullRomCurve3(path).getPoint(t);
        const size = 0.022 - t * 0.009;
        for (const side of [-1, 1]) {
          const lobe = new THREE.SphereGeometry(size, 10, 8);
          lobe.scale(0.82, 1.42, 0.72);
          lobe.rotateZ(side * 0.64);
          lobe.translate(pp.x + side * 0.008, pp.y, pp.z + side * 0.004);
          swayGeoms.push(lobe);
        }
      }
      const end = path[path.length - 1]!;
      const tie = new THREE.TorusGeometry(0.017, 0.0045, 8, 14);
      tie.rotateX(Math.PI / 2.3);
      tie.translate(end.x, end.y - 0.015, end.z);
      addSharedHairTie(tie);
      addStrand(swayGeoms, [
        end.clone(),
        end.clone().add(new THREE.Vector3(0.006, -0.04, 0.012)),
        end.clone().add(new THREE.Vector3(0.002, -0.085, 0.02)),
      ], 0.013, 0.003, 0.8);
      for (const side of [-1, 1]) {
        addStrand(baseGeoms, [
          new THREE.Vector3(side * (hx - 0.002), 0.042, 0.028),
          new THREE.Vector3(side * (hx + 0.008), -0.008, 0.038),
        ], 0.006, 0.002, 0.5);
      }
    }

    if (baseGeoms.length) {
      const merged = ownGeometry(mergeGeometries(baseGeoms));
      const mesh = new THREE.Mesh(merged, hairMaterial);
      mesh.name = 'hair-main';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      hairRoot.add(mesh);
    }
    if (swayGeoms.length) {
      const mergedSway = ownGeometry(mergeGeometries(swayGeoms));
      const swing = new THREE.Mesh(mergedSway, hairMaterial);
      swing.name = 'hair-sway-mesh';
      swing.castShadow = true;
      swing.receiveShadow = true;
      hairSway.add(swing);
    }
  }

  function addSharedHairTie(geometry: THREE.BufferGeometry): void {
    geometry.computeVertexNormals();
    addMesh(hairRoot, geometry, hardwareMaterial('gold'));
  }
  function addSharedHairPin(geometry: THREE.BufferGeometry): void {
    geometry.computeVertexNormals();
    addMesh(hairRoot, geometry, hardwareMaterial('gold'));
  }

  buildHair(appearance.hairStyle);

  // ------------------------------ Accessories -------------------------------
  const accessoryGroups = new Map<AccessoryId, THREE.Group>();
  const accessoryMats = {
    bag: ownMaterial(makeMaterial('#6f4a38', 0.44, 0.03, { clearcoat: 0.2, sheen: 0.24 })),
    bagLight: ownMaterial(makeMaterial('#d6c3a3', 0.62, 0.02, { sheen: 0.16 })),
    paper: ownMaterial(makeMaterial('#eee5d5', 0.8)),
    paperAccent: ownMaterial(makeMaterial('#566b5e', 0.72)),
    lens: ownMaterial(makeMaterial('#142029', 0.07, 0.72, { clearcoat: 0.6, clearcoatRoughness: 0.08 })),
    frame: ownMaterial(makeMaterial('#211d1b', 0.32, 0.5)),
    straw: ownMaterial(makeMaterial('#d4ba84', 0.64, 0.02, { sheen: 0.22 })),
    hatBand: ownMaterial(makeMaterial('#5a3d31', 0.48)),
    gold: hardwareMaterial('gold'),
  };

  function createAccessory(id: AccessoryId): THREE.Group | null {
    if (id === 'none') return null;
    const group = new THREE.Group();
    group.name = `accessory-${id}`;
    if (id === 'sunglasses') {
      head.add(group);
      for (const side of [-1, 1]) {
        const lens = addMesh(group, new THREE.SphereGeometry(1, smallSeg, 12), accessoryMats.lens, side * eyeX, eyeY + 0.001, faceZ(side * eyeX, eyeY) + 0.012);
        lens.scale.set(0.0185, 0.0125, 0.004);
        const rim = addMesh(group, new THREE.TorusGeometry(0.019, 0.0026, 8, 24), accessoryMats.frame, side * eyeX, eyeY + 0.001, faceZ(side * eyeX, eyeY) + 0.015);
        rim.scale.set(1.0, 0.7, 0.42);
        const arm = addMesh(group, new THREE.BoxGeometry(0.0035, 0.005, 0.088), accessoryMats.frame, side * (hx * 0.94), eyeY + 0.007, 0.048);
        arm.rotation.y = side * 0.16;
      }
      addMesh(group, new THREE.BoxGeometry(0.014, 0.0035, 0.004), accessoryMats.frame, 0, eyeY + 0.004, faceZ(0, eyeY) + 0.016);
    } else if (id === 'hat') {
      head.add(group);
      const brim = addMesh(group, new THREE.CylinderGeometry(0.25, 0.265, 0.01, 40), accessoryMats.straw, 0, hy * 0.78, -0.005);
      brim.rotation.x = -0.05;
      const crown = addMesh(group, new THREE.CylinderGeometry(0.08, 0.105, 0.105, 30), accessoryMats.straw, 0, hy * 0.78 + 0.052, -0.005);
      crown.rotation.x = -0.05;
      const band = addMesh(group, new THREE.CylinderGeometry(0.092, 0.108, 0.026, 30, 1, true), accessoryMats.hatBand, 0, hy * 0.78 + 0.03, -0.008);
      band.rotation.x = -0.05;
      addMesh(group, new THREE.BoxGeometry(0.045, 0.03, 0.006), accessoryMats.gold, 0.06, hy * 0.78 + 0.034, 0.088);
    } else if (id === 'necklace') {
      chest.add(group);
      const yNeck = frame.neckY - frame.chestY;
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const theta = Math.PI * (0.18 + t * 0.64);
        points.push(new THREE.Vector3(Math.sin(theta) * 0.062, yNeck - 0.02 - Math.sin(t * Math.PI) * 0.105, Math.cos(theta) * 0.085 + 0.015));
      }
      addCurve(group, points, 0.0022, accessoryMats.gold);
      const pendant = addMesh(group, new THREE.OctahedronGeometry(0.012, 0), accessoryMats.gold, 0, yNeck - 0.134, 0.118);
      pendant.scale.set(0.7, 1.25, 0.35);
    } else if (id === 'handbag' || id === 'tote') {
      const wrist = joints.wristR;
      wrist.add(group);
      const tote = id === 'tote';
      const width = tote ? 0.2 : 0.16;
      const height = tote ? 0.185 : 0.14;
      const depth = tote ? 0.075 : 0.07;
      const centerY = tote ? -0.21 : -0.18;
      const body = extrudePolygon([
        [-width / 2, height / 2], [width / 2, height / 2],
        [width / 2 * 0.92, -height / 2], [-width / 2 * 0.92, -height / 2],
      ], depth);
      transformGeometry(body, [0, centerY, -depth / 2 + 0.015]);
      addMesh(group, body, tote ? accessoryMats.paper : accessoryMats.bag);
      if (tote) {
        addMesh(group, new THREE.BoxGeometry(0.028, height * 0.92, 0.004), accessoryMats.paperAccent, 0, centerY, 0.02);
      } else {
        const flap = addMesh(group, new THREE.SphereGeometry(1, 14, 8), accessoryMats.bagLight, 0, centerY + height / 2 - 0.026, 0.024);
        flap.scale.set(width * 0.42, 0.02, 0.018);
        addMesh(group, new THREE.BoxGeometry(0.024, 0.018, 0.008), accessoryMats.gold, 0, centerY + height / 2 - 0.05, 0.028);
      }
      for (const side of [-1, 1]) {
        addCurve(group, [
          new THREE.Vector3(side * width * 0.25, centerY + height / 2 - 0.004, 0.012),
          new THREE.Vector3(side * width * 0.18, -0.06, 0.004),
          new THREE.Vector3(0, -0.004, 0),
          new THREE.Vector3(-side * width * 0.18, -0.06, 0.004),
          new THREE.Vector3(-side * width * 0.25, centerY + height / 2 - 0.004, 0.012),
        ], tote ? 0.0042 : 0.0036, tote ? accessoryMats.paperAccent : accessoryMats.bag);
      }
    }
    accessoryGroups.set(id, group);
    return group;
  }
  for (const id of ACCESSORY_IDS) {
    if (id !== 'none') createAccessory(id);
  }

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
    transformGeometry(body, [0, -0.2, 0.007]);
    addMesh(group, body, side === 'L' ? accessoryMats.paper : accessoryMats.paperAccent);
    addCurve(group, [
      new THREE.Vector3(-0.026, -0.126, 0.024),
      new THREE.Vector3(-0.018, -0.07, 0.012),
      new THREE.Vector3(0.018, -0.07, 0.012),
      new THREE.Vector3(0.026, -0.126, 0.024),
    ], 0.0036, side === 'L' ? accessoryMats.paperAccent : accessoryMats.paper);
    group.visible = false;
    bagProps.set(side, group);
  }

  // ------------------------------ Outfit management --------------------------
  let outfit: BuiltGarment | null = null;
  const clothPanels: ClothPanel[] = [];
  const clothCapsules: ClothCapsule[] = [
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.hipHalfX * 0.86 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: Math.max(frame.waistHalfX, frame.chestHalfX) * 0.88 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.chestHalfX * 0.72 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.thighRadius * 1.35 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.thighRadius * 1.35 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.calfRadius * 1.35 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.calfRadius * 1.35 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.upperArmRadius * 1.25 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.upperArmRadius * 1.25 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.lowerArmRadius * 1.25 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: frame.lowerArmRadius * 1.25 },
  ];
  const clothCapsuleJoints: Array<[AnchorId, AnchorId]> = [
    ['pelvis', 'spine'], ['spine', 'chest'], ['chest', 'neck'],
    ['hipL', 'kneeL'], ['hipR', 'kneeR'], ['kneeL', 'ankleL'], ['kneeR', 'ankleR'],
    ['shoulderL', 'elbowL'], ['shoulderR', 'elbowR'], ['elbowL', 'wristL'], ['elbowR', 'wristR'],
  ];
  const clothRigInv = new THREE.Matrix4();
  const clothJointRig = new THREE.Matrix4();
  const clothJointInv = new THREE.Matrix4();

  function setRestCapsules(): void {
    clothCapsuleJoints.forEach(([anchorA, anchorB], index) => {
      const capsule = clothCapsules[index]!;
      const a = frame.anchor[anchorA];
      const b = frame.anchor[anchorB];
      capsule.a.set(a.x, a.y, a.z);
      capsule.b.set(b.x, b.y, b.z);
    });
  }

  function prewarmCloth(): void {
    if (!clothPanels.length) return;
    setRestCapsules();
    const restMatrix = new THREE.Matrix4();
    const restInverse = new THREE.Matrix4();
    const resting = clothPanels.map((panel) => ({
      panel,
      matrix: restMatrix.clone().makeTranslation(panel.anchorOffset.x, panel.anchorOffset.y, panel.anchorOffset.z),
      inverse: restInverse.clone().makeTranslation(-panel.anchorOffset.x, -panel.anchorOffset.y, -panel.anchorOffset.z),
    }));
    for (let i = 0; i < 85; i++) {
      for (const entry of resting) entry.panel.step(1 / 60, entry.matrix, entry.inverse, clothCapsules, 0);
    }
  }

  function setOutfit(designInput: GarmentDesign | null): void {
    clothPanels.length = 0;
    if (outfit) {
      detachGarment(outfit);
      outfit.dispose();
      outfit = null;
    }
    const garmentId = designInput?.garment;
    underwearGroup.visible = !designInput;
    baseTopMesh.visible = !designInput || (garmentId !== undefined && BASE_TOP_GARMENTS.has(garmentId));
    const showLeggings = garmentId !== undefined && BASE_LEGGING_GARMENTS.has(garmentId);
    for (const mesh of leggingMeshes) mesh.visible = showLeggings;
    if (!designInput) return;
    outfit = buildGarment(normalizeDesign(designInput), appearance);
    attachGarmentParts(outfit, joints, frame.anchor);
    if (lod === 'high') {
      for (const part of outfit.parts) {
        const object = part.object;
        if (!(object instanceof THREE.Mesh)) continue;
        const config = object.userData.clothSim as { rows: number; cols: number; pinRows?: number } | undefined;
        if (!config) continue;
        const anchor = frame.anchor[part.anchor];
        if (!anchor) continue;
        try {
          clothPanels.push(new ClothPanel(object, part.anchor, new THREE.Vector3(anchor.x, anchor.y, anchor.z), {
            rows: config.rows,
            cols: config.cols,
            pinRows: config.pinRows ?? 1,
            gravity: 5.6,
            damping: 0.976,
            iterations: 5,
            wind: 0.26,
            thickness: 0.014,
          }));
        } catch {
          // A panel with incompatible geometry simply stays rigid.
        }
      }
      prewarmCloth();
    }
    updateBagVisibility();
  }

  // ------------------------------ Expressions --------------------------------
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

  // ------------------------------ Animation state ----------------------------
  const clips = getClips(frame);
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<AnimationClipId, THREE.AnimationAction>();
  let currentClip: AnimationClipId = options.clip ?? 'idle';
  let activeAction: THREE.AnimationAction | null = null;
  let clipTime = 0;
  let ikBlend = 1;
  let clock = 0;
  const manualReach: { L: THREE.Vector3 | null; R: THREE.Vector3 | null } = { L: null, R: null };

  function updateBagVisibility(): void {
    for (const side of ['L', 'R'] as const) {
      const showProp = currentClip === 'holdBags' && !(side === 'R' && (appearance.accessory === 'handbag' || appearance.accessory === 'tote'));
      const prop = bagProps.get(side);
      if (prop) prop.visible = showProp;
    }
    for (const [id, group] of accessoryGroups) {
      group.visible = id === appearance.accessory;
    }
  }

  function setClip(clip: AnimationClipId, blend = 0.25): void {
    if (!ANIMATION_LABELS[clip]) return;
    const changed = clip !== currentClip;
    currentClip = clip;
    if (changed) {
      clipTime = 0;
      ikBlend = blend <= 0 ? 1 : 0;
    }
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
    if (blend <= 0 || !activeAction) {
      if (activeAction) activeAction.stop();
      next.play();
    } else {
      next.fadeIn(blend).play();
      activeAction.fadeOut(blend);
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

  function solveArm(side: 'L' | 'R', targetBase: THREE.Vector3, poleBase: THREE.Vector3, blend = 1): void {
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
    if (blend < 1) targetWorld.lerp(wristWorld, 1 - blend);
    const poleWorld = root.localToWorld(poleBase.clone());
    const solved = solveTwoBoneIK(shoulderWorld, targetWorld, poleWorld, length1, length2);
    const currentUpper = elbowWorld.clone().sub(shoulderWorld).normalize();
    const desiredUpper = solved.elbow.clone().sub(shoulderWorld).normalize();
    if (currentUpper.lengthSq() > 0.5 && desiredUpper.lengthSq() > 0.5) {
      applyWorldQuaternionDelta(shoulder, new THREE.Quaternion().setFromUnitVectors(currentUpper, desiredUpper));
    }
    root.updateMatrixWorld(true);
    const elbowAfter = elbow.getWorldPosition(new THREE.Vector3());
    const wristAfter = wrist.getWorldPosition(new THREE.Vector3());
    const currentLower = wristAfter.clone().sub(elbowAfter).normalize();
    const desiredLower = solved.wrist.clone().sub(elbowAfter).normalize();
    if (currentLower.lengthSq() > 0.5 && desiredLower.lengthSq() > 0.5) {
      applyWorldQuaternionDelta(elbow, new THREE.Quaternion().setFromUnitVectors(currentLower, desiredLower));
    }
    root.updateMatrixWorld(true);
  }

  function solveLeg(side: 'L' | 'R', targetWorld: THREE.Vector3, poleWorld: THREE.Vector3, blend: number): void {
    root.updateMatrixWorld(true);
    const hip = joints[`hip${side}`];
    const knee = joints[`knee${side}`];
    const ankle = joints[`ankle${side}`];
    const hipWorld = hip.getWorldPosition(new THREE.Vector3());
    const kneeWorld = knee.getWorldPosition(new THREE.Vector3());
    const ankleWorld = ankle.getWorldPosition(new THREE.Vector3());
    const l1 = hipWorld.distanceTo(kneeWorld);
    const l2 = kneeWorld.distanceTo(ankleWorld);
    if (l1 < 1e-4 || l2 < 1e-4) return;
    const target = targetWorld.clone();
    if (blend < 1) target.lerp(ankleWorld, 1 - blend);
    const solved = solveTwoBoneIK(hipWorld, target, poleWorld, l1, l2);
    const currentThigh = kneeWorld.clone().sub(hipWorld).normalize();
    const desiredThigh = solved.elbow.clone().sub(hipWorld).normalize();
    if (currentThigh.lengthSq() > 0.5 && desiredThigh.lengthSq() > 0.5) {
      applyWorldQuaternionDelta(hip, new THREE.Quaternion().setFromUnitVectors(currentThigh, desiredThigh));
    }
    root.updateMatrixWorld(true);
    const kneeAfter = knee.getWorldPosition(new THREE.Vector3());
    const ankleAfter = ankle.getWorldPosition(new THREE.Vector3());
    const currentShin = ankleAfter.clone().sub(kneeAfter).normalize();
    const desiredShin = solved.wrist.clone().sub(kneeAfter).normalize();
    if (currentShin.lengthSq() > 0.5 && desiredShin.lengthSq() > 0.5) {
      applyWorldQuaternionDelta(knee, new THREE.Quaternion().setFromUnitVectors(currentShin, desiredShin));
    }
    root.updateMatrixWorld(true);
  }

  function defaultPole(side: 'L' | 'R'): THREE.Vector3 {
    const x = side === 'R' ? 1 : -1;
    return new THREE.Vector3(x * (frame.shoulderHalf + 0.42), frame.shoulderY - 0.22, -0.18);
  }

  const FOOT_AXIS_X = new THREE.Vector3(1, 0, 0);
  const footPitchQuat = new THREE.Quaternion();
  const footDesiredQuat = new THREE.Quaternion();
  const footParentQuat = new THREE.Quaternion();
  const footRootQuat = new THREE.Quaternion();

  function applyFootIK(): void {
    let stride = 0;
    let lift = 0;
    let duration = 1;
    let stance = 0.6;
    let cross = 0.82;
    let crouch = 0;
    let active = true;
    if (currentClip === 'runway') { stride = 0.32; lift = 0.07; duration = 0.95; stance = 0.6; cross = 0.78; crouch = 0.065; }
    else if (currentClip === 'walk') { stride = 0.3; lift = 0.09; duration = 1.11; stance = 0.6; cross = 0.82; crouch = 0.065; }
    else if (currentClip === 'run') { stride = 0.38; lift = 0.15; duration = 0.72; stance = 0.4; cross = 0.68; crouch = 0.11; }
    else if (currentClip === 'idle') { stride = 0; lift = 0; duration = 1; stance = 0.6; cross = 0.86; crouch = 0.012; }
    else active = false;
    if (!active) return;
    // The rest-pose legs are fully extended, so the hips drop slightly to give the knees bend slack.
    if (crouch > 0) rig.position.y -= crouch;
    const cycle = (((clipTime % duration) + duration) % duration) / duration;
    root.getWorldQuaternion(footRootQuat);
    for (const side of ['L', 'R'] as const) {
      const sign = side === 'R' ? 1 : -1;
      let zLocal = 0;
      let footLift = 0;
      let footPitch = 0;
      if (stride > 0) {
        const phase = (cycle + (side === 'L' ? 0 : 0.5)) % 1;
        if (phase < stance) {
          const s = phase / stance;
          // Stance: planted foot travels backwards under the body, heel strike rolls flat then lifts at toe-off.
          zLocal = stride * (1 - 2 * s);
          footPitch = -0.16 * (1 - smooth(s, 0, 0.2)) + 0.3 * smooth(s, 0.74, 1);
          footLift = lift * (0.12 * (1 - smooth(s, 0, 0.16)) + 0.55 * smooth(s, 0.78, 1));
        } else {
          const s = (phase - stance) / (1 - stance);
          const eased = s * s * (3 - 2 * s);
          // Swing: foot arcs forward, toes hang then lift for the next heel strike.
          zLocal = stride * (-1 + 2 * eased);
          footLift = lift * Math.sin(Math.PI * Math.min(1, s * 1.06));
          footPitch = 0.3 * (1 - smooth(s, 0, 0.55)) - 0.16 * smooth(s, 0.55, 1);
        }
      }
      const xLocal = sign * frame.hipJointX * cross;
      const localTarget = new THREE.Vector3(xLocal, frame.ankleY + footLift, zLocal + 0.004);
      const targetWorld = root.localToWorld(localTarget.clone());
      const poleWorld = root.localToWorld(new THREE.Vector3(xLocal * 1.08, frame.kneeY + 0.24, 1.05));
      solveLeg(side, targetWorld, poleWorld, ikBlend);
      // Keep the sole flat on the ground (with heel-strike/toe-off roll) no matter how the knee bends.
      const ankle = joints[`ankle${side}`];
      const parent = ankle.parent;
      if (parent) {
        parent.getWorldQuaternion(footParentQuat);
        footPitchQuat.setFromAxisAngle(FOOT_AXIS_X, footPitch * ikBlend);
        footDesiredQuat.copy(footRootQuat).multiply(footPitchQuat);
        ankle.quaternion.copy(footParentQuat.invert().multiply(footDesiredQuat));
        ankle.updateMatrixWorld(true);
      }
    }
  }

  function applyClipIK(): void {
    const rightPole = defaultPole('R');
    const leftPole = defaultPole('L');
    if (currentClip === 'examine') {
      const wobble = Math.sin(clipTime * 2.1) * 0.008;
      solveArm('R', new THREE.Vector3(0.092, frame.chestY + 0.035 + wobble, frame.chestZ + 0.225), rightPole, ikBlend);
      solveArm('L', new THREE.Vector3(-0.092, frame.chestY + 0.015 - wobble, frame.chestZ + 0.225), leftPole, ikBlend);
    } else if (currentClip === 'shop') {
      solveArm('R', new THREE.Vector3(0.14, frame.chestY + 0.035 + Math.sin(clipTime * 1.6) * 0.01, frame.chestZ + 0.24), rightPole, ikBlend);
    } else if (currentClip === 'pose') {
      solveArm('R', new THREE.Vector3(frame.hipHalfX * 0.86 + 0.05, frame.waistY + 0.02, frame.hipZ * 0.62), new THREE.Vector3(frame.hipHalfX + 0.45, frame.waistY - 0.12, -0.05), ikBlend);
    }
    if (manualReach.R) solveArm('R', manualReach.R, rightPole, 1);
    if (manualReach.L) solveArm('L', manualReach.L, leftPole, 1);
  }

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

  function applyFace(delta: number): void {
    blinkTimer -= delta;
    if (blinkProgress > 0) blinkProgress = Math.max(0, blinkProgress - delta);
    else if (blinkTimer <= 0) {
      blinkProgress = 0.13;
      blinkTimer = 2.4 + blinkRand * 3.2;
      blinkRand = (blinkRand * 9301 + 49297) % 1;
    }
    const blinkPhase = blinkProgress > 0 ? Math.sin((blinkProgress / 0.13) * Math.PI) : 0;
    if (scannedMorphs) {
      if (scannedBrowGroup) scannedBrowGroup.position.y = expressionParams.browRaise * 2.2;
      const morphs = scannedMorphs;
      const setMorph = (name: string, value: number): void => {
        const index = scannedDict[name];
        if (index !== undefined) morphs[index] = value;
      };
      const managed = [
        'browInnerUp', 'browDown_L', 'browDown_R', 'browOuterUp_L', 'browOuterUp_R',
        'eyeBlink_L', 'eyeBlink_R', 'eyeSquint_L', 'eyeSquint_R', 'eyeWide_L', 'eyeWide_R',
        'mouthSmile_L', 'mouthSmile_R', 'mouthFrown_L', 'mouthFrown_R', 'mouthPucker',
        'jawOpen', 'mouthPress_L', 'mouthPress_R',
      ];
      for (const name of managed) setMorph(name, 0);
      const blink = Math.min(1, blinkPhase * 1.08);
      setMorph('eyeBlink_L', blink);
      setMorph('eyeBlink_R', blink);
      if (currentExpression === 'smile') {
        setMorph('mouthSmile_L', 0.6);
        setMorph('mouthSmile_R', 0.6);
        setMorph('eyeSquint_L', 0.18);
        setMorph('eyeSquint_R', 0.18);
      } else if (currentExpression === 'confident') {
        setMorph('mouthSmile_L', 0.22);
        setMorph('mouthSmile_R', 0.4);
        setMorph('browDown_L', 0.18);
        setMorph('eyeSquint_L', 0.22);
        setMorph('eyeSquint_R', 0.1);
      } else if (currentExpression === 'surprised') {
        setMorph('browInnerUp', 0.55);
        setMorph('browOuterUp_L', 0.45);
        setMorph('browOuterUp_R', 0.45);
        setMorph('eyeWide_L', 0.4);
        setMorph('eyeWide_R', 0.4);
        setMorph('jawOpen', 0.2);
      } else if (currentExpression === 'serious') {
        setMorph('browDown_L', 0.34);
        setMorph('browDown_R', 0.34);
        setMorph('mouthPress_L', 0.28);
        setMorph('mouthPress_R', 0.28);
        setMorph('eyeSquint_L', 0.12);
        setMorph('eyeSquint_R', 0.12);
      } else {
        setMorph('mouthSmile_L', 0.06);
        setMorph('mouthSmile_R', 0.06);
      }
      return;
    }
    const eyeScale = expressionParams.eyeOpen * (1 - blinkPhase * 0.95);
    for (const eye of eyeGroups) {
      eye.scale.set(1, Math.max(0.04, eyeScale), 1);
    }
    for (let index = 0; index < browGroups.length; index++) {
      const group = browGroups[index]!;
      const side = index === 0 ? -1 : 1;
      const base = browBase[index]!;
      group.position.set(base.x, base.y + expressionParams.browRaise, base.z);
      const asymmetry = currentExpression === 'confident' && side === 1 ? 0.028 : 0;
      group.rotation.z = side * expressionParams.browStern + (side === 1 ? asymmetry : 0);
    }
    mouthGroup.position.y = mouthBaseY + expressionParams.mouthLift;
    mouthGroup.rotation.z = expressionParams.mouthTilt;
    mouthGroup.scale.set(expressionParams.mouthW, expressionParams.mouthH, 1);
    const open = expressionParams.mouthH > 1.02;
    mouthInterior.visible = open;
    teeth.visible = open;
    mouthInterior.scale.set(0.019 * (0.8 + expressionParams.mouthW * 0.15), Math.max(0.003, (expressionParams.mouthH - 0.85) * 0.018), 0.005);
  }

  setOutfit(options.outfit ?? null);
  setClip(currentClip, 0);
  updateBagVisibility();

  function update(delta: number): void {
    const dt = Math.min(0.05, Math.max(0.001, delta));
    clock += dt;
    clipTime += dt * Math.max(0, mixer.timeScale);
    ikBlend = Math.min(1, ikBlend + dt / 0.22);
    mixer.update(dt);
    applyClipIK();
    applyFootIK();
    applyExpressionSmoothing(dt);
    applyFace(dt);
    // Subtle hair movement on long/pony/braid styles
    const swayTarget = currentClip === 'runway' || currentClip === 'walk' || currentClip === 'run' ? 1 : 0.35;
    hairSway.rotation.x = Math.sin(clock * 2.1) * 0.018 * swayTarget + (currentClip === 'walk' || currentClip === 'runway' ? -0.025 * swayTarget : 0);
    hairSway.rotation.z = Math.sin(clock * 1.6 + 0.7) * 0.014 * swayTarget;
    if (clothPanels.length) {
      root.updateMatrixWorld(true);
      clothRigInv.copy(rig.matrixWorld).invert();
      for (let i = 0; i < clothCapsuleJoints.length; i++) {
        const [anchorA, anchorB] = clothCapsuleJoints[i]!;
        const capsule = clothCapsules[i]!;
        const jointA = joints[anchorA];
        const jointB = joints[anchorB];
        if (!jointA || !jointB) continue;
        clothJointRig.multiplyMatrices(clothRigInv, jointA.matrixWorld);
        capsule.a.setFromMatrixPosition(clothJointRig);
        clothJointRig.multiplyMatrices(clothRigInv, jointB.matrixWorld);
        capsule.b.setFromMatrixPosition(clothJointRig);
      }
      for (const panel of clothPanels) {
        const joint = joints[panel.anchor as AnchorId];
        if (!joint) continue;
        clothJointRig.multiplyMatrices(clothRigInv, joint.matrixWorld);
        clothJointInv.copy(clothJointRig).invert();
        panel.step(dt, clothJointRig, clothJointInv, clothCapsules, clock);
      }
    }
    root.updateMatrixWorld(true);
  }

  const instance: CharacterInstance = {
    root, rig, joints, appearance, frame, mixer, lod,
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
      (instance as { appearance: CharacterAppearance }).appearance = normalizeAppearance(nextAppearance);
    },
    reach(side, target, pole) {
      manualReach[side] = target ? target.clone() : null;
      if (pole && target) solveArm(side, target, pole, 1);
    },
    update,
    dispose() {
      clothPanels.length = 0;
      if (outfit) {
        detachGarment(outfit);
        outfit.dispose();
        outfit = null;
      }
      for (const geometry of ownedGeometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      for (const action of actions.values()) action.stop();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      root.removeFromParent();
    },
  };

  applyFace(0.016);
  return instance;
}

export function createShopperAppearance(seed: number): CharacterAppearance {
  return seededAppearance(seed);
}

export function characterSummary(appearance: CharacterAppearance): string {
  const safe = normalizeAppearance(appearance);
  const names = { female: 'Female model', male: 'Male model' } as const;
  return `${names[safe.gender]} · ${safe.height.toFixed(2)} m · ${HAIR_STYLES.includes(safe.hairStyle) ? safe.hairStyle : 'short'}`;
}
